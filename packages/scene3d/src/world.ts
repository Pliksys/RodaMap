import type { Dem } from './dem';
import type { SceneRoute } from './config';

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Mundo en metros locales: x hacia el este, z hacia el sur (en Three.js "delante"
 * es -z), y = altitud real. Guarda la carretera y responde "¿a qué altura está el
 * suelo aquí?" mezclando el relieve con la plataforma de la carretera.
 */
export class World {
  readonly lat0: number;
  readonly lon0: number;
  private readonly kx: number;
  private readonly kz = 110_574;
  readonly n: number;
  readonly rx: Float32Array;
  readonly ry: Float32Array;
  readonly rz: Float32Array;
  readonly dist: Float32Array;
  readonly grade: Float32Array;
  /** Rumbo (rad) y curvatura (1/m) en cada punto. */
  readonly heading: Float32Array;
  readonly curvature: Float32Array;
  /** Hasta dónde llega el arcén por cada lado (m), limitado en las curvas cerradas. */
  readonly reachLeft: Float32Array;
  readonly reachRight: Float32Array;
  readonly totalM: number;
  readonly minY: number;
  readonly maxY: number;
  private readonly buckets = new Map<string, number[]>();
  private static readonly CELL = 25;

  constructor(
    route: SceneRoute,
    private readonly dem: Dem | null,
    /** Semiancho de la franja que se adapta a la carretera (m). */
    readonly corridorM: number,
  ) {
    const n = route.lat.length;
    this.n = n;
    this.lat0 = route.lat.reduce((a, b) => a + b, 0) / n;
    this.lon0 = route.lon.reduce((a, b) => a + b, 0) / n;
    this.kx = 111_320 * Math.cos((this.lat0 * Math.PI) / 180);
    this.rx = new Float32Array(n);
    this.ry = new Float32Array(n);
    this.rz = new Float32Array(n);
    this.dist = Float32Array.from(route.dist);
    this.grade = Float32Array.from(route.grade);
    this.totalM = route.totalDistanceM;
    for (let i = 0; i < n; i++) {
      const [x, z] = this.toLocal(route.lat[i]!, route.lon[i]!);
      this.rx[i] = x;
      this.rz[i] = z;
    }
    // Altura de la carretera: el relieve bajo ella, suavizado a lo largo de la ruta
    // (así encaja con el terreno). Sin relieve, la elevación de la propia ruta.
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const h = dem ? dem.height(route.lat[i]!, route.lon[i]!) : NaN;
      raw[i] = Number.isFinite(h) ? h : route.ele[i]!;
    }
    const half = 8;
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) { s += raw[k]!; c++; }
      this.ry[i] = s / c;
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, this.ry[i]!); hi = Math.max(hi, this.ry[i]!); }
    this.minY = lo;
    this.maxY = hi;

    this.heading = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      this.heading[i] = Math.atan2(this.rx[b]! - this.rx[a]!, -(this.rz[b]! - this.rz[a]!));
    }
    this.curvature = new Float32Array(n);
    for (let i = 1; i < n - 1; i++) {
      let dh = this.heading[i + 1]! - this.heading[i - 1]!;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const ds = this.dist[i + 1]! - this.dist[i - 1]! || 1;
      this.curvature[i] = dh / ds;
    }
    // Alcance del arcén: por el lado interior de una curva no puede pasar del radio.
    const reachL = new Float32Array(n).fill(corridorM);
    const reachR = new Float32Array(n).fill(corridorM);
    for (let i = 0; i < n; i++) {
      const k = this.curvature[i]!;
      if (Math.abs(k) < 1e-6) continue;
      const lim = Math.max(6, 0.75 / Math.abs(k));
      // curvatura positiva = gira a la derecha → el interior es la derecha
      if (k > 0) reachR[i] = Math.min(corridorM, lim);
      else reachL[i] = Math.min(corridorM, lim);
    }
    const minFilter = (src: Float32Array) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let m = Infinity;
        for (let k = Math.max(0, i - 6); k <= Math.min(n - 1, i + 6); k++) m = Math.min(m, src[k]!);
        out[i] = m;
      }
      return out;
    };
    this.reachLeft = minFilter(reachL);
    this.reachRight = minFilter(reachR);

    for (let i = 0; i < n; i++) {
      const key = this.key(this.rx[i]!, this.rz[i]!);
      const list = this.buckets.get(key);
      if (list) list.push(i);
      else this.buckets.set(key, [i]);
    }
  }

  toLocal(lat: number, lon: number): [number, number] {
    return [(lon - this.lon0) * this.kx, -(lat - this.lat0) * this.kz];
  }

  toLatLon(x: number, z: number): [number, number] {
    return [this.lat0 - z / this.kz, this.lon0 + x / this.kx];
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / World.CELL)},${Math.floor(z / World.CELL)}`;
  }

  /** Altura del relieve (sin carretera). */
  terrain(x: number, z: number): number {
    if (this.dem) {
      const [lat, lon] = this.toLatLon(x, z);
      const h = this.dem.height(lat, lon);
      if (Number.isFinite(h)) return h;
    }
    const near = this.nearest(x, z, 400);
    return near ? this.ry[near.i]! - 2 : this.minY - 50;
  }

  /** Punto de la carretera más cercano dentro de `radius` (con distancia lateral con signo: + a la derecha). */
  nearest(x: number, z: number, radius: number): { i: number; d: number; side: number } | null {
    const C = World.CELL;
    const r = Math.ceil(radius / C);
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best = radius * radius, bi = -1;
    for (let a = -r; a <= r; a++) {
      for (let b = -r; b <= r; b++) {
        const list = this.buckets.get(`${cx + a},${cz + b}`);
        if (!list) continue;
        for (const i of list) {
          const dx = this.rx[i]! - x, dz = this.rz[i]! - z, d = dx * dx + dz * dz;
          if (d < best) { best = d; bi = i; }
        }
      }
    }
    if (bi < 0) return null;
    const h = this.heading[bi]!;
    // vector "derecha" del rumbo h (adelante = (sin h, -cos h))
    const side = (x - this.rx[bi]!) * Math.cos(h) + (z - this.rz[bi]!) * Math.sin(h);
    return { i: bi, d: Math.sqrt(best), side };
  }

  /** Altura del suelo: plataforma de la carretera que se funde con el relieve hacia fuera. */
  ground(x: number, z: number): number {
    const t = this.terrain(x, z);
    const near = this.nearest(x, z, this.corridorM);
    if (!near) return t;
    return this.blend(this.ry[near.i]!, t, near.d);
  }

  blend(roadY: number, terrainY: number, d: number): number {
    const w = smoothstep((d - 4.5) / (this.corridorM - 4.5));
    return roadY * (1 - w) + terrainY * w;
  }

  /** Posición, rumbo, pendiente y altura de la carretera a `d` metros. */
  at(d: number): { x: number; y: number; z: number; heading: number; i: number; t: number } {
    const step = this.dist[1]! - this.dist[0]! || 10;
    const dd = Math.max(0, Math.min(this.totalM, d));
    let i = Math.min(this.n - 2, Math.floor(dd / step));
    while (i > 0 && this.dist[i]! > dd) i--;
    while (i < this.n - 2 && this.dist[i + 1]! < dd) i++;
    const span = this.dist[i + 1]! - this.dist[i]! || 1;
    const t = (dd - this.dist[i]!) / span;
    const lerp = (a: Float32Array) => a[i]! + (a[i + 1]! - a[i]!) * t;
    let dh = this.heading[i + 1]! - this.heading[i]!;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return { x: lerp(this.rx), y: lerp(this.ry), z: lerp(this.rz), heading: this.heading[i]! + dh * t, i, t };
  }
}
