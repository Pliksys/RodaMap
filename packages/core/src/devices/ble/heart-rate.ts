/** Heart Rate Service (0x180D). */
import { ByteReader } from './bytes';

export interface HeartRateMeasurement {
  bpm: number;
  /** null si el sensor no informa del contacto. */
  sensorContact: boolean | null;
  /** Intervalos RR en milisegundos. */
  rrIntervalsMs: number[];
}

/** Heart Rate Measurement (0x2A37). */
export function parseHeartRateMeasurement(bytes: ArrayLike<number>): HeartRateMeasurement {
  const r = new ByteReader(bytes);
  const flags = r.u8();
  const bpm = flags & 0x01 ? r.u16() : r.u8();
  const contactSupported = (flags & 0x04) !== 0;
  const sensorContact = contactSupported ? (flags & 0x02) !== 0 : null;
  if (flags & 0x08) r.skip(2); // energía gastada
  const rr: number[] = [];
  if (flags & 0x10) {
    while (r.remaining >= 2) rr.push(Math.round((r.u16() * 1000) / 1024));
  }
  return { bpm, sensorContact, rrIntervalsMs: rr };
}
