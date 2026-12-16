/**
 * Alati (function calling) koje AI asistentica smije koristiti.
 *
 * Pravilo: svaki alat vraća SAMO podatke iz lokalnog kataloga (koji je kopija
 * javnog giga.ba) ili iz data/knowledge.json (provjereni javni tekstovi).
 * Nijedan alat ne mijenja stanje i ne pristupa internim sistemima.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT } from '../config/index.ts';
import type { Store } from '../store/db.ts';
import { formatPrice } from '../products/gigaCatalog.ts';
import { logger } from '../util/logger.ts';

const log = logger('tools');

export interface ToolContext {
  store: Store;
  callId: string;
  /** javlja dashboardu da je korisnik tražio razgovor sa zaposlenikom */
  onTransferRequested: (reason: string) => void;
  countToolCall: () => void;
}

const PARAM = {
  type: 'OBJECT',
  properties: {
    upit: {
      type: 'STRING',
      description:
        'Šta kupac traži, njegovim riječima. Npr. "komoda bijela", "vrtna stolica", "stolica do 100 KM".',
    },
    kategorija: {
      type: 'STRING',
      description: 'Kategorija proizvoda ako je poznata, npr. "Komoda", "Stolice", "Sofe".',
    },
    max_cijena: { type: 'NUMBER', description: 'Maksimalna cijena u KM, ako je kupac naveo budžet.' },
    samo_dostupno: { type: 'BOOLEAN', description: 'Ako kupac traži samo proizvode koji su dostupni.' },
    limit: { type: 'NUMBER', description: 'Koliko rezultata vratiti (1-10, default 5).' },
  },
  required: ['upit'],
};

export const TOOL_DECLARATIONS = [
  {
    name: 'pretrazi_proizvode',
    description:
      'Pretražuje javnu ponudu proizvoda sa giga.ba. Koristi OBAVEZNO kad kupac pita za proizvod, cijenu, kategoriju ili dostupnost. Vraća naziv, cijenu u KM, dostupnost i link.',
    parameters: PARAM,
  },
  {
    name: 'detalji_proizvoda',
    description:
      'Vraća detalje jednog proizvoda iz javne ponude giga.ba (opis, specifikacije, cijena, dostupnost, link). Koristi kad kupac pita više o konkretnom proizvodu.',
    parameters: {
      type: 'OBJECT',
      properties: {
        identifikator: {
          type: 'STRING',
          description: 'Naziv proizvoda, handle (iz linka) ili šifra (SKU) proizvoda.',
        },
      },
      required: ['identifikator'],
    },
  },
  {
    name: 'info_dostava',
    description: 'Vraća provjerene informacije o dostavi (rokovi, cijena dostave po težini, područje dostave).',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'info_reklamacije',
    description: 'Vraća provjerene informacije o reklamacijama, vraćanju robe i povratu novca.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'prebaci_na_zaposlenika',
    description:
      'Koristi kad kupac traži razgovor sa čovjekom, ima žalbu ili pitanje na koje nemaš potvrđen odgovor. Zabilježi zahtjev za zaposlenika.',
    parameters: {
      type: 'OBJECT',
      properties: {
        razlog: { type: 'STRING', description: 'Kratko zašto je potreban zaposlenik.' },
        kontakt: { type: 'STRING', description: 'Telefon ili e-mail kupca, ako ga je dao.' },
      },
      required: ['razlog'],
    },
  },
];

let knowledgeCache: any = null;
function knowledge(): any {
  if (knowledgeCache) return knowledgeCache;
  try {
    knowledgeCache = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'knowledge.json'), 'utf8'));
  } catch (err) {
    log.warn(`Ne mogu pročitati data/knowledge.json: ${(err as Error).message}`);
    knowledgeCache = { topics: {} };
  }
  return knowledgeCache;
}

