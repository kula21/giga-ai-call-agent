/**
 * Provjera da naša slova (č/ć/š/ž/đ) prolaze cijeli put bez ijedne promjene:
 *   API -> SQLite -> prompt za AI
 *
 * Pokretanje: bash scripts/test-encoding.sh
 * Vraća exit code 1 ako se ijedan znak promijeni.
 */

const API = process.env.GATEWAY_URL ?? 'http://127.0.0.1:4001';

const ANSWER =
  'Č ć Č Ć Š š Ž ž Đ đ — čačkalica, ćevap, šljiva, žaba, đak, ' +
  'ČAČKALICA, ĆEVAP, ŠLJIVA, ŽABA, ĐAK. „navodnici“ i – crtica.';
const TITLE = 'Test slova ČĆŠŽĐ';

async function main(): Promise<void> {
  const created = (await (
    await fetch(`${API}/api/rules`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ title: TITLE, answer: ANSWER, triggers: 'test-slova' }),
    })
  ).json()) as { ok: boolean; rule?: { id: number }; error?: string };

  if (!created.ok || !created.rule) {
    console.error(`GRESKA: pravilo nije napravljeno: ${created.error}`);
    process.exitCode = 1;
    return;
  }

  const id = created.rule.id;
  const list = (await (await fetch(`${API}/api/rules`)).json()) as {
    rules: Array<{ id: number; title: string; answer: string }>;
  };
  const back = list.rules.find((r) => r.id === id);
  if (!back) {
    console.error('GRESKA: pravilo nije nadjeno u bazi.');
    process.exitCode = 1;
    return;
  }

  const checks: Array<[string, boolean]> = [
    ['tekst identican (c/c/s/z/dj, velika i mala)', back.answer === ANSWER],
    ['naslov identican', back.title === TITLE],
    ['nema pokvarenih znakova (U+FFFD)', !back.answer.includes('\uFFFD')],
  ];

  const { buildRulesBlock } = await import('../gemini/rules.ts');
  const block = buildRulesBlock([
    { ...back, triggers: '', priority: 0, enabled: 1, created_at: '', updated_at: '' },
  ]);
  checks.push(['prompt sadrzi "cackalica"', block.includes('čačkalica')]);
  checks.push(['prompt sadrzi "CACKALICA"', block.includes('ČAČKALICA')]);
  checks.push(['prompt sadrzi "DJAK"', block.includes('ĐAK')]);
  checks.push(['prompt sadrzi "cevap"', block.includes('ćevap')]);

  for (const [name, ok] of checks) console.log(`${ok ? 'OK  ' : 'FAIL'}  ${name}`);
  console.log(`\nPoslano: ${ANSWER}\nVraceno: ${back.answer}`);

  await fetch(`${API}/api/rules/${id}`, { method: 'DELETE' });

  const failed = checks.filter(([, ok]) => !ok).length;
  if (failed > 0) {
    console.error(`\n${failed} provjera nije proslo - nasa slova se mijenjaju!`);
    process.exitCode = 1;
  } else {
    console.log('\nSve provjere prosle: nasa slova se ne mijenjaju nigdje na putu.');
  }
}

await main();
