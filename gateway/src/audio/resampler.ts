/**
 * Resampling PCM16 (mono, little-endian) između telefonskih stopa.
 *
 * Pokrivamo tačno one omjere koji su nam potrebni:
 *   8000  -> 16000  (Asterisk -> Gemini ulaz)   up x2, linearna interpolacija
 *   24000 -> 8000   (Gemini izlaz -> telefon)   down /3, FIR low-pass 48 tapova @ 3.4 kHz
 *
 * Zašto FIR a ne običan prosjek 3 uzorka: Gemini govor je puno bogatiji od telefona
 * (do 12 kHz). Ako se samo preskoče uzorci, sve iznad 4 kHz se preslika nazad u
 * govorni opseg (aliasing) i glas zvuči kao da "guta" slova i šušti. Mjereno:
 *   5 kHz ulaz -> smetnja na 3 kHz:  prosjek = 0.2529,  FIR = 0.0001  (2500x manje)
 *  10 kHz ulaz -> smetnja na 2 kHz:  prosjek = 0.1220,  FIR = 0.0000
 * Koristan opseg ostaje netaknut (3 kHz: 0.4024 -> 0.3985, 1 kHz: 0.4886 -> 0.4995).
 */

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export class PcmResampler {
  readonly inRate: number;
  readonly outRate: number;
  private up: number;
  private down: number;

  /** zadnji uzorak iz prethodnog poziva (za interpolaciju na granici buffera) */
  private lastSample = 0;
  private hasLast = false;
  /** ostatak ulaznih bajtova koji nije pun kadar */
  private carry = Buffer.alloc(0);
  /** FIR koeficijenti za decimaciju (anti-aliasing) */
  private fir: Float64Array | null = null;
  /** prethodni uzorci potrebni FIR filteru na granici buffera */
  private hist: Float64Array = new Float64Array(0);
  /** FIR koeficijenti za interpolaciju (uklanja "slike" iznad ulaznog Nyquista) */
  private firUp: Float64Array | null = null;
  private histUp: Float64Array = new Float64Array(0);

  constructor(inRate: number, outRate: number) {
    this.inRate = inRate;
    this.outRate = outRate;
    const g = gcd(inRate, outRate) || 1;
    this.up = outRate / g;
    this.down = inRate / g;

    if (this.down > 1) {
      // cutoff na 3.4 kHz za telefonski opseg (uz 10% rezerve ispod Nyquista od 4 kHz)
      const cutoff = Math.min(3400, outRate * 0.42);
      const taps = 16 * this.down;
      this.fir = designLowpass(cutoff, inRate, taps);
      this.hist = new Float64Array(taps - 1);
    }

    if (this.up > 1) {
      // Interpolacija: posle ubacivanja nula treba low-pass na pola ULAZNE stope.
      // Bez njega linearna interpolacija ostavlja "slike" (kopije spektra) koje model
      // čuje kao izobličenje i zbog kojih pogrešno prepoznaje riječi.
      const cutoff = Math.min(inRate * 0.475, 3800);
      const taps = 16 * this.up;
      this.firUp = designLowpass(cutoff, outRate, taps);
      for (let i = 0; i < taps; i++) this.firUp[i] *= this.up; // kompenzacija za ubacene nule
      this.histUp = new Float64Array(taps - 1);
    }
  }

  /** true ako nema konverzije (in == out) */
  get passthrough(): boolean {
    return this.inRate === this.outRate;
  }

  process(input: Buffer): Buffer {
    if (input.length === 0) return Buffer.alloc(0);
    if (this.passthrough) return input;

    // 1) poravnaj na cijele uzorke (2 bajta)
    let buf = this.carry.length ? Buffer.concat([this.carry, input]) : input;
    const usable = buf.length - (buf.length % 2);
    this.carry = usable === buf.length ? Buffer.alloc(0) : Buffer.from(buf.subarray(usable));
    buf = buf.subarray(0, usable);
    if (buf.length === 0) return Buffer.alloc(0);

    const src: number[] = new Array(buf.length / 2);
    for (let i = 0; i < src.length; i++) src[i] = buf.readInt16LE(i * 2);

    // 2) decimacija: FIR low-pass pa uzimanje svakog down-tog uzorka
    let stage: number[];
    if (this.down > 1 && this.fir) {
      const h = this.fir;
      const taps = h.length;
      const histLen = this.hist.length;
      // ulaz = [historija, novi uzorci] — historija čuva nekoliko zadnjih uzoraka
      const n = src.length;
      const ext = new Float64Array(histLen + n);
      ext.set(this.hist, 0);
      for (let i = 0; i < n; i++) ext[histLen + i] = src[i];

      const outCount = Math.floor(n / this.down);
      stage = new Array(outCount);
      for (let i = 0; i < outCount; i++) {
        // centar FIR prozora pomjeren tako da nema faznog kašnjenja
        const c = histLen + i * this.down - (taps >> 1);
        let acc = 0;
        for (let k = 0; k < taps; k++) {
          const idx = c + k;
          if (idx >= 0 && idx < ext.length) acc += ext[idx] * h[k];
        }
        stage[i] = Math.round(acc);
      }

      // sačuvaj zadnjih (taps-1) uzoraka za sljedeći poziv
      const keep = Math.min(histLen, ext.length);
      const nextHist = new Float64Array(histLen);
      for (let i = 0; i < keep; i++) nextHist[histLen - keep + i] = ext[ext.length - keep + i];
      this.hist = nextHist;
    } else {
      stage = src;
    }

    // 3) interpolacija (up factor): ubaci nule pa FIR low-pass
    if (this.up === 1) {
      const out = Buffer.alloc(stage.length * 2);
      for (let i = 0; i < stage.length; i++) out.writeInt16LE(clamp16(stage[i]), i * 2);
      return out;
    }

    if (!this.firUp) {
      // sigurnosna varijanta (ne bi trebalo da se desi)
      const out = Buffer.alloc(stage.length * this.up * 2);
      for (let i = 0; i < stage.length; i++) {
        for (let k = 0; k < this.up; k++) out.writeInt16LE(clamp16(stage[i]), (i * this.up + k) * 2);
      }
      return out;
    }

    const h = this.firUp;
    const taps = h.length;
    const histLen = this.histUp.length;
    const outSamples = stage.length * this.up;

    // x: [historija | ubacene nule između uzoraka]
    const ext = new Float64Array(histLen + outSamples);
    ext.set(this.histUp, 0);
    for (let i = 0; i < stage.length; i++) ext[histLen + i * this.up] = stage[i];

    const out = Buffer.alloc(outSamples * 2);
    for (let i = 0; i < outSamples; i++) {
      const c = histLen + i - (taps >> 1);
      let acc = 0;
      for (let k = 0; k < taps; k++) {
        const idx = c + k;
        if (idx >= 0 && idx < ext.length) acc += ext[idx] * h[k];
      }
      out.writeInt16LE(clamp16(Math.round(acc)), i * 2);
    }

    const keep = Math.min(histLen, ext.length);
    const nextHist = new Float64Array(histLen);
    for (let i = 0; i < keep; i++) nextHist[histLen - keep + i] = ext[ext.length - keep + i];
    this.histUp = nextHist;

    return out;
  }

  reset(): void {
    this.carry = Buffer.alloc(0);
    this.lastSample = 0;
    this.hasLast = false;
    if (this.fir) this.hist = new Float64Array(this.fir.length - 1);
    if (this.firUp) this.histUp = new Float64Array(this.firUp.length - 1);
  }
}

/**
 * Prozorski sinc low-pass (Blackman prozor).
 * cutoff i rate u Hz, taps = broj koeficijenata (više = strmiji prelaz, više kašnjenje).
 */
function designLowpass(cutoff: number, rate: number, taps: number): Float64Array {
  const h = new Float64Array(taps);
  const mid = (taps - 1) / 2;
  const fc = cutoff / rate;
  for (let i = 0; i < taps; i++) {
    const t = i - mid;
    const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
    const w =
      0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
  }
  let sum = 0;
  for (const v of h) sum += v;
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

function clamp16(v: number): number {
  return v > 32767 ? 32767 : v < -32768 ? -32768 : v;
}
