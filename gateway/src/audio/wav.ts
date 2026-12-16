/**
 * WAV pomoćne funkcije (8 kHz µ-law mono) — za snimanje poziva i mjerenje kvaliteta.
 */

/** WAV header za µ-law (format 7) mono, dataLength = broj bajtova audio podataka. */
export function ulawWavHeader(dataLength: number, sampleRate = 8000): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataLength, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); // veličina fmt bloka
  h.writeUInt16LE(7, 20); // 7 = µ-law
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate, 28); // byteRate (8-bit)
  h.writeUInt16LE(1, 32); // blockAlign
  h.writeUInt16LE(8, 34); // bits per sample
  h.write('data', 36);
  h.writeUInt32LE(dataLength, 40);
  return h;
}

/** WAV header za PCM16 mono. */
export function pcm16WavHeader(dataLength: number, sampleRate = 16000): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataLength, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(dataLength, 40);
  return h;
}
