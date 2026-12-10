# Changelog

Versión visible de la app (`expo.version` en `apps/mobile/app.json`) y número de
compilación entre paréntesis (lo incrementa Expo en cada build). Se ven en **Perfil**
(abajo) y en los informes de error.

## Cómo se publica una versión

`master` solo admite cambios por PR, así que la versión se sube en un PR:

```bash
node .github/scripts/release.mjs patch   # o minor / major
```

- **patch** (0.1.0 → 0.1.1): una entrega o arreglos;
- **minor** (0.1.x → 0.2.0): al cerrar una fase;
- **major** (0.x → 1.0.0): versión "estable" o cambio grande.

El script sube `expo.version` y pasa lo de "Sin publicar" a la nueva versión. Al
fusionar el PR, el workflow **Release** crea la etiqueta `vX.Y.Z` y la Release de GitHub
y lanza iOS: **actualización en caliente** si no cambia nada nativo (la app la baja sola),
o build a TestFlight si cambia. Android, o repetir una compilación: **Actions → Release →
Run workflow**. Cada PR añade sus cambios en "Sin publicar".

## [Sin publicar]

## 0.10.0 — 2026-12-10

- **Vueltas automáticas** (Ajustes → Sesión → *Vuelta automática*: 1, 2, 5 o 10 km),
  como el auto lap de Garmin. Al cerrar cada vuelta sube un aviso en el centro de la
  pantalla, sobre un halo difuminado que deja ver el mapa: número de vuelta, tiempo,
  distancia, potencia y velocidad media, y lo que has ganado o perdido respecto a la
  anterior. Desaparece a los pocos segundos. Las vueltas quedan en el .fit (Garmin
  las muestra como laps), en el detalle de la actividad y en el conector de Claude
  (servidor 0.5.1). Nuevo dato para el panel: *Tiempo de vuelta*. Sin vuelta
  automática, las vueltas siguen siendo las del circuito.

- **Versiones sin pasar por el Mac cuando se puede:** la decisión de publicar en caliente
  ahora tiene en cuenta también las builds hechas en el Mac de GitHub (antes solo las de
  Expo, así que siempre se compilaba). Y la versión se publica al fusionar el PR que la
  sube (`master` ya no admite pushes directos).

## 0.9.0 — 2026-12-09

- **Continuar una ruta si la app se cierra:** el progreso se guarda cada 30 s y al
  pasar a segundo plano. Al volver a abrir la app, si una ruta se quedó a medias, se
  ofrece **continuarla** en el mismo punto (tiempo, distancia y datos incluidos),
  **guardar** lo hecho o descartarla.
- **Menos memoria en rutas largas:** lo ya recorrido se pinta con un degradado sobre
  la línea de la ruta en vez de mandar al mapa una línea nueva cada 15 m (con una
  hora de ruta eran miles de puntos; es la causa más probable del cierre a la hora).
- **Subida a Garmin:** el .fit se envía dentro de un JSON (como la sincronización);
  antes fallaba con «No se puede conectar con el servidor» aunque hubiera conexión.
  Los errores de red muestran ahora el detalle. Necesita el servidor 0.5.0.
- **Registro del rodillo:** cada actividad guarda lo que el rodillo acepta en cada
  momento (pendiente en simulación o vatios en ERG) y las órdenes que rechaza, para
  poder ver si la simulación le llega bien.

## 0.8.0 — 2026-12-09

- **CI en runners de GitHub**: el repo es público, así que tests, imágenes, APK de Android
  y builds de iOS (Mac de GitHub) corren gratis en GitHub y nada en los runners del
  clúster: el código de un PR ajeno nunca llega a él.

- **Mapa de Apple en iPhone/iPad** (Ajustes → Mapa → *Mapa al rodar: Apple*): satélite,
  satélite con calles o calles de Apple al rodar, sin clave de MapTiler ni cupos. Con
  Apple la vista inclinada llega a unos 60° y no hay relieve sombreado; las vistas previas
  de las rutas siguen con MapTiler / OSM. En Android, sin cambios.

- **Actualizaciones en caliente** (EAS Update): las versiones que solo cambian la app por
  dentro llegan solas al abrirla, sin pasar por TestFlight. Solo hará falta instalar una
  build nueva cuando cambie algo nativo. Perfil muestra la fecha de la actualización.

- **Entreno del día de Garmin con objetivos en vatios:** se tomaban como % de FTP
  (140 W salía como 140 % del FTP). Garmin los guarda en vatios: ahora se respetan.
  Arreglado en el servidor (backend 0.4.1); hay que volver a cargar el entreno.

## 0.7.0 — 2026-12-08

