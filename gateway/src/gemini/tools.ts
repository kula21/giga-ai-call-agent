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
import { cijenaRijecima, dimenzijeRijecima } from '../util/brojevi.ts';
import { obracunaj, type Stavka } from '../products/pricing.ts';
import { filtriraj, istaPorodica, ocjena } from '../products/relevance.ts';

interface VariantInfo {
  naziv: string;
  sku: string | null;
  cijena: number | null;
  dostupno: number;
  dimenzija: string | null;
  boja: string | null;
  opcije: string[];
}

/** Sigurno parsiranje JSON kolone sa varijantama. */
function parseVariants(raw: string | null | undefined): VariantInfo[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as VariantInfo[]) : [];
  } catch {
    return [];
  }
}

/** Izvuče materijal i boju iz opisa, da AI ima "specifikacije" i kad ih nema u varijantama. */
const MATERIJALI = [
  'iverica',
  'iveral',
  'mdf',
  'medijapan',
  'ratan',
  'masivno drvo',
  'drvo',
  'metal',
  'čelik',
  'staklo',
  'ogledalo',
  'koža',
  'eko koža',
  'tekstil',
  'štof',
  'plastika',
  'poliesterska smola',
  'keramika',
  'mramor',
  'granit',
  'aluminij',
  'inoks',
  'tkanina',
  'velur',
  'hrom',
  'lesonit',
  'iverne ploče',
  'spužva',
  'poliuretanska',
  'reciklirano drvo',
  'orahov furnir',
  'hrastov furnir',
];

function nadjiMaterijal(...tekstovi: (string | null | undefined)[]): string[] {
  const low = tekstovi.filter(Boolean).join(' ').toLowerCase();
  if (!low) return [];
  return [...new Set(MATERIJALI.filter((m) => low.includes(m)))];
}

/** Boje iz naziva i opisa: "TAPLEY SOFA SIVA" -> ["siva"]; "KOMODA BIJELA" -> ["bijela"] */
const BOJE: { kanon: string; re: RegExp }[] = [
  { kanon: 'bijela', re: /\bbijel\w*/i },
  { kanon: 'crna', re: /\bcrn\w*/i },
  { kanon: 'siva', re: /\bsiv\w*/i },
  { kanon: 'smeđa', re: /\bsme[dđ]\w*/i },
  { kanon: 'bež', re: /\bbe[žz]\b/i },
  { kanon: 'krem', re: /\bkrem\w*/i },
  { kanon: 'bordo', re: /\bbordo\b/i },
  { kanon: 'plava', re: /\bplav\w*/i },
  { kanon: 'zelena', re: /\bzelen\w*/i },
  { kanon: 'crvena', re: /\bcrven\w*/i },
  { kanon: 'žuta', re: /\b[žz]ut\w*/i },
  { kanon: 'zlatna', re: /\bzlat\w*/i },
  { kanon: 'srebrna', re: /\bsreb\w*/i },
  { kanon: 'roza', re: /\broza\b|\broze\b/i },
  { kanon: 'ljubičasta', re: /\bljubi[čc]ast\w*/i },
  { kanon: 'narandžasta', re: /\bnarand[žz]ast\w*/i },
  { kanon: 'tirkizna', re: /\btirkiz\w*/i },
  { kanon: 'braon', re: /\bbraon\w*/i },
  { kanon: 'antracit', re: /\bantracit\w*/i },
  { kanon: 'orah', re: /\borah\w*|\borahova\b/i },
  { kanon: 'hrast', re: /\bhrast\w*/i },
];

function nadjiBoje(...tekstovi: (string | null | undefined)[]): string[] {
  const text = tekstovi.filter(Boolean).join(' ');
  if (!text) return [];
  return [...new Set(BOJE.filter((b) => b.re.test(text)).map((b) => b.kanon))];
}

const log = logger('tools');

