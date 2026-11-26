import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  blockDurationS,
  blocksToSteps,
  formatDuration,
  stepsToBlocks,
  validateBlocks,
  workoutMetrics,
  type PowerUnit,
  type WorkoutBlock,
} from '@mapride/core';
import { Button } from '../../components/Button';
import { WorkoutChart } from '../../components/WorkoutChart';
import { getWorkout, saveWorkout } from '../../db/workouts';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';
import { newId } from '../../util/id';

const BLOCK_LABEL: Record<WorkoutBlock['type'], string> = {
  warmup: 'Calentamiento',
  steady: 'Constante',
  intervals: 'Series',
  ramp: 'Rampa',
  free: 'Libre',
  cooldown: 'Vuelta a la calma',
};

/** Bloque nuevo con valores típicos (en fracción de FTP o vatios). */
function newBlock(type: WorkoutBlock['type'], unit: PowerUnit, ftpW: number): WorkoutBlock {
  const p = (f: number) => (unit === 'ftp' ? f : Math.round(f * ftpW));
  switch (type) {
    case 'warmup':
      return { type, durationS: 600, from: p(0.45), to: p(0.7) };
    case 'cooldown':
      return { type, durationS: 480, from: p(0.6), to: p(0.4) };
    case 'ramp':
      return { type, durationS: 300, from: p(0.7), to: p(1) };
    case 'steady':
      return { type, durationS: 600, power: p(0.75) };
    case 'intervals':
      return { type, reps: 4, onS: 240, onPower: p(1.1), offS: 180, offPower: p(0.5) };
    case 'free':
      return { type, durationS: 600 };
  }
}

/** Editor de entrenos por bloques. Parámetros: `id` (editar) o `from` (duplicar). */
export default function WorkoutEditor() {
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const db = useSQLiteContext();
  const ftpW = useSettings((s) => s.settings.ftpW);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState<PowerUnit>('ftp');
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  const [loaded, setLoaded] = useState(!id && !from);

  useEffect(() => {
    const src = id ?? from;
    if (!src) return;
    void getWorkout(db, src).then((w) => {
      if (!w) return;
      if (w.blocks && w.unit) {
        setBlocks(w.blocks);
        setUnit(w.unit);
      } else {
        const conv = stepsToBlocks(w.steps);
        setBlocks(conv.blocks);
        setUnit(conv.unit);
      }
      setName(id ? w.name : `${w.name} (copia)`);
      setDescription(w.description ?? '');
      setLoaded(true);
    });
  }, [db, id, from]);

  const steps = useMemo(() => blocksToSteps(blocks, unit), [blocks, unit]);
  const metrics = useMemo(() => workoutMetrics({ name, format: 'mapride', steps }, ftpW), [steps, ftpW, name]);
  const errors = validateBlocks(name, blocks, unit);

  const update = (i: number, b: WorkoutBlock) => setBlocks((bs) => bs.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) =>
    setBlocks((bs) => {
      const j = i + d;
      if (j < 0 || j >= bs.length) return bs;
      const c = [...bs];
      [c[i], c[j]] = [c[j]!, c[i]!];
      return c;
    });
  const remove = (i: number) => setBlocks((bs) => bs.filter((_, j) => j !== i));
  const duplicate = (i: number) => setBlocks((bs) => [...bs.slice(0, i + 1), { ...bs[i]! }, ...bs.slice(i + 1)]);

  /** Cambiar de unidad convierte las potencias con el FTP actual. */
  const switchUnit = (u: PowerUnit) => {
    if (u === unit) return;
    const conv = (v: number) => (u === 'watts' ? Math.round(v * ftpW) : Math.round((v / ftpW) * 100) / 100);
    setBlocks((bs) =>
      bs.map((b) => {
        switch (b.type) {
          case 'steady':
            return { ...b, power: conv(b.power) };
          case 'intervals':
            return { ...b, onPower: conv(b.onPower), offPower: conv(b.offPower) };
          case 'free':
            return b;
          default:
            return { ...b, from: conv(b.from), to: conv(b.to) };
        }
      }),
    );
    setUnit(u);
  };

  const save = async () => {
    if (errors.length) {
      Alert.alert('Revisa el entreno', errors.join('\n'));
      return;
    }
    const wid = id ?? `created:${newId()}`;
    await saveWorkout(db, {
      id: wid,
      name: name.trim(),
      description: description.trim() || undefined,
      format: 'mapride',
      origin: 'created',
      steps,
      blocks,
      unit,
    });
    router.replace({ pathname: '/workout/[id]', params: { id: wid } });
  };

  if (!loaded) return null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: id ? 'Editar entreno' : 'Crear entreno' }} />
      <ScrollView style={styles.left} contentContainerStyle={{ gap: 10, padding: 16 }}>
        <TextInput style={styles.name} value={name} onChangeText={setName} placeholder="Nombre del entreno" placeholderTextColor={colors.textDim} />
        <TextInput
          style={styles.desc}
          value={description}
          onChangeText={setDescription}
          placeholder="Descripción (opcional)"
          placeholderTextColor={colors.textDim}
          multiline
        />
        <View style={styles.row}>
          <Text style={styles.dim}>Potencias en</Text>
          <Segment value={unit} onChange={switchUnit} />
        </View>

        {blocks.map((b, i) => (
          <BlockEditor
            key={i}
            index={i}
            block={b}
            unit={unit}
            ftpW={ftpW}
            onChange={(nb) => update(i, nb)}
            onUp={() => move(i, -1)}
            onDown={() => move(i, 1)}
            onDuplicate={() => duplicate(i)}
            onRemove={() => remove(i)}
          />
        ))}

        <Text style={styles.addTitle}>Añadir bloque</Text>
        <View style={styles.addRow}>
          {(Object.keys(BLOCK_LABEL) as WorkoutBlock['type'][]).map((t) => (
            <Button key={t} title={`+ ${BLOCK_LABEL[t]}`} variant="secondary" compact onPress={() => setBlocks((bs) => [...bs, newBlock(t, unit, ftpW)])} />
          ))}
        </View>
      </ScrollView>

      <View style={styles.right}>
        <View style={styles.preview}>
          {steps.length > 0 ? (
            <WorkoutChart steps={steps} ftpW={ftpW} height={120} />
          ) : (
            <Text style={styles.dim}>Añade bloques para ver la gráfica.</Text>
          )}
        </View>
        <View style={styles.metrics}>
          <Metric label="Duración" value={formatDuration(metrics.durationS)} />
          <Metric label="TSS" value={String(Math.round(metrics.tss))} />
          <Metric label="IF" value={metrics.intensityFactor.toFixed(2).replace('.', ',')} />
        </View>
        <Text style={styles.dim}>Con tu FTP de {ftpW} W.</Text>
        {errors.length > 0 && blocks.length > 0 && <Text style={styles.error}>{errors[0]}</Text>}
        <Button title="Guardar entreno" onPress={save} />
      </View>
    </View>
  );
}

