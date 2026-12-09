#!/usr/bin/env node
/**
 * Sube la versión de la app (semver) y prepara el CHANGELOG.
 *
 *   node .github/scripts/release.mjs patch|minor|major [--notes-file notas.md]
 *   node .github/scripts/release.mjs notes X.Y.Z      (notas de esa versión, por stdout)
 *
 * La versión se prepara en un PR (master solo admite PRs): al fusionarlo, el workflow
 * Release crea la etiqueta y la Release de GitHub y lanza iOS.
 *
 * - apps/mobile/app.json → expo.version
 * - CHANGELOG.md: el contenido de "## [Sin publicar]" pasa a "## X.Y.Z — fecha"
 *   y se deja una sección "Sin publicar" vacía.
 * Escribe la nueva versión por stdout y, con --notes-file, las notas de la versión.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BUMPS = ['patch', 'minor', 'major'];
const UNRELEASED = '## [Sin publicar]';

export function bump(version, kind) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`Versión no válida: ${version}`);
  let [maj, min, pat] = m.slice(1).map(Number);
  if (kind === 'major') [maj, min, pat] = [maj + 1, 0, 0];
  else if (kind === 'minor') [min, pat] = [min + 1, 0];
  else if (kind === 'patch') pat += 1;
  else throw new Error(`Tipo de versión no válido: ${kind} (usa ${BUMPS.join(', ')})`);
  return `${maj}.${min}.${pat}`;
}

export function releaseChangelog(changelog, version, date) {
  const i = changelog.indexOf(UNRELEASED);
  if (i < 0) throw new Error(`CHANGELOG.md sin la sección "${UNRELEASED}"`);
  const after = changelog.slice(i + UNRELEASED.length);
  const next = after.search(/\n## /);
  const body = (next < 0 ? after : after.slice(0, next)).trim();
  const rest = next < 0 ? '' : after.slice(next);
  const notes = body || '- Sin cambios descritos.';
  const updated = `${changelog.slice(0, i)}${UNRELEASED}\n\n## ${version} — ${date}\n\n${notes}\n${rest}`;
  return { updated, notes };
}

/** Notas de una versión ya publicada en el CHANGELOG ("## X.Y.Z — fecha"). */
export function versionNotes(changelog, version) {
  const head = new RegExp(`^## ${version.replace(/\./g, '\\.')}( |$)`, 'm');
  const m = head.exec(changelog);
  if (!m) throw new Error(`CHANGELOG.md sin la sección "## ${version}"`);
  const after = changelog.slice(m.index + m[0].length);
  const body = after.slice(after.indexOf('\n') + 1);
  const next = body.search(/^## /m);
  return (next < 0 ? body : body.slice(0, next)).trim() || '- Sin cambios descritos.';
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'notes') {
  process.stdout.write(versionNotes(readFileSync('CHANGELOG.md', 'utf8'), process.argv[3]) + '\n');
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const kind = process.argv[2];
  const notesIdx = process.argv.indexOf('--notes-file');
  const appJsonPath = 'apps/mobile/app.json';
  const app = JSON.parse(readFileSync(appJsonPath, 'utf8'));
  const version = bump(app.expo.version, kind);
  app.expo.version = version;
  writeFileSync(appJsonPath, JSON.stringify(app, null, 2) + '\n');
  const date = new Date().toISOString().slice(0, 10);
  const { updated, notes } = releaseChangelog(readFileSync('CHANGELOG.md', 'utf8'), version, date);
  writeFileSync('CHANGELOG.md', updated);
  if (notesIdx > 0) writeFileSync(process.argv[notesIdx + 1], notes + '\n');
  process.stdout.write(version);
}
