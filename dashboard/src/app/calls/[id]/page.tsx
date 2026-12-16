'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, formatDateTime, formatDuration } from '@/lib/api';
import type { CallRecord, MessageRecord } from '@/lib/types';
import { Badge, Panel, Row, Spinner } from '@/components/ui';

function roleStyle(role: string): { label: string; cls: string } {
  switch (role) {
    case 'user':
      return { label: 'Kupac', cls: 'bg-white/[0.05] text-slate-200' };
    case 'assistant':
      return { label: 'AI asistentica', cls: 'bg-accent/10 text-accent/90 ring-1 ring-inset ring-accent/15' };
    case 'tool':
      return { label: 'Alat', cls: 'bg-sky-400/10 text-sky-200 ring-1 ring-inset ring-sky-400/20 font-mono text-[11px]' };
    default:
      return { label: 'Sistem', cls: 'bg-amber-400/10 text-amber-200 ring-1 ring-inset ring-amber-400/20' };
  }
}

export default function CallDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [call, setCall] = useState<CallRecord | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    api
      .call(id)
      .then((res) => {
        setCall(res.call);
        setMessages(res.messages);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Greška'))
      .finally(() => setLoading(false));
  }, [id]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link href="/calls" className="text-xs text-slate-500 hover:text-slate-300">
            ← Historija poziva
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-100">Transkript razgovora</h1>
          <p className="mt-1 font-mono text-xs text-slate-500">{id}</p>
        </div>
        {call && (
          <div className="flex items-center gap-2">
            <Badge tone={call.mode === 'echo' ? 'warn' : 'ok'}>{call.mode.toUpperCase()}</Badge>
            <Badge tone={call.status === 'completed' ? 'ok' : call.status === 'error' ? 'bad' : 'warn'}>
              {call.status}
            </Badge>
          </div>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Spinner /> Učitavam…
        </div>
      )}
      {error && <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}

      {call && (
        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          <Panel title="Razgovor" bodyClassName="p-5">
            {messages.length === 0 ? (
              <p className="text-sm text-slate-500">
                Nema transkripta. {call.mode === 'echo' ? 'Echo režim ne pravi transkript.' : 'Transkript nije uključen ili poziv nije imao govora.'}
              </p>
            ) : (
              <ol className="space-y-3">
                {messages.map((m) => {
                  const st = roleStyle(m.role);
                  const isTool = m.role === 'tool';
                  return (
                    <li key={m.id} className={`flex flex-col gap-1 ${m.role === 'user' ? 'items-start' : 'items-end'}`}>
                      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
                        <span>{st.label}</span>
                        {m.tool_name && <span className="font-mono text-sky-300/80">{m.tool_name}</span>}
                        <span className="font-mono">
                          {new Date(m.ts).toLocaleTimeString('bs-BA', { hour12: false })}
                        </span>
                      </div>
                      <div
                        className={`max-w-[92%] whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${st.cls}`}
                      >
                        {isTool ? <pre className="whitespace-pre-wrap">{m.text}</pre> : m.text}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>

          <Panel title="Detalji">
            <Row k="Pozivaoc" v={call.caller_number || call.caller_name || '—'} />
            <Row k="Početak" v={formatDateTime(call.started_at)} />
            <Row k="Kraj" v={formatDateTime(call.ended_at)} />
            <Row k="Trajanje" v={formatDuration(call.duration_ms)} />
            <Row k="Status" v={call.status} />
            <Row k="Režim" v={call.mode} />
            <Row k="Poziva alata" v={call.tool_calls} />
            <Row k="Kanal" v={<span className="text-[11px]">{call.channel_id ?? '—'}</span>} />
            {call.error && (
              <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[11px] text-red-300">{call.error}</p>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