export interface ToolContext {
  store: Store;
  callId: string;
  /** Zadnja rečenica kupca — da alat prepozna šta kupac traži (npr. „koliko ukupno"). */
  lastUserText?: string;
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
    name: 'zapisi_narudzbu',
    description:
      'Snima telefonsku narudžbu kupca. Koristi TEK kada imaš SVE podatke: ime, prezime, broj telefona, ' +
      'ADRESU i (poštanski broj ILI naziv grada), i kada su proizvodi poznati. ' +
      'Prije poziva OBAVEZNO ponovi kupcu broj telefona cifru po cifru da potvrdi.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ime: { type: 'STRING', description: 'Ime kupca — TAČNO kako je izgovorio, bez ispravljanja.' },
        prezime: { type: 'STRING', description: 'Prezime kupca — TAČNO kako je izgovorio.' },
        telefon: {
          type: 'STRING',
          description: 'Broj telefona samo cifre, npr. "061123456" ili "+38761123456".',
        },
        adresa: {
          type: 'STRING',
          description: 'Adresa za dostavu: ulica i broj, npr. "Zmaja od Bosne 12". OBAVEZNO traži od kupca.',
        },
        postanski_broj: {
          type: 'STRING',
          description:
            'Poštanski broj, npr. "71000". Ako kupac NE ZNA poštanski broj, pitaj ga za NAZIV GRADA i ostavi ovo prazno.',
        },
        grad: {
          type: 'STRING',
          description: 'Naziv grada — koristi kad kupac ne zna poštanski broj (npr. "Sarajevo").',
        },
        proizvodi: {
          type: 'ARRAY',
          description: 'Proizvodi koje kupac naručuje (naziv iz kataloga, količina, cijena).',
          items: {
            type: 'OBJECT',
            properties: {
              naziv: { type: 'STRING', description: 'Tačan naziv proizvoda iz kataloga.' },
              kolicina: { type: 'NUMBER', description: 'Količina (default 1).' },
              cijena: { type: 'NUMBER', description: 'Cijena po komadu u KM, kako je alat vratio.' },
            },
            required: ['naziv'],
          },
        },
        napomena: { type: 'STRING', description: 'Sve što je kupac dodatno rekao (boja, željeni termin, sprat).' },
      },
      required: ['ime', 'prezime', 'telefon', 'adresa', 'proizvodi'],
    },
  },
  {
    name: 'izracunaj_ukupno',
    description:
      'Izračuna UKUPNU cijenu za ono što kupac želi, sa količinskim popustom (2-4: 5%, 5-9: 7%, 10+: 10%) ' +
      'i sa podsjetnikom na dostavu. OBAVEZNO koristi ovaj alat kad kupac pita "koliko ukupno", "ukupna cijena", ' +
      '"koliko košta sve", "sa popustom" ili prije nego zapišeš narudžbu. NIKAD ne računaj u glavi. ' +
      'Pozovi ga ODMAH kad kupac pita — ne pitaj kupca "želite li da obračunam", on je već pitao.',
    parameters: {
      type: 'OBJECT',
      properties: {
        proizvodi: {
          type: 'ARRAY',
          description: 'Stavke za obračun (naziv iz kataloga, količina, cijena po komadu iz kataloga).',
          items: {
            type: 'OBJECT',
            properties: {
              naziv: { type: 'STRING', description: 'Tačan naziv proizvoda iz kataloga.' },
              kolicina: { type: 'NUMBER', description: 'Količina (default 1).' },
              cijena: { type: 'NUMBER', description: 'Cijena po komadu u KM, kako je vratio katalog.' },
            },
            required: ['naziv'],
          },
        },
      },
      required: ['proizvodi'],
    },
  },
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

