import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { DEFAULT_PHYSICS, steadyStateSpeed } from '@mapride/core/src/physics/bike-model';
import { post, PRESETS, type Quality, type SceneConfig } from './config';
import { loadDem, type Dem } from './dem';
import { World } from './world';
import { buildCorridor, buildTerrain, gradeColor, groundMaterial, roadStrip } from './terrain';
import { Vegetation } from './vegetation';
import { Rider } from './rider';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const setLoading = (text: string) => {
  $('loadingText').textContent = text;
  post({ type: 'progress', text });
};

function fail(e: unknown): void {
  const message = e instanceof Error ? e.message : String(e);
  $('loading').classList.remove('hidden');
  $('loadingText').textContent = `No se pudo cargar la escena: ${message}`;
  post({ type: 'error', message });
}

async function main(): Promise<void> {
  const cfg = window.__MAPRIDE_SCENE__;
  if (!cfg) throw new Error('falta la configuración');
  const preset = PRESETS[cfg.quality];
  const route = cfg.route;
  $('routeName').textContent = route.name;
  document.querySelectorAll<HTMLElement>('[data-quality]').forEach((el) => el.classList.toggle('on', el.dataset.quality === cfg.quality));

  // --- Recursos
  const texLoader = new THREE.TextureLoader();
  const tex = (url: string, srgb = false) =>
    new Promise<THREE.Texture>((res, rej) =>
      texLoader.load(
        url,
        (t) => {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 8;
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          res(t);
        },
        undefined,
        () => rej(new Error(`textura ${url}`)),
      ),
    );
  const a = cfg.assets;
  const texturesP = Promise.all([
    tex(a.grassDiff, true), tex(a.grassNor), tex(a.grassRough), tex(a.rockDiff, true), tex(a.rockNor),
    tex(a.gravelDiff, true), tex(a.asphaltDiff, true), tex(a.asphaltNor), tex(a.asphaltRough),
    new Promise<THREE.DataTexture>((res, rej) => new RGBELoader().load(a.sky, res, undefined, () => rej(new Error('cielo')))),
  ]);

  // --- Relieve real alrededor de la ruta (+3,5 km)
  let lat0 = Infinity, lat1 = -Infinity, lon0 = Infinity, lon1 = -Infinity;
  route.lat.forEach((la, i) => {
    lat0 = Math.min(lat0, la); lat1 = Math.max(lat1, la);
    lon0 = Math.min(lon0, route.lon[i]!); lon1 = Math.max(lon1, route.lon[i]!);
  });
  const MARGIN = 3500;
  const dLat = MARGIN / 110_574, dLon = MARGIN / (111_320 * Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180));
  let dem: Dem | null = null;
  try {
    dem = await loadDem({ west: lon0 - dLon, east: lon1 + dLon, south: lat0 - dLat, north: lat1 + dLat }, (d, t) => setLoading(`Descargando relieve ${d}/${t}…`));
  } catch (e) {
    setLoading('Sin conexión al relieve: terreno aproximado');
    console.warn(e);
  }
  setLoading('Cargando texturas…');
  const [grassD, grassN, grassR, rockD, rockN, gravelD, asphD, asphN, asphR, sky] = await texturesP;
  // Si la vista web no deja usar en WebGL imágenes de archivos locales, se pide a
  // la app que las mande incrustadas (data:) y se recarga.
  if (a.grassDiff.startsWith('file:')) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 4;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(grassD.image as CanvasImageSource, 0, 0, 4, 4);
      ctx.getImageData(0, 0, 1, 1);
    } catch {
      post({ type: 'needDataUris' });
      throw new Error('cargando las texturas de otra forma…');
    }
  }

  setLoading('Generando el terreno…');
  await new Promise((r) => setTimeout(r, 30));
  const corridor = cfg.quality === 'baja' ? 70 : 55;
  const t0 = performance.now();
  const lap = (what: string) => console.log(`[scene3d] ${what}: ${Math.round(performance.now() - t0)} ms`);
  const world = new World(route, dem, corridor);
  lap('mundo');

  // --- Escena
  const renderer = new THREE.WebGLRenderer({ antialias: cfg.quality !== 'baja', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = preset.shadows > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('app').prepend(renderer.domElement);

  const scene = new THREE.Scene();
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.environment = sky;
  scene.environmentIntensity = 0.7;
  scene.fog = new THREE.Fog('#b9c9de', 1500, 9000);

  const sun = new THREE.DirectionalLight('#fff1dc', 3.0);
  const sunDir = new THREE.Vector3(-0.5, 0.75, 0.42).normalize();
  sun.castShadow = preset.shadows > 0;
  if (preset.shadows > 0) {
    sun.shadow.mapSize.set(preset.shadows, preset.shadows);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
  }
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#dfe9ff', '#4a3f30', 0.35));

  const gMat = groundMaterial({ grass: grassD, grassNor: grassN, grassRough: grassR, rock: rockD, rockNor: rockN, gravel: gravelD });
  const pad = MARGIN - 300;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < world.n; i++) {
    minX = Math.min(minX, world.rx[i]!); maxX = Math.max(maxX, world.rx[i]!);
    minZ = Math.min(minZ, world.rz[i]!); maxZ = Math.max(maxZ, world.rz[i]!);
  }
  scene.add(buildTerrain(world, { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad }, preset.terrainGrid, gMat));
  lap('terreno');
  scene.add(buildCorridor(world, gMat));
  lap('franja');

  // Carretera: asfalto con textura, líneas y arcenes del color de la pendiente
  const asphalt = new THREE.MeshStandardMaterial({ map: asphD, normalMap: asphN, roughnessMap: asphR, color: '#8d8a92', polygonOffset: true, polygonOffsetFactor: -2 });
  const paint = new THREE.MeshStandardMaterial({ color: '#e9e7ee', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  const graded = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -4 });
  scene.add(roadStrip(world, -3.1, 3.1, 0.06, asphalt, { uv: true }));
  scene.add(roadStrip(world, -2.95, -2.82, 0.08, paint), roadStrip(world, 2.82, 2.95, 0.08, paint));
  scene.add(roadStrip(world, -0.06, 0.06, 0.08, paint, { dash: [4.5, 0] }));
  const gc = (i: number) => gradeColor(world.grade[i] ?? 0);
  scene.add(roadStrip(world, -3.1, -2.98, 0.085, graded, { color: gc }), roadStrip(world, 2.98, 3.1, 0.085, graded, { color: gc }));

  const veg = new Vegetation(world, scene, preset.treeRadius, preset.treeCap, preset.grassRadius, preset.grassCap, grassN, preset.shadows > 0);
  lap('vegetación');
  const rider = new Rider(cfg.jerseyColor, preset.shadows > 0);
  scene.add(rider.group);

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 20000);
  let composer: EffectComposer | null = null;
  if (preset.bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.15, 0.5, 0.92));
    composer.addPass(new OutputPass());
  }
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    composer?.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  // --- Controles de la demo
  let powerW = cfg.powerW;
  let mult = 1;
  let camMode: 'chase' | 'far' | 'side' = 'chase';
  const physics = { ...DEFAULT_PHYSICS, riderMassKg: cfg.riderMassKg };
  $('powerDown').onclick = () => (powerW = Math.max(50, powerW - 25));
  $('powerUp').onclick = () => (powerW = Math.min(800, powerW + 25));
  document.querySelectorAll<HTMLElement>('[data-mult]').forEach((el) => {
    el.onclick = () => {
      mult = Number(el.dataset.mult);
      document.querySelectorAll<HTMLElement>('[data-mult]').forEach((o) => o.classList.toggle('on', o === el));
    };
  });
  $('camBtn').onclick = () => {
    camMode = camMode === 'chase' ? 'far' : camMode === 'far' ? 'side' : 'chase';
    $('camBtn').textContent = `🎥 ${{ chase: 'Detrás', far: 'Lejos', side: 'Lateral' }[camMode]}`;
  };
  document.querySelectorAll<HTMLElement>('[data-quality]').forEach((el) => {
    el.onclick = () => post({ type: 'quality', quality: el.dataset.quality as Quality });
  });
  $('exitBtn').onclick = () => post({ type: 'exit' });

  // --- Bucle
  let d = Math.min(cfg.startM ?? 200, world.totalM - 50);
  let speed = 0, crank = 0, wheel = 0;
  let camHeading = world.at(d).heading;
  const camPos = new THREE.Vector3();
  let first = true;
  let frames = 0, acc = 0, last = performance.now();
  $('loading').classList.add('hidden');
  post({ type: 'ready' });

  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const p0 = world.at(d);
    const grade = world.grade[p0.i]! + (world.grade[p0.i + 1]! - world.grade[p0.i]!) * p0.t;
    const target = steadyStateSpeed(powerW, grade, physics);
    speed += (target - speed) * Math.min(1, dt * 0.8);
    d += speed * dt * mult;
    if (d >= world.totalM - 1) d = 0;
    const p = world.at(d);
    crank -= (85 / 60) * Math.PI * 2 * dt * Math.min(mult, 2);
    wheel -= (speed * mult * dt) / 0.335;
    rider.update(crank, wheel);
    rider.group.position.set(p.x, p.y + 0.06, p.z);
    rider.group.position.x += Math.cos(p.heading) * 0.9; // por la derecha de la carretera
    rider.group.position.z += Math.sin(p.heading) * 0.9;
    rider.group.rotation.set(-Math.atan(grade), Math.PI - p.heading, 0, 'YXZ');

    // cámara
    let dh = p.heading - camHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    camHeading += dh * Math.min(1, dt * 2.2);
    const fx = Math.sin(camHeading), fz = -Math.cos(camHeading);
    const rp = rider.group.position;
    const want = new THREE.Vector3();
    const look = new THREE.Vector3();
    if (camMode === 'chase') {
      want.set(rp.x - fx * 6.5, rp.y + 2.6, rp.z - fz * 6.5);
      const ahead = world.at(d + 22);
      look.set(ahead.x, ahead.y + 1.4, ahead.z);
    } else if (camMode === 'far') {
      want.set(rp.x - fx * 38, rp.y + 22, rp.z - fz * 38);
      look.set(rp.x + fx * 20, rp.y, rp.z + fz * 20);
    } else {
      want.set(rp.x + Math.cos(camHeading) * 6 - fx * 1.5, rp.y + 1.5, rp.z + Math.sin(camHeading) * 6 - fz * 1.5);
      look.set(rp.x + fx * 1.5, rp.y + 0.9, rp.z + fz * 1.5);
    }
    // que la cámara no se meta bajo el suelo
    want.y = Math.max(want.y, world.ground(want.x, want.z) + 1.2);
    if (first) { camPos.copy(want); first = false; } else camPos.lerp(want, Math.min(1, dt * 4));
    camera.position.copy(camPos);
    camera.lookAt(look);

    sun.target.position.copy(rp);
    sun.position.copy(rp).addScaledVector(sunDir, 200);
    veg.update(rp.x, rp.z);

    if (composer) composer.render();
    else renderer.render(scene, camera);

    // HUD
    frames++;
    acc += dt;
    if (acc >= 0.5) {
      const fps = frames / acc;
      const info = renderer.info.render;
      $('fps').textContent = `${Math.round(fps)} fps · ${(1000 / fps).toFixed(1)} ms · ${info.calls} llamadas · ${(info.triangles / 1000).toFixed(0)}k triángulos`;
      $('fps').className = `chip ${fps >= 50 ? 'ok' : fps >= 30 ? 'mid' : 'bad'}`;
      post({ type: 'stats', fps: Math.round(fps), ms: 1000 / fps, calls: info.calls, triangles: info.triangles });
      frames = 0;
      acc = 0;
    }
    $('km').textContent = `${(d / 1000).toFixed(2).replace('.', ',')} / ${(world.totalM / 1000).toFixed(1).replace('.', ',')} km`;
    $('spd').textContent = `${(speed * 3.6 * mult).toFixed(1).replace('.', ',')} km/h${mult > 1 ? ` (×${mult})` : ''}`;
    $('grd').textContent = `${(grade * 100).toFixed(1).replace('.', ',')} %`;
    $('grd').style.color = gradeColor(grade);
    $('pwr').textContent = `${powerW} W`;
    $('alt').textContent = `${Math.round(p.y)} m`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch(fail);
