/**
 * TEST TAČNOG TRANSKRIPTA — TTS izgovori bosanske rečenice, pa ih STT prepiše
 * i uporedi. Provjerava da transkript nije "upropašten" kao kod Gemini Live.
 *
 * Pokretanje: bash scripts/test-transcript.sh
 */

import { loadConfig } from '../config/index.ts';
import { transcribeAccurate } from '../gemini/stt.ts';
import { GeminiLiveSession } from '../gemini/live.ts';

const cfg = loadConfig();

const RECENICE = [
  'Recite mi malo detalja o toj komodi.',
  'Možda imate trake za trčanje?',
  'Zanima me cijena i dostupnost noćnog ormarića.',
  'Traveller, koliko košta?',
  'Hoću da naručim dvije komode u bijeloj boji.',
  'Ne znam poštanski broj, ali znam da je grad Sarajevo.',
];

/** Izgovori rečenicu preko Gemini TTS-a (isti glas kao u pozivu). */
async function izgovori(text: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve) => {
    const done = () => resolve();
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: 'gemini-2.5-flash-native-audio-latest',
      voice: cfg.gemini.voice,
      temperature: 0.5,
      systemPrompt: 'Čitaj tačno ono što ti se kaže, jasno.',
      inputTranscription: false,
      outputTranscription: false,
      tools: [],
      outputSampleRate: 24000,
      thinkingBudget: 0,
      callbacks: {
        onAudio: (pcm) => chunks.push(Buffer.from(pcm)),
        onClose: done,
        onError: done,
      },
    })
      .then((s) => s.sendText(`Pročitaj: ${text}`))
      .catch(done);
    setTimeout(done, 12000);
  });
  return Buffer.concat(chunks);
}

let tacnih = 0;
for (const recenica of RECENICE) {
  const pcm24 = await izgovori(recenica);
  if (!pcm24.length) {
    console.log(`✗ nema zvuka za: ${recenica}`);
    continue;
  }
  // Kao u telefonu: 24k -> 8k (prosjek 3 uzorka) -> 16k (linearno)
  const pcm8: number[] = [];
  for (let i = 0; i + 2 < pcm24.length / 2; i += 3) {
    const a = pcm24.readInt16LE(i * 2);
    const b = pcm24.readInt16LE((i + 1) * 2);
    const c = pcm24.readInt16LE((i + 2) * 2);
    pcm8.push((a + b + c) / 3);
  }
  const pcm16: number[] = [];
  for (let i = 0; i < pcm8.length - 1; i++) {
    pcm16.push(pcm8[i], (pcm8[i] + pcm8[i + 1]) / 2);
  }
  const buf = Buffer.alloc(pcm16.length * 2);
  pcm16.forEach((v, i) => buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2));

  const text = await transcribeAccurate(cfg.gemini.apiKey, cfg.gemini.textModel, buf, 16000);
  const ok = !!text && text.toLowerCase().replace(/[^a-zčćšžđ ]/g, '').split(/\s+/).filter((w) => w.length > 3).some((w) => recenica.toLowerCase().includes(w.slice(0, 5)));
  if (ok) tacnih++;
  console.log(`\n${ok ? '✓' : '✗'} rečeno : ${recenica}`);
  console.log(`  prepis : ${text ?? '(ništa)'}`);
}
console.log(`\nTačno prepoznato: ${tacnih}/${RECENICE.length}`);
