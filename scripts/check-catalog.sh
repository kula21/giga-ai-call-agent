#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"

DB="${DB_PATH:-}"
if [ -z "$DB" ]; then
  DB="$(grep -E '^DB_PATH=' "$PROJ/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
fi
[ -n "$DB" ] || DB="$HOME/giga-data/giga-voice.db"

echo "════════ PROVJERA BAZE I KATALOGA ════════"
echo "  .env DB_PATH : ${DB}"
echo "  postoji      : $([ -f "$DB" ] && echo DA || echo NE)"
if [ ! -f "$DB" ]; then
  echo "  → baza ne postoji. Pokreni: bash scripts/gateway-start.sh"
  exit 1
fi
echo "  velicina     : $(du -h "$DB" | cut -f1)"
echo

node --no-warnings -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(process.argv[1],{readOnly:true});
const q=(s,...a)=>{try{return db.prepare(s).get(...a)}catch(e){return {e:e.message}}};
const ukupno=q('SELECT COUNT(*) c FROM products');
const dostupno=q('SELECT COUNT(*) c FROM products WHERE available=1');
const kvist=q(\"SELECT COUNT(*) c FROM products WHERE upper(title) LIKE '%KVIST%'\");
const medic=q(\"SELECT COUNT(*) c FROM products WHERE upper(title) LIKE '%MEDIC%'\");
const pravila=q('SELECT COUNT(*) c FROM ai_rules WHERE enabled=1');
const poziva=q('SELECT COUNT(*) c FROM calls');
const narudzbi=q('SELECT COUNT(*) c FROM orders');
const sync=q('SELECT status,products,finished_at FROM catalog_sync ORDER BY id DESC LIMIT 1');
console.log('  proizvoda    : ' + (ukupno.c ?? 'GRESKA: ' + ukupno.e));
console.log('  dostupnih    : ' + (dostupno.c ?? '-'));
console.log('  KVIST        : ' + (kvist.c ?? '-') + '  (mora biti 4)');
console.log('  MEDIC        : ' + (medic.c ?? '-'));
console.log('  pravila      : ' + (pravila.c ?? '-') + '  (mora biti 14)');
console.log('  poziva       : ' + (poziva.c ?? '-'));
console.log('  narudzbi     : ' + (narudzbi.c ?? '-'));
if (sync && !sync.e) console.log('  zadnji sync  : ' + sync.status + ' / ' + sync.products + ' proizvoda / ' + (sync.finished_at||'-'));
if (ukupno.c < 100) console.log('\n  >>> KATALOG JE PRAZAN ILI NEPOTPUN: bash scripts/sync-catalog.sh');
if (kvist.c === 0 && ukupno.c > 100) console.log('\n  >>> KATALOG JE OD POGREŠNOG IZVORA (nema KVIST) — provjeri GIGA_BASE_URL u .env');
if (pravila.c < 14) console.log('  >>> NEDOSTAJU PRAVILA: bash scripts/seed-rules.sh + seed-sales-rules.ts + seed-delivery-rule.ts');
" "$DB" 2>&1 | grep -v "INFO\|WARN"

echo
echo "════════ MODEL I PROMPT ════════"
STATUS="$(curl -s --max-time 3 http://127.0.0.1:4001/api/status 2>/dev/null)"
if [ -z "$STATUS" ]; then
  echo "  gateway ne odgovara na 4001 — pokreni: bash scripts/gateway-start.sh"
else
  echo "$STATUS" | grep -o '"model":"[^"]*"' | head -1
  echo "$STATUS" | grep -o '"echoMode":[a-z]*' | head -1
  echo "$STATUS" | grep -o '"configured":[a-z]*' | head -1
  curl -s --max-time 3 http://127.0.0.1:4001/api/config 2>/dev/null | grep -o '"promptVersion":"[^"]*"' | head -1
fi

echo
echo "════════ TEKSTUALNI MODEL (za razumijevanje govora) ════════"
cd "$PROJ"
node --no-warnings --env-file-if-exists=.env -e "
Promise.all([import('./gateway/src/gemini/model.ts'), import('./gateway/src/config/index.ts')]).then(async ([M,C])=>{
  const cfg=C.loadConfig();
  const m=await M.modelZaTekst(cfg.gemini.apiKey, cfg.gemini.textModel);
  console.log('  trazeni : ' + cfg.gemini.textModel);
  console.log('  radi    : ' + (m || 'NIJEDAN — razumijevanje govora ne radi!'));
  if (m && m !== cfg.gemini.textModel) console.log('  >>> upisi u .env: GEMINI_TEXT_MODEL=' + m);
});
" 2>&1 | grep -v "INFO\|WARN"

echo
echo "════════ PRETRAGA (KVIST) ════════"
cd "$PROJ"
node --no-warnings --env-file-if-exists=.env -e "
import('./gateway/src/gemini/tools.ts').then(async (m)=>{
  const {Store}=await import('./gateway/src/store/db.ts');
  const dbPath=process.argv[1];
  const store=new Store(dbPath);
  const c={store,callId:'check-kvist',lastUserText:'kvist',countToolCall:()=>{},onTransferRequested:()=>{}};
  const r=await m.executeTool('pretrazi_proizvode',{upit:'kvist',limit:4},c);
  console.log('  upit  : \"' + r.upit + '\"');
  console.log('  nadeno: ' + r.pronadeno);
  for (const p of (r.proizvodi||[]).slice(0,4)) console.log('   - ' + p.naziv + '  ' + p.cijena);
  if (!r.pronadeno) console.log('  >>> pretraga ne vraca nista — baza/katalog nije u redu');
});
" "$DB" 2>&1 | grep -v "INFO\|WARN"
