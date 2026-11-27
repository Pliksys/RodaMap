import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { DEFAULT_AVATAR, useSettings, type AvatarConfig } from '../state/settings';
import { colors } from '../theme';

const SKINS = ['#f8d5b8', '#f1c27d', '#e0ac69', '#c68642', '#a0643c', '#8d5524', '#5c3a21'];
const KIT = ['#ff7a1a', '#ffd23f', '#ef4444', '#3b82f6', '#22c55e', '#8b5cf6', '#ec4899', '#14b8a6', '#f4f2ff', '#1f2937'];
const LENSES = ['#8b5cf6', '#ff7a1a', '#3b82f6', '#22c55e', '#ef4444', '#1a1530', '#ffd23f'];
const HAIR = ['#1a1209', '#3b2a20', '#7a4a24', '#c98b4a', '#e6c27a', '#9ca3af', '#b3261e'];
const BACKGROUNDS = ['#4c1d95', '#1e3a8a', '#065f46', '#9a3412', '#831843', '#134e4a', '#1e293b'];

/** Personalizar el avatar, el nombre y el maillot (también el del ciclista del mapa). */
export default function PersonalizationScreen() {
  const db = useSQLiteContext();
  const s = useSettings((st) => st.settings);
  const update = (patch: Parameters<ReturnType<typeof useSettings.getState>['update']>[1]) => void useSettings.getState().update(db, patch);
  const setAvatar = (patch: Partial<AvatarConfig>) => update({ avatar: { ...s.avatar, ...patch } });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.preview}>
        <Avatar config={s.avatar} jersey={s.jerseyColor} size={180} />
        <TextInput
          style={styles.name}
          value={s.riderName}
          onChangeText={(v) => update({ riderName: v })}
          placeholder="Tu nombre"
          placeholderTextColor={colors.textDim}
          maxLength={24}
          returnKeyType="done"
        />
        <Text style={styles.dim}>El maillot es también el del ciclista en el mapa.</Text>
        <Button title="Restablecer avatar" variant="ghost" onPress={() => update({ avatar: DEFAULT_AVATAR, jerseyColor: '#ff7a1a' })} />
      </View>

      <View style={styles.options}>
        <Swatches title="Maillot" colors={KIT} value={s.jerseyColor} onPick={(c) => update({ jerseyColor: c })} />
        <Swatches title="Casco" colors={KIT} value={s.avatar.helmet} onPick={(c) => setAvatar({ helmet: c })} />
        <Swatches title="Piel" colors={SKINS} value={s.avatar.skin} onPick={(c) => setAvatar({ skin: c })} />
        <Choice
          title="Gafas"
          options={[
            ['sport', 'Deportivas'],
            ['round', 'Redondas'],
            ['none', 'Sin gafas'],
          ]}
          value={s.avatar.glasses}
          onPick={(v) => setAvatar({ glasses: v })}
        />
        {s.avatar.glasses !== 'none' && <Swatches title="Lentes" colors={LENSES} value={s.avatar.lens} onPick={(c) => setAvatar({ lens: c })} />}
        <Choice
          title="Barba"
          options={[
            ['none', 'Sin barba'],
            ['short', 'Corta'],
            ['full', 'Completa'],
          ]}
          value={s.avatar.beard}
          onPick={(v) => setAvatar({ beard: v })}
        />
        {s.avatar.beard !== 'none' && <Swatches title="Color de barba" colors={HAIR} value={s.avatar.hair} onPick={(c) => setAvatar({ hair: c })} />}
        <Swatches title="Fondo" colors={BACKGROUNDS} value={s.avatar.background} onPick={(c) => setAvatar({ background: c })} />
      </View>
    </ScrollView>
  );
}

function Swatches({ title, colors: list, value, onPick }: { title: string; colors: string[]; value: string; onPick(c: string): void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{title}</Text>
      <View style={styles.swatches}>
        {list.map((c) => (
          <Pressable key={c} onPress={() => onPick(c)} style={[styles.swatch, { backgroundColor: c }, value === c && styles.swatchActive]} hitSlop={4} />
        ))}
      </View>
    </View>
  );
}

function Choice<T extends string>({ title, options, value, onPick }: { title: string; options: [T, string][]; value: T; onPick(v: T): void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{title}</Text>
      <View style={styles.segment}>
        {options.map(([v, label]) => (
          <Pressable key={v} onPress={() => onPick(v)} style={[styles.seg, value === v && styles.segActive]}>
            <Text style={[styles.segText, value === v && { color: colors.bg }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, flexDirection: 'row', gap: 20, flexWrap: 'wrap' },
  preview: { alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: 16, padding: 20, minWidth: 260, flexGrow: 1, flexBasis: 260 },
  name: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    fontStyle: 'italic',
    textAlign: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    minWidth: 200,
    paddingVertical: 4,
  },
  dim: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
  options: { gap: 14, backgroundColor: colors.surface, borderRadius: 16, padding: 18, flexGrow: 2, flexBasis: 360 },
  row: { gap: 8 },
  label: { color: colors.text, fontWeight: '800' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3, borderColor: 'transparent' },
  swatchActive: { borderColor: '#fff' },
  segment: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 3 },
  seg: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  segActive: { backgroundColor: colors.text },
  segText: { color: colors.text, fontWeight: '700' },
});
