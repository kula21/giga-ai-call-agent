/**
 * Minimalni logger — bez zavisnosti, sa nivoima i kontekstom.
 * Cilj: čitljiv log u konzoli i u .runtime/gateway.log.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let currentLevel: LogLevel = 'info';
const listeners: Array<(line: string) => void> = [];

export function setLogLevel(level: string): void {
  if (level in LEVELS) currentLevel = level as LogLevel;
}

/** Dodaj sink (npr. zapis u fajl ili WebSocket za dashboard). */
export function addLogSink(fn: (line: string) => void): void {
  listeners.push(fn);
}

function write(level: LogLevel, scope: string, msg: string, extra?: unknown): void {
  if (LEVELS[level] < LEVELS[currentLevel]) return;
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 23);
  const line = `${ts} ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`;
  const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  if (extra !== undefined) consoleFn(line, extra);
  else consoleFn(line);
  for (const l of listeners) {
    try {
      l(extra !== undefined ? `${line} ${safeStringify(extra)}` : line);
    } catch {
      /* sink greška ne smije srušiti poziv */
    }
  }
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export interface Logger {
  debug(msg: string, extra?: unknown): void;
  info(msg: string, extra?: unknown): void;
  warn(msg: string, extra?: unknown): void;
  error(msg: string, extra?: unknown): void;
}

export function logger(scope: string): Logger {
  return {
    debug: (m, e) => write('debug', scope, m, e),
    info: (m, e) => write('info', scope, m, e),
    warn: (m, e) => write('warn', scope, m, e),
    error: (m, e) => write('error', scope, m, e),
  };
}
