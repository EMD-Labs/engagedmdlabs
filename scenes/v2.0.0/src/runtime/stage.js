// EngagedMD character stage — three.js r187
// createStage({ container, cast: [{ src, x, z, rotY, scale, delay }], interfaces: [{ type: 'tablet', rect, ...}], ... })
// Any mix of characters made by the import pipeline (each GLB carries its own manifest) plus optional interface
// elements (the tablet screen), on one transparent canvas with one light rig, one shadow floor and a staggered greeting.
import * as THREE from 'three';
import { makeProcedural } from './procedural.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { INTERFACES } from './interfaces/index.js';

const byName = (root, n) => root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
const srgb = (hex) => new THREE.Color(hex);
const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const easeSoft = (x) => { x = Math.min(1, Math.max(0, x)); return 0.5 - 0.5 * Math.cos(Math.PI * x); }; // gentler sine in-out for long blends
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// skin "dimension": a colour shift across the face from upper right (lighter, warmer-gold) to lower left (deeper, redder),
// plus a small forehead lift. default 1.7 (option E, chosen 20 Nov); 0 = off; shared by every skin material.
const SKIN_DIM = { value: 0 };
function addSkinScatter(m, amount) {
  m.userData.sss = { value: amount };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSSS = m.userData.sss; sh.uniforms.uDim = SKIN_DIM;
    sh.fragmentShader = 'uniform float uSSS;\nuniform float uDim;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    float g = dot(normal, normalize(vec3(0.55, 0.7, 0.45)));
    float lift = smoothstep(-0.1, 0.95, g), shade = smoothstep(0.25, -0.85, g), top = smoothstep(0.35, 0.95, normal.y);
    vec3 k = mix(vec3(1.0), vec3(1.12, 1.08, 1.0), lift * uDim) * mix(vec3(1.0), vec3(0.84, 0.72, 0.68), shade * uDim) * (1.0 + 0.08 * top * uDim);
    reflectedLight.directDiffuse *= k; reflectedLight.indirectDiffuse *= k;
  }
#if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    float ndl = dot(normal, directionalLights[i].direction);
    float wrap = max(0.0, (ndl + 0.5) / 1.5) - max(ndl, 0.0);
    float back = pow(clamp(-ndl, 0.0, 1.0), 2.0) * 0.15;
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.62, 0.48) * directionalLights[i].color * (wrap + back) * uSSS;
  }
#endif`);
  };
  m.customProgramCacheKey = () => 'duo-sss';
}
function makeMaterial(src, look, eyeMap) {
  const m = new THREE.MeshPhysicalMaterial({ name: src.name, side: THREE.FrontSide });
  if (look.keepMaps) { m.normalMap = src.normalMap || null; m.normalScale = src.normalScale?.clone?.() || m.normalScale; m.map = src.map || null; }
  m.color.copy(srgb(look.color)); m.roughness = look.roughness ?? 0.5; m.metalness = look.metalness ?? 0;
  m.specularIntensity = look.specularIntensity ?? 0.5; m.clearcoat = look.clearcoat ?? 0; m.clearcoatRoughness = look.clearcoatRoughness ?? 0.3;
  if (look.sheen) { m.sheen = look.sheen; m.sheenRoughness = look.sheenRoughness; m.sheenColor = srgb(look.sheenColor); }
  if (look.sss) addSkinScatter(m, look.sss);
  if (look.eye || /^Eye/.test(src.name)) { m.envMap = eyeMap; m.envMapIntensity = 1.2; }
  return m;
}
function eyeEnv(renderer) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 512, 256);
  for (const [x, y, r] of [[300, 80, 30], [360, 95, 14]]) { const gr = g.createRadialGradient(x, y, 1, x, y, r); gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#fff'); gr.addColorStop(1, '#3a3a3a'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(t).texture; t.dispose(); pm.dispose(); return env;
}
function bodyBox(model) { // posed bounds of the skinned body
  model.updateMatrixWorld(true); const box = new THREE.Box3(), v = new THREE.Vector3();
  model.traverse((o) => { if (!o.isMesh) return; const n = o.geometry.attributes.position.count, step = o.isSkinnedMesh ? 6 : 10;
    for (let i = 0; i < n; i += step) { o.getVertexPosition(i, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); } });
  return box;
}

