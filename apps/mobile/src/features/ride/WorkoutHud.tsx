import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  formatDuration,
  powerZone,
  stepTargetW,
  type RideSnapshot,
  type WorkoutState,
  type WorkoutStep,
} from '@mapride/core';
import { ZONE_COLORS } from '../../components/WorkoutChart';
import { colors } from '../../theme';
import type { TrainerControlMode, TrainerStatus } from './useRideSession';

/**
 * Panel de los entrenos estructurados (estilo ligero, sin tarjetas): bloques
 * arriba a la izquierda, tiempo arriba a la derecha, potencia abajo a la
 * izquierda, controles abajo a la derecha y cuenta atrás al cambiar de bloque.
 */

const FREE_COLOR = '#6b6785';
const shadow = {
  textShadowColor: 'rgba(0,0,0,0.55)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 3,
} as const;

/** Objetivo de un paso: vatios, rampa (a→b) o libre; y su color de zona. */
export function stepInfo(
  st: WorkoutStep,
  ftpW: number,
  intensity: number,
): { text: string; color: string; zone: number | null } {
  const a = stepTargetW(st, 0, ftpW, intensity);
  const b = stepTargetW(st, st.durationS, ftpW, intensity);
  if (a == null || b == null) return { text: 'Libre', color: FREE_COLOR, zone: null };
  const z = powerZone((a + b) / 2 / ftpW);
  return {
    text: Math.abs(a - b) >= 5 ? `${a}→${b} W` : `${Math.round((a + b) / 2)} W`,
    color: ZONE_COLORS[z]!,
    zone: z,
  };
}

const dur = (s: number) =>
  s >= 60 ? `${Math.round((s / 60) * 10) / 10} min`.replace('.', ',') : `${Math.round(s)} s`;

/** Bloque actual (cuenta atrás) y los 3 siguientes, cada vez más tenues. */
export const WorkoutBlocks = memo(function WorkoutBlocks({
  state,
  steps,
  ftpW,
  compact,
}: {
  state: WorkoutState;
  steps: readonly WorkoutStep[];
  ftpW: number;
  compact?: boolean;
}) {
  if (state.finished || !state.step) {
    return (
      <View style={{ width: 176 }}>
        <Text style={[styles.lbl, shadow]}>ENTRENO</Text>
        <Text style={[styles.done, shadow]}>Completado ✓</Text>
      </View>
    );
  }
  const st = state.step;
  const cur = stepInfo(st, ftpW, state.intensity);
  const next = steps.slice(state.stepIndex + 1, state.stepIndex + (compact ? 3 : 4));
  const progress = st.durationS > 0 ? Math.min(1, state.stepElapsedS / st.durationS) : 0;
  return (
    <View style={{ width: compact ? 168 : 196 }}>
      <Text style={[styles.lbl, shadow]} numberOfLines={1}>
        BLOQUE {state.stepIndex + 1}/{steps.length}
        {st.repeat ? ` · SERIE ${st.repeat.index}/${st.repeat.of}` : ''}
      </Text>
      <View style={[styles.cur, { borderLeftColor: cur.color }]}>
        <View style={styles.curRow}>
          <Text style={styles.curMeta} numberOfLines={1}>
            {st.label ? `${st.label} · ` : ''}
            {dur(st.durationS)}
            {cur.zone ? ` · Z${cur.zone}` : ''}
          </Text>
          <Text style={styles.curTarget}>{cur.text}</Text>
        </View>
        <Text style={[styles.curLeft, compact && { fontSize: 22 }]}>
          {formatDuration(state.stepRemainingS)}
        </Text>
        <View style={styles.bar}>
          <View
            style={[styles.barFill, { width: `${progress * 100}%`, backgroundColor: cur.color }]}
          />
        </View>
        {st.cadenceRpm ? (
          <Text style={styles.cad}>Cadencia {Math.round(st.cadenceRpm)} rpm</Text>
        ) : null}
      </View>
      {next.map((n, i) => {
        const inf = stepInfo(n, ftpW, state.intensity);
        return (
          <View
            key={state.stepIndex + 1 + i}
            style={[styles.next, { borderLeftColor: inf.color, opacity: [1, 0.7, 0.45][i] }]}
          >
            <Text style={styles.nextDur}>{dur(n.durationS)}</Text>
            <Text style={styles.nextW} numberOfLines={1}>
              {inf.text}
            </Text>
          </View>
        );
      })}
      {state.message ? (
        <Text style={[styles.message, shadow]} numberOfLines={3}>
          {state.message}
        </Text>
      ) : null}
    </View>
  );
});

