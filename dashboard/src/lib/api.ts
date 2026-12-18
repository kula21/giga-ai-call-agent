import type {
  AiRule,
  Order,
  AiRuleInput,
  OrderStats,
  AssistantSettings,
  CallRecord,
  ConfigResponse,
  MessageRecord,
  ProductRow,
  StatusResponse,
} from './types';

/**
 * Adresa gateway-a.
 *
 * Podrazumijevano: `/api/gw` — dakle ISTO PORIJEKLO, kroz Next-ov proxy
 * (`app/api/gw/[...path]/route.ts`). Zato panel radi i lokalno i sa drugog
 * računara u mreži (i preko tunela), a gateway ne mora biti otvoren za spolja.
 *
 * Ako želiš da browser ide direktno na gateway (stari način), postavi
 * NEXT_PUBLIC_GATEWAY_URL=http://<host>:4001 — tada mora raditi CORS.
 */
export const GATEWAY_URL = (
  process.env.NEXT_PUBLIC_GATEWAY_URL?.replace(/\/+$/, '') || '/api/gw'
);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    ...init,
    // charset=utf-8 je obavezan da naša slova (č/ć/š/ž/đ) stignu tačno kako su upisana
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(init?.headers ?? {}) },
    cache: 'no-store',
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error((data && (data.error || data.message)) || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  status: () => request<StatusResponse>('/api/status'),
  health: () => request<{ ok: boolean; uptimeMs: number }>('/api/health'),

  calls: (limit = 50) =>
    request<{ calls: CallRecord[]; stats: { total: number; today: number; avgDurationMs: number } }>(
      `/api/calls?limit=${limit}`,
    ),
  call: (id: string) => request<{ call: CallRecord; messages: MessageRecord[] }>(`/api/calls/${id}`),
  activeCalls: () => request<{ calls: StatusResponse['calls']['active'] }>('/api/calls/active'),
  hangup: (id: string) => request<{ ok: boolean }>(`/api/calls/${id}/hangup`, { method: 'POST' }),
  originate: (extension: string) =>
    request<{ ok: boolean; channelId: string }>('/api/calls/originate', {
      method: 'POST',
      body: JSON.stringify({ extension }),
    }),

  config: () => request<ConfigResponse>('/api/config'),
  saveConfig: (patch: Partial<AssistantSettings>) =>
    request<{ ok: boolean; settings: AssistantSettings }>('/api/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  resetConfig: () =>
    request<{ ok: boolean; settings: AssistantSettings }>('/api/config/reset', { method: 'POST' }),
  testGemini: () =>
    request<{ ok: boolean; state?: string; model?: string; latencyMs?: number; error?: string; hint?: string }>(
      '/api/gemini/test',
      { method: 'POST' },
    ),

  products: (q: string, limit = 40) =>
    request<{ products: ProductRow[]; stats: StatusResponse['catalog'] }>(
      `/api/products?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  categories: () => request<{ categories: Array<{ product_type: string; count: number }> }>('/api/products/categories'),
  syncProducts: () =>
    request<{ ok: boolean; products: number; pages: number; durationMs: number; error?: string }>(
      '/api/products/sync',
      { method: 'POST' },
    ),
  knowledge: () => request<Record<string, unknown>>('/api/knowledge'),
  orders: () => request<{ orders: Order[]; stats: OrderStats }>('/api/orders'),
  setOrderStatus: (id: number, status: string) =>
    request<{ ok: boolean; order: Order }>(`/api/orders/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),
  deleteOrder: (id: number) => request<{ ok: boolean }>(`/api/orders/${id}`, { method: 'DELETE' }),
  rules: () => request<{ rules: AiRule[] }>('/api/rules'),
  createRule: (input: AiRuleInput) =>
    request<{ ok: boolean; rule: AiRule }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateRule: (id: number, input: Partial<AiRuleInput>) =>
    request<{ ok: boolean; rule: AiRule }>(`/api/rules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteRule: (id: number) => request<{ ok: boolean }>(`/api/rules/${id}`, { method: 'DELETE' }),
  testRules: (text: string) =>
    request<{ matched: Array<{ id: number; title: string }> }>('/api/rules/test', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  firebaseSync: () =>
    request<{ ok: boolean; sent: number; excluded: number; error?: string }>('/api/firebase/sync', {
      method: 'POST',
    }),
};

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('bs-BA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPrice(price: number | null, currency: string | null): string {
  if (price === null) return '—';
  return `${price.toLocaleString('bs-BA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${
    currency === 'BAM' ? 'KM' : (currency ?? '')
  }`;
}
