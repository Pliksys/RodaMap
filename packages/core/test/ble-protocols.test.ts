import { describe, expect, it } from 'vitest';
import {
  ByteReader,
  CrankCadenceCalculator,
  describeFtmsResult,
  ftmsCommand,
  fullUuid,
  parseControlPointResponse,
  parseCyclingPowerMeasurement,
  parseFitnessMachineFeature,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
  parseSupportedPowerRange,
  uuidEquals,
} from '../src/devices/ble';

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];

describe('uuids', () => {
  it('compara formas corta y larga', () => {
    expect(fullUuid('2AD2')).toBe('00002ad2-0000-1000-8000-00805f9b34fb');
    expect(uuidEquals('2AD2', '00002ad2-0000-1000-8000-00805f9b34fb')).toBe(true);
    expect(uuidEquals('00002AD2-0000-1000-8000-00805F9B34FB', '2ad2')).toBe(true);
    expect(uuidEquals('2ad2', '2ad9')).toBe(false);
  });
});

describe('ByteReader', () => {
  it('lee enteros little-endian con signo', () => {
    const r = new ByteReader([0xff, 0xff, 0x34, 0x12, 0x01, 0x00, 0x01, 0x00, 0x00, 0x80]);
    expect(r.s16()).toBe(-1);
    expect(r.u16()).toBe(0x1234);
    expect(r.u24()).toBe(0x010001);
    expect(r.u24()).toBe(0x800000);
    expect(() => r.u8()).toThrow(RangeError);
  });
});

describe('FTMS Indoor Bike Data', () => {
  it('velocidad + cadencia + potencia (flags 0x0044, típico de rodillos)', () => {
    // flags: bit2 cadencia, bit6 potencia; bit0 = 0 → velocidad presente
    const bytes = [...u16(0x0044), ...u16(3250), ...u16(180), ...u16(245)];
    expect(parseIndoorBikeData(bytes)).toEqual({ speedKmh: 32.5, cadenceRpm: 90, powerW: 245 });
  });

  it('sin velocidad (More Data) y con distancia, resistencia, energía, pulso y tiempo', () => {
    const flags = (1 << 0) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 8) | (1 << 9) | (1 << 11);
    const bytes = [
      ...u16(flags),
      0x10, 0x27, 0x00, // distancia 10000 m
      ...u16(25), // resistencia
      ...u16(-5 & 0xffff), // potencia negativa (al frenar)
      ...u16(120), 0x00, 0x00, 0x00, // energía total + por hora + por minuto
      150, // pulso
      ...u16(3600), // tiempo transcurrido
    ];
    expect(parseIndoorBikeData(bytes)).toEqual({
      totalDistanceM: 10000,
      resistanceLevel: 25,
      powerW: -5,
      totalEnergyKcal: 120,
      heartRateBpm: 150,
      elapsedTimeS: 3600,
    });
  });

  it('lanza si el paquete viene truncado', () => {
    expect(() => parseIndoorBikeData([0x44, 0x00, 0x01])).toThrow(RangeError);
  });
});

describe('FTMS características y rango', () => {
  it('detecta ERG y simulación', () => {
    const machine = (1 << 1) | (1 << 14); // cadencia + potencia
    const target = (1 << 3) | (1 << 13); // potencia objetivo + simulación
    const f = parseFitnessMachineFeature([...u16(machine), 0, 0, ...u16(target), 0, 0]);
    expect(f).toEqual({
      cadence: true,
      heartRate: false,
      powerMeasurement: true,
      powerTarget: true,
      resistanceTarget: false,
      simulation: true,
    });
  });

  it('rango de potencia', () => {
    expect(parseSupportedPowerRange([...u16(0), ...u16(2000), ...u16(1)])).toEqual({
      minW: 0,
      maxW: 2000,
      incrementW: 1,
    });
  });
});

