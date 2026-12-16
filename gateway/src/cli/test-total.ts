/**
 * TEST UKUPNE CIJENE — model mora pozvati alat izracunaj_ukupno i prenijeti
 * NJEGOV iznos, sa popustom. Ovo je regresija na grešku iz stvarnog poziva
 * (rekao "124 marke sa popustom", a tačno je 118,50).
 *
 * Pokretanje: bash scripts/test-total.sh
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

const TOOL_CTX = {
  store,
  callId: 'test-total',
  onTransferRequested: () => {},
  countToolCall: () => {},
};

const PITANJA = [
  'Trebam jednu NOMAD sklopivu stolicu za kampovanje i dvije SPECTRA noćne ormariće sa tri ladice u bijeloj boji. Koliko je ukupna cijena, sa popustom?',
];

let session: GeminiLiveSession | null = null;
const alati: string[] = [];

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
        onTurnComplete: () => setTimeout(fin, 2500),
        onToolCall: async (calls) => {
          const responses = [];
          for (const call of calls) {
            alati.push(call.name);
            const result = await executeTool(call.name, call.args, TOOL_CTX as never);
            responses.push({ id: call.id, name: call.name, response: { result } });
            if (call.name === 'izracunaj_ukupno') {
              console.log(`   [alat] ${call.name} -> ukupno ${result.ukupno_km} KM (popust ${result.popust_ukupno_km})`);
            } else {
              console.log(`   [alat] ${call.name}`);
            }
          }
          session?.sendToolResponse(responses);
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
    setTimeout(fin, 30000);
  });
}

for (const p of PITANJA) {
  console.log(`\nKUPAC: ${p}`);
  const odgovor = await ask(p);
  console.log(`AI   : ${odgovor}`);

  const koristioAlat = alati.includes('izracunaj_ukupno');
  const tacanIznos = /118[.,]5|sto osamnaest maraka i pedeset/.test(odgovor);
  const pogresanIznos = /124|119|sto devetnaest|sto dvadeset (i )?četiri/.test(odgovor);
  console.log(
    `\n${koristioAlat && tacanIznos && !pogresanIznos ? '✓ PROŠLO' : '✗ PALO'}` +
      ` | alat za obračun: ${koristioAlat ? 'da' : 'NE'}` +
      ` | tačan iznos (118,50): ${tacanIznos ? 'da' : 'NE'}` +
      ` | pogrešan iznos: ${pogresanIznos ? 'DA' : 'ne'}`,
  );
}

store.close();
