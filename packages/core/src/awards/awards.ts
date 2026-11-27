/**
 * Logros (con niveles y progreso acumulado) y trofeos (hazañas de una sola
 * actividad). Todo se calcula a partir del historial de actividades, así que no
 * hace falta guardar nada aparte: la fecha de desbloqueo es la de la actividad
 * que lo consiguió.
 */

/** Lo que hace falta de cada actividad. */
export interface AwardActivity {
  id: string;
  startedAt: number;
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  routeId: string | null;
  workoutId: string | null;
  /** Mejores potencias medias por ventana (segundos → W). */
  bests?: Partial<Record<number, number>> | null;
}

export interface AwardContext {
  /** Longitud de cada ruta, para saber si se completó. */
  routeLengthM: Record<string, number>;
}

export type AwardIcon =
  | 'road'
  | 'mountain'
  | 'bike'
  | 'clock'
  | 'calendar'
  | 'bolt'
  | 'flag'
  | 'trophy'
  | 'sunrise'
  | 'moon'
  | 'flame'
  | 'gauge';

export type Tier = 'bronce' | 'plata' | 'oro' | 'platino';
export const TIERS: readonly Tier[] = ['bronce', 'plata', 'oro', 'platino'];

export interface AchievementState {
  id: string;
  title: string;
  description: string;
  icon: AwardIcon;
  unit: string;
  value: number;
  /** Umbral de cada nivel (bronce → platino). */
  targets: readonly number[];
  /** Nivel alcanzado (null si ninguno). */
  tier: Tier | null;
  /** Siguiente umbral (null si ya está en platino). */
  next: number | null;
  /** Fecha en que se alcanzó cada nivel (mismo orden que `targets`). */
  unlockedAt: (number | null)[];
}

export interface TrophyState {
  id: string;
  title: string;
  description: string;
  icon: AwardIcon;
  group: 'hazañas' | 'puertos' | 'circuitos';
  unlockedAt: number | null;
  activityId: string | null;
}

export interface AwardsResult {
  achievements: AchievementState[];
  trophies: TrophyState[];
}

// ─── Logros ────────────────────────────────────────────────────────────────

interface AchievementDef {
  id: string;
  title: string;
  description: string;
  icon: AwardIcon;
  unit: string;
  targets: readonly number[];
  /** Valor que aporta cada actividad (se acumula), salvo las rachas. */
  add?: (a: AwardActivity) => number;
}

const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'distancia', title: 'Kilómetros', description: 'Distancia total rodada.', icon: 'road', unit: 'km', targets: [100, 500, 1000, 5000], add: (a) => a.distanceM / 1000 },
  { id: 'desnivel', title: 'Escalador', description: 'Desnivel positivo acumulado.', icon: 'mountain', unit: 'm', targets: [1000, 8849, 25000, 50000], add: (a) => a.ascentM },
  { id: 'salidas', title: 'Salidas', description: 'Actividades guardadas.', icon: 'bike', unit: '', targets: [1, 10, 50, 100], add: () => 1 },
  { id: 'horas', title: 'Horas en el rodillo', description: 'Tiempo total pedaleando.', icon: 'clock', unit: 'h', targets: [10, 50, 100, 250], add: (a) => a.elapsedS / 3600 },
  { id: 'entrenos', title: 'Disciplina', description: 'Entrenos estructurados completados.', icon: 'gauge', unit: '', targets: [1, 10, 25, 50], add: (a) => (a.workoutId ? 1 : 0) },
  { id: 'racha', title: 'Constancia', description: 'Semanas seguidas con al menos una salida.', icon: 'calendar', unit: 'sem', targets: [2, 4, 8, 16] },
];

/** Lunes 00:00 (hora local) de la semana de `ms`, como número de semana. */
function weekIndex(ms: number): number {
  const d = new Date(ms);
  const day = (d.getDay() + 6) % 7; // lunes = 0
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  // Días desde una fecha fija / 7, a mediodía para evitar saltos de horario.
  const noon = Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate(), 12);
  return Math.round(noon / 86_400_000 / 7);
}

