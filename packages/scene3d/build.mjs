// Compila la escena 3D en un único HTML (con el JS incrustado) y copia las
// texturas a la app. Uso: pnpm --filter @mapride/scene3d build
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Prueba archivada: se compila a dist/ (ya no se incluye en la app).
const out = join(here, 'dist');
mkdirSync(out, { recursive: true });

const result = await build({
  entryPoints: [join(here, 'src/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['safari16'],
  write: false,
  legalComments: 'none',
});
const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(join(here, 'src/index.html'), 'utf8').replace('/*__BUNDLE__*/', () => js);
writeFileSync(join(out, 'scene.html'), html);
for (const f of ['grass_diff.jpg', 'grass_nor.jpg', 'grass_rough.jpg', 'rock_diff.jpg', 'rock_nor.jpg', 'gravel_diff.jpg', 'asphalt_diff.jpg', 'asphalt_nor.jpg', 'asphalt_rough.jpg', 'sky.hdr']) {
  copyFileSync(join(here, 'assets', f), join(out, f));
}
console.log(`scene.html: ${(html.length / 1024).toFixed(0)} KB`);
