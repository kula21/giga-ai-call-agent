/**
 * Provjera da Asterisk prima REGISTER preko WebSocketa (telefon u browseru).
 * Testira samo SIP dio; zvuk (WebRTC) radi samo u pravom browseru.
 *
 * Pokretanje: bash scripts/test-webrtc.sh
 */
const { UserAgent, Registerer } = require('sip.js');

const WS = process.env.WEBRTC_WS || 'ws://127.0.0.1:8090/ws';
const USER = process.env.WEBRTC_USER || '2001';
const PASS = process.env.WEBRTC_PASS || 'giga-web-2001';
const DOMAIN = process.env.WEBRTC_DOMAIN || '127.0.0.1:8090';

(async () => {
  console.log(`Spajam se na ${WS} kao ${USER}...`);

  const ua = new UserAgent({
    uri: UserAgent.makeURI(`sip:${USER}@${DOMAIN}`),
    transportOptions: { server: WS },
    authorizationUsername: USER,
    authorizationPassword: PASS,
    displayName: 'Web Phone test',
    logBuiltinEnabled: false,
  });

  await ua.start();

  const reg = new Registerer(ua, { expires: 60, logConfiguration: false });
  reg.stateChange.addListener((state) => {
    if (state === 'Registered') {
      console.log('OK REGISTRACIJA RADI - Asterisk prihvatio telefon iz browsera.');
      process.exit(0);
    }
    if (state === 'Unregistered' || state === 'Terminated') {
      console.error('GRESKA: registracija nije prosla (provjeri 2001 / giga-web-2001).');
      process.exit(1);
    }
  });

  await reg.register();

  setTimeout(() => {
    console.error('GRESKA: nema odgovora u 20 s - provjeri da Asterisk radi i http server na 8090.');
    process.exit(1);
  }, 20000);
})();
