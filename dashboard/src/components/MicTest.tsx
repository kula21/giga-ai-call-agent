'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Test mikrofona u browseru.
 * Provjerava da Windows vidi mikrofon i da nivo signala reaguje.
 * (Za SIP poziv mikrofon koristi softphone — ovo je kontrola ulaza zvuka na računaru.)
 */
export function MicTest() {
  const [running, setRunning] = useState(false);
  const [level, setLevel] = useState(-100);
  const [peak, setPeak] = useState(-100);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<string>('—');

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
    setRunning(false);
    setLevel(-100);
  }, []);

  useEffect(() => stop, [stop]);

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      streamRef.current = stream;
      setDevice(stream.getAudioTracks()[0]?.label ?? 'mikrofon');

      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);

      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const db = rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
        setLevel(db);
        setPeak((p) => Math.max(p * 0.985, db));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      setRunning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mikrofon nije dostupan');
      setRunning(false);
    }
  };

  const pct = Math.max(0, Math.min(100, ((level + 60) / 60) * 100));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm text-slate-300">{running ? device : 'Mikrofon nije testiran'}</div>
          <div className="text-[11px] text-slate-500">
            {running ? 'Govorite — traka treba da reaguje.' : 'Provjera da računar vidi ulaz zvuka.'}
          </div>
        </div>
        {running ? (
          <button className="btn-danger" onClick={stop}>
            Zaustavi
          </button>
        ) : (
          <button className="btn-ghost" onClick={start}>
            Testiraj mikrofon
          </button>
        )}
      </div>

      <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${pct}%`,
            background: pct > 80 ? 'linear-gradient(90deg,#f59e0b,#ef4444)' : 'linear-gradient(90deg,#22d3a5,#38bdf8)',
          }}
        />
      </div>
      <div className="flex justify-between font-mono text-[11px] text-slate-500">
        <span>{level.toFixed(0)} dBFS</span>
        <span>peak {peak <= -99 ? '—' : `${peak.toFixed(0)} dBFS`}</span>
      </div>
      {error && (
        <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error} — dozvoli pristup mikrofonu u browseru (localhost je siguran kontekst).
        </p>
      )}
    </div>
  );
}
