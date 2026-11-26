import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { colors } from '../../theme';

const TYPES = ['Recuperación', 'Resistencia (Z2)', 'Tempo', 'Sweet Spot', 'Umbral', 'VO2max', 'Anaeróbico', 'Sprints'];

/**
 * Pestaña Entrena. Estructura de la fase 3; cada sección se activa en su
 * parte (importación y Mis entrenamientos → parte 2; biblioteca, tests,
 * buscador y creador → parte 3; planes → parte 6).
 */
export default function TrainTab() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <Text style={styles.h1}>Entrena</Text>
        <Button title="Importar entreno" compact disabled onPress={() => undefined} />
      </View>
      <Text style={styles.dim}>
        Los entrenos estructurados (.zwo, .erg, .mrc y .fit de TrainingPeaks) llegan en la siguiente entrega de la fase 3.
      </Text>

      <Section title="Mis entrenamientos" note="Aquí aparecerán los que importes y los que crees." />
      <Section title="Biblioteca MapRide" note="Entrenos en % de tu FTP, por tipo:">
        <View style={styles.chips}>
          {TYPES.map((t) => (
            <View key={t} style={styles.chip}>
              <Text style={styles.chipText}>{t}</Text>
            </View>
          ))}
        </View>
      </Section>
      <Section title="Tests" note="Test de rampa y test de FTP de 20′: actualizan tu FTP al terminar." />
      <Section title="Planes" note="Planes de varias semanas con calendario y entreno del día." />
      <Section title="Crear entreno" note="Editor por bloques en % de FTP o vatios." />
    </ScrollView>
  );
}

function Section({ title, note, children }: { title: string; note: string; children?: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.soon}>PRÓXIMAMENTE</Text>
      </View>
      <Text style={styles.dim}>{note}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h1: { color: colors.text, fontSize: 26, fontWeight: '800' },
  dim: { color: colors.textDim },
  section: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 8 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: colors.text, fontWeight: '800', fontSize: 16 },
  soon: { color: colors.power, fontWeight: '800', fontSize: 10, letterSpacing: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.surfaceAlt },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});
