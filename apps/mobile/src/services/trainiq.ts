import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import type { WorkoutStep } from '@mapride/core';

/**
 * Conexión con Trainiq (calendario de entrenamiento de Pliksys): sus entrenos de bici
 * estructurados aparecen en Entrena → «Trainiq».
 *
 * OAuth 2.1 con PKCE contra el servidor de autorización de Trainiq: la app se registra
 * como cliente público, abre la pantalla de consentimiento en el navegador del sistema y
 * vuelve por el esquema privado `com.pliksys.mapride:/trainiq` (RFC 8252). Los tokens
 * (acceso de 1 hora y refresco de 90 días) se guardan solo en el llavero del dispositivo.
 */

export const TRAINIQ_URL = (process.env.EXPO_PUBLIC_TRAINIQ_URL ?? 'https://trainiq.pliksys.com').replace(/\/+$/, '');
export const TRAINIQ_REDIRECT = 'com.pliksys.mapride:/trainiq';

const CLIENT_KEY = 'mapride.trainiq.client';
const TOKENS_KEY = 'mapride.trainiq.tokens';
const TIMEOUT_MS = 20_000;

interface Tokens {
  access: string;
  refresh: string;
  /** ms epoch en que caduca el de acceso. */
  expiresAt: number;
}

export interface TrainiqWorkout {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  plannedDurationS: number | null;
  plannedTss: number | null;
  done: boolean;
  updatedAt: string;
  workout: { name: string; description?: string; author?: string; format: 'mapride'; steps: WorkoutStep[] };
}

export class TrainiqError extends Error {
  constructor(
    message: string,
    readonly code: 'network' | 'not_connected' | 'cancelled' | 'auth' | 'server' | 'not_found',
  ) {
    super(message);
  }
}

