# Instalar MapRide sin tiendas (Android e iPhone)

> **Cambio de identificador (v0.1 → actual):** la app pasó de `com.mapride.app` a
> `com.pliksys.mapride` (necesario para iOS). En Android hay que **desinstalar una vez**
> la versión anterior; se pierden las actividades y rutas importadas de esa versión.

## Android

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

## iPhone / iPad (TestFlight)

Requisitos: cuenta del **Apple Developer Program** activa y cuenta gratuita en
**expo.dev**. No hace falta Mac: Expo compila en la nube (EAS Build) y sube a TestFlight.

### 1. Configuración inicial (una sola vez, desde tu PC)

Necesitas Node 22 y pnpm (`corepack enable`). En una terminal:

```bash
git clone https://github.com/Pliksys/RodaMap.git && cd RodaMap
pnpm install
cd apps/mobile
npx eas-cli@latest login            # tu cuenta de expo.dev
npx eas-cli@latest init             # crea el proyecto en Expo y añade su id a app.json
npx eas-cli@latest build -p ios --profile production --auto-submit
```

Durante el `build` te pedirá **iniciar sesión con tu Apple ID** (con 2FA) y preguntará:

- *Generate a new Apple Distribution Certificate / Provisioning Profile?* → **Sí**.
  Expo crea el identificador `com.pliksys.mapride`, el certificado y el perfil.
- Al enviar (*submit*): *Generate a new App Store Connect API Key?* → **Sí**. Queda
  guardada en Expo y permite que las siguientes compilaciones sean automáticas.
- Si la app aún no existe en App Store Connect, la crea (nombre "MapRide"; si el nombre
  está cogido en la App Store, pon otro, p. ej. "MapRide Pliksys": sólo es el nombre interno).

La compilación tarda ~15–30 min (la cola del plan gratuito puede añadir espera) y después
Apple procesa la versión unos minutos más.

`eas init` modifica `apps/mobile/app.json` (añade `extra.eas.projectId` y `owner`):
**haz commit y push de ese cambio** (o pásamelo) para que GitHub Actions pueda compilar.

### 2. Instalar en el iPhone

1. App Store Connect (appstoreconnect.apple.com) → tu app → **TestFlight** →
   *Internal Testing* → crea un grupo y añádete (y a quien quieras, hasta 100 personas
   con acceso a tu cuenta de App Store Connect).
2. Instala **TestFlight** desde la App Store en el iPhone y acepta la invitación.
3. Para gente sin acceso a tu cuenta: *External Testing* (hasta 10 000; la primera
   versión pasa una revisión rápida de Apple). Se invita por correo o enlace público.

Cada versión de TestFlight caduca a los **90 días**; basta con subir una nueva.

### 3. Siguientes versiones (desde GitHub, sin PC)

1. expo.dev → *Account settings* → **Access tokens** → crea uno.
2. GitHub → *Settings → Secrets and variables → Actions* → secreto **`EXPO_TOKEN`**.
3. **Actions → iOS TestFlight → Run workflow**. Lanza la compilación en Expo y la envía
   sola a TestFlight; te llegará la actualización en la app TestFlight.

El número de compilación lo incrementa Expo automáticamente (`autoIncrement`).
