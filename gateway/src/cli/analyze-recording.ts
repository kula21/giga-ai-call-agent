/**
 * ANALIZA SNIMKE POZIVA — traži "rupe" u govoru (proguta slova/riječi).
 *
 * Čita µ-law WAV koji je gateway snimio (AUDIO_RECORD_CALLS=1), računa nivo
 * svakih 20 ms i traži prekide unutar govora (tišina > 120 ms usred rečenice).
 *
 * Pokretanje: bash scripts/analyze-recording.sh .runtime/recordings/<id>-out.wav
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** µ-law -> linearni (16-bit skala). */
function ulawToPcm(byte: number): number {
  const u = ~byte & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  const magnitude = ((mantissa << 3) + 0x84) << exponent;
  const value = magnitude - 0x84;
  return sign ? -value : value;
}

function rmsDb(samples: number[]): number {
  if (samples.length === 0) return -100;
  let sum = 0;
  for (const s of samples) sum += (s / 32768) ** 2;
  const rms = Math.sqrt(sum / samples.length);
  return rms > 0 ? 20 * Math.log10(rms) : -100;
}

interface Gap {
  atMs: number;
  ms: number;
}

function analyze(path: string): void {
  const buf = readFileSync(path);
  if (buf.length <= 44) {
    console.log(`${path}: prekratko (${buf.length} B)`);
    return;
  }
  const audio = buf.subarray(44);
  const rate = 8000;
  const frame = Math.round(rate * 0.02); // 20 ms = 160 uzoraka
  const levels: number[] = [];

  for (let i = 0; i + frame <= audio.length; i += frame) {
    const samples: number[] = [];
    for (let k = 0; k < frame; k++) samples.push(ulawToPcm(audio[i + k]));
    levels.push(rmsDb(samples));
  }

  const SPEECH = -42; // dBFS — ispod ovoga je tišina
  const GAP_MIN_MS = 120; // prekid duži od ovoga usred govora = sumnjivo

  // nađi prvi i zadnji govor
  const firstSpeech = levels.findIndex((l) => l > SPEECH);
  let lastSpeech = levels.length - 1;
  while (lastSpeech > 0 && levels[lastSpeech] <= SPEECH) lastSpeech--;

  if (firstSpeech < 0) {
    console.log(`${path}: nema govora (sve tišina) — ${(audio.length / rate).toFixed(2)} s`);
    return;
  }

  const gaps: Gap[] = [];
  let run = 0;
  for (let i = firstSpeech; i <= lastSpeech; i++) {
    if (levels[i] <= SPEECH) {
      run++;
    } else {
      if (run * 20 >= GAP_MIN_MS) gaps.push({ atMs: (i - run) * 20, ms: run * 20 });
      run = 0;
    }
  }
  if (run * 20 >= GAP_MIN_MS) gaps.push({ atMs: (lastSpeech - run) * 20, ms: run * 20 });

  const speechMs = (lastSpeech - firstSpeech) * 20;
  const gapMs = gaps.reduce((a, g) => a + g.ms, 0);
  const peak = Math.max(...levels);

  console.log(`\n📄 ${path.split('/').pop()}`);
  console.log(`   trajanje govora : ${(speechMs / 1000).toFixed(2)} s`);
  console.log(`   najjači nivo    : ${peak.toFixed(1)} dBFS`);
  console.log(`   prekida >${GAP_MIN_MS} ms : ${gaps.length} (ukupno ${gapMs} ms)`);
  if (gaps.length) {
    console.log(`   najveći prekidi :`);
    gaps
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 6)
      .forEach((g) => console.log(`     na ${(g.atMs / 1000).toFixed(2)} s → ${g.ms} ms tišine`));
    const pct = (gapMs / Math.max(speechMs, 1)) * 100;
    console.log(`   udio tišine u govoru: ${pct.toFixed(1)}% ${pct > 12 ? '⚠ (zvuči kao gutanje)' : '✓ (normalno)'}`);
  }
}

const arg = process.argv[2];
if (arg) {
  analyze(arg);
} else {
  const dir = '.runtime/recordings';
  try {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.wav'))
      .map((f) => join(dir, f))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
      .slice(0, 3);
    if (!files.length) console.log(`Nema snimaka u ${dir}. Postavi AUDIO_RECORD_CALLS=1 i pozovi 600.`);
    files.forEach(analyze);
  } catch {
    console.log(`Nema foldera ${dir}.`);
  }
}