- **Datos del ciclista desde Trainiq:** con Trainiq conectado, al abrir la app se copian
  tu FTP, peso y pulso máximo y en reposo (Trainiq manda), así las zonas, el ERG y la
  simulación usan los mismos datos. Se puede desactivar o forzar en **Perfil → Trainiq**.
  Con Trainiq anterior a 0.18.0 solo se copia el FTP.

- **Conector de Claude (MCP):** Claude puede leer tus actividades (con los bloques de
  cada entreno y su cumplimiento), rutas importadas, entrenos propios, perfil y curva de
  potencia, desde claude.ai o la app de Claude y desde cualquier sitio. Se autoriza con
  un código de 6 cifras de **Perfil → Conectar con Claude**, donde también se ven y se
  revocan las conexiones. Solo lectura. Backend 0.4.0.

## 0.6.0 — 2026-12-08

- **Trainiq**: conecta tu calendario de Trainiq (Perfil → Trainiq) y sus entrenos de
  bici estructurados de hoy a dos semanas vista aparecen en **Entrena → Trainiq**, con
  el día («Hoy», «Mañana», «mié 10»), listos para rodarlos en ERG con tu FTP. La
  conexión es por OAuth en el navegador; la contraseña no pasa por MapRide.
- **Mapa más limpio y más inclinado, estilo navegador:**
  - en el mapa de calles se ocultan por defecto los iconos de comercios, bares y
    parkings, y los edificios se ven planos (dos interruptores nuevos en Ajustes → Mapa
    para volver a mostrarlos);
  - la vista inclinada llega ahora a 75° (antes 60°), y en las subidas la cámara
    dinámica nunca baja de la inclinación elegida;
  - la ruta es más gruesa de cerca y fina a lo lejos; lo ya recorrido queda en gris;
  - el ciclista es más grande y detallado, y apoya la rueda sobre la ruta.

## 0.5.0 — 2026-12-03

- **Nueva pantalla de los entrenos estructurados**, más limpia (sin tarjetas):
  - arriba a la izquierda, el bloque actual (cuenta atrás, objetivo, zona y progreso) y
    los siguientes, cada vez más tenues;
  - abajo, tu potencia frente al objetivo con un indicador de desvío, la gráfica de
    todo el entreno con tu potencia encima (**roja** donde te pasas y **azul** donde te
    quedas corto) y los controles de intensidad, ERG y saltar bloque;
  - cuenta atrás grande en los últimos 5 segundos de cada bloque con el siguiente
    objetivo.
- **Paisaje animado de perfil** en los entrenos sin ruta: montañas y árboles en capas
  que pasan a tu velocidad, el ciclista pedaleando a tu cadencia (con el color de tu
  maillot), líneas de velocidad en las series duras y un cielo que va del atardecer a la
  noche según avanza el entreno.

- CI: compilando en Expo (`builder: eas`), el workflow de iOS espera a que la build
  termine y a que el envío llegue a App Store Connect; antes salía en verde nada más
  encargarla.

## 0.4.0 — 2026-12-03

- **Iniciar sesión al abrir la app**: sin sesión, lo primero es la pantalla de
  Iniciar sesión con Apple (con la dirección del servidor). Si la cuenta está pendiente
  de aprobación o desactivada, se avisa. Con la sesión iniciada la app funciona sin
  conexión.
- **Tus datos, guardados en tu servidor**: actividades completas, rutas importadas,
  entrenos creados o importados, rutas favoritas, ajustes (FTP, peso, zonas, avatar…) y
  el plan activo. Se sincronizan al abrir la app, al volver a ella y cada 2 minutos;
  si reinstalas o cambias de móvil, al iniciar sesión se recupera todo. Si cambias lo
  mismo en dos sitios, gana el cambio más reciente. Estado y "Sincronizar ahora" en
  Cuenta y Garmin.
- **Recorridos de Garmin Connect**: botón **Garmin** en Rutas para importar tus
  recorridos de ciclismo como rutas.
- **Entreno del día de Garmin** en Inicio: los entrenos de ciclismo programados hoy en
  tu calendario de Garmin (Garmin Coach, tu entrenador…), listos para rodar en ERG.
- Backend 0.3.0: `GET/POST /v1/sync` (copia de los datos de la app, comprimida, por
  usuario) y respuestas comprimidas con gzip.

## 0.3.2 — 2026-12-03

- **Backend de MapRide** (`backend/`, fase 4): API en Python (FastAPI) con PostgreSQL.
  **Iniciar sesión con Apple** (el primer usuario es el administrador; los demás quedan
  pendientes hasta que los apruebe) y conexión con Garmin Connect: iniciar sesión en
  Garmin una vez (con código de verificación si hace falta; la contraseña no se guarda y
  la sesión de Garmin va **cifrada**), subir actividades `.fit` sin duplicados, listar y
  descargar recorridos y leer el entreno del día. La CI publica la imagen
  `ghcr.io/pliksys/mapride-backend`.
