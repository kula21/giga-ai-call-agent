import { logger } from '../util/logger.ts';
import { transcribeAzure } from './azure.ts';
import { transcribeDeepgram } from './deepgram.ts';

const log = logger('asr');

export type AsrEngine = 'gemini' | 'azure' | 'deepgram';

export function izabraniAsr(): AsrEngine {
  const v = String(process.env.ASR_ENGINE ?? 'gemini').toLowerCase();
  if (v === 'azure' || v === 'deepgram') return v;
  return 'gemini';
}

export async function transcribeBolje(
  pcm: Buffer,
  sampleRate: number,
  geminiFallback: () => Promise<string | null>,
  namjena?: 'ime',
): Promise<string | null> {
  const engine = izabraniAsr();
  if (engine === 'azure') {
    const key = process.env.AZURE_SPEECH_KEY ?? '';
    const region = process.env.AZURE_SPEECH_REGION ?? '';
    const lang = process.env.AZURE_SPEECH_LANGUAGE ?? 'hr-HR';
    const r = await transcribeAzure(key, region, lang, pcm, sampleRate);
    if (r?.tekst) {
      log.info(`ASR azure (${r.trajanjeMs} ms): "${r.tekst.slice(0, 80)}"`);
      return r.tekst;
    }
    log.warn('Azure ASR nije vratio tekst — prebacujem na Gemini.');
  }
  if (engine === 'deepgram') {
    const key = process.env.DEEPGRAM_API_KEY ?? '';
    const lang = process.env.DEEPGRAM_LANGUAGE ?? 'hr';
    const r = await transcribeDeepgram(key, lang, pcm, sampleRate);
    if (r?.tekst) {
      log.info(`ASR deepgram (${r.trajanjeMs} ms): "${r.tekst.slice(0, 80)}"`);
      return r.tekst;
    }
    log.warn('Deepgram ASR nije vratio tekst — prebacujem na Gemini.');
  }
  return geminiFallback();
}
