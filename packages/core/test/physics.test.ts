import { describe, expect, it } from 'vitest';
import {
  airDensityAt,
  DEFAULT_PHYSICS,
  powerForSpeed,
  resistiveForce,
  steadyStateSpeed,
  stepSpeed,
  totalMass,
  GRAVITY,
} from '../src/physics/bike-model';

const p = DEFAULT_PHYSICS;
const kmh = (ms: number) => ms * 3.6;

describe('airDensityAt', () => {
  it('vale ~1.225 a nivel del mar y 15 °C', () => {
    expect(airDensityAt(0, 15)).toBeCloseTo(1.225, 3);
  });
  it('disminuye con la altitud (~1.02 a 1500 m y 15 °C)', () => {
    expect(airDensityAt(1500, 15)).toBeCloseTo(1.022, 2);
    expect(airDensityAt(1500, 5)).toBeGreaterThan(airDensityAt(1500, 25));
    expect(airDensityAt(2000)).toBeLessThan(airDensityAt(1000));
  });
});

describe('steadyStateSpeed', () => {
  it('es la inversa de powerForSpeed', () => {
    for (const grade of [-0.05, 0, 0.03, 0.08, 0.15]) {
      for (const power of [100, 200, 300, 450]) {
        const v = steadyStateSpeed(power, grade, p);
        expect(powerForSpeed(v, grade, p)).toBeCloseTo(power, 6);
      }
    }
  });

  it('da velocidades realistas', () => {
    // 200 W en llano con CdA 0.32 ≈ 32–34 km/h.
    const flat = kmh(steadyStateSpeed(200, 0, p));
    expect(flat).toBeGreaterThan(31);
    expect(flat).toBeLessThan(35);
    // 250 W al 8 % con 83.5 kg ≈ 12–13 km/h (≈ 3 W/kg en un puerto).
    const climb = kmh(steadyStateSpeed(250, 0.08, p));
    expect(climb).toBeGreaterThan(11.8);
    expect(climb).toBeLessThan(13);
  });

  it('en subida domina la gravedad: P ≈ m·g·v·(sinθ + Crr) / η', () => {
    const v = steadyStateSpeed(300, 0.1, p);
    const theta = Math.atan(0.1);
    const approx = (totalMass(p) * GRAVITY * v * (Math.sin(theta) + p.crr)) / p.drivetrainEfficiency;
    expect(approx / 300).toBeGreaterThan(0.95); // el aire aporta < 5 %
  });

  it('crece con la potencia y baja con la pendiente', () => {
    expect(steadyStateSpeed(300, 0.02, p)).toBeGreaterThan(steadyStateSpeed(200, 0.02, p));
    expect(steadyStateSpeed(250, 0.06, p)).toBeLessThan(steadyStateSpeed(250, 0.03, p));
  });

  it('sin potencia en llano o subida se queda parado', () => {
    expect(steadyStateSpeed(0, 0, p)).toBe(0);
    expect(steadyStateSpeed(0, 0.05, p)).toBe(0);
  });

  it('sin potencia en bajada alcanza velocidad terminal', () => {
    const v = steadyStateSpeed(0, -0.06, p);
    expect(kmh(v)).toBeGreaterThan(50);
    expect(kmh(v)).toBeLessThan(75);
    expect(resistiveForce(v, -0.06, p)).toBeCloseTo(0, 6);
  });

  it('el viento de cara reduce la velocidad', () => {
    const windy = { ...p, headwindMs: 5 };
    expect(steadyStateSpeed(200, 0, windy)).toBeLessThan(steadyStateSpeed(200, 0, p));
  });
});

describe('stepSpeed (integración temporal)', () => {
  const simulate = (v0: number, power: number, grade: number, seconds: number, dt = 0.1) => {
    let v = v0;
    for (let t = 0; t < seconds; t += dt) v = stepSpeed(v, power, grade, dt, p);
    return v;
  };

  it('converge a la velocidad de equilibrio', () => {
    for (const grade of [0, 0.05, -0.03]) {
      const vss = steadyStateSpeed(220, grade, p);
      expect(simulate(0, 220, grade, 300)).toBeCloseTo(vss, 2);
    }
  });

  it('el resultado no depende del tamaño del paso', () => {
    const a = simulate(5, 250, 0.02, 30, 0.1);
    const b = simulate(5, 250, 0.02, 30, 1);
    expect(Math.abs(a - b)).toBeLessThan(0.05);
  });

  it('tiene inercia: no cambia de velocidad instantáneamente', () => {
    const v0 = steadyStateSpeed(250, 0, p);
    const v1 = stepSpeed(v0, 250, 0.1, 0.1, p);
    expect(v1).toBeLessThan(v0);
    expect(v0 - v1).toBeLessThan(0.2);
  });

  it('nunca da velocidades negativas', () => {
    expect(simulate(2, 0, 0.2, 20)).toBe(0);
  });

  it('arranca desde parado con potencia', () => {
    expect(stepSpeed(0, 200, 0, 1, p)).toBeGreaterThan(0.5);
  });
});
