'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, formatDateTime, formatDuration } from '@/lib/api';
import type { CallRecord } from '@/lib/types';
import { Badge, Empty, Panel, Spinner, Stat } from '@/components/ui';

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'idle'> = {
  completed: 'ok',
  active: 'warn',
  error: 'bad',
  interrupted: 'warn',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'Završen',
  active: 'U toku',
  error: 'Greška',
  interrupted: 'Prekinut',
};

export default function CallsPage() {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [stats, setStats] = useState({ total: 0, today: 0, avgDurationMs: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.calls(100);
      setCalls(res.calls);
      setStats(res.stats);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Greška');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-3 text-xl font-semibold tracking-tight text-fg">
          <span className="h-5 w-1 rounded-full bg-brand-600 shadow-[0_0_14px_2px_rgba(233,36,46,0.6)]" />
          Historija poziva
        </h1>
        <p className="mt-1 text-sm text-slate-500">Testni pozivi, trajanje i transkripti (lokalna baza).</p>
      </header>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Ukupno poziva" value={stats.total} />
        <Stat label="Danas" value={stats.today} />
        <Stat label="Prosječno trajanje" value={formatDuration(stats.avgDurationMs)} />
      </div>

      <Panel title="Pozivi" right={loading ? <Spinner /> : <Badge tone="idle">{calls.length}</Badge>} bodyClassName="p-0">
        {error ? (
          <div className="px-5 py-8 text-center text-sm text-red-300">{error}</div>
        ) : calls.length === 0 ? (
          <div className="p-5">
            <Empty>Još nema poziva. Pozovi ekstenziju 600 iz softphone-a.</Empty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3 font-medium">Vrijeme</th>
                  <th className="px-3 py-3 font-medium">Pozivaoc</th>
                  <th className="px-3 py-3 font-medium">Trajanje</th>
                  <th className="px-3 py-3 font-medium">Režim</th>
                  <th className="px-3 py-3 font-medium">Alati</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id} className="border-b border-white/[0.03] transition-colors hover:bg-white/[0.03]">
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-[13px] text-slate-300">
                      {formatDateTime(c.started_at)}
                    </td>
                    <td className="px-3 py-3 text-slate-300">{c.caller_number || c.caller_name || '—'}</td>
                    <td className="px-3 py-3 font-mono text-[13px] tabular-nums text-slate-300">
                      {formatDuration(c.duration_ms)}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={c.mode === 'echo' ? 'warn' : 'ok'}>{c.mode.toUpperCase()}</Badge>
                    </td>
                    <td className="px-3 py-3 font-mono text-[13px] text-slate-400">{c.tool_calls}</td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS_TONE[c.status] ?? 'idle'}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link href={`/calls/${c.id}`} className="text-xs font-medium text-accent hover:underline">
                        Transkript →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
