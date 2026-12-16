'use client';

import { useEffect, useRef, useState } from 'react';
import { GATEWAY_URL } from '@/lib/api';
import type { CallSnapshot, LiveEvent } from '@/lib/types';

export interface TranscriptLine {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  text: string;
  at: number;
}

export interface LiveState {
  connected: boolean;
  activeCalls: CallSnapshot[];
  transcripts: Record<string, TranscriptLine[]>;
  events: Array<{ type: string; label: string; at: number }>;
  lastTool: { name: string; at: number } | null;
  level: { callId: string; level: number; at: number } | null;
  interruptedAt: number | null;
}

const LEVEL_MAX = 100;

/** WebSocket veza prema gateway-u + lokalno stanje za live prikaz. */
export function useLive(): LiveState {
  const [state, setState] = useState<LiveState>({
    connected: false,
    activeCalls: [],
    transcripts: {},
    events: [],
    lastTool: null,
    level: null,
    interruptedAt: null,
  });
  const retryRef = useRef<number>(0);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const url = `${GATEWAY_URL.replace(/^http/, 'ws')}/api/live`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        retryRef.current = 0;
        setState((s) => ({ ...s, connected: true }));
      };

      ws.onmessage = (ev) => {
        let msg: LiveEvent;
        try {
          msg = JSON.parse(ev.data as string) as LiveEvent;
        } catch {
          return;
        }
        const at = Date.now();
        setState((s) => {
          switch (msg.type) {
            case 'hello':
              return { ...s, activeCalls: msg.payload.activeCalls };
            case 'call.started':
              return {
                ...s,
                activeCalls: [...s.activeCalls.filter((c) => c.id !== msg.payload.id), msg.payload],
                transcripts: { ...s.transcripts, [msg.payload.id]: [] },
                events: [{ type: 'call.started', label: `Poziv primljen (${msg.payload.mode})`, at }, ...s.events].slice(0, 40),
              };
            case 'call.update': {
              const exists = s.activeCalls.some((c) => c.id === msg.payload.id);
              return {
                ...s,
                activeCalls: exists
                  ? s.activeCalls.map((c) => (c.id === msg.payload.id ? msg.payload : c))
                  : [...s.activeCalls, msg.payload],
              };
            }
            case 'call.ended':
              return {
                ...s,
                activeCalls: s.activeCalls.filter((c) => c.id !== msg.payload.callId),
                events: [
                  {
                    type: 'call.ended',
                    label: `Poziv završen (${Math.round((msg.payload.durationMs ?? 0) / 1000)} s, ${msg.payload.reason})`,
                    at,
                  },
                  ...s.events,
                ].slice(0, 40),
              };
            case 'call.transcript': {
              const list = [...(s.transcripts[msg.payload.callId] ?? [])];
              const last = list[list.length - 1];
              if (last && last.role === msg.payload.role && !msg.payload.finished) {
                list[list.length - 1] = { ...last, text: msg.payload.text, at };
              } else {
                list.push({
                  id: `${msg.payload.callId}-${at}-${list.length}`,
                  role: msg.payload.role,
                  text: msg.payload.text,
                  at,
                });
              }
              return { ...s, transcripts: { ...s.transcripts, [msg.payload.callId]: list.slice(-200) } };
            }
            case 'call.tool':
              return {
                ...s,
                lastTool: { name: msg.payload.name, at },
                events: [{ type: 'call.tool', label: `AI pozvao alat: ${msg.payload.name}`, at }, ...s.events].slice(0, 40),
              };
            case 'call.interrupted':
              return {
                ...s,
                interruptedAt: at,
                events: [{ type: 'call.interrupted', label: 'Korisnik prekinuo AI (barge-in)', at }, ...s.events].slice(0, 40),
              };
            case 'call.transfer':
              return {
                ...s,
                events: [{ type: 'call.transfer', label: `Zahtjev za zaposlenika: ${msg.payload.reason}`, at }, ...s.events].slice(0, 40),
              };
            case 'call.level':
              return { ...s, level: { callId: msg.payload.callId, level: msg.payload.level, at } };
            default:
              return s;
          }
        });
      };

      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (closed) return;
        const delay = Math.min(1000 * 2 ** retryRef.current, 8000);
        retryRef.current += 1;
        timer = setTimeout(connect, delay);
      };
      ws.onerror = () => ws?.close();
    };

    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, []);

  // Nivo iz posljednjeg događaja "izblijedi" ako nema novih
  useEffect(() => {
    if (!state.level) return;
    const t = setTimeout(() => setState((s) => ({ ...s, level: null })), 1200);
    return () => clearTimeout(t);
  }, [state.level]);

  return state;
}

export const LEVEL_FLOOR = LEVEL_MAX;
