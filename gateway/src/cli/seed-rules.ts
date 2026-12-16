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
    triggers:
      'poslovnica, poslovnicu, salon, salona, prodavnica, prodavnicu, radnja, radnju, adresa, adresu, ' +
      'gdje se nalazite, gdje ste, gdje se moze doci, mozemo li doci, uzivo, izlozbeni prostor, lokacija',
    answer:
      'Poštovani, nemamo salon — prodaja ide preko web shopa uz dostavu. Zbog toga Vam sve detalje ' +
      '(dimenzije, materijal, boju) šaljemo u poruci, a proizvode dostavljamo kurirskom službom na Vašu adresu. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 10,
  },
  {
    title: 'Zahvala na lijepim riječima',
    triggers:
      'hvala, hvala vam, pohvala, zadovoljan sam, zadovoljna sam, sve najbolje, lijepo od vas, super ste, ' +
      'bravo, svaka cast, svaka čast',
    answer:
      'Poštovani, hvala Vam na lijepim riječima — mnogo nam znače. Ako Vam zatreba još nešto iz naše ponude, tu smo. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 5,
  },
];

function main(): void {
  const store = new Store(loadConfig().dbPath);
  const existing = store.listRules(false);

  for (const rule of RULES) {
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

main();
