
const BIAS = 0x84;
const CLIP = 32635;

const DECODE_TABLE = new Int16Array(256);
for (let u = 0; u < 256; u++) {
  const inv = ~u & 0xff;
  let t = ((inv & 0x0f) << 3) + BIAS;
  t <<= (inv & 0x70) >> 4;
  DECODE_TABLE[u] = (inv & 0x80 ? BIAS - t : t - BIAS) & 0xffff;
}

export function ulawToPcm16(u: number): number {
  const v = DECODE_TABLE[u & 0xff];

  return v > 32767 ? v - 65536 : v;
}

export function pcm16ToUlaw(sample: number): number {
  let s = sample;
  let sign = 0;
  if (s < 0) {
    sign = 0x80;
    s = -s;
  }
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; exponent--, mask >>= 1) {

  }
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

export function ulawBufferToPcm(input: Buffer): Buffer {
  const out = Buffer.alloc(input.length * 2);
  for (let i = 0; i < input.length; i++) {
    out.writeInt16LE(ulawToPcm16(input[i]), i * 2);
  }
  return out;
}

export function pcmBufferToUlaw(input: Buffer): Buffer {
  const samples = Math.floor(input.length / 2);
  const out = Buffer.alloc(samples);
  for (let i = 0; i < samples; i++) {
    out[i] = pcm16ToUlaw(input.readInt16LE(i * 2));
  }
  return out;
}