/** Tiempo del entreno (hecho y lo que queda), arriba a la derecha. */
export const WorkoutClock = memo(function WorkoutClock({
  elapsedS,
  remainingS,
}: {
  elapsedS: number;
  remainingS: number;
}) {
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={[styles.clock, shadow]}>{formatDuration(elapsedS)}</Text>
      <Text style={[styles.clockSub, shadow]}>quedan {formatDuration(remainingS)}</Text>
    </View>
  );
});

/** Potencia frente al objetivo, desvío y datos básicos (abajo a la izquierda). */
export const WorkoutPower = memo(function WorkoutPower({
  s,
  targetW,
  compact,
}: {
  s: RideSnapshot;
  targetW: number | null;
  compact?: boolean;
}) {
  const p = s.powerW;
  const dev = p != null && targetW ? (p - targetW) / targetW : null;
  const status =
    dev == null ? null : Math.abs(dev) <= 0.05 ? colors.ok : dev > 0 ? '#ff4d4d' : '#60a5fa';
  const markPct = dev == null ? 50 : Math.max(0, Math.min(100, 50 + (dev / 0.2) * 50));
  const fmt1 = (v: number) => v.toFixed(1).replace('.', ',');
  return (
    <View style={{ width: compact ? 180 : 200 }}>
      <View style={styles.powerRow}>
        <Text style={[styles.power, compact && { fontSize: 34 }, shadow]}>{p ?? '—'}</Text>
        <Text style={[styles.powerOf, shadow]}>{targetW != null ? `/ ${targetW} W` : 'W'}</Text>
        {status && <View style={[styles.dot, { backgroundColor: status }]} />}
      </View>
      {targetW != null && (
        <View style={styles.gauge}>
          <View style={[styles.gaugeSeg, { backgroundColor: '#3b82f6', flex: 3.4 }]} />
          <View style={[styles.gaugeSeg, { backgroundColor: colors.ok, flex: 3.2 }]} />
          <View style={[styles.gaugeSeg, { backgroundColor: '#ef4444', flex: 3.4 }]} />
          <View style={[styles.gaugeMark, { left: `${markPct}%` }]} />
        </View>
      )}
      <View style={styles.metrics}>
        <Text style={[styles.metric, shadow]}>
          {s.cadenceRpm ?? '—'}
          <Text style={styles.unit}> rpm</Text>
        </Text>
        <Text style={[styles.metric, { color: colors.hr }, shadow]}>
          {s.heartRateBpm ?? '—'}
          <Text style={styles.unit}> ppm</Text>
        </Text>
        <Text style={[styles.metric, shadow]}>
          {fmt1(s.speedMs * 3.6)}
          <Text style={styles.unit}> km/h</Text>
        </Text>
      </View>
    </View>
  );
});

/** Intensidad (−/+), modo del rodillo y saltar bloque (abajo a la derecha). */
export const WorkoutControls = memo(function WorkoutControls({
  state,
  trainer,
  onIntensity,
  onSkip,
  onMode,
}: {
  state: WorkoutState;
  trainer: TrainerStatus;
  onIntensity(delta: number): void;
  onSkip(): void;
  onMode(mode: TrainerControlMode): void;
}) {
  const erg = trainer.mode === 'erg';
  const real = trainer.source === 'trainer';
  return (
    <View style={{ alignItems: 'flex-end', gap: 8 }}>
      <View style={styles.pill}>
        <Mini label="−" onPress={() => onIntensity(-0.05)} />
        <Text style={styles.pillNum}>{Math.round(state.intensity * 100)} %</Text>
        <Mini label="+" onPress={() => onIntensity(0.05)} />
      </View>
      <View style={styles.pill}>
        {real ? (
          <Pressable
            onPress={() => onMode(erg ? 'simulation' : 'erg')}
            disabled={erg ? !trainer.canSimulate : !trainer.canErg}
            hitSlop={8}
          >
            <Text style={[styles.mode, { color: erg ? colors.accent : colors.textDim }]}>
              {erg ? 'ERG' : 'Pend.'}
            </Text>
          </Pressable>
        ) : (
          <Text style={[styles.mode, { color: colors.textDim }]}>
            {trainer.source === 'simulator' ? 'SIM' : '…'}
          </Text>
        )}
        <Pressable
          onPress={onSkip}
          hitSlop={8}
          accessibilityLabel="Saltar bloque"
          disabled={state.finished}
        >
          <Text style={styles.skip}>›|</Text>
        </Pressable>
      </View>
    </View>
  );
});

