import { describe, expect, it } from 'vitest';
import { decodeTerrarium, toPixel } from '../dem';
import {
  buildCircuit,
  findLoop,
  isMainTrackCandidate,
  orient,
  pathLength,
  rotateToNearest,
  signedArea,
  type OsmWay,
} from '../osm-circuit';
import { densify } from '../build-routes';

// Cuadrado de ~1 km de lado (4 tramos) con un atajo diagonal y un pit lane.
const A = { lat: 40, lon: 0 };
const B = { lat: 40, lon: 0.01174 };
const C = { lat: 40.009, lon: 0.01174 };
const D = { lat: 40.009, lon: 0 };
const way = (id: number, pts: { lat: number; lon: number }[], tags: Record<string, string> = {}): OsmWay => ({
  id,
  tags: { highway: 'raceway', sport: 'motor', ...tags },
  geometry: pts,
});
const square = [
  way(1, [A, B]),
  way(2, [B, C]),
  way(3, [C, D]),
  way(4, [D, A]),
  way(5, [A, C], { name: 'Shortcut 1' }),
  way(6, [{ lat: 40.0005, lon: 0.002 }, { lat: 40.0005, lon: 0.008 }], { name: 'Pit Lane' }),
  way(7, [A, D], { sport: 'karting' }),
];
const perimeter = pathLength([A, B, C, D, A]);

describe('osm-circuit', () => {
  it('descarta pit lane, atajos, karting y motocross', () => {
    expect(square.filter(isMainTrackCandidate).map((w) => w.id)).toEqual([1, 2, 3, 4]);
  });

  it('une los tramos en la vuelta más parecida a la longitud oficial', () => {
    const loop = findLoop(square, { targetLengthM: perimeter });
    expect(pathLength(loop)).toBeCloseTo(perimeter, 0);
    expect(loop[0]).toEqual(loop[loop.length - 1]);
  });

  it('acepta una vía cerrada única', () => {
    const closed = [way(10, [A, B, C, D, A], { name: 'Circuito', oneway: 'yes' })];
    expect(pathLength(findLoop(closed, { targetLengthM: 4000 }))).toBeCloseTo(perimeter, 0);
  });

  it('respeta el sentido único', () => {
    const oneway = [
      way(1, [A, B], { oneway: 'yes' }),
      way(2, [B, C], { oneway: 'yes' }),
      way(3, [C, D], { oneway: 'yes' }),
      way(4, [A, D], { oneway: 'yes' }), // al revés: no se puede cerrar
    ];
    expect(() => findLoop(oneway, { targetLengthM: perimeter })).toThrow();
  });

  it('orienta en horario/antihorario', () => {
    const ccw = [A, B, C, D, A];
    expect(signedArea(ccw)).toBeGreaterThan(0);
    expect(signedArea(orient(ccw, 'cw'))).toBeLessThan(0);
    expect(orient(ccw, 'ccw')).toBe(ccw);
  });

  it('empieza a la altura del pit lane', () => {
    const c = buildCircuit(square, { targetLengthM: perimeter, direction: 'ccw' });
    // El pit lane está junto al lado A-B: el inicio debe ser un punto de ese lado.
    expect(c[0]!.lat).toBeCloseTo(40, 6);
    expect(c[0]).toEqual(c[c.length - 1]);
    expect(signedArea(c)).toBeGreaterThan(0);
  });

  it('rotateToNearest conserva la vuelta cerrada', () => {
    const r = rotateToNearest([A, B, C, D, A], C);
    expect(r).toEqual([C, D, A, B, C]);
  });

  it('densify limita la separación entre puntos', () => {
    const d = densify([A, B], 100);
    for (let i = 1; i < d.length; i++) expect(pathLength([d[i - 1]!, d[i]!])).toBeLessThanOrEqual(100);
    expect(d[0]).toEqual(A);
    expect(d[d.length - 1]).toEqual(B);
  });
});

describe('dem', () => {
  it('decodifica Terrarium', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(128, 100, 128)).toBe(100.5);
    expect(decodeTerrarium(127, 255, 0)).toBe(-1);
  });

  it('proyecta a píxeles Web Mercator', () => {
    const p = toPixel({ lat: 0, lon: 0 }, 0);
    expect(p.x).toBeCloseTo(128, 6);
    expect(p.y).toBeCloseTo(128, 6);
    expect(toPixel({ lat: 0, lon: 180 }, 1).x).toBeCloseTo(512, 6);
  });
});
