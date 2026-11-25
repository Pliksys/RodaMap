import { mulberry32, noise } from '../util/random';
import type { TrainerCapabilities, TrainerControl, TrainerMode, TrainerReading } from './types';

export type SimulatedRiderProfile =
  /** Potencia fijada a mano (botones +/−). */
  | { kind: 'manual'; powerW: number }
  /** Series: alterna potencia alta y baja. */
  | { kind: 'intervals'; highW: number; lowW: number; highS: number; lowS: number };

export interface SimulatedTrainerOptions {
  profile: SimulatedRiderProfile;
  /** Ruido relativo de la potencia (0.03 = ±3 %). */
  powerNoise?: number;
  /** Constante de tiempo de la respuesta de potencia (s). */
  responseTauS?: number;
  seed?: number;
}

/**
 * Rodillo + ciclista simulados. Se avanza con `update(dt)` desde el bucle
 * principal (no usa temporizadores propios, así es determinista en tests).
 *
 * - Sin control o en simulación: la potencia sigue el perfil del "ciclista".
 * - En ERG: la potencia converge al objetivo del rodillo.
 * - La cadencia baja con la pendiente, como haría un ciclista real.
 */
export class SimulatedTrainer implements TrainerControl {
  readonly capabilities: TrainerCapabilities = { erg: true, simulation: true };

  private profile: SimulatedRiderProfile;
  private mode: TrainerMode = { kind: 'none' };
  private readonly rand: () => number;
  private readonly powerNoise: number;
  private readonly tau: number;
  private timeS = 0;
  private smoothPower = 0;
  private smoothCadence = 0;

  constructor(opts: SimulatedTrainerOptions) {
    this.profile = opts.profile;
    this.powerNoise = opts.powerNoise ?? 0.03;
    this.tau = opts.responseTauS ?? 1.5;
    this.rand = mulberry32(opts.seed ?? 42);
  }

  setProfile(profile: SimulatedRiderProfile): void {
    this.profile = profile;
  }

  getProfile(): SimulatedRiderProfile {
    return this.profile;
  }

  /** Ajuste rápido de potencia en modo manual. */
  adjustManualPower(deltaW: number): void {
    if (this.profile.kind === 'manual') {
      this.profile = { kind: 'manual', powerW: clamp(this.profile.powerW + deltaW, 0, 2000) };
    }
  }

  async setMode(mode: TrainerMode): Promise<void> {
    this.mode = mode;
  }

  getMode(): TrainerMode {
    return this.mode;
  }

  /** Potencia "deseada" antes de la dinámica y el ruido. */
  targetPower(): number {
    if (this.mode.kind === 'erg') return this.mode.targetPowerW;
    const p = this.profile;
    if (p.kind === 'manual') return p.powerW;
    const cycle = p.highS + p.lowS;
    return this.timeS % cycle < p.highS ? p.highW : p.lowW;
  }

  update(dtS: number): TrainerReading {
    this.timeS += dtS;
    const target = this.targetPower();
    const alpha = 1 - Math.exp(-dtS / this.tau);
    this.smoothPower += (target - this.smoothPower) * alpha;
    const power = Math.max(0, this.smoothPower * (1 + noise(this.rand, this.powerNoise)));

    const grade = this.mode.kind === 'simulation' ? this.mode.grade : 0;
    const cadenceTarget = target < 5 ? 0 : clamp(90 - grade * 250, 60, 100);
    this.smoothCadence += (cadenceTarget - this.smoothCadence) * alpha;
    const cadence = this.smoothCadence < 1 ? 0 : this.smoothCadence + noise(this.rand, 1.5);

    return { powerW: Math.round(power), cadenceRpm: Math.round(Math.max(0, cadence)) };
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
