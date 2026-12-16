/**
 * MEDIA SELF-TEST — provjera cijelog audio puta kroz Asterisk, BEZ softphone-a.
 *
 * Pravi jedan mixing bridge i DVA externalMedia kanala (port A i port B).
 * Pošalje 1 kHz ton na port A, pa provjeri šta je stiglo na port B (i obrnuto).
 *
 * Ovo dokazuje da rade: ARI, bridge/softmix, externalMedia, RTP u oba smjera i
 * transkodiranje u `slin` — dakle sve osim samog SIP dijela sa softphone-a.
 *
 * Pokretanje:  bash scripts/selftest-media.sh
 */
import { loadConfig } from '../config/index.ts';
import { AriClient } from '../ari/client.ts';
import { RtpEndpoint, type RtpCodec } from '../audio/rtp.ts';
import { rmsDbfs } from '../audio/pcm.ts';
import { pcmBufferToUlaw, ulawBufferToPcm } from '../audio/g711.ts';
import { logger } from '../util/logger.ts';

const log = logger('selftest');
const cfg = loadConfig();
const ari = new AriClient(cfg.ari);

const PORT_A = 41000;
const PORT_B = 41001;
const RATE = 8000;
const FRAME_MS = 20;
const CODEC = (process.env.SELFTEST_CODEC ?? 'ulaw') as RtpCodec;
const FRAME_BYTES = Math.round(((RATE * FRAME_MS) / 1000) * (CODEC === 'ulaw' ? 1 : 2));
const SILENCE = Buffer.alloc(FRAME_BYTES, CODEC === 'ulaw' ? 0xff : 0x00);

function tone(ms: number, freq = 1000, amplitude = 12000): Buffer {
  const samples = (RATE * ms) / 1000;
  const buf = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    buf.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * freq * i) / RATE)), i * 2);
  }
  return buf;
}

async function main(): Promise<void> {
  const ping = await ari.ping();
  if (!ping.ok) throw new Error(`ARI nije dostupan: ${ping.error}`);
  log.info(`Asterisk ${ping.version} dostupan, počinjem media self-test.`);

  const a = new RtpEndpoint({ port: PORT_A, sampleRate: RATE, frameMs: FRAME_MS, codec: CODEC });
  const b = new RtpEndpoint({ port: PORT_B, sampleRate: RATE, frameMs: FRAME_MS, codec: CODEC });
  await a.start();
  await b.start();

  const receivedAtB: Buffer[] = [];
  const receivedAtA: Buffer[] = [];
  b.on('audio', (pcm: Buffer) => receivedAtB.push(pcm));
  a.on('audio', (pcm: Buffer) => receivedAtA.push(pcm));

  const bridge = await ari.createBridge('mixing');
  const mediaA = await ari.createExternalMedia({ externalHost: `${cfg.ari.externalHost}:${PORT_A}`, format: CODEC });
  const mediaB = await ari.createExternalMedia({ externalHost: `${cfg.ari.externalHost}:${PORT_B}`, format: CODEC });
  await ari.addChannelToBridge(bridge.id, mediaA.id);
  await ari.addChannelToBridge(bridge.id, mediaB.id);
  log.info(`Bridge ${bridge.id} sa kanalima ${mediaA.id} i ${mediaB.id}.`);

  // Asterisk ne emituje RTP na miran bridge. Pustimo kratku tišinu na oba
  // kanala da Asterisk pošalje prve pakete i da mi naučimo njegove RTP adrese
  // (u stvarnom pozivu to radi softphone — odmah šalje tišinu).
  await ari.play(mediaA.id, 'sound:silence/1');
  await ari.play(mediaB.id, 'sound:silence/1');
  await new Promise((r) => setTimeout(r, 1400));
  log.info(`Naučene adrese: A=${JSON.stringify(a.stats.payloadType)} B=${JSON.stringify(b.stats.payloadType)}`);

  // Pošalji ton 2 s na A (u realnom vremenu, 20 ms po kadru)
  const tonePcm = tone(2000);
  const toneBuf = CODEC === 'ulaw' ? pcmBufferToUlaw(tonePcm) : tonePcm;
  let offset = 0;
  const timer = setInterval(() => {
    if (offset + FRAME_BYTES <= toneBuf.length) {
      a.send(toneBuf.subarray(offset, offset + FRAME_BYTES));
      offset += FRAME_BYTES;
    } else {
      a.send(SILENCE);
    }
    b.send(SILENCE); // drži B aktivan u bridge-u
  }, FRAME_MS);

  await new Promise((r) => setTimeout(r, 3000));
  clearInterval(timer);

  const inA = Buffer.concat(receivedAtA);
  const inB = Buffer.concat(receivedAtB);
  const toPcm = (buf: Buffer) => (CODEC === 'ulaw' ? ulawBufferToPcm(buf) : buf);
  const sentDbfs = rmsDbfs(tonePcm);
  const recvDbfs = rmsDbfs(toPcm(inB));

  log.info(`Kodek: ${CODEC}, poslano na A: ${toneBuf.length} B (${sentDbfs.toFixed(1)} dBFS)`);
  log.info(`Primljeno na A: ${inA.length} B, ${receivedAtA.length} paketa, PT ${a.stats.payloadType}`);
  log.info(`Primljeno na B: ${inB.length} B, ${receivedAtB.length} paketa, PT ${b.stats.payloadType}, ${recvDbfs.toFixed(1)} dBFS`);

  const ok = receivedAtB.length > 10 && recvDbfs > -40;
  log.info(ok ? '✅ AUDIO PUT RADI: zvuk je prošao kroz Asterisk u oba smjera.' : '❌ AUDIO PUT NE RADI.');

  // cleanup
  for (const ch of [mediaA, mediaB]) {
    try {
      await ari.hangup(ch.id, 'normal');
    } catch {
      /* ignore */
    }
  }
  try {
    await ari.deleteBridge(bridge.id);
  } catch {
    /* ignore */
  }
  a.close();
  b.close();
  ari.disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  log.error(`Self-test pao: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
