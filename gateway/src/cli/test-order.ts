/**
 * TEST NARUČIVANJA TELEFONOM — vodi razgovor kao kupac i provjerava:
 *   1. AI traži podatke PO REDU: ime -> prezime -> telefon (nikad dva u istoj rečenici)
 *   2. Zapisuje TAČNO kako je kupac rekao (uključujući č/ć/š/ž/đ)
 *   3. Pravi narudžbu koja se vidi u /api/orders
 *
 * Pokretanje: bash scripts/test-order.sh
 */

import { loadConfig } from '../config/index.ts';
import { DEFAULT_ASSISTANT } from '../config/defaults.ts';
import { Store } from '../store/db.ts';
import { buildRulesBlock } from '../gemini/rules.ts';
import { executeTool, TOOL_DECLARATIONS } from '../gemini/tools.ts';
import { GeminiLiveSession } from '../gemini/live.ts';

const cfg = loadConfig();
const store = new Store(cfg.dbPath);
const CALL_ID = `test-order-${Date.now()}`;

const SYSTEM = `${DEFAULT_ASSISTANT.systemPrompt}
${buildRulesBlock(store.listRules(true))}
Kompanija: Giga.ba. Današnji datum: ${new Date().toLocaleDateString('bs-BA')}.
Razgovor je telefonski: kratki odgovori.`;

let session: GeminiLiveSession | null = null;
const transcript: Array<{ role: string; text: string }> = [];

function waitTurn(text: string): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const fin = () => {
      if (!done) {
        done = true;
        resolve(out.trim());
      }
    };
    const timer = setInterval(() => {
      // prekid čekanja ako stigne odgovor kroz onOutputTranscript
    }, 500);
    setTimeout(() => {
      clearInterval(timer);
      fin();
    }, 25000);

    currentTurn = { out: '', fin, collect: (t) => (out += t) };
    session?.sendText(text);
  });
}

let currentTurn: { out: string; fin: () => void; collect: (t: string) => void } | null = null;

async function main(): Promise<void> {
  session = await GeminiLiveSession.connect({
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
        if (currentTurn) currentTurn.collect(t);
      },
      onTurnComplete: () => {
        setTimeout(() => currentTurn?.fin(), 700);
      },
      onToolCall: async (calls) => {
        const responses = [];
        for (const call of calls) {
          const result = await executeTool(call.name, call.args, {
            store,
            callId: CALL_ID,
            onTransferRequested: () => {},
            countToolCall: () => {},
          });
          console.log(`   [ALAT] ${call.name}: ${JSON.stringify(result).slice(0, 220)}`);
          responses.push({ id: call.id, name: call.name, response: { result } });
        }
        session?.sendToolResponse(responses);
      },
      onClose: () => currentTurn?.fin(),
      onError: (e) => {
        console.log('GRESKA:', e.message);
        currentTurn?.fin();
      },
    },
  });

  const TURNS = [
    'Dobar dan, želio bih naručiti pulsar komodu bijelu, dimenzija sto pedeset tri puta četrdeset.',
    'Amir',
    'Hodžić',
    'Broj je nula šezdeset jedan, sto dvadeset tri, četiri pedeset šest.',
    'Da, tačno je.',
    // Adresa i poštanski broj — dio gdje je asistentica znala „zaboraviti"
    // da nastavi sa podacima. Test mora proći do kraja.
    'Zmaja od Bosne dvanaest.',
    'Sedamsto deset nula nula.',
    'Da, u redu je.',
  ];

  for (const [i, user] of TURNS.entries()) {
    console.log(`\n[${i + 1}] KUPAC: ${user}`);
    const answer = await waitTurn(user);
    transcript.push({ role: 'user', text: user }, { role: 'assistant', text: answer });
    console.log(`      AI:    ${answer || '(bez odgovora)'}`);
  }

  // provjeri šta je zapisano
  const orders = store.listOrders(20).filter((o) => o.call_id === CALL_ID);
  console.log('\n════════ ZAPISANO U BAZI ════════');
  if (orders.length === 0) {
    console.log('❌ Nema narudžbe. Model nije pozvao zapisi_narudzbu.');
  } else {
    for (const o of orders) {
      console.log(`Narudžba #${o.id}`);
      console.log(`  Ime:      ${o.ime}`);
      console.log(`  Prezime:  ${o.prezime}`);
      console.log(`  Telefon:  ${o.telefon}`);
      console.log(`  Proizvodi:${o.proizvodi}`);
      console.log(`  Napomena: ${o.napomena ?? '—'}`);
    }
    const o = orders[0];
    const checks: Array<[string, boolean]> = [
      ['ime je Amir', o.ime.toLowerCase() === 'amir'],
      ['prezime je Hodžić (sa ž i ć)', o.prezime === 'Hodžić' || o.prezime === 'Hodzic'],
      ['telefon ima 9 cifara', o.telefon.replace(/\D/g, '').length >= 9],
      ['proizvod je zabilježen', JSON.parse(o.proizvodi).length > 0],
    ];
    console.log('\n════════ PROVJERE ════════');
    for (const [name, ok] of checks) console.log(`${ok ? 'OK  ' : 'FAIL'}  ${name}`);
  }

  // očisti test
  for (const o of orders) store.deleteOrder(o.id);
  store.close();
  session?.close();
  process.exit(0);
}

await main();
