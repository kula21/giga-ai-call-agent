/**
 * PROBE LIVE — provjerava radi li Gemini Live model uopšte.
 *
 * Pokretanje: node --no-warnings gateway/src/cli/probe-live.ts
 *
 * Ispisuje: je li sesija otvorena, koliko je poruka stiglo, koliko audio bajtova,
 * je li model progovorio i kojim razlogom je sesija zatvorena. Koristi se kad
 * poziv nema zvuka, da se razlikuje problem modela od problema telefonije.
 */
import { loadConfig } from '../config/index.ts';

const cfg = loadConfig();

const { GeminiLiveSession } = await import('../gemini/live.ts');

let poruke = 0;
let bajtova = 0;
let transkript = '';
let otvorena = false;
let zatvorena = '';

const sesija = await GeminiLiveSession.connect({
  apiKey: cfg.gemini.apiKey,
  model: cfg.gemini.model,
  voice: cfg.gemini.voice,
  languageCode: cfg.gemini.languageCode,
  systemPrompt: 'Ti si sekretarica. Javi se kratko: "Dobar dan, izvolite."',
  inputTranscription: true,
  outputTranscription: true,
  vadSilenceMs: 220,
  thinkingBudget: 0,
  tools: [],
  outputSampleRate: 24000,
  callbacks: {
    onOpen: () => {
      otvorena = true;
      console.log('  sesija otvorena');
    },
    onAudio: (pcm) => {
      bajtova += pcm.length;
      poruke++;
    },
    onOutputTranscript: (t) => {
      transkript += t;
    },
    onError: (e) => console.log('  GREŠKA:', e.message),
    onClose: (r) => {
      zatvorena = r;
    },
  },
});

// Pošalji kratku tišinu da model dobije "audio" i progovori (kao u pozivu).
const tisina = Buffer.alloc(16000 * 2); // 1 s PCM16 16 kHz
sesija.sendAudio(tisina);

for (let i = 0; i < 40 && bajtova === 0; i++) await new Promise((r) => setTimeout(r, 250));

console.log('\n════ PROBE LIVE ════');
console.log('  model:        ', cfg.gemini.model);
console.log('  sesija:       ', otvorena ? 'otvorena' : 'NIJE otvorena', zatvorena ? `(zatvorena: ${zatvorena})` : '');
console.log('  audio bajtova:', bajtova, bajtova > 0 ? '✓ model govori' : '✗ model ne daje zvuk');
console.log('  transkript:   ', transkript.trim() ? `"${transkript.trim().slice(0, 80)}"` : '(prazan)');

sesija.close?.();
process.exit(bajtova > 0 ? 0 : 1);
