import { loadConfig } from '../config/index.ts';
import { transcribeAccurate } from '../gemini/stt.ts';
import { transcribeAzure } from '../asr/azure.ts';
import { transcribeDeepgram } from '../asr/deepgram.ts';
import { GeminiLiveSession } from '../gemini/live.ts';

const cfg = loadConfig();

const RECENICE = [
  'Recite mi malo detalja o toj komodi.',
  'Možda imate trake za trčanje?',
  'Zanima me cijena i dostupnost noćnog ormarića.',
  'Imate li sobno biciklo?',
  'Imate li KEMET policu?',
  'Hoću da naručim dvije komode u bijeloj boji.',
];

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

function na16k(pcm24: Buffer): Buffer {
  const pcm8: number[] = [];
  for (let i = 0; i + 2 < pcm24.length / 2; i += 3) {
    const a = pcm24.readInt16LE(i * 2);
    const b = pcm24.readInt16LE((i + 1) * 2);
    const c = pcm24.readInt16LE((i + 2) * 2);
    pcm8.push((a + b + c) / 3);
  }
  const pcm16: number[] = [];
  for (let i = 0; i < pcm8.length - 1; i++) {
    pcm16.push(pcm8[i]!, (pcm8[i]! + pcm8[i + 1]!) / 2);
  }
  const buf = Buffer.alloc(pcm16.length * 2);
  pcm16.forEach((v, i) =>
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2),
  );
  return buf;
}

async function main(): Promise<void> {
  const azKey = process.env.AZURE_SPEECH_KEY ?? '';
  const azReg = process.env.AZURE_SPEECH_REGION ?? '';
  const azLang = process.env.AZURE_SPEECH_LANGUAGE ?? 'hr-HR';
  const dgKey = process.env.DEEPGRAM_API_KEY ?? '';
  const dgLang = process.env.DEEPGRAM_LANGUAGE ?? 'hr';

  console.log('ponudjeni motori:', {
    gemini: Boolean(cfg.gemini.apiKey),
    azure: Boolean(azKey && azReg),
    deepgram: Boolean(dgKey),
  });

  const skor = { gemini: 0, azure: 0, deepgram: 0 };

  for (const recenica of RECENICE) {
    const pcm24 = await izgovori(recenica);
    if (!pcm24.length) continue;
    const buf = na16k(pcm24);
    console.log(`\n>>> ${recenica}`);

    const g = await transcribeAccurate(cfg.gemini.apiKey, cfg.gemini.textModel, buf, 16000);
    console.log(`  gemini  : ${g ?? '(ništa)'}`);
    if (g && uporedi(recenica, g)) skor.gemini++;

    if (azKey && azReg) {
      const a = await transcribeAzure(azKey, azReg, azLang, buf, 16000);
      console.log(`  azure   : ${a?.tekst ?? '(ništa)'}  ${a ? a.trajanjeMs + ' ms' : ''}`);
      if (a && uporedi(recenica, a.tekst)) skor.azure++;
    }

    if (dgKey) {
      const d = await transcribeDeepgram(dgKey, dgLang, buf, 16000);
      console.log(`  deepgram: ${d?.tekst ?? '(ništa)'}  ${d ? d.trajanjeMs + ' ms' : ''}`);
      if (d && uporedi(recenica, d.tekst)) skor.deepgram++;
    }
  }

  console.log('\n════ REZULTAT ════');
  console.log(skor);
}

function uporedi(receno: string, prepis: string): boolean {
  const rijeci = receno
    .toLowerCase()
    .replace(/[^a-zčćžšđ ]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  const p = prepis.toLowerCase();
  return rijeci.some((w) => p.includes(w.slice(0, 5)));
}

void main();
