/**
 * Provjera da Asterisk prima REGISTER preko WebSocketa (WebRTC telefon u browseru).
 *
 * Ovo testira SIP dio (WS transport + autentikacija). Media (zvuk) ide kroz
 * WebRTC i to radi samo u pravom browseru — ovdje se ne testira.
 *
 * Pokretanje: bash scripts/test-webrtc.sh
 */

import { UserAgent } from 'sip.js';

const WS = process.env.WEBRTC_WS ?? 'ws://127.0.0.1:8090/ws';
const USER = process.env.WEBRTC_USER ?? '2001';
const PASS = process.env.WEBRTC_PASS ?? 'giga-web-2001';
const DOMAIN = process.env.WEBRTC_DOMAIN ?? '127.0.0.1:8090';

async function main() {
  console.log(`Spajam se na ${WS} kao ${USER}…`);

  const userAgent = new UserAgent({
    uri: UserAgent.makeURI(`sip:${USER}@${DOMAIN}`)!,
    transportOptions: {
      server: WS,
    },
    authorizationUsername: USER,
    authorizationPassword: PASS,
    displayName: 'Web Phone test',
    sessionDescriptionHandlerFactoryOptions: { peerConnectionConfiguration: { iceServers: [] } },
    delegate: {
      onDisconnect: (error) => {
        console.log(`Prekinuto: ${error?.message ?? 'bez razloga'}`);
      },
    },
  });

  await userAgent.start();

  await new Promise<void>((resolve, reject) => {
    const { Registerer } = require('sip.js');
    const registerer = new Registerer(userAgent, { expires: 60, logConfiguration: false });
    registerer.stateChange.addListener((state) => {
      if (state === 'Registered') {
        console.log('✅ REGISTRACIJA RADI — Asterisk prihvatio telefon iz browsera.');
        resolve();
      } else if (state === 'Unregistered' || state === 'Terminated') {
        reject(new Error('Registracija nije prošla (provjeri šifru 2001 / giga-web-2001).'));
      }
    });
    registerer.register().catch(reject);
    setTimeout(() => reject(new Error('Nema odgovora u 15 s — provjeri transport-ws (port 8088).')), 15000);
  });

  await userAgent.stop();
}

await main().catch((e) => {
  console.error(`❌ ${e.message}`);
  process.exitCode = 1;
});
