import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { backend, backendConfig, BackendError, getBackendToken, setBackendToken, type AppUser } from '../services/backend';
import { syncNow } from '../services/sync';
import { useSettings } from './settings';

/**
 * Cuenta de MapRide: hay que iniciar sesión (con Apple) antes de usar la app.
 * Con la sesión iniciada la app funciona sin conexión (se recuerda el último
 * estado de la cuenta) y sincroniza sus datos con el servidor cuando lo ve.
 */

export type AccountStatus = 'loading' | 'signedOut' | 'pending' | 'disabled' | 'active';

const USER_KEY = 'mapride.backend.user';

interface AccountState {
  status: AccountStatus;
  user: AppUser | null;
  /** Primera sincronización tras iniciar sesión (se espera antes de entrar). */
  restoring: boolean;
  syncing: boolean;
  lastSyncAt: number | null;
  syncError: string | null;
  /** Sube cada vez que llegan datos del servidor (las pantallas recargan). */
  dataVersion: number;
  init(db: SQLiteDatabase): Promise<void>;
  /** Comprueba la cuenta en el servidor (aprobada, desactivada…). */
  refresh(db: SQLiteDatabase): Promise<void>;
  signIn(db: SQLiteDatabase, url: string, identityToken: string, fullName: string | null): Promise<void>;
  signOut(db: SQLiteDatabase): Promise<void>;
  sync(db: SQLiteDatabase): Promise<void>;
}

const statusOf = (u: AppUser | null): AccountStatus =>
  !u ? 'signedOut' : u.status === 'active' ? 'active' : u.status === 'pending' ? 'pending' : 'disabled';

async function saveUser(u: AppUser | null): Promise<void> {
  if (u) await SecureStore.setItemAsync(USER_KEY, JSON.stringify(u));
  else await SecureStore.deleteItemAsync(USER_KEY);
}

export const useAccount = create<AccountState>((set, get) => ({
  status: 'loading',
  user: null,
  restoring: false,
  syncing: false,
  lastSyncAt: null,
  syncError: null,
  dataVersion: 0,

  async init(db) {
    const token = await getBackendToken();
    const url = useSettings.getState().settings.backendUrl;
    let user: AppUser | null = null;
    if (token && url) {
      try {
        const raw = await SecureStore.getItemAsync(USER_KEY);
        user = raw ? (JSON.parse(raw) as AppUser) : null;
      } catch {
        user = null;
      }
      // Sesiones de antes de este cambio: sin usuario recordado, se pregunta al servidor.
      user ??= { id: 0, email: null, name: null, status: 'active', isAdmin: false };
    }
    set({ user: token && url ? user : null, status: token && url ? statusOf(user) : 'signedOut' });
    if (token && url) void get().refresh(db);
  },

  async refresh(db) {
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg) return set({ status: 'signedOut', user: null });
    try {
      const me = await backend.me(cfg);
      const wasActive = get().status === 'active' && (get().user?.id ?? 0) > 0;
      await saveUser(me.user);
      set({ user: me.user, status: statusOf(me.user) });
      if (me.user.status === 'active') {
        if (!wasActive) set({ restoring: true });
        await get().sync(db);
      }
    } catch (e) {
      if (e instanceof BackendError && e.status === 401) {
        await setBackendToken('');
        await saveUser(null);
        set({ status: 'signedOut', user: null });
      }
      // Sin conexión: se sigue con lo recordado.
    } finally {
      set({ restoring: false });
    }
  },

  async signIn(db, url, identityToken, fullName) {
    const u = url.trim().replace(/\/+$/, '');
    const r = await backend.signInWithApple(u, identityToken, fullName);
    await setBackendToken(r.sessionToken);
    await saveUser(r.user);
    if (useSettings.getState().settings.backendUrl !== u) await useSettings.getState().update(db, { backendUrl: u });
    set({ user: r.user, status: statusOf(r.user), restoring: r.user.status === 'active' });
    try {
      if (r.user.status === 'active') await get().sync(db);
    } finally {
      set({ restoring: false });
    }
  },

  async signOut(db) {
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    // Antes de salir se intenta subir lo pendiente.
    if (cfg && get().status === 'active') await get().sync(db).catch(() => undefined);
    if (cfg) await backend.signOut(cfg).catch(() => undefined);
    await setBackendToken('');
    await saveUser(null);
    set({ status: 'signedOut', user: null, syncError: null });
  },

  async sync(db) {
    const user = get().user;
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg || !user || user.id <= 0 || get().status !== 'active') return;
    set({ syncing: true });
    try {
      // Lo bajado ya se puede usar: se deja entrar mientras se sube lo pendiente.
      await syncNow(db, cfg, user.id, (pulled) =>
        set((s) => ({ restoring: false, dataVersion: pulled > 0 ? s.dataVersion + 1 : s.dataVersion })),
      );
      set({ lastSyncAt: Date.now(), syncError: null });
    } catch (e) {
      if (e instanceof BackendError && e.status === 401) {
        await setBackendToken('');
        await saveUser(null);
        set({ status: 'signedOut', user: null });
      } else if (e instanceof BackendError && e.code === 'pending_approval') {
        set({ status: 'pending' });
      }
      set({ syncError: e instanceof Error ? e.message : String(e) });
    } finally {
      set({ syncing: false });
    }
  },
}));
