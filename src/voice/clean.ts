// Takes out of the narrator's voice what makes it tiring to listen to: a hiss on every "s", clicks where a sentence
// begins and ends, long silences, and one line being louder than the next.

/** A filter of the second order. `kind` says which side of `at`, in hertz, is let through. */
function filtered(samples: Float32Array, rate: number, kind: 'below' | 'above', at: number, q = Math.SQRT1_2): Float32Array {
  const w = (2 * Math.PI * at) / rate;
  const [cos, alpha] = [Math.cos(w), Math.sin(w) / (2 * q)];
  const b1 = kind === 'below' ? 1 - cos : -(1 + cos);
  const b0 = Math.abs(b1) / 2;
  const a0 = 1 + alpha;
  const out = new Float32Array(samples.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]!;
    const y = (b0 * x + b1 * x1 + b0 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] = y;
  }
  return out;
}

/** Above this is hiss, and hiss is held down to this share of the voice under it. */
const HISS = 5200;
const MOST_HISS = 0.55;
/** Nothing in a voice is worth hearing above this, and what a small model puts there is noise. */
const TOP = 9000;
const RUMBLE = 70;
/** Quieter than this is silence, and this much of it is kept at either end, in seconds. */
const SILENT = 0.008;
const KEPT = { before: 0.03, after: 0.12 };
/** How loud every line is, and the loudest that a moment may be. */
const LOUD = 0.085;
const PEAK = 0.89;
const FADE = { in: 0.012, out: 0.07 };

export function clean(raw: Float32Array, rate: number): Float32Array {
  const whole = filtered(filtered(filtered(raw, rate, 'above', RUMBLE), rate, 'below', TOP), rate, 'below', TOP);
  // The hiss is what is left without everything below it. It is turned down only while it is too loud.
  const under = filtered(whole, rate, 'below', HISS);
  const fall = Math.exp(-1 / (rate * 0.012));
  let [high, low] = [0, 0];
  let [talking, power] = [0, 0];
  let [first, last] = [whole.length, 0];
  const out = new Float32Array(whole.length);
  for (let i = 0; i < whole.length; i++) {
    const hiss = whole[i]! - under[i]!;
    high = Math.max(Math.abs(hiss), high * fall);
    low = Math.max(Math.abs(under[i]!), low * fall);
    const most = MOST_HISS * Math.max(low, 0.05);
    out[i] = under[i]! + hiss * (high > most ? most / high : 1);
    if (Math.max(high, low) < SILENT) continue;
    first = Math.min(first, i);
    last = i;
    talking++;
    power += out[i]! ** 2;
  }
  if (!talking) return new Float32Array(0);
  const cut = out.slice(Math.max(0, first - Math.round(KEPT.before * rate)), Math.min(out.length, last + Math.round(KEPT.after * rate)));
  const loud = LOUD / Math.sqrt(power / talking);
  const [inward, outward] = [FADE.in * rate, FADE.out * rate];
  return cut.map((sample, i) => {
    const edge = Math.min(1, i / inward, (cut.length - 1 - i) / outward);
    const x = sample * loud * edge;
    // Bends a peak over instead of cutting it off, which would crackle.
    return Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + (PEAK - 0.6) * Math.tanh((Math.abs(x) - 0.6) / (PEAK - 0.6)));
  });
}