function trim(text: string | null, max = 700): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  ctx.countToolCall();
  const started = Date.now();
  let result: Record<string, unknown>;

  switch (name) {
    case 'pretrazi_proizvode': {
      const query = String(args.upit ?? '').trim();
      const limit = Number(args.limit ?? 5);
      const params = {
        query,
        category: args.kategorija ? String(args.kategorija) : undefined,
        maxPrice: args.max_cijena !== undefined ? Number(args.max_cijena) : undefined,
        availableOnly: Boolean(args.samo_dostupno),
        limit: Number.isFinite(limit) ? limit : 5,
      };
      let rows = ctx.store.searchProducts(params);
      let fuzzyUsed = false;

      // Ako tačna pretraga ne nađe ništa, probaj fuzzy (govor se često pogrešno prepozna:
      // "pulsar" -> "pull star").
      if (rows.length === 0 && query) {
        rows = ctx.store.fuzzySearch(query, params.limit);
        fuzzyUsed = rows.length > 0;
        if (fuzzyUsed) log.info(`Fuzzy pretraga za "${query}" našla ${rows.length} proizvoda.`);
      }

      if (rows.length === 0) {
        result = {
          pronadeno: 0,
          upit: query,
          poruka:
            'Nema rezultata ni za ovaj upit. POKUŠAJ PONOVO sa kraćim upitom — samo brend ili samo vrsta proizvoda ' +
            '(npr. "pulsar", "komoda", "stolica"). Tek ako i to vrati 0, reci kupcu da nemaš potvrđenu informaciju i ponudi zaposlenika.',
        };
      } else {
        result = {
          pronadeno: rows.length,
          upit: query,
          izvor: 'javna ponuda giga.ba',
          ...(fuzzyUsed
            ? {
                priblizno: true,
                napomena:
                  'Rezultati su Približni — nađeni po sličnosti naziva, a ne tačnim poklapanjem. ' +
                  'Ako kupac traži konkretan model koji nije na listi, NE tvrdi da ga imamo: reci da tog modela nema u ponudi ' +
                  'i, ako pomaže, ponudi najbliže što imamo (uz jasnu napomenu da je slično, ne isto).',
              }
            : {}),
          proizvodi: rows.map((r) => ({
            naziv: r.title,
            brend: r.vendor,
            kategorija: r.product_type,
            cijena: formatPrice(r.price, r.currency),
            dostupno: r.available === 1 ? 'da' : 'trenutno nije dostupno',
            link: r.product_url,
            handle: r.handle,
          })),
        };
      }
      break;
    }

    case 'detalji_proizvoda': {
      const id = String(args.identifikator ?? '').trim();
      const row =
        ctx.store.getProduct({ handle: id }) ??
        ctx.store.getProduct({ sku: id }) ??
        ctx.store.getProduct({ title: id });
      if (!row) {
        result = {
          pronadeno: false,
          poruka:
            'Proizvod nije pronađen u javnoj ponudi giga.ba. Reci kupcu da nemaš potvrđenu informaciju i ponudi razgovor sa zaposlenikom.',
        };
      } else {
        result = {
          pronadeno: true,
          naziv: row.title,
          brend: row.vendor,
          kategorija: row.product_type,
          sifra: row.sku,
          cijena: formatPrice(row.price, row.currency),
          dostupno: row.available === 1 ? 'da' : 'trenutno nije dostupno',
          opis: trim(row.description, 900),
          link: row.product_url,
          azurirano_na_izvoru: row.source_updated_at,
        };
      }
      break;
    }

    case 'info_dostava': {
      const t = knowledge().topics?.dostava;
      result = t
        ? { tema: t.title, izvor: t.source_url, provjereno: t.fetched_at, cinjenice: t.facts }
        : { poruka: 'Nema podataka o dostavi.' };
      break;
    }

    case 'info_reklamacije': {
      const t = knowledge().topics?.reklamacije;
      const k = knowledge().topics?.kontakt;
      result = t
        ? {
            tema: t.title,
            izvor: t.source_url,
            provjereno: t.fetched_at,
            cinjenice: t.facts,
            kontakt: k?.facts ?? [],
          }
        : { poruka: 'Nema podataka o reklamacijama.' };
      break;
    }

    case 'prebaci_na_zaposlenika': {
      const reason = String(args.razlog ?? '').slice(0, 300);
      ctx.onTransferRequested(reason);
      ctx.store.addMessage(ctx.callId, 'system', `Zahtjev za zaposlenika: ${reason}`, 'prebaci_na_zaposlenika');
      result = {
        evidentirano: true,
        poruka:
          'Zahtjev je zabilježen. Prebacivanje poziva zaposleniku u ovoj fazi nije tehnički omogućeno, pa reci kupcu da će ga kolega kontaktirati.',
      };
      break;
    }

    default:
      result = { greska: `Nepoznat alat: ${name}` };
  }

  log.debug(`Alat ${name} izvršen za ${Date.now() - started} ms`);
  return result;
}
