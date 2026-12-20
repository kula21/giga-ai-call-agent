import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';

const store = new Store('/home/afank/giga-data/giga-voice.db');
const sve = store.katalogPretraga(
  ['ormar', 'stolica', 'sto', 'krevet', 'polica', 'komoda', 'ogledalo', 'tepih', 'lampa', 'jelka', 'madrac', 'cipelar', 'klupa', 'fotelja', 'kancelarij', 'trpezarij', 'gaming', 'basta', 'kupatilo', 'set'],
  400,
) as Array<{ title: string; handle: string; price: number | null; available: number }>;

const uzorak = sve.filter((_, i) => i % 11 === 0).slice(0, 60);
let pogodak = 0;
const promasaji: string[] = [];
for (const p of uzorak) {
  const rijeci = p.title.split(/\s+/).filter((w) => w.length >= 4);
  const upit = rijeci.slice(0, 2).join(' ') || rijeci[0] || p.title;
  const res = (await executeTool('pretrazi_proizvode', { upit, limit: 6 }, {
    store,
    callId: `cov-${p.handle}`,
    lastUserText: upit,
    countToolCall: () => {},
    onTransferRequested: () => {},
  })) as { proizvodi?: Array<{ naziv: string }> };
  const naslovi = (res.proizvodi ?? []).map((x) => x.naziv.toUpperCase());
  if (naslovi.includes(p.title.toUpperCase())) pogodak++;
  else promasaji.push(`${upit} → ${p.title}`);
}
console.log(`POGODAK ${pogodak}/${uzorak.length}`);
for (const x of promasaji.slice(0, 15)) console.log('  X ' + x);
