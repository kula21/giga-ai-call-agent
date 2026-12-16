/**
 * Automatsko generisanje okidača za pravilo.
 *
 * Administrator piše samo ŠTA asistentica kaže — AI sama izvuče riječi i fraze
 * koje bi kupac mogao izgovoriti. Okidači služe samo kao podsjetnik usred poziva;
 * model svejedno čita sva pravila na početku razgovora.
 */

import { GoogleGenAI } from '@google/genai';
import { logger } from '../util/logger.ts';

const log = logger('rules');

// Provjereno 16.12.2026: gemini-2.5-flash više nije dostupan novim korisnicima.
const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';

/** Iz teksta pravila napravi listu fraza koje kupac može izgovoriti. */
export async function generateTriggers(
  input: { title: string; answer: string },
  apiKey: string,
): Promise<string> {
  if (!apiKey) return '';
  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model: TEXT_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                'Ti pripremaš telefonsku AI asistenticu za prodavnicu namještaja Giga.ba.\n' +
                'Za pravilo ispod napravi listu riječi i kratkih fraza koje bi KUPAC mogao telefonom izgovoriti ' +
                'a koje se tiču tog pravila (uključujući sinonime i razgovorne varijante).\n\n' +
                `NAZIV PRAVILA: ${input.title}\n` +
                `TEKST PRAVILA: ${input.answer}\n\n` +
                'Vrati ISKLJUČIVO listu od 10 do 18 fraza, odvojenih zarezom, u jednom redu, ' +
                'malim slovima, bez dijakritike (c, s, z), bez numeracije i bez objašnjenja.',
            },
          ],
        },
      ],
    });
    const text = (res.text ?? '').trim();
    const triggers = text
      .replace(/\s+/g, ' ')
      .replace(/^[-•\d.)\s]+/, '')
      .split(/[,;\n]/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 3 && t.length <= 40)
      .slice(0, 18)
      .join(', ');
    if (triggers) log.info(`Generisani okidači: ${triggers.slice(0, 120)}…`);
    return triggers;
  } catch (e) {
    log.warn(`Generisanje okidača nije uspjelo: ${(e as Error).message}`);
    return '';
  }
}
