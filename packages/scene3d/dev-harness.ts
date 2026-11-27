// Prueba local: genera dev.html con la ruta del Alpe d'Huez ya procesada.
import { readFileSync, writeFileSync } from 'node:fs';
import { processRoute } from '@mapride/core';
const [, , outDir, routeId = 'alpe-dhuez', quality = 'media'] = process.argv;
const all = JSON.parse(readFileSync(new URL('../../apps/mobile/src/data/builtin-routes.json', import.meta.url), 'utf8'));
const r = all.find((x: { id: string }) => x.id === routeId);
const data = processRoute(r.points.map(([lat, lon, ele]: number[]) => ({ lat, lon, ele })));
const cfg = {
  route: { name: r.name, lat: data.lat, lon: data.lon, ele: data.ele, dist: data.dist, grade: data.grade, totalDistanceM: data.totalDistanceM },
  assets: { grassDiff: 'grass_diff.jpg', grassNor: 'grass_nor.jpg', grassRough: 'grass_rough.jpg', rockDiff: 'rock_diff.jpg', rockNor: 'rock_nor.jpg', gravelDiff: 'gravel_diff.jpg', asphaltDiff: 'asphalt_diff.jpg', asphaltNor: 'asphalt_nor.jpg', asphaltRough: 'asphalt_rough.jpg', sky: 'sky.hdr' },
  quality, startM: Number(process.argv[5] ?? 200), jerseyColor: '#ff7a1a', powerW: 250, riderMassKg: 72,
};
const html = readFileSync(`${outDir}/scene.html`, 'utf8').replace('<script>', `<script>window.__MAPRIDE_SCENE__=${JSON.stringify(cfg)};</script><script>`);
writeFileSync(`${outDir}/dev.html`, html);
console.log('dev.html', routeId, quality);