function evaluateAchievement(def: AchievementDef, acts: readonly AwardActivity[]): AchievementState {
  const unlockedAt: (number | null)[] = def.targets.map(() => null);
  let value = 0;
  if (def.add) {
    for (const a of acts) {
      value += def.add(a);
      def.targets.forEach((t, i) => {
        if (unlockedAt[i] == null && value >= t - 1e-9) unlockedAt[i] = a.startedAt;
      });
    }
  } else {
    // Racha de semanas: la mejor racha cuenta para los niveles; el valor
    // mostrado es la racha actual si sigue viva, si no la mejor.
    let streak = 0;
    let best = 0;
    let lastWeek: number | null = null;
    for (const a of acts) {
      const w = weekIndex(a.startedAt);
      if (w === lastWeek) continue;
      streak = lastWeek != null && w === lastWeek + 1 ? streak + 1 : 1;
      lastWeek = w;
      best = Math.max(best, streak);
      def.targets.forEach((t, i) => {
        if (unlockedAt[i] == null && streak >= t) unlockedAt[i] = a.startedAt;
      });
    }
    value = best;
  }
  const reached = unlockedAt.filter((x) => x != null).length;
  return {
    id: def.id,
    title: def.title,
    description: def.description,
    icon: def.icon,
    unit: def.unit,
    value,
    targets: def.targets,
    tier: reached > 0 ? (TIERS[reached - 1] ?? null) : null,
    next: def.targets[reached] ?? null,
    unlockedAt,
  };
}

// ─── Trofeos ───────────────────────────────────────────────────────────────

interface TrophyDef {
  id: string;
  title: string;
  description: string;
  icon: AwardIcon;
  group: TrophyState['group'];
  test(a: AwardActivity, ctx: AwardContext): boolean;
}

/** La actividad recorrió la ruta entera (o al menos una vuelta). */
const completed = (routeId: string) => (a: AwardActivity, ctx: AwardContext) => {
  if (a.routeId !== routeId) return false;
  const len = ctx.routeLengthM[routeId];
  return len != null && len > 0 && a.distanceM >= len * 0.98;
};

const hour = (a: AwardActivity) => new Date(a.startedAt).getHours();

const PUERTOS: readonly [string, string][] = [
  ['alpe-dhuez', "Alpe d'Huez"],
  ['mont-ventoux-bedoin', 'Mont Ventoux'],
  ['tourmalet-luz', 'Tourmalet'],
  ['coll-de-rates-parcent', 'Coll de Rates'],
];
const CIRCUITOS: readonly [string, string][] = [
  ['circuito-ricardo-tormo', 'Ricardo Tormo'],
  ['circuito-barcelona-catalunya', 'Montmeló'],
  ['circuito-motorland-aragon', 'MotorLand Aragón'],
  ['circuito-jarama', 'Jarama'],
];

const TROPHIES: readonly TrophyDef[] = [
  { id: 'primera', title: 'Primera pedalada', description: 'Guarda tu primera actividad.', icon: 'bike', group: 'hazañas', test: () => true },
  { id: 'cincuenta', title: 'Medio centenar', description: '50 km en una salida.', icon: 'road', group: 'hazañas', test: (a) => a.distanceM >= 50_000 },
  { id: 'centenario', title: 'Centenario', description: '100 km en una salida.', icon: 'road', group: 'hazañas', test: (a) => a.distanceM >= 100_000 },
  { id: 'mil-metros', title: 'Mil metros', description: '1000 m de desnivel en una salida.', icon: 'mountain', group: 'hazañas', test: (a) => a.ascentM >= 1000 },
  { id: 'fondista', title: 'Fondista', description: 'Dos horas en una salida.', icon: 'clock', group: 'hazañas', test: (a) => a.elapsedS >= 7200 },
  { id: 'sprinter', title: 'Sprinter', description: '1000 W durante 5 segundos.', icon: 'bolt', group: 'hazañas', test: (a) => (a.bests?.[5] ?? 0) >= 1000 },
  { id: 'test-ftp', title: 'Conoce tu FTP', description: 'Completa un test de FTP.', icon: 'gauge', group: 'hazañas', test: (a) => !!a.workoutId && /test-(ramp|ftp20)$/.test(a.workoutId) },
  { id: 'madrugador', title: 'Madrugador', description: 'Empieza antes de las 7:00.', icon: 'sunrise', group: 'hazañas', test: (a) => hour(a) < 7 },
  { id: 'noctambulo', title: 'Noctámbulo', description: 'Empieza a partir de las 22:00.', icon: 'moon', group: 'hazañas', test: (a) => hour(a) >= 22 },
  ...PUERTOS.map(([id, name]): TrophyDef => ({
    id: `puerto:${id}`,
    title: name,
    description: `Sube ${name} completo.`,
    icon: 'mountain',
    group: 'puertos',
    test: completed(`builtin:${id}`),
  })),
  ...CIRCUITOS.map(([id, name]): TrophyDef => ({
    id: `circuito:${id}`,
    title: name,
    description: `Da una vuelta completa a ${name}.`,
    icon: 'flag',
    group: 'circuitos',
    test: completed(`builtin:${id}`),
  })),
];

