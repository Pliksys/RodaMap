import * as SecureStore from 'expo-secure-store';
import type { WorkoutStep } from '@mapride/core';

/**
 * Cliente del backend de MapRide (fase 4: cuenta con Apple y Garmin Connect).
 * La sesión (tras iniciar sesión con Apple) se guarda en el llavero del sistema
 * (SecureStore), no en la base de datos de la app.
 */

const TOKEN_KEY = 'mapride.backend.session';
const TIMEOUT_MS = 25_000;
/** Subir a Garmin tarda más: el servidor espera a que Garmin la acepte. */
const UPLOAD_TIMEOUT_MS = 90_000;

/** Bytes → base64 (por trozos, para no pasar miles de argumentos a fromCharCode). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export class BackendError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export const getBackendToken = () => SecureStore.getItemAsync(TOKEN_KEY);
export async function setBackendToken(token: string): Promise<void> {
  if (token.trim()) await SecureStore.setItemAsync(TOKEN_KEY, token.trim());
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export interface BackendConfig {
  url: string;
  token: string;
}

/** Configuración completa o null si falta la URL o el token. */
export async function backendConfig(url: string): Promise<BackendConfig | null> {
  const token = await getBackendToken();
  const u = url.trim().replace(/\/+$/, '');
  return u && token ? { url: u, token } : null;
}

async function call<T>(cfg: { url: string; token?: string }, path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}), Accept: 'application/json', ...(init.headers ?? {}) },
    });
  } catch (e) {
    if (ctrl.signal.aborted) throw new BackendError('El servidor tardó demasiado en responder. Inténtalo de nuevo.', 'timeout');
    // El detalle (p. ej. «Network request failed») ayuda a saber qué ha pasado.
    const why = e instanceof Error && e.message ? ` (${e.message})` : '';
    throw new BackendError(
      `No se puede conectar con el servidor. ¿Estás en casa o con la VPN activa? ¿La dirección es correcta?${why}`,
      'network',
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let code = `http_${res.status}`;
    let message = `Error del servidor (${res.status})`;
    try {
      const body = await res.json();
      const d = body?.detail;
      if (d && typeof d === 'object' && 'code' in d) {
        code = String(d.code);
        message = String(d.message ?? message);
      }
    } catch {
      /* respuesta sin JSON */
    }
    if (res.status === 401 && code === 'unauthorized') message = 'La sesión ha caducado: vuelve a iniciar sesión';
    throw new BackendError(message, code, res.status);
  }
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('json') ? await res.json() : await res.text()) as T;
}

export interface AppUser {
  id: number;
  email: string | null;
  name: string | null;
  status: 'active' | 'pending' | 'disabled';
  isAdmin: boolean;
}

export interface Me {
  user: AppUser;
  garmin: { connected: boolean; displayName: string | null };
}

export interface AdminUser extends AppUser {
  createdAt: string;
}

export type LoginResult = { status: 'connected'; displayName: string | null } | { status: 'mfa_required'; mfaSession: string };

export interface UploadResult {
  status: 'uploaded' | 'duplicate';
  garminActivityId: number | null;
  uploadedAt: string;
}

export interface GarminCourse {
  id: number;
  name: string;
  distanceM: number | null;
  elevationGainM: number | null;
  activityType: string | null;
  createdDate: string | null;
}

export interface ScheduledWorkout {
  scheduledId: number | null;
  date: string;
  title: string;
  workout: { name: string; description?: string; format: 'mapride'; steps: WorkoutStep[] };
}

export type SyncKind = 'activity' | 'route' | 'workout' | 'setting' | 'fav';

export interface SyncItem {
  kind: SyncKind;
  id: string;
  /** Hora del cambio en el móvil (ms). */
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

export interface SyncPage {
  items: SyncItem[];
  cursor: number;
  more: boolean;
}

export interface ClaudeConnection {
  clientId: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
}

export const backend = {
  /** Cambia el token de "Iniciar sesión con Apple" por una sesión del servidor. */
  signInWithApple: (url: string, identityToken: string, fullName: string | null) =>
    call<{ sessionToken: string; user: AppUser }>({ url: url.trim().replace(/\/+$/, '') }, '/v1/auth/apple', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identityToken, fullName }),
    }),
  signOut: (c: BackendConfig) => call<{ status: string }>(c, '/v1/auth/logout', { method: 'POST' }),
  me: (c: BackendConfig) => call<Me>(c, '/v1/me'),
  adminUsers: (c: BackendConfig) => call<AdminUser[]>(c, '/v1/admin/users'),
  adminSet: (c: BackendConfig, id: number, action: 'approve' | 'disable') =>
    call<{ status: string }>(c, `/v1/admin/users/${id}/${action}`, { method: 'POST' }),
  garminLogin: (c: BackendConfig, email: string, password: string) =>
    call<LoginResult>(c, '/v1/garmin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
  garminMfa: (c: BackendConfig, mfaSession: string, code: string) =>
    call<LoginResult>(c, '/v1/garmin/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mfaSession, code }),
    }),
  garminLogout: (c: BackendConfig) => call<{ status: string }>(c, '/v1/garmin/session', { method: 'DELETE' }),
  /**
   * Sube un .fit con un identificador estable para no duplicar. Va en base64 dentro
   * de un JSON (como la sincronización): el FormData con {uri} de React Native no
   * funciona con todos los fetch.
   */
  uploadActivity: (c: BackendConfig, fit: Uint8Array, externalId: string) =>
    call<UploadResult>(c, '/v1/garmin/activities/fit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ externalId, fitBase64: bytesToBase64(fit) }),
    }, UPLOAD_TIMEOUT_MS),
  syncPull: (c: BackendConfig, since: number) => call<SyncPage>(c, `/v1/sync?since=${since}`),
  syncPush: (c: BackendConfig, items: SyncItem[]) =>
    call<{ applied: number; rev: number }>(c, '/v1/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    }),
  courses: (c: BackendConfig) => call<GarminCourse[]>(c, '/v1/garmin/courses'),
  courseGpx: (c: BackendConfig, id: number) => call<string>(c, `/v1/garmin/courses/${id}/gpx`),
  /** Entrenos de ciclismo del calendario de Garmin para un día (YYYY-MM-DD). */
  scheduledWorkouts: (c: BackendConfig, date: string) => call<ScheduledWorkout[]>(c, `/v1/garmin/workouts/scheduled?date=${date}`),
  /** Código de 6 cifras (5 min) para autorizar el conector de Claude. */
  claudeLinkCode: (c: BackendConfig) => call<{ code: string; expiresAt: string }>(c, '/v1/claude/link-code', { method: 'POST' }),
  claudeConnections: (c: BackendConfig) => call<{ connections: ClaudeConnection[]; mcpUrl: string }>(c, '/v1/claude/connections'),
  claudeRevoke: (c: BackendConfig, clientId: string) =>
    call<{ status: string }>(c, `/v1/claude/connections/${encodeURIComponent(clientId)}`, { method: 'DELETE' }),
};