async function http(path: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${TRAINIQ_URL}${path}`, { ...init, signal: ctrl.signal, headers: { Accept: 'application/json', ...(init.headers ?? {}) } });
  } catch {
    throw new TrainiqError('No se puede conectar con Trainiq. Comprueba la conexión.', 'network');
  } finally {
    clearTimeout(timer);
  }
}

const b64url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = (bytes: number) => {
  const raw = Crypto.getRandomBytes(bytes);
  let s = '';
  for (const b of raw) s += String.fromCharCode(b);
  return b64url(btoa(s));
};

async function saveTokens(t: { access_token: string; refresh_token: string; expires_in: number }): Promise<Tokens> {
  const tokens: Tokens = { access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in - 60) * 1000 };
  await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
  return tokens;
}

async function loadTokens(): Promise<Tokens | null> {
  const raw = await SecureStore.getItemAsync(TOKENS_KEY);
  return raw ? (JSON.parse(raw) as Tokens) : null;
}

export async function isTrainiqConnected(): Promise<boolean> {
  return (await loadTokens()) != null;
}

/** Id de cliente OAuth de esta instalación (se registra la primera vez). */
async function clientId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(CLIENT_KEY);
  if (saved) return saved;
  const res = await http('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'MapRide', redirect_uris: [TRAINIQ_REDIRECT], token_endpoint_auth_method: 'none' }),
  });
  if (!res.ok) throw new TrainiqError(`Trainiq no admite la conexión (${res.status}).`, 'server');
  const id = ((await res.json()) as { client_id: string }).client_id;
  await SecureStore.setItemAsync(CLIENT_KEY, id);
  return id;
}

async function tokenRequest(body: Record<string, string>): Promise<Response> {
  return http('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
}

/** Abre Trainiq para dar permiso y guarda los tokens. */
export async function connectTrainiq(): Promise<void> {
  let id = await clientId();
  const verifier = randomString(48);
  const challenge = b64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }));
  const state = randomString(16);
  const url = (cid: string) =>
    `${TRAINIQ_URL}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: cid,
      redirect_uri: TRAINIQ_REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
    }).toString()}`;
  // Un cliente registrado y nunca usado caduca en Trainiq: si ya no existe, se registra otro.
  const check = await http(`/api/oauth/client?client_id=${encodeURIComponent(id)}&redirect_uri=${encodeURIComponent(TRAINIQ_REDIRECT)}`);
  if (check.status === 400 || check.status === 404) {
    await SecureStore.deleteItemAsync(CLIENT_KEY);
    id = await clientId();
  }
  const result = await WebBrowser.openAuthSessionAsync(url(id), TRAINIQ_REDIRECT);
  if (result.type !== 'success') throw new TrainiqError('Conexión cancelada.', 'cancelled');
  const params = new URL(result.url.replace(/^com\.pliksys\.mapride:\/?/, 'https://app/')).searchParams;
  if (params.get('state') !== state) throw new TrainiqError('Respuesta de Trainiq no válida.', 'auth');
  const code = params.get('code');
  if (!code) throw new TrainiqError(params.get('error') === 'access_denied' ? 'Has cancelado el permiso en Trainiq.' : 'Trainiq no ha dado permiso.', 'cancelled');
  const res = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: TRAINIQ_REDIRECT, client_id: id, code_verifier: verifier });
  if (!res.ok) throw new TrainiqError('Trainiq no ha aceptado el código. Vuelve a intentarlo.', 'auth');
  await saveTokens(await res.json());
}

let refreshing: Promise<string> | null = null;

/** Token de acceso vigente (lo renueva si ha caducado; el de refresco es de un solo uso). */
async function accessToken(): Promise<string> {
  const t = await loadTokens();
  if (!t) throw new TrainiqError('Trainiq no está conectado.', 'not_connected');
  if (Date.now() < t.expiresAt) return t.access;
  refreshing ??= refresh(t).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function refresh(t: Tokens): Promise<string> {
  const id = await SecureStore.getItemAsync(CLIENT_KEY);
  const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, ...(id ? { client_id: id } : {}) });
  if (res.status === 400 || res.status === 401) {
    await SecureStore.deleteItemAsync(TOKENS_KEY);
    throw new TrainiqError('La conexión con Trainiq ha caducado: vuelve a conectarlo.', 'not_connected');
  }
  if (!res.ok) throw new TrainiqError(`Trainiq respondió ${res.status}.`, 'server');
  return (await saveTokens(await res.json())).access;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await http(path, { ...init, headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.headers ?? {}) } });
  if (res.status === 401) {
    await SecureStore.deleteItemAsync(TOKENS_KEY);
    throw new TrainiqError('Trainiq ha retirado el permiso: vuelve a conectarlo.', 'not_connected');
  }
  if (!res.ok) throw new TrainiqError(`Trainiq respondió ${res.status}.`, res.status === 404 ? 'not_found' : 'server');
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/** Datos del ciclista en Trainiq (Trainiq manda: MapRide los copia en sus ajustes). */
export interface TrainiqAthlete {
  ftp: number | null;
  weightKg: number | null;
  maxHr: number | null;
  restHr: number | null;
}

export async function trainiqAthlete(): Promise<TrainiqAthlete> {
  try {
    return await api<TrainiqAthlete>('/api/mapride/athlete');
  } catch (e) {
    // Trainiq anterior a 0.18.0: sin ese endpoint, el FTP llega con los entrenos.
    if (e instanceof TrainiqError && e.code === 'not_found') {
      const r = await trainiqWorkouts();
      return { ftp: r.ftp, weightKg: null, maxHr: null, restHr: null };
    }
    throw e;
  }
}

/** Entrenos de bici estructurados de Trainiq (por defecto, de ayer a 14 días vista). */
export async function trainiqWorkouts(): Promise<{ ftp: number | null; workouts: TrainiqWorkout[] }> {
  return api('/api/mapride/workouts');
}

/** Retira el permiso en Trainiq (si se puede) y borra los tokens del dispositivo. */
export async function disconnectTrainiq(): Promise<void> {
  const id = await SecureStore.getItemAsync(CLIENT_KEY);
  try {
    if (id && (await loadTokens())) await api(`/api/oauth/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Sin conexión: al menos se olvida aquí.
  }
  await SecureStore.deleteItemAsync(TOKENS_KEY);
}

/** Id del entreno de Trainiq guardado en la biblioteca. */
export const trainiqWorkoutId = (id: string) => `import:trainiq-${id}`;