function Mini({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.mini, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.miniText}>{label}</Text>
    </Pressable>
  );
}

/** Cuenta atrás grande en los últimos segundos de un bloque, con el siguiente objetivo. */
export const WorkoutCountdown = memo(function WorkoutCountdown({
  state,
  steps,
  ftpW,
}: {
  state: WorkoutState;
  steps: readonly WorkoutStep[];
  ftpW: number;
}) {
  const next = steps[state.stepIndex + 1];
  if (state.finished || !next || state.stepRemainingS > 5 || state.stepRemainingS <= 0) return null;
  const inf = stepInfo(next, ftpW, state.intensity);
  return (
    <View style={styles.countdown} pointerEvents="none">
      <Text style={[styles.countNum, shadow]}>{Math.ceil(state.stepRemainingS)}</Text>
      <Text style={[styles.countNext, shadow]}>
        {next.label ?? 'Siguiente'} · <Text style={{ color: inf.color }}>{inf.text}</Text>
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  lbl: {
    color: 'rgba(244,242,255,0.7)',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.9,
    marginBottom: 4,
  },
  done: { color: colors.ok, fontSize: 18, fontWeight: '900' },
  cur: {
    backgroundColor: 'rgba(14,11,30,0.55)',
    borderRadius: 8,
    borderLeftWidth: 4,
    paddingHorizontal: 8,
    paddingTop: 5,
    paddingBottom: 7,
  },
  curRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 },
  curMeta: { color: colors.text, fontSize: 11, fontWeight: '800', flexShrink: 1 },
  curTarget: { color: colors.text, fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] },
  curLeft: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  bar: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.15)',
    marginTop: 5,
    overflow: 'hidden',
  },
  barFill: { height: 3, borderRadius: 2 },
  cad: { color: colors.textDim, fontSize: 10, fontWeight: '700', marginTop: 4 },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 3,
    paddingVertical: 3,
    paddingLeft: 8,
    borderLeftWidth: 4,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
    backgroundColor: 'rgba(14,11,30,0.3)',
  },
  nextDur: {
    color: 'rgba(244,242,255,0.65)',
    fontSize: 11,
    fontWeight: '700',
    width: 46,
    fontVariant: ['tabular-nums'],
  },
  nextW: { color: colors.text, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  message: { color: colors.cta, fontSize: 12, fontWeight: '800', marginTop: 6 },
  clock: { color: colors.text, fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
  clockSub: {
    color: 'rgba(244,242,255,0.7)',
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  powerRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  power: { color: colors.power, fontSize: 40, fontWeight: '900', fontVariant: ['tabular-nums'] },
  powerOf: {
    color: 'rgba(244,242,255,0.7)',
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: 4, alignSelf: 'center' },
  gauge: {
    flexDirection: 'row',
    height: 3,
    borderRadius: 2,
    marginTop: 6,
    marginBottom: 7,
    opacity: 0.9,
  },
  gaugeSeg: { height: 3 },
  gaugeMark: {
    position: 'absolute',
    top: -4,
    width: 3,
    height: 11,
    marginLeft: -1.5,
    borderRadius: 2,
    backgroundColor: '#fff',
  },
  metrics: { flexDirection: 'row', gap: 12 },
  metric: { color: colors.text, fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] },
  unit: { color: 'rgba(244,242,255,0.65)', fontSize: 10, fontWeight: '700' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 17,
    backgroundColor: 'rgba(14,11,30,0.55)',
  },
  pillNum: {
    color: colors.text,
    fontWeight: '900',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    minWidth: 42,
    textAlign: 'center',
  },
  mini: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniText: { color: colors.text, fontWeight: '900', fontSize: 15 },
  mode: { fontWeight: '900', fontSize: 13, paddingHorizontal: 4 },
  skip: { color: 'rgba(244,242,255,0.8)', fontWeight: '900', fontSize: 15, paddingHorizontal: 4 },
  countdown: { position: 'absolute', left: 0, right: 0, top: '22%', alignItems: 'center' },
  countNum: {
    color: colors.text,
    fontSize: 84,
    fontWeight: '900',
    fontStyle: 'italic',
    lineHeight: 92,
  },
  countNext: { color: colors.text, fontSize: 15, fontWeight: '800' },
});
