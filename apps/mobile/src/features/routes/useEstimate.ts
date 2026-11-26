import { useCallback } from 'react';
import { estimateRideTimeS, type ProfilePoint } from '@mapride/core';
import { physicsFromSettings, useSettings } from '../../state/settings';

/** Tiempo estimado de una ruta al 75 % del FTP con el modelo físico. */
export function useEstimate(): (profile: ProfilePoint[]) => number | null {
  const settings = useSettings((s) => s.settings);
  return useCallback(
    (profile: ProfilePoint[]) =>
      profile.length > 1 ? estimateRideTimeS(profile, settings.ftpW * 0.75, physicsFromSettings(settings)) : null,
    [settings],
  );
}
