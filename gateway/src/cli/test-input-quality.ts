/**
 * Kvalitet ULAZNOG puta: 8 kHz (telefon) -> 16 kHz (Gemini).
 *
 * Linearna interpolacija (kako je bilo) ostavlja "slike" (imaging) — kopije spektra
 * iznad 8 kHz koje model čuje kao izobličenje i zbog kojih pogrešno prepoznaje riječi.
 * FIR interpolacija (kako treba) ih uklanja.
 */

import { PcmResampler } from '../audio/resampler.ts';

function goertzel(x: Float64Array, f: number, rate: number): number {
  const k = (2 * Math.PI * f) / rate;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const coeff = 2 * Math.cos(k);
  for (let i = 0; i < x.length; i++) {
    s0 = x[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / x.length;
}

function tone(freq: number, rate: number, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

/** Linearna interpolacija x2 — stara metoda. */
function linearUp2(x: Float64Array): Float64Array {
  const out = new Float64Array(x.length * 2);
  let prev = x[0];
  for (let i = 0; i < x.length; i++) {
    const cur = x[i];
    out[i * 2] = (prev + cur) / 2;
    out[i * 2 + 1] = cur;
    prev = cur;
  }
  return out;
}

/** Nova metoda: resampler iz gatewaya (FIR polifazni). */
function firUp2(x: Float64Array): Float64Array {
  const rs = new PcmResampler(8000, 16000);
  const buf = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) buf.writeInt16LE(Math.round(x[i] * 32000), i * 2);
  const out = rs.process(buf);
  const arr = new Float64Array(out.length / 2);
  for (let i = 0; i < arr.length; i++) arr[i] = out.readInt16LE(i * 2) / 32000;
  return arr;
}

const RATE = 8000;
const N = 8000;
const g = (a: Float64Array, f: number) => goertzel(a, f, 16000);

// 3 kHz u telefonu -> na 16 kHz se od njega pravi "slika" na 5000 Hz (16000-2*... ) i 11 kHz.
const t3 = tone(3000, RATE, N);
const lin = linearUp2(t3);
const fir = firUp2(t3);

console.log('Ulaz: 3 kHz na 8 kHz (govor unutar telefonskog opsega)\n');
console.log('                          linearna     FIR');
console.log(
  `Osnovni ton 3 kHz:        ${g(lin, 3000).toFixed(4)}       ${g(fir, 3000).toFixed(4)}   (mora ostati ~0.5)`,
);
console.log(
  `Slika na 5 kHz:           ${g(lin, 5000).toFixed(4)}       ${g(fir, 5000).toFixed(4)}   (mora biti ~0)`,
);
console.log(
  `Slika na 11 kHz:          ${g(lin, 11000).toFixed(4)}       ${g(fir, 11000).toFixed(4)}   (mora biti ~0)`,
);
const linTotal = g(lin, 5000) + g(lin, 11000);
const firTotal = g(fir, 5000) + g(fir, 11000);
console.log(`\nUkupno izobličenja:       ${linTotal.toFixed(4)}       ${firTotal.toFixed(4)}`);
console.log(`Smanjenje izobličenja:    ${((1 - firTotal / Math.max(linTotal, 1e-9)) * 100).toFixed(1)}%`);