export interface OrderToolContext extends ToolContext {
  callId: string;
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
    case 'zapisi_narudzbu': {
      // --- SPAJANJE SA RADNOM VERZIJOM ---------------------------------
      // Model u svakom koraku pošalje samo podatak koji je upravo dobio, pa se
      // raniji gube. Zato svaki poziv dopunjuje radnu verziju vezanu za ovaj
      // poziv: ništa se ne prepisuje praznim vrijednostima.
      const radna = ctx.callId ? ctx.store.getOrderDraft(ctx.callId) : {};
      const spoji = (novo: unknown, staro: unknown): unknown => {
        if (novo === undefined || novo === null) return staro;
        if (typeof novo === 'string' && novo.trim() === '') return staro;
        if (Array.isArray(novo) && novo.length === 0) return staro;
        return novo;
      };
      const podaci: Record<string, unknown> = { ...radna };
      for (const k of ['ime', 'prezime', 'telefon', 'adresa', 'postanski_broj', 'grad', 'proizvodi']) {
        podaci[k] = spoji(args[k], radna[k]);
      }

      const ime = String(podaci.ime ?? '').trim();
      const prezime = String(podaci.prezime ?? '').trim();
      const telefonRaw = String(podaci.telefon ?? '').trim();
      const telefon = telefonRaw.replace(/[^\d+]/g, '');
      const cifre = telefon.replace(/\D/g, '');

      const rawItems = Array.isArray(podaci.proizvodi) ? (podaci.proizvodi as unknown[]) : [];
      const proizvodi = rawItems
        .map((p) => {
          const item = p as Record<string, unknown>;
          const naziv = String(item?.naziv ?? '').trim();
          if (!naziv) return null;
          const kolicina = Number(item?.kolicina ?? 1);
          const cijena = item?.cijena !== undefined ? Number(item.cijena) : null;
          return {
            naziv,
            kolicina: Number.isFinite(kolicina) && kolicina > 0 ? Math.floor(kolicina) : 1,
            cijena: cijena !== null && Number.isFinite(cijena) ? cijena : null,
          };
        })
        .filter((x): x is { naziv: string; kolicina: number; cijena: number | null } => x !== null);

      // ADRESA + (POŠTANSKI BROJ ili GRAD) — pravilo za dostavu.
      const adresa = String(podaci.adresa ?? '').trim();
      const postanskiRaw = String(podaci.postanski_broj ?? '').trim();
      const postanski = postanskiRaw.replace(/[^\d]/g, '');
      const grad = String(podaci.grad ?? '').trim();

      // Sačuvaj radnu verziju (spojene podatke) prije provjere — da sljedeći
      // poziv alata nastavi odavde, a ne ispočetka.
      if (ctx.callId) {
        ctx.store.saveOrderDraft(ctx.callId, {
          ime,
          prezime,
          telefon,
          adresa,
          postanski_broj: postanskiRaw,
          grad,
          proizvodi,
        });
      }

      const manjkavosti: string[] = [];
      if (ime.length < 2) manjkavosti.push('ime');
      if (prezime.length < 2) manjkavosti.push('prezime');
      if (cifre.length < 6) manjkavosti.push('telefon (premalo cifara)');
      if (adresa.length < 3) manjkavosti.push('adresa (ulica i broj)');
      if (!postanski && grad.length < 2) manjkavosti.push('poštanski broj ILI naziv grada');
      if (proizvodi.length === 0) manjkavosti.push('bar jedan proizvod');

      if (manjkavosti.length > 0) {
        // Tačno pitanje za prvi podatak koji fali — da model ne mora sam da
        // zaključuje šta je sljedeće (tu je znao „zaboraviti" da nastavi).
        const prvo = String(manjkavosti[0] ?? '');
        const pitanje =
          /ime/i.test(prvo) && !/prezime/i.test(prvo)
            ? 'Kako se zovete?'
            : /prezime/i.test(prvo)
              ? 'Vaše prezime, molim?'
              : /telefon/i.test(prvo)
                ? 'Broj telefona, molim?'
                : /adresa/i.test(prvo)
                  ? 'Ulicu i broj, molim?'
                  : /poštanski|postanski|grad/i.test(prvo)
                    ? 'Poštanski broj, a ako ga ne znate, samo naziv grada?'
                    : /proizvod/i.test(prvo)
                      ? 'Koji artikal i koliko komada?'
                      : 'Možete li mi ponoviti taj podatak?';
        result = {
          ok: false,
          nedostaje: manjkavosti,
          sljedece_pitanje: pitanje,
          poruka:
            'Narudžba JOS NIJE zapisana (to je normalno — podaci se skupljaju). Nedostaje: ' +
            manjkavosti.join(', ') +
            '. Postavi kupcu SAMO ovo pitanje: "' +
            pitanje +
            '" i ništa više. Kad ti odgovori, odmah ponovo pozovi ovaj alat sa svim podacima koje imaš.',
        };
      } else {
        // Dopuni cijenu i stanje iz kataloga (model ne mora sve da prenese tačno).
        const nedostupno: string[] = [];
        /** Ključ artikla za popust: isti proizvod (ista boja i dimenzije dolaze iz istog artikla). */
        const kljuc = (naziv: string): string => {
          const found = ctx.store.searchProducts({ query: naziv, limit: 1 })[0];
          return (found?.handle ?? naziv).toLowerCase().trim();
        };

        for (const p of proizvodi) {
          const found = ctx.store.searchProducts({ query: p.naziv, limit: 1 })[0];
          if (p.cijena === null && found) p.cijena = found.price ?? null;
          if (found && found.available !== 1) nedostupno.push(found.title);
        }

        // ── KOLIČINSKI POPUST ────────────────────────────────────────────
        // Računa se u products/pricing.ts (2–4: 5%, 5–9: 7%, 10+: 10%). Ništa drugo.
        const obracun = obracunaj(
          proizvodi.map((p) => ({ naziv: p.naziv, kolicina: p.kolicina, cijena: p.cijena, kljuc: kljuc(p.naziv) })),
        );
        const ukupnoPrije = obracun.ukupno_prije_popusta_km;
        const popustUkupno = obracun.popust_ukupno_km;
        const popusti = obracun.popusti.map((g) => ({
          artikal: g.artikal,
          kolicina: g.kolicina,
          popust_procenat: g.popust_procenat,
          popust_km: g.popust_km,
          popust_izgovor: cijenaRijecima(g.popust_km),
        }));
        const ukupno = obracun.ukupno_km;

        const order = ctx.store.createOrder({
          callId: ctx.callId,
          ime,
          prezime,
          telefon,
          adresa,
          postanskiBroj: postanski || null,
          grad: grad || null,
          proizvodi,
          napomena: args.napomena ? String(args.napomena) : null,
        });
        // Narudžba je zapisana — radna verzija više ne treba.
        if (ctx.callId) ctx.store.clearOrderDraft(ctx.callId);
        result = {
          ok: true,
          broj_narudzbe: order.id,
          ime,
          prezime,
          telefon,
          adresa,
          postanski_broj: postanski || null,
          grad: grad || null,
          proizvoda: proizvodi.length,
          ukupno_prije_popusta_km: Math.round(ukupnoPrije * 100) / 100,
          popusti,
          popust_ukupno_km: Math.round(popustUkupno * 100) / 100,
          popust_ukupno_izgovor: popustUkupno > 0 ? cijenaRijecima(popustUkupno) : null,
          ukupno_km: ukupno,
          ukupno_izgovor: cijenaRijecima(ukupno),
          ...(nedostupno.length > 0 ? { upozorenje_nedostupno: nedostupno } : {}),
          poruka:
            `Narudžba #${order.id} je zapisana. Ponovi kupcu: ime i prezime, broj telefona, adresu sa gradom, ` +
            'šta je naručio i ukupan iznos. Reci da će ga kontaktirati radi potvrde. Ne dodaj nove podatke.' +
            (popusti.length > 0
              ? ' KUPAC IMA POPUST NA KOLIČINU — reci mu tačan procenat i uštedu (koristi polja popusti i popust_ukupno_izgovor).'
              : '') +
            (nedostupno.length > 0
              ? ' PAŽNJA: neki naručeni proizvod trenutno nije na stanju — reci kupcu da ćemo provjeriti dostupnost i javiti mu se.'
              : ''),
        };
        log.info(
          `Narudžba #${order.id}: ${ime} ${prezime}, ${telefon}, ${adresa}, ${proizvodi.length} proizvoda, ` +
            `popust ${popustUkupno} KM, ukupno ${ukupno} KM.`,
        );
      }
      break;
    }

