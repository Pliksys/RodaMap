import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { encodeActivityFit, fitFileName, type RideSample } from '@mapride/core';

/**
 * Genera el .fit de una actividad y abre la hoja de compartir del sistema
 * (Garmin Connect, Strava, TrainingPeaks, Archivos, correo…).
 */
export async function shareActivityFit(a: {
  name: string;
  startedAt: number;
  samples: RideSample[];
  /** Sin GPS si la actividad fue sin mapa. */
  includePosition: boolean;
  ftpW: number;
}): Promise<void> {
  const bytes = encodeActivityFit({ samples: a.samples, includePosition: a.includePosition, ftpW: a.ftpW });
  const file = new File(Paths.cache, fitFileName(a.name, a.startedAt));
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Compartir no está disponible en este dispositivo');
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/vnd.ant.fit',
    UTI: 'public.data',
    dialogTitle: 'Exportar actividad .fit',
  });
}
