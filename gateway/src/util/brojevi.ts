/**
 * Brojevi i cijene RIJEČIMA (bosanski) — da AI ne čita "85 KM" kao cifre,
 * nego "osamdeset pet maraka", što se na telefonu mnogo jasnije čuje.
 *
 * Pazi na rod: "jedna marka", "dvije marke", "jedan milion", "dvije hiljade".
 */

const JED_M = ['nula', 'jedan', 'dva', 'tri', 'četiri', 'pet', 'šest', 'sedam', 'osam', 'devet'];
const JED_F = ['nula', 'jedna', 'dvije', 'tri', 'četiri', 'pet', 'šest', 'sedam', 'osam', 'devet'];
const DESETICE = [
  '',
  'deset',
  'dvadeset',
  'trideset',
  'četrdeset',
  'pedeset',
  'šezdeset',
  'sedamdeset',
  'osamdeset',
  'devedeset',
];
const TEENS = [
  'deset',
  'jedanaest',
  'dvanaest',
  'trinaest',
  'četrnaest',
  'petnaest',
  'šesnaest',
  'sedamnaest',
  'osamnaest',
  'devetnaest',
];
const STOTINE = ['', 'sto', 'dvjesto', 'tristo', 'četiristo', 'petsto', 'šeststo', 'sedamsto', 'osamsto', 'devetsto'];

function do999(n: number, fem: boolean): string {
  const parts: string[] = [];
  const s = Math.floor(n / 100);
  const r = n % 100;
  if (s > 0) parts.push(STOTINE[s]);
  if (r >= 10 && r < 20) parts.push(TEENS[r - 10]);
  else {
    const d = Math.floor(r / 10);
    const j = r % 10;
    if (d > 0) parts.push(DESETICE[d]);
    if (j > 0) parts.push((fem ? JED_F : JED_M)[j]);
  }
  return parts.join(' ');
}

/** Broj riječima. `fem` = ženski rod (marka, hiljada). */
export function brojRijecima(n: number, fem = false): string {
  const num = Math.round(Math.abs(n));
  if (num === 0) return 'nula';
  if (num > 999_999_999) return String(n);

  const dijelovi: string[] = [];
  const milioni = Math.floor(num / 1_000_000);
  const hiljade = Math.floor((num % 1_000_000) / 1000);
  const ostatak = num % 1000;

  if (milioni > 0) {
    const zadnja = milioni % 10;
    const dvije = milioni % 100;
    const imenica =
      dvije >= 11 && dvije <= 14 ? 'miliona' : zadnja === 1 ? 'milion' : zadnja >= 2 && zadnja <= 4 ? 'miliona' : 'miliona';
    dijelovi.push(`${do999(milioni, false)} ${imenica}`);
  }

  if (hiljade > 0) {
    const zadnja = hiljade % 10;
    const dvije = hiljade % 100;
    const imenica =
      dvije >= 11 && dvije <= 14 ? 'hiljada' : zadnja === 1 ? 'hiljada' : zadnja >= 2 && zadnja <= 4 ? 'hiljade' : 'hiljada';
    // 1000 se prirodnije kaže "hiljadu"
    dijelovi.push(hiljade === 1 ? 'hiljadu' : `${do999(hiljade, true)} ${imenica}`);
  }

  if (ostatak > 0) dijelovi.push(do999(ostatak, fem && hiljade === 0 && milioni === 0));

  return dijelovi.join(' ').replace(/\s+/g, ' ').trim();
}

/** Cijena riječima: 85 → "osamdeset pet maraka"; 1234 → "hiljadu dvjesto trideset četiri marke". */
export function cijenaRijecima(cijena: number | null | undefined): string {
  if (cijena === null || cijena === undefined || !Number.isFinite(cijena)) return 'cijena nije poznata';
  if (cijena === 0) return 'bez cijene';

  const cijeli = Math.floor(cijena);
  const feninga = Math.round((cijena - cijeli) * 100);

  const zadnja = cijeli % 10;
  const dvije = cijeli % 100;
  const maraka =
    dvije >= 11 && dvije <= 14 ? 'maraka' : zadnja === 1 ? 'marka' : zadnja >= 2 && zadnja <= 4 ? 'marke' : 'maraka';

  // cijeli broj marki izgovaramo u ženskom rodu: "dvadeset jedna marka"
  let out = `${brojRijecima(cijeli, true)} ${maraka}`;
  if (feninga > 0) out += ` i ${brojRijecima(feninga, false)} feninga`;
  return out;
}

/** Dimenzije riječima: "153x40" → "sto pedeset tri puta četrdeset". */
export function dimenzijeRijecima(tekst: string): string {
  return tekst.replace(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/g, (_m, a: string, b: string) => {
    return `${brojRijecima(Number(a))} puta ${brojRijecima(Number(b))}`;
  });
}
