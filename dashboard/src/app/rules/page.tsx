'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { AiRule, AiRuleInput } from '@/lib/types';
import { Badge, Empty, Panel, Spinner } from '@/components/ui';

const EMPTY_FORM: AiRuleInput = { title: '', triggers: '', answer: '', priority: 0, enabled: true };

export default function RulesPage() {
  const [rules, setRules] = useState<AiRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<AiRuleInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [testText, setTestText] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.rules();
      setRules(res.rules);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Greška');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    if (!form.title.trim() || !form.answer.trim()) {
      setMessage({ tone: 'bad', text: 'Naziv i tekst pravila su obavezni.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (editingId) await api.updateRule(editingId, form);
      else await api.createRule(form);
      setMessage({ tone: 'ok', text: editingId ? 'Pravilo sačuvano.' : 'Pravilo dodano.' });
      setForm(EMPTY_FORM);
      setEditingId(null);
      await load();
    } catch (err) {
      setMessage({ tone: 'bad', text: err instanceof Error ? err.message : 'Nije uspjelo' });
    } finally {
      setBusy(false);
    }
  };

  const edit = (rule: AiRule) => {
    setEditingId(rule.id);
    setForm({
      title: rule.title,
      triggers: rule.triggers,
      answer: rule.answer,
      priority: rule.priority,
      enabled: Boolean(rule.enabled),
    });
    setMessage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggle = async (rule: AiRule) => {
    await api.updateRule(rule.id, { enabled: !rule.enabled });
    await load();
  };

  const remove = async (rule: AiRule) => {
    if (!window.confirm(`Obrisati pravilo "${rule.title}"?`)) return;
    await api.deleteRule(rule.id);
    await load();
  };

  const test = async () => {
    if (!testText.trim()) return;
    try {
      const res = await api.testRules(testText);
      setTestResult(
        res.matched.length
          ? `Aktivira se: ${res.matched.map((m) => m.title).join(', ')}`
          : 'Nijedno pravilo se ne aktivira za ovu rečenicu.',
      );
    } catch {
      setTestResult('Test nije uspio.');
    }
  };

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="flex items-center gap-3 text-xl font-semibold tracking-tight text-fg">
          <span className="h-5 w-1 rounded-full bg-brand-600 shadow-[0_0_14px_2px_rgba(233,36,46,0.6)]" />
          Pravila za AI
        </h1>
        <p className="mt-1 text-[13px] text-slate-400">
          Napišite kako se asistentica ponaša u određenim situacijama. Pravila imaju prednost nad njenim opštim
          uputstvima i važe za svaki novi poziv.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Panel title={editingId ? `Uređivanje pravila #${editingId}` : 'Novo pravilo'}>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-slate-400">Naziv pravila</label>
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="npr. Nemamo poslovnicu (salon)"
                className="w-full rounded-md border border-white/10 bg-ink-800 px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-accent/50"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-slate-400">Šta asistentica kaže</label>
              <textarea
                value={form.answer}
                onChange={(e) => setForm({ ...form, answer: e.target.value })}
                rows={6}
                placeholder="Poštovani, nemamo salon — prodaja ide preko web shopa uz dostavu..."
                className="w-full resize-y rounded-md border border-white/10 bg-ink-800 px-3 py-2 text-[13px] leading-relaxed text-slate-100 outline-none focus:border-accent/50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Pišite kako hoćete — i kao poruku („Poštovani… Srdačan pozdrav“). Asistentica će sadržaj izgovoriti
                telefonski, bez pozdrava i potpisa.
              </p>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="mt-2 text-[11px] text-slate-500 underline decoration-dotted hover:text-slate-300"
              >
                {showAdvanced ? 'Sakrij napredno' : 'Napredno (ključne riječi — AI ih sama pravi)'}
              </button>
              {showAdvanced && (
                <div className="mt-2">
                  <input
                    value={form.triggers}
                    onChange={(e) => setForm({ ...form, triggers: e.target.value })}
                    placeholder="ostavi prazno — AI popunjava sama"
                    className="w-full rounded-md border border-white/10 bg-ink-800 px-3 py-2 font-mono text-[11px] text-slate-300 outline-none focus:border-accent/50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Služi samo kao podsjetnik tokom poziva. Asistentica ionako razumije smisao rečenice.
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center gap-4">
              <div className="flex-1">
                <label className="mb-1 block text-[12px] font-medium text-slate-400">Prioritet (veći = važniji)</label>
                <input
                  type="number"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })}
                  className="w-28 rounded-md border border-white/10 bg-ink-800 px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-accent/50"
                />
              </div>
              <label className="flex items-center gap-2 pt-5 text-[13px] text-slate-300">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-white/20 bg-ink-800"
                />
                Uključeno
              </label>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="rounded-md bg-accent px-4 py-2 text-[13px] font-semibold text-ink-950 hover:brightness-110 disabled:opacity-50"
              >
                {busy ? 'Snimam…' : editingId ? 'Sačuvaj izmjene' : 'Dodaj pravilo'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                  }}
                  className="rounded-md border border-white/10 px-3 py-2 text-[13px] text-slate-300 hover:bg-white/[0.04]"
                >
                  Otkaži
                </button>
              )}
              {message && (
                <span className={`text-[12px] ${message.tone === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {message.text}
                </span>
              )}
            </div>
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel title="Provjera pravila">
            <p className="mb-3 text-[12px] text-slate-400">Upišite rečenicu kupca i provjerite koje bi se pravilo aktiviralo.</p>
            <div className="flex gap-2">
              <input
                value={testText}
                onChange={(e) => setTestText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void test()}
                placeholder="Imate li poslovnicu u Sarajevu?"
                className="flex-1 rounded-md border border-white/10 bg-ink-800 px-3 py-2 text-[13px] text-slate-100 outline-none focus:border-accent/50"
              />
              <button
                type="button"
                onClick={test}
                className="rounded-md border border-white/10 px-3 py-2 text-[13px] text-slate-200 hover:bg-white/[0.04]"
              >
                Provjeri
              </button>
            </div>
            {testResult && <p className="mt-3 text-[12px] text-accent">{testResult}</p>}
          </Panel>

          <Panel title="Kako se pravila koriste">
            <ul className="space-y-2 text-[12px] leading-relaxed text-slate-400">
              <li>• Sva uključena pravila asistentica dobija na početku razgovora.</li>
              <li>• Kada kupac izgovori ključnu riječ, asistentica dobija i podsjetnik usred razgovora.</li>
              <li>• Za cijene i stanje i dalje važi baza proizvoda — pravilo ne može izmisliti cijenu.</li>
              <li>• Izmjene važe od sljedećeg poziva.</li>
            </ul>
          </Panel>
        </div>
      </div>

      <Panel title={`Postojeća pravila (${rules.length})`}>
        {loading ? (
          <div className="flex items-center gap-2 text-[13px] text-slate-400">
            <Spinner /> Učitavam…
          </div>
        ) : error ? (
          <p className="text-[13px] text-rose-400">{error}</p>
        ) : rules.length === 0 ? (
          <Empty>Nema pravila. Dodajte prvo pravilo lijevo.</Empty>
        ) : (
          <div className="space-y-3">
            {rules.map((rule) => (
              <div key={rule.id} className="rounded-lg border border-white/[0.07] bg-ink-800/40 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-slate-100">{rule.title}</span>
                  {rule.enabled ? <Badge tone="ok">uključeno</Badge> : <Badge tone="warn">isključeno</Badge>}
                  <span className="text-[11px] text-slate-500">prioritet {rule.priority}</span>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => edit(rule)}
                      className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-slate-300 hover:bg-white/[0.05]"
                    >
                      Uredi
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggle(rule)}
                      className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-slate-300 hover:bg-white/[0.05]"
                    >
                      {rule.enabled ? 'Isključi' : 'Uključi'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(rule)}
                      className="rounded-md border border-rose-500/30 px-2.5 py-1 text-[12px] text-rose-300 hover:bg-rose-500/10"
                    >
                      Obriši
                    </button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-300">{rule.answer}</p>
                <p className="mt-2 text-[11px] text-slate-500">
                  AI prepoznaje: {rule.triggers.trim() || 'bilo koju formulaciju (ključne riječi nijesu zadate)'}
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
