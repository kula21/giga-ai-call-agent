'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { AssistantSettings, ConfigResponse } from '@/lib/types';
import { Badge, Panel, Row, Spinner } from '@/components/ui';

export default function ConfigPage() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [form, setForm] = useState<AssistantSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const c = await api.config();
      setConfig(c);
      setForm(c.settings);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Greška');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof AssistantSettings>(key: K, value: AssistantSettings[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await api.saveConfig(form);
      setForm(res.settings);
      setMessage({ tone: 'ok', text: 'Sačuvano. Novi pozivi odmah koriste nove postavke.' });
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : 'Snimanje nije uspjelo' });
    } finally {
      setSaving(false);
    }
  };

  const [fbBusy, setFbBusy] = useState(false);
  const [fbMessage, setFbMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const syncFirebase = async () => {
    setFbBusy(true);
    setFbMessage(null);
    try {
      const res = await api.firebaseSync();
      setFbMessage({
        tone: res.ok ? 'ok' : 'bad',
        text: res.ok
          ? `Poslano ${res.sent} proizvoda (preskočeno ${res.excluded} — tehnika i auto).`
          : (res.error ?? 'Sync nije uspio'),
      });
    } catch (err) {
      setFbMessage({ tone: 'bad', text: err instanceof Error ? err.message : 'Sync nije uspio' });
    } finally {
      setFbBusy(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    try {
      const res = await api.resetConfig();
      setForm(res.settings);
      setMessage({ tone: 'ok', text: 'Vraćene zadane vrijednosti.' });
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : 'Reset nije uspio' });
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>;
  }
  if (!form || !config) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Spinner /> Učitavam konfiguraciju…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-xl font-semibold tracking-tight text-fg">
            <span className="h-5 w-1 rounded-full bg-brand-600 shadow-[0_0_14px_2px_rgba(233,36,46,0.6)]" />
            AI konfiguracija
          </h1>
          <p className="mt-1 text-sm text-slate-500">Identitet, pozdrav, jezik, glas i system prompt asistentice.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-ghost" onClick={reset} disabled={saving}>
            Vrati zadano
          </button>
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? <Spinner /> : null}
            Sačuvaj
          </button>
        </div>
      </header>

      {message && (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${
            message.tone === 'ok'
              ? 'border border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
              : 'border border-red-500/25 bg-red-500/10 text-red-200'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <Panel title="Osnovno">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block">
                  <span className="label">Ime asistentice</span>
                  <input className="input" value={form.name} onChange={(e) => update('name', e.target.value)} />
                </label>
              </div>
              <div>
                <label className="block">
                  <span className="label">Kompanija</span>
                  <input className="input" value={form.companyName} onChange={(e) => update('companyName', e.target.value)} />
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block">
                  <span className="label">Uvodna poruka (prva rečenica u pozivu)</span>
                  <input
                    className="input"
                    value={form.openingMessage}
                    onChange={(e) => update('openingMessage', e.target.value)}
                  />
                </label>
              </div>
              <div>
                <label className="block">
                  <span className="label">Jezik razgovora</span>
                  <input className="input" value={form.language} onChange={(e) => update('language', e.target.value)} />
                </label>
                <p className="mt-1 text-[11px] text-slate-500">Jezik drži system prompt; Gemini Live ga ne mora podržavati kao kod.</p>
              </div>
              <div>
                <label className="block">
                  <span className="label">Glas</span>
                  <select className="input" value={form.voice} onChange={(e) => update('voice', e.target.value)}>
                  {config.availableVoices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                  </select>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block">
                  <span className="label">Gemini model (Live API)</span>
                  <input className="input font-mono text-[13px]" value={form.model} onChange={(e) => update('model', e.target.value)} />
                </label>
                <p className="mt-1 text-[11px] text-slate-500">
                  Model mora podržavati Live API. Zadano iz <span className="font-mono">.env</span>: {config.runtime.gemini.model}
                </p>
              </div>
            </div>
          </Panel>

          <Panel title="System prompt" subtitle="Pravila ponašanja — mijenjaj pažljivo, ovo određuje ton i tačnost">
            <textarea
              className="input min-h-[420px] font-mono text-[12.5px] leading-relaxed"
              value={form.systemPrompt}
              onChange={(e) => update('systemPrompt', e.target.value)}
              spellCheck={false}
            />
            <div className="mt-2 flex justify-between text-[11px] text-slate-500">
              <span>{form.systemPrompt.length} znakova</span>
              <span>Strogo pravilo: AI ne smije izmišljati cijene ni dostupnost.</span>
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Status modela">
            <Row k="Gemini ključ" v={config.runtime.gemini.configured ? <Badge tone="ok">postavljen</Badge> : <Badge tone="bad">nema</Badge>} />
            <Row k="Model" v={<span className="font-mono">{config.runtime.gemini.model}</span>} />
            <Row k="Glas" v={config.runtime.gemini.voice} />
            <Row k="Temperatura" v={config.runtime.gemini.temperature} />
            <Row k="Režim" v={config.runtime.echoMode ? <Badge tone="warn">ECHO</Badge> : <Badge tone="ok">Gemini</Badge>} />
            <Row
              k="Katalog"
              v={<span className="font-mono">{config.runtime.catalog.baseUrl}{config.runtime.catalog.endpoint}</span>}
            />
            <Row
              k="Firebase"
              v={
                config.runtime.firebase.configured ? (
                  <Badge tone="ok">povezan</Badge>
                ) : (
                  <Badge tone="warn">isključen</Badge>
                )
              }
            />
          </Panel>

          <Panel title="Firebase Realtime Database">
            <Row
              k="Status"
              v={
                config.runtime.firebase.configured ? (
                  <Badge tone="ok">povezan</Badge>
                ) : (
                  <Badge tone="bad">nije podešen</Badge>
                )
              }
            />
            <Row
              k="Baza"
              v={<span className="font-mono text-[11px] break-all">{config.runtime.firebase.databaseUrl || '—'}</span>}
            />
            <Row k="Sadržaj" v="samo namještaj i kućne potrepštine" />
            <Row k="Nikad se ne šalje" v="tehnika, auto dijelovi, kablovi, diskovi" />
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                onClick={syncFirebase}
                disabled={fbBusy || !config.runtime.firebase.configured}
                className="btn-primary"
              >
                {fbBusy ? 'Šaljem…' : 'Pošalji katalog u Firebase'}
              </button>
              {fbMessage && (
                <span className={`text-[12px] ${fbMessage.tone === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fbMessage.text}
                </span>
              )}
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
              Lokalna SQLite baza ostaje glavni izvor za AI pretragu (brža je i radi bez interneta).
              Firebase je kopija za panel i aplikacije.
            </p>
          </Panel>

          <Panel title="Napomena o transkriptima">
            <p className="text-[13px] leading-relaxed text-slate-400">
              Transkripti se čuvaju lokalno u SQLite bazi{config.runtime.privacy.storeTranscripts ? '' : ' — trenutno isključeno'}. Retencija:{' '}
              <span className="font-mono text-slate-300">
                {config.runtime.privacy.retentionDays > 0 ? `${config.runtime.privacy.retentionDays} dana` : 'bez brisanja'}
              </span>
              . Ne sadrže lične podatke osim onoga što kupac sam kaže u razgovoru.
            </p>
            <p className="mt-3 text-[12px] text-slate-500">
              Postavke važe za nove pozive. Aktivni poziv zadržava postavke sa početka razgovora.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
