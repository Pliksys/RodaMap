import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { airDensityAt } from '@mapride/core';
import { env } from '../config';
import { checkMaptilerKey, MAX_PITCH, type KeyCheck } from '../map/styles';
import { DEFAULT_SETTINGS, useSettings, type AppSettings, type MapStyleId } from '../state/settings';
import { colors } from '../theme';
import { Button } from '../components/Button';

type NumericKey = {
  [K in keyof AppSettings]: AppSettings[K] extends number ? K : never;
}[keyof AppSettings];

const AUTO_LAP_KM = [0, 1, 2, 5, 10] as const;

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const { settings, update } = useSettings();
  const set = (patch: Partial<AppSettings>) => void update(db, patch);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.columns}>
        <View style={styles.column}>
          <Section title="Ciclista">
            <NameField value={settings.riderName} onChange={(v) => set({ riderName: v })} />
            <NumberField label="Peso ciclista" unit="kg" k="riderMassKg" min={30} max={200} set={set} s={settings} />
            <NumberField label="Peso bici" unit="kg" k="bikeMassKg" min={3} max={30} set={set} s={settings} />
            <NumberField label="FTP" unit="W" k="ftpW" min={50} max={600} integer set={set} s={settings} />
            <NumberField label="Pulso en reposo" unit="ppm" k="restHr" min={30} max={110} integer set={set} s={settings} />
            <NumberField label="Pulso máximo" unit="ppm" k="maxHr" min={120} max={230} integer set={set} s={settings} />
            {settings.trainiqProfile && settings.trainiqProfileAt > 0 ? (
              <Text style={styles.hint}>
                FTP, peso y pulso vienen de Trainiq y se actualizan al abrir la app: cámbialos allí (o desactívalo en Perfil → Trainiq).
              </Text>
            ) : null}
          </Section>
          <Section title="Modelo físico">
            <NumberField label="CdA" unit="m²" k="cda" min={0.15} max={0.7} set={set} s={settings}
              hint="0,25 acoplado · 0,32 manetas · 0,40 erguido" />
            <NumberField label="Crr" k="crr" min={0.001} max={0.02} set={set} s={settings}
              hint="0,003 cubierta buena en asfalto liso · 0,005 normal" />
            <NumberField label="Eficiencia transmisión" k="drivetrainEfficiency" min={0.8} max={1} set={set} s={settings} />
            <View style={styles.row}>
              <Text style={styles.label}>Densidad del aire según altitud</Text>
              <Switch
                value={settings.airDensityFromAltitude}
                onValueChange={(v) => set({ airDensityFromAltitude: v })}
                trackColor={{ true: colors.accent }}
              />
            </View>
            {settings.airDensityFromAltitude ? (
              <NumberField label="Temperatura" unit="°C" k="temperatureC" min={-20} max={45} set={set} s={settings}
                hint={`ρ a 0 m: ${airDensityAt(0, settings.temperatureC).toFixed(3)} · a 2000 m: ${airDensityAt(2000, settings.temperatureC).toFixed(3)} kg/m³`} />
            ) : (
              <NumberField label="Densidad del aire" unit="kg/m³" k="airDensity" min={0.7} max={1.4} set={set} s={settings} />
            )}
          </Section>
        </View>

        <View style={styles.column}>
          <Section title="Mapa">
            {Platform.OS === 'ios' && (
              <View style={styles.row}>
                <Text style={styles.label}>Mapa al rodar</Text>
                <View style={styles.segment}>
                  {(['maplibre', 'apple'] as const).map((m) => (
                    <Pressable key={m} onPress={() => set({ mapEngine: m })} style={[styles.segmentItem, settings.mapEngine === m && styles.segmentActive]}>
                      <Text style={styles.segmentText}>{m === 'apple' ? 'Apple' : 'MapTiler / OSM'}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            {Platform.OS === 'ios' && settings.mapEngine === 'apple' && (
              <Text style={styles.hint}>
                Satélite y calles de Apple, sin clave. La inclinación llega a unos 60° y no hay relieve sombreado. Las vistas previas de las rutas siguen con MapTiler / OSM.
              </Text>
            )}
            <View style={styles.row}>
              <Text style={styles.label}>Estilo</Text>
              <View style={styles.segment}>
                {(['satellite', 'hybrid', 'streets'] as MapStyleId[]).map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => set({ mapStyle: m })}
                    style={[styles.segmentItem, settings.mapStyle === m && styles.segmentActive]}
                  >
                    <Text style={styles.segmentText}>{m === 'satellite' ? 'Satélite' : m === 'hybrid' ? 'Satélite + calles' : 'Calles'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <MaptilerKeyField value={settings.maptilerKey} onChange={(v) => set({ maptilerKey: v })} />
            <View style={styles.row}>
              <Text style={styles.label}>Vista al rodar</Text>
              <View style={styles.segment}>
                {(['top', 'tilted'] as const).map((m) => (
                  <Pressable key={m} onPress={() => set({ mapView: m })} style={[styles.segmentItem, settings.mapView === m && styles.segmentActive]}>
                    <Text style={styles.segmentText}>{m === 'top' ? 'Desde arriba' : 'Inclinada'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <NumberField label="Zoom de cámara" k="cameraZoom" min={12} max={19} set={set} s={settings} />
            <NumberField label="Inclinación (vista inclinada)" unit="°" k="cameraPitch" min={0} max={MAX_PITCH} integer set={set} s={settings} />
            <Toggle label="Relieve sombreado" value={settings.mapHillshade} onChange={(v) => set({ mapHillshade: v })} />
            <Toggle label="Ruta coloreada por pendiente" value={settings.mapGradeColors} onChange={(v) => set({ mapGradeColors: v })} />
            <Toggle
              label="Comercios y lugares"
              hint="Mapa de calles: iconos de bares, tiendas, parkings… Ocultos, el mapa se lee mejor al rodar."
              value={settings.mapPois}
              onChange={(v) => set({ mapPois: v })}
            />
            <Toggle
              label="Edificios en 3D"
              hint="Mapa de calles. Con la vista muy inclinada pueden tapar la ruta."
              value={settings.mapBuildings3d}
              onChange={(v) => set({ mapBuildings3d: v })}
            />
            <Toggle
              label="Cámara dinámica"
              hint="Se acerca e inclina en las subidas y se aleja cuando vas rápido."
              value={settings.dynamicCamera}
              onChange={(v) => set({ dynamicCamera: v })}
            />
            <Toggle
              label="Fantasma (tu mejor vez)"
              hint="En las rutas que ya has completado, compites contra tu actividad más rápida."
              value={settings.ghostEnabled}
              onChange={(v) => set({ ghostEnabled: v })}
            />
          </Section>
          <Section title="Rodillo">
            <NumberField label="Dificultad (simulación)" unit="%" k="trainerDifficultyPct" min={0} max={100} integer set={set} s={settings}
              hint="Fracción de la pendiente real que nota el rodillo. 50 % es lo habitual (como Zwift); 100 % = realista." />
            <View style={styles.row}>
              <Text style={styles.label}>Aplicar bajadas</Text>
              <Switch
                value={settings.trainerApplyDescents}
                onValueChange={(v) => set({ trainerApplyDescents: v })}
                trackColor={{ true: colors.accent }}
              />
            </View>
          </Section>
          <Section title="Sesión">
            <View style={styles.row}>
              <Text style={styles.label}>Empezar al pedalear</Text>
              <Switch value={settings.autoStart} onValueChange={(v) => set({ autoStart: v })} trackColor={{ true: colors.accent }} />
            </View>
            <NumberField label="Pausa automática tras" unit="s" k="autoPauseSeconds" min={0} max={120} integer set={set} s={settings}
              hint="Segundos sin potencia (0 = desactivada). También se pausa si la velocidad llega a 0. Se reanuda al pedalear. Sólo con rodillo real." />
            <View style={styles.row}>
              <Text style={styles.label}>Vuelta automática</Text>
              <View style={styles.segment}>
                {AUTO_LAP_KM.map((km) => (
                  <Pressable key={km} onPress={() => set({ autoLapKm: km })} style={[styles.segmentItem, settings.autoLapKm === km && styles.segmentActive]}>
                    <Text style={styles.segmentText}>{km === 0 ? 'No' : `${km} km`}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <Text style={styles.hint}>
              Como el auto lap de Garmin: cada tantos km se cierra una vuelta, sale un aviso con su tiempo y queda como vuelta
              en el .fit. Sin ella, las vueltas son las del circuito.
            </Text>
          </Section>
          <Section title="Simulador (sin rodillo)">
            <NumberField label="Potencia inicial" unit="W" k="simDefaultPowerW" min={0} max={1000} integer set={set} s={settings} />
          </Section>
          <Button
            title="Restaurar valores por defecto"
            variant="secondary"
            onPress={() =>
              set({
                ...DEFAULT_SETTINGS,
                maptilerKey: settings.maptilerKey,
                riderName: settings.riderName,
                avatar: settings.avatar,
                jerseyColor: settings.jerseyColor,
                awardsSeenAt: settings.awardsSeenAt,
              })
            }
          />
        </View>
      </View>
    </ScrollView>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <View>
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent }} />
      </View>
      {hint ? <Text style={styles.toggleHint}>{hint}</Text> : null}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

interface NumberFieldProps {
  label: string;
  unit?: string;
  k: NumericKey;
  min: number;
  max: number;
  integer?: boolean;
  hint?: string;
  s: AppSettings;
  set(patch: Partial<AppSettings>): void;
}

function NumberField({ label, unit, k, min, max, integer, hint, s, set }: NumberFieldProps) {
  const fmt = (v: number) => String(v).replace('.', ',');
  const [text, setText] = useState(fmt(s[k]));
  const [error, setError] = useState(false);
  // Sólo resincroniza desde fuera (p. ej. "Restaurar"), no mientras se escribe.
  useEffect(() => {
    if (parse(text) !== s[k]) setText(fmt(s[k]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s[k]]);

  const parse = (t: string) => {
    const v = Number.parseFloat(t.replace(',', '.'));
    return Number.isFinite(v) && v >= min && v <= max ? (integer ? Math.round(v) : v) : null;
  };
  // Se guarda en cuanto el valor es válido (salir con "atrás" no pierde cambios);
  // el error sólo se muestra al terminar de editar.
  const onChange = (t: string) => {
    setText(t);
    const v = parse(t);
    if (v !== null) {
      setError(false);
      if (v !== s[k]) set({ [k]: v } as Partial<AppSettings>);
    }
  };
  const commit = () => setError(parse(text) === null);

  return (
    <View>
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.inputWrap}>
          <TextInput
            style={[styles.input, error && { borderColor: colors.danger }]}
            value={text}
            onChangeText={onChange}
            onEndEditing={commit}
            onSubmitEditing={commit}
            keyboardType="decimal-pad"
            returnKeyType="done"
            selectTextOnFocus
          />
          {unit ? <Text style={styles.unit}>{unit}</Text> : null}
        </View>
      </View>
      {error ? <Text style={styles.error}>Valor entre {fmt(min)} y {fmt(max)}</Text> : null}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

function NameField({ value, onChange }: { value: string; onChange(v: string): void }) {
  const [text, setText] = useState(value);
  return (
    <View style={styles.row}>
      <Text style={styles.label}>Nombre</Text>
      <TextInput
        style={[styles.input, { width: 200, textAlign: 'left' }]}
        value={text}
        placeholder="Tu nombre"
        placeholderTextColor={colors.textDim}
        onChangeText={(t) => {
          setText(t);
          onChange(t.trim());
        }}
        returnKeyType="done"
        autoCapitalize="words"
      />
    </View>
  );
}

function MaptilerKeyField({ value, onChange }: { value: string; onChange(v: string): void }) {
  const [text, setText] = useState(value);
  const [check, setCheck] = useState<KeyCheck | 'checking' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const effectiveKey = text.trim() || env.maptilerKey;
  const onText = (t: string) => {
    setText(t);
    setCheck(null);
    // Guardado inmediato (con un pequeño retardo para no escribir en cada tecla).
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(t.trim()), 300);
  };
  /** Guarda ya (sin esperar al retardo), cierra el teclado y valida la clave. */
  const saveAndCheck = async () => {
    if (timer.current) clearTimeout(timer.current);
    Keyboard.dismiss();
    onChange(text.trim());
    if (!effectiveKey) {
      setCheck(null);
      return;
    }
    setCheck('checking');
    setCheck(await checkMaptilerKey(effectiveKey));
  };

  const status =
    check === 'checking'
      ? { text: 'Comprobando…', color: colors.textDim }
      : check === 'ok'
        ? { text: '✓ Guardada y válida: satélite disponible', color: colors.ok }
        : check === 'invalid'
          ? { text: '✗ Guardada, pero MapTiler la rechaza: revísala', color: colors.danger }
          : check === 'network'
            ? { text: 'Guardada (no se pudo comprobar: sin conexión)', color: colors.power }
            : value
              ? { text: 'Clave guardada', color: colors.textDim }
              : env.maptilerKey
                ? { text: 'Usando la clave incluida en la app', color: colors.textDim }
                : { text: 'Sin clave: se usará el mapa de calles', color: colors.power };

  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        <Text style={styles.label}>Clave MapTiler</Text>
        <TextInput
          style={[styles.input, { width: 230, textAlign: 'left' }]}
          value={text}
          placeholder="Pega aquí tu clave"
          placeholderTextColor={colors.textDim}
          onChangeText={onText}
          onEndEditing={() => onChange(text.trim())}
          onSubmitEditing={saveAndCheck}
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      <View style={styles.row}>
        <Text style={[styles.hint, { color: status.color, flex: 1 }]}>{status.text}</Text>
        <Button title="Guardar" compact onPress={saveAndCheck} />
      </View>
      <Text style={styles.hint}>Cuenta gratuita en maptiler.com → Account → API keys.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16 },
  columns: { flexDirection: 'row', gap: 16 },
  column: { flex: 1, gap: 16 },
  section: { backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 10 },
  sectionTitle: { color: colors.accent, fontWeight: '800', textTransform: 'uppercase', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { color: colors.text, fontSize: 15, flexShrink: 1 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: {
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    width: 90,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  unit: { color: colors.textDim, width: 44 },
  hint: { color: colors.textDim, fontSize: 12 },
  error: { color: colors.danger, fontSize: 12, textAlign: 'right' },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 8, padding: 2 },
  toggleHint: { color: colors.textDim, fontSize: 12, marginTop: -2 },
  swatches: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 },
  swatch: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: '#fff' },
  segmentItem: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 6 },
  segmentActive: { backgroundColor: colors.accent },
  segmentText: { color: colors.text, fontWeight: '600' },
});
