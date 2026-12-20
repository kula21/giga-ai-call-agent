/**
 * TEST PREKIDANJA — kupac prekine asistenticu dok čita spisak proizvoda.
 *
 * Provjerava DA LI ASISTENTICA UĆUTI BEZ GEMINI-JEVOG SIGNALA: lokalna provjera
 * nivoa govora mora isprazniti red odlaznog audija čim kupac progovori.
 *
 * Pokretanje: bash scripts/test-bargein.sh
 */
import { CallSession } from '../calls/CallSession.ts';
import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';

const cfg = loadConfig();
const store = new Store(cfg.dbPath);

// Najmanja moguća sesija: bez ARI-ja i bez Gemini-ja — testiramo samo audio put.
const sesija = new CallSession({
  id: 'bargein-test',
  channel: {} as never,
  ari: {} as never,
  cfg,
  settings: () => ({}) as never,
  store,
  rtpPort: 0,
});

const s = sesija as unknown as {
  phase: string;
  outQueue: Buffer;
  onRtpAudio: (p: Buffer) => void;
  prekida: number;
};

/** µ-law buf od PCM16 uzorka. */
function ualaw(uzorak: number): number {
  const BIAS = 0x84;
  const KLIP = 32635;
  let p = Math.max(-KLIP, Math.min(KLIP, uzorak));
  const znak = p < 0 ? 0x80 : 0;
  if (p < 0) p = -p;
  p += BIAS;
  let eksp = 7;
  for (let mask = 0x4000; (p & mask) === 0 && eksp > 0; mask >>= 1) eksp--;
  const mantisa = (p >> (eksp + 3)) & 0x0f;
  return ~(znak | (eksp << 4) | mantisa) & 0xff;
}

function frejm(amplituda: number): Buffer {
  const b = Buffer.alloc(160);
  for (let i = 0; i < 160; i++) {
    const u = Math.round(amplituda * Math.sin((2 * Math.PI * 440 * i * 20) / 8000));
    b[i] = ualaw(u);
  }
  return b;
}

// Asistentica "govori": 4 sekunde audija u redu.
s.phase = 'speaking';
s.outQueue = Buffer.alloc(cfg.audio.sipRate * 4);
const prije = s.outQueue.length;

// Kupac počinje govoriti: 12 frejmova × 20 ms = 240 ms (prag je 180 ms).
// Frejmovi moraju dolaziti u realnom vremenu — u pozivu stižu svakih 20 ms.
for (let i = 0; i < 12; i++) {
  s.onRtpAudio(frejm(12000));
  await new Promise((r) => setTimeout(r, 20));
}

const poslije = s.outQueue.length;

console.log('════ TEST PREKIDANJA ════');
console.log(`  red prije prekida:   ${prije} B (4,0 s)`);
console.log(`  red poslije prekida: ${poslije} B`);
console.log(`  prekida zabilježeno: ${s.prekida}`);

// Dozvoljeno je da ostane do ~40 ms (mekano gašenje), ali ni sekunda.
if (poslije <= 400 && s.prekida === 1) {
  console.log('  ✓ asistentica je ućutala čim je kupac progovorio');
  process.exit(0);
}
console.log('  ✗ asistentica NASTAVLJA govoriti preko kupca — ne puštaj u rad');
process.exit(1);
