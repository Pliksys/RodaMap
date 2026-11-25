# Instalar MapRide en Android (tablet o móvil) sin Play Store

Hay tres formas. Para empezar, la **A** es la más sencilla; para desarrollar, la **C**.

## A. APK desde GitHub Actions (sin instalar nada)

1. (Opcional) En GitHub → *Settings → Secrets and variables → Actions*, crea el
   secreto `MAPTILER_KEY` con tu clave de MapTiler (si no, la pones luego en Ajustes).
2. Pestaña **Actions → Android APK → Run workflow** (elige la rama).
3. Al terminar (~15–25 min), descarga el artefacto `mapride-apk` (un .zip con el .apk).
4. Pásalo a la tablet (Drive, cable, Telegram…) y ábrelo. Android pedirá permitir
   "instalar apps de orígenes desconocidos" para esa app (Ajustes → Seguridad).

El APK va firmado con la clave de depuración: vale para uso personal y para tu gente,
pero para actualizar hay que instalar encima un APK firmado con la misma clave (los
de este workflow lo están).

## B. APK con EAS Build (servicio de Expo, gratuito con límites)

```bash
cd apps/mobile
npx eas-cli@latest login          # cuenta gratuita de expo.dev
npx eas-cli@latest build -p android --profile preview
```
Al terminar da un enlace/QR para descargar el APK. El perfil `development` genera
un *development build* para desarrollar con recarga en caliente (opción C sin Android Studio).

## C. Compilar en tu PC (desarrollo)

Requisitos: Node 22, pnpm 10, JDK 17, Android Studio (SDK + NDK que pida Gradle).

```bash
pnpm install
cd apps/mobile
cp .env.example .env              # y rellena EXPO_PUBLIC_MAPTILER_KEY
npx expo run:android              # compila, instala en el dispositivo USB y arranca Metro
```
Activa en la tablet *Opciones de desarrollador → Depuración USB*. Con el
*development build* instalado, `pnpm --filter @mapride/mobile start` basta para
recargar cambios de JavaScript sin recompilar.

> Expo Go **no** sirve: la app usa módulos nativos (MapLibre y, en la fase 2, BLE).

## Clave de MapTiler (mapa satélite)

1. Crea una cuenta gratuita en <https://cloud.maptiler.com/>.
2. *Account → API keys* → copia la clave por defecto (o crea una).
3. Ponla en `apps/mobile/.env` (`EXPO_PUBLIC_MAPTILER_KEY=...`) antes de compilar,
   o en la app: **Ajustes → Mapa → Clave MapTiler**. Cada persona puede usar la suya.

El plan gratuito es para uso no comercial y tiene un cupo mensual de peticiones
(consulta el valor vigente en su web). Una salida de 1 h a zoom 16,5 descarga del
orden de cientos a pocos miles de teselas; MapLibre las guarda en caché, así que
repetir ruta consume mucho menos. Sin clave, la app usa el mapa de calles de
OpenFreeMap (gratis y sin límites).

## iPhone/iPad (más adelante)

Ver la sección 9 de [ARQUITECTURA.md](ARQUITECTURA.md): cuenta de desarrollador de
Apple (99 USD/año) + EAS Build (sin Mac) o TestFlight.
