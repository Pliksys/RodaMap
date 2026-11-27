/**
 * Algunos rodillos FTMS (visto en el Van Rysel D500) siguen mandando la última
 * cadencia cuando dejas de pedalear, y una potencia que baja poco a poco
 * mientras se para el volante. La app creía que seguías pedaleando durante
 * casi un minuto.
 *
 * Señal: la cadencia no cambia en absoluto durante `windowS` segundos y la
 * potencia baja en cada uno de esos segundos. Pedaleando de verdad la
 * potencia sube y baja. Cuando se detecta, se dan potencia y cadencia 0 hasta
 * que la cadencia cambie o la potencia vuelva a subir con claridad.
 */
export class StaleCadenceFilter {
  /** Último valor de cada segundo completo: [segundo, potencia, cadencia]. */
  private hist: { s: number; p: number; c: number }[] = [];
  private stale = false;
  private staleCadence = 0;
  private stalePower = 0;

  constructor(private readonly windowS = 6) {}

  isStale(): boolean {
    return this.stale;
  }

  reset(): void {
    this.hist = [];
    this.stale = false;
  }

  /** Devuelve las lecturas filtradas (0/0 si son "fantasma"). */
  push(nowMs: number, powerW: number | null, cadenceRpm: number | null): { powerW: number | null; cadenceRpm: number | null } {
    if (powerW == null || cadenceRpm == null) {
      this.reset();
      return { powerW, cadenceRpm };
    }
    const sec = Math.floor(nowMs / 1000);
    const last = this.hist[this.hist.length - 1];
    if (last && last.s === sec) {
      last.p = powerW;
      last.c = cadenceRpm;
    } else {
      this.hist.push({ s: sec, p: powerW, c: cadenceRpm });
      if (this.hist.length > this.windowS + 1) this.hist.shift();
    }

    if (this.stale) {
      const released = cadenceRpm !== this.staleCadence || powerW > Math.max(this.stalePower * 1.5, this.stalePower + 30);
      if (released) {
        this.stale = false;
        this.hist = [{ s: sec, p: powerW, c: cadenceRpm }];
      }
    } else if (cadenceRpm > 0 && this.hist.length === this.windowS + 1) {
      const h = this.hist;
      const consecutive = h[h.length - 1]!.s - h[0]!.s === this.windowS;
      let frozen = consecutive;
      for (let i = 1; i < h.length && frozen; i++) {
        if (h[i]!.c !== h[0]!.c || !(h[i]!.p < h[i - 1]!.p)) frozen = false;
      }
      if (frozen) {
        this.stale = true;
        this.staleCadence = cadenceRpm;
        this.stalePower = powerW;
      }
    }
    return this.stale ? { powerW: 0, cadenceRpm: 0 } : { powerW, cadenceRpm };
  }
}
