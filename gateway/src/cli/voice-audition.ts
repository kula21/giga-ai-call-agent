/**
 * AUDICIJA GLASOVA — istu bosansku rečenicu izgovori svaki dostupni glas Gemini Live.
 * Snimke idu u .runtime/voices/*.wav — poslušaj i izaberi u Postavkama (polje Glas).
 *
 * Pokretanje: bash scripts/voice-audition.sh
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config/index.ts';
import { pcm16WavHeader } from '../audio/wav.ts';
import { GeminiLiveSession } from '../gemini/live.ts';

const cfg = loadConfig();
const VOICES = ['Aoede', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];
const TEXT =
  'Dobar dan, dobili ste Giga.ba. Pulsar komoda bijela sto pedeset tri puta četrdeset košta osamdeset pet maraka. ' +
  'Dostava do trideset kila je petnaest maraka.';

const dir = join('.runtime', 'voices');
mkdirSync(dir, { recursive: true });

for (const voice of VOICES) {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve) => {
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: 'gemini-2.5-flash-native-audio-latest',
      voice,
      temperature: 0.7,
      systemPrompt: 'Čitaj tačno ono što ti se kaže, jasno i prirodnim tempom.',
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
      .then((s) => s.sendText(`Pročitaj: ${TEXT}`))
      .catch(() => resolve());
    setTimeout(resolve, 14000);
  });

  const pcm = Buffer.concat(chunks);
  if (pcm.length < 8000) {
    console.log(`${voice.padEnd(8)} - nije vratio zvuk`);
    continue;
  }
  const path = join(dir, `${voice}.wav`);
  writeFileSync(path, Buffer.concat([pcm16WavHeader(pcm.length, 24000), pcm]));
  console.log(`${voice.padEnd(8)} - ${(pcm.length / 2 / 24000).toFixed(1)} s -> ${path}`);
}

console.log('\nPoslušaj fajlove u .runtime/voices/ i izaberi glas u Postavkama (polje Glas).');