// ---------- rubber-hose arms (shared): pose tagged joints along a cubic curve shoulder -> wrist ----------
function makeHose(model, hose) {
  const rig = {};
  { const byside = { L: [], R: [] }; model.traverse((o) => { const h = o.userData?.hose; if (h) byside[h.side][h.k] = o; });
    for (const side of ['L', 'R']) { const nodes = byside[side].filter(Boolean); if (!nodes.length) continue; const h0 = nodes[0].userData.hose;
      rig[side] = { nodes, seg: h0.seg.map((n) => byName(model, n)), wrist: byName(model, h0.wrist), knots: h0.knots,
        axes: nodes.map((n) => new THREE.Vector3().fromArray(n.userData.hose.axis)), s: nodes.map((n) => n.userData.hose.s),
        off: nodes.map((n) => { const o = n.userData.hose.off; return o ? { p: new THREE.Vector3(o[0], o[1], o[2]), q: new THREE.Quaternion(o[3], o[4], o[5], o[6]) } : null; }) }; } }
  const HV = Array.from({ length: 13 }, () => new THREE.Vector3()), HQ = Array.from({ length: 4 }, () => new THREE.Quaternion());
  const hq = new THREE.Quaternion(), hq2 = new THREE.Quaternion(), hpq = new THREE.Quaternion(), NS = 48;
  const curveP = Array.from({ length: NS + 1 }, () => new THREE.Vector3()), curveL = new Float32Array(NS + 1);
  const bez = (P0, P1, P2, P3, u, out) => { const a = 1 - u; return out.set(0, 0, 0).addScaledVector(P0, a * a * a).addScaledVector(P1, 3 * a * a * u).addScaledVector(P2, 3 * a * u * u).addScaledVector(P3, u * u * u); };
  const bezD = (P0, P1, P2, P3, u, out) => { const a = 1 - u; out.set(0, 0, 0).addScaledVector(HV[8].subVectors(P1, P0), 3 * a * a).addScaledVector(HV[9].subVectors(P2, P1), 6 * a * u).addScaledVector(HV[8].subVectors(P3, P2), 3 * u * u); return out.normalize(); };
  const liftV = new THREE.Vector3();
  function update() {
    if (!rig.L && !rig.R) return; model.updateMatrixWorld(true);
    if (hose.lift) { liftV.set(0, 1, 0).transformDirection(model.matrixWorld).multiplyScalar(model.getWorldScale(HV[12]).y); }
    for (const side in rig) { const r = rig[side];
      const S = r.seg[0].getWorldPosition(HV[0]), E = r.seg[2].getWorldPosition(HV[1]), W = r.wrist.getWorldPosition(HV[2]); r.seg.forEach((b, i) => b.getWorldQuaternion(HQ[i]));
      const Lr = S.distanceTo(E) + E.distanceTo(W); const du = HV[3].subVectors(E, S).normalize(), df = HV[4].subVectors(W, E).normalize(); const P1 = HV[5], P2 = HV[6];
      const useCurve = hose.on && S.distanceTo(W) < Lr * 0.9995;
      if (useCurve) { P1.copy(S).addScaledVector(du, S.distanceTo(E) * hose.k); P2.copy(W).addScaledVector(df, -E.distanceTo(W) * hose.k); }
      curveL[0] = 0;
      for (let i = 0; i <= NS; i++) { const u = i / NS; if (useCurve) bez(S, P1, P2, W, u, curveP[i]); else { const e = S.distanceTo(E) / Lr; if (u <= e) curveP[i].lerpVectors(S, E, u / e); else curveP[i].lerpVectors(E, W, (u - e) / (1 - e)); }
        if (i) curveL[i] = curveL[i - 1] + curveP[i].distanceTo(curveP[i - 1]); }
      const total = curveL[NS];
      r.nodes.forEach((node, k) => { const sk = r.s[k], d = sk * total; let i = 1; while (i < NS && curveL[i] < d) i++;
        const f = (d - curveL[i - 1]) / Math.max(1e-9, curveL[i] - curveL[i - 1]); const u = (i - 1 + f) / NS; const pos = HV[7].lerpVectors(curveP[i - 1], curveP[i], f);
        const tan = useCurve ? bezD(S, P1, P2, W, u, HV[10]) : HV[10].subVectors(curveP[i], curveP[i - 1]).normalize();
        const kn = r.knots; if (sk <= kn[0]) hq.copy(HQ[0]); else if (sk >= kn[3]) hq.copy(HQ[3]); else { let j = 0; while (sk > kn[j + 1]) j++; hq.slerpQuaternions(HQ[j], HQ[j + 1], (sk - kn[j]) / (kn[j + 1] - kn[j])); }
        hq2.setFromUnitVectors(HV[11].copy(r.axes[k]).applyQuaternion(hq), tan).multiply(hq);
        const o = r.off[k]; if (o) { pos.add(HV[12].copy(o.p).applyQuaternion(hq2)); hq2.multiply(o.q); } // bones authored off the curve keep their bind offset
        if (hose.lift) { const fl = 1 - Math.min(1, sk / 0.42); pos.addScaledVector(liftV, hose.lift * fl * fl * (3 - 2 * fl)); } // raise the shoulder end of the tube, easing to 0 by mid upper arm
        node.parent.getWorldQuaternion(hpq); node.quaternion.copy(hpq.invert().multiply(hq2)); node.position.copy(node.parent.worldToLocal(pos.clone())); });
    }
  }
  return { rig, update };
}

