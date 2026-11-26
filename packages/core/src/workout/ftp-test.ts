import type { FtpTest } from './library';

/**
 * Mejor potencia media en una ventana de `windowS` segundos sobre una serie
 * a 1 Hz (los huecos cuentan como 0 W). null si no hay datos suficientes.
 */
export function bestAveragePower(powerPerSecond: readonly (number | null)[], windowS: number): number | null {
  if (windowS <= 0 || powerPerSecond.length < windowS) return null;
  let sum = 0;
  for (let i = 0; i < windowS; i++) sum += powerPerSecond[i] ?? 0;
  let best = sum;
  for (let i = windowS; i < powerPerSecond.length; i++) {
    sum += (powerPerSecond[i] ?? 0) - (powerPerSecond[i - windowS] ?? 0);
    if (sum > best) best = sum;
  }
  return best / windowS;
}

export interface FtpEstimate {
  ftpW: number;
  /** Potencia de referencia usada (mejor minuto o mejor 20′). */
  basisW: number;
  basis: 'best1min' | 'best20min';
}

/**
 * FTP estimado a partir de un test:
 * - rampa: 75 % de la mejor potencia en 1 minuto;
 * - 20′: 95 % de la mejor media de 20 minutos.
 */
export function estimateFtp(test: FtpTest, powerPerSecond: readonly (number | null)[]): FtpEstimate | null {
  if (test === 'ramp') {
    const best = bestAveragePower(powerPerSecond, 60);
    return best == null || best <= 0 ? null : { ftpW: Math.round(best * 0.75), basisW: Math.round(best), basis: 'best1min' };
  }
  const best = bestAveragePower(powerPerSecond, 20 * 60);
  return best == null || best <= 0 ? null : { ftpW: Math.round(best * 0.95), basisW: Math.round(best), basis: 'best20min' };
}
