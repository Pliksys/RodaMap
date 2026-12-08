import { describe, expect, it } from 'vitest';
import {
  approach,
  climbCategory,
  climbStatus,
  detectClimbs,
  dynamicCameraTarget,
  ghostGap,
  ghostTimeAt,
  ghostTrack,
  gradeColor,
  gradeSegments,
  kmMarkers,
  pickGhost,
  processRoute,
  routeSlice,
} from '../src';

/** Ruta recta hacia el norte con un perfil dado por tramos [longitud m, pendiente]. */
function routeFrom(parts: [number, number][]) {
  const pts = [];
  let d = 0;
  let e = 100;
  pts.push({ lat: 39, lon: -0.4, ele: e });
  for (const [len, g] of parts) {
    for (let x = 10; x <= len; x += 10) {
      d += 10;
      e += 10 * g;
      pts.push({ lat: 39 + d / 111_195, lon: -0.4, ele: e });
    }
  }
  return processRoute(pts);
}

describe('subidas', () => {
  const r = routeFrom([
    [2000, 0],
    [3000, 0.06],
    [300, 0],
    [200, 0.05], // repecho pequeño (10 m): no cuenta
    [1500, -0.05],
    [1000, 0],
  ]);
  const climbs = detectClimbs(r);

  it('detecta el puerto y descarta el repecho', () => {
    expect(climbs).toHaveLength(1);
    const c = climbs[0]!;
    expect(c.startM).toBeGreaterThan(1700);
    expect(c.startM).toBeLessThan(2300);
    expect(c.gainM).toBeGreaterThan(170);
    expect(c.avgGrade).toBeGreaterThan(0.05);
    expect(c.avgGrade).toBeLessThan(0.07);
  });

  it('un descanso corto no parte la subida', () => {
    const r2 = routeFrom([
      [500, 0],
      [2000, 0.07],
      [200, -0.02],
      [2000, 0.07],
      [500, 0],
    ]);
    const cs = detectClimbs(r2);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.lengthM).toBeGreaterThan(4000);
  });

  it('categorías', () => {
    expect(climbCategory(1000, 0.03)).toBeNull();
    expect(climbCategory(3000, 0.06)).toBe('3');
    expect(climbCategory(13_800, 0.081)).toBe('HC');
  });

  it('estado: antes y durante', () => {
    const c = climbs[0]!;
    expect(climbStatus(r, climbs, c.startM - 2000)).toBeNull();
    const ahead = climbStatus(r, climbs, c.startM - 400);
    expect(ahead).toMatchObject({ kind: 'ahead' });
    if (ahead?.kind === 'ahead') expect(ahead.inM).toBeCloseTo(400, 0);
    const on = climbStatus(r, climbs, c.startM + c.lengthM / 2);
    expect(on?.kind).toBe('on');
    if (on?.kind === 'on') {
      expect(on.progress).toBeCloseTo(0.5, 1);
      expect(on.remainingGainM).toBeGreaterThan(70);
    }
    expect(climbStatus(r, climbs, c.endM + 10)).toBeNull();
  });

  it('sin elevación no hay subidas', () => {
    const flat = processRoute([
      { lat: 39, lon: -0.4 },
      { lat: 39.05, lon: -0.4 },
    ]);
    expect(detectClimbs(flat)).toEqual([]);
  });
});

describe('capas del mapa', () => {
  const r = routeFrom([
    [1000, 0],
    [1000, 0.09],
    [1000, -0.04],
  ]);

  it('colores por pendiente', () => {
    expect(gradeColor(0)).toBe('#34d399');
    expect(gradeColor(0.09)).toBe('#ef4444');
    expect(gradeColor(-0.05)).toBe('#60a5fa');
  });

  it('tramos: se juntan los del mismo color y cubren toda la ruta', () => {
    const segs = gradeSegments(r);
    expect(segs.length).toBeGreaterThanOrEqual(3);
    expect(segs.length).toBeLessThan(10);
    expect(segs[0]!.color).toBe('#34d399');
    expect(segs.some((s) => s.color === '#ef4444')).toBe(true);
    const first = segs[0]!.coordinates[0]!;
    const lastSeg = segs[segs.length - 1]!;
    expect(first).toEqual([r.lon[0], r.lat[0]]);
    expect(lastSeg.coordinates[lastSeg.coordinates.length - 1]).toEqual([r.lon[r.lon.length - 1], r.lat[r.lat.length - 1]]);
  });

  it('trozo recorrido acaba en la posición exacta', () => {
    const s = routeSlice(r, 0, 1234);
    const endLat = s[s.length - 1]![1];
    expect((endLat - 39) * 111_195).toBeCloseTo(1234, -1);
    expect(routeSlice(r, 0, 0)).toHaveLength(2);
  });

  it('marcas de km', () => {
    expect(kmMarkers(r).map((m) => m.label)).toEqual(['1', '2']);
  });
});

describe('fantasma', () => {
  // 10 m/s constante durante 100 s, con una parada de 10 s a los 50 s.
  const samples = [];
  for (let t = 0; t <= 110; t++) samples.push({ elapsedS: t, distanceM: t < 50 ? t * 10 : t < 60 ? 500 : (t - 10) * 10 });
  const g = ghostTrack(samples);

  it('distancia y tiempo', () => {
    expect(ghostTimeAt(g, 250)).toBeCloseTo(25);
    expect(ghostTimeAt(g, 5000)).toBeNull();
  });

  it('diferencia: por delante y por detrás', () => {
    const behind = ghostGap(g, 30, 200); // el fantasma va por 300 m
    expect(behind.aheadM).toBeCloseTo(100);
    expect(behind.timeS).toBeCloseTo(10);
    const ahead = ghostGap(g, 30, 350);
    expect(ahead.aheadM).toBeCloseTo(-50);
    expect(ahead.timeS).toBeCloseTo(-5);
  });

  it('elige la más rápida que completó la ruta', () => {
    const c = [
      { id: 'a', elapsedS: 900, distanceM: 5000 },
      { id: 'b', elapsedS: 1200, distanceM: 10_000 },
      { id: 'c', elapsedS: 1100, distanceM: 10_050 },
    ];
    expect(pickGhost(c, 10_000)?.id).toBe('c');
    expect(pickGhost(c.slice(0, 1), 10_000)).toBeNull();
  });
});

describe('cámara dinámica', () => {
  it('se acerca e inclina en subida y se aleja rápido', () => {
    const base = { baseZoom: 16.5, basePitch: 50 };
    const flat = dynamicCameraTarget({ ...base, grade: 0, speedMs: 6 });
    expect(flat).toEqual({ zoom: 16.5, pitch: 50 });
    const up = dynamicCameraTarget({ ...base, grade: 0.1, speedMs: 3 });
    expect(up.zoom).toBeCloseTo(17.1);
    expect(up.pitch).toBe(62);
    // Con la vista muy inclinada no se pasa de 78° ni baja de lo elegido.
    expect(dynamicCameraTarget({ baseZoom: 16.5, basePitch: 75, grade: 0.1, speedMs: 5 }).pitch).toBe(78);
    expect(dynamicCameraTarget({ baseZoom: 16.5, basePitch: 80, grade: 0.1, speedMs: 5 }).pitch).toBe(80);
    const fast = dynamicCameraTarget({ ...base, grade: -0.05, speedMs: 15 });
    expect(fast.zoom).toBeLessThan(16);
  });

  it('suavizado', () => {
    expect(approach(0, 10, 1, 1)).toBeCloseTo(6.32, 1);
    expect(approach(0, 10, 1, 0)).toBe(10);
  });
});
