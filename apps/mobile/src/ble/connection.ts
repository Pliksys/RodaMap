import { fullUuid, uuidEquals } from '@mapride/core';
import { BleManager, ensureReady, onDisconnect, onValue } from './ble';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface Subscription {
  service: string;
  characteristic: string;
  onData(bytes: number[]): void;
}

/**
 * Conexión a un periférico con suscripciones a características y
 * reconexión automática (backoff) si se cae sin que lo pida el usuario.
 */
export class DeviceConnection {
  status: ConnectionStatus = 'disconnected';
  lastError: string | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubs: (() => void)[] = [];
  private readonly statusListeners = new Set<(s: ConnectionStatus) => void>();

  constructor(
    readonly id: string,
    private readonly subscriptions: Subscription[],
    /** Se llama tras cada conexión (incluidas reconexiones), con servicios ya descubiertos. */
    private readonly onReady: () => Promise<void> = async () => {},
  ) {}

  onStatus(l: (s: ConnectionStatus) => void): () => void {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }

  private setStatus(s: ConnectionStatus): void {
    this.status = s;
    this.statusListeners.forEach((l) => l(s));
  }

  async connect(): Promise<void> {
    this.wanted = true;
    this.retry = 0;
    await this.attempt(false);
  }

  private async attempt(isRetry: boolean): Promise<void> {
    if (!this.wanted) return;
    this.setStatus(isRetry ? 'reconnecting' : 'connecting');
    try {
      await ensureReady();
      await BleManager.connect(this.id);
      await BleManager.retrieveServices(this.id);
      this.cleanupListeners();
      this.unsubs.push(
        onValue(this.id, (e) => {
          for (const s of this.subscriptions) {
            if (uuidEquals(e.characteristic, s.characteristic)) s.onData(e.value);
          }
        }),
        onDisconnect(this.id, () => this.handleDrop()),
      );
      for (const s of this.subscriptions) {
        await BleManager.startNotification(this.id, fullUuid(s.service), fullUuid(s.characteristic));
      }
      await this.onReady();
      this.retry = 0;
      this.lastError = null;
      this.setStatus('connected');
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      if (!isRetry) {
        this.setStatus('error');
        this.scheduleRetry();
        throw e;
      }
      this.scheduleRetry();
    }
  }

  private handleDrop(): void {
    if (!this.wanted) return;
    this.setStatus('reconnecting');
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (!this.wanted || this.retryTimer) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.retry);
    this.retry += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.attempt(true);
    }, delay);
  }

  async write(service: string, characteristic: string, bytes: number[]): Promise<void> {
    await BleManager.write(this.id, fullUuid(service), fullUuid(characteristic), bytes, bytes.length);
  }

  async read(service: string, characteristic: string): Promise<number[]> {
    return BleManager.read(this.id, fullUuid(service), fullUuid(characteristic));
  }

  private cleanupListeners(): void {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  async disconnect(): Promise<void> {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.cleanupListeners();
    try {
      await BleManager.disconnect(this.id);
    } catch {
      // ya desconectado
    }
    this.setStatus('disconnected');
  }
}
