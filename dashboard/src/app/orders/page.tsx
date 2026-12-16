'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { Order, OrderStats } from '@/lib/types';
import { Badge, Empty, PageHeader, Panel, Spinner } from '@/components/ui';
import { TabBar } from '@/components/TabBar';

const STATUS_LABEL: Record<string, string> = {
  novo: 'Novo',
  obradeno: 'Obrađeno',
  otkazano: 'Otkazano',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('bs-BA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.orders();
      setOrders(res.orders);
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
  }, [load]);

  const setStatus = async (order: Order, status: string) => {
    await api.setOrderStatus(order.id, status);
    await load();
  };

  const remove = async (order: Order) => {
    if (!window.confirm(`Obrisati narudžbu #${order.id} (${order.ime} ${order.prezime})?`)) return;
    await api.deleteOrder(order.id);
    await load();
  };

  return (
    <div className="space-y-6 p-8">
      <TabBar
        tabs={[
          { href: '/products', label: 'Baza proizvoda' },
          { href: '/orders', label: 'Narudžbe', badge: stats?.novo },
        ]}
      />

      <PageHeader
        tag="03 · prodaja"
        title="Narudžbe telefonom"
        subtitle="Sve što kupac naruči u pozivu — ime, prezime, telefon i proizvodi — zapisuje se ovdje automatski."
      />

      {stats && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Ukupno narudžbi', value: stats.total },
            { label: 'Novih (čeka obradu)', value: stats.novo },
            { label: 'Obrađenih', value: stats.obradeno },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-white/[0.07] bg-ink-800/40 px-4 py-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">{s.label}</div>
              <div className="mt-1 text-2xl font-semibold text-slate-100">{s.value}</div>
            </div>
          ))}
        </div>
      )}

      <Panel title={`Lista narudžbi (${orders.length})`}>
        {loading ? (
          <div className="flex items-center gap-2 text-[13px] text-slate-400">
            <Spinner /> Učitavam…
          </div>
        ) : error ? (
          <p className="text-[13px] text-rose-400">{error}</p>
        ) : orders.length === 0 ? (
          <Empty>
            Još nema narudžbi. Kada kupac u pozivu naruči, ovdje se pojavi ime, prezime, telefon i proizvodi.
          </Empty>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const total = order.proizvodi.reduce((a, p) => a + (p.cijena ?? 0) * (p.kolicina ?? 1), 0);
              return (
                <div key={order.id} className="rounded-lg border border-white/[0.07] bg-ink-800/40 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-slate-100">
                      #{order.id} · {order.ime} {order.prezime}
                    </span>
                    <Badge tone={order.status === 'novo' ? 'warn' : order.status === 'obradeno' ? 'ok' : 'idle'}>
                      {STATUS_LABEL[order.status] ?? order.status}
                    </Badge>
                    <span className="text-[11px] text-slate-500">{formatDate(order.created_at)}</span>
                    <div className="ml-auto flex items-center gap-2">
                      {order.status !== 'obradeno' && (
                        <button
                          type="button"
                          onClick={() => void setStatus(order, 'obradeno')}
                          className="rounded-md border border-emerald-500/30 px-2.5 py-1 text-[12px] text-emerald-300 hover:bg-emerald-500/10"
                        >
                          Označi obrađeno
                        </button>
                      )}
                      {order.status !== 'otkazano' && (
                        <button
                          type="button"
                          onClick={() => void setStatus(order, 'otkazano')}
                          className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-slate-300 hover:bg-white/[0.05]"
                        >
                          Otkaži
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void remove(order)}
                        className="rounded-md border border-rose-500/30 px-2.5 py-1 text-[12px] text-rose-300 hover:bg-rose-500/10"
                      >
                        Obriši
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 grid gap-2 text-[13px] text-slate-300 sm:grid-cols-2">
                    <div>
                      <span className="text-slate-500">Telefon: </span>
                      <a href={`tel:${order.telefon}`} className="font-mono text-accent hover:underline">
                        {order.telefon}
                      </a>
                    </div>
                    <div>
                      <span className="text-slate-500">Ukupno: </span>
                      {total > 0 ? `${total.toFixed(2)} KM` : '—'}
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500">Adresa: </span>
                      {order.adresa ? order.adresa : <span className="text-amber-300">nije uzeta</span>}
                      {order.postanski_broj ? `, ${order.postanski_broj}` : ''}
                      {order.grad ? ` ${order.grad}` : ''}
                    </div>
                  </div>

                  {order.proizvodi.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[13px] text-slate-300">
                      {order.proizvodi.map((p, i) => (
                        <li key={`${order.id}-${i}`} className="flex justify-between gap-3">
                          <span>
                            {p.kolicina ?? 1} × {p.naziv}
                          </span>
                          {p.cijena ? <span className="text-slate-400">{p.cijena} KM</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}

                  {order.napomena && (
                    <p className="mt-2 rounded-md bg-white/[0.03] px-3 py-2 text-[12px] text-slate-300">
                      <span className="text-slate-500">Napomena: </span>
                      {order.napomena}
                    </p>
                  )}

                  {order.call_id && (
                    <p className="mt-2 text-[11px] text-slate-500">
                      Iz poziva:{' '}
                      <Link href={`/calls/${order.call_id}`} className="text-accent hover:underline">
                        {order.call_id}
                      </Link>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
