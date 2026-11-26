import type { Workout, WorkoutStep } from '../../workout/model';
import { WorkoutParseError } from './zwo';

/**
 * .erg (vatios) y .mrc (porcentaje de FTP): tabla de puntos `minutos valor`
 * en [COURSE DATA]. Cada par de puntos consecutivos con tiempos distintos es
 * un paso (rampa si los valores difieren); dos puntos en el mismo minuto son
 * un salto.
 */
export function parseErgMrc(text: string, format: 'erg' | 'mrc'): Workout {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const header = new Map<string, string>();
  const points: { min: number; value: number }[] = [];
  const messages: { min: number; message: string }[] = [];
  let section: 'none' | 'header' | 'data' | 'text' = 'none';
  let unitsPercent = format === 'mrc';

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === '[COURSE HEADER]') section = 'header';
    else if (upper === '[COURSE DATA]') section = 'data';
    else if (upper === '[COURSE TEXT]') section = 'text';
    else if (upper.startsWith('[END')) section = 'none';
    else if (!line || line.startsWith(';')) continue;
    else if (section === 'header') {
      const eq = line.indexOf('=');
      if (eq > 0) header.set(line.slice(0, eq).trim().toUpperCase(), line.slice(eq + 1).trim());
      else if (/MINUTES\s+PERCENT/i.test(line)) unitsPercent = true;
      else if (/MINUTES\s+WATTS/i.test(line)) unitsPercent = false;
    } else if (section === 'data') {
      const [m, v] = line.split(/[\s,;]+/).map((x) => Number.parseFloat(x));
      if (Number.isFinite(m) && Number.isFinite(v)) points.push({ min: m!, value: v! });
    } else if (section === 'text') {
      const parts = line.split('\t');
      const sec = Number.parseFloat(parts[0] ?? '');
      if (Number.isFinite(sec) && parts[1]) messages.push({ min: sec / 60, message: parts[1].trim() });
    }
  }
  if (points.length < 2) throw new WorkoutParseError(`El .${format} no tiene datos en [COURSE DATA]`);

  const steps: WorkoutStep[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const durationS = Math.round((b.min - a.min) * 60);
    if (durationS <= 0) continue;
    const target = unitsPercent
      ? { kind: 'ftp' as const, start: a.value / 100, end: b.value / 100 }
      : { kind: 'watts' as const, start: a.value, end: b.value };
    const texts = messages
      .filter((m) => m.min >= a.min && m.min < b.min)
      .map((m) => ({ offsetS: Math.round((m.min - a.min) * 60), message: m.message }));
    steps.push({ durationS, target, intensity: 'active', texts: texts.length ? texts : undefined });
  }
  if (steps.length === 0) throw new WorkoutParseError(`El .${format} no tiene tramos con duración`);
  const name = header.get('DESCRIPTION') || header.get('FILE NAME') || 'Entreno sin nombre';
  return { name: name.replace(/\.(erg|mrc)$/i, ''), format, steps };
}
