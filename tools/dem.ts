/**
 * Elevación desde las teselas abiertas "Terrarium" de AWS (Mapzen/Tilezen).
 * elevación = R·256 + G + B/256 − 32768 (m). Interpolación bilineal.
 */
import { PNG } from 'pngjs';
import type { LatLng } from '@mapride/core';

const TILE_URL = process.env.TERRARIUM_URL ?? 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const ZOOM = 14;
const SIZE = 256;

export const decodeTerrarium = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

/** Coordenadas de píxel globales (no enteras) en el zoom dado. */
export function toPixel(p: LatLng, z = ZOOM): { x: number; y: number } {
  const n = 2 ** z * SIZE;
  const x = ((p.lon + 180) / 360) * n;
  const lat = (p.lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n;
  return { x, y };
}

export class DemSampler {
  private readonly tiles = new Map<string, Promise<PNG>>();

  private tile(tx: number, ty: number): Promise<PNG> {
    const k = `${tx}/${ty}`;
    let t = this.tiles.get(k);
    if (!t) {
      const url = TILE_URL.replace('{z}', String(ZOOM)).replace('{x}', String(tx)).replace('{y}', String(ty));
      t = fetch(url, { signal: AbortSignal.timeout(60_000) }).then(async (res) => {
        if (!res.ok) throw new Error(`DEM ${url}: ${res.status}`);
        return PNG.sync.read(Buffer.from(await res.arrayBuffer()));
      });
      this.tiles.set(k, t);
    }
    return t;
  }

  private async pixel(px: number, py: number): Promise<number> {
    const tx = Math.floor(px / SIZE);
    const ty = Math.floor(py / SIZE);
    const png = await this.tile(tx, ty);
    const i = ((py - ty * SIZE) * SIZE + (px - tx * SIZE)) * 4;
    return decodeTerrarium(png.data[i]!, png.data[i + 1]!, png.data[i + 2]!);
  }

  async elevation(p: LatLng): Promise<number> {
    const { x, y } = toPixel(p);
    const x0 = Math.floor(x - 0.5);
    const y0 = Math.floor(y - 0.5);
    const fx = x - 0.5 - x0;
    const fy = y - 0.5 - y0;
    const [a, b, c, d] = await Promise.all([
      this.pixel(x0, y0),
      this.pixel(x0 + 1, y0),
      this.pixel(x0, y0 + 1),
      this.pixel(x0 + 1, y0 + 1),
    ]);
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  }
}
