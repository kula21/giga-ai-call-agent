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
  'Piši ISKLJUČIVO latinicom, slovima č, ć, š, ž, đ. ' +
  'NIKADA ne piši ćirilicom ni arapskim pismom, i nikada ne prevodi na drugi jezik. ' +
  'Spoji cijelu rečenicu u jedan red, onako kako je izgovorena, bez dodavanja riječi. ' +
  'Ako neku riječ ne razumiješ, preskoči je — ne izmišljaj sličnu. ' +
  'Imena i prezimena piši tačno i sa našim slovima (Hodžić, Hadžić, Begić, Delić, Šehić, Zukić, ' +
  'Mujačić, Kovačević) — nikada ih ne piši engleskim slovima i ne skraćuj. ' +
  'Brojeve i cijene piši onako kako su izgovoreni. ' +
  'Ako je snimka tišina, šum ili nerazumljiv govor, vrati prazan string. ' +
  'Vrati SAMO transkript, bez navodnika i bez opisa.';

/**
 * Ćirilica, arapsko pismo i sl. — ako model ipak odgovori na drugom pismu,
 * takav transkript je gori od Live-ovog i odbacuje se.
 */
const NELATINICNO =
  /[\u0400-\u04FF\u0500-\u052F\u0600-\u06FF\u0590-\u05FF\u4E00-\u9FFF\u0900-\u097F\u0E00-\u0E7F\u1200-\u137F\u10A0-\u10FF\uAC00-\uD7AF\u3040-\u30FF\u0530-\u058F]/;

function ocistiTranskript(tekst: string): string | null {
  const t = tekst.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const nelatinicnih = (t.match(new RegExp(NELATINICNO, 'g')) ?? []).length;
  // Ako je više od petine znakova iz drugog pisma — odbaci (model je pogodio jezik).
  if (nelatinicnih > Math.max(1, t.length * 0.2)) {
    log.warn(`STT vratio drugo pismo (${nelatinicnih}/${t.length}): odbacujem.`);
    return null;
  }
  return t;
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Prepiši PCM16 monofoni snimak u tekst.
 * @param pcm 16-bit little-endian mono
 * @param sampleRate Hz (16 kHz ili 24 kHz)
 * @returns tačan tekst ili null ako nije uspjelo
 */
const PROMPT_IME =
  'U snimci osoba izgovara SVOJE IME I PREZIME (možda i nadimak). ' +
  'Vrati samo ime i prezime, latinicom, sa našim slovima (č, ć, š, ž, đ). ' +
  'Piši velikim početnim slovom. Primjeri ispravnog pisanja: Amir Hodžić, Senada Begić, ' +
  'Muhamed Hadžić, Jasmina Delić, Nermin Zukić, Alen Kovačević. ' +
  'Ne dodaj nikakve druge riječi, ne objašnjavaj, ne prevodi. Ako je snimka šum, vrati prazan string.';

export async function transcribeAccurate(
  apiKey: string,
  model: string,
  pcm: Buffer,
  sampleRate = 16000,
  timeoutMs = 12000,
  /** „ime" = snimka u kojoj kupac kaže ime i prezime (poseban upit za tačnost). */
  namjena?: 'ime',
): Promise<string | null> {
  if (!apiKey || !pcm.length) return null;
  const seconds = pcm.length / 2 / sampleRate;
  if (seconds < 0.25) return null;

  const wav = Buffer.concat([pcm16WavHeader(pcm.length, sampleRate), pcm]);
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: namjena === 'ime' ? PROMPT_IME : PROMPT },
          { inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } },
        ],
      },
    ],
    // Napomena: gemini-3.5-flash-lite odbija (400) thinkingConfig — zato ga NE šaljemo.
    generationConfig: { temperature: 0, maxOutputTokens: 512 },
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    /**
     * Jedan ponovni pokušaj na privremene greške (503 preopterećenje, 429 limit).
     * Bez ovoga jedan „model overloaded" obriše transkript cijele rečenice.
     */
    const posalji = () =>
      fetch(`${GEMINI_BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });

    let res = await posalji();
    if (!res.ok && [429, 500, 502, 503, 504].includes(res.status)) {
      log.warn(`STT ${model} ${res.status} — pokušavam ponovo za 250 ms.`);
      await new Promise((r) => setTimeout(r, 250));
      res = await posalji();
    }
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
    const ociscen = ocistiTranskript(text);
    if (!ociscen) return null;
    log.info(`STT tačan (${seconds.toFixed(1)} s govora): "${ociscen.slice(0, 80)}"`);
    return ociscen;
  } catch (err) {
    log.warn(`STT greška: ${(err as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
