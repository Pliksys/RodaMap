/**
 * Potencia normalizada (Coggan): media móvil de 30 s, a la cuarta potencia,
 * media y raíz cuarta. Serie a 1 Hz; los huecos cuentan como 0 W.
 */
export function normalizedPower(powerPerSecond: readonly (number | null)[]): number | null {
  const n = powerPerSecond.length;
  if (n < 30) return null;
  let sum = 0;
  for (let i = 0; i < 30; i++) sum += powerPerSecond[i] ?? 0;
  let acc = (sum / 30) ** 4;
  let count = 1;
  for (let i = 30; i < n; i++) {
    sum += (powerPerSecond[i] ?? 0) - (powerPerSecond[i - 30] ?? 0);
    acc += (sum / 30) ** 4;
    count += 1;
  }
  return (acc / count) ** 0.25;
}

/** Trabajo mecánico (kJ) a partir de potencia por segundo. */
export const workKj = (powerPerSecond: readonly (number | null)[]): number =>
  powerPerSecond.reduce<number>((s, p) => s + (p ?? 0), 0) / 1000;
