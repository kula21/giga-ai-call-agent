/**
 * TAČAN TRANSKRIPT — posebno prepoznavanje onoga što je KUPAC rekao.
 *
 * Zašto: Gemini Live uz native-audio model daje loš transkript bosanskog
 * ("Reci mi mám tedanš" umjesto "Recite mi malo detalja"). Glas razumije dobro,
 * ali tekst u transkriptu je bio neupotrebljiv.
 *
 * Rješenje: snimljeni govor kupca (16 kHz PCM, isti onaj koji smo poslali modelu)
 * šaljemo tekst-modelu na tačnu transkripciju i prepisujemo unos u bazi.
 * Radi ASINKRONO — ne dodaje kašnjenje u razgovor.
 */

import { logger } from '../util/logger.ts';
import { pcm16WavHeader } from '../audio/wav.ts';

const log = logger('stt');

const PROMPT =
  'Transkribuj TAČNO ono što osoba izgovara u snimci. ' +
  'Jezik je bosanski (razumiješ i hrvatski i srpski). ' +
  'Piši pravilno, sa slovima č, ć, š, ž, đ. ' +
  'Ne prevodi, ne dopunjuj, ne objašnjavaj, ne dodaj interpunkciju koje nema. ' +
  'Ako je snimka tišina ili šum, vrati prazan string. ' +
  'Vrati SAMO transkript, bez navodnika i bez opisa.';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Prepiši PCM16 monofoni snimak u tekst.
 * @param pcm 16-bit little-endian mono
 * @param sampleRate Hz (16 kHz ili 24 kHz)
 * @returns tačan tekst ili null ako nije uspjelo
 */
export async function transcribeAccurate(
  apiKey: string,
  model: string,
  pcm: Buffer,
  sampleRate = 16000,
  timeoutMs = 12000,
): Promise<string | null> {
  if (!apiKey || !pcm.length) return null;
  const seconds = pcm.length / 2 / sampleRate;
  if (seconds < 0.25) return null;

  const wav = Buffer.concat([pcm16WavHeader(pcm.length, sampleRate), pcm]);
  const body = {
    contents: [
      {
        role: 'user',
        parts: [{ text: PROMPT }, { inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }],
      },
    ],
    // Napomena: gemini-3.5-flash-lite odbija (400) thinkingConfig — zato ga NE šaljemo.
    generationConfig: { temperature: 0, maxOutputTokens: 512 },
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      log.warn(`STT ${model} ${res.status}: ${txt.slice(0, 200)}`);
      return null;
    }
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join(' ')
      .trim()
      .replace(/^["'„“]|["'“”]$/g, '')
      .trim();
    if (!text || text.length < 2) return null;
    log.info(`STT tačan (${seconds.toFixed(1)} s govora): "${text.slice(0, 80)}"`);
    return text;
  } catch (err) {
    log.warn(`STT greška: ${(err as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