/** Trofeos que se ganan juntando otros. */
const COMBOS: readonly { id: string; title: string; description: string; icon: AwardIcon; group: TrophyState['group']; of: string[] }[] = [
  { id: 'reina', title: 'Reina de los puertos', description: 'Completa todos los puertos míticos.', icon: 'trophy', group: 'puertos', of: PUERTOS.map(([id]) => `puerto:${id}`) },
  { id: 'gran-premio', title: 'Gran premio', description: 'Rueda en los cuatro circuitos.', icon: 'trophy', group: 'circuitos', of: CIRCUITOS.map(([id]) => `circuito:${id}`) },
];

// ─── Evaluación ────────────────────────────────────────────────────────────

export function evaluateAwards(activities: readonly AwardActivity[], ctx: AwardContext): AwardsResult {
  const acts = [...activities].sort((a, b) => a.startedAt - b.startedAt);
  const achievements = ACHIEVEMENTS.map((d) => evaluateAchievement(d, acts));

  const trophies: TrophyState[] = TROPHIES.map((d) => {
    const hit = acts.find((a) => d.test(a, ctx));
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      icon: d.icon,
      group: d.group,
      unlockedAt: hit?.startedAt ?? null,
      activityId: hit?.id ?? null,
    };
  });
  const byId = new Map(trophies.map((t) => [t.id, t]));
  for (const c of COMBOS) {
    const parts = c.of.map((id) => byId.get(id));
    const done = parts.every((p) => p?.unlockedAt != null);
    const last = done ? parts.reduce((m, p) => ((p?.unlockedAt ?? 0) > (m?.unlockedAt ?? 0) ? p : m)) : undefined;
    trophies.push({
      id: c.id,
      title: c.title,
      description: c.description,
      icon: c.icon,
      group: c.group,
      unlockedAt: last?.unlockedAt ?? null,
      activityId: last?.activityId ?? null,
    });
  }
  return { achievements, trophies };
}

/** Un desbloqueo concreto (un nivel de logro o un trofeo). */
export interface Unlock {
  key: string;
  title: string;
  detail: string;
  at: number;
}

const TIER_LABEL: Record<Tier, string> = { bronce: 'Bronce', plata: 'Plata', oro: 'Oro', platino: 'Platino' };
export const tierLabel = (t: Tier) => TIER_LABEL[t];

/** Todos los desbloqueos, del más reciente al más antiguo. */
export function listUnlocks(r: AwardsResult): Unlock[] {
  const out: Unlock[] = [];
  for (const a of r.achievements) {
    a.unlockedAt.forEach((at, i) => {
      const tier = TIERS[i];
      if (at != null && tier)
        out.push({ key: `${a.id}:${tier}`, title: `${a.title} · ${TIER_LABEL[tier]}`, detail: `${a.targets[i]} ${a.unit}`.trim(), at });
    });
  }
  for (const t of r.trophies) if (t.unlockedAt != null) out.push({ key: t.id, title: t.title, detail: t.description, at: t.unlockedAt });
  return out.sort((a, b) => b.at - a.at);
}

/** Desbloqueos que hay en `after` y no en `before` (p. ej. al guardar una actividad). */
export function newUnlocks(before: AwardsResult, after: AwardsResult): Unlock[] {
  const seen = new Set(listUnlocks(before).map((u) => u.key));
  return listUnlocks(after).filter((u) => !seen.has(u.key));
}
