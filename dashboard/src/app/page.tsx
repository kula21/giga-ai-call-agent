'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, formatDuration } from '@/lib/api';
import type { StatusResponse } from '@/lib/types';
import { LivePanel } from '@/components/LivePanel';
import { MicTest } from '@/components/MicTest';
import { Badge, Panel, Row, Spinner, Stat, PageHeader } from '@/components/ui';

export default function LivePage() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [geminiTest, setGeminiTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'fail'; message?: string }>({
    state: 'idle',
  });

  const load = useCallback(async () => {
    try {
      const s = await api.status();
      setStatus(s);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gateway nije dostupan');
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 2500);
    return () => clearInterval(t);
  }, [load]);

  const testGemini = async () => {
    setGeminiTest({ state: 'busy' });
    try {
      const res = await api.testGemini();
      setGeminiTest({
        state: res.ok ? 'ok' : 'fail',
        message: res.ok ? `Konekcija radi (${res.model}, ${res.latencyMs} ms)` : `${res.error ?? 'Greška'} ${res.hint ?? ''}`,
      });
    } catch (err) {
      setGeminiTest({ state: 'fail', message: err instanceof Error ? err.message : 'Test nije uspio' });
    }
  };

  const ari = status?.asterisk;
  const registered = ari?.endpoints.filter((e) => e.state !== 'offline') ?? [];
  const gatewayDown = Boolean(error);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageHeader tag="live" title="Live voice test" />
          <p className="mt-1 text-sm text-slate-500">
            Lokalni SIP poziv na ekstenziju <span className="font-mono text-accent">600</span> — Asterisk 22 u WSL2,
            Gemini Live za glas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={gatewayDown ? 'bad' : 'ok'}>
            {gatewayDown ? 'Gateway offline' : `Gateway ${formatDuration(status?.gateway.uptimeMs ?? 0)}`}
          </Badge>
          <Badge tone={status?.gateway.echoMode ? 'warn' : 'ok'}>
            {status?.gateway.echoMode ? 'ECHO režim' : 'Gemini glas'}
          </Badge>
        </div>
      </header>

      {status?.gemini.lastError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <div className="font-medium">AI trenutno ne može govoriti</div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-amber-200/90">
            {status.gemini.hint ?? status.gemini.lastError}
          </div>
          <div className="mono mt-1.5 text-[11px] text-amber-200/60">{status.gemini.lastError}</div>
        </div>
      )}

      {gatewayDown && (
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          Gateway nije dostupan na <span className="font-mono">{'http://127.0.0.1:4001'}</span>. Pokreni ga sa{' '}
          <span className="font-mono">bash scripts/gateway-start.sh</span>. ({error})
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Asterisk"
          value={ari?.ariConnected ? 'Radi' : 'Offline'}
          hint={ari ? `v${(ari.version ?? '').split('~')[0]}` : '—'}
          tone={ari?.ariConnected ? undefined : 'bad'}
        />
        <Stat
          label="SIP registracija"
          value={`${registered.length}/${ari?.endpoints.length ?? 0}`}
          hint={ari?.endpoints.map((e) => `${e.resource}:${e.state}`).join('  ') || 'nema ekstenzija'}
        />
        <Stat
          label="Gemini"
          value={status?.gemini.configured ? 'Konfigurisan' : 'Bez ključa'}
          hint={status?.gemini.model ?? '—'}
          tone={status?.gemini.configured ? undefined : 'bad'}
        />
        <Stat label="AI asistent" value={status?.gateway.ok ? 'Spreman' : '—'} hint={`echo: ${status?.gateway.echoMode ?? '—'}`} />
        <Stat
          label="Aktivni pozivi"
          value={status?.calls.active.length ?? 0}
          hint={`danas ${status?.calls.today ?? 0} · ukupno ${status?.calls.total ?? 0}`}
        />
        <Stat
          label="Potrošnja (30 dana)"
          value={status?.potrosnja ? `${Math.round((status.potrosnja.tokens_in + status.potrosnja.tokens_out) / 1000)}k tok.` : '—'}
          hint={
            status?.potrosnja
              ? `${status.potrosnja.poziva} poziva · ${status.potrosnja.minuta} min`
              : 'nema podataka'
          }
        />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <LivePanel initialCalls={status?.calls.active ?? []} />

          <Panel title="Sistemski status" subtitle="Stvarno stanje komponenti (bez lažnih zelenih lampica)">
            <div className="grid gap-x-8 gap-y-0 md:grid-cols-2">
              <div>
                <Row k="Asterisk" v={ari?.version ? `${ari.version.split('~')[0]} (ARI ${ari.ariState})` : 'nedostupan'} />
                <Row k="SIP (PJSIP)" v={<span className="font-mono">UDP :{ari?.sipPort ?? 5160}</span>} />
                <Row k="ARI" v={<span className="font-mono">{ari?.ariUrl ?? '—'}</span>} />
                <Row
                  k="Ekstenzije"
                  v={
                    ari?.endpoints.length
                      ? ari.endpoints.map((e) => `${e.resource} ${e.state}`).join(', ')
                      : 'nema'
                  }
                />
                <Row k="Stasis aplikacija" v={<span className="font-mono">{ari?.app ?? '—'}</span>} />
              </div>
              <div>
                <Row k="Gemini model" v={<span className="font-mono">{status?.gemini.model ?? '—'}</span>} />
                <Row k="Glas" v={status?.gemini.voice ?? '—'} />
                <Row
                  k="Gemini ključ"
                  v={status?.gemini.configured ? 'postavljen' : 'nije postavljen'}
                />
                <Row k="Katalog (javni giga.ba)" v={`${status?.catalog.products ?? 0} proizvoda · ${status?.catalog.categories ?? 0} kat.`} />
                <Row
                  k="Baza / Firebase"
                  v={`SQLite OK · Firebase ${status?.firebase.enabled ? 'uključen' : 'isključen (nije potreban)'}`}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
              <button
                className="btn-ghost text-xs"
                onClick={testGemini}
                disabled={geminiTest.state === 'busy' || !status?.gemini.configured}
              >
                {geminiTest.state === 'busy' ? <Spinner /> : null}
                Test Gemini konekcije
              </button>
              {!status?.gemini.configured && (
                <span className="text-[11px] text-amber-300">
                  Dodaj <span className="font-mono">GEMINI_API_KEY</span> u <span className="font-mono">.env</span> pa
                  restartuj gateway.
                </span>
              )}
              {geminiTest.message && (
                <span className={`text-[11px] ${geminiTest.state === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}>
                  {geminiTest.message}
                </span>
              )}
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Telefon (MicroSIP)" subtitle="Poziv ide preko MicroSIP aplikacije">
            <div className="space-y-2.5">
              {[
                ['Server', '127.0.0.1'],
                ['Port', '5160'],
                ['Korisnik', '1001'],
                ['Lozinka', 'giga-dev-1001'],
                ['Broj za AI', '600'],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] pb-2 last:border-0 last:pb-0">
                  <span className="text-[12px] text-slate-500">{k}</span>
                  <span className="font-mono text-[12.5px] text-slate-200">{v}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Ako je u <span className="font-mono">.wslconfig</span> uključen{' '}
              <span className="font-mono">networkingMode=mirrored</span>, server je{' '}
              <span className="font-mono">127.0.0.1</span>. Inače upiši WSL IP koji ispiše{' '}
              <span className="font-mono">bash scripts/wsl-net.sh</span>.
            </p>
          </Panel>

          <Panel title="Test mikrofona" subtitle="Provjera ulaza zvuka na računaru">
            <MicTest />
          </Panel>

          <Panel title="Kako testirati poziv" bodyClassName="p-5">
            <ol className="space-y-3 text-sm text-slate-400">
              {[
                ['1', 'Pokreni Asterisk: bash scripts/ast-start.sh'],
                ['2', 'Pokreni gateway: bash scripts/gateway-start.sh'],
                ['3', 'U MicroSIP-u provjeri da si prijavljen kao 1001 (zeleno)'],
                ['4', 'Pozovi 600 i razgovaraj sa AI asistenticom'],
                ['5', 'Transkript i trajanje se pojavljuju ovdje i u Historiji poziva'],
              ].map(([n, text]) => (
                <li key={n} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/10 text-[11px] font-semibold text-accent ring-1 ring-inset ring-accent/20">
                    {n}
                  </span>
                  <span className="leading-relaxed">{text}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 rounded-lg bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-slate-500">
              Ako je u <span className="font-mono">.wslconfig</span> uključen <span className="font-mono">networkingMode=mirrored</span>,
              koristi <span className="font-mono">127.0.0.1</span>. Inače upiši WSL IP koji ispiše{' '}
              <span className="font-mono">bash scripts/wsl-net.sh</span>.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
