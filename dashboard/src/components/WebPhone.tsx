'use client';

/**
 * WEB TELEFON — zamjena za MicroSIP, direktno u dashboardu.
 *
 * Kako radi:
 *   browser  ──SIP preko WebSocketa──▶  Asterisk (http server 8090, putanja /ws)
 *            ──WebRTC (DTLS-SRTP)───▶  zvuk
 *
 * Registruje se kao ekstenzija 2001. Poziv na 600 ide AI asistentici.
 *
 * Napomena: zvuk ide preko WebRTC-a, pa radi samo u browseru (u Node-u ne).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';

const WS_URL = process.env.NEXT_PUBLIC_SIP_WS || 'ws://127.0.0.1:8090/ws';
const SIP_DOMAIN = process.env.NEXT_PUBLIC_SIP_DOMAIN || '127.0.0.1:8090';
const SIP_USER = process.env.NEXT_PUBLIC_SIP_USER || '2001';
const SIP_PASS = process.env.NEXT_PUBLIC_SIP_PASS || 'giga-web-2001';

type RegState = 'idle' | 'connecting' | 'registered' | 'failed';
type CallState = 'idle' | 'calling' | 'ringing' | 'active' | 'ended';

const KEYS = [
  ['1', ''],
  ['2', 'ABC'],
  ['3', 'DEF'],
  ['4', 'GHI'],
  ['5', 'JKL'],
  ['6', 'MNO'],
  ['7', 'PQRS'],
  ['8', 'TUV'],
  ['9', 'WXYZ'],
  ['*', ''],
  ['0', '+'],
  ['#', ''],
];

export function WebPhone({ defaultNumber = '600' }: { defaultNumber?: string }) {
  const [reg, setReg] = useState<RegState>('idle');
  const [call, setCall] = useState<CallState>('idle');
  const [number, setNumber] = useState(defaultNumber);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [remoteAudio, setRemoteAudio] = useState(false);
  const [audioIssue, setAudioIssue] = useState<string | null>(null);
  const [micIssue, setMicIssue] = useState<string | null>(null);

  const uaRef = useRef<any>(null);
  const sessionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const analyserRef = useRef<{ ctx: AudioContext; raf: number } | null>(null);
  const micAnalyserRef = useRef<{ ctx: AudioContext; raf: number } | null>(null);

  /* ---------------------------------------------------------- registracija */
  useEffect(() => {
    let disposed = false;

    void (async () => {
      try {
        setReg('connecting');
        const sip = await import('sip.js');
        const { UserAgent, Registerer } = sip;

        const ua = new UserAgent({
          uri: UserAgent.makeURI(`sip:${SIP_USER}@${SIP_DOMAIN}`),
          transportOptions: { server: WS_URL, keepAliveInterval: 25 },
          authorizationUsername: SIP_USER,
          authorizationPassword: SIP_PASS,
          displayName: 'Web Phone',
          logLevel: 'error',
          sessionDescriptionHandlerFactoryOptions: {
            peerConnectionConfiguration: {
              iceServers: [],
              bundlePolicy: 'max-bundle',
            },
          },
          delegate: {
            onDisconnect: () => {
              if (!disposed) setReg('failed');
            },
          },
        });

        await ua.start();
        const registerer = new Registerer(ua, { expires: 300, logConfiguration: false });
        registerer.stateChange.addListener((state: string) => {
          if (disposed) return;
          if (state === 'Registered') setReg('registered');
          else if (state === 'Unregistered' || state === 'Terminated') setReg('failed');
        });
        await registerer.register();

        uaRef.current = ua;
      } catch (e) {
        if (!disposed) {
          setReg('failed');
          setError(e instanceof Error ? e.message : 'Telefon se ne može povezati.');
        }
      }
    })();

    return () => {
      disposed = true;
      try {
        uaRef.current?.stop?.();
      } catch {
        /* ignore */
      }
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (analyserRef.current) {
        cancelAnimationFrame(analyserRef.current.raf);
        void analyserRef.current.ctx.close();
      }
    };
  }, []);

  /* ---------------------------------------------------------------- poziv */
  const dial = useCallback(
    async (target?: string) => {
      const dest = (target ?? number).trim();
      if (!dest || !uaRef.current || reg !== 'registered') return;
      setError(null);
      try {
        const sip = await import('sip.js');
        const { Inviter, SessionState } = sip;
        const target_uri = sip.UserAgent.makeURI(`sip:${dest}@${SIP_DOMAIN}`);
        if (!target_uri) {
          setError('Neispravan broj.');
          return;
        }
        const inviter = new Inviter(uaRef.current, target_uri, {
          sessionDescriptionHandlerOptions: {
            constraints: { audio: true, video: false },
          } as never,
        });
        sessionRef.current = inviter;
        setCall('calling');

        inviter.stateChange.addListener((state: string) => {
          if (state === SessionState.Established) {
            setCall('active');
            setSeconds(0);
            timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
            attachRemote(inviter);
          } else if (state === SessionState.Terminated) {
            endLocal();
          }
        });

        await inviter.invite();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Poziv nije uspio.');
        setCall('idle');
      }
    },
    [number, reg],
  );

  /**
   * Prijem zvuka. Track često stigne KASNIJE od trenutka kada je poziv uspostavljen,
   * pa se osluškuje `track` događaj i provlači nekoliko puta — bez toga je tišina.
   */
  const attachRemote = (session: any) => {
    try {
      const pc: RTCPeerConnection | undefined = session?.sessionDescriptionHandler?.peerConnection;
      const audio = audioRef.current;
      if (!pc || !audio) {
        setAudioIssue('Nema WebRTC veze za zvuk.');
        return;
      }

      const stream = new MediaStream();
      let analyserStarted = false;

      const pushTracks = () => {
        for (const r of pc.getReceivers()) {
          if (r.track && r.track.kind === 'audio' && !stream.getTracks().includes(r.track)) {
            stream.addTrack(r.track);
          }
        }
        if (!stream.getTracks().length) return;

        audio.srcObject = stream;
        void audio.play().then(
          () => setAudioIssue(null),
          () => setAudioIssue('Browser je blokirao zvuk'),
        );
        setRemoteAudio(true);

        if (analyserStarted) return;
        analyserStarted = true;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          setLevel(Math.min(1, avg / 90));
          analyserRef.current!.raf = requestAnimationFrame(tick);
        };
        analyserRef.current = { ctx, raf: requestAnimationFrame(tick) };
      };

      pc.addEventListener('track', pushTracks);
      pushTracks();
      window.setTimeout(pushTracks, 400);
      window.setTimeout(pushTracks, 1200);

      // --- mjerenje MIKROFONA: da li browser uopšte šalje tvoj glas? ---
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
      if (!sender || !sender.track) {
        setMicIssue('Mikrofon nije aktivan');
      } else if (sender.track.muted) {
        setMicIssue('Mikrofon je utišan');
      } else {
        setMicIssue(null);
        const micStream = new MediaStream([sender.track]);
        const micCtx = new AudioContext();
        const micSrc = micCtx.createMediaStreamSource(micStream);
        const micAnalyser = micCtx.createAnalyser();
        micAnalyser.fftSize = 512;
        micSrc.connect(micAnalyser);
        const micData = new Uint8Array(micAnalyser.frequencyBinCount);
        const micTick = () => {
          micAnalyser.getByteFrequencyData(micData);
          const avg = micData.reduce((a, b) => a + b, 0) / micData.length;
          setMicLevel(Math.min(1, avg / 60));
          if (micAnalyserRef.current) micAnalyserRef.current.raf = requestAnimationFrame(micTick);
        };
        micAnalyserRef.current = { ctx: micCtx, raf: requestAnimationFrame(micTick) };
      }
    } catch (e) {
      setAudioIssue(e instanceof Error ? e.message : 'Zvuk nije povezan.');
    }
  };

  /** Ako browser blokira automatsko puštanje zvuka, ovo je ručno odblokira. */
  const unblockAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    void audio.play().then(
      () => setAudioIssue(null),
      () => setAudioIssue('Zvuk je i dalje blokiran'),
    );
  }, []);

  const endLocal = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (analyserRef.current) {
      cancelAnimationFrame(analyserRef.current.raf);
      void analyserRef.current.ctx.close();
      analyserRef.current = null;
    }
    setLevel(0);
    setMicLevel(0);
    setRemoteAudio(false);
    setAudioIssue(null);
    setMicIssue(null);
    setMuted(false);
    if (micAnalyserRef.current) {
      cancelAnimationFrame(micAnalyserRef.current.raf);
      void micAnalyserRef.current.ctx.close();
      micAnalyserRef.current = null;
    }
    setCall('idle');
    sessionRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
  }, []);

  const hangup = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    try {
      if (session.state === 'Established' || session.state === 3) await session.bye?.();
      else await session.cancel?.();
    } catch {
      /* ignore */
    }
    endLocal();
  }, [endLocal]);

  const toggleMute = useCallback(() => {
    const session = sessionRef.current;
    const sdh = session?.sessionDescriptionHandler;
    const senders = sdh?.peerConnection?.getSenders?.() ?? [];
    const next = !muted;
    for (const s of senders) if (s.track) s.track.enabled = !next;
    setMuted(next);
  }, [muted]);

  const press = (k: string) => {
    if (call === 'active') {
      // tokom poziva šalji DTMF
      const session = sessionRef.current;
      session?.sessionDescriptionHandler?.sendDtmf?.(k, { duration: 100 });
    }
    setNumber((n) => (n.length < 16 ? n + k : n));
  };

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const inCall = call === 'active' || call === 'calling';

  return (
    <div className="flex flex-col">
      <audio ref={audioRef} autoPlay playsInline preload="auto" className="sr-only" />

      {/* status */}
      <div className="flex items-center justify-between border-b border-line/10 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              reg === 'registered'
                ? 'bg-emerald-500 shadow-[0_0_8px_1px_rgba(16,185,129,0.7)]'
                : reg === 'connecting'
                  ? 'animate-pulse bg-amber-500'
                  : 'bg-brand-600'
            }`}
          />
          <span className="mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
            {reg === 'registered' ? `${SIP_USER} · registrovano` : reg === 'connecting' ? 'povezivanje…' : 'nije povezano'}
          </span>
        </div>
        {inCall && (
          <span className="mono tnum text-[11px] text-brand-500">
            {call === 'calling' ? 'spajam…' : mmss}
          </span>
        )}
      </div>

      {/* broj */}
      <div className="px-4 pb-1 pt-4">
        <div className="flex min-h-[46px] items-center justify-center">
          <AnimatePresence mode="popLayout">
            <motion.span
              key={number || 'empty'}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mono text-[28px] tracking-[0.14em] text-fg"
            >
              {number || '—'}
            </motion.span>
          </AnimatePresence>
        </div>
        {inCall && (
          <div className="mt-2 space-y-1.5 px-2">
            {/* tvoj glas (mikrofon) */}
            <div className="flex items-center gap-2">
              <span className={`mono w-7 text-[8px] uppercase tracking-[0.1em] ${micLevel > 0.04 ? 'text-emerald-500' : 'text-fg-faint'}`}>
                mik
              </span>
              <div className="flex h-1.5 flex-1 items-center gap-0.5">
                {Array.from({ length: 22 }).map((_, i) => (
                  <span
                    key={i}
                    className={`flex-1 rounded-full transition-all duration-100 ${micLevel > 0.04 ? 'bg-emerald-500' : 'bg-line/15'}`}
                    style={{ height: `${Math.max(2, Math.min(1, micLevel * (0.5 + i / 22)) * 10)}px` }}
                  />
                ))}
              </div>
            </div>
            {/* glas AI */}
            <div className="flex items-center gap-2">
              <span className={`mono w-7 text-[8px] uppercase tracking-[0.1em] ${level > 0.04 ? 'text-brand-500' : 'text-fg-faint'}`}>
                ai
              </span>
              <div className="flex h-1.5 flex-1 items-center gap-0.5">
                {Array.from({ length: 22 }).map((_, i) => (
                  <span
                    key={i}
                    className={`flex-1 rounded-full transition-all duration-100 ${level > 0.04 ? 'bg-brand-600' : 'bg-line/15'}`}
                    style={{ height: `${Math.max(2, Math.min(1, level * (0.5 + i / 22)) * 10)}px` }}
                  />
                ))}
              </div>
            </div>
            {micIssue && (
              <p className="mono text-[8px] uppercase tracking-[0.12em] text-amber-500">{micIssue} — provjeri dozvolu mikrofonа u adresnoj traci</p>
            )}
          </div>
        )}
      </div>

      {/* tastatura */}
      <div className="grid grid-cols-3 gap-1.5 px-4 py-3">
        {KEYS.map(([k, sub]) => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            disabled={call === 'calling'}
            className="group flex flex-col items-center justify-center rounded-lg border border-line/10 bg-ink-800/40 py-2.5 transition-colors hover:border-brand-600/40 hover:bg-brand-600/[0.06] disabled:opacity-40"
          >
            <span className="mono text-[17px] leading-none text-fg">{k}</span>
            <span className="mono mt-0.5 text-[8px] tracking-[0.16em] text-fg-faint">{sub || '\u00A0'}</span>
          </button>
        ))}
      </div>

      {/* akcije */}
      <div className="flex items-center justify-center gap-3 px-4 pb-4">
        {!inCall ? (
          <button
            type="button"
            onClick={() => void dial()}
            disabled={reg !== 'registered' || !number}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 text-[13px] font-semibold text-white transition-transform hover:bg-emerald-500 active:scale-[0.98] disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 5.5C4 4.7 4.7 4 5.5 4h1.6c.6 0 1.2.4 1.4 1l.7 2.4c.1.5 0 1-.4 1.3l-1 .8a12 12 0 0 0 5.7 5.7l.8-1c.3-.4.8-.5 1.3-.4l2.4.7c.6.2 1 .8 1 1.4v1.6c0 .8-.7 1.5-1.5 1.5A14.5 14.5 0 0 1 4 5.5Z" />
            </svg>
            Pozovi
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-full border text-[12px] transition-colors ${
                muted
                  ? 'border-brand-600 bg-brand-600/15 text-brand-500'
                  : 'border-line/15 text-fg-muted hover:text-fg'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                {muted ? (
                  <path d="M4 4l16 16M9 5.5A3 3 0 0 1 15 5.5v4M15 12.5a3 3 0 0 1-4.7 2.5M17 17a7 7 0 0 1-9.9-1M12 19v2" strokeLinecap="round" />
                ) : (
                  <path d="M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" strokeLinecap="round" />
                )}
              </svg>
              {muted ? 'Utišano' : 'Mikrofon'}
            </button>
            <button
              type="button"
              onClick={() => void hangup()}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-brand-600 text-[12px] font-semibold text-white transition-transform hover:bg-brand-500 active:scale-[0.98]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 14.5c5-4 11-4 16 0l-2 2.5-3-1.5v-2c-2-.5-4-.5-6 0v2L6 17l-2-2.5Z" strokeLinecap="round" />
              </svg>
              Spusti
            </button>
          </>
        )}
      </div>

      {call === 'active' && (
        <div className="px-4 pb-2 text-center">
          <span
            className={`mono text-[9px] uppercase tracking-[0.16em] ${
              remoteAudio ? 'text-emerald-500' : 'text-amber-500'
            }`}
          >
            {remoteAudio ? 'zvuk primljen' : 'čekam zvuk…'}
          </span>
        </div>
      )}

      {audioIssue && (
        <button
          type="button"
          onClick={unblockAudio}
          className="mx-4 mb-3 rounded-lg border border-brand-600/40 bg-brand-600/10 px-3 py-2 text-[11px] leading-relaxed text-brand-500"
        >
          {audioIssue} — klikni da uključiš zvuk
        </button>
      )}

      {error && (
        <p className="px-4 pb-3 text-center text-[11px] leading-relaxed text-brand-500">{error}</p>
      )}

      <p className="mono border-t border-line/10 px-4 py-2.5 text-center text-[9px] uppercase leading-relaxed tracking-[0.16em] text-fg-faint">
        sip preko ws · {SIP_DOMAIN} · ekstenzija {SIP_USER}
      </p>
    </div>
  );
}
