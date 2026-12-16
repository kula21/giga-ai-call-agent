'use client';

import { useEffect, useRef, useState } from 'react';
import { api, formatDuration } from '@/lib/api';
import type { CallSnapshot } from '@/lib/types';
import { useLive } from './useLive';
import { Badge, Empty, Panel, Spinner } from './ui';

const PHASE_LABEL: Record<CallSnapshot['phase'], string> = {
  starting: 'Uspostavljanje',
  greeting: 'Pozdrav',
  listening: 'Sluša',
  thinking: 'Razmišlja',
  speaking: 'Govori',
  ended: 'Završen',
  error: 'Greška',
};

const PHASE_TONE: Record<CallSnapshot['phase'], 'ok' | 'warn' | 'bad' | 'idle' | 'info'> = {
  starting: 'idle',
  greeting: 'info',
  listening: 'ok',
  thinking: 'warn',
  speaking: 'info',
  ended: 'idle',
  error: 'bad',
};

function useTicker(active: boolean) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [active]);
}

function ActiveCallCard({ call, onHangup }: { call: CallSnapshot; onHangup: (id: string) => void }) {
  const live = useLive();
  const lines = live.transcripts[call.id] ?? [];
  useTicker(true);

  return (
    <div className="rounded-xl border border-white/[0.08] bg-ink-850/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="relative grid h-9 w-9 place-items-center rounded-full bg-accent/15">
            <span className="absolute inset-0 rounded-full bg-accent/20 animate-pulseRing" />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="relative h-4 w-4 text-accent">
              <path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h2.2a1.5 1.5 0 0 1 1.45 1.11l.7 2.5a1.5 1.5 0 0 1-.6 1.6l-1.2.85a11 11 0 0 0 5.84 5.84l.85-1.2a1.5 1.5 0 0 1 1.6-.6l2.5.7A1.5 1.5 0 0 1 20 16.3v2.2A1.5 1.5 0 0 1 18.5 20h-1A14.5 14.5 0 0 1 3 6.5v-1Z" />
            </svg>
          </span>
          <div>
            <div className="text-sm font-medium text-slate-100">
              {call.callerNumber || call.callerName || 'Nepoznat pozivaoc'}
            </div>
            <div className="font-mono text-[11px] text-slate-500">{call.id}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={PHASE_TONE[call.phase]}>{PHASE_LABEL[call.phase]}</Badge>
          <Badge tone={call.mode === 'echo' ? 'warn' : 'ok'}>{call.mode === 'echo' ? 'ECHO' : 'GEMINI'}</Badge>
          <span className="font-mono text-sm tabular-nums text-slate-300">{formatDuration(call.durationMs)}</span>
          <button className="btn-danger px-2.5 py-1.5 text-xs" onClick={() => onHangup(call.id)}>
            Prekini
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { k: 'Audio put', v: call.metrics.audioPath === 'ok' ? 'uspostavljen' : 'čekam RTP', bad: call.metrics.audioPath !== 'ok' },
          { k: 'RTP in/out', v: `${call.metrics.rtpIn} / ${call.metrics.rtpOut}` },
          { k: 'Izmjene', v: String(call.turns) },
          { k: 'Alati', v: String(call.toolCalls) },
        ].map((m) => (
          <div key={m.k} className="rounded-lg bg-white/[0.03] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{m.k}</div>
            <div className={`font-mono text-[13px] ${m.bad ? 'text-amber-300' : 'text-slate-200'}`}>{m.v}</div>
          </div>
        ))}
      </div>

      <div className="mt-3 max-h-56 space-y-2 overflow-y-auto scroll-thin pr-1">
        {lines.length === 0 ? (
          <p className="text-xs text-slate-500">Transkript se pojavljuje čim AI počne razgovor…</p>
        ) : (
          lines.map((l) => (
            <div key={l.id} className={`flex ${l.role === 'user' ? 'justify-start' : 'justify-end'}`}>
              <div
                className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] leading-relaxed ${
                  l.role === 'user'
                    ? 'bg-white/[0.05] text-slate-200'
                    : 'bg-accent/10 text-accent/90 ring-1 ring-inset ring-accent/15'
                }`}
              >
                {l.text}
              </div>
            </div>
          ))
        )}
      </div>

      {call.transferRequested && (
        <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
          Pozivaoc je tražio zaposlenika — zahtjev je zabilježen (prebacivanje u Fazi 1 nije tehnički omogućeno).
        </p>
      )}
      {call.error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{call.error}</p>}
    </div>
  );
}

export function LivePanel({ initialCalls }: { initialCalls: CallSnapshot[] }) {
  const live = useLive();
  const [calls, setCalls] = useState<CallSnapshot[]>(initialCalls);
  const [extension, setExtension] = useState('1001');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Fallback polling ako WS ne radi
  useEffect(() => {
    pollRef.current = setInterval(async () => {
      try {
        const res = await api.activeCalls();
        setCalls(res.calls);
      } catch {
        /* gateway nedostupan — zadrži zadnje stanje */
      }
    }, 3000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    if (live.activeCalls.length > 0 || live.connected) setCalls(live.activeCalls);
  }, [live.activeCalls, live.connected]);

  const hangup = async (id: string) => {
    try {
      await api.hangup(id);
      setCalls((c) => c.filter((x) => x.id !== id));
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Prekid nije uspio');
    }
  };

  const originate = async () => {
    setBusy(true);
    setNote(null);
    try {
      await api.originate(extension);
      setNote(`Poziv upućen na ekstenziju ${extension} — javi se na softphone-u.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Poziv nije upućen');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Aktivni poziv"
      subtitle="Stvarni SIP poziv: Linphone/Zoiper → Asterisk :5160 → AI"
      right={
        <div className="flex items-center gap-2">
          <Badge tone={live.connected ? 'ok' : 'warn'}>{live.connected ? 'Live veza' : 'Polling'}</Badge>
          {calls.length > 0 && <Badge tone="info">{calls.length} aktivan</Badge>}
        </div>
      }
    >
      <div className="space-y-4">
        {calls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
            <p className="text-sm text-slate-400">Nema aktivnih poziva.</p>
            <p className="mt-1 text-xs text-slate-500">
              Pozovi <span className="font-mono text-accent">600</span> iz softphone-a (Linphone/Zoiper), ili pokreni
              testni poziv ispod.
            </p>
          </div>
        ) : (
          calls.map((c) => <ActiveCallCard key={c.id} call={c} onHangup={hangup} />)
        )}

        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
          <div>
            <label className="label mb-1">Testni izlazni poziv (Asterisk zove softphone)</label>
            <input
              className="input w-32"
              value={extension}
              onChange={(e) => setExtension(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="1001"
            />
          </div>
          <button className="btn-ghost" onClick={originate} disabled={busy}>
            {busy ? <Spinner /> : null}
            Pozovi AI
          </button>
          <p className="flex-1 text-[11px] leading-relaxed text-slate-500">
            Alternativa: u softphone-u jednostavno pozovite <span className="font-mono text-slate-300">600</span>.
          </p>
        </div>
        {note && <p className="text-xs text-slate-400">{note}</p>}

        {live.events.length > 0 && (
          <div className="rounded-xl border border-white/[0.06] p-3">
            <div className="mb-2 text-[10px] uppercase tracking-[0.14em] text-slate-500">Događaji</div>
            <ul className="max-h-32 space-y-1 overflow-y-auto scroll-thin text-[12px] text-slate-400">
              {live.events.slice(0, 12).map((e, i) => (
                <li key={`${e.at}-${i}`} className="flex gap-2">
                  <span className="font-mono text-slate-600">
                    {new Date(e.at).toLocaleTimeString('bs-BA', { hour12: false })}
                  </span>
                  <span>{e.label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

export { Empty };
