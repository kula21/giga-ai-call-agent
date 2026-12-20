
export const BYTES_PER_SAMPLE = 2;

export function samplesToMs(samples: number, rate: number): number {
  return (samples / rate) * 1000;
}

export function msToSamples(ms: number, rate: number): number {
  return Math.round((ms / 1000) * rate);
}

export function silentPcm(ms: number, rate: number): Buffer {
  return Buffer.alloc(msToSamples(ms, rate) * BYTES_PER_SAMPLE);
}

export function rmsDbfs(pcm: Buffer): number {
  const n = Math.floor(pcm.length / 2);
  if (n === 0) return -100;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const s = pcm.readInt16LE(i * 2) / 32768;
    sum += s * s;
  }
  const rms = Math.sqrt(sum / n);
  if (rms <= 0) return -100;
  return Math.max(-100, 20 * Math.log10(rms));
}

export function isSilent(pcm: Buffer, thresholdDbfs = -55): boolean {
  return rmsDbfs(pcm) < thresholdDbfs;
}

export function pcmToWav(pcm: Buffer, rate: number, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(channels * BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
