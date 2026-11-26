import { Tabs } from 'expo-router/js-tabs';
import { TabRail } from '../../components/TabRail';
import { colors } from '../../theme';

/** Navegación principal: barra lateral estrecha (la app se usa en horizontal). */
export default function TabsLayout() {
  return (
    <Tabs
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tabBar={(props) => <TabRail {...(props as any)} />}
      screenOptions={{
        headerShown: false,
        tabBarPosition: 'left',
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Inicio' }} />
      <Tabs.Screen name="rutas" options={{ title: 'Rutas' }} />
      <Tabs.Screen name="entrena" options={{ title: 'Entrena' }} />
      <Tabs.Screen name="perfil" options={{ title: 'Perfil' }} />
    </Tabs>
  );
}
