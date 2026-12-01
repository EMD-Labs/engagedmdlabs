// Navigate hero: tablet (Mutual Action Plan card, progress sliders, bar chart) + phone (Onboarding Plan checklist)
// rebuilt in SVG from the After Effects render "NAV_Image_1_Hero.mp4" (3.2 s, 24 fps), 27 Nov 2026.
// Coordinates are render pixels (the comp cropped at 312,101); the SVG viewBox maps them onto the 800 x 640 Webflow frame
// (frame = (crop - [288, 11]) * 0.592 + [187, 66]). Timings and growth curves are measured from the render frame by frame.
import assets from './assets.json';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// piecewise-linear lookup in a measured table [[t, v], ...]
const tab = (pts, t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + (v1 - v0) * (t - t0) / (t1 - t0); } return pts[pts.length - 1][1]; };
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

const C = { panel: '#d7fafe', card: '#00aeaf', pillIcon: '#066063', ink: '#003a3e', phoneBorder: '#6ddce2', white: '#ffffff', line: '#0d5a60' };
const BAR_COLORS = ['#7cdfe6', '#26b4bd', '#0f9097', '#077c84', '#005459'];

// ---- measured timelines (seconds from the start of the build) ----
const CARD_W = [[0.04, 30], [0.08, 58], [0.17, 113], [0.25, 162], [0.33, 208], [0.42, 250], [0.5, 288], [0.58, 321], [0.67, 352], [0.75, 378], [0.83, 402], [0.92, 423], [1.0, 441], [1.08, 456], [1.17, 470], [1.25, 480], [1.33, 490], [1.5, 500], [1.67, 509], [1.83, 512], [2.0, 514]];
const SLIDER_W = [[0, 0], [0.06, 120], [0.15, 210], [0.23, 278], [0.31, 330], [0.4, 369], [0.48, 398], [0.56, 421], [0.65, 438], [0.73, 451], [0.81, 460], [0.9, 468], [0.98, 474], [1.06, 478], [1.15, 481], [1.23, 484], [1.31, 486], [1.48, 488], [1.65, 490], [2.1, 491]];
const SLIDERS = [{ y: 431.5, start: 0.27, fill: 0.706 }, { y: 495.5, start: 0.77, fill: 0.514 }, { y: 553.5, start: 1.27, fill: 0.824 }];
const BAR_GROW = [[0, 0], [0.04, 0.155], [0.13, 0.354], [0.21, 0.503], [0.29, 0.652], [0.38, 0.714], [0.46, 0.814], [0.54, 0.839], [0.63, 0.894], [0.75, 0.93], [0.9, 0.96], [1.1, 1]];
const BARS = [{ x: 336, w: 100, h: 161, start: 0.79 }, { x: 439, w: 101, h: 140, start: 1.05 }, { x: 542, w: 101, h: 140, start: 1.31 }, { x: 646, w: 100, h: 118, start: 1.6 }, { x: 749, w: 100, h: 97, start: 1.88 }];
const PILL_GROW = [[0, 0.03], [0.04, 0.08], [0.13, 0.15], [0.21, 0.25], [0.29, 0.4], [0.38, 0.58], [0.46, 0.65], [0.54, 0.83], [0.63, 0.9], [0.71, 0.95], [0.79, 0.97], [0.88, 0.99], [0.96, 1]];
const LINE_GROW = [[0.16, 0], [0.21, 0.046], [0.29, 0.15], [0.38, 0.3], [0.46, 0.48], [0.54, 0.68], [0.63, 0.83], [0.71, 0.94], [0.79, 1]];
const ROWS = [
  { label: 'Learn', icon: 'learn', end: 448, start: 0.46 }, { label: 'Sign', icon: 'sign', end: 436, start: 0.79 },
  { label: 'Actions', icon: 'actions', end: 462, start: 0.88 }, { label: 'Questionnaires', icon: 'questionnaires', end: 527, start: 1.04 },
  { label: 'Messaging', icon: 'messaging', end: 490, start: 1.29 }, { label: 'Partners', icon: 'partners', end: 472, start: 1.54 }];
const ROW_Y0 = 95, ROW_DY = 44.8;
const PHONE = { cx: 1040.4, cy: 398.4, w: 317, h: 577, rot: -3.1 };
// the phone slides out from behind the tablet (measured), and at the far point swings round to the front and settles over its edge
const PHONE_DX = [[1.22, -312], [1.33, -250], [1.42, -199], [1.5, -137], [1.58, -78], [1.67, -31], [1.75, 6], [1.83, 34], [1.92, 53], [2.0, 65], [2.08, 71], [2.17, 72],
  [2.3, 62], [2.45, 36], [2.6, 2], [2.75, -30], [2.9, -50], [3.05, -59], [3.2, -57], [3.35, -55]];
