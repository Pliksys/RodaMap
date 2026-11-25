export const colors = {
  bg: '#0f1115',
  surface: '#1a1d24',
  surfaceAlt: '#242833',
  overlay: 'rgba(12, 14, 18, 0.72)',
  border: '#2e3340',
  text: '#f2f4f8',
  textDim: '#9aa3b2',
  accent: '#ff7a1a',
  accentDim: '#a24c0c',
  danger: '#e5484d',
  ok: '#3dd68c',
  power: '#ffb224',
  hr: '#ff5d73',
  route: '#ffd23f',
} as const;

export const spacing = (n: number) => n * 4;
