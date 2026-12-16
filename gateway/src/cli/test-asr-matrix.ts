/**
 * MATRICA PREPOZNAVANJA BOSANSKOG — koji model i koji jezički kod najbolje razumiju.
 *
 * Postupak:
 *   1. Gemini izgovori rečenicu sa nazivima i cijenama (kao kupac preko telefona)
 *   2. spusti na 8 kHz (telefon), pa vrati na 16 kHz (kao u pravom pozivu)
 *   3. pusti isto snimak kroz više modela i jezičkih kodova
 *   4. uporedi šta je svaki prepoznao
 *
 * Pokretanje: bash scripts/test-asr-matrix.sh
 */

import { loadConfig } from '../config/index.ts';
import { GeminiLiveSession } from '../gemini/live.ts';
import { PcmResampler } from '../audio/resampler.ts';

const cfg = loadConfig();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Rečenica kakvu kupac stvarno izgovori (nazivi + brojevi + cijena). */
const SENTENCE =
  'Dobar dan, zanima me pulsar ormaric komoda bijela sto pedeset tri puta cetrdeset, ' +
  'i koliko kosta dostava do trideset kila?';

/** Riječi koje MORAJU biti prepoznate da bi razgovor imao smisla. */
const KEY = ['pulsar', 'ormaric', 'komoda', 'bijela', 'dostava', 'trideset', 'kila'];

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[čć]/g, 'c')
    .replace(/š/g, 's')
    .replace(/ž/g, 'z')
    .replace(/đ/g, 'd');
}

/** Snimi govor (24 kHz). */
async function speak(text: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve) => {
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: 'gemini-3.1-flash-live-preview',
      voice: 'Aoede',
      temperature: 0.1,
      systemPrompt:
        'Čitaj naglas tačno ono što ti se kaže, prirodnim tempom, bez uvoda i bez objašnjenja.',
      inputTranscription: false,
      outputTranscription: false,
      tools: [],
      outputSampleRate: 24000,
      thinkingBudget: 0,
      callbacks: {
        onAudio: (pcm) => chunks.push(Buffer.from(pcm)),
        onClose: () => resolve(),
        onError: () => resolve(),
      },
    })
      .then((s) => s.sendText(`Pročitaj: ${text}`))
      .catch(() => resolve());
    setTimeout(resolve, 14000);
  });
  return Buffer.concat(chunks);
}

/** Telefonski put: 24k -> 8k -> 16k. */
function toPhone(input: Buffer): Buffer {
  return new PcmResampler(8000, 16000).process(new PcmResampler(24000, 8000).process(input));
}

/** Pusti audio kroz model i uzmi šta je prepoznao. */
async function transcribe(
  pcm16: Buffer,
  model: string,
  languageCode?: string,
): Promise<string> {
  return await new Promise<string>((resolve) => {
    let heard = '';
    let done = false;
    const fin = (v: string) => {
      if (!done) {
        done = true;
        resolve(v.trim() || '(ništa)');
      }
    };
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model,
      voice: 'Aoede',
      languageCode,
      temperature: 0.1,
      systemPrompt: 'Samo saslušaj kupca.',
      inputTranscription: true,
      outputTranscription: false,
      tools: [],
      outputSampleRate: 24000,
      vadSilenceMs: 400,
      callbacks: {
        onAudio: () => {},
        onInputTranscript: (t) => {
          heard += t;
        },
        onTurnComplete: () => setTimeout(() => fin(heard), 900),
        onClose: (r) => fin(heard || `ZATVORENO: ${r.slice(0, 60)}`),
        onError: (e) => fin(heard || `GRESKA: ${e.message.slice(0, 60)}`),
      },
    })
      .then(async (session) => {
        const frame = 3200; // 100 ms @16k
        for (let i = 0; i < pcm16.length; i += frame) {
          session.sendAudio(pcm16.subarray(i, Math.min(i + frame, pcm16.length)));
          await sleep(75);
        }
        await sleep(4500);
        fin(heard);
      })
      .catch((e) => fin(`CONNECT: ${(e as Error).message.slice(0, 60)}`));
    setTimeout(() => fin(heard), 40000);
  });
}

function score(heard: string): { hits: number; of: number; text: string } {
  const h = norm(heard);
  const hits = KEY.filter((k) => h.includes(k)).length;
  return { hits, of: KEY.length, text: heard };
}

const MODELS = ['gemini-4-live', 'gemini-3.8-live'];
const LANGS: Array<string | undefined> = [undefined];

const audio24 = await speak(SENTENCE);
if (audio24.length < 48000) {
  console.error('TTS nije vratio govor — prekidam.');
  process.exit(1);
}
const phone = toPhone(audio24);
console.log(`Snimak: ${(audio24.length / 2 / 24000).toFixed(2)} s`);
console.log(`Rečeno: ${SENTENCE}\n`);
console.log('model'.padEnd(34), 'jezik'.padEnd(9), 'pogođeno', 'transkript');
console.log('-'.repeat(120));

for (const model of MODELS) {
  for (const lang of LANGS) {
    const heard = await transcribe(phone, model, lang);
    const s = score(heard);
    console.log(
      model.padEnd(34),
      (lang ?? '(auto)').padEnd(9),
      `${s.hits}/${s.of}`.padEnd(9),
      heard.slice(0, 90),
    );
    await sleep(1200);
  }
}
process.exit(0);
