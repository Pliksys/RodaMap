import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { parseRouteFile, processRoute, ROUTE_EXTENSIONS, RouteParseError } from '@mapride/core';
import { upsertRoute } from '../db/routes';
import { newId } from '../util/id';

export type ImportResult = { status: 'imported'; id: string; name: string } | { status: 'canceled' };

/**
 * Abre el selector de archivos, parsea y procesa la ruta, guarda el
 * original en Documentos/routes y la inserta en la biblioteca.
 */
export async function pickAndImportRoute(db: SQLiteDatabase): Promise<ImportResult> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return { status: 'canceled' };
  const asset = res.assets[0];
  const extIn = asset.name.split('.').pop()?.toLowerCase() ?? '';
  if (!(ROUTE_EXTENSIONS as readonly string[]).includes(extIn)) {
    throw new RouteParseError(`Formato no soportado: .${extIn} (usa .gpx, .tcx o .fit)`);
  }
  // .fit es binario; GPX y TCX, texto.
  const source = new File(asset.uri);
  const content = extIn === 'fit' ? await source.bytes() : await source.text();

  const parsed = parseRouteFile(asset.name, content);
  const data = processRoute(parsed.points);
  const id = `import:${newId()}`;
  const name = parsed.name ?? asset.name.replace(/\.[^.]+$/, '');

  const dir = new Directory(Paths.document, 'routes');
  if (!dir.exists) dir.create({ intermediates: true });
  const ext = asset.name.split('.').pop()?.toLowerCase() ?? 'gpx';
  const original = new File(dir, `${id.replace(':', '_')}.${ext}`);
  await original.write(content);

  await upsertRoute(db, {
    id,
    name,
    category: 'importadas',
    description: parsed.description ?? null,
    origin: 'imported',
    sourceNote: `Importada de ${asset.name}`,
    data,
    originalPath: original.uri,
  });
  return { status: 'imported', id, name };
}
