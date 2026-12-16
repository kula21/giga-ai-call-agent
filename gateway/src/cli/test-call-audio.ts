/**
 * SNIMI PRAVI RAZGOVOR — podigne poziv na 600, pusti tišinu kao "kupca",
 * pusti AI da odgovori nekoliko sekundi, spusti, pa ispiše gdje je snimka.
 *
 * Služi za mjerenje kvaliteta odlaznog zvuka (progutanih riječi):
 *   bash scripts/test-call-audio.sh          # pa: bash scripts/analyze-recording.sh
 */

import { loadConfig } from '../config/index.ts';
import { logger } from '../util/logger.ts';

const log = logger('call-audio');
const cfg = loadConfig();
const AUTH = `Basic ${Buffer.from(`${cfg.ari.username}:${cfg.ari.password}`).toString('base64')}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ari(method: string, path: string): Promise<unknown> {
  const res = await fetch(`${cfg.ari.url}${path}`, { method, headers: { Authorization: AUTH } });
  const text = await res.text();
  if (!res.ok) throw new Error(`ARI ${method} ${path} -> ${res.status} ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : undefined;
}

const HOLD_SEC = Number(process.env.HOLD_SEC ?? 12);

const channel = (await ari(
  'POST',
  `/channels?endpoint=${encodeURIComponent('Local/600@local-phones')}&app=${encodeURIComponent(cfg.ari.app)}&callerId=${encodeURIComponent('audio-test')}`,
)) as { id: string };
log.info(`Poziv podignut: ${channel.id} — puštam tišinu ${HOLD_SEC} s (AI treba da govori)`);

await sleep(1800);
await ari('POST', `/channels/${encodeURIComponent(channel.id)}/play?media=sound:silence%2F${HOLD_SEC}`).catch(() => {});

await sleep((HOLD_SEC + 1) * 1000);
await ari('DELETE', `/channels/${encodeURIComponent(channel.id)}`).catch(() => {});
log.info('Poziv spušten. Analiza: bash scripts/analyze-recording.sh');
