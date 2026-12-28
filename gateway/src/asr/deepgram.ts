import { logger } from '../util/logger.ts';
import { pcmUWav } from './azure.ts';

const log = logger('asr-deepgram');

export interface AsrRezultat {
  tekst: string;
  trajanjeMs: number;
}

export async function transcribeDeepgram(
  key: string,
  language: string,
  pcm: Buffer,
  sampleRate = 16000,
  keyterms: string[] = [],
): Promise<AsrRezultat | null> {
  if (!key || !pcm.length) return null;
  const pocetak = Date.now();
  const wav = pcmUWav(pcm, sampleRate);
  const params = new URLSearchParams({
    model: 'nova-3',
    language,
    punctuate: 'true',
    smart_format: 'true',
  });
  for (const k of keyterms.slice(0, 100)) params.append('keyterms', k);
  try {
    const res = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${key}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(wav),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      log.warn(`Deepgram ${res.status}: ${(await res.text()).slice(0, 160)}`);
      return null;
    }
    const j = (await res.json()) as {
      results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    };
    const tekst = String(
      j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '',
    ).trim();
    if (!tekst) return null;
    return { tekst, trajanjeMs: Date.now() - pocetak };
  } catch (err) {
    log.warn(`Deepgram greška: ${(err as Error).message}`);
    return null;
  }
}
