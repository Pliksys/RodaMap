import { describe, expect, it } from 'vitest';
import { AutoPauseController, DEFAULT_AUTO_PAUSE } from '../src/ride/auto-pause';
import { normalizedPower, workKj } from '../src/stats/power';
import { processRoute } from '../src/route/process';
import { RideEngine } from '../src/ride/ride-engine';
import { DEFAULT_PHYSICS } from '../src/physics/bike-model';

const at = (status: 'ready' | 'riding' | 'paused', powerW: number | null, speedMs = 8, cadenceRpm: number | null = null) => ({
  status,
  powerW,
  cadenceRpm,
  speedMs,
});

describe('AutoPauseController', () => {
  it('arranca al pedalear (si está activado)', () => {
    const c = new AutoPauseController();
    expect(c.update(at('ready', 0), 0.1)).toBeNull();
    expect(c.update(at('ready', 150), 0.1)).toBe('start');
    expect(c.update(at('ready', 0, 0, 60), 0.1)).toBe('start');
    const off = new AutoPauseController({ ...DEFAULT_AUTO_PAUSE, autoStart: false });
    expect(off.update(at('ready', 200), 0.1)).toBeNull();
  });

  it('pausa tras 10 s sin potencia aunque se siga rodando (bajada)', () => {
    const c = new AutoPauseController();
    let action = null;
    for (let t = 0; t < 9.9; t += 0.1) action = c.update(at('riding', 0, 12), 0.1);
    expect(action).toBeNull();
    for (let i = 0; i < 3 && !action; i++) action = c.update(at('riding', 0, 12), 0.1);
    expect(action).toBe('pause');
  });

  it('pausa enseguida si la velocidad llega a 0', () => {
    const c = new AutoPauseController();
    expect(c.update(at('riding', 0, 0.1), 0.1)).toBe('pause');
  });

  it('pedalear reinicia la cuenta; potencias muy bajas no cuentan', () => {
    const c = new AutoPauseController();
    for (let t = 0; t < 8; t += 0.1) c.update(at('riding', 0, 10), 0.1);
    c.update(at('riding', 200, 10), 0.1);
    let action = null;
    for (let t = 0; t < 8; t += 0.1) action = action ?? c.update(at('riding', 10, 10), 0.1);
    expect(action).toBeNull();
  });

  it('se reanuda al volver a pedalear', () => {
    const c = new AutoPauseController();
    expect(c.update(at('paused', 0, 0), 0.1)).toBeNull();
    expect(c.update(at('paused', 120, 0), 0.1)).toBe('resume');
  });

  it('desactivado con noPowerS = 0', () => {
    const c = new AutoPauseController({ ...DEFAULT_AUTO_PAUSE, noPowerS: 0 });
    expect(c.update(at('riding', 0, 0), 30)).toBeNull();
  });
});

describe('potencia normalizada', () => {
  it('constante = media', () => {
    expect(normalizedPower(new Array(600).fill(200))).toBeCloseTo(200, 6);
  });
  it('series: NP > media', () => {
    const data = Array.from({ length: 1200 }, (_, i) => (Math.floor(i / 60) % 2 === 0 ? 350 : 100));
    const avg = data.reduce((a, b) => a + b, 0) / data.length;
    expect(normalizedPower(data)!).toBeGreaterThan(avg * 1.1);
  });
  it('menos de 30 s: null; kJ', () => {
    expect(normalizedPower([200, 200])).toBeNull();
    expect(workKj([1000, 1000, null])).toBe(2);
  });
});

describe('RideEngine.setLoop', () => {
  it('cambiar a circuito antes de llegar al final evita terminar', () => {
    const route = processRoute(Array.from({ length: 11 }, (_, i) => ({ lat: 39 + (30 * i) / 111_195, lon: -0.4, ele: 10 })));
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    expect(e.isLoop()).toBe(false);
    e.setLoop(true);
    e.start();
    for (let t = 0; t < 120; t += 0.1) e.tick(0.1, { powerW: 250, cadenceRpm: 90, heartRateBpm: null });
    expect(e.getStatus()).toBe('riding');
    expect(e.snapshot().lap).toBeGreaterThan(1);
  });
});
