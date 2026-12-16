/** Brzi pregled transkripta zadnjeg poziva. */
import { Store } from './gateway/src/store/db.ts';

const s = new Store('data/giga-voice.db');
const db = (s as unknown as { db: { prepare: (q: string) => { get: (...a: unknown[]) => unknown; all: (...a: unknown[]) => unknown[] } } }).db;
const call = db.prepare('SELECT id, started_at FROM calls ORDER BY id DESC LIMIT 1').get() as
  | { id: string; started_at: string }
  | undefined;
console.log('poziv:', call?.id, call?.started_at);
if (call) {
  const msgs = db
    .prepare('SELECT role, substr(text,1,220) t FROM call_messages WHERE call_id = ? ORDER BY id LIMIT 40')
    .all(call.id) as { role: string; t: string }[];
  for (const m of msgs) console.log(`[${m.role}] ${m.t}`);
}
s.close();