- **Cuenta y Garmin en la app** (Perfil o menú → Cuenta y Garmin): dirección del
  servidor, **Iniciar sesión con Apple** (la sesión se guarda en el llavero del iPhone),
  conectar Garmin (con código de verificación si lo pide) y, para el administrador, la
  lista de **usuarios** para aprobarlos o desactivarlos.
- **Subida automática a Garmin** al guardar cada actividad (se puede desactivar); en el
  resumen de la actividad se ve si ya está en Garmin o se puede subir/reintentar a mano.
- Parches del SDK de Expo (58.1.1).

## 0.3.1 — 2026-11-28

- **Pantalla de rodar más compacta en el móvil**: abajo, un degradado oscuro en lugar de
  cajas, con datos, perfil y pendiente más pequeños (la potencia con su zona en la misma
  línea); tiempo, botones y avisos más pequeños y transparentes; el panel del rodillo y el
  del simulador pasan a ser una sola línea (en ERG, − vatios +). En tablet sigue igual.
- **Mapa más limpio**: satélite **sin nombres de calles** por defecto (en Ajustes → Mapa
  está "Satélite + calles"), **más alejado** en la vista desde arriba y la ruta y la flecha
  más finas.

## 0.3.0 — 2026-11-28

- **Nueva pantalla de rodar**:
  - **Arriba en el centro**: el tiempo en movimiento.
  - **Arriba a la izquierda**: avisos de subida y fantasma.
  - **Arriba a la derecha**: zoom ±, ✋ mover el mapa, 🧭 norte arriba y **☰ Menú**
    (pausa, editar datos, vista, terminar).
  - **Abajo a la izquierda**:
    - la potencia grande, con media **3″ o 10″** a elegir;
    - la barra de zonas, con tu zona y el % de FTP;
    - velocidad, pulso y cadencia;
    - con ✎ eliges hasta 6 datos (potencia media y máxima, W/kg, kJ, velocidad media,
      distancia…).
  - **Abajo en el centro**: el perfil, con **km hechos / totales** y **desnivel hecho /
    total**.
  - **Abajo a la derecha**: la pendiente y barras del **próximo kilómetro**.
- **Mapa desde arriba** por defecto (como Rouvy), con una flecha de tu posición; la vista
  inclinada sigue en Ajustes → Mapa o en el menú.
- **Explorar el mapa**: con ✋ arrastras y haces zoom libremente para ver la ruta;
  **🚴 Volver al ciclista** recentra.

## 0.2.6 — 2026-11-27

- **Retirada la prueba 3D** de la app (fue bien: 60 fps estables); el 3D se retomará más
  adelante con otra prueba. La app vuelve a pesar unos 10 MB menos.
- **Nuevos recuadros al rodar**: cada dato en su propio recuadro, con la etiqueta arriba y
  el número grande; panel del rodillo con su nombre; barra inferior con el perfil donde lo
  recorrido se atenúa y el fantasma aparece como punto violeta.
- **Gráfica del entreno al rodar**: más grande, con una **flecha** que marca por dónde vas
  y tu **potencia real dibujada encima** del bloque (si el bloque es de 200 W y subes a
  230 W, se ve). Antes la línea no se actualizaba.

## 0.2.5 — 2026-11-27

- **Prueba 3D (beta)** en la ficha de cada ruta: la ruta con su relieve real en 3D
  (Three.js), con carretera, arcenes del color de la pendiente, bosques, hierba y un
  ciclista que pedalea. Recorrido automático (potencia ±, velocidad ×1–×8), tres cámaras
  (detrás, lejos, lateral), calidad baja/media/alta y contador de fps para medir el
  rendimiento en el móvil.

## 0.2.4 — 2026-11-27

- **Arreglado**: la app se cerraba al entrar a rodar en 0.2.3. El relieve sombreado
  pasaba un color suelto donde MapLibre en iOS espera una lista de colores (visto en el
  informe de fallo). De paso, la capa de "lo ya recorrido" ya no empieza con una línea
  sin puntos.

## 0.2.3 — 2026-11-27

- **Relieve sombreado** sobre el satélite: montañas y valles se leen mucho mejor.
- **Ruta coloreada por pendiente** (azul bajada, verde llano, amarillo, naranja, rojo y
  morado en los muros) y **lo ya recorrido atenuado**.
- **Marcas de kilómetro** sobre la ruta (cada 1, 5 o 10 km según la longitud).
- **Aviso de subidas**: "Subida en 400 m · 5,2 km al 7 %" y, ya subiendo, lo que queda
  hasta la cima, el desnivel restante y la categoría.
