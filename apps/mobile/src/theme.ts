/**
 * Paleta MapRide "noche violeta": fondos índigo profundos, tarjetas con
 * degradados de color y naranja como color de marca y acción.
 */
export const colors = {
  bg: '#120f24',
  surface: '#1d1938',
  surfaceAlt: '#29234f',
  overlay: 'rgba(14, 11, 30, 0.78)',
  border: '#372f69',
  text: '#f4f2ff',
  textDim: '#a39fc4',
  accent: '#ff7a1a',
  accentDim: '#9a4a12',
  violet: '#8b5cf6',
  cta: '#ffd23f',
  danger: '#ef4444',
  ok: '#34d399',
  power: '#ffb224',
  hr: '#ff5d73',
  route: '#ffd23f',
} as const;

/** Degradados para tarjetas y mosaicos (de arriba-izquierda a abajo-derecha). */
export const gradients = {
  hero: ['#4c1d95', '#2a1a5e', '#1d1938'],
  week: ['#1e3a8a', '#1d2a5e'],
  orange: ['#f97316', '#9a3412'],
  violet: ['#8b5cf6', '#4c1d95'],
  blue: ['#3b82f6', '#1e3a8a'],
  green: ['#10b981', '#065f46'],
  pink: ['#ec4899', '#831843'],
  teal: ['#14b8a6', '#134e4a'],
  slate: ['#475569', '#1e293b'],
} as const satisfies Record<string, readonly [string, string, ...string[]]>;

export type GradientName = keyof typeof gradients;

export const spacing = (n: number) => n * 4;