function Segment({ value, onChange }: { value: PowerUnit; onChange(u: PowerUnit): void }) {
  return (
    <View style={styles.segment}>
      {(['ftp', 'watts'] as PowerUnit[]).map((u) => (
        <Pressable key={u} style={[styles.segItem, value === u && styles.segActive]} onPress={() => onChange(u)}>
          <Text style={styles.segText}>{u === 'ftp' ? '% FTP' : 'Vatios'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

interface BlockEditorProps {
  index: number;
  block: WorkoutBlock;
  unit: PowerUnit;
  ftpW: number;
  onChange(b: WorkoutBlock): void;
  onUp(): void;
  onDown(): void;
  onDuplicate(): void;
  onRemove(): void;
}

function BlockEditor({ index, block: b, unit, onChange, onUp, onDown, onDuplicate, onRemove }: BlockEditorProps) {
  // Potencia: en % se muestra 0–300; internamente fracción.
  const pw = {
    show: (v: number) => (unit === 'ftp' ? Math.round(v * 100) : v),
    parse: (v: number) => (unit === 'ftp' ? v / 100 : v),
    suffix: unit === 'ftp' ? '%' : 'W',
  };
  const minutes = (s: number) => Math.round((s / 60) * 100) / 100;
  const seconds = (m: number) => Math.round(m * 60);
  return (
    <View style={styles.block}>
      <View style={styles.blockHeader}>
        <Text style={styles.blockTitle}>
          {index + 1}. {BLOCK_LABEL[b.type]} · {formatDuration(blockDurationS(b))}
        </Text>
        <View style={styles.blockActions}>
          <IconBtn label="↑" onPress={onUp} />
          <IconBtn label="↓" onPress={onDown} />
          <IconBtn label="⧉" onPress={onDuplicate} />
          <IconBtn label="✕" onPress={onRemove} danger />
        </View>
      </View>
      <View style={styles.fields}>
        {b.type === 'intervals' ? (
          <>
            <Num label="Repeticiones" value={b.reps} integer onChange={(v) => onChange({ ...b, reps: v })} />
            <Num label="Trabajo (min)" value={minutes(b.onS)} onChange={(v) => onChange({ ...b, onS: seconds(v) })} />
            <Num label={`Potencia ${pw.suffix}`} value={pw.show(b.onPower)} onChange={(v) => onChange({ ...b, onPower: pw.parse(v) })} />
            <Num label="Descanso (min)" value={minutes(b.offS)} onChange={(v) => onChange({ ...b, offS: seconds(v) })} />
            <Num label={`Descanso ${pw.suffix}`} value={pw.show(b.offPower)} onChange={(v) => onChange({ ...b, offPower: pw.parse(v) })} />
          </>
        ) : (
          <>
            <Num label="Duración (min)" value={minutes(b.durationS)} onChange={(v) => onChange({ ...b, durationS: seconds(v) })} />
            {b.type === 'steady' && (
              <Num label={`Potencia ${pw.suffix}`} value={pw.show(b.power)} onChange={(v) => onChange({ ...b, power: pw.parse(v) })} />
            )}
            {(b.type === 'warmup' || b.type === 'cooldown' || b.type === 'ramp') && (
              <>
                <Num label={`Desde ${pw.suffix}`} value={pw.show(b.from)} onChange={(v) => onChange({ ...b, from: pw.parse(v) })} />
                <Num label={`Hasta ${pw.suffix}`} value={pw.show(b.to)} onChange={(v) => onChange({ ...b, to: pw.parse(v) })} />
              </>
            )}
            {b.type === 'free' && <Text style={styles.dim}>Sin objetivo: el rodillo pasa a modo pendiente.</Text>}
          </>
        )}
      </View>
    </View>
  );
}

function Num({ label, value, onChange, integer }: { label: string; value: number; onChange(v: number): void; integer?: boolean }) {
  const fmt = (v: number) => String(v).replace('.', ',');
  const [text, setText] = useState(fmt(value));
  useEffect(() => {
    const parsed = Number.parseFloat(text.replace(',', '.'));
    if (parsed !== value) setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <View style={styles.num}>
      <Text style={styles.numLabel}>{label}</Text>
      <TextInput
        style={styles.numInput}
        value={text}
        keyboardType={integer ? 'number-pad' : 'decimal-pad'}
        returnKeyType="done"
        selectTextOnFocus
        onChangeText={(t) => {
          setText(t);
          const v = Number.parseFloat(t.replace(',', '.'));
          if (Number.isFinite(v)) onChange(integer ? Math.round(v) : v);
        }}
      />
    </View>
  );
}

function IconBtn({ label, onPress, danger }: { label: string; onPress(): void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.iconBtnText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.numLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  left: { flex: 1.4 },
  right: { flex: 1, padding: 16, gap: 12 },
  name: { color: colors.text, fontSize: 22, fontWeight: '800', backgroundColor: colors.surface, borderRadius: 10, padding: 10 },
  desc: { color: colors.text, backgroundColor: colors.surface, borderRadius: 10, padding: 10, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dim: { color: colors.textDim },
  error: { color: colors.danger },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 8, padding: 2 },
  segItem: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700' },
  block: { backgroundColor: colors.surface, borderRadius: 12, padding: 10, gap: 8, borderWidth: 1, borderColor: colors.border },
  blockHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  blockTitle: { color: colors.text, fontWeight: '800' },
  blockActions: { flexDirection: 'row', gap: 6 },
  iconBtn: { backgroundColor: colors.surfaceAlt, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 },
  iconBtnText: { color: colors.text, fontWeight: '800' },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' },
  num: { gap: 3 },
  numLabel: { color: colors.textDim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  numInput: {
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    width: 96,
    fontVariant: ['tabular-nums'],
    borderWidth: 1,
    borderColor: colors.border,
  },
  addTitle: { color: colors.text, fontWeight: '800', marginTop: 6 },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preview: { backgroundColor: colors.surface, borderRadius: 12, padding: 10, minHeight: 140, justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 10 },
  metric: { backgroundColor: colors.surface, borderRadius: 10, padding: 10, flex: 1 },
  metricValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
});
