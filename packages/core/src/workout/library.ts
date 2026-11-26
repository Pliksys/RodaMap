import type { WorkoutBlock } from './blocks';
import { blocksToSteps } from './blocks';
import type { Workout } from './model';

/** Tipos de la biblioteca (en orden de intensidad). */
export const WORKOUT_CATEGORIES = [
  'Recuperación',
  'Resistencia (Z2)',
  'Tempo',
  'Sweet Spot',
  'Umbral',
  'VO2max',
  'Anaeróbico',
  'Sprints',
  'Tests',
] as const;
export type WorkoutCategory = (typeof WORKOUT_CATEGORIES)[number];

export type FtpTest = 'ramp' | 'ftp20';

export interface LibraryWorkout extends Workout {
  id: string;
  category: WorkoutCategory;
  /** Si es un test de FTP, cómo se calcula el resultado. */
  test?: FtpTest;
}

const min = (m: number) => Math.round(m * 60);
const wu = (m = 10, from = 0.45, to = 0.7): WorkoutBlock => ({ type: 'warmup', durationS: min(m), from, to });
const cd = (m = 8, from = 0.6, to = 0.4): WorkoutBlock => ({ type: 'cooldown', durationS: min(m), from, to });
const ss = (m: number, p: number): WorkoutBlock => ({ type: 'steady', durationS: min(m), power: p });
const iv = (reps: number, onM: number, onP: number, offM: number, offP = 0.5): WorkoutBlock => ({
  type: 'intervals',
  reps,
  onS: min(onM),
  onPower: onP,
  offS: min(offM),
  offPower: offP,
});

const def = (
  id: string,
  category: WorkoutCategory,
  name: string,
  description: string,
  blocks: WorkoutBlock[],
  test?: FtpTest,
): LibraryWorkout => ({ id, category, name, description, format: 'mapride', steps: blocksToSteps(blocks), test });

/** Test de rampa: escalones de 1 min que suben un 6 % del FTP hasta no poder más. */
const rampSteps: WorkoutBlock[] = Array.from({ length: 20 }, (_, i) => ss(1, 0.5 + 0.06 * i));

