/** Media móvil por tiempo (p. ej. potencia a 3 s para mostrar en pantalla). */
export class RollingAverage {
  private readonly samples: { t: number; v: number }[] = [];
  constructor(private readonly windowMs: number) {}

  push(value: number, nowMs: number): number {
    this.samples.push({ t: nowMs, v: value });
    while (this.samples.length > 1 && nowMs - this.samples[0]!.t > this.windowMs) this.samples.shift();
    return this.value();
  }

  value(): number {
    if (this.samples.length === 0) return 0;
    return this.samples.reduce((s, x) => s + x.v, 0) / this.samples.length;
  }

  reset(): void {
    this.samples.length = 0;
  }
}
