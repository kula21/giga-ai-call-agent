/**
 * Pravila administratora — pretvaranje u tekst za AI.
 *
 * Administrator u dashboardu piše pravilo (kada se primjenjuje + šta se kaže),
 * a model ga dobije u sistemskom promptu. Pravila su iznad opštih uputstava.
 */

import type { AiRuleRow } from '../store/db.ts';

/** Dio sistemskog prompta sa svim uključenim pravilima. */
export function buildRulesBlock(rules: AiRuleRow[]): string {
  if (rules.length === 0) return '';

  const lines: string[] = [
    '',
    '=== PRAVILA KOJA JE POSTAVIO ADMINISTRATOR (obavezno ih se drži) ===',
  ];

  rules.forEach((r, i) => {
    const when = r.triggers.trim()
      ? `KADA: ${r.triggers.split(/[,;\n]/).map((t) => t.trim()).filter(Boolean).join(', ')}`
      : 'KADA: uvijek važi';
    lines.push(`${i + 1}. ${r.title}`);
    lines.push(`   ${when}`);
    lines.push(`   ŠTA KAŽEŠ: ${r.answer.replace(/\s+/g, ' ').trim()}`);
  });

  lines.push(
    '',
    'KAKO PRIMIJENITI PRAVILO',
    '- Prenesi sadržaj govorom, prirodno i kratko — kao telefonski razgovor, ne čitaj kao pismo.',
    '- Ako je pravilo napisano kao poruka (počinje sa "Poštovani" i završava sa "Srdačan pozdrav"), IZOSTAVI pozdrav i potpis. Zadrži samo sadržaj i činjenice.',
    '- Ne mijenjaj činjenice iz pravila i ne dodaj obećanja kojih u pravilu nema (rokove, popuste, uslove).',
    '- Pravilo ima prednost nad tvojim opštim uputstvima. Ako pravilo i alat daju različite brojeve (cijena, dostava), za cijene i stanje vjeruj alatu, a za način odgovora pravilu.',
    '- Kada kupac pita nešto što pravilo pokriva, ne izmišljaj drugačiji odgovor i ne nagađaj.',
  );

  return lines.join('\n');
}

/** Kratak podsjetnik koji se šalje modelu tokom poziva kada se okidač pojavi. */
export function buildRuleReminder(rule: AiRuleRow): string {
  return (
    `[PRAVILO] Kupac je pomenuo temu iz pravila "${rule.title}". ` +
    `Odgovori u skladu sa tim pravilom: ${rule.answer.replace(/\s+/g, ' ').trim()} ` +
    `Kratko, telefonski, bez pozdrava i potpisa iz pravila.`
  );
}