/** Entrenos de la biblioteca MapRide (potencias en fracción del FTP). */
export const LIBRARY: LibraryWorkout[] = [
  def('rec-30', 'Recuperación', 'Piernas sueltas 30′', 'Rodaje muy suave para recuperar tras un día duro.', [wu(5, 0.4, 0.5), ss(20, 0.5), cd(5, 0.5, 0.4)]),
  def('rec-45-cad', 'Recuperación', 'Recuperación con cadencia 45′', 'Suave, con bloques de cadencia alta para soltar piernas.', [wu(8, 0.4, 0.55), iv(5, 2, 0.55, 3, 0.5), cd(12, 0.5, 0.4)]),
  def('z2-60', 'Resistencia (Z2)', 'Base aeróbica 60′', 'Una hora en Z2: la base de todo.', [wu(10), ss(42, 0.68), cd(8)]),
  def('z2-90', 'Resistencia (Z2)', 'Base aeróbica 90′', 'Fondo largo a ritmo constante.', [wu(10), ss(72, 0.7), cd(8)]),
  def('z2-60-ondas', 'Resistencia (Z2)', 'Z2 con ondas 60′', 'Z2 con subidas cortas a tempo para no aburrirse.', [wu(10), iv(6, 3, 0.82, 4, 0.68), cd(8)]),
  def('tempo-3x10', 'Tempo', 'Tempo 3×10′', 'Ritmo sostenido "cómodamente duro".', [wu(12), iv(3, 10, 0.82, 4, 0.55), cd(10)]),
  def('tempo-2x20', 'Tempo', 'Tempo 2×20′', 'Dos bloques largos de tempo.', [wu(12), iv(2, 20, 0.8, 5, 0.55), cd(8)]),
  def('ss-3x10', 'Sweet Spot', 'Sweet Spot 3×10′', 'El clásico para subir el FTP con poco tiempo.', [wu(10), iv(3, 10, 0.9, 5, 0.55), cd(10)]),
  def('ss-2x15', 'Sweet Spot', 'Sweet Spot 2×15′', 'Bloques más largos al 90 %.', [wu(10), iv(2, 15, 0.9, 5, 0.55), cd(10)]),
  def('ss-over-under', 'Sweet Spot', 'Over-unders 3×9′', 'Alterna 2′ al 88 % y 1′ al 105 % dentro de cada bloque.', [
    wu(10),
    ...Array.from({ length: 3 }, () => [iv(3, 2, 0.88, 1, 1.05), ss(5, 0.5)]).flat(),
    cd(8),
  ]),
  def('thr-2x20', 'Umbral', 'Umbral 2×20′', 'Dos bloques al FTP. Duro pero clave.', [wu(12), iv(2, 20, 0.97, 8, 0.55), cd(10)]),
  def('thr-4x8', 'Umbral', 'Umbral 4×8′', 'Bloques de 8′ un poco por encima del FTP.', [wu(12), iv(4, 8, 1.02, 4, 0.55), cd(10)]),
  def('thr-3x12', 'Umbral', 'Umbral 3×12′', 'Bloques de 12′ al 95–100 %.', [wu(12), iv(3, 12, 0.98, 5, 0.55), cd(10)]),
  def('vo2-5x4', 'VO2max', 'VO2max 5×4′', 'Cinco series de 4′ al 115 %.', [wu(12), iv(5, 4, 1.15, 4, 0.5), cd(10)]),
  def('vo2-4x5', 'VO2max', 'VO2max 4×5′', 'Series de 5′ al 112 %.', [wu(12), iv(4, 5, 1.12, 5, 0.5), cd(10)]),
  def('vo2-3030', 'VO2max', '30/30 Billat 3×8', 'Tres series de 8 × (30″ al 125 % / 30″ al 50 %).', [
    wu(12),
    ...Array.from({ length: 3 }, () => [iv(8, 0.5, 1.25, 0.5, 0.5), ss(5, 0.5)]).flat(),
    cd(8),
  ]),
  def('ana-8x1', 'Anaeróbico', 'Anaeróbico 8×1′', 'Un minuto muy fuerte (140 %), recuperación larga.', [wu(15), iv(8, 1, 1.4, 3, 0.45), cd(10)]),
  def('ana-6x2', 'Anaeróbico', 'Anaeróbico 6×2′', 'Dos minutos al 125 %.', [wu(15), iv(6, 2, 1.25, 4, 0.45), cd(10)]),
  def('spr-10x15', 'Sprints', 'Sprints 10×15″', 'Sprints cortos al máximo (en ERG, 200 %).', [wu(15), iv(10, 0.25, 2, 2.75, 0.45), cd(10)]),
  def('spr-6x30', 'Sprints', 'Sprints 6×30″', 'Sprints de 30″ al 170 %.', [wu(15), iv(6, 0.5, 1.7, 4.5, 0.45), cd(10)]),
  def('test-ramp', 'Tests', 'Test de rampa', 'Escalones de 1′ que suben un 6 % del FTP. Pedalea hasta no poder más y pulsa Terminar. FTP ≈ 75 % del mejor minuto.', [wu(5, 0.4, 0.5), ...rampSteps], 'ramp'),
  def('test-ftp20', 'Tests', 'Test de FTP 20′', '20 minutos a tope (bloque libre: tú marcas el ritmo en modo pendiente). FTP ≈ 95 % de la media de 20′.', [
    wu(10, 0.45, 0.7),
    iv(3, 1, 1.05, 1, 0.5),
    ss(5, 0.5),
    { type: 'steady', durationS: 5 * 60, power: 1.05 },
    ss(10, 0.5),
    { type: 'free', durationS: 20 * 60 },
    cd(10, 0.5, 0.4),
  ], 'ftp20'),
];