const PHONE_SCALE = [[1.22, 0.93], [2.17, 0.965], [2.6, 1.012], [2.95, 1.0]], PHONE_FRONT_AT = 2.2;
const PHONE_ROT = [[1.25, 0], [1.42, -1.0], [1.67, -2.0], [1.83, -2.8], [2.0, -3.3], [2.4, -4.2], [2.9, -2.8], [3.3, -3.1]];
const CHECK_ROWS = [-120, -74, -28, 18, 64, 110, 156], CHECK_ENDS = [75, 25, 50, 82, 65, 33, 60], CHECKED = 3, CHECK_START = 2.85, CHECK_GAP = 0.38;
export const NAV_BUILD = 3.4;
const BAR_FALL = { start: 4.6, dur: 1.0 };        // after all five reach the first bar's height, they settle down to the fall-off
const IDLE = { sliderEvery: [9, 15], barEvery: [6, 9], ease: 1.3 };
// seeded random so a given moment always looks the same (seek, recording)
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const smoother = (x) => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };
// a schedule of value changes: [{t, v}] starting from v0; value(t) eases between them
function schedule(r, t0, every, v0, pick, count = 80) { const ev = [{ t: -1e9, v: v0 }]; let t = t0, v = v0; for (let i = 0; i < count; i++) { v = pick(v); ev.push({ t, v }); t += every[0] + r() * (every[1] - every[0]); } return ev; }
function valueAt(ev, t, ease, mix) { let i = 0; while (i + 1 < ev.length && ev[i + 1].t <= t) i++; const a = ev[i], b = ev[i + 1]; if (!b) return a.v;
  const prev = i > 0 ? ev[i - 1].v : a.v; const k = smoother((t - a.t) / ease); return i > 0 ? mix(prev, a.v, k) : a.v; }

