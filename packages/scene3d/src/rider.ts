import * as THREE from 'three';

/** Coloca un cilindro entre dos puntos. */
function stretch(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  const dir = b.clone().sub(a);
  mesh.scale.set(1, dir.length(), 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

/** Rodilla por cinemática inversa de dos huesos (hacia delante). */
function knee(hip: THREE.Vector3, foot: THREE.Vector3, l1: number, l2: number): THREE.Vector3 {
  const d = hip.distanceTo(foot);
  const dd = Math.min(d, l1 + l2 - 1e-3);
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const dir = foot.clone().sub(hip).normalize();
  const mid = hip.clone().addScaledVector(dir, a);
  // perpendicular en el plano sagital (y,z), hacia delante (+z)
  const perp = new THREE.Vector3(0, -dir.z, dir.y);
  if (perp.z < 0) perp.negate();
  return mid.addScaledVector(perp, h);
}

/**
 * Ciclista con bici: cuerpo fijo y piernas que siguen a los pedales (bielas)
 * según la cadencia. En coordenadas locales mira hacia +z.
 */
export class Rider {
  readonly group = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private readonly crank = new THREE.Group();
  private readonly legs: { thigh: THREE.Mesh; shin: THREE.Mesh; kneeJ: THREE.Mesh; foot: THREE.Mesh; side: number }[] = [];
  private readonly bb = new THREE.Vector3(0, 0.3, 0.02);

  constructor(jersey: string, shadows: boolean) {
    const mat = (c: string, rough = 0.55, metal = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
    const black = mat('#15131c', 0.45), skin = mat('#d9a066', 0.7), jer = mat(jersey, 0.5), white = mat('#f4f2ff', 0.35);
    const frame = mat('#ff7a1a', 0.3, 0.4), tyre = mat('#141018', 0.85), rim = mat('#c9c6d8', 0.3, 0.8);
    const cyl = (r: number, m: THREE.Material) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), m);
    const tube = (a: number[], b: number[], r: number, m: THREE.Material) => {
      const t = cyl(r, m);
      stretch(t, new THREE.Vector3(...a), new THREE.Vector3(...b));
      return t;
    };

    for (const z of [0.52, -0.5]) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.016, 10, 40), tyre));
      g.add(new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.012, 8, 40), rim));
      for (let k = 0; k < 16; k++) {
        const sp = tube([0, 0, 0], [0, 0.3, 0], 0.0025, rim);
        const h = new THREE.Group();
        h.add(sp);
        h.rotation.z = (k / 16) * Math.PI * 2;
        g.add(h);
      }
      g.rotation.y = Math.PI / 2;
      g.position.set(0, 0.335, z);
      this.wheels.push(g);
      this.group.add(g);
    }
    const bb = [0, 0.3, 0.02], seat = [0, 0.82, -0.14], head = [0, 0.8, 0.42], rear = [0, 0.335, -0.5], front = [0, 0.335, 0.52];
    this.group.add(tube(bb, seat, 0.02, frame), tube(bb, head, 0.024, frame), tube(seat, head, 0.018, frame));
    this.group.add(tube(bb, rear, 0.012, frame), tube(seat, rear, 0.011, frame), tube(head, front, 0.016, frame));
    this.group.add(tube([0, 0.8, 0.42], [0, 0.9, 0.46], 0.016, black), tube([0, 0.9, 0.46], [0, 0.9, 0.56], 0.014, black));
    this.group.add(tube([-0.2, 0.9, 0.56], [0.2, 0.9, 0.56], 0.013, black));
    const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.16, 6, 12), black);
    saddle.rotation.x = Math.PI / 2;
    saddle.position.set(0, 0.87, -0.15);
    this.group.add(saddle);

    // cuerpo
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.36, 8, 16), jer);
    torso.position.set(0, 1.12, 0.06);
    torso.rotation.x = Math.PI / 2 - 0.62;
    torso.scale.set(1.05, 1, 0.82);
    const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.08, 6, 16), white);
    stripe.position.copy(torso.position).add(new THREE.Vector3(0, 0.02, 0.02));
    stripe.rotation.copy(torso.rotation);
    stripe.scale.set(1.06, 1, 0.84);
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), black);
    hips.position.set(0, 0.97, -0.14);
    const neck = tube([0, 1.3, 0.3], [0, 1.36, 0.36], 0.055, skin);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), skin);
    headM.position.set(0, 1.4, 0.42);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 24, 14, 0, Math.PI * 2, 0, Math.PI / 1.9), white);
    helmet.position.set(0, 1.43, 0.4);
    helmet.scale.set(1, 0.85, 1.3);
    helmet.rotation.x = -0.25;
    const glasses = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 8, 24, Math.PI), mat('#8b5cf6', 0.1, 0.6));
    glasses.position.set(0, 1.41, 0.5);
    glasses.rotation.set(0.1, 0, Math.PI);
    this.group.add(torso, stripe, hips, neck, headM, helmet, glasses);
    // brazos
    for (const sx of [0.15, -0.15]) {
      this.group.add(tube([sx, 1.25, 0.24], [sx * 1.1, 1.04, 0.38], 0.045, jer));
      this.group.add(tube([sx * 1.1, 1.04, 0.38], [sx * 1.3, 0.9, 0.55], 0.035, skin));
    }
    // bielas y piernas
    this.crank.position.copy(this.bb);
    for (const side of [1, -1]) {
      const arm = tube([side * 0.07, 0, 0], [side * 0.07, side * -0.17, 0], 0.012, rim);
      this.crank.add(arm);
    }
    this.group.add(this.crank);
    for (const side of [1, -1]) {
      const thigh = cyl(0.068, black), shin = cyl(0.05, skin);
      const kneeJ = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), skin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.24), white);
      this.legs.push({ thigh, shin, kneeJ, foot, side });
      this.group.add(thigh, shin, kneeJ, foot);
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = shadows;
    });
    this.update(0, 0);
  }

  /** `crankRad`: ángulo de las bielas; `wheelRad`: giro de las ruedas. */
  update(crankRad: number, wheelRad: number): void {
    this.crank.rotation.x = crankRad;
    for (const w of this.wheels) w.rotation.z = wheelRad; // giro en su propio plano
    for (const leg of this.legs) {
      const a = crankRad + (leg.side > 0 ? 0 : Math.PI);
      const pedal = new THREE.Vector3(leg.side * 0.12, this.bb.y - Math.cos(a) * 0.17, this.bb.z - Math.sin(a) * 0.17);
      const hip = new THREE.Vector3(leg.side * 0.1, 0.97, -0.12);
      const k = knee(hip, pedal, 0.46, 0.46);
      stretch(leg.thigh, hip, k);
      stretch(leg.shin, k, pedal);
      leg.kneeJ.position.copy(k);
      leg.foot.position.copy(pedal).add(new THREE.Vector3(0, 0.02, 0.03));
    }
  }
}
