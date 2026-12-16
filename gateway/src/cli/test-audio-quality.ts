/**
 * KVALITET ZVUKA — mjeri se na STVARNOM glasu Gemini (ne na testnom tonu).
 *
 * Snimi 24 kHz PCM koji Gemini pošalje, pa ga provuci kroz:
 *   STARO: običan prosjek 3 uzorka (kako je bilo)
 *   NOVO : FIR low-pass 48 tapova (kako je sada)
 * i uporedi koliko energije iznad telefonskog opsega ostane (aliasing = šuštanje,
 * "gutanje" slova).
 *
 * Pokretanje: bash scripts/test-audio-quality.sh
 */

import { loadConfig } from '../config/index.ts';
import { GeminiLiveSession } from '../gemini/live.ts';
import { PcmResampler } from '../audio/resampler.ts';

const cfg = loadConfig();

/** Snimi ~2.5 s glasa modela. */
async function capture(): Promise<Int16Array> {
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => resolve(), 6000);
    GeminiLiveSession.connect({
      apiKey: cfg.gemini.apiKey,
      model: 'gemini-3.1-flash-live-preview',
      voice: 'Aoede',
      temperature: 0.7,
      systemPrompt:
        'Ti si telefonska asistentica Giga.ba. Reci ovu rečenicu polako i jasno, bosanski: ' +
        '"Dobar dan, dobili ste Giga.ba. Imamo komode, stolice i police, dostava je do trideset kila petnaest maraka."',
      inputTranscription: false,
      outputTranscription: false,
      tools: [],
      outputSampleRate: 24000,
      thinkingBudget: 0,
      callbacks: {
        onAudio: (pcm) => {
          chunks.push(Buffer.from(pcm));
          if (chunks.reduce((a, c) => a + c.length, 0) > 24_000 * 2 * 2.5) {
            clearTimeout(t);
            resolve();
          }
        },
        onError: (e) => reject(e),
        onClose: () => resolve(),
      },
    })
      .then((s) => s.sendText('Reci rečenicu.'))
      .catch(reject);
  });

  const all = Buffer.concat(chunks);
  return new Int16Array(all.buffer, all.byteOffset, all.length / 2);
}

/** Stara metoda: prosjek 3 uzorka pa svaki treći. */
function boxDown3(x: Int16Array): Float64Array {
  const n = Math.floor(x.length / 3);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = (x[i * 3] + x[i * 3 + 1] + x[i * 3 + 2]) / 3 / 32768;
  return out;
}

/** Nova metoda: pravi resampler iz gatewaya (FIR). */
function newDown3(x: Int16Array): Float64Array {
  const rs = new PcmResampler(24000, 8000);
  const buf = Buffer.from(x.buffer, x.byteOffset, x.length * 2);
  const out = rs.process(buf);
  const arr = new Float64Array(out.length / 2);
  for (let i = 0; i < arr.length; i++) arr[i] = out.readInt16LE(i * 2) / 32768;
  return arr;
}

/** Energija u opsegu [lo, hi) Hz (Goertzel po binovima). */
function bandEnergy(x: Float64Array, lo: number, hi: number, rate = 8000): number {
  let sum = 0;
  let count = 0;
  for (let f = lo; f < hi; f += 100) {
    // prozor od 0.2 s da Goertzel bude stabilan
    const seg = x.subarray(0, Math.min(x.length, rate * 0.2));
    const k = (2 * Math.PI * f) / rate;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    const coeff = 2 * Math.cos(k);
    for (let i = 0; i < seg.length; i++) {
      s0 = seg[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    sum += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / seg.length;
    count++;
  }
  return sum / Math.max(count, 1);
}

function rms(x: Float64Array): number {
  let s = 0;
  for (const v of x) s += v * v;
  return Math.sqrt(s / Math.max(x.length, 1));
}

const pcm24 = await capture();
if (pcm24.length < 24000) {
  console.error('Nije snimljen dovoljan audio iz Gemini — pokušaj ponovo.');
  process.exit(1);
}

const old8 = boxDown3(pcm24);
const new8 = newDown3(pcm24);

const oldSpeech = bandEnergy(old8, 300, 3400);
const newSpeech = bandEnergy(new8, 300, 3400);
const oldNoise = bandEnergy(old8, 3400, 4000);
const newNoise = bandEnergy(new8, 3400, 4000);

console.log(`Snimljeno: ${(pcm24.length / 24000).toFixed(2)} s glasa (24 kHz -> 8 kHz)\n`);
console.log('                         STARO (prosjek 3)      NOVO (FIR)');
console.log(
  `Govorni opseg 0.3-3.4k:  ${oldSpeech.toFixed(5)}                 ${newSpeech.toFixed(5)}   (mora ostati slično)`,
);
console.log(
  `Smetnja 3.4-4.0 kHz:     ${oldNoise.toFixed(5)}                 ${newNoise.toFixed(5)}   (mora biti manja)`,
);
console.log(
  `Odnos smetnja/govor:     ${((oldNoise / oldSpeech) * 100).toFixed(2)}%                    ${((newNoise / newSpeech) * 100).toFixed(2)}%`,
);
console.log(`RMS (jačina glasa):      ${rms(old8).toFixed(5)}                 ${rms(new8).toFixed(5)}`);

const reduction = (1 - newNoise / Math.max(oldNoise, 1e-12)) * 100;
console.log(`\nSmanjenje šuma/šuštanja: ${reduction.toFixed(1)}%`);
process.exit(0);