describe('FTMS punto de control', () => {
  it('codifica las órdenes básicas', () => {
    expect(ftmsCommand.requestControl()).toEqual([0x00]);
    expect(ftmsCommand.start()).toEqual([0x07]);
    expect(ftmsCommand.setTargetPower(250)).toEqual([0x05, 0xfa, 0x00]);
    expect(ftmsCommand.setTargetPower(1000)).toEqual([0x05, 0xe8, 0x03]);
  });

  it('codifica la simulación (pendiente en 0,01 %, Crr en 0,0001, Cw en 0,01)', () => {
    expect(ftmsCommand.setSimulation({ grade: 0.05, windSpeedMs: 0, crr: 0.004, cwKgPerM: 0.51 })).toEqual([
      0x11, 0x00, 0x00, 0xf4, 0x01, 40, 51,
    ]);
    // -3,5 % → -350 → 0xFEA2
    expect(ftmsCommand.setSimulation({ grade: -0.035 }).slice(3, 5)).toEqual([0xa2, 0xfe]);
    // viento de cara 2,5 m/s → 2500
    expect(ftmsCommand.setSimulation({ grade: 0, windSpeedMs: 2.5 }).slice(1, 3)).toEqual([0xc4, 0x09]);
  });

  it('interpreta respuestas', () => {
    expect(parseControlPointResponse([0x80, 0x05, 0x01])).toEqual({ requestOpCode: 5, result: 1, ok: true });
    expect(parseControlPointResponse([0x80, 0x11, 0x05])!.ok).toBe(false);
    expect(parseControlPointResponse([0x05, 0x00])).toBeNull();
    expect(describeFtmsResult(5)).toBe('control no permitido');
  });
});

describe('Cycling Power', () => {
  it('potencia sola', () => {
    expect(parseCyclingPowerMeasurement([0x00, 0x00, ...u16(310)])).toEqual({ powerW: 310 });
  });

  it('potencia con balance, rueda y biela', () => {
    const flags = (1 << 0) | (1 << 4) | (1 << 5);
    const bytes = [...u16(flags), ...u16(200), 50, 1, 0, 0, 0, ...u16(100), ...u16(42), ...u16(2048)];
    expect(parseCyclingPowerMeasurement(bytes)).toEqual({ powerW: 200, crankRevolutions: 42, crankEventTime: 2048 });
  });

  it('cadencia desde eventos de biela, con desbordamiento y parada', () => {
    const c = new CrankCadenceCalculator(3000);
    expect(c.update(10, 0, 0)).toBe(0);
    // 1 vuelta en 1024/1024 s = 60 rpm
    expect(c.update(11, 1024, 1000)).toBeCloseTo(60, 6);
    // 3 vueltas en 2 s con desbordamiento de tiempo = 90 rpm
    expect(c.update(14, (1024 + 2048) % 65536, 3000)).toBeCloseTo(90, 6);
    // desbordamiento de revoluciones: 65535 → 1 (2 vueltas) en 1 s = 120 rpm
    const d = new CrankCadenceCalculator();
    d.update(65535, 65000, 0);
    expect(d.update(1, (65000 + 1024) % 65536, 1000)).toBeCloseTo(120, 6);
    // sin eventos nuevos más de 3 s → 0
    expect(c.update(14, 3072, 5000)).toBeCloseTo(90, 6);
    expect(c.update(14, 3072, 6500)).toBe(0);
  });
});

describe('Heart Rate', () => {
  it('uint8 sin contacto', () => {
    expect(parseHeartRateMeasurement([0x00, 72])).toEqual({ bpm: 72, sensorContact: null, rrIntervalsMs: [] });
  });

  it('uint16, contacto, energía y RR', () => {
    const flags = 0x01 | 0x02 | 0x04 | 0x08 | 0x10;
    const m = parseHeartRateMeasurement([flags, ...u16(165), ...u16(500), ...u16(1024), ...u16(512)]);
    expect(m).toEqual({ bpm: 165, sensorContact: true, rrIntervalsMs: [1000, 500] });
  });
});
