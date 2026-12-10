import { memo, useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import {
  formatDuration,
  hrZoneOf,
  msToKmh,
  powerZoneOf,
  powerZones,
  routeStateAt,
  type HrProfile,
  type ProcessedRoute,
  type RideSnapshot,
} from '@mapride/core';
import { gradeColor } from '../../components/ElevationProfile';
import { RIDE_FIELD_LABELS, type RideField } from '../../state/settings';
import { colors } from '../../theme';

const comma = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
const dash = '—';

/** Tiempo en movimiento, arriba en el centro. */
export const TimePill = memo(function TimePill({ elapsedS, compact }: { elapsedS: number; compact?: boolean }) {
  return (
    <View style={[hud.card, styles.time, compact && styles.timeCompact]}>
      <Text style={[styles.timeNum, compact && { fontSize: 20 }]}>{formatDuration(elapsedS)}</Text>
      {!compact && <Text style={[hud.lbl, { fontSize: 9 }]}>en movimiento</Text>}
    </View>
  );
});

/** Botones del mapa y menú, arriba a la derecha. */
export function TopControls({
  showMap,
  exploring,
  northUp,
  onZoom,
  onExplore,
  onNorth,
  onMenu,
  compact,
}: {
  showMap: boolean;
  exploring: boolean;
  northUp: boolean;
  onZoom(delta: number): void;
  onExplore(): void;
  onNorth(): void;
  onMenu(): void;
  compact?: boolean;
}) {
  const size = compact ? 30 : 44;
  const round = (label: string, onPress: () => void, on = false, a11y = label) => (
    <Pressable
      onPress={onPress}
      accessibilityLabel={a11y}
      hitSlop={4}
      style={({ pressed }) => [styles.round, { width: size, height: size, borderRadius: size / 2 }, on && styles.roundOn, pressed && { opacity: 0.7 }]}
    >
      <Text style={[styles.roundText, compact && { fontSize: 14 }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.topControls, compact && { gap: 6 }]}>
      {showMap && (
        <>
          {round('+', () => onZoom(0.5), false, 'Acercar')}
          {round('−', () => onZoom(-0.5), false, 'Alejar')}
          {round('✋', onExplore, exploring, 'Mover el mapa')}
          {round('🧭', onNorth, northUp, 'Norte arriba')}
        </>
      )}
      <Pressable onPress={onMenu} style={({ pressed }) => [hud.card, styles.menuBtn, { height: size }, compact && styles.menuCompact, pressed && { opacity: 0.7 }]}>
        <Text style={[styles.menuText, compact && { fontSize: 12 }]}>☰ Menú</Text>
      </Pressable>
    </View>
  );
}

/** Valor de un dato del panel según el campo elegido. */
function fieldValue(f: RideField, s: RideSnapshot, massKg: number, hr: HrProfile): { value: string; unit: string; color?: string; badge?: { text: string; color: string } } {
  switch (f) {
    case 'speed':
      return { value: comma(msToKmh(s.speedMs)), unit: 'km/h' };
    case 'hr': {
      const z = s.heartRateBpm != null ? hrZoneOf(s.heartRateBpm, hr) : null;
      return { value: s.heartRateBpm != null ? String(s.heartRateBpm) : dash, unit: 'ppm', color: colors.hr, badge: z ? { text: `Z${z.index}`, color: z.color } : undefined };
    }
    case 'cadence':
      return { value: s.cadenceRpm != null ? String(s.cadenceRpm) : dash, unit: 'rpm' };
    case 'avgPower':
      return { value: String(Math.round(s.avgPowerW)), unit: 'W', color: colors.power };
    case 'maxPower':
      return { value: String(Math.round(s.maxPowerW)), unit: 'W', color: colors.power };
    case 'wkg':
      return { value: s.powerW != null && massKg > 0 ? comma(s.powerW / massKg) : dash, unit: 'W/kg' };
    case 'kj':
      return { value: String(Math.round((s.avgPowerW * s.elapsedS) / 1000)), unit: 'kJ' };
    case 'avgSpeed':
      return { value: comma(msToKmh(s.avgSpeedMs)), unit: 'km/h' };
    case 'distance':
      return { value: comma(s.distanceM / 1000, 2), unit: 'km' };
    case 'lapTime':
      return { value: formatDuration(s.splitElapsedS), unit: `v${s.split}` };
  }
}

/** Panel de datos abajo a la izquierda: potencia grande (3″/10″), zonas y los datos elegidos. */
export const DataPanel = memo(function DataPanel({
  s,
  ftpW,
  massKg,
  hr,
  avgS,
  fields,
  onAvg,
  onEdit,
  compact,
}: {
  s: RideSnapshot;
  ftpW: number;
  massKg: number;
  hr: HrProfile;
  avgS: 3 | 10;
  fields: RideField[];
  onAvg(v: 3 | 10): void;
  onEdit(): void;
  compact?: boolean;
}) {
  const zones = useMemo(() => powerZones(ftpW), [ftpW]);
  const z = s.powerW != null && s.powerW > 0 ? powerZoneOf(s.powerW, ftpW) : null;
  return (
    <View style={[compact ? styles.dataCompact : [hud.card, styles.data], { width: compact ? 218 : 300 }]}>
      <View style={styles.rowBetween}>
        <View>
          <Text style={[hud.lbl, compact && hud.lblCompact]}>Potencia</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={[styles.power, compact && { fontSize: 32 }]}>
              {s.powerW != null ? s.powerW : dash}
              <Text style={[hud.unit, { fontSize: compact ? 12 : 15 }]}> W</Text>
            </Text>
            {compact && z ? (
              <Text style={[styles.zoneLabel, { color: z.color, fontSize: 9 }]} numberOfLines={1}>
                Z{z.index} · {z.name}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={styles.seg}>
            {([3, 10] as const).map((v) => (
              <Pressable key={v} onPress={() => onAvg(v)} style={[styles.segItem, compact && { paddingHorizontal: 7, paddingVertical: 2 }, avgS === v && styles.segOn]} hitSlop={6}>
                <Text style={[styles.segText, compact && { fontSize: 10 }, avgS === v && { color: '#fff' }]}>{v}″</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onEdit} style={[styles.edit, compact && styles.editCompact]} hitSlop={8} accessibilityLabel="Editar datos">
            <Text style={[styles.editText, compact && { fontSize: 11 }]}>✎</Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.zones, compact && { marginTop: 4, gap: 2 }]}>
        {zones.map((zz) => (
          <View
            key={zz.index}
            style={[styles.zone, compact && { height: 4 }, { backgroundColor: zz.color }, z?.index === zz.index ? (compact ? { opacity: 1, height: 6 } : styles.zoneOn) : null]}
          />
        ))}
      </View>
      {!compact && (
        <Text style={[styles.zoneLabel, { color: z?.color ?? colors.textDim }]} numberOfLines={1}>
          {z ? `Z${z.index} · ${z.name}` : 'Sin potencia'}
          {z && s.powerW != null ? <Text style={{ color: colors.textDim, fontWeight: '700' }}> · {Math.round((100 * s.powerW) / ftpW)} % FTP</Text> : null}
        </Text>
      )}
      <View style={[styles.grid, compact && { marginTop: 4, rowGap: 3 }]}>
        {fields.map((f) => {
          const v = fieldValue(f, s, massKg, hr);
          return (
            <View key={f} style={styles.cell}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={[hud.lbl, compact && hud.lblCompact]} numberOfLines={1}>
                  {RIDE_FIELD_LABELS[f].replace(' (kJ ≈ kcal)', '')}
                </Text>
                {v.badge ? <Text style={[styles.badge, { backgroundColor: v.badge.color }]}>{v.badge.text}</Text> : null}
              </View>
              <Text style={[styles.cellNum, compact && { fontSize: 15 }, v.color ? { color: v.color } : null]} numberOfLines={1} adjustsFontSizeToFit>
                {v.value}
                <Text style={[hud.unit, compact && { fontSize: 9 }]}> {v.unit}</Text>
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
});

const ALL_FIELDS = Object.keys(RIDE_FIELD_LABELS) as RideField[];

/** Elegir qué datos salen en el panel (hasta 6). */
export function EditFieldsSheet({ fields, onChange, onClose, compact }: { fields: RideField[]; onChange(f: RideField[]): void; onClose(): void; compact?: boolean }) {
  const toggle = (f: RideField) => {
    if (fields.includes(f)) onChange(fields.filter((x) => x !== f));
    else if (fields.length < 6) onChange([...fields, f]);
  };
  return (
    <View style={[hud.card, styles.sheet, { width: compact ? 240 : 300 }]}>
      <View style={styles.rowBetween}>
        <Text style={styles.sheetTitle}>Editar datos</Text>
        <Pressable onPress={onClose} style={[styles.edit, { backgroundColor: colors.accent }]} hitSlop={6}>
          <Text style={styles.editText}>✓</Text>
        </Pressable>
      </View>
      <Text style={[hud.lbl, { marginBottom: 2 }]}>Potencia siempre visible · hasta 6 datos más</Text>
      <ScrollView style={{ maxHeight: compact ? 190 : 340 }} showsVerticalScrollIndicator={false}>
        {ALL_FIELDS.map((f) => {
          const on = fields.includes(f);
          return (
            <Pressable key={f} onPress={() => toggle(f)} style={[styles.opt, compact && { paddingVertical: 5 }]}>
              <Text style={[styles.optText, compact && { fontSize: 13 }]}>{RIDE_FIELD_LABELS[f]}</Text>
              <View style={[styles.chk, on && styles.chkOn]}>{on ? <Text style={styles.chkText}>✓</Text> : null}</View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Pendiente actual y cómo es el próximo kilómetro (barras). */
export const GradePanel = memo(function GradePanel({ route, positionM, grade, compact }: { route: ProcessedRoute; positionM: number; grade: number; compact?: boolean }) {
  const bars = 14;
  const ahead = useMemo(() => {
    const out: number[] = [];
    const step = 1000 / bars;
    for (let k = 0; k < bars; k++) {
      const a = routeStateAt(route, positionM + k * step), b = routeStateAt(route, positionM + (k + 1) * step);
      const dd = b.distanceM - a.distanceM;
      out.push(dd > 1 ? (b.eleM - a.eleM) / dd : 0);
    }
    const end = routeStateAt(route, positionM + 1000), start = routeStateAt(route, positionM);
    const len = end.distanceM - start.distanceM;
    return { out, avg: len > 50 ? (end.eleM - start.eleM) / len : null };
    // Recalcular cada ~10 m basta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, Math.round(positionM / 10)]);
  const w = compact ? 92 : 142;
  const h = compact ? 18 : 34;
  const bw = w / bars;
  return (
    <View style={[compact ? styles.gradeCompact : [hud.card, styles.grade], { width: compact ? 108 : 166 }]}>
      <Text style={[hud.lbl, compact && hud.lblCompact]}>Pendiente</Text>
      <Text style={[styles.gradeNum, compact && { fontSize: 22 }, { color: gradeColor(grade) }]}>
        {comma(grade * 100)}
        <Text style={[hud.unit, { fontSize: compact ? 11 : 15 }]}> %</Text>
      </Text>
      <Svg width={w} height={h}>
        {ahead.out.map((g, i) => {
          const bh = Math.max(3, Math.min(h, Math.abs(g) * (h / 0.12)));
          return <Rect key={i} x={i * bw + 1} y={h - bh} width={bw - 2} height={bh} rx={2} fill={gradeColor(g)} />;
        })}
      </Svg>
      <Text style={[hud.lbl, { fontSize: 8, marginTop: 2 }]} numberOfLines={1}>
        {ahead.avg != null ? (compact ? `1 km · ${comma(ahead.avg * 100)} %` : `próximo km · ${comma(ahead.avg * 100)} % media`) : 'última parte'}
      </Text>
    </View>
  );
});

export interface MenuAction {
  label: string;
  onPress(): void;
  danger?: boolean;
}

/** Menú (arriba a la derecha) con las acciones de la sesión. */
export function RideMenu({ visible, actions, onClose, top, right }: { visible: boolean; actions: MenuAction[]; onClose(): void; top: number; right: number }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} supportedOrientations={['landscape', 'portrait']}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.menu, { top, right }]}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            onPress={() => {
              onClose();
              a.onPress();
            }}
            style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: colors.surfaceAlt }]}
          >
            <Text style={[styles.menuItemText, a.danger && { color: colors.danger }]}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

export const hud = StyleSheet.create({
  card: { backgroundColor: 'rgba(14, 11, 30, 0.78)', borderRadius: 16 },
  lbl: { color: colors.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  lblCompact: { fontSize: 8, letterSpacing: 0.6 },
  unit: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
});

const styles = StyleSheet.create({
  time: { paddingHorizontal: 20, paddingVertical: 5, alignItems: 'center' },
  timeCompact: { paddingHorizontal: 14, paddingVertical: 2, borderRadius: 12, backgroundColor: 'rgba(14, 11, 30, 0.62)' },
  timeNum: { color: colors.text, fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'] },
  topControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { backgroundColor: 'rgba(14, 11, 30, 0.7)', alignItems: 'center', justifyContent: 'center' },
  roundOn: { backgroundColor: colors.accent },
  roundText: { color: colors.text, fontSize: 20, fontWeight: '800' },
  menuBtn: { paddingHorizontal: 14, justifyContent: 'center' },
  menuText: { color: colors.text, fontWeight: '800', fontSize: 14 },
  menuCompact: { paddingHorizontal: 11, borderRadius: 12, backgroundColor: 'rgba(14, 11, 30, 0.62)' },
  data: { padding: 12, paddingTop: 9 },
  dataCompact: { paddingHorizontal: 9, paddingTop: 4, paddingBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  power: { color: colors.power, fontSize: 52, fontWeight: '900', fontVariant: ['tabular-nums'], lineHeight: undefined },
  seg: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 9, padding: 2 },
  segItem: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7 },
  segOn: { backgroundColor: colors.accent },
  segText: { color: colors.textDim, fontWeight: '800', fontSize: 12 },
  edit: { width: 30, height: 30, borderRadius: 9, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  editCompact: { width: 22, height: 22, borderRadius: 7 },
  editText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  zones: { flexDirection: 'row', gap: 3, marginTop: 6, marginBottom: 3, alignItems: 'center' },
  zone: { flex: 1, height: 6, borderRadius: 3, opacity: 0.4 },
  zoneOn: { opacity: 1, height: 9 },
  zoneLabel: { fontSize: 11, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, rowGap: 6 },
  cell: { width: '33.3%', paddingRight: 4 },
  cellNum: { color: colors.text, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  badge: { color: '#0d0b1c', fontSize: 9, fontWeight: '900', paddingHorizontal: 5, borderRadius: 5, overflow: 'hidden' },
  sheet: { padding: 12, backgroundColor: 'rgba(14, 11, 30, 0.9)' },
  sheetTitle: { color: colors.text, fontWeight: '900', fontSize: 16 },
  opt: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  optText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  chk: { width: 22, height: 22, borderRadius: 6, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  chkOn: { backgroundColor: colors.accent },
  chkText: { color: '#fff', fontWeight: '900', fontSize: 13 },
  grade: { padding: 10, paddingTop: 8 },
  gradeCompact: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 4 },
  gradeNum: { fontSize: 34, fontWeight: '900', fontVariant: ['tabular-nums'] },
  menu: { position: 'absolute', backgroundColor: 'rgba(20, 16, 40, 0.97)', borderRadius: 14, paddingVertical: 6, minWidth: 220, borderWidth: 1, borderColor: colors.border },
  menuItem: { paddingHorizontal: 16, paddingVertical: 12 },
  menuItemText: { color: colors.text, fontWeight: '700', fontSize: 15 },
});
