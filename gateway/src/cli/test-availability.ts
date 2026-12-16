/**
 * TEST PONAŠANJA SA ALATIMA — model stvarno poziva katalog i provjerava dostupnost.
 *
 * Provjerava:
 *   1. Dostupan proizvod -> navede cijenu i da je dostupan
 *   2. NEDOSTUPAN proizvod -> kaže "nemamo na stanju", ne nudi ga kao opciju
 *   3. Nepostojeći proizvod -> kaže "nemamo u ponudi", ne izmišlja
 *
 * Pokretanje: bash scripts/test-availability.sh
 */

import { loadConfig } from '../config/index.ts';
import { DEFAULT_ASSISTANT } from '../config/defaults.ts';
import { Store } from '../store/db.ts';
import { buildRulesBlock } from '../gemini/rules.ts';
import { executeTool, TOOL_DECLARATIONS } from '../gemini/tools.ts';
import { GeminiLiveSession } from '../gemini/live.ts';

const cfg = loadConfig();
const store = new Store(cfg.dbPath);

const SYSTEM = `${DEFAULT_ASSISTANT.systemPrompt}
${buildRulesBlock(store.listRules(true))}
Kompanija: Giga.ba. Razgovor je telefonski: kratki odgovori.`;

async function ask(question: string): Promise<string> {
  return await new Promise<string>((resolve) => {
    let out = '';
    let done = false;
    const fin = () => {
      if (!done) {
        done = true;
        resolve(out.trim() || '(bez odgovora)');
      }
    };
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: DEFAULT_ASSISTANT.model,
      voice: 'Aoede',
      temperature: 0.7,
      systemPrompt: SYSTEM,
      inputTranscription: false,
      outputTranscription: true,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      outputSampleRate: 24000,
      thinkingBudget: 0,
      callbacks: {
        onAudio: () => {},
        onOutputTranscript: (t) => {
          out += t;
        },
        onTurnComplete: () => setTimeout(fin, 600),
        onToolCall: async (calls) => {
          try {
            const responses = [];
            for (const call of calls) {
              const result = await executeTool(call.name, call.args, TOOL_CTX);
              responses.push({ id: call.id, name: call.name, response: { result } });
              console.log(`   [alat] ${call.name}(${JSON.stringify(call.args)}) -> pronadeno: ${r_of(result)}`);
            }
            session?.sendToolResponse(responses);
          } catch (e) {
            console.error('   [alat] greška:', (e as Error).message);
          }
        },
        onClose: fin,
        onError: fin,
      },
    })
      .then((s) => {
        session = s;
        s.sendText(question);
      })
      .catch(fin);
    setTimeout(fin, 25000);
  });
}

let session: GeminiLiveSession | null = null;

const TOOL_CTX = {
  store,
  callId: 'test-dostupnost',
  onTransferRequested: () => {},
  countToolCall: () => {},
};

const r_of = (r: Record<string, unknown>) => String(r.pronadeno ?? r.naziv ?? '?');

const QUESTIONS = [
  'Dobar dan, imate li NARA komoda osamdeset puta sedamdeset osam?',
  'Imate li pulsar ormaric komoda bijeli?',
  'Imate li tepih od vune plavi?',
];

for (const q of QUESTIONS) {
  console.log(`\nKUPAC: ${q}`);
  console.log(`AI:    ${await ask(q)}`);
}

store.close();
process.exit(0);