// ---------- one character, driven by the manifest the import pipeline embeds in its GLB ----------
function setupCharacter(gltf, ctx, entry) {
  const model = gltf.scene; const M = model.userData?.emdCharacter;
  if (!M) throw new Error(`${entry.src || 'character'}: no EngagedMD manifest. Run it through pipeline/import-character.mjs first.`);
  const mats = {}; const name = entry.name || M.name.toLowerCase();
  model.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const swap = (mat) => { const look = { ...(M.look?.[mat.name] || {}), ...(entry.look?.[mat.name] || {}) }; if (!look.color) return mat; return (mats[mat.name] ||= makeMaterial(mat, look, ctx.eyeMap)); };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    if (/eye|brow|glass|lash/i.test(o.name)) o.castShadow = false; });
  const headBone = M.head ? byName(model, M.head) : null;
  // blink: procedural, so any baked eye keys in the clips are dropped
  let blinkMesh = null, blinkIdx = -1, eyes = [], eyeBaseY = [];
  const eyeName = M.eyes?.mesh ? THREE.PropertyBinding.sanitizeNodeName(M.eyes.mesh) : '';
  if (M.eyes?.type === 'morph') { model.traverse((o) => { if (!blinkMesh && o.isMesh && o.morphTargetInfluences && (o.name === eyeName || o.parent?.name === eyeName)) blinkMesh = o; }); blinkIdx = M.eyes.target; }
  if (M.eyes?.type === 'scale') { eyes = M.eyes.nodes.map((n) => byName(model, n)).filter(Boolean); eyeBaseY = eyes.map((e) => e.scale.y); }
  const clipOf = (n) => { const c = gltf.animations.find((a) => a.name === n); if (!c) return null; const c2 = c.clone();
    if (blinkMesh) c2.tracks = c2.tracks.filter((t) => !(t.name.endsWith('.morphTargetInfluences') && (t.name.startsWith(blinkMesh.name) || t.name.startsWith(blinkMesh.parent?.name))));
    if (entry.mirror) mirrorClip(c2); return c2; };
  // entry.mirror: play the baked motion mirrored left/right (e.g. wave with the other hand). The web rig is flattened and the rig root
  // has no rotation, so every bone track is in model space: swap .L/.R tracks and reflect across the body's centre plane (x = cx).
  function mirrorClip(clip) {
    const ua = (s) => byName(model, `DEF-upper_arm.${s}`); const cx = ua('L') && ua('R') ? (ua('L').position.x + ua('R').position.x) / 2 : 0;
    const swap = (bone) => bone.replace(/^(DEF-.*?)([LR])(\d*)$/, (m, a, s, d) => a + (s === 'L' ? 'R' : 'L') + d); // DEF-thighL001 <-> DEF-thighR001
    for (const t of clip.tracks) { const i = t.name.lastIndexOf('.'), bone = t.name.slice(0, i), prop = t.name.slice(i + 1); const v = t.values;
      if (prop === 'quaternion') for (let k = 0; k < v.length; k += 4) { v[k + 1] = -v[k + 1]; v[k + 2] = -v[k + 2]; }
      else if (prop === 'position') for (let k = 0; k < v.length; k += 3) v[k] = 2 * cx - v[k];
      else continue;
      t.name = swap(bone) + '.' + prop; } }
  // entry.lockLegs: keep the feet planted during one-shot clips. The web rig is flattened (every bone hangs off the root), so legs,
  // pelvis and hips can hold their rest pose while the upper body moves. true = default bone pattern, or pass a RegExp source string.
  const LEGS = entry.lockLegs ? new RegExp(entry.lockLegs === true ? '(thigh|shin|foot|toe|heel|pelvis|DEF-spine$|DEF-spine\\.000$)' : entry.lockLegs, 'i') : null;
  const restClip = clipOf(M.clips?.rest);
  const plant = (clip) => { if (!LEGS || !clip) return clip;
    clip.tracks = clip.tracks.flatMap((t) => { const bone = t.name.slice(0, t.name.lastIndexOf('.')); if (!LEGS.test(bone)) return [t];
      const r = restClip?.tracks.find((x) => x.name === t.name); if (!r) return [];
      const n = r.getValueSize(); const T = t.constructor; return [new T(t.name, [0], Array.from(r.values.slice(0, n)))]; });
    return clip; };
  // entry.motion === 'procedural': motion created in code (runtime/procedural.js); baked clips are ignored
  const PROC = entry.motion === 'procedural' ? makeProcedural(model, entry) : null;
  const mixer = new THREE.AnimationMixer(model); const actions = {};
  if (!PROC) for (const k of Object.keys(M.clips || {})) { const c = k === 'rest' ? clipOf(M.clips[k]) : plant(clipOf(M.clips[k])); if (c) { actions[k] = mixer.clipAction(c); actions[k].setLoop(THREE.LoopRepeat, Infinity); actions[k].timeScale = 0; actions[k].play(); } }
  const hose = { on: true, k: entry.hoseCurve ?? M.hose?.k ?? 0.6, lift: entry.shoulderLift ?? M.hose?.lift ?? 0 }; const H = makeHose(model, hose);
  // rigid accessories parented to an arm bone ride on the nearest hose joint (the arm bones no longer deform the sleeve)
  { let skel = null; model.traverse((o) => { if (!skel && o.isSkinnedMesh && o.skeleton.bones.some((b) => b.userData?.hose)) skel = o; });
    const armBones = new Set(); for (const s in H.rig) H.rig[s].seg.forEach((b) => armBones.add(b));
    if (skel) { const sk = skel.skeleton, bw = (b) => { const i = sk.bones.indexOf(b); return i < 0 ? null : skel.bindMatrix.clone().multiply(sk.boneInverses[i].clone().invert()); };
      const acc = []; model.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && armBones.has(o.parent)) acc.push(o); });
      for (const a of acc) { const Bf = bw(a.parent); if (!Bf) continue; a.updateMatrix(); const Wb = Bf.clone().multiply(a.matrix); const wp = new THREE.Vector3().setFromMatrixPosition(Wb); let best = null, bd = 1e9;
        for (const side in H.rig) for (const n of H.rig[side].nodes) { const Mx = bw(n); if (!Mx) continue; const d = new THREE.Vector3().setFromMatrixPosition(Mx).distanceTo(wp); if (d < bd) { bd = d; best = [n, Mx]; } }
        if (best) { const L = best[1].clone().invert().multiply(Wb); best[0].add(a); L.decompose(a.position, a.quaternion, a.scale); } } } }
  let headMesh = null; if (M.smile) model.traverse((o) => { if (!headMesh && o.isMesh && o.morphTargetDictionary && M.smile.name in o.morphTargetDictionary) headMesh = o; });
  const IN = M.wave?.blendIn ?? 0.35, OUT = M.wave?.blendOut ?? 0.35; const waveDur = PROC ? PROC.waveDur : actions.wave?.getClip().duration || 0, restDur = actions.rest?.getClip().duration || 1;
  const SPD = entry.speed ?? 1; // playback speed for one-shot clips (wave, present, ...); rest keeps its own pace
  // optional slow start per clip: entry.slowStart = { present: { until: 1.5, speed: 0.55 } } plays the first `until` clip-seconds
  // at `speed`, then eases to SPD over `blend` (default 0.6) clip-seconds
  const rawDur = (k) => PROC ? (PROC.durs[k] ?? 0) * (entry.speed ?? 1) : actions[k]?.getClip().duration || 0;
  const plan = (k) => { const ss = entry.slowStart?.[k]; if (!ss || k === 'rest') return null; const u = Math.min(ss.until, rawDur(k)), s0 = ss.speed, bl = Math.min(ss.blend ?? 0.6, rawDur(k) - u);
    const T1 = u / s0, T2 = bl / ((s0 + SPD) / 2); return { u, s0, bl, T1, T2 }; };
  const clipT = (k, t) => { const P = plan(k); if (!P) return t * (k === 'rest' ? 1 : SPD); if (t <= P.T1) return t * P.s0;
    if (t <= P.T1 + P.T2) { const x = (t - P.T1) / P.T2; return P.u + P.T2 * (P.s0 * x + (SPD - P.s0) * x * x / 2); } // speed ramps linearly s0 -> SPD
    return P.u + P.bl + (t - P.T1 - P.T2) * SPD; };
  const durOf = (k) => { const P = plan(k); if (!P) return rawDur(k) / (k === 'rest' ? 1 : SPD); return P.T1 + P.T2 + (rawDur(k) - P.u - P.bl) / SPD; }; // any one-shot clip (wave, present, ...) blends in and out of rest
  const st = { phase: 'rest', clip: 'wave', seqT: 0, idleT: 0, waveCount: 0, held: false };
  const blink = { t: -1, next: 1.5 + Math.random() * 3, double: false, queued: -1 }; const BLINK = 0.16;
  const stepBlink = (dt) => { if (blink.queued >= 0) { blink.queued -= dt; if (blink.queued < 0 && blink.t < 0) blink.t = 0; }
    if (blink.t >= 0) { blink.t += dt; if (blink.t > BLINK) { blink.t = -1; if (blink.double) { blink.double = false; blink.queued = 0.09; } } }
    else if ((blink.next -= dt) <= 0) { blink.t = 0; blink.double = Math.random() < 0.2; blink.next = 2 + Math.random() * 4; } };
  const applyBlink = () => { const u = blink.t >= 0 ? Math.sin(Math.PI * Math.min(1, blink.t / BLINK)) : 0;
    eyes.forEach((e, i) => { e.scale.y = eyeBaseY[i] * (1 - 0.9 * u); }); if (blinkMesh) blinkMesh.morphTargetInfluences[blinkIdx] = u; };
  const bIn = (k) => entry.blend?.[k]?.in ?? IN, bOut = (k) => entry.blend?.[k]?.out ?? OUT; // per-clip blend times (s) into and out of rest
  const apply = () => { if (PROC) { PROC.pose(st.idleT, st.phase === 'wave' ? st.seqT : -1, st.clip, st.held); H.update(); applyBlink(); return; }
    const D = durOf(st.clip), I = bIn(st.clip), O = bOut(st.clip); const eI = entry.blend?.[st.clip]?.in != null ? easeSoft : ease, eO = entry.blend?.[st.clip]?.out != null ? easeSoft : ease;
    const w = st.phase === 'rest' ? 0 : eI(st.seqT / I) * (1 - eO((st.seqT - (D - O)) / O));
    for (const k in actions) if (k !== 'rest') { if (k === st.clip) { actions[k].time = Math.min(clipT(k, st.seqT), actions[k].getClip().duration - 1e-4); actions[k].setEffectiveWeight(w); } else actions[k].setEffectiveWeight(0); }
    if (actions.rest) { actions.rest.time = st.idleT % restDur; actions.rest.setEffectiveWeight(1 - w); }
    mixer.update(0); H.update(); applyBlink(); };
  for (const n of entry.hide || []) { const o = byName(model, n); if (o) o.visible = false; } // scene-level: hide props (e.g. a held tablet)
  // manifest.mouthLine: a simple drawn mouth, a soft tapered stroke laid on the face (points picked on the skin in the rest pose)
  if (M.mouthLine && headBone) { apply(); model.updateMatrixWorld(true); const ml = M.mouthLine;
    for (const n of ml.hide || []) { const o = byName(model, n); if (o) o.visible = false; }
    let pts, nrm;
    if (ml.path) { // a drawn 2D path (cubic Bezier in the front view, model x/y) projected straight back onto the face, like a pen line
      const [P0, P1, P2, P3] = ml.path.map((q) => new THREE.Vector2(q[0], q[1])); const bz = new THREE.CubicBezierCurve(P0, P1, P2, P3);
      const meshes = []; const mn = (ml.mesh || '').replace(/\./g, ''); model.traverse((o) => { if (o.isMesh && (o.name === mn || o.parent?.name === mn || o.name.startsWith(mn + '_'))) { meshes.push(o); o.skeleton?.update(); } });
      const toW = model.matrixWorld, toM = toW.clone().invert(), dirW = new THREE.Vector3(0, 0, -1).transformDirection(toW), rc = new THREE.Raycaster();
      const hits = bz.getSpacedPoints(40).map((q) => { rc.set(new THREE.Vector3(q.x, q.y, 1).applyMatrix4(toW), dirW); const h = rc.intersectObjects(meshes, false)[0]; return h ? h.point.applyMatrix4(toM) : null; }).filter(Boolean);
      const z = hits.map((h) => h.z); const zs = z.map((_, i) => { let a = 0, n = 0; for (let k = -3; k <= 3; k++) if (z[i + k] != null) { a += z[i + k]; n++; } return a / n; }); // smooth out the mesh facets
      pts = hits.map((h, i) => new THREE.Vector3(h.x, h.y, zs[i] + (ml.lift ?? 0.0015))); const fwd = new THREE.Vector3(0, 0, 1); nrm = () => fwd;
    } else {
      pts = ml.points.map((q, i) => new THREE.Vector3().fromArray(q).addScaledVector(new THREE.Vector3().fromArray(ml.normals[i]), ml.lift ?? 0.0012));
      nrm = (u) => { const f = u * (ml.normals.length - 1), i = Math.floor(f), j = Math.min(i + 1, ml.normals.length - 1); return new THREE.Vector3().fromArray(ml.normals[i]).lerp(new THREE.Vector3().fromArray(ml.normals[j]), f - i).normalize(); };
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); const N = 64, R = 10, w = ml.width ?? 0.0032, th = ml.thickness ?? 0.0012;
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) { const u = i / N, c = curve.getPointAt(u), tng = curve.getTangentAt(u), n = nrm(u), side = new THREE.Vector3().crossVectors(n, tng).normalize();
      const taper = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.6) * (1 - (ml.taperMin ?? 0.3)) + (ml.taperMin ?? 0.3);
      for (let j = 0; j < R; j++) { const a = (j / R) * Math.PI * 2; pos.push(...c.clone().addScaledVector(side, Math.cos(a) * w * 0.5 * taper).addScaledVector(n, Math.sin(a) * th * 0.5 * taper).toArray()); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b2 = i * R + (j + 1) % R, c2 = a + R, d = b2 + R; idx.push(a, c2, b2, b2, c2, d); }
    const cap = (i0, c) => { const k = pos.length / 3; pos.push(...c.toArray()); for (let j = 0; j < R; j++) idx.push(k, i0 + j, i0 + (j + 1) % R); };
    cap(0, curve.getPointAt(0)); cap(N * R, curve.getPointAt(1));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const mouth = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: ml.color || '#2a1a14', roughness: 0.65 })); mouth.name = 'MouthLine';
    model.add(mouth); model.updateMatrixWorld(true); headBone.attach(mouth); }
  return { name, manifest: M, model, headBone, headMesh, smileIndex: headMesh ? headMesh.morphTargetDictionary[M.smile.name] : -1, materials: mats, hose, cycle: waveDur,
    step(dt) { st.idleT += dt; stepBlink(dt); if (st.phase === 'wave') { st.seqT += dt; if (st.seqT >= durOf(st.clip)) { if (st.clip === 'present') st.held = true; st.phase = 'rest'; st.seqT = 0; } } },
    reset() { st.held = false; st.phase = 'rest'; st.seqT = 0; },
    apply, busy: () => st.phase === 'wave',
    greet(k) { return this.perform(k || entry.roundClip || 'wave'); }, introClip: entry.intro || 'wave', roundClip: entry.roundClip || 'wave', introDur: () => durOf(entry.intro || 'wave') || waveDur,
    perform(k) { if (k === 'flourish' && !st.held && durOf('present')) k = 'present'; if (st.phase === 'wave' || !durOf(k)) return false; st.phase = 'wave'; st.clip = k; st.seqT = 0; if (k === 'wave') st.waveCount++; blink.queued = 0.25; blink.next = 3 + Math.random() * 3; return true; },
    headFollowers: PROC && headBone ? PROC.headFollowers(headBone) : [], clips: () => PROC ? Object.keys(PROC.durs) : Object.keys(actions).filter((k) => k !== 'rest'), procInfo: PROC?.info,
    blinkNow() { blink.t = 0; },
    seek(t, k = 'wave') { st.clip = (actions[k] || (PROC && PROC.durs[k])) ? k : 'wave'; const D = durOf(st.clip); st.phase = t > 0 && t < D ? 'wave' : 'rest'; st.seqT = Math.max(0, Math.min(D, t)); st.held = (st.clip === 'present' && t >= D) || st.clip === 'flourish'; },
    state() { const D = durOf(st.clip); return { phase: st.phase === 'wave' ? (st.seqT < IN ? 'raise' : st.seqT > D - OUT ? 'return' : 'wave') : 'rest', clip: st.phase === 'wave' ? st.clip : 'rest', time: st.phase === 'wave' ? st.seqT : 0, duration: D, waveCount: st.waveCount }; } };
}

