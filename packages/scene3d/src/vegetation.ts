import * as THREE from 'three';
import type { World } from './world';
import { forestAmount, patchNoise } from './terrain';

/** Pseudoaleatorio estable por celda (siempre el mismo árbol en el mismo sitio). */
function hash(i: number, j: number, k = 0): number {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const noise = patchNoise;

/** Deforma un poco los vértices para que no parezcan conos perfectos. */
function jag(geo: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const f = 1 - amount / 2 + hash(i, 7) * amount;
    p.setX(i, p.getX(i) * f);
    p.setZ(i, p.getZ(i) * f);
  }
  geo.computeVertexNormals();
  return geo;
}

interface Layer {
  mesh: THREE.InstancedMesh;
  place(x: number, y: number, z: number, s: number, rot: number, m: THREE.Matrix4): void;
}

/**
 * Árboles y hierba alrededor de la cámara. Se recolocan cuando la cámara se ha
 * movido lo suficiente, así el coste no depende de lo larga que sea la ruta.
 */
export class Vegetation {
  private trees: Layer[] = [];
  private grass: THREE.InstancedMesh | null = null;
  private lastTree = new THREE.Vector2(1e9, 1e9);
  private lastGrass = new THREE.Vector2(1e9, 1e9);
  private readonly m4 = new THREE.Matrix4();

