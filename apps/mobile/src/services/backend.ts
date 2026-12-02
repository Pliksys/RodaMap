import * as SecureStore from 'expo-secure-store';

/**
 * Cliente del backend de MapRide (fase 4: Garmin Connect).
 * El token de acceso se guarda en el llavero del sistema (SecureStore), no en
 * la base de datos de la app.
 */

const TOKEN_KEY = 'mapride.backend.token';
const TIMEOUT_MS = 25_000;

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

async function call<T>(cfg: BackendConfig, path: string, init: RequestInit = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json', ...(init.headers ?? {}) },
    });
  } catch {
    throw new BackendError(
      'No se puede conectar con el servidor. ¿Estás en casa o con la VPN activa? ¿La dirección es correcta?',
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
    if (res.status === 401 && code === 'unauthorized') message = 'Token de acceso no válido';
    throw new BackendError(message, code, res.status);
  }
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('json') ? await res.json() : await res.text()) as T;
}

export interface Me {
  user: string;
  garmin: { connected: boolean; displayName: string | null };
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

export const backend = {
  me: (c: BackendConfig) => call<Me>(c, '/v1/me'),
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
  /** Sube un .fit (en un archivo local) con un identificador estable para no duplicar. */
  uploadActivity: (c: BackendConfig, fileUri: string, fileName: string, externalId: string) => {
    const form = new FormData();
    // React Native: un archivo en FormData es {uri, name, type}.
    form.append('file', { uri: fileUri, name: fileName, type: 'application/octet-stream' } as unknown as Blob);
    form.append('externalId', externalId);
    return call<UploadResult>(c, '/v1/garmin/activities', { method: 'POST', body: form });
  },
  courses: (c: BackendConfig) => call<GarminCourse[]>(c, '/v1/garmin/courses'),
  courseGpx: (c: BackendConfig, id: number) => call<string>(c, `/v1/garmin/courses/${id}/gpx`),
};
