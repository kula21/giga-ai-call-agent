/**
 * Početna pravila za AI asistenticu (samo namještaj, Giga.ba).
 *
 * Pokretanje:
 *   wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/seed-rules.sh"
 *
 * Idempotentno: ako pravilo sa istim nazivom postoji, tekst se osvježi.
 * Administrator ih kasnije mijenja u dashboardu (Pravila).
 */

import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { generateTriggers } from '../gemini/ruleTriggers.ts';
import { logger } from '../util/logger.ts';

const log = logger('seed-rules');

interface SeedRule {
  title: string;
  triggers: string;
  answer: string;
  priority: number;
}

const RULES: SeedRule[] = [
  {
    title: 'Nemamo poslovnicu (salon)',
    // okidače generiše AI (vidi main) — čovjek ih ne piše
    triggers: '',
    answer:
      'Poštovani, nemamo salon — prodaja ide preko web shopa uz dostavu. Zbog toga Vam sve detalje ' +
      '(dimenzije, materijal, boju) šaljemo u poruci, a proizvode dostavljamo kurirskom službom na Vašu adresu. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 10,
  },
  {
    title: 'Zahvala na lijepim riječima',
    triggers: '',
    answer:
      'Poštovani, hvala Vam na lijepim riječima — mnogo nam znače. Ako Vam zatreba još nešto iz naše ponude, tu smo. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 5,
  },
];

async function main(): Promise<void> {
  const cfg = loadConfig();
  const store = new Store(cfg.dbPath);
  const existing = store.listRules(false);

  for (const rule of RULES) {
    if (!rule.triggers && cfg.gemini.apiKey) {
      rule.triggers = await generateTriggers({ title: rule.title, answer: rule.answer }, cfg.gemini.apiKey);
    }
    const found = existing.find((r) => r.title === rule.title);
    if (found) {
      store.updateRule(found.id, rule);
      log.info(`Osvježeno pravilo #${found.id}: ${rule.title}`);
    } else {
      const created = store.createRule(rule);
      log.info(`Dodano pravilo #${created.id}: ${rule.title}`);
    }
  }

  const all = store.listRules(false);
  log.info(`Ukupno pravila: ${all.length} (uključenih: ${all.filter((r) => r.enabled).length})`);
  store.close();
}

await main();
