import { logger } from '../util/logger.ts';

const log = logger('asr-azure');

export interface AsrRezultat {
  tekst: string;
  trajanjeMs: number;
}

export function pcmUWav(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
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
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function transcribeAzure(
  key: string,
  region: string,
  language: string,
  pcm: Buffer,
  sampleRate = 16000,
): Promise<AsrRezultat | null> {
  if (!key || !region || !pcm.length) return null;
  const pocetak = Date.now();
  const wav = pcmUWav(pcm, sampleRate);
  const url =
    `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
    `?language=${encodeURIComponent(language)}&format=simple`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=' + sampleRate,
        Accept: 'application/json',
      },
      body: new Uint8Array(wav),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      log.warn(`Azure ${res.status}: ${(await res.text()).slice(0, 160)}`);
      return null;
    }
    const j = (await res.json()) as { DisplayText?: string; RecognitionStatus?: string };
    const tekst = String(j.DisplayText ?? '').trim();
    if (!tekst) return null;
    return { tekst, trajanjeMs: Date.now() - pocetak };
  } catch (err) {
    log.warn(`Azure greška: ${(err as Error).message}`);
    return null;
  }
}
