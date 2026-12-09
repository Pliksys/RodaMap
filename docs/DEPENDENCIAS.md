# Dependencias (Renovate)

Renovate (`renovate.json`) abre los lunes de madrugada los PRs de actualización:

| PR | Qué | Se fusiona solo | Versión nueva |
|---|---|---|---|
| «dependencias» | minor/patch de la app (JS), herramientas, GitHub Actions | ✅ si pasa toda la CI | no |
| «dependencias del backend» (etiqueta `release:patch`) | minor/patch de `backend/` (Python e imagen base) | ✅ si pasan tests y **smoke** | **patch del backend** |
| «Expo y React Native» (etiqueta `revisar`) | Expo, React Native y módulos nativos de `apps/mobile` | ❌ revisar | — |
| uno por dependencia | versiones mayores | ❌ revisar | — |

- **Smoke** (`backend.yml`, job `smoke`): construye la imagen del backend y la arranca
  contra PostgreSQL (`/health` y rutas protegidas responden 401). La imagen solo se
  publica si pasa.
- **Versión automática**: al fusionarse un PR de Renovate con `release:patch`, el job
  `image` sube el patch de `backend/pyproject.toml` en master y publica
  `ghcr.io/pliksys/mapride-backend:<versión>`.
- **Despliegue**: el job `deploy` abre y fusiona el PR que sube `appVersion` en Pliksys/helm
  (secreto `HELM_DEPLOY_TOKEN`); helm comprueba el despliegue y revierte si falla
  (`docs/despliegues.md` en Pliksys/helm).
- La app móvil no sale sola: sus cambios van en la siguiente versión (PR que la sube; ver `CHANGELOG.md`).
- Expo/React Native: actualizar con `npx expo install --fix` (versiones del SDK) y
  probar en el móvil antes de fusionar.
- Repo privado en plan Free: no hay protección de ramas; fusiona el propio Renovate
  cuando todos los checks del PR están en verde. Si algo rompe la CI, arreglarlo: es
  lo que deja pasar las actualizaciones.
