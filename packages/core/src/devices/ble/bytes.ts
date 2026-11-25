/** Lector little-endian sobre un array de bytes (como los da la librería BLE). */
export class ByteReader {
  private offset = 0;
  constructor(private readonly bytes: ArrayLike<number>) {}

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private need(n: number): void {
    if (this.remaining < n) throw new RangeError(`Faltan bytes: se necesitan ${n}, quedan ${this.remaining}`);
  }

  u8(): number {
    this.need(1);
    return this.bytes[this.offset++]! & 0xff;
  }
  s8(): number {
    const v = this.u8();
    return v > 0x7f ? v - 0x100 : v;
  }
  u16(): number {
    this.need(2);
    const v = (this.bytes[this.offset]! & 0xff) | ((this.bytes[this.offset + 1]! & 0xff) << 8);
    this.offset += 2;
    return v;
  }
  s16(): number {
    const v = this.u16();
    return v > 0x7fff ? v - 0x10000 : v;
  }
  u24(): number {
    this.need(3);
    const b = this.bytes;
    const o = this.offset;
    this.offset += 3;
    return (b[o]! & 0xff) | ((b[o + 1]! & 0xff) << 8) | ((b[o + 2]! & 0xff) << 16);
  }
  u32(): number {
    this.need(4);
    const lo = this.u16();
    const hi = this.u16();
    return lo + hi * 0x10000;
  }
  skip(n: number): void {
    this.need(n);
    this.offset += n;
  }
}

/** Escritura little-endian. */
export const le16 = (v: number): [number, number] => {
  const x = Math.round(v) & 0xffff;
  return [x & 0xff, (x >> 8) & 0xff];
};

export const clampInt = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, Math.round(v)));
