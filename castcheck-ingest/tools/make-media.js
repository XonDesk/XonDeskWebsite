// make-media.js — generate the static audio assets castcheck needs.
// Zero dependencies. Run: node castcheck-ingest/tools/make-media.js
// It writes two 16-bit PCM mono WAV files into public/castcheck/media:
//   tone440.wav  — a 1 second 440 Hz sine tone, played by the runner through
//                  loadMedia to test audio output on the Cast target.
//   silence.wav  — 1 second of silence, looped by the receiver to stop the
//                  Cast device from evicting an idle session mid-suite.

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', 'public', 'castcheck', 'media');
mkdirSync(outDir, { recursive: true });

const RATE = 44100;

// Build a WAV buffer from an array of float samples in the range [-1, 1].
function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    let s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);      // fmt chunk size
  header.writeUInt16LE(1, 20);       // PCM
  header.writeUInt16LE(1, 22);       // mono
  header.writeUInt32LE(RATE, 24);    // sample rate
  header.writeUInt32LE(RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32);       // block align
  header.writeUInt16LE(16, 34);      // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

// 20 seconds of 440 Hz sine at moderate amplitude. A long tone gives a camera
// or microphone time to confirm audio output on the device.
const TONE_SECONDS = 20;
const tone = new Array(RATE * TONE_SECONDS);
for (let i = 0; i < tone.length; i++) {
  tone[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / RATE);
}
writeFileSync(join(outDir, 'tone440.wav'), wav(tone));

// 1 second of silence for the keepalive loop.
writeFileSync(join(outDir, 'silence.wav'), wav(new Array(RATE).fill(0)));

process.stdout.write('wrote tone440.wav and silence.wav to ' + outDir + '\n');
