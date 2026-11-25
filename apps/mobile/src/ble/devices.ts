import {
  CHAR,
  CrankCadenceCalculator,
  describeFtmsResult,
  ftmsCommand,
  FtmsResult,
  parseControlPointResponse,
  parseCyclingPowerMeasurement,
  parseFitnessMachineFeature,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
  parseSupportedPowerRange,
  SERVICE,
  type FitnessMachineFeatures,
  type PowerRange,
  type SensorHub,
  type TrainerCapabilities,
  type TrainerControl,
  type TrainerMode,
} from '@mapride/core';
import { DeviceConnection } from './connection';

export type DeviceKind = 'ftms' | 'power' | 'hr';

const COMMAND_TIMEOUT_MS = 3000;

/** Rodillo FTMS: lectura (potencia, cadencia, velocidad) y control (ERG/simulación). */
export class FtmsTrainer implements TrainerControl {
  readonly kind = 'ftms' as const;
  capabilities: TrainerCapabilities = { erg: false, simulation: false };
  features: FitnessMachineFeatures | null = null;
  powerRange: PowerRange | null = null;
  readonly connection: DeviceConnection;
  private pending: {
    opCode: number;
    resolve: () => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly hub: SensorHub,
  ) {
    this.connection = new DeviceConnection(
      id,
      [
        {
          service: SERVICE.fitnessMachine,
          characteristic: CHAR.indoorBikeData,
          onData: (b) => this.onBikeData(b),
        },
        {
          service: SERVICE.fitnessMachine,
          characteristic: CHAR.fitnessMachineControlPoint,
          onData: (b) => this.onControlPoint(b),
        },
      ],
      () => this.onReady(),
    );
  }

  private onBikeData(bytes: number[]): void {
    try {
      const d = parseIndoorBikeData(bytes);
      const now = Date.now();
      if (d.powerW !== undefined) this.hub.set('power', Math.max(0, d.powerW), now);
      if (d.cadenceRpm !== undefined) this.hub.set('cadence', d.cadenceRpm, now);
    } catch {
      // paquete mal formado: se ignora
    }
  }

  private onControlPoint(bytes: number[]): void {
    const res = parseControlPointResponse(bytes);
    if (!res || !this.pending || res.requestOpCode !== this.pending.opCode) return;
    const p = this.pending;
    this.pending = null;
    clearTimeout(p.timer);
    if (res.ok) p.resolve();
    else {
      const err = new Error(`El rodillo responde: ${describeFtmsResult(res.result)}`);
      (err as Error & { code?: number }).code = res.result;
      p.reject(err);
    }
  }

  private async onReady(): Promise<void> {
    try {
      this.features = parseFitnessMachineFeature(
        await this.connection.read(SERVICE.fitnessMachine, CHAR.fitnessMachineFeature),
      );
      this.capabilities = { erg: this.features.powerTarget, simulation: this.features.simulation };
    } catch {
      // Algunos rodillos no exponen la característica: asumimos lo habitual.
      this.capabilities = { erg: true, simulation: true };
    }
    try {
      this.powerRange = parseSupportedPowerRange(
        await this.connection.read(SERVICE.fitnessMachine, CHAR.supportedPowerRange),
      );
    } catch {
      this.powerRange = null;
    }
    await this.send(ftmsCommand.requestControl());
    await this.send(ftmsCommand.start()).catch(() => undefined); // no todos lo requieren
  }

  /** Envía una orden al punto de control y espera su respuesta (serializado). */
  private send(bytes: number[]): Promise<void> {
    const run = () =>
      new Promise<void>((resolve, reject) => {
        const opCode = bytes[0]!;
        const timer = setTimeout(() => {
          if (this.pending?.opCode === opCode) this.pending = null;
          reject(new Error('El rodillo no responde'));
        }, COMMAND_TIMEOUT_MS);
        this.pending = { opCode, resolve, reject, timer };
        this.connection
          .write(SERVICE.fitnessMachine, CHAR.fitnessMachineControlPoint, bytes)
          .catch((e: unknown) => {
            clearTimeout(timer);
            this.pending = null;
            reject(e instanceof Error ? e : new Error(String(e)));
          });
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Si el rodillo ha perdido el control (otra app, reinicio), lo recupera y reintenta. */
  private async sendWithControl(bytes: number[]): Promise<void> {
    try {
      await this.send(bytes);
    } catch (e) {
      if ((e as { code?: number }).code !== FtmsResult.controlNotPermitted) throw e;
      await this.send(ftmsCommand.requestControl());
      await this.send(bytes);
    }
  }

  async setMode(mode: TrainerMode): Promise<void> {
    if (this.connection.status !== 'connected') throw new Error('Rodillo desconectado');
    if (mode.kind === 'erg') await this.sendWithControl(ftmsCommand.setTargetPower(mode.targetPowerW));
    else if (mode.kind === 'simulation') {
      await this.sendWithControl(
        ftmsCommand.setSimulation({
          grade: mode.grade,
          crr: mode.crr,
          cwKgPerM: mode.cwKgPerM,
          windSpeedMs: mode.windSpeedMs,
        }),
      );
    }
  }
}

/** Medidor de potencia o rodillo sin FTMS: sólo lectura (Cycling Power Service). */
export class PowerMeter implements TrainerControl {
  readonly kind = 'power' as const;
  readonly capabilities: TrainerCapabilities = { erg: false, simulation: false };
  readonly connection: DeviceConnection;
  private readonly cadence = new CrankCadenceCalculator();

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly hub: SensorHub,
  ) {
    this.connection = new DeviceConnection(id, [
      {
        service: SERVICE.cyclingPower,
        characteristic: CHAR.cyclingPowerMeasurement,
        onData: (b) => {
          try {
            const m = parseCyclingPowerMeasurement(b);
            const now = Date.now();
            this.hub.set('power', Math.max(0, m.powerW), now);
            if (m.crankRevolutions !== undefined && m.crankEventTime !== undefined) {
              this.hub.set('cadence', this.cadence.update(m.crankRevolutions, m.crankEventTime, now), now);
            }
          } catch {
            // ignorar
          }
        },
      },
    ]);
  }

  async setMode(): Promise<void> {
    // sin control
  }
}

/** Pulsómetro estándar (Heart Rate Service). */
export class HeartRateMonitor {
  readonly kind = 'hr' as const;
  readonly connection: DeviceConnection;
  /** Último paquete recibido (aunque sea 0 ppm), para diagnosticar. */
  lastPacketAt: number | null = null;
  lastRawBpm: number | null = null;

  constructor(
    readonly id: string,
    readonly name: string,
    hub: SensorHub,
  ) {
    this.connection = new DeviceConnection(id, [
      {
        service: SERVICE.heartRate,
        characteristic: CHAR.heartRateMeasurement,
        onData: (b) => {
          try {
            const m = parseHeartRateMeasurement(b);
            this.lastPacketAt = Date.now();
            this.lastRawBpm = m.bpm;
            if (m.bpm > 0) hub.set('heartRate', m.bpm, Date.now());
          } catch {
            // ignorar
          }
        },
      },
    ]);
  }
}

export type TrainerDevice = FtmsTrainer | PowerMeter;
