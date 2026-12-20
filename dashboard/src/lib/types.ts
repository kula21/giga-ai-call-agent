export interface StatusResponse {
  gateway: {
    ok: boolean;
    uptimeMs: number;
    version: string;
    echoMode: boolean;
    activeCalls: number;
    httpPort: number;
  };
  asterisk: {
    ariConnected: boolean;
    ariState: string;
    ariUrl: string;
    app: string;
    version: string | null;
    startupTime: string | null;
    error: string | null;
    endpoints: Array<{ technology: string; resource: string; state: string }>;
    sipPort: number;
  };
  gemini: {
    configured: boolean;

    lastError?: string | null;
    hint?: string | null;
    errorAt?: number | null;
    model: string;
    voice: string;
    languageCode: string | null;
    temperature: number;
    inputTranscription: boolean;
    outputTranscription: boolean;
    state: string;
    note: string;
  };
  catalog: {
    products: number;
    categories: number;
    lastSync: { finished_at?: string; status?: string; products_count?: number } | null;
  };
  calls: {
    active: CallSnapshot[];
    total: number;
    today: number;
    avgDurationMs: number;
  };
  database: { ok: boolean };
  potrosnja?: { poziva: number; tokens_in: number; tokens_out: number; minuta: number };
  firebase: { enabled: boolean; configured: boolean; databaseUrl: string | null; note: string };
  privacy: { storeTranscripts: boolean; retentionDays: number };
}

export interface OrderItem {
  naziv: string;
  kolicina: number;
  cijena?: number | null;
}

export interface Order {
  id: number;
  call_id: string | null;
  ime: string;
  prezime: string;
  telefon: string;
  adresa: string | null;
  postanski_broj: string | null;
  grad: string | null;
  proizvodi: OrderItem[];
  napomena: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface OrderStats {
  total: number;
  novo: number;
  obradeno: number;
}

export interface AiRule {
  id: number;
  title: string;
  triggers: string;
  answer: string;
  priority: number;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AiRuleInput {
  title: string;
  triggers: string;
  answer: string;
  priority: number;
  enabled: boolean;
}

export interface CallSnapshot {
  id: string;
  callerNumber: string | null;
  callerName: string | null;
  phase: 'starting' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';
  mode: 'gemini' | 'echo';
  startedAt: string;
  durationMs: number;
  turns: number;
  toolCalls: number;
  transferRequested: boolean;
  geminiState: string | null;
  error: string | null;
  metrics: {
    rtpIn: number;
    rtpOut: number;
    inboundLevel: number;
    lastAudioFromUserMs: number | null;
    lastAudioToUserMs: number | null;
    audioPath: 'waiting' | 'ok';
  };
}

export interface CallRecord {
  id: string;
  started_at: string;
  ended_at: string | null;
  duration_ms: number | null;
  caller_number: string | null;
  caller_name: string | null;
  status: string;
  mode: string;
  channel_id: string | null;
  bridge_id: string | null;
  tool_calls: number;
  error: string | null;
}

export interface MessageRecord {
  id: number;
  call_id: string;
  ts: string;
  role: string;
  text: string | null;
  tool_name: string | null;
}

export interface ProductRow {
  id: number;
  external_id: string;
  handle: string;
  title: string;
  vendor: string | null;
  product_type: string | null;
  tags: string | null;
  description: string | null;
  price: number | null;
  currency: string | null;
  available: number;
  sku: string | null;
  image_url: string | null;
  product_url: string;
  source_url: string;
  source_updated_at: string | null;
  fetched_at: string;
}

export interface AssistantSettings {
  name: string;
  companyName: string;
  openingMessage: string;
  language: string;
  voice: string;
  model: string;
  systemPrompt: string;
}

export interface ConfigResponse {
  settings: AssistantSettings;
  defaults: AssistantSettings;
  runtime: {
    gemini: { configured: boolean; model: string; voice: string; languageCode: string | null; temperature: number };
    echoMode: boolean;
    ari: { url: string; app: string; externalHost: string };
    catalog: { baseUrl: string; endpoint: string; refreshMinutes: number };
    privacy: { storeTranscripts: boolean; retentionDays: number };
    firebase: { enabled: boolean; databaseUrl: string; configured: boolean };
    publicBaseUrl: string;
  };
  availableVoices: string[];
}

export type LiveEvent =
  | { type: 'hello'; payload: { activeCalls: CallSnapshot[] } }
  | { type: 'call.started'; payload: CallSnapshot }
  | { type: 'call.update'; payload: CallSnapshot }
  | { type: 'call.ended'; payload: { callId: string; reason: string; durationMs: number } }
  | { type: 'call.transcript'; payload: { callId: string; role: 'user' | 'assistant'; text: string; finished: boolean } }
  | { type: 'call.tool'; payload: { name: string; args: Record<string, unknown> } }
  | { type: 'call.interrupted'; payload: { callId: string; at: number } }
  | { type: 'call.transfer'; payload: { callId: string; reason: string } }
  | { type: 'call.level'; payload: { callId: string; level: number } };
