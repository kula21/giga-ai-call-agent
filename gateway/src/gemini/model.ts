import { logger } from '../util/logger.ts';

const log = logger('model');

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const KANDIDATI = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash',
];

let radni: string | null = null;
let probereno = false;

export function postaviModel(model: string | null): void {
  if (model && model !== radni) {
    radni = model;
    probereno = true;
  }
}

export async function modelZaTekst(apiKey: string, trazeni: string): Promise<string | null> {
  if (radni && probereno) return radni;
  if (!apiKey) return null;

  const redoslijed = [trazeni, ...KANDIDATI.filter((m) => m !== trazeni)];
  for (const m of redoslijed) {
    try {
      const res = await fetch(`${GEMINI_BASE}/${m}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
          generationConfig: { maxOutputTokens: 4 },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        if (m !== trazeni) log.warn(`Model "${trazeni}" nije dostupan — koristim "${m}".`);
        else log.info(`Tekstualni model: ${m}`);
        radni = m;
        probereno = true;
        return m;
      }
      if (![400, 403, 404].includes(res.status)) {
        radni = m;
        probereno = true;
        return m;
      }
    } catch {
      /* probaj sljedeći */
    }
  }
  log.error('Nijedan tekstualni model nije dostupan sa ovim ključem.');
  probereno = true;
  return null;
}

export function resetModel(): void {
  radni = null;
  probereno = false;
}