export function mountNavigate(host, opts = {}) {
  const titleFont = opts.titleFont || "'Recoleta','Recoleta Medium',Georgia,serif";
  // viewBox: the 800 x 640 frame expressed in render pixels
  const s = 0.592, vx = 288 - 187 / s, vy = 11 - 66 / s;
  const svg = el('svg', { viewBox: `${vx.toFixed(2)} ${vy.toFixed(2)} ${(800 / s).toFixed(2)} ${(640 / s).toFixed(2)}`, width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Navigate: the staff tablet with a mutual action plan, progress and results, and the patient phone with an onboarding checklist' });
  svg.style.display = 'block'; svg.style.overflow = 'visible';
  const defs = el('defs', {}, svg);
  const sh = el('filter', { id: 'navShadow', x: '-20%', y: '-10%', width: '140%', height: '130%' }, defs);
  el('feDropShadow', { dx: 0, dy: 8, stdDeviation: 10, 'flood-color': '#2f6e74', 'flood-opacity': 0.18 }, sh);
  const avClip = el('clipPath', { id: 'navAvatar' }, defs); el('circle', { cx: -96, cy: -214, r: 27 }, avClip);

  // ---- phone (behind the tablet: it slides out from behind it) ----
  const phoneBack = el('g', {}, svg);
  const ph = el('g', {}, phoneBack);
  el('rect', { x: -PHONE.w / 2, y: -PHONE.h / 2, width: PHONE.w, height: PHONE.h, rx: 44, fill: C.phoneBorder, filter: 'url(#navShadow)' }, ph);
  el('rect', { x: -PHONE.w / 2 + 15, y: -PHONE.h / 2 + 17, width: PHONE.w - 30, height: PHONE.h - 38, rx: 30, fill: C.white }, ph);
  el('circle', { cx: -96, cy: -214, r: 31, fill: C.card }, ph);
  el('image', { href: assets.avatar, x: -123, y: -241, width: 54, height: 54, 'clip-path': 'url(#navAvatar)', preserveAspectRatio: 'xMidYMid slice' }, ph);
  const title = el('text', { x: -54, y: -204, fill: C.ink, 'font-size': 21.5, style: `font-family:${titleFont};font-weight:500` }, ph); title.textContent = 'Onboarding Plan';
  el('rect', { x: -112, y: -156, width: 223, height: 354, rx: 18, fill: C.card }, ph);
  const checks = [];
  CHECK_ROWS.forEach((y, i) => {
    el('rect', { x: -81, y: y - 12, width: 24, height: 24, rx: 4, fill: 'none', stroke: C.white, 'stroke-width': 3.2 }, ph);
    el('line', { x1: -42, y1: y, x2: CHECK_ENDS[i], y2: y, stroke: C.white, 'stroke-width': 3, 'stroke-linecap': 'round' }, ph);
    if (i < CHECKED) { const c = el('path', { d: `M ${-75} ${y + 0.5} L ${-70.5} ${y + 5} L ${-62.5} ${y - 5.5}`, fill: 'none', stroke: C.white, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ph);
      const len = 20; c.setAttribute('stroke-dasharray', len); checks.push({ c, len }); }
  });
  el('line', { x1: -86, y1: 234, x2: 104, y2: 234, stroke: C.line, 'stroke-width': 4, 'stroke-linecap': 'round' }, ph);

  // ---- tablet ----
  const panel = el('rect', { x: 288, y: 11, width: 614, height: 889, rx: 48, fill: C.panel, filter: 'url(#navShadow)' }, svg);
  const cardClip = el('clipPath', { id: 'navCard' }, defs); const cardClipR = el('rect', { x: 335, y: 64, width: 0, height: 289, rx: 16 }, cardClip);
  const cardWrap = el('g', {}, svg);
  const card = el('rect', { x: 335, y: 64, width: 0, height: 289, rx: 16, fill: C.card }, cardWrap);
  const cardG = el('g', { 'clip-path': 'url(#navCard)' }, cardWrap);
  const rows = ROWS.map((r, i) => {
    const y = ROW_Y0 + i * ROW_DY, g = el('g', {}, cardG);
    const tick = el('rect', { x: 359, y: y - 9, width: 2.5, height: 18, rx: 1, fill: C.white, opacity: 0 }, g);
    const clip = el('clipPath', { id: `navPill${i}` }, defs); const clipR = el('rect', { x: 356, y: y - 13.5, width: 0, height: 27, rx: 13.5 }, clip);
    const pill = el('g', { 'clip-path': `url(#navPill${i})` }, g);
    el('rect', { x: 356, y: y - 13.5, width: r.end - 356, height: 27, rx: 13.5, fill: C.white }, pill);
    el('circle', { cx: 369, cy: y, r: 11.5, fill: C.pillIcon }, pill);
    const ic = assets.icons[r.icon], k = 15.5 / Math.max(ic.box[2], ic.box[3]);
    el('path', { d: ic.d, fill: C.white, transform: `translate(${369 - (ic.box[0] + ic.box[2] / 2) * k} ${y - (ic.box[1] + ic.box[3] / 2) * k}) scale(${k})` }, pill);
    const tx = el('text', { x: 386, y: y + 5.5, fill: C.ink, 'font-size': 17, style: `font-family:${titleFont};font-weight:600` }, pill); tx.textContent = r.label;
    const line = el('line', { x1: r.end + 27, y1: y - 1.5, x2: r.end + 27, y2: y - 1.5, stroke: C.white, 'stroke-width': 2.6, 'stroke-linecap': 'round', opacity: 0 }, g);
    return { ...r, y, tick, clipR, line };
  });
  const sliders = SLIDERS.map((sl) => ({ ...sl,
    track: el('rect', { x: 339, y: sl.y - 8.5, width: 0, height: 17, rx: 8.5, fill: C.card }, svg),
    fillR: el('rect', { x: 345, y: sl.y - 4, width: 0, height: 8, rx: 4, fill: C.white }, svg),
    knob: el('circle', { cx: 345, cy: sl.y - 24, r: 0, fill: C.card }, svg) }));
  const bars = BARS.map((b, i) => ({ ...b, r: el('rect', { x: b.x, y: 805, width: b.w, height: 0, rx: 6, fill: BAR_COLORS[i] }, svg) }));
  const phoneFront = el('g', {}, svg);
  // idle schedules (start after the build): sliders move one at a time, the bars all change together and always fall left to right
  const r = rng(opts.seed ?? 20261127);
  const sliderEv = SLIDERS.map((sl, i) => schedule(r, NAV_BUILD + 3 + i * 3.6, IDLE.sliderEvery, sl.fill, (v) => { let n; do n = 0.32 + r() * 0.6; while (Math.abs(n - v) < 0.14); return n; }));
  const BAR_FINAL = BARS.map((b) => b.h);
  const barEv = schedule(r, BAR_FALL.start + BAR_FALL.dur + 5, IDLE.barEvery, BAR_FINAL, () => { const out = [150 + r() * 15]; for (let i = 1; i < 5; i++) out.push(Math.max(48, out[i - 1] * (0.8 + r() * 0.17))); return out; });
  const mixN = (a, b, k) => a + (b - a) * k, mixA = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
  host.appendChild(svg);

  // ---- render one moment ----
  function render(t) {
    const cw = t < CARD_W[0][0] ? 0 : tab(CARD_W, t);
    card.setAttribute('width', cw); cardClipR.setAttribute('width', cw); card.setAttribute('opacity', cw > 0 ? 1 : 0);
    const fade = smooth(t / 0.55); panel.setAttribute('opacity', fade); panel.setAttribute('transform', `translate(0 ${(1 - fade) * 24})`);
    for (const r of rows) {
      const lt = t - r.start;
      r.tick.setAttribute('opacity', lt > -0.14 && lt < 0.06 ? 1 : 0);
      r.clipR.setAttribute('width', lt < 0 ? 0 : (r.end - 356) * tab(PILL_GROW, lt));
      const lf = lt < LINE_GROW[0][0] ? 0 : tab(LINE_GROW, lt);
      r.line.setAttribute('opacity', lf > 0 ? 1 : 0); r.line.setAttribute('x2', r.end + 27 + (808 - r.end - 27) * lf);
    }
    for (const sl of sliders) {
      const lt = t - sl.start, w = lt < 0 ? 0 : tab(SLIDER_W, lt);
      sl.track.setAttribute('width', w); sl.track.setAttribute('opacity', w > 0 ? 1 : 0);
      const fill = valueAt(sliderEv[sliders.indexOf(sl)], t, IDLE.ease, mixN); const fw = Math.max(0, (w - 6) * fill * (490 / 484)); sl.fillR.setAttribute('width', fw); sl.fillR.setAttribute('opacity', fw > 2 ? 1 : 0);
      sl.knob.setAttribute('cx', 345 + fw); sl.knob.setAttribute('r', w > 0 ? 8.5 * smooth(lt / 0.12) : 0);
    }
    const target = valueAt(barEv, t, IDLE.ease + 0.2, mixA), fall = smoother((t - BAR_FALL.start) / BAR_FALL.dur);
    bars.forEach((b, i) => { b.goal = BARS[0].h + (target[i] - BARS[0].h) * fall; });
    for (const b of bars) { const lt = t - b.start, h = lt < 0 ? 0 : Math.max(4, b.goal * tab(BAR_GROW, lt)); b.r.setAttribute('y', 805 - h); b.r.setAttribute('height', h); b.r.setAttribute('opacity', lt < 0 ? 0 : 1); }
    const dx = t < PHONE_DX[0][0] ? -320 : tab(PHONE_DX, t), rot = tab(PHONE_ROT, t);
    const sc = tab(PHONE_SCALE, t), front = t >= PHONE_FRONT_AT;
    ph.setAttribute('transform', `translate(${PHONE.cx + dx} ${PHONE.cy}) rotate(${rot}) scale(${sc})`); ph.setAttribute('opacity', t < 1.2 ? 0 : 1);
    if (front !== (ph.parentNode === phoneFront)) (front ? phoneFront : phoneBack).appendChild(ph);
    checks.forEach((c, i) => { const k = smooth((t - CHECK_START - i * CHECK_GAP) / 0.24); c.c.setAttribute('stroke-dashoffset', c.len * (1 - k)); c.c.setAttribute('opacity', k > 0 ? 1 : 0); });
  }

  // ---- playback ----
  let t = NAV_BUILD, playing = false, paused = false, last = 0, raf = 0, running = true;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const loop = (now) => { raf = 0; const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing && !paused) { t += dt; render(t); if (reduce && t >= NAV_BUILD) playing = false; }
    if (playing && running) raf = requestAnimationFrame(loop); };
  const api = {
    el: svg, buildDuration: NAV_BUILD,
    replay() { if (reduce) { t = NAV_BUILD; render(t); return; } t = 0; render(0); playing = true; last = performance.now(); if (!raf && running) raf = requestAnimationFrame(loop); },
    setPaused(p) { paused = p; if (!p && playing && running && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } },
    setRunning(on) { running = !!on; if (!running && raf) { cancelAnimationFrame(raf); raf = 0; } else if (running && playing && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }, // stopped while offscreen
    seek(sec) { playing = false; t = Math.max(0, sec); render(t); },
    render,
  };
  render(opts.autoplay === false ? 0 : NAV_BUILD); if (opts.autoplay === false) t = 0;
  return api;
}
