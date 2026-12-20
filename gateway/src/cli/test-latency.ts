
import { loadConfig } from '../config/index.ts';
import { logger } from '../util/logger.ts';

const log = logger('latency');
const cfg = loadConfig();
const ARI = cfg.ari.url;
const AUTH = `Basic ${Buffer.from(`${cfg.ari.username}:${cfg.ari.password}`).toString('base64')}`;
const GW = `http://127.0.0.1:${cfg.http.port}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CallSnap {
  id: string;
  phase: string;
  mode: string;
  metrics: { rtpIn: number; rtpOut: number };
  error: string | null;
}

async function activeCalls(): Promise<CallSnap[]> {
  const res = await fetch(`${GW}/api/calls/active`);
  return ((await res.json()) as { calls: CallSnap[] }).calls ?? [];
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const res = await fetch(
    `${ARI}/channels?endpoint=${encodeURIComponent('Local/600@local-phones')}&app=${encodeURIComponent(cfg.ari.app)}&callerId=latency-test`,
    { method: 'POST', headers: { Authorization: AUTH } },
  );
  if (!res.ok) throw new Error(`Originate nije uspio: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const channel = (await res.json()) as { id: string };
  log.info(`Poziv podignut (${Date.now() - t0} ms), kanal ${channel.id}`);

  let call: CallSnap | undefined;
  for (let i = 0; i < 100 && !call; i++) {
    await sleep(100);
    call = (await activeCalls()).find((c) => c.phase !== 'ended');
  }
  if (!call) throw new Error('Gateway nije preuzeo poziv u 10 s.');
  const tAnswer = Date.now();
  log.info(`Gateway preuzeo poziv za ${tAnswer - t0} ms (faza: ${call.phase}, režim: ${call.mode})`);

  await fetch(
    `${ARI}/channels/${encodeURIComponent(channel.id)}/play?media=sound:silence%2F1`,
    { method: 'POST', headers: { Authorization: AUTH } },
  ).catch(() => {});

  let firstAudio = 0;
  for (let i = 0; i < 240; i++) {
    await sleep(25);
    const now = (await activeCalls()).find((c) => c.id === call!.id);
    if (!now) break;
    if (now.phase === 'speaking') {
      firstAudio = Date.now();
      break;
    }
  }

  if (firstAudio) {
    log.info(`⏱  PRVI GLAS: ${firstAudio - tAnswer} ms od preuzimanja poziva (${firstAudio - t0} ms od podizanja).`);
  } else {
    log.warn('Nije detektovan odlazni audio u 10 s — provjeri .runtime/gateway.log.');
  }

  await fetch(`${ARI}/channels/${channel.id}`, { method: 'DELETE', headers: { Authorization: AUTH } }).catch(() => {});
  await sleep(500);
  log.info('Poziv spušten.');
}

await main();