    case 'izracunaj_ukupno': {
      // Model ponekad pošalje drugačiji oblik (stavke, JSON tekst, jedno ime).
      // Umjesto da obračun padne, prihvatamo sve razumne oblike.
      let rawItems: unknown[] = [];
      if (Array.isArray(args.proizvodi)) rawItems = args.proizvodi;
      else if (Array.isArray(args.stavke)) rawItems = args.stavke;
      else if (typeof args.proizvodi === 'string') {
        try {
          const parsed = JSON.parse(args.proizvodi);
          if (Array.isArray(parsed)) rawItems = parsed;
        } catch {
          /* nije JSON — tretiraj kao jedno ime */
        }
      }
      if (rawItems.length === 0 && (args.naziv || args.artikal || args.ime)) {
        rawItems = [{ naziv: args.naziv ?? args.artikal ?? args.ime, kolicina: args.kolicina }];
      }
      const stavke: Stavka[] = [];
      for (const p of rawItems) {
        const item = p as Record<string, unknown>;
        const naziv = String(item?.naziv ?? item?.ime ?? item?.artikal ?? item?.name ?? '').trim();
        if (!naziv) continue;
        const kolicina = Math.max(
          1,
          Math.floor(
            Number(item?.kolicina ?? item?.kolicina_kom ?? item?.komada ?? item?.qty ?? 1),
          ) || 1,
        );
        let cijena = item?.cijena !== undefined && item.cijena !== null ? Number(item.cijena) : null;
        const found = ctx.store.searchProducts({ query: naziv, limit: 1 })[0];
        if ((cijena === null || !Number.isFinite(cijena)) && found) cijena = found.price ?? null;
        stavke.push({
          naziv: found?.title ?? naziv,
          kolicina,
          cijena: cijena !== null && Number.isFinite(cijena) ? cijena : null,
          kljuc: found?.handle ?? naziv,
        });
      }

      if (!stavke.length) {
        log.warn(`izracunaj_ukupno bez stavki — poslani argumenti: ${JSON.stringify(args).slice(0, 300)}`);
        result = { ok: false, poruka: 'Nema stavki za obračun. Pitaj kupca šta tačno želi i koliko komada.' };
      } else {
        const o = obracunaj(stavke);
        result = {
          ok: true,
          stavke: stavke.map((s) => ({
            naziv: s.naziv,
            kolicina: s.kolicina,
            cijena_kom: s.cijena,
            cijena_kom_izgovor: cijenaRijecima(s.cijena),
          })),
          ukupno_prije_popusta_km: o.ukupno_prije_popusta_km,
          ukupno_prije_popusta_izgovor: cijenaRijecima(o.ukupno_prije_popusta_km),
          popusti: o.popusti.map((g) => ({
            artikal: g.artikal,
            kolicina: g.kolicina,
            popust_procenat: g.popust_procenat,
            popust_km: g.popust_km,
            popust_izgovor: cijenaRijecima(g.popust_km),
          })),
          popust_ukupno_km: o.popust_ukupno_km,
          popust_ukupno_izgovor: o.ima_popusta ? cijenaRijecima(o.popust_ukupno_km) : null,
          ukupno_km: o.ukupno_km,
          ukupno_izgovor: cijenaRijecima(o.ukupno_km),
          // Privremeno pravilo vlasnika: dostava min 10 KM i po težini; tačan iznos — operater.
          dostava: {
            minimum_km: 10,
            obracun: 'po težini pošiljke',
            napomena:
              'Trošak dostave nije uračunat u ovaj iznos. Dostava je minimalno deset maraka i obračunava se po težini pošiljke. ' +
              'Za tačan iznos dostave najbolje je pitati operatera — reci to kupcu ljubazno.',
            dostava_izgovor: 'minimalno deset maraka, po težini pošiljke',
          },
          poruka:
            'Ovo je izračun — prenesi kupcu ukupan iznos i popust ako postoji, i napomeni dostavu ' +
            '(minimalno deset maraka, po težini; tačan iznos potvrđuje operater). Ne mijenjaj brojeve.',
        };
      }
      break;
    }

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
      let opusteno = false;
      let predlogSlicnog = false;