  constructor(
    private readonly world: World,
    scene: THREE.Scene,
    private readonly treeRadius: number,
    private readonly treeCap: number,
    private readonly grassRadius: number,
    private readonly grassCap: number,
    grassNormal: THREE.Texture,
    shadows: boolean,
  ) {
    const needles = (c: string) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, normalMap: grassNormal, normalScale: new THREE.Vector2(2.2, 2.2) });
    const trunkM = new THREE.MeshStandardMaterial({ color: '#4a382c', roughness: 0.95 });
    const tiers = [
      jag(new THREE.ConeGeometry(2.6, 4.2, 18, 3), 0.3),
      jag(new THREE.ConeGeometry(2.1, 3.6, 18, 3), 0.3),
      jag(new THREE.ConeGeometry(1.5, 3.0, 16, 2), 0.3),
    ];
    const trunk = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 8);
    const crown = (() => {
      const g = new THREE.IcosahedronGeometry(2.4, 3);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const f = 0.82 + hash(i, 3) * 0.3;
        p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 1.15, p.getZ(i) * f);
      }
      g.computeVertexNormals();
      return g;
    })();
    const pineColors = ['#22472b', '#2b5533', '#1d3f28'];
    const leafColors = ['#3d6b33', '#4a7a3a'];
    const cap = Math.max(1, Math.round(treeCap / 3));
    // pinos: 3 colores × 3 pisos; frondosos: 2 colores
    pineColors.forEach((c, ci) => {
      const mat = needles(c);
      tiers.forEach((geo, ti) => {
        const yOff = [3.6, 5.6, 7.4][ti]!;
        this.trees.push({
          mesh: new THREE.InstancedMesh(geo, mat, cap),
          place: (x, y, z, s, rot, m) => m.compose(new THREE.Vector3(x, y + yOff * s, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s * 1.1, s)),
        });
        (this.trees[this.trees.length - 1]!.mesh as THREE.InstancedMesh & { userData: { kind: string; color: number } }).userData = { kind: 'pine', color: ci };
      });
    });
    leafColors.forEach((c, ci) => {
      this.trees.push({
        mesh: new THREE.InstancedMesh(crown, needles(c), cap),
        place: (x, y, z, s, rot, m) => m.compose(new THREE.Vector3(x, y + 4.4 * s, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s)),
      });
      this.trees[this.trees.length - 1]!.mesh.userData = { kind: 'leaf', color: ci };
    });
    this.trees.push({
      mesh: new THREE.InstancedMesh(trunk, trunkM, treeCap),
      place: (x, y, z, s, _r, m) => m.compose(new THREE.Vector3(x, y + 1.1 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)),
    });
    this.trees[this.trees.length - 1]!.mesh.userData = { kind: 'trunk' };
    for (const t of this.trees) {
      t.mesh.count = 0;
      t.mesh.castShadow = shadows;
      t.mesh.receiveShadow = shadows;
      t.mesh.frustumCulled = false;
      scene.add(t.mesh);
    }

    if (grassCap > 0) {
      const tex = grassCard();
      const card = new THREE.PlaneGeometry(1.2, 0.8);
      card.translate(0, 0.4, 0);
      const b = card.clone().rotateY(Math.PI / 2);
      const merged = new THREE.BufferGeometry();
      const pa = [...card.toNonIndexed().attributes.position!.array, ...b.toNonIndexed().attributes.position!.array];
      const ua = [...card.toNonIndexed().attributes.uv!.array, ...b.toNonIndexed().attributes.uv!.array];
      merged.setAttribute('position', new THREE.Float32BufferAttribute(pa, 3));
      merged.setAttribute('uv', new THREE.Float32BufferAttribute(ua, 2));
      merged.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
      this.grass = new THREE.InstancedMesh(merged, mat, grassCap);
      this.grass.count = 0;
      this.grass.frustumCulled = false;
      this.grass.receiveShadow = shadows;
      scene.add(this.grass);
    }
  }

  update(cx: number, cz: number): void {
    if (this.lastTree.distanceTo(new THREE.Vector2(cx, cz)) > this.treeRadius * 0.15) {
      this.lastTree.set(cx, cz);
      this.placeTrees(cx, cz);
    }
    if (this.grass && this.lastGrass.distanceTo(new THREE.Vector2(cx, cz)) > this.grassRadius * 0.25) {
      this.lastGrass.set(cx, cz);
      this.placeGrass(cx, cz);
    }
  }

  private placeTrees(cx: number, cz: number): void {
    const CELL = 9;
    const R = this.treeRadius;
    const counts = new Map<THREE.InstancedMesh, number>();
    for (const t of this.trees) counts.set(t.mesh, 0);
    const pines = this.trees.filter((t) => t.mesh.userData.kind === 'pine');
    const leaves = this.trees.filter((t) => t.mesh.userData.kind === 'leaf');
    const trunks = this.trees.find((t) => t.mesh.userData.kind === 'trunk')!;
    const cap = pines[0]!.mesh.instanceMatrix.count;
    const i0 = Math.floor((cx - R) / CELL), i1 = Math.floor((cx + R) / CELL);
    const j0 = Math.floor((cz - R) / CELL), j1 = Math.floor((cz + R) / CELL);
    let total = 0;
    for (let i = i0; i <= i1 && total < this.treeCap; i++) {
      for (let j = j0; j <= j1 && total < this.treeCap; j++) {
        const x = (i + hash(i, j, 1)) * CELL, z = (j + hash(i, j, 2)) * CELL;
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz > R * R) continue;
        // densidad: bosques en manchas
        const terrainY = this.world.terrain(x, z);
        // mismo reparto que el color de bosque del terreno; algún árbol suelto en los prados
        const dens = 0.06 + forestAmount(x, z, terrainY) * 0.85;
        if (hash(i, j, 3) > dens) continue;
        const near = this.world.nearest(x, z, 11);
        if (near) continue;
        // pendiente: sin árboles en paredes
        const sl = Math.abs(this.world.terrain(x + 4, z) - terrainY) + Math.abs(this.world.terrain(x, z + 4) - terrainY);
        if (sl > 5.5) continue;
        const y = this.world.ground(x, z) - 0.3;
        const s = 0.7 + hash(i, j, 4) * 0.7;
        const rot = hash(i, j, 5) * 6.28;
        const pine = hash(i, j, 6) < 0.72 || terrainY > 1500;
        const color = Math.floor(hash(i, j, 7) * (pine ? 3 : 2));
        const group = pine ? pines.filter((t) => t.mesh.userData.color === color) : leaves.filter((t) => t.mesh.userData.color === color);
        const slot = counts.get(group[0]!.mesh)!;
        if (slot >= cap) continue;
        for (const t of group) {
          t.place(x, y, z, s, rot, this.m4);
          t.mesh.setMatrixAt(slot, this.m4);
          counts.set(t.mesh, slot + 1);
        }
        const ts = counts.get(trunks.mesh)!;
        trunks.place(x, y, z, s, 0, this.m4);
        trunks.mesh.setMatrixAt(ts, this.m4);
        counts.set(trunks.mesh, ts + 1);
        total++;
      }
    }
    for (const t of this.trees) {
      t.mesh.count = counts.get(t.mesh)!;
      t.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private placeGrass(cx: number, cz: number): void {
    if (!this.grass) return;
    const CELL = 1.7;
    const R = this.grassRadius;
    let n = 0;
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const i0 = Math.floor((cx - R) / CELL), i1 = Math.floor((cx + R) / CELL);
    const j0 = Math.floor((cz - R) / CELL), j1 = Math.floor((cz + R) / CELL);
    for (let i = i0; i <= i1 && n < this.grassCap; i++) {
      for (let j = j0; j <= j1 && n < this.grassCap; j++) {
        if (hash(i, j, 11) > 0.55 + noise(i * CELL, j * CELL) * 0.3) continue;
        const x = (i + hash(i, j, 12)) * CELL, z = (j + hash(i, j, 13)) * CELL;
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz > R * R) continue;
        const near = this.world.nearest(x, z, 5.2);
        if (near && near.d < 4.6) continue;
        const ty = this.world.terrain(x, z);
        if (ty > 2400) continue;
        const y = this.world.ground(x, z);
        const s = 0.5 + hash(i, j, 14) * 0.6;
        q.setFromAxisAngle(up, hash(i, j, 15) * 6.28);
        this.m4.compose(new THREE.Vector3(x, y - 0.05, z), q, new THREE.Vector3(s, s * (0.6 + hash(i, j, 16) * 0.6), s));
        this.grass.setMatrixAt(n++, this.m4);
      }
    }
    this.grass.count = n;
    this.grass.instanceMatrix.needsUpdate = true;
  }
}

/** Textura de hierba dibujada (hojas con transparencia). */
function grassCard(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const cx = cv.getContext('2d')!;
  for (let k = 0; k < 90; k++) {
    const x = 10 + hash(k, 1) * 236, h = 110 + hash(k, 2) * 140, bend = (hash(k, 3) - 0.5) * 50;
    const gr = cx.createLinearGradient(0, 256, 0, 256 - h);
    gr.addColorStop(0, '#2f4a1e');
    gr.addColorStop(1, hash(k, 4) < 0.3 ? '#b9c27a' : '#7fa44c');
    cx.strokeStyle = gr;
    cx.lineWidth = 2 + hash(k, 5) * 3;
    cx.lineCap = 'round';
    cx.beginPath();
    cx.moveTo(x, 256);
    cx.quadraticCurveTo(x + bend * 0.3, 256 - h * 0.5, x + bend, 256 - h);
    cx.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
