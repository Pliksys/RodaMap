import * as THREE from 'three';
import type { World } from './world';

export interface GroundTextures {
  grass: THREE.Texture;
  grassNor: THREE.Texture;
  grassRough: THREE.Texture;
  rock: THREE.Texture;
  rockNor: THREE.Texture;
  gravel: THREE.Texture;
}

/**
 * Material del suelo: mezcla en el shader hierba, roca (pendientes fuertes y
 * altura), nieve (alta montaña) y grava (arcén), con coordenadas de mundo para
 * que las texturas no se estiren.
 */
export function groundMaterial(t: GroundTextures): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: t.grass,
    normalMap: t.grassNor,
    roughnessMap: t.grassRough,
    vertexColors: true,
    normalScale: new THREE.Vector2(1.1, 1.1),
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rockMap = { value: t.rock };
    sh.uniforms.gravelMap = { value: t.gravel };
    sh.vertexShader =
      'attribute vec4 mixW; varying vec4 vMix; varying vec2 vWorldXZ;\n' +
      sh.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n vMix = mixW; vWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;',
      );
    sh.fragmentShader =
      'uniform sampler2D rockMap; uniform sampler2D gravelMap; varying vec4 vMix; varying vec2 vWorldXZ;\n' +
      sh.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          vec3 g1 = texture2D(map, vWorldXZ * 0.33).rgb;
          vec3 g2 = texture2D(map, vWorldXZ * 0.021).rgb;
          vec3 grass = mix(g1, g2, 0.4) * vec3(0.78, 1.08, 0.55);
          // bosque visto de lejos: verde oscuro con manchas
          vec3 forest = mix(g2, g1, 0.5) * vec3(0.34, 0.55, 0.3);
          vec3 rock = texture2D(rockMap, vWorldXZ * 0.03).rgb * vec3(0.92, 0.92, 0.98);
          vec3 gravel = texture2D(gravelMap, vWorldXZ * 0.3).rgb;
          vec3 col = mix(grass, forest, vMix.w);
          col = mix(col, rock, smoothstep(0.1, 0.9, vMix.x));
          col = mix(col, vec3(0.93, 0.95, 0.99), smoothstep(0.15, 0.85, vMix.z));
          col = mix(col, gravel, vMix.y);
          diffuseColor.rgb *= col;`,
        )
        // mapa normal y de rugosidad también con coordenadas de mundo
        .replace('#include <normal_fragment_begin>', worldUv(THREE.ShaderChunk.normal_fragment_begin))
        .replace('#include <normal_fragment_maps>', worldUv(THREE.ShaderChunk.normal_fragment_maps))
        .replace('#include <roughnessmap_fragment>', worldUv(THREE.ShaderChunk.roughnessmap_fragment));
  };
  return mat;
}

const worldUv = (chunk: string) => chunk.replaceAll('vNormalMapUv', '(vWorldXZ * 0.33)').replaceAll('vRoughnessMapUv', '(vWorldXZ * 0.33)');

/** Ruido de manchas (bosques, prados, roca) compartido por el terreno y la vegetación. */
export const patchNoise = (x: number, z: number) => Math.sin(x * 0.013) * Math.cos(z * 0.011) + Math.sin(x * 0.051 + z * 0.037) * 0.5;

/** Cuánto bosque hay en un punto (0–1), según altitud y manchas. */
export const forestAmount = (x: number, z: number, y: number) => {
  const n = patchNoise(x, z);
  return Math.min(1, Math.max(0, 0.35 + n * 0.7)) * Math.min(1, Math.max(0, (2050 + n * 120 - y) / 150));
};

/** Pesos de mezcla (roca, grava, nieve, bosque) y un tinte suave por vértice. */
function weights(y: number, ny: number, roadD: number, x: number, z: number) {
  const n = patchNoise(x, z);
  const rock = Math.min(1, Math.max(0, (0.86 - ny) / 0.16) + Math.max(0, (y - 2300 - n * 120) / 300));
  const snow = Math.min(1, Math.max(0, (y - 2650 - n * 150) / 200)) * (ny > 0.55 ? 1 : 0.25);
  const gravel = roadD < 6 ? Math.min(1, (6 - roadD) / 2.2) * 0.9 : 0;
  // bosque: por debajo del límite del arbolado, laderas no muy empinadas, en manchas
  const forest = ny > 0.62 && roadD > 60 ? forestAmount(x, z, y) : 0;
  const v = 0.92 + n * 0.08;
  return { rock, snow, gravel, forest, tint: [v * 1.02, v, v * 0.92] as const };
}

/**
 * Terreno general: malla regular sobre todo el relieve. Cerca de la carretera se
 * hunde un poco para que no asome por encima; ahí manda la franja de detalle.
 */
export function buildTerrain(world: World, extent: { minX: number; maxX: number; minZ: number; maxZ: number }, grid: number, mat: THREE.Material): THREE.Mesh {
  const w = extent.maxX - extent.minX, h = extent.maxZ - extent.minZ;
  const g = new THREE.PlaneGeometry(w, h, grid, grid).rotateX(-Math.PI / 2);
  g.translate(extent.minX + w / 2, 0, extent.minZ + h / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const spacing = Math.max(w, h) / grid;
  const lowerR = Math.min(world.corridorM - 4, Math.max(18, spacing * 1.5));
  const roadD = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let y = world.terrain(x, z);
    const near = world.nearest(x, z, lowerR);
    if (near) {
      y = Math.min(y, world.blend(world.ry[near.i]!, y, near.d)) - 1.8;
      roadD[i] = near.d;
    } else roadD[i] = 1e9;
    pos.setY(i, y);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const mix: number[] = [], col: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const wgt = weights(pos.getY(i), nrm.getY(i), roadD[i]!, pos.getX(i), pos.getZ(i));
    mix.push(wgt.rock, wgt.gravel, wgt.snow, wgt.forest);
    col.push(...wgt.tint);
  }
  g.setAttribute('mixW', new THREE.Float32BufferAttribute(mix, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Desplazamientos laterales de la franja de detalle (m, un lado). */
const OFFSETS = [3.4, 4.2, 5.5, 7.5, 10, 13.5, 18, 24, 31, 40, 50, 62, 76, 92];

/**
 * Franja de detalle a lo largo de la carretera: secciones cada pocos metros con
 * la plataforma, el arcén y la ladera que se funde con el relieve.
 */
export function buildCorridor(world: World, mat: THREE.Material): THREE.Mesh {
  const n = world.n;
  const offs = OFFSETS.filter((o) => o < world.corridorM);
  offs.push(world.corridorM);
  const cols = [...offs.map((o) => -o).reverse(), ...offs];
  const nc = cols.length;
  const positions = new Float32Array(n * nc * 3);
  const roadD = new Float32Array(n * nc);
  for (let i = 0; i < n; i++) {
    const h = world.heading[i]!;
    const rx = Math.cos(h), rz = Math.sin(h);
    const reachL = world.reachLeft[i]!, reachR = world.reachRight[i]!;
    for (let c = 0; c < nc; c++) {
      const o = cols[c]!;
      const reach = o < 0 ? reachL : reachR;
      // por el interior de las curvas cerradas la franja se encoge
      const oo = Math.sign(o) * Math.min(Math.abs(o), Math.abs(o) <= 4.2 ? Math.abs(o) : Math.max(4.3, (Math.abs(o) / world.corridorM) * reach));
      const x = world.rx[i]! + rx * oo, z = world.rz[i]! + rz * oo;
      const t = world.terrain(x, z);
      let y = world.blend(world.ry[i]!, t, Math.abs(oo));
      // el borde exterior se mete un poco bajo el terreno general (sin rendijas)
      if (c === 0 || c === nc - 1) y -= 0.6;
      const k = (i * nc + c) * 3;
      positions[k] = x; positions[k + 1] = y; positions[k + 2] = z;
      roadD[i * nc + c] = Math.abs(oo);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let c = 0; c < nc - 1; c++) {
      const a = i * nc + c, b = a + 1, d = a + nc, e = d + 1;
      index.push(a, b, d, b, e, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const mix: number[] = [], col: number[] = [];
  for (let v = 0; v < n * nc; v++) {
    const wgt = weights(positions[v * 3 + 1]!, Math.abs(nrm.getY(v)), roadD[v]!, positions[v * 3]!, positions[v * 3 + 2]!);
    mix.push(wgt.rock, wgt.gravel, wgt.snow, wgt.forest);
    col.push(...wgt.tint);
  }
  g.setAttribute('mixW', new THREE.Float32BufferAttribute(mix, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export const gradeColor = (g: number) =>
  g < -0.02 ? '#60a5fa' : g < 0.02 ? '#34d399' : g < 0.04 ? '#a3e635' : g < 0.06 ? '#facc15' : g < 0.08 ? '#fb923c' : g < 0.1 ? '#ef4444' : '#c026d3';

/**
 * Cinta paralela a la carretera entre dos desplazamientos laterales (asfalto,
 * líneas, arcenes de color). `dash` = discontinua.
 */
export function roadStrip(
  world: World,
  a: number,
  b: number,
  lift: number,
  material: THREE.Material,
  opts: { color?: (i: number) => string; dash?: [number, number]; uv?: boolean } = {},
): THREE.Mesh {
  const pos: number[] = [], uvs: number[] = [], cols: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  let v = 0;
  for (let i = 0; i < world.n; i++) {
    const h = world.heading[i]!;
    const rx = Math.cos(h), rz = Math.sin(h);
    const y = world.ry[i]! + lift;
    pos.push(world.rx[i]! + rx * a, y, world.rz[i]! + rz * a, world.rx[i]! + rx * b, y, world.rz[i]! + rz * b);
    const vv = world.dist[i]! / Math.max(1, Math.abs(b - a) * (opts.uv ? 1 : 1));
    uvs.push(0, vv, 1, vv);
    c.set(opts.color ? opts.color(i) : '#ffffff');
    cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < world.n - 1) {
      const on = !opts.dash || Math.floor(world.dist[i]! / opts.dash[0]) % 2 === 0;
      if (on) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    v += 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return mesh;
}
