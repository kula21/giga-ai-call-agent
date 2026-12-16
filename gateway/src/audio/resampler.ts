/**
 * Resampling PCM16 (mono, little-endian) između telefonskih stopa.
 *
 * Pokrivamo tačno one omjere koji su nam potrebni:
 *   8000  -> 16000  (Asterisk slin -> Gemini ulaz)      up x2, linearna interpolacija
 *   24000 -> 8000   (Gemini izlaz -> Asterisk)          down /3, box low-pass
 *
 * Namjerno bez vanjskih biblioteka: audio matematika je ovdje, na jednom mjestu,
 * i nema procesa po pozivu (ffmpeg/sox). Za govor na telefonu je ovo dovoljno.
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
  /** ostatak uzoraka za decimaciju (down > 1) */
  private decimBuf: number[] = [];

  constructor(inRate: number, outRate: number) {
    this.inRate = inRate;
    this.outRate = outRate;
    const g = gcd(inRate, outRate) || 1;
    this.up = outRate / g;
    this.down = inRate / g;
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

    // 2) decimacija (box filter = jednostavan low-pass; sprječava aliasing)
    let stage: number[];
    if (this.down > 1) {
      const combined = this.decimBuf.length ? this.decimBuf.concat(src) : src;
      const outCount = Math.floor(combined.length / this.down);
      stage = new Array(outCount);
      for (let i = 0; i < outCount; i++) {
        let sum = 0;
        const base = i * this.down;
        for (let k = 0; k < this.down; k++) sum += combined[base + k];
        stage[i] = Math.round(sum / this.down);
      }
      this.decimBuf = combined.slice(outCount * this.down);
    } else {
      stage = src;
    }

    // 3) interpolacija (up factor)
    if (this.up === 1) {
      const out = Buffer.alloc(stage.length * 2);
      for (let i = 0; i < stage.length; i++) out.writeInt16LE(clamp16(stage[i]), i * 2);
      return out;
    }

    const outSamples = stage.length * this.up;
    const out = Buffer.alloc(outSamples * 2);
    let w = 0;
    let prev = this.hasLast ? this.lastSample : stage[0];
    for (let i = 0; i < stage.length; i++) {
      const cur = stage[i];
      for (let k = 1; k <= this.up; k++) {
        const t = k / this.up;
        out.writeInt16LE(clamp16(Math.round(prev + (cur - prev) * t)), w * 2);
        w++;
      }
      prev = cur;
    }
    this.lastSample = prev;
    this.hasLast = true;
    return out;
  }

  reset(): void {
    this.carry = Buffer.alloc(0);
    this.decimBuf = [];
    this.lastSample = 0;
    this.hasLast = false;
  }
}

function clamp16(v: number): number {
  return v > 32767 ? 32767 : v < -32768 ? -32768 : v;
}
