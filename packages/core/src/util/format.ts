/** Formateadores para la UI (es-ES, sistema métrico). */

const pad = (n: number) => String(n).padStart(2, '0');

/** 3725 → "1:02:05"; 125 → "02:05". */
export function formatDuration(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Metros → "12,3 km" (o "850 m" por debajo de 1 km si `shortInMeters`). */
export function formatDistance(m: number, shortInMeters = false): string {
  if (shortInMeters && m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 100_000 ? 1 : 0).replace('.', ',')} km`;
}

export const msToKmh = (ms: number): number => ms * 3.6;

/** 0.0734 → "7,3 %" */
export function formatGrade(grade: number): string {
  const pct = grade * 100;
  const v = Math.abs(pct) < 0.05 ? 0 : pct;
  return `${v.toFixed(1).replace('.', ',')} %`;
}
