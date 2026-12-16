/**
 * ASR TEST — "da li model razumije nazive artikala kroz telefonski zvuk".
 *
 * Put: Gemini izgovori rečenicu (24 kHz) -> spusti na 8 kHz (telefon) ->
 *      podigni na 16 kHz (staro: linearno / novo: FIR) -> model transkribuje.
 *
 * Transkripcija ide preko običnog generateContent poziva (deterministički), a ne
 * preko Live VAD-a, da mjerenje bude ponovljivo.
 *
 * Pokretanje: bash scripts/test-asr.sh
 */

import { GoogleGenAI } from '@google/genai';
import { loadConfig } from '../config/index.ts';
import { GeminiLiveSession } from '../gemini/live.ts';
import { PcmResampler } from '../audio/resampler.ts';

const cfg = loadConfig();
const ai = new GoogleGenAI({ apiKey: cfg.gemini.apiKey });
const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';

const SENTENCE =
  'Dobar dan, zanima me pulsar ormaric komoda bijela sto pedeset tri, ' +
  'i imate li giga line trpezarijski sto, i koliko kosta dostava?';

const KEY_WORDS = ['pulsar', 'ormaric', 'komoda', 'bijela', 'giga', 'line', 'trpezarijski', 'sto', 'dostava'];

async function speak(text: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve) => {
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: 'gemini-3.1-flash-live-preview',
      voice: 'Aoede',
      temperature: 0.1,
      systemPrompt:
        'Ti si osoba koja čita rečenicu naglas. Pročitaj TAČNO ono što ti se kaže i NIŠTA više. ' +
        'Bez uvoda, bez objašnjenja.',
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
      .then((s) => s.sendText(`Pročitaj naglas: ${text}`))
      .catch(() => resolve());
    setTimeout(resolve, 12000);
  });
  return Buffer.concat(chunks);
}

/** 24k -> 8k (telefon) -> 16k (ulaz modela): 'staro' = linearno, 'novo' = FIR. */
function toModelInput(pcm24: Buffer, mode: 'staro' | 'novo'): Buffer {
  const down = new PcmResampler(24000, 8000).process(pcm24);
  if (mode === 'novo') return new PcmResampler(8000, 16000).process(down);

  const n = down.length / 2;
  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const cur = down.readInt16LE(i * 2);
    const next = i + 1 < n ? down.readInt16LE((i + 1) * 2) : cur;
    out.writeInt16LE(Math.round((cur + next) / 2), i * 4);
    out.writeInt16LE(next, i * 4 + 2);
  }
  return out;
}

/** PCM16 -> WAV (da model dobije standardan format). */
function toWav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function transcribe(pcm16: Buffer): Promise<string> {
  const res = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { text: 'Transkribuj ovaj telefonski snimak na bosanskom. Vrati samo transkript, bez objašnjenja.' },
          { inlineData: { mimeType: 'audio/wav', data: toWav(pcm16, 16000).toString('base64') } },
        ],
      },
    ],
  });
  return (res.text ?? '').trim();
}

function score(heard: string): string {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[čć]/g, 'c')
      .replace(/š/g, 's')
      .replace(/ž/g, 'z')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const hyp = norm(heard);
  const hit = KEY_WORDS.filter((w) => hyp.includes(w)).length;
  return `${hit}/${KEY_WORDS.length} ključnih naziva`;
}

function rms(pcm: Buffer): number {
  let s = 0;
  const n = pcm.length / 2;
  for (let i = 0; i < n; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    s += v * v;
  }
  return Math.sqrt(s / Math.max(n, 1));
}

const audio24 = await speak(SENTENCE);
if (audio24.length < 48000) {
  console.error('TTS nije vratio dovoljno zvuka.');
  process.exit(1);
}
console.log(`Snimljen govor: ${(audio24.length / 2 / 24000).toFixed(2)} s`);
console.log(`Rečeno: ${SENTENCE}\n`);

const results: Array<{ mode: string; heard: string; score: string; rms: string }> = [];
for (const mode of ['staro', 'novo'] as const) {
  const input = toModelInput(audio24, mode);
  const heard = await transcribe(input);
  results.push({ mode, heard, score: score(heard), rms: rms(input).toFixed(4) });
  console.log(`${mode.toUpperCase()} (RMS ${rms(input).toFixed(4)}):`);
  console.log(`   "${heard}"`);
  console.log(`   ${score(heard)}\n`);
}

const [oldR, newR] = results;
const oldHit = Number(oldR.score.split('/')[0]);
const newHit = Number(newR.score.split('/')[0]);
console.log('────────────────────────────────────────');
console.log(`STARO: ${oldHit}/${KEY_WORDS.length}   NOVO: ${newHit}/${KEY_WORDS.length}`);
if (newHit > oldHit) console.log('✅ Novi put prepoznaje VIŠE naziva.');
else if (newHit === oldHit) console.log('➖ Isto prepoznavanje (novi put ne škodi).');
else console.log('⚠ Novi put prepoznaje manje — pogledaj transkripte.');
process.exit(0);