- **Cámara dinámica**: se acerca e inclina en las subidas y se aleja cuando vas rápido.
- **Fantasma**: en rutas que ya completaste compites contra tu vez más rápida (punto
  violeta en el mapa y diferencia en segundos y metros).
- Todo se puede desactivar en Ajustes → Mapa.
- **Mapa del recorrido** en el resumen de cada actividad: lo que hiciste de verdad (de la
  salida a donde paraste) y, si no llegaste al final, la ruta completa punteada de fondo.
- **Al dejar de pedalear la potencia cae a 0 enseguida**: el D500 seguía mandando la
  última cadencia (98 rpm durante 50 s en la prueba) y una potencia que bajaba poco a
  poco; ahora se detecta y la pausa automática llega unos 40 s antes.

## 0.2.2 — 2026-11-27

- **Logo y letras de MapRide**: una ruta que dibuja una "M" con dos puertos y el ciclista
  en la cima. Nuevo icono de la app.
- **Pantalla de carga** al abrir: logo, "MapRide" debajo y *Cargando…*.
- **Menú** desde el avatar de la barra lateral: Perfil, Personalización, Logros, Trofeos,
  Actividades, Dispositivos y Ajustes (iniciar sesión llegará con el servidor).
- **Avatar personalizable**: piel, casco, gafas, lentes, barba, fondo y maillot (el mismo
  que lleva el ciclista en el mapa).
- **Logros** con niveles bronce/plata/oro/platino (kilómetros, desnivel, salidas, horas,
  entrenos y semanas seguidas) y **trofeos** (centenario, 1000 m en una salida, sprinter,
  test de FTP, madrugador, puertos míticos, circuitos…). Aviso al conseguirlos al guardar.

## 0.2.1 — 2026-11-27

- **Zonas de potencia y pulso** en Perfil: 7 zonas de Coggan a partir del FTP y 5 de
  pulso, por % de FC máxima o Karvonen (reserva cardiaca).
- **Rodando**, los datos de potencia y pulso muestran la zona en la que estás
  (p. ej. "Z3 · Tempo") con su color.
- **Resumen de actividad**: tiempo en cada zona de potencia y de pulso, en barras.

## 0.2.0 — 2026-11-26

- **Planes de entrenamiento**: Base aeróbica 4 sem, Mejora de FTP 6 sem (con tests),
  Bloque VO2max 4 sem y Mantenimiento 2 días; calendario por semanas con estado de cada
  sesión (hecha, hoy, pendiente, perdida), progreso y *empezar hoy / el lunes*.
- **Entreno del día** del plan en Inicio y aviso en Entrena.
- **Curva de forma** (CTL/ATL/TSB) en Inicio y Perfil, calculada con la potencia
  normalizada de cada actividad.
- **Récords de potencia** (5″, 1′, 5′, 20′, 60′) en Perfil, con aviso al batirlos.
- El TSS semanal usa la potencia normalizada.

## 0.1.2 — 2026-11-26

- Ruta desde casa: por **distancia** (10–80 km o escrita) o por **tiempo** (45′–3h o
  escrito, con el modelo físico y tu FTP); **desnivel** objetivo (llano, ondulado,
  montaña o metros) probando 3 direcciones; reintentos automáticos si BRouter falla y
  mensaje con el motivo.

## 0.1.1 — 2026-11-26

- Exportar `.fit` de cada actividad (ciclismo virtual, laps por vuelta, NP/IF/TSS).
- Importar rutas GPX, TCX y FIT.
- Ruta circular desde la ubicación (BRouter).
- Versión y compilación visibles en Perfil; informe de errores con la versión real.
- Workflow de Release con versión semver (patch/minor/major), etiqueta y Release.
- Arreglos: botón de volver mostraba "(tabs)" (ahora sólo la flecha); etiquetas de filtros cortadas en Rutas y Entrena.

## 0.1.0 — 2026-11-26 (compilaciones 1–6)

- (6) Arreglo del menú lateral (`emit` de undefined) · fase 3 parte 4: circuito,
  arranque/pausa/reanudación automáticos, resumen en pausa, ciclista animado.
- (5) Expo 58.1 alineado y diagnóstico de errores · fase 3 parte 3: biblioteca de
  entrenos, tests de FTP, buscador y editor.
- (4) Diseño estilo Rouvy · fase 3 parte 2: entrenos estructurados en ERG.
- (3) Fase 3 parte 1: navegación con pestañas.
- (2) Primera versión de iOS: fases 1 y 2 (mapa, simulador, rodillo FTMS, pulsómetro).
