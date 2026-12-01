// Navigate strip (Nav_Image 6): the five-bar fall-off chart across a 600 x 192 strip, rebuilt from the After Effects render
// "Nav_Image_6.mp4" (render px / 3.2 = frame px). Bars grow in sequence with a springy overshoot (measured), then all five change
// together now and then; the chart is client fall-off from intake to treatment, so each set always falls left to right.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const tab = (pts, t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + (v1 - v0) * (t - t0) / (t1 - t0); } return pts[pts.length - 1][1]; };
const smoother = (x) => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const COLORS = ['#7cdfe6', '#26b4bd', '#0f9097', '#077c84', '#005459'];             // same as the Navigate tablet chart
const BARS = [[10, 85.3], [107.5, 86.5], [205, 87], [303, 87], [400.6, 87]];         // x, width (frame px)
const BOTTOM = 187.2, FINAL = [152, 132, 131.5, 111.3, 92.8], STARTS = [0.64, 0.74, 0.86, 0.96, 1.06];
const GROW = [[0, 0], [0.03, 0.03], [0.11, 0.19], [0.19, 0.43], [0.28, 0.7], [0.36, 0.9], [0.44, 1.02], [0.53, 1.08], [0.61, 1.1], [0.69, 1.09], [0.78, 1.06], [0.86, 1.03], [0.94, 1.0], [1.1, 1.0]];
export const STRIP_BUILD = 2.2;
const IDLE = { every: [6, 9], ease: 1.5, first: 7 };

export function mountBarStrip(host, opts = {}) {
  const svg = el('svg', { viewBox: '0 0 600 192', width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Five-bar chart of client fall-off from intake to treatment' });
  svg.style.display = 'block'; svg.style.overflow = 'visible';
  const rects = BARS.map(([x, w], i) => el('rect', { x, y: BOTTOM, width: w, height: 0, rx: 5, fill: COLORS[i] }, svg));
  host.appendChild(svg);
  // idle: every few seconds all five bars move to a new set; first bar 140-155, each next 80-97 % of the one before
  const r = rng(opts.seed ?? 20261127); const ev = [{ t: -1e9, v: FINAL }]; let t0 = STRIP_BUILD + IDLE.first;
  for (let i = 0; i < 120; i++) { const v = [140 + r() * 15]; for (let k = 1; k < 5; k++) v.push(Math.max(45, v[k - 1] * (0.8 + r() * 0.17))); ev.push({ t: t0, v }); t0 += IDLE.every[0] + r() * (IDLE.every[1] - IDLE.every[0]); }
  const valueAt = (t) => { let i = 0; while (i + 1 < ev.length && ev[i + 1].t <= t) i++; if (i === 0) return ev[0].v; const k = smoother((t - ev[i].t) / IDLE.ease); return ev[i - 1].v.map((x, j) => x + (ev[i].v[j] - x) * k); };
  function render(t) { const goal = valueAt(t);
    rects.forEach((rc, i) => { const lt = t - STARTS[i], h = lt < 0 ? 0 : goal[i] * tab(GROW, lt); rc.setAttribute('y', BOTTOM - h); rc.setAttribute('height', Math.max(0, h)); rc.setAttribute('opacity', h > 0.5 ? 1 : 0); }); }
  let t = 0, playing = false, paused = false, last = 0, raf = 0, running = true; const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const loop = (now) => { raf = 0; const dt = Math.min(0.05, (now - last) / 1000); last = now; if (playing && !paused) { t += dt; render(t); if (reduce && t >= STRIP_BUILD) playing = false; } if (playing && running) raf = requestAnimationFrame(loop); };
  render(0);
  return { el: svg, buildDuration: STRIP_BUILD,
    replay() { if (reduce) { t = STRIP_BUILD; render(t); return; } t = 0; render(0); playing = true; last = performance.now(); if (!raf && running) raf = requestAnimationFrame(loop); },
    setPaused(p) { paused = p; if (!p && playing && running && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } },
    setRunning(on) { running = !!on; if (!running && raf) { cancelAnimationFrame(raf); raf = 0; } else if (running && playing && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }, // stopped while offscreen
    seek(sec) { playing = false; t = Math.max(0, sec); render(t); }, render };
}
