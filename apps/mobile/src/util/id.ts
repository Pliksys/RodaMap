/** Identificador único suficiente para datos locales. */
export const newId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/** Hash djb2 (para detectar cambios en datos empaquetados). */
export function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
