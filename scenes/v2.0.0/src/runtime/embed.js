// EngagedMD scene player for Webflow (or any page). One file runs every EngagedMD scene.
//   <div data-emd-scene="https://HOST/scene.json" style="position:relative;width:min(600px,calc(100vw - 48px));aspect-ratio:600/192">
//     <img data-emd-poster src="https://HOST/scene-poster.webp" ...>          (optional static first paint / low-end fallback)
//   </div>
//   <div data-emd-scene='{"cast":[{"src":"https://HOST/emd-max.glb"}], ...}'></div>   (inline JSON)
//   <div data-emd-hero data-doc-src="…/emd-doc.glb" data-flo-src="…/emd-flo.glb"></div>  (the homepage hero, r5 markup)
// Options: data-auto-greet="false" data-hover-greet="false" data-follow="false" data-screen="faithful"
//          data-min-width="480" (poster only below this width) data-poster-only="false" (always load 3D)
import { createStage } from './stage.js';
import { PRESETS } from './presets.js';
import * as THREE from 'three';
export const VERSION = '2.0.0';
export { createStage, PRESETS, THREE };
if (typeof window !== 'undefined') window.EMD_STAGE = Object.assign(window.EMD_STAGE || {}, { version: VERSION });

async function sceneFor(el) {
  const d = el.dataset;
  if ('emdHero' in d) return PRESETS.hero({ doc: d.docSrc, flo: d.floSrc });
  const v = (d.emdScene || '').trim();
  if (v.startsWith('{')) return JSON.parse(v);
  if (PRESETS[v]) return PRESETS[v]({});
  const base = new URL(v, location.href); const s = await (await fetch(base)).json();
  for (const c of s.cast || []) c.src = new URL(c.src, base).href; // GLB paths relative to the scene file
  return s;
}
const fire = (el, name, detail) => { el.dispatchEvent(new CustomEvent('stage:' + name, { detail, bubbles: true })); el.dispatchEvent(new CustomEvent('hero:' + name, { detail, bubbles: true })); };

// poster only (no 3D download): reduced motion, Data Saver, 2G, <= 2 GB memory, no WebGL 2, or narrower than data-min-width
function lowEnd(el) {
  const conn = navigator.connection || {}, minWidth = Number(el.dataset.minWidth || 0);
  const noWebgl2 = (() => { try { return !document.createElement('canvas').getContext('webgl2'); } catch { return true; } })();
  return !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '') || (navigator.deviceMemory || 8) <= 2 || el.clientWidth < minWidth
    || matchMedia('(prefers-reduced-motion: reduce)').matches || noWebgl2;
}

function mount(el) {
  if (el.__emd) return; el.__emd = true; const d = el.dataset, poster = el.querySelector('[data-emd-poster]');
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  if (poster) Object.assign(poster.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'contain', zIndex: '2', transition: 'opacity .35s ease', pointerEvents: 'none' });
  if (poster && d.posterOnly !== 'false' && lowEnd(el)) { fire(el, 'poster'); return; }
  const start = async () => { const scene = await sceneFor(el);
    for (const f of scene.interfaces || []) if (f.type === 'tablet' && d.screen) f.mode = d.screen;
    el.stage = el.hero = await createStage({ container: el, ...scene, autoGreet: d.autoGreet !== 'false' && scene.autoGreet !== false, hoverGreet: d.hoverGreet !== 'false', follow: d.follow !== 'false' });
    fire(el, 'ready', el.stage);
    if (poster) requestAnimationFrame(() => requestAnimationFrame(() => { poster.style.opacity = '0'; setTimeout(() => poster.remove(), 400); })); };
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start().catch((e) => { console.error('[emd-stage ' + VERSION + ']', e); }); } }, { rootMargin: '200px' });
  io.observe(el);
}
const scan = () => document.querySelectorAll('[data-emd-scene],[data-emd-hero]').forEach(mount);
if (typeof document !== 'undefined') document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', scan) : scan();