      /**
       * OPUŠTENA PRETRAGA — traži po svakoj riječi upita ponaosob.
       *
       * Zašto: FTS zahtijeva SVE riječi („klub sto dva okrugla" = 0), a kupac
       * opisno govori („neki sto, dva okrugla, za dnevni boravak"). Zato se ovdje
       * skupljaju kandidati po pojedinim riječima, a rangira ih provjera relevantnosti.
       */
      /** Prepoznaj namjeru „koliko ukupno" iz kupčeve rečenice. */
      const zelisUkupno = (): boolean =>
        /\b(ukupno|sve skupa|sve ukupno|ukupna cijena|ukupnu cijenu|sa popustom|s popustom|koliko (me |mi )?(sve )?(ko|koš|kos)ta sve|koliko sve)\b/i.test(
          String(ctx.lastUserText ?? ''),
        );

      const poRijeci = (): typeof rows => {
        const rijeci = query
          .toLowerCase()
          .replace(/[^a-z0-9čćžšđ\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 3)
          .slice(0, 6);
        const mapa = new Map<string, (typeof rows)[number]>();
        for (const r of rijeci) {
          for (const row of ctx.store.searchProducts({ ...params, query: r, limit: 8 })) {
            if (!mapa.has(row.handle)) mapa.set(row.handle, row);
          }
        }
        return [...mapa.values()];
      };

      if (rows.length === 0 && query) {
        rows = poRijeci();
        opusteno = rows.length > 0;
        if (opusteno) log.info(`Pretraga "${query}": opušteno po riječima, ${rows.length} kandidata.`);
      }

      // Ako tačna pretraga ne nađe ništa, probaj fuzzy (govor se često pogrešno prepozna:
      // "pulsar" -> "pull star").
      if (rows.length === 0 && query) {
        rows = ctx.store.fuzzySearch(query, params.limit);
        fuzzyUsed = rows.length > 0;
        if (fuzzyUsed) log.info(`Fuzzy pretraga za "${query}" našla ${rows.length} proizvoda.`);
      }

      // --- TVRDA PROVJERA RELEVANTNOSTI --------------------------------
      // Red koji ne odgovara upitu odbacuje se PRIJE nego ga model vidi, pa model
      // ne može progovoriti o pogrešnom artiklu („traka za trčanje Pulsar ormarić",
      // stvarni kvar 18.12.2026).
      let odbaceno = 0;
      let sigurnost: 'visoka' | 'srednja' | 'niska' = 'visoka';
      let nedostaje: string[] = [];
      if (rows.length > 0 && query) {
        // Kod fuzzy pretrage dozvoljavamo približno poklapanje (pogrešno prepoznat govor).
        const f = filtriraj(query, rows, { priblizno: fuzzyUsed });
        rows = f.rows;
        odbaceno = f.odbaceno;
        sigurnost = f.sigurnost;
        nedostaje = f.nedostaje;
        // Druga brana: pogrešna VRSTA artikla (traka ≠ ormarić).
        const por = istaPorodica(query, rows);
        rows = por.rows;
        odbaceno += por.odbaceno;
        if (por.odbaceno > 0) {
          log.info(`Pretraga "${query}": odbačeno ${por.odbaceno} iz pogrešne vrste artikla (${por.trazena}).`);
        }
        if (odbaceno > 0) {
          log.info(`Pretraga "${query}": ukupno odbačeno ${odbaceno} rezultata koji ne odgovaraju upitu.`);
        }
      }

      // --- TREĆI STEPEN: predloži slično umjesto „nemamo" ------------------
      // Ako i poslije opuštanja nijedan red nije dovoljno dobar, uzimamo najbliže
      // po djelimičnom poklapanju i vraćamo ih OZNAČENE kao slične. Kupcu je
      // korisnije da čuje šta imamo nego golu riječ „nemamo".
      if (rows.length === 0 && query) {
        const pool = poRijeci();
        // Predlažemo samo artikle iz ISTE VRSTE (ormar → ormar, sto → sto).
        // Ako kupac traži veš mašinu, ne nudi mu ormarić za veš mašinu.
        const ista = istaPorodica(query, pool).rows;
        const kandidati = ista
          .map((r) => ({ r, o: ocjena(query, r.title, r.product_type) }))
          .filter((x) => x.o.matched.length > 0)
          .sort((a, b) => b.o.score - a.o.score || b.o.matched.length - a.o.matched.length)
          .slice(0, 3)
          .map((x) => x.r);

        if (kandidati.length > 0) {
          rows = kandidati;
          sigurnost = 'niska';
          log.info(`Pretraga "${query}": nema tačnog, predlažem ${kandidati.length} sličnih.`);
          predlogSlicnog = true;
        }
      }

      if (rows.length === 0) {
        result = {
          pronadeno: 0,
          upit: query,
          poruka:
            'Nema rezultata ni za ovaj upit. POKUŠAJ PONOVO sa kraćim upitom — samo brend ili samo vrsta proizvoda ' +
            '(npr. "pulsar", "komoda", "stolica"). Tek ako i to vrati 0, reci kupcu da nemaš potvrđenu informaciju i ponudi zaposlenika.',
          ...(odbaceno > 0
            ? {
                odbaceno_nerelеvantno: odbaceno,
                upozorenje:
                  'Postoje proizvodi sa sličnim riječima, ali NIJEDAN nije artikal koji kupac traži. ' +
                  'NE govori o njima kao da su to ti artikli. Reci da tog artikla nema u ponudi.',
              }
            : {}),
        };
      } else {
        result = {
          pronadeno: rows.length,
          upit: query,
          izvor: 'javna ponuda giga.ba',
          sigurnost,
          ...(nedostaje.length
            ? { rijeci_bez_poklapanja: nedostaje }
            : {}),
          ...(rows.length > 1
            ? {
                upozorenje_imenovanje:
                  'Svaki red je ZASEBAN proizvod. Naziv i cijenu uzimaj iz ISTOG reda i prepiši naziv ' +
                  'znak po znak. Nikada ne spajaj riječi iz dva reda i ne pripisuj brend iz jednog reda drugom.',
              }
            : {}),
          ...(sigurnost === 'niska'
            ? {
                upozorenje_sigurnost:
                  'Poklapanje je slabo. Pitaj kupca da ponovi ili precizira naziv prije nego navedeš cijenu.',
              }
            : {}),
          ...(zelisUkupno()
            ? {
                obavezno_sljedece: 'izracunaj_ukupno',
                uputa: 'Kupac je pitao UKUPNU cijenu. Odmah pozovi alat izracunaj_ukupno sa artiklima iz ovog ' +
                  'rezultata i količinama koje je kupac rekao, pa izgovori dobijeni iznos. Ne pitaj kupca da li da obračunaš.',
              }
            : {}),
          ...(predlogSlicnog
            ? {
                slicno: true,
                napomena:
                  'OVAJ ARTIKAL NIJE TAČNO ONO ŠTO KUPAC TRAŽI. To su najbliži artikli iz ponude. ' +
                  'Ponudi ih jasno kao SLIČNO („nemamo baš to, ali imamo..."), nikada ne tvrdi da je to traženi artikal, ' +
                  'i ne navodi cijenu kao da je njegova. Ako kupac ne prepoznaje nijedan, pitaj ga za vrstu, boju ili dimenziju.',
              }
            : {}),
          ...(fuzzyUsed
            ? {
                priblizno: true,
                napomena:
                  'Rezultati su Približni — nađeni po sličnosti naziva, a ne tačnim poklapanjem. ' +
                  'Ako kupac traži konkretan model koji nije na listi, NE tvrdi da ga imamo: reci da tog modela nema u ponudi ' +
                  'i, ako pomaže, ponudi najbliže što imamo (uz jasnu napomenu da je slično, ne isto).',
              }
            : {}),
          proizvodi: rows.map((r) => {
            const vs = parseVariants(r.variants);
            const dostupne = vs.filter((v) => v.dostupno === 1);
            const dims = r.dims ?? [...new Set(vs.map((v) => v.dimenzija).filter(Boolean))].join(', ');
            const boje = [
              ...new Set([
                ...vs.map((v) => v.boja).filter((b): b is string => !!b),
                ...nadjiBoje(r.title, r.description),
              ]),
            ];
            return {
              naziv: r.title,
              brend: r.vendor,
              kategorija: r.product_type,
              cijena: formatPrice(r.price, r.currency),
              // kako se cijena izgovara (model OVO čita naglas, ne cifre)
              cijena_izgovor: cijenaRijecima(r.price),
              dostupno: r.available === 1 ? 'da' : 'trenutno nije dostupno',
              // DOSTUPNOST po varijanti — obavezno prenijeti kupcu
              ...(vs.length > 1
                ? {
                    varijanti: vs.length,
                    dostupnih_varijanti: dostupne.length,
                    dostupne_varijante: dostupne.slice(0, 6).map((v) => v.naziv),
                    nedostupne_varijante: vs
                      .filter((v) => v.dostupno !== 1)
                      .slice(0, 6)
                      .map((v) => v.naziv),
                  }
                : {}),
              ...(dims ? { dimenzije: dims, dimenzije_izgovor: dimenzijeRijecima(dims) } : {}),
              ...(boje.length ? { boje } : {}),
              ...(nadjiMaterijal(r.title, r.description).length
                ? { materijal: nadjiMaterijal(r.title, r.description).join(', ') }
                : {}),
              // prva rečenica opisa — da AI može dati i kontekst, ne samo cijenu
              ...(r.description
                ? { kratki_opis: r.description.split(/(?<=[.!?])\s/)[0]?.slice(0, 200) ?? '' }
                : {}),
              link: r.product_url,
              handle: r.handle,
            };
          }),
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
        const vs = parseVariants(row.variants);
        const dostupne = vs.filter((v) => v.dostupno === 1);
        const dimsList = [
          ...new Set([row.dims ?? '', ...vs.map((v) => v.dimenzija ?? '')].filter(Boolean)),
        ];
        const boje = [
          ...new Set([
            ...vs.map((v) => v.boja).filter((b): b is string => !!b),
            ...nadjiBoje(row.title, row.description),
          ]),
        ];
        const materijal = nadjiMaterijal(row.title, row.description);

        result = {
          pronadeno: true,
          naziv: row.title,
          brend: row.vendor,
          kategorija: row.product_type,
          sifra: row.sku,
          cijena: formatPrice(row.price, row.currency),
          cijena_izgovor: cijenaRijecima(row.price),

          // DOSTUPNOST — uvijek prvo reci kupcu
          dostupno: row.available === 1 ? 'da' : 'trenutno nije dostupno',
          dostupnost_detaljno:
            vs.length > 1
              ? `${dostupne.length} od ${vs.length} varijanti dostupno`
              : row.available === 1
                ? 'dostupno'
                : 'nema na stanju',

          // SPECIFIKACIJE
          dimenzije: dimsList.length ? dimsList.join(', ') : 'nisu navedene u javnoj ponudi',
          dimenzije_izgovor: dimsList.length ? dimenzijeRijecima(dimsList.join(', ')) : null,
          boje: boje.length ? boje : 'nije navedeno',
          materijal: materijal.length ? materijal.join(', ') : 'nije navedeno',

          // SVE VARIJANTE sa cijenom i dostupnošću
          varijante: vs.map((v) => ({
            naziv: v.naziv,
            sifra: v.sku,
            dimenzija: v.dimenzija,
            boja: v.boja,
            cijena: formatPrice(v.cijena, row.currency),
            cijena_izgovor: cijenaRijecima(v.cijena),
            dostupno: v.dostupno === 1 ? 'da' : 'ne',
          })),

          opis: trim(row.description, 1200),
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
