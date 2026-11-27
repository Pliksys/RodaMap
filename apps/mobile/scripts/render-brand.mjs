// Genera los PNG de marca (icono, splash, Android) a partir del logo en SVG.
// Uso: node scripts/render-brand.mjs   (necesita Playwright con Chromium)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright'); // global o local
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mark = readFileSync(join(root, 'assets/brand/mark.svg'), 'utf8'); // símbolo sin fondo
const BG = `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#6d28d9"/><stop offset="0.55" stop-color="#2a1a5e"/><stop offset="1" stop-color="#120f24"/>
</linearGradient></defs><rect width="100" height="100" fill="url(#bg)"/>`;
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

/** SVG cuadrado: fondo opcional y el símbolo escalado (1 = ocupa todo). */
const compose = (withBg, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  ${withBg ? BG : ''}<g transform="translate(${50 - 50 * scale} ${50 - 50 * scale}) scale(${scale})">${inner(mark)}</g></svg>`;

const outputs = [
  ['icon.png', 1024, compose(true, 1), false],
  ['splash-icon.png', 1024, compose(false, 1), true],
  ['favicon.png', 96, compose(true, 1), false],
  ['android-icon-foreground.png', 1024, compose(false, 0.62), true],
  ['android-icon-background.png', 1024, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${BG}</svg>`, false],
  [
    'android-icon-monochrome.png',
    1024,
    compose(false, 0.62).replace(/stroke="url\(#route\)"/g, 'stroke="#fff"').replace(/fill="#ffd23f"/g, 'fill="#fff"'),
    true,
  ],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, svg, transparent] of outputs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  writeFileSync(join(root, 'assets', name), await page.screenshot({ omitBackground: transparent }));
  console.log('✓', name);
}
await browser.close();
