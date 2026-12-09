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

### 1. Configuración inicial (una sola vez, sin PC)

Todo desde el navegador (vale el del iPhone):

1. **Expo**: crear el proyecto `mapride` en la cuenta personal → su id va en
   `apps/mobile/app.json` (`extra.eas.projectId`, `owner`).
2. **Apple Developer** → *Identifiers* → registrar `com.pliksys.mapride` (sin capacidades).
3. **App Store Connect** → *Apps* → **+** → nueva app con ese Bundle ID. Su *Apple ID*
   (número) va en `apps/mobile/eas.json` (`submit.production.ios.ascAppId`).
4. **App Store Connect** → *Usuarios y acceso* → *Integraciones* → clave de API con rol
   **Admin**. Key ID e Issuer ID van en `eas.json`; el `.p8` **sólo** en GitHub.
5. **GitHub** → *Settings → Secrets and variables → Actions* → secretos `EXPO_TOKEN`
   (token de expo.dev) y `ASC_API_KEY_P8` (texto del `.p8`). Team ID en el workflow
   (o variable `APPLE_TEAM_ID`).
6. **Actions → iOS TestFlight → Run workflow** marcando **"Primera vez: crear
   certificado y perfil"**. EAS no crea el certificado en modo no interactivo, así que
   esa ejecución lanza `eas build` bajo `expect` respondiendo "sí"; Apple se autentica
   con la clave de API (no pide Apple ID). Las credenciales quedan guardadas en Expo.

Alternativa con PC: `npx eas-cli login`, `npx eas-cli build -p ios --profile production
--auto-submit` y responder "sí" a las preguntas.

### 2. Instalar en el iPhone

1. App Store Connect (appstoreconnect.apple.com) → tu app → **TestFlight** →
   *Internal Testing* → crea un grupo y añádete (y a quien quieras, hasta 100 personas
   con acceso a tu cuenta de App Store Connect).
2. Instala **TestFlight** desde la App Store en el iPhone y acepta la invitación.
3. Para gente sin acceso a tu cuenta: *External Testing* (hasta 10 000; la primera
   versión pasa una revisión rápida de Apple). Se invita por correo o enlace público.

Cada versión de TestFlight caduca a los **90 días**; basta con subir una nueva.

### 3. Siguientes versiones (desde GitHub, sin PC)

**Lo normal: un PR que sube la versión** (`node .github/scripts/release.mjs patch|minor|major`;
`master` solo admite PRs). Al fusionarlo, el workflow **Release** crea la etiqueta y la
Release y lanza iOS, en caliente si se puede (ver `CHANGELOG.md`). **Actions → Release →
Run workflow** compila la versión actual para Android o repite una compilación. Lo de
abajo sirve para recompilar sin cambiar de versión.


3. **Actions → iOS TestFlight → Run workflow** (sin marcar la casilla). Por defecto
   compila en un **Mac de GitHub** (`eas build --local`, gratis en un repositorio público
   y sin el límite mensual de builds del plan gratuito de Expo; tarda unos 20–30 min) y
   la sube a TestFlight con `eas submit`. Con *builder = eas* compila en los servidores de
   Expo (se sigue en expo.dev → proyecto `mapride` → *Builds*; cuenta para el cupo).

El número de compilación lo incrementa Expo automáticamente (`autoIncrement`).

### 4. Actualizaciones en caliente (EAS Update)

La mayoría de versiones solo cambian JavaScript y **no necesitan build ni TestFlight**:

- `app.json` lleva `runtimeVersion` con la política *fingerprint*, una huella del código
  nativo: módulos, plugins, permisos y SDK. El número de versión y el JavaScript no
  cuentan.
- El workflow *iOS TestFlight* empieza con el job **decide**:
  1. Calcula la huella con `npx expo-updates runtimeversion:resolve --platform ios`.
  2. Busca una build de iOS con esa huella: en EAS (`eas build:list --runtime-version`)
     y, para las compiladas en el Mac de GitHub (que EAS no lista), el artefacto
     `ios-build-<huella>` que deja cada build enviada a TestFlight (dura 90 días).
  3. Si la hay, el job **update** publica `eas update --channel production` desde
     Linux, sin Mac y sin gastar cupo. Si no, compila como siempre. La casilla
     *force_build* obliga a compilar; *mark_built* solo anota la huella actual (para
     una build de TestFlight hecha antes de que existiera el artefacto).
- La app busca la actualización al arrancar y la aplica en el **siguiente** arranque. Al
  volver a primer plano también la descarga, como mucho cada 30 min. No recarga la app en
  marcha, para no cortar una sesión en el rodillo.
- Perfil (abajo) muestra la versión de la actualización y su fecha («· act. 9 dic»).
- Hace falta una build nueva solo si cambia algo nativo. Las builds de TestFlight caducan
  a los 90 días: aunque no cambie nada nativo, hay que recompilar antes (*force_build*).
