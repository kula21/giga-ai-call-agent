'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, formatDateTime, formatPrice } from '@/lib/api';
import type { ProductRow, StatusResponse } from '@/lib/types';
import { Badge, Empty, PageHeader, Panel, Spinner, Stat } from '@/components/ui';
import { TabBar } from '@/components/TabBar';

export default function ProductsPage() {
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [stats, setStats] = useState<StatusResponse['catalog'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Array<{ product_type: string; count: number }>>([]);

  const load = useCallback(
    async (q: string) => {
      setLoading(true);
      try {
        const res = await api.products(q, 40);
        setProducts(res.products);
        setStats(res.stats);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Greška');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load('');
    api
      .categories()
      .then((r) => setCategories(r.categories.slice(0, 18)))
      .catch(() => setCategories([]));
  }, [load]);

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    void load(query);
  };

  const sync = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await api.syncProducts();
      setSyncMessage(
        res.ok
          ? `Sinhronizovano ${res.products} proizvoda (${res.pages} stranica, ${(res.durationMs / 1000).toFixed(1)} s).`
          : `Greška: ${res.error}`,
      );
      await load(query);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Sinhronizacija nije uspjela');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        tag="katalog"
        title="Baza proizvoda"
        subtitle="Isključivo javna ponuda sa giga.ba. AI odgovara samo iz ovih podataka."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <TabBar
              tabs={[
                { href: '/products', label: 'Katalog' },
                { href: '/orders', label: 'Narudžbe' },
              ]}
            />
            <button className="btn-primary" onClick={sync} disabled={syncing}>
              {syncing ? <Spinner /> : null}
              Osvježi sa giga.ba
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Proizvoda u bazi" value={stats?.products ?? 0} />
        <Stat label="Kategorija" value={stats?.categories ?? 0} />
        <Stat
          label="Zadnja sinhronizacija"
          value={stats?.lastSync?.finished_at ? formatDateTime(String(stats.lastSync.finished_at)) : '—'}
          hint={stats?.lastSync?.status ? `status: ${String(stats.lastSync.status)}` : undefined}
        />
        <Stat label="Izvor" value="giga.ba" hint="javni Shopify JSON" />
      </div>

      {syncMessage && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-300">{syncMessage}</div>
      )}

      <Panel
        title="Pretraga"
        right={loading ? <Spinner /> : <Badge tone="idle">{products.length} rezultata</Badge>}
      >
        <form onSubmit={search} className="flex flex-wrap gap-2">
          <input
            className="input flex-1"
            placeholder="Npr. komoda bijela, vrtna stolica, radni sto…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn-ghost" type="submit">
            Traži
          </button>
          {query && (
            <button
              className="btn-ghost"
              type="button"
              onClick={() => {
                setQuery('');
                void load('');
              }}
            >
              Očisti
            </button>
          )}
        </form>

        {categories.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c.product_type}
                onClick={() => {
                  setQuery(c.product_type);
                  void load(c.product_type);
                }}
                className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-400 hover:border-accent/30 hover:text-accent"
              >
                {c.product_type} <span className="text-slate-600">{c.count}</span>
              </button>
            ))}
          </div>
        )}
      </Panel>

      {error ? (
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>
      ) : products.length === 0 ? (
        <Empty>Nema rezultata. Ako je baza prazna, klikni „Osvježi sa giga.ba“.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => (
            <article key={p.id} className="panel flex gap-3 p-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-white/[0.04]">
                {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <a
                    href={p.product_url}
                    target="_blank"
                    rel="noreferrer"
                    className="line-clamp-2 text-[13px] font-medium leading-snug text-slate-100 hover:text-accent"
                  >
                    {p.title}
                  </a>
                  <span className="shrink-0 font-mono text-[13px] text-accent">{formatPrice(p.price, p.currency)}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                  {p.product_type && <span className="truncate">{p.product_type}</span>}
                  <span>·</span>
                  <Badge tone={p.available ? 'ok' : 'idle'}>{p.available ? 'dostupno' : 'nije dostupno'}</Badge>
                  {p.sku && <span className="font-mono text-slate-600">{p.sku}</span>}
                </div>
                <div className="mt-1 truncate text-[10px] text-slate-600">
                  izvor: {p.source_url} · preuzeto {formatDateTime(p.fetched_at)}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
