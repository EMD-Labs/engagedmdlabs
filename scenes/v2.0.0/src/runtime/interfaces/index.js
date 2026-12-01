// Interface elements a scene can place behind (or in front of) its characters. Each factory gets (element, config) and returns
// { buildDuration?, play?, pause?, resume?, seek?(frame24), nudge?(i), hitTest?(u, v) }. Add new ones here.
import { createTablet } from './tablet/tablet.js';
import frameSvg from './tablet/tablet-frame.svg';
import icons from './tablet/icons.json';
import signature from './tablet/signature.txt';
import curves from './tablet/curves.json';
import { mountJourney } from './journey/journey.js';
import { mountNavigate } from './navigate/navigate.js';
import { mountBarStrip } from './barstrip/barstrip.js';

export const INTERFACES = {
  // EngagedMD tablet: frame + four-card screen build (enhanced or After Effects-faithful timing)
  tablet(el, cfg) {
    const t = createTablet(el, { frameSvg, icons, signature, curves, mode: cfg.mode || 'enhanced', autoplay: false });
    return { get buildDuration() { return t.buildDuration; }, play: () => t.play(), pause: () => t.pause(), resume: () => t.resume(), seek: (f) => t.seek(f), setRunning: (on) => t.setRunning(on),
      nudge: (i) => t.nudge(i % 4), hitTest: (u, v) => u > 0.05 && u < 0.95 && v > 0.04 && v < 0.96, raw: t };
  },
  // Patient Journey tablet: the After Effects comp rebuilt in SVG, cropped to the tablet. rect should keep its 1462:1064 shape.
  journey(el, cfg) {
    el.dataset.crop = 'tablet'; if (cfg.mode === 'faithful') el.dataset.screen = 'faithful';
    const j = mountJourney(el); const svg = j.el; svg.style.pointerEvents = 'none'; // the stage routes clicks
    return { get buildDuration() { return j.buildDuration; }, play: () => j.replay(), pause: () => j.setPaused(true), resume: () => j.setPaused(false),
      seek: (f) => j.seek(f / 24), setRunning: () => {} /* the journey screen stops itself offscreen */, hitTest: (u, v) => u > 0.03 && u < 0.97 && v > 0.03 && v < 0.97, raw: j };
  },
  // Navigate hero: tablet + phone rebuilt from the After Effects render; rect should be the whole 800 x 640 frame [0, 0, 1, 1]
  navigate(el, cfg) {
    const n = mountNavigate(el, { autoplay: false, titleFont: cfg.titleFont }); n.el.style.pointerEvents = 'none';
    return { get buildDuration() { return n.buildDuration; }, play: () => n.replay(), pause: () => n.setPaused(true), resume: () => n.setPaused(false),
      seek: (f) => n.seek(f / 24), setRunning: (on) => n.setRunning(on), hitTest: (u, v) => (u > 0.23 && u < 0.69 && v > 0.1 && v < 0.93) || (u > 0.69 && u < 0.93 && v > 0.13 && v < 0.62), raw: n };
  },
  // Navigate strip: the five-bar fall-off chart across a 600 x 192 frame; rect [0, 0, 1, 1]
  barstrip(el, cfg) {
    const n = mountBarStrip(el, { seed: cfg.seed }); n.el.style.pointerEvents = 'none';
    return { get buildDuration() { return n.buildDuration; }, play: () => n.replay(), pause: () => n.setPaused(true), resume: () => n.setPaused(false),
      seek: (f) => n.seek(f / 24), setRunning: (on) => n.setRunning(on), hitTest: (u, v) => u < 0.82 && v > 0.15, raw: n };
  },
  // a plain image (PNG/SVG) placed in the frame, e.g. a phone or card mock-up
  image(el, cfg) { const img = document.createElement('img'); img.src = cfg.src; img.alt = cfg.alt || ''; Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'contain', display: 'block' }); el.appendChild(img); return { hitTest: () => false }; },
};
