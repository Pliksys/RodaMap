/**
 * Modelo digital de elevación: teselas Terrarium de AWS (gratis, sin clave,
 * con CORS). Se cargan en un canvas y se decodifican a metros.
 */
const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const lon2x = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

export interface Dem {
  /** Altura en metros (NaN si cae fuera de lo descargado). */
  height(lat: number, lon: number): number;
  /** Metros por píxel aproximados. */
  resolutionM: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo descargar ${url}`));
    img.src = url;
  });
}

export async function loadDem(
  bbox: { west: number; south: number; east: number; north: number },
  onProgress: (done: number, total: number) => void,
  maxTiles = 20,
): Promise<Dem> {
  let z = 13;
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (; z >= 8; z--) {
    x0 = Math.floor(lon2x(bbox.west, z));
    x1 = Math.floor(lon2x(bbox.east, z));
    y0 = Math.floor(lat2y(bbox.north, z));
    y1 = Math.floor(lat2y(bbox.south, z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= maxTiles) break;
  }
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1, total = cols * rows;
  const canvas = document.createElement('canvas');
  canvas.width = cols * 256;
  canvas.height = rows * 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let done = 0;
  onProgress(0, total);
  const jobs: Promise<void>[] = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      jobs.push(
        loadImage(TILE_URL(z, tx, ty)).then((img) => {
          ctx.drawImage(img, (tx - x0) * 256, (ty - y0) * 256);
          onProgress(++done, total);
        }),
      );
    }
  }
  await Promise.all(jobs);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const W = canvas.width, H = canvas.height;
  const heights = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) heights[i] = data[i * 4]! * 256 + data[i * 4 + 1]! + data[i * 4 + 2]! / 256 - 32768;

  const midLat = (bbox.north + bbox.south) / 2;
  const resolutionM = (40_075_016 * Math.cos((midLat * Math.PI) / 180)) / (256 * 2 ** z);
  return {
    resolutionM,
    height(lat, lon) {
      const px = (lon2x(lon, z) - x0) * 256 - 0.5;
      const py = (lat2y(lat, z) - y0) * 256 - 0.5;
      if (px < 0 || py < 0 || px >= W - 1 || py >= H - 1) return NaN;
      const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
      const i = iy * W + ix;
      const a = heights[i]!, b = heights[i + 1]!, c = heights[i + W]!, d = heights[i + W + 1]!;
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    },
  };
}
