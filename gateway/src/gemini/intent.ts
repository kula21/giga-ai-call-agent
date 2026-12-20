/**
 * RAZUMIJEVANJE KUPČEVE REČENICE (sloj iznad pretrage).
 *
 * Zašto: kupci govore nerazumljivo — „codul", „ono za spavanje", „imaš ono
 * bijelo za 40". Pravila i FTS tu zakažu. Ovaj modul pita tekstualni model da
 * kupčevu rečenicu pretvori u STRUKTURU (vrsta, brend, boja, dimenzija, cijena,
 * količina), pa pretraga ide po tim podacima umjesto po slovima.
 *
 * Model NIKADA ne izmišlja proizvod — bira samo između ponuđenih brendova i
 * vrsta iz stvarnog kataloga. Ako nije siguran, vraća null.
 */
import { logger } from '../util/logger.ts';

const log = logger('intent');

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface Namjera {
  vrsta: string | null;
  brend: string | null;
  boja: string | null;
  dimenzija: string | null;
  cijena: number | null;
  kolicina: number | null;
  /** Kako je model razumio rečenicu — za log i za odgovor kupcu. */
  tumacenje: string;
}

const PRAZNA: Namjera = {
  vrsta: null,
  brend: null,
  boja: null,
  dimenzija: null,
  cijena: null,
  kolicina: null,
  tumacenje: '',
};

function ocisti(tekst: string): string {
  return tekst
    .replace(/^```json\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

/**
 * Pretvori kupčevu rečenicu u strukturu.
 *
 * @param rečenica  ono što je kupac rekao (može biti nepismeno/nepotpuno)
 * @param brendovi  stvarni brendovi iz kataloga (model bira SAMO između njih)
 * @param vrste     stvarne vrste proizvoda (stolica, sto, ormar, krevet...)
 * @param nedavno   o čemu je razgovor tekao (za nastavak: „a u crnoj?")
 */
export async function razumijNamjeru(
  apiKey: string,
  model: string,
  rečenica: string,
  brendovi: string[],
  vrste: string[],
  nedavno = '',
): Promise<Namjera | null> {
  const tekst = String(rečenica ?? '').trim();
  if (tekst.length < 3 || !apiKey) return null;

  const uputstvo =
    'Ti prevodiš rečenicu kupca u telefonskoj prodaji namještaja u strukturirane podatke.\n' +
    'Kupac govori bosanski, često nerazgovijetno (pogrešno prepoznat govor, dijalekt, mucanje).\n' +
    'Vrati ISKLJUČIVO JSON:\n' +
    '{"vrsta": string|null, "brend": string|null, "boja": string|null, "dimenzija": string|null, ' +
    '"cijena": number|null, "kolicina": number|null, "tumacenje": string}\n' +
    'PRAVILA:\n' +
    `- "vrsta" MORA biti jedna od: ${vrste.join(', ')} — ili null ako se ne može zaključiti.\n` +
    `- "brend" MORA biti jedan od: ${brendovi.join(', ')} — ili null. Ako je kupac rekao nešto slično ` +
    '(npr. "codul"), izaberi najbliži brend iz spiska ako si razumno siguran.\n' +
    '- "boja" samo ako je kupac spomenuo boju (crna, bijela, siva, smeđa, plava, zelena, bež, roza, žuta, zlatna, srebrna).\n' +
    '- "dimenzija" samo ako je kupac rekao mjeru (npr. "2.4", "40x60", "dva metra").\n' +
    '- "cijena" samo ako je kupac rekao cijenu u markama (broj ili riječima).\n' +
    '- "kolicina" ako je rekao koliko komada traži.\n' +
    '- "tumacenje": kratko, na bosanskom, šta kupac traži (jedna rečenica).\n' +
    '- NIKADA ne izmišljaj proizvod koji ne postoji u spisku vrsta.\n' +
    '- Ako kupac samo nastavlja razgovor („a u crnoj?", „koliko komada?"), popuni "boja"/"kolicina" i ostavi ostalo null.\n' +
    (nedavno ? `\nO čemu se do sada razgovaralo: ${nedavno}\n` : '') +
    `\nRečenica kupca: "${tekst}"`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      signal: ctrl.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: uputstvo }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 220,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      log.warn(`Namjera ${model} ${res.status} — preskačem.`);
      return null;
    }
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const sirovo = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    if (!sirovo) return null;

    const podaci = JSON.parse(ocisti(sirovo)) as Partial<Namjera>;
    const tekstVrsta = podaci.vrsta ? String(podaci.vrsta).trim() : '';
    const tekstBrend = podaci.brend ? String(podaci.brend).trim().toUpperCase() : '';
    const namjera: Namjera = {
      vrsta: tekstVrsta && vrste.some((v) => v.toLowerCase() === tekstVrsta.toLowerCase()) ? tekstVrsta : null,
      brend: tekstBrend && brendovi.includes(tekstBrend) ? tekstBrend : null,
      boja: podaci.boja ? String(podaci.boja).trim().toLowerCase() : null,
      dimenzija: podaci.dimenzija ? String(podaci.dimenzija).trim() : null,
      cijena: Number.isFinite(Number(podaci.cijena)) && Number(podaci.cijena) > 0 ? Number(podaci.cijena) : null,
      kolicina: Number.isFinite(Number(podaci.kolicina)) && Number(podaci.kolicina) > 0 ? Number(podaci.kolicina) : null,
      tumacenje: podaci.tumacenje ? String(podaci.tumacenje).slice(0, 160) : '',
    };
    log.info(
      `Namjera: vrsta=${namjera.vrsta ?? '-'} brend=${namjera.brend ?? '-'} boja=${namjera.boja ?? '-'} ` +
        `cijena=${namjera.cijena ?? '-'} | ${namjera.tumacenje}`,
    );
    if (!namjera.vrsta && !namjera.brend && !namjera.boja && !namjera.dimenzija && !namjera.cijena) return null;
    return namjera;
  } catch (err) {
    log.warn(`Namjera greška: ${(err as Error).message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
