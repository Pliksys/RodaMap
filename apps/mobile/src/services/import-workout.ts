import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { parseWorkoutFile, WORKOUT_EXTENSIONS, WorkoutParseError } from '@mapride/core';
import { saveWorkout } from '../db/workouts';
import { newId } from '../util/id';

export type WorkoutImportResult = { status: 'imported'; id: string; name: string } | { status: 'canceled' };

/** Importa un entreno .zwo, .erg, .mrc o .fit (p. ej. exportado de TrainingPeaks). */
export async function pickAndImportWorkout(db: SQLiteDatabase): Promise<WorkoutImportResult> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return { status: 'canceled' };
  const asset = res.assets[0];
  const ext = asset.name.split('.').pop()?.toLowerCase() ?? '';
  if (!(WORKOUT_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new WorkoutParseError(`Formato no soportado: .${ext} (usa .zwo, .erg, .mrc o .fit)`);
  }
  const file = new File(asset.uri);
  // Texto para .zwo/.erg/.mrc (Hermes puede no tener TextDecoder); binario para .fit.
  const content = ext === 'fit' ? await file.bytes() : await file.text();
  const workout = parseWorkoutFile(asset.name, content);

  const id = `import:${newId()}`;
  const dir = new Directory(Paths.document, 'workouts');
  if (!dir.exists) dir.create({ intermediates: true });
  const original = new File(dir, `${id.replace(':', '_')}.${ext}`);
  await original.write(content);

  const name = workout.name && workout.name !== 'Entreno sin nombre' ? workout.name : asset.name.replace(/\.[^.]+$/, '');
  await saveWorkout(db, { ...workout, name, id, origin: 'imported', originalPath: original.uri });
  return { status: 'imported', id, name };
}