// ---------- the stage ----------
// opts: container, cast[], interfaces[], frame {width,height} (default 600x578), camera {fov,position,target}, fit [x0,y0,x1,y1],
//       stagger (s between cast greetings, default 1.85), round (s between automatic rounds, 20), autoGreet, hoverGreet, follow,
//       shadowOpacity (0.21), skinDim (1.7), msaa (4), controls, noAutoplay, greetDelay
export async function createStage(opts) {
  // procedural.mocap: { clipName: url | data } (joint positions from tools/fbx2joints.mjs); load any urls first
  for (const c of opts.cast || []) for (const [k, v] of Object.entries(c.procedural?.mocap || {})) if (typeof v === 'string') { const base = typeof c.src === 'string' ? new URL(c.src, location.href) : location.href; c.procedural.mocap[k] = await (await fetch(new URL(v, base))).json(); }
  const { container } = opts; const frame = { width: 600, height: 578, ...(opts.frame || {}) }; const ASPECT = frame.width / frame.height;
  const camCfg = { fov: 20, position: [-0.45, 1.5, 6.4], target: [0, 0.84, 0], ...(opts.camera || {}) };
  SKIN_DIM.value = opts.skinDim ?? 1.7;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.maxPixelRatio ?? 2));
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = opts.exposure ?? 0.9;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  // sizing guard: everything lives in a frame-shaped stage, fitted (contained, centred) in the container; a missing height can't collapse it
  const cs = getComputedStyle(container);
  if (container.clientWidth < 2) container.style.width = '100%';
  if (container.clientHeight < 2 && (cs.aspectRatio === 'auto' || !cs.aspectRatio)) container.style.aspectRatio = `${frame.width} / ${frame.height}`;
  const stage = document.createElement('div'); stage.className = 'emd-stage';
  Object.assign(stage.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' }); container.appendChild(stage);
  // interface elements (HTML/SVG layers behind the canvas)
  const ifaces = [];
  for (const cfg of opts.interfaces || []) { const make = INTERFACES[cfg.type]; if (!make) { console.warn('unknown interface', cfg.type); continue; }
    const el = document.createElement('div'); const [x, y, w, h] = cfg.rect;
    Object.assign(el.style, { position: 'absolute', left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%', zIndex: cfg.front ? 2 : 0 });
    stage.appendChild(el); ifaces.push({ cfg, el, api: make(el, cfg) }); }
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1, display: 'block' }); stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55; pm.dispose(); }
  const camera = new THREE.PerspectiveCamera(camCfg.fov, ASPECT, 0.1, 40);
  // light rig: key high front-right (short soft shadows falling back-left), cool fill front-left, rim from behind
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd9cfc4, 0.9); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff6ec, 2.5); key.position.set(...(opts.keyLight || [1.5, 4.4, 1.76])); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 30; key.shadow.blurSamples = 24; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.2, near: 0.5, far: 12 }); scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xeef3ff, 0.9); fill.position.set(-3, 1.4, 3); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.6); rim.position.set(-1.5, 2.5, -3); scene.add(rim);

  const ctx = { eyeMap: eyeEnv(renderer) };
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // embedded models: decode textures through <img> rather than fetch(blob:), which hosts with a strict connect-src block
  const load = async (src) => { if (typeof src === 'string') return loader.loadAsync(src);
    const cib = globalThis.createImageBitmap; try { globalThis.createImageBitmap = undefined; return await loader.parseAsync(src, ''); } finally { globalThis.createImageBitmap = cib; } };
  const loaded = await Promise.all((opts.cast || []).map((e) => load(e.src)));
  const chars = [];
  loaded.forEach((g, i) => { const e = opts.cast[i]; const c = setupCharacter(g, ctx, e); const holder = new THREE.Group(); holder.add(c.model); scene.add(holder);
    const pl = { ...(c.manifest.placement || {}), ...e }; holder.position.set(pl.x || 0, 0, pl.z || 0); holder.rotation.y = pl.rotY || 0; if (pl.scale) holder.scale.setScalar(pl.scale);
    c.holder = holder; c.delay = e.delay ?? i * (opts.stagger ?? 1.85); c.apply(); const b = bodyBox(c.model); holder.position.y = -b.min.y; c.box = bodyBox(c.model).expandByScalar(0.04); chars.push(c); });
  const ch = Object.fromEntries(chars.map((c) => [c.name, c]));

  // shadow floor: faded with distance from the group, masked where interface elements stand in front of it
  const mid = new THREE.Vector3(); chars.forEach((c) => mid.add(c.holder.position)); mid.divideScalar(chars.length || 1);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: opts.shadowOpacity ?? 0.21, color: 0x2a2018 }));
  const rects = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -1, -1)), drawSize = new THREE.Vector2(1, 1);
  ifaces.filter((f) => !f.cfg.front && f.cfg.maskShadow !== false).slice(0, 4).forEach((f, i) => { const [x, y, w, h] = f.cfg.rect; rects[i].set(x, 1 - (y + h), x + w, 1 - y); });
  ground.material.onBeforeCompile = (sh) => { sh.uniforms.uC = { value: new THREE.Vector2(mid.x - 0.05, mid.z) }; sh.uniforms.uTab = { value: rects }; sh.uniforms.uRes = { value: drawSize };
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWP; uniform vec2 uC; uniform vec4 uTab[4]; uniform vec2 uRes;\n' + sh.fragmentShader.replace(/gl_FragColor = vec4\( color, opacity \* \( 1\.0 - getShadowMask\(\) \) \);/,
      `float d = length((vWP.xz - uC) * vec2(0.85, 1.1)); vec2 sp = gl_FragCoord.xy / uRes; float behind = 0.0;
       for (int i = 0; i < 4; i++) { vec4 R = uTab[i]; if (R.z < R.x) continue; vec2 q = abs(sp - 0.5 * (R.xy + R.zw)) - 0.5 * (R.zw - R.xy) + 0.03;
         behind = max(behind, 1.0 - smoothstep(-0.004, 0.004, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.03)); }
       gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) * (1.0 - smoothstep(0.1, 0.65, d)) * (1.0 - behind) );`); };
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0.001; ground.receiveShadow = true; scene.add(ground);
  key.target.position.set(mid.x, 0.8, mid.z); key.position.add(key.target.position);

  camera.position.fromArray(camCfg.position); const target = new THREE.Vector3().fromArray(camCfg.target); camera.lookAt(target); camera.updateProjectionMatrix();
  // auto-fit: dolly + shift the camera so the group's projected bounds land on opts.fit (fractions of the frame)
  if (opts.fit && chars.length) {
    const pts = []; for (const c of chars) { const b = bodyBox(c.model); for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push(new THREE.Vector3(x, y, z)); }
    const [fx0, fy0, fx1, fy1] = opts.fit; const want = { x0: fx0 * 2 - 1, x1: fx1 * 2 - 1, y0: 1 - fy1 * 2, y1: 1 - fy0 * 2 };
    const bounds = () => { camera.updateMatrixWorld(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of pts) { const q = p.clone().project(camera); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } return { x0, x1, y0, y1 }; };
    for (let it = 0; it < 6; it++) {
      let b = bounds(); const sH = (b.y1 - b.y0) / (want.y1 - want.y0); const dir = camera.position.clone().sub(target); camera.position.copy(target).addScaledVector(dir, sH);
      b = bounds(); const dist = camera.position.distanceTo(target), halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist, halfW = halfH * camera.aspect;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const shift = right.multiplyScalar(((b.x0 + b.x1) / 2 - (want.x0 + want.x1) / 2) * halfW).add(up.multiplyScalar(((b.y0 + b.y1) / 2 - (want.y0 + want.y1) / 2) * halfH));
      camera.position.add(shift); target.add(shift); camera.lookAt(target); } }
  let controls = null;
  if (opts.controls) { controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(target); controls.enableDamping = true; controls.enablePan = false; controls.update(); }

  // the canvas antialias flag doesn't reach post-processing targets: render the scene into a 4x multisampled HalfFloat target
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: opts.msaa ?? 4 })); composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 0.12, distanceExponent: 1.4, thickness: 1, scale: 1, samples: 16 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 }); ao.blendIntensity = 0.85;
  composer.addPass(ao); composer.addPass(new OutputPass());
  const resize = () => { let cw = container.clientWidth, chh = container.clientHeight;
    if ((chh < 2 || resize.autoH) && cw >= 2) { resize.autoH = true; container.style.height = cw / ASPECT + 'px'; chh = container.clientHeight; }
    if (cw < 2 || chh < 2) return; const w = Math.round(Math.min(cw, chh * ASPECT)), h = Math.round(w / ASPECT);
    Object.assign(stage.style, { width: w + 'px', height: h + 'px', left: Math.round((cw - w) / 2) + 'px', top: Math.round((chh - h) / 2) + 'px' });
    renderer.setSize(w, h, false); composer.setSize(w, h); renderer.getDrawingBufferSize(drawSize);
    if (w < 280 && !resize.warned) { resize.warned = true; console.warn(`EngagedMD stage: rendered at ${w}px wide; below ~300px detail gets hard to read.`); } };
  new ResizeObserver(resize).observe(container); resize();

  // pointer: head follow (limited, re-measured each frame) + hover/click greeting per character + click to replay an interface
  const HEAD = { yaw: 0.32, up: 0.12, down: 0.14 };
  const pointer = new THREE.Vector2(), ray = new THREE.Raycaster(); let follow = opts.follow ?? true, hoverGreet = opts.hoverGreet ?? true, hoverAt = 0, downAt = null;
  const hit = (e) => { const r = renderer.domElement.getBoundingClientRect(); ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) }, camera);
    let best = null, bd = 1e9; for (const c of chars) { const p = ray.ray.intersectBox(c.box, new THREE.Vector3()); if (p) { const d = p.distanceTo(ray.ray.origin); if (d < bd) { bd = d; best = c; } } } return best; };
  const ifaceAt = (e) => ifaces.find((f) => { const r = f.el.getBoundingClientRect(); const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height; return f.api.hitTest ? f.api.hitTest(u, v) : u > 0 && u < 1 && v > 0 && v < 1; });
  const cursor = { x: 0, y: 0, active: false };
  const toNDC = () => { const r = renderer.domElement.getBoundingClientRect(); pointer.set(((cursor.x - r.left) / r.width) * 2 - 1, -(((cursor.y - r.top) / r.height) * 2 - 1)); };
  document.documentElement.addEventListener('pointerleave', () => { cursor.active = false; }); window.addEventListener('blur', () => { cursor.active = false; });
  window.addEventListener('pointermove', (e) => { cursor.x = e.clientX; cursor.y = e.clientY; cursor.active = true; toNDC();
    if (!hoverGreet || e.buttons || performance.now() - hoverAt < 150) return; hoverAt = performance.now(); const c = hit(e); if (c && !c.busy()) api.greet(c.name, 'hover'); });
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => { if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) >= 5) return;
    const c = hit(e); if (c) { api.greet(c.name, 'click'); return; } const f = ifaceAt(e); if (f) f.api.play?.(); });
  renderer.domElement.addEventListener('pointermove', (e) => { renderer.domElement.style.cursor = hit(e) || ifaceAt(e) ? 'pointer' : 'default'; });

  // greeting rounds: cast greet in order (each after its delay); interfaces build first on the opening round, later rounds nudge them
  const ROUND = opts.round ?? 20; let paused = false, speed = 1, autoGreet = opts.autoGreet ?? true, started = false, roundT = 0, smileBoost = 0;
  const INTRO = opts.introAt ?? Math.max(0, ...ifaces.map((f) => (f.api.buildDuration || 0) * 0.85)); let introRound = true; const pending = []; let nudgeIdx = 0;
  const listeners = new Set(); const emit = () => listeners.forEach((f) => f(api.state()));
  const step = (dt) => { chars.forEach((c) => c.step(dt));
    for (let i = pending.length - 1; i >= 0; i--) { pending[i].t -= dt; if (pending[i].t < 0) { pending[i].fn(); pending.splice(i, 1); } }
    if (started && (autoGreet || introRound)) { roundT -= dt; if (roundT <= 0) api.greet('all', 'automatic'); } };
  const tmpE = new THREE.Euler(); const offs = new Map(chars.map((c) => [c, new THREE.Quaternion()])); const inv = new THREE.Quaternion();
  const api = {
    renderer, scene, camera, characters: ch, interfaces: ifaces.map((f) => f.api), ao, controls, lights: { hemi, key, fill, rim },
    perform(who, clip) { const c = ch[who]; const ok = !paused && !!c?.perform(clip); emit(); return ok; },
    greet(who = 'all', trigger = 'api') { if (paused) return false;
      if (who === 'all' || who === 'both') { pending.length = 0; const first = introRound && trigger === 'automatic'; chars.forEach((c) => { const k = first ? c.introClip : c.roundClip; if (c.delay <= 0) c.greet(k); else pending.push({ t: c.delay, fn: () => c.greet(k) }); }); roundT = ROUND;
        if (trigger === 'automatic' && !introRound) ifaces.forEach((f) => f.api.nudge && pending.push({ t: 1.1, fn: () => f.api.nudge(nudgeIdx++) }));
        introRound = false; emit(); return true; }
      const c = ch[who]; const ok = c?.greet(); if (ok && trigger !== 'automatic') roundT = Math.max(roundT, ROUND * 0.6); emit(); return ok; },
    seek(t) { paused = true; ifaces.forEach((f) => f.api.seek?.(t * 24)); const g = t - INTRO; chars.forEach((c) => c.seek(g - c.delay, c.introClip)); pending.length = 0; chars.forEach((c) => c.apply()); emit(); },
    replayInterfaces() { ifaces.forEach((f) => f.api.play?.()); }, replayScreen() { api.replayInterfaces(); },
    replayIntro() { if (paused) return; ifaces.forEach((f) => f.api.play?.()); chars.forEach((c) => c.reset?.()); introRound = true; roundT = INTRO; },
    setPaused(p) { paused = p; ifaces.forEach((f) => (p ? f.api.pause?.() : f.api.resume?.())); emit(); }, setSpeed(s) { speed = s; },
    setAutoGreet(on) { autoGreet = on; if (on) roundT = Math.min(roundT, 1.5); emit(); }, setHoverGreet(on) { hoverGreet = on; },
    setFollow(f) { follow = f; }, setSkinDim(v) { SKIN_DIM.value = v; }, setAO(on) { ao.enabled = on; }, setSmile(v) { smileBoost = v; },
    setHose(on) { chars.forEach((c) => { c.hose.on = on; }); }, setHoseCurve(k) { chars.forEach((c) => { c.hose.k = k; }); },
    setShoulderLift(name, v) { if (ch[name]) ch[name].hose.lift = v; },
    onChange(f) { listeners.add(f); },
    state() { return { paused, autoGreet, nextRound: Math.max(0, roundT), intro: INTRO, characters: Object.fromEntries(chars.map((c) => [c.name, c.state()])), duration: INTRO + Math.max(0, ...chars.map((c) => c.introDur() + c.delay)) }; },
    renderFrame() { chars.forEach((c) => c.apply()); composer.render(); },
  };
  const clock = new THREE.Timer(); clock.connect?.(document);
  const loop = () => {
    clock.update(); const dt = Math.min(clock.getDelta(), 0.05);
    if (!paused && !document.hidden) step(dt * speed);
    chars.forEach((c) => c.apply());
    const applied = [];
    for (const c of chars) { if (!c.headBone) continue; const q = offs.get(c); const hp = c.headBone.getWorldPosition(new THREE.Vector3()).project(camera); let pitch = 0, yaw = 0;
      if (follow && cursor.active) { toNDC(); const dx = pointer.x - hp.x, dy = pointer.y - hp.y; const w = 1 - smoothstep(1.6, 3.2, Math.max(Math.abs(dx), Math.abs(dy)));
        yaw = HEAD.yaw * Math.tanh((dx * 0.3) / HEAD.yaw) * w; pitch = -dy * 0.15; pitch = (pitch > 0 ? HEAD.down : HEAD.up) * Math.tanh(pitch / (pitch > 0 ? HEAD.down : HEAD.up)) * w; }
      tmpE.set(pitch, yaw, 0); q.slerp(new THREE.Quaternion().setFromEuler(tmpE), 0.08);
      if (c.headFollowers?.length) { c.headBone.updateMatrix(); const H = c.headBone.matrix; const D = new THREE.Matrix4().multiplyMatrices(H, new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(H.clone().invert());
        c._fsave = c.headFollowers.map((x) => [x, x.position.clone(), x.quaternion.clone(), x.scale.clone()]);
        for (const x of c.headFollowers) { x.updateMatrix(); x.matrix.premultiply(D); x.matrix.decompose(x.position, x.quaternion, x.scale); } }
      c.headBone.quaternion.multiply(q); applied.push(c); }
    const smiles = smileBoost ? chars.filter((c) => c.headMesh).map((c) => { const prev = c.headMesh.morphTargetInfluences[c.smileIndex]; c.headMesh.morphTargetInfluences[c.smileIndex] = Math.min(1, prev + smileBoost); return [c, prev]; }) : [];
    controls?.update(); composer.render();
    for (const c of applied) { c.headBone.quaternion.multiply(inv.copy(offs.get(c)).invert()); if (c._fsave) { for (const [x, p, r, sc] of c._fsave) { x.position.copy(p); x.quaternion.copy(r); x.scale.copy(sc); } c._fsave = null; } }
    for (const [c, prev] of smiles) c.headMesh.morphTargetInfluences[c.smileIndex] = prev;
    if (!paused) emit();
  };
  renderer.setAnimationLoop(loop);
  if (opts.noAutoplay || matchMedia('(prefers-reduced-motion: reduce)').matches) { paused = true; ifaces.forEach((f) => f.api.seek?.(400)); }
  else { setTimeout(() => { started = true; api.replayIntro(); }, opts.greetDelay ?? 300);
    let hiddenAt = 0; new IntersectionObserver((es) => { for (const e of es) { if (!e.isIntersecting) hiddenAt = performance.now(); else if (hiddenAt && performance.now() - hiddenAt > 30000) { hiddenAt = 0; api.replayIntro(); } } }, { threshold: 0.25 }).observe(container); }
  // stop all rendering (3D and interfaces) while the scene is more than 100 px offscreen or the tab is hidden
  { let visible = true, live = true;
    const sync = () => { const on = visible && !document.hidden; if (on === live) return; live = on;
      renderer.setAnimationLoop(on ? loop : null); ifaces.forEach((f) => f.api.setRunning?.(on)); if (on) clock.reset?.(); };
    new IntersectionObserver((es) => { for (const e of es) visible = e.isIntersecting; sync(); }, { rootMargin: '100px' }).observe(container);
    document.addEventListener('visibilitychange', sync); }
  return api;
}
