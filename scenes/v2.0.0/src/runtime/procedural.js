// Procedural motion for a character, created in code (no keyframes from the source file).
// The web rig is flattened (every bone hangs off the rig root), so we rebuild the chain from extras.emdParent
// (written by the import pipeline) plus Rigify defaults, pose it as a hierarchy, and write world transforms back.
//
//   standing pose: hips centred over the feet and levelled, spine straightened in the frontal plane
//   idle: breathing, slow weight shifts (hips sway and roll, spine counter-balances), small head drift; feet planted by leg IK
//   hands: resting together in front of the body (arm IK), following the hips
//   wave: the left arm (screen right) rises, waves, and returns; hips and spine move with it; feet stay planted
import * as THREE from 'three';

const san = (n) => THREE.PropertyBinding.sanitizeNodeName(n);
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), M4 = () => new THREE.Matrix4();
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const smoother = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };

// Rigify bones whose real parent is a control bone (dropped on import) get an anatomical parent instead
const RIGIFY_PARENTS = [
  [/^DEF-thigh([LR])$/, () => 'DEF-spine'], [/^DEF-pelvis([LR])$/, () => 'DEF-spine'],
  [/^DEF-breast([LR])$/, () => 'DEF-spine003'], [/^DEF-shoulder([LR])$/, () => 'DEF-spine003'],
  [/^DEF-upper_arm([LR])$/, (m) => `DEF-shoulder${m[1]}`], [/^head$/, () => 'DEF-spine006'],
  [/^breast([LR])$/, (m) => `DEF-breast${m[1]}`], // control bones that carry props (e.g. a name tag) follow the chest
];

export function makeProcedural(model, entry = {}) {
  const opt = { waveSide: 'L', waveDur: 5.5, ...entry.procedural };
  const byName = new Map(); let rig = null;
  model.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const B = (n) => byName.get(san(n)) || byName.get(n);
  const hips = B('DEF-spine'); if (!hips) throw new Error('procedural: no DEF-spine bone');
  rig = hips.parent;
  rig.children.forEach((o) => { if (!o.isBone && o.userData?.emdParent) byName.set(o.name, o); }); // e.g. a head mesh holder parented to the head
  const bones = [...byName.values()].filter((b) => b.parent === rig && !b.userData?.hose);
  const parent = new Map();
  for (const b of bones) {
    let p = b.userData?.emdParent ? B(b.userData.emdParent) : null;
    if (!p) for (const [re, f] of RIGIFY_PARENTS) { const m = b.name.match(re); if (m) { p = B(f(m)); break; } }
    parent.set(b, p && p !== b ? p : null);
  }
  const depth = (b) => { let d = 0, x = parent.get(b); while (x) { d++; x = parent.get(x); } return d; };
  const order = bones.slice().sort((a, c) => depth(a) - depth(c));
  const kids = new Map(bones.map((b) => [b, []])); for (const b of bones) { const p = parent.get(b); if (p) kids.get(p).push(b); }
  const subtree = (b, out = []) => { out.push(b); for (const k of kids.get(b)) subtree(k, out); return out; };
  const SUB = new Map(); const sub = (b) => SUB.get(b) || SUB.set(b, subtree(b)).get(b);

  for (const b of bones) b.updateMatrix();
  const R = new Map(bones.map((b) => [b, b.matrix.clone()]));                       // rest, rig space
  const rel = new Map(bones.map((b) => { const p = parent.get(b); return [b, p ? M4().copy(R.get(p)).invert().multiply(R.get(b)) : R.get(b).clone()]; }));

  // model-space axes expressed in rig space (characters face +Z; their left is +X)
  model.updateMatrixWorld(true);
  const relRig = M4().copy(model.matrixWorld).invert().multiply(rig.matrixWorld);
  const qInv = Q().setFromRotationMatrix(M4().extractRotation(relRig)).invert();
  const UP = V().set(0, 1, 0).applyQuaternion(qInv).normalize(), FWD = V().set(0, 0, 1).applyQuaternion(qInv).normalize(), LAT = V().set(1, 0, 0).applyQuaternion(qInv).normalize();
  const rigScale = new THREE.Vector3().setFromMatrixScale(relRig).x || 1; const m = (metres) => metres / rigScale; // metres -> rig units

  const pos = (W, b) => V().setFromMatrixPosition(W.get(b));
  const rotOf = (W, b) => Q().setFromRotationMatrix(M4().extractRotation(W.get(b)));
  const S = (s) => (s === 'L' ? 1 : -1);  // +LAT is the character's left
  const arm = (s) => ({ up: B(`DEF-upper_arm.${s}`), fore: B(`DEF-forearm.${s}`), hand: B(`DEF-hand.${s}`), sh: B(`DEF-shoulder.${s}`) });
  const leg = (s) => ({ up: B(`DEF-thigh.${s}`), fore: B(`DEF-shin.${s}`), hand: B(`DEF-foot.${s}`) });
  const spine = ['DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003', 'DEF-spine.004'].map(B).filter(Boolean);
  const chest = B('DEF-spine.003'), neck = B('DEF-spine.004'), headDef = B('DEF-spine.006') || B('head');

  // ---- forward kinematics with local deltas (axis given in rig space) ----
  const T1 = M4(), T2 = M4(), T3 = M4(), q1 = Q(), v1 = V();
  function fk(hipX, deltas) {
    const W = new Map();
    for (const b of order) {
      const p = parent.get(b);
      const Wb = p ? M4().multiplyMatrices(W.get(p), rel.get(b)) : (b === hips && hipX ? M4().multiplyMatrices(hipX, R.get(b)) : R.get(b).clone());
      const d = deltas.get(b);
      if (d) { const rb = Q().setFromRotationMatrix(M4().extractRotation(Wb)); for (const [axis, ang] of d) { if (!ang) continue; v1.copy(axis).applyQuaternion(rb.clone().invert()).normalize(); Wb.multiply(T1.makeRotationFromQuaternion(q1.setFromAxisAngle(v1, ang))); } }
      W.set(b, Wb);
    }
    return W;
  }
  const rotateAround = (W, b, pivot, q) => { T1.makeTranslation(pivot.x, pivot.y, pivot.z).multiply(T2.makeRotationFromQuaternion(q)).multiply(T3.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    for (const x of sub(b)) W.get(x).premultiply(T1); };
  const setRot = (W, b, qWorld) => rotateAround(W, b, pos(W, b), Q().multiplyQuaternions(qWorld, rotOf(W, b).invert()));

  // two-bone IK: rotate `up` then `fore` so the end bone origin reaches `target`, bending toward `pole`
  function ik(W, c, target, pole) {
    const a = pos(W, c.up), b0 = pos(W, c.fore), c0 = pos(W, c.hand);
    const L1 = a.distanceTo(b0), L2 = b0.distanceTo(c0); const t = V().subVectors(target, a); let d = t.length(); const tN = t.clone().normalize();
    d = Math.min(Math.max(d, Math.abs(L1 - L2) + 1e-5), L1 + L2 - 1e-5);
    const pO = V().copy(pole).addScaledVector(tN, -pole.dot(tN)).normalize();
    const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const elbow = a.clone().addScaledVector(tN, L1 * cosA).addScaledVector(pO, L1 * sinA);
    rotateAround(W, c.up, a, Q().setFromUnitVectors(V().subVectors(b0, a).normalize(), V().subVectors(elbow, a).normalize()));
    const b1 = pos(W, c.fore), c1 = pos(W, c.hand); const tip = a.clone().addScaledVector(tN, d);
    rotateAround(W, c.fore, b1, Q().setFromUnitVectors(V().subVectors(c1, b1).normalize(), V().subVectors(tip, b1).normalize()));
  }

  // ---- straight standing pose, solved once from the rest pose ----
  const fL = pos(R, leg('L').hand), fR = pos(R, leg('R').hand);
  const feetMid = fL.clone().add(fR).multiplyScalar(0.5);
  const h0 = pos(R, hips);
  const hipShift = LAT.clone().multiplyScalar(feetMid.clone().sub(h0).dot(LAT)); // centre the hips over the feet (lateral only)
  const tiltOf = (W, a, b) => { const d = pos(W, b).sub(pos(W, a)); return Math.atan2(d.dot(LAT), d.dot(UP)); }; // lean in the frontal plane
  const hipXOf = (shift, roll, yaw = 0, pitch = 0) => { const p = h0.clone().add(shift);
    const q = Q().setFromAxisAngle(FWD, roll).multiply(Q().setFromAxisAngle(UP, yaw)).multiply(Q().setFromAxisAngle(LAT, pitch));
    return M4().makeTranslation(p.x, p.y, p.z).multiply(M4().makeRotationFromQuaternion(q)).multiply(M4().makeTranslation(-h0.x, -h0.y, -h0.z)); }; // x -> R(x - h0) + h0 + shift
  // level the pelvis: thigh roots horizontal
  const levelErr = (roll) => { const W = fk(hipXOf(hipShift, roll), new Map()); const d = pos(W, leg('L').up).sub(pos(W, leg('R').up)); return d.dot(UP); };
  let baseRoll = 0; for (let i = 0; i < 30; i++) { const e = levelErr(baseRoll), e2 = levelErr(baseRoll + 1e-3); if (Math.abs(e2 - e) < 1e-12) break; baseRoll -= e / ((e2 - e) / 1e-3); }
  // straighten the spine: head above the hips (frontal plane), spread over the spine bones
  let spineFix = 0; { const tilt = (f) => tiltOf(fk(hipXOf(hipShift, baseRoll), new Map(spine.map((b) => [b, [[FWD, f / spine.length]]]))), hips, headDef);
    for (let i = 0; i < 30; i++) { const e = tilt(spineFix), e2 = tilt(spineFix + 1e-3); if (Math.abs(e2 - e) < 1e-12) break; spineFix -= e / ((e2 - e) / 1e-3); } }
  // head upright: neck counter-rotation so the head bone axis points up in the frontal plane
  const restHeadRot = rotOf(R, headDef);

  // ---- rest-hand frame (for orienting the hands) ----
  const handFrame = (W, s) => { const h = pos(W, arm(s).hand); const mid = B(`DEF-f_middle.01.${s}`), idx = B(`DEF-f_index.01.${s}`), pky = B(`DEF-f_pinky.01.${s}`);
    const f = (mid ? pos(W, mid) : pos(W, arm(s).hand).add(UP.clone().negate())).sub(h).normalize();
    let n = idx && pky ? V().crossVectors(pos(W, idx).sub(h), pos(W, pky).sub(h)).normalize() : FWD.clone();
    return { f, n }; };
  const basisQ = (f, n) => { const x = f.clone().normalize(); const y = n.clone().addScaledVector(x, -n.dot(x)).normalize(); const z = V().crossVectors(x, y); return Q().setFromRotationMatrix(M4().makeBasis(x, y, z)); };
  const restHF = { L: handFrame(R, 'L'), R: handFrame(R, 'R') };
  // which way the palm faces at rest: arms hang at the sides, palms toward the thighs (toward the body centre)
  // Doc's resting hand placement (measured from doc-web.glb; body frame: origin hips, x = character's left, y = up, z = forward; lengths / torso)
  const DOC_HANDS = { L: { wrist: [0.127, 0.231, 0.678], finger: [-0.975, -0.2, 0.099], cross: [0.069, 0.185, 0.98], elbow: [0.398, 0.441, 0.243] },
                      R: { wrist: [-0.139, 0.191, 0.615], finger: [0.958, -0.282, 0.048], cross: [0.015, -0.142, -0.99], elbow: [-0.42, 0.433, 0.205] } };
  // Joy: outer (left) hand lies over the inner one; the inner hand sits further to her right and lower, fingers tucked, so it is covered
  const JOY_COVER = { L: { ...DOC_HANDS.L, wrist: [0.19, 0.17, 0.70], finger: [-0.985, -0.06, 0.12], elbow: [0.47, 0.44, 0.22] },
                      R: { ...DOC_HANDS.R, wrist: [-0.23, 0.2, 0.6], finger: [0.95, -0.28, 0.06] } };
  const HANDS = opt.hands || (opt.handCover === false ? DOC_HANDS : JOY_COVER);
  const shMid = pos(R, arm('L').up).add(pos(R, arm('R').up)).multiplyScalar(0.5); const torso = shMid.distanceTo(h0);
  const handRotFor = (W, s, fDir, crossDir) => { const hf = restHF[s]; const qMap = Q().multiplyQuaternions(basisQ(fDir, crossDir), basisQ(hf.f, hf.n).invert()); return qMap.multiply(rotOf(R, arm(s).hand)); };

  const hipsLen = pos(R, spine[1] || spine[0]).distanceTo(h0);
  const armLen = pos(R, arm('L').up).distanceTo(pos(R, arm('L').fore)) + pos(R, arm('L').fore).distanceTo(pos(R, arm('L').hand));

  // ---- present (Navigate hero): from hands-together, the left hand points at the tablet, then rises open-palm beside it while the
  // right hand comes up palm-up in front; the pose is held. Later greetings give the raised hand a small wave ("flourish").
  const PRES = { dur: opt.presentDur ?? 1.35, flourish: 2.2,
    point:  { wrist: [0.78, 0.1, 0.5], finger: [0.8, -0.3, 0.5] },
    raise:  { wrist: [0.62, 0.74, 0.42], finger: [0.45, 0.88, 0.1], elbow: [0.8, 0.3, 0.1] },
    palmUp: { wrist: [0.42, 0.28, 0.62], finger: [0.85, 0.12, 0.5], elbow: [-0.55, 0.42, 0.15] }, ...(opt.present || {}) };
  const durs = { wave: opt.waveDur + (opt.nodAfter ? 1.3 : 0) }; if (opt.action === 'present') { durs.present = PRES.dur; durs.flourish = PRES.flourish; }

  // ---- motion capture (e.g. Mixamo FBX -> tools/fbx2joints.mjs): joint positions per frame, retargeted by bone directions ----
  // Each Max bone is turned so its axis (Blender bones point along +Y) follows the matching capture segment; hips and chest take
  // their facing from the hip and shoulder lines; hands take their full orientation from the palm; feet stay planted by leg IK.
  const MOCAP = {}; for (const [k, d] of Object.entries(opt.mocap || {})) if (d && d.frames) { const ix = new Map(d.names.map((n, i) => [n, i])); MOCAP[k] = { ...d, ix, speed: d.speed || 1 }; durs[k] = d.duration / (d.speed || 1) + (opt.nodAfter ? 1.3 : 0); }
  const capVec = (a) => LAT.clone().multiplyScalar(a[0]).addScaledVector(UP, a[1]).addScaledVector(FWD, a[2]); // capture axes (x = left, y = up, z = forward) -> rig
  const yAxis = (W, b) => V().setFromMatrixColumn(W.get(b), 1).normalize();
  const aimY = (W, b, dir) => { if (!b || !dir || dir.lengthSq() < 1e-12) return; rotateAround(W, b, pos(W, b), Q().setFromUnitVectors(yAxis(W, b), dir.clone().normalize())); };
  const basis = (x, y) => { const X = x.clone().normalize(), Y = y.clone().addScaledVector(X, -y.dot(X)).normalize(); return Q().setFromRotationMatrix(M4().makeBasis(X, Y, V().crossVectors(X, Y))); };
  const SEG = (s, S) => [[`DEF-shoulder.${s}`, `${S}Shoulder`, `${S}Arm`], [`DEF-upper_arm.${s}`, `${S}Arm`, `${S}ForeArm`], [`DEF-forearm.${s}`, `${S}ForeArm`, `${S}Hand`]];
  const FINGERS = (s, S) => [['f_index', 'Index'], ['f_middle', 'Middle'], ['f_ring', 'Ring'], ['f_pinky', 'Pinky'], ['thumb', 'Thumb']].flatMap(([m, x]) => [1, 2, 3].map((k) => [`DEF-${m}.0${k}.${s}`, `${S}Hand${x}${k}`, `${S}Hand${x}${k + 1}`]));
  // torso shape from the body mesh (rest pose): per height band, an ellipse in the floor plane; arms are pushed outside it
  const BANDS = (() => { const bodyName = (opt.bodyMesh || '').replace(/\./g, ''); const extra = (opt.bodyExtra || []).map((n) => n.replace(/\./g, '')); const ms = [];
    model.traverse((o) => { if (!o.isMesh) return; const nm = o.name.replace(/_\d+$/, ''), pn = o.parent?.name; const names = [bodyName, ...extra].filter(Boolean);
      if (names.length ? names.some((n) => nm === n || pn === n) : /Body/i.test(nm + pn)) { ms.push(o); o.skeleton?.update(); } });
    if (!ms.length) return null; model.updateMatrixWorld(true); const toW = model.matrixWorld, toM = toW.clone().invert(), rc = new THREE.Raycaster();
    const c0 = h0.clone(), y0 = h0.dot(UP) - torso * 1.2, y1 = h0.dot(UP) + torso * 1.1, step = (y1 - y0) / 60, bands = [];
    const cast = (from, dir) => { rc.set(from.clone().applyMatrix4(toW), dir.clone().transformDirection(toW)); const h = rc.intersectObjects(ms, false)[0]; return h ? h.point.applyMatrix4(toM) : null; };
    for (let k = 0; k < 60; k++) { const y = y0 + (k + 0.5) * step, base = c0.clone().addScaledVector(UP, y - c0.dot(UP));
      const xp = cast(base.clone().addScaledVector(LAT, 2), LAT.clone().negate()), xn = cast(base.clone().addScaledVector(LAT, -2), LAT), zp = cast(base.clone().addScaledVector(FWD, 2), FWD.clone().negate()), zn = cast(base.clone().addScaledVector(FWD, -2), FWD);
      if (!xp || !xn || !zp || !zn) { bands.push(null); continue; }
      const a = xn.dot(LAT), b2 = xp.dot(LAT), c = zn.dot(FWD), d = zp.dot(FWD); bands.push({ cx: (a + b2) / 2, rx: (b2 - a) / 2, cz: (c + d) / 2, rz: (d - c) / 2 }); }
    return { y0, step, bands }; })();
  const outside = (p, margin) => { if (!BANDS) return p; const y = p.dot(UP), k = Math.floor((y - BANDS.y0) / BANDS.step), b = BANDS.bands[k]; if (!b) return p;
    const x = p.dot(LAT) - b.cx, z = p.dot(FWD) - b.cz, rx = b.rx + m(margin), rz = b.rz + m(margin), d = Math.sqrt((x / rx) ** 2 + (z / rz) ** 2); if (d >= 1 || d < 1e-6) return p;
    return p.clone().addScaledVector(LAT, x / d - x).addScaledVector(FWD, z / d - z); };
  const restHipFrame = basis(pos(R, leg('L').up).sub(pos(R, leg('R').up)), pos(R, spine[0]).sub(h0));
  function mocapPose(cap, tc) {
    const f = Math.min(cap.frames.length - 1, Math.max(0, tc * cap.fps)), i0 = Math.floor(f), i1 = Math.min(i0 + 1, cap.frames.length - 1), k = f - i0;
    const J = (n) => { const i = cap.ix.get(n); if (i == null) return null; const a = cap.frames[i0][i], b = cap.frames[i1][i]; return capVec([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]); };
    const D = (a, b) => { const A = J(a), Bv = J(b); return A && Bv ? Bv.sub(A) : null; };
    // hips: facing from the hip line and the spine
    const RJ = (n) => { const i = cap.ix.get(n); return i == null ? null : capVec(cap.rest[i]); };
    const hq = basis(D('RightUpLeg', 'LeftUpLeg'), D('Hips', 'Spine')).multiply(basis(RJ('LeftUpLeg').sub(RJ('RightUpLeg')), RJ('Spine').sub(RJ('Hips'))).invert()); // the capture's hip turn, relative to its rest
    const hipX = M4().makeTranslation(h0.x, h0.y, h0.z).multiply(M4().makeRotationFromQuaternion(hq)).multiply(M4().makeTranslation(-h0.x, -h0.y, -h0.z));
    const W = fk(hipX, new Map());
    // spine, neck, head: the capture's change from its own rest, applied on top of this character's posture (a squat body keeps its shape)
    const RD = (a, b) => { const i = cap.ix.get(a), j = cap.ix.get(b); return i == null || j == null ? null : capVec(cap.rest[j]).sub(capVec(cap.rest[i])); };
    const rel = (bn, a, b) => { const bone = B(bn), now = D(a, b), r0 = RD(a, b); if (!bone || !now || !r0) return; const restDir = yAxis(R, bone).applyQuaternion(hq);
      aimY(W, bone, restDir.applyQuaternion(Q().setFromUnitVectors(r0.normalize(), now.normalize()))); };
    rel('DEF-spine.001', 'Spine', 'Spine1'); rel('DEF-spine.002', 'Spine1', 'Spine2'); rel('DEF-spine.003', 'Spine2', 'Neck');
    { // chest twist: shoulder line
      const ax = yAxis(W, chest), cur = pos(W, arm('L').up).sub(pos(W, arm('R').up)), tgt = D('RightArm', 'LeftArm');
      if (tgt) { const c = cur.addScaledVector(ax, -cur.dot(ax)).normalize(), t2 = tgt.addScaledVector(ax, -tgt.dot(ax)).normalize(); rotateAround(W, chest, pos(W, chest), Q().setFromUnitVectors(c, t2)); } }
    if (neck) rel(neck.name, 'Neck', 'Head'); if (headDef) rel(headDef.name, 'Head', 'HeadTop_End');
    for (const [s, S] of [['L', 'Left'], ['R', 'Right']]) {
      // a wider body than the capture actor: swing hanging arms outward (scaled by how far they point down) so they clear the hips
      const spread = (dir) => { if (!dir) return dir; const dn = Math.max(0, -dir.clone().normalize().dot(UP)); return dir.applyAxisAngle(FWD, THREE.MathUtils.degToRad((s === 'L' ? 1 : -1) * (opt.armSpread ?? 0) * dn)); };
      rel(`DEF-shoulder.${s}`, `${S}Shoulder`, `${S}Arm`); // shoulders: the capture's change only, so the model keeps its own shoulder line
      for (const [b, a, c] of SEG(s, S)) if (!b.includes('shoulder')) aimY(W, B(b), spread(D(a, c)));
      // keep elbow and wrist outside the body (fitted to this character's torso), then re-solve the arm
      { const cA = arm(s); const e0 = pos(W, cA.fore), w0 = pos(W, cA.hand); const e1 = outside(e0, 0.035), w1 = outside(w0, 0.045);
        if (!e1.equals(e0) || !w1.equals(w0)) { ik(W, cA, w1, e1.clone().sub(pos(W, cA.up).add(w1).multiplyScalar(0.5)).normalize()); } }
      const hand = arm(s).hand; const fD = D(`${S}Hand`, `${S}HandMiddle1`), iD = D(`${S}Hand`, `${S}HandIndex1`), pD = D(`${S}Hand`, `${S}HandPinky1`);
      if (fD && iD && pD) setRot(W, hand, handRotFor(W, s, fD.normalize(), V().crossVectors(iD, pD).normalize()));
      for (const [b, a, c] of FINGERS(s, S)) aimY(W, B(b), D(a, c));
    }
    for (const side of ['L', 'R']) { const c = leg(side), S = side === 'L' ? 'Left' : 'Right'; const kn = J(`${S}Leg`), up0 = J(`${S}UpLeg`), ft = J(`${S}Foot`);
      const pole = kn && up0 && ft ? kn.sub(up0.add(ft).multiplyScalar(0.5)).normalize() : FWD.clone(); ik(W, c, side === 'L' ? fL : fR, pole.lengthSq() > 0.5 ? pole : FWD.clone());
      setRot(W, c.hand, rotOf(R, c.hand)); const toe = B(`DEF-toe.${side}`); if (toe) setRot(W, toe, rotOf(R, toe)); }
    return W;
  }
  // opt.mocapArms: which arms take the capture (e.g. ['R'] keeps the other hand where the rest pose has it)
  const KEEP = new Set(['L', 'R'].filter((s) => opt.mocapArms && !opt.mocapArms.includes(s)).flatMap((s) => { const sh = arm(s).sh || arm(s).up; return sh ? sub(sh) : []; }));
  const blendW = (Wa, Wb, w) => { const out = new Map(), pa = V(), qa = Q(), sa = V(), pb = V(), qb = Q(), sb = V();
    for (const b of bones) { if (KEEP.has(b)) { out.set(b, Wa.get(b).clone()); continue; } Wa.get(b).decompose(pa, qa, sa); Wb.get(b).decompose(pb, qb, sb); out.set(b, M4().compose(pa.clone().lerp(pb, w), qa.clone().slerp(qb, w), sa.clone().lerp(sb, w))); } return out; };

  function pose(t, waveT = -1, clip = 'wave', held = false) {
    const presenting = opt.action === 'present';
    const pT = presenting ? (clip === 'present' && waveT >= 0 ? waveT : (held || (clip === 'flourish' && waveT >= 0) ? PRES.dur : -1)) : -1;
    const fT = presenting && clip === 'flourish' && waveT >= 0 ? waveT : -1;
    const u1 = pT < 0 ? 0 : smoother(pT / 0.5), u2 = pT < 0 ? 0 : smoother((pT - 0.42) / 0.68), u3 = pT < 0 ? 0 : smoother((pT - 0.35) / 0.65);
    const pres = Math.max(u1 * 0.6, u2, u3 * 0.8);
    const fl = fT < 0 ? 0 : smooth(fT / 0.35) * (1 - smooth((fT - (PRES.flourish - 0.45)) / 0.45)), flOsc = Math.sin((2 * Math.PI * Math.max(0, fT - 0.15)) / 0.8);
    if (presenting) waveT = -1;
    const capT = MOCAP[clip] && waveT >= 0 ? waveT : -1; if (capT >= 0) waveT = -1;
    let nodA = 0; if (capT >= 0 && opt.nodAfter) { const u = capT - (MOCAP[clip].duration / MOCAP[clip].speed - 0.15); // a nod of approval: down-up, then a smaller one
      if (u > 0 && u < 0.55) nodA = 11 * Math.sin(Math.PI * u / 0.55); else if (u >= 0.55 && u < 0.95) nodA = 5 * Math.sin(Math.PI * (u - 0.55) / 0.4); }
    if (clip === 'wave' && waveT >= 0 && opt.nodAfter) { const u = waveT - (opt.waveDur - 0.1); // the same nod after a wave
      if (u > 0 && u < 0.55) nodA = 11 * Math.sin(Math.PI * u / 0.55); else if (u >= 0.55 && u < 0.95) nodA = 5 * Math.sin(Math.PI * (u - 0.55) / 0.4); }
    // --- idle signals ---
    const br = Math.sin((2 * Math.PI * t) / 4.3);                                     // breath
    const sh = 0.65 * Math.sin((2 * Math.PI * t) / 9.7) + 0.35 * Math.sin((2 * Math.PI * t) / 5.9 + 1.3); // weight shift
    const yawI = 0.6 * Math.sin((2 * Math.PI * t) / 11.3 + 0.4);
    const nod = Math.sin((2 * Math.PI * t) / 6.7 + 0.8), tip = Math.sin((2 * Math.PI * t) / 8.3 + 2.1);
    // --- wave envelope ---
    const D = opt.waveDur, inW = waveT >= 0 && waveT <= D;
    const RU = opt.raiseDur ?? 1.15, RD = opt.lowerDur ?? 1.25; const ease = opt.raiseEase === 'sine' ? (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x))) : smoother;
    const up = inW ? ease(waveT / RU) * (1 - ease((waveT - (D - RD)) / RD)) : 0;           // arm raised amount
    const wv = inW ? smooth((waveT - 0.95) / 0.45) * (1 - smooth((waveT - (D - 1.55)) / 0.45)) : 0;      // wave oscillation amount
    const osc = Math.sin((2 * Math.PI * Math.max(0, waveT - 0.95)) / 0.95);
    const s = opt.waveSide, sg = S(s);

    // --- hips & spine ---
    const shift = hipShift.clone().addScaledVector(LAT, m(0.011) * sh - sg * m(0.012) * up).addScaledVector(UP, -m(0.003) * Math.abs(sh));
    const roll = baseRoll + THREE.MathUtils.degToRad(1.4 * sh + sg * 1.8 * up);
    const hipX = hipXOf(shift, roll, THREE.MathUtils.degToRad(yawI - sg * 2.5 * up + 6 * pres), THREE.MathUtils.degToRad(0.4 * br));
    const deltas = new Map();
    const spineRoll = (spineFix - THREE.MathUtils.degToRad(1.4 * sh + sg * 1.8 * up) - THREE.MathUtils.degToRad(sg * 2.2 * up)) / spine.length;
    spine.forEach((b, i) => deltas.set(b, [[FWD, spineRoll], [LAT, THREE.MathUtils.degToRad(i >= 1 ? -0.55 * br : 0)], [UP, THREE.MathUtils.degToRad(i >= 2 ? sg * 1.6 * up - 0.4 * yawI + 1.5 * pres : 0)]]));
    for (const side of ['L', 'R']) { const shb = arm(side).sh; if (shb) deltas.set(shb, [[FWD, THREE.MathUtils.degToRad(S(side) * ((opt.shoulderRaise ?? 4) + 0.8 * br + (side === s ? 3 * up : 0) + (side === 'L' ? 5 * u2 : 0)))]]); }
    let W = fk(hipX, deltas);
    // head: keep upright, add drift, tilt toward the waving hand
    if (headDef) { const turn = 0.6 * Math.sin((2 * Math.PI * t) / 7.9 + 0.3) + 0.4 * Math.sin((2 * Math.PI * t) / 4.6 + 2.0);
      const tgt = Q().setFromAxisAngle(UP, THREE.MathUtils.degToRad(3.2 * turn + sg * 3 * up - 2 * pres)).multiply(Q().setFromAxisAngle(LAT, THREE.MathUtils.degToRad(2.4 * nod - 2 * up + nodA))).multiply(Q().setFromAxisAngle(FWD, THREE.MathUtils.degToRad(2.6 * tip + sg * (opt.waveHeadTilt ?? 5) * up))).multiply(restHeadRot);
      const cur = rotOf(W, headDef); setRot(W, headDef, cur.slerp(tgt, 0.85)); }

    // --- legs: feet planted ---
    for (const side of ['L', 'R']) { const c = leg(side); const target = side === 'L' ? fL : fR; ik(W, c, target, FWD.clone().addScaledVector(LAT, S(side) * 0.15));
      setRot(W, c.hand, rotOf(R, c.hand)); const toe = B(`DEF-toe.${side}`); if (toe) setRot(W, toe, rotOf(R, toe)); }

    // --- arms ---
    const hp = pos(W, hips), hr = rotOf(W, hips).multiply(rotOf(R, hips).invert());     // hip frame (rotation relative to rest)
    const hipF = FWD.clone().applyQuaternion(hr), hipL = LAT.clone().applyQuaternion(hr), hipU = UP.clone().applyQuaternion(hr);
    for (const side of ['L', 'R']) {
      const c = arm(side), sgn = S(side); if (!c.up || !c.fore || !c.hand) continue;
      // hands together in front, placed like Doc's: body-frame offsets from the hips scaled by torso length
      const H = HANDS[side]; const bf = (v) => hipL.clone().multiplyScalar(v[0]).addScaledVector(hipU, v[1]).addScaledVector(hipF, v[2]);
      const clasp = hp.clone().addScaledVector(bf(H.wrist), torso).addScaledVector(hipF, m(opt.handForward ?? 0));
      const shp0 = pos(W, c.up); const elbowGoal = hp.clone().addScaledVector(bf(H.elbow), torso);
      const claspPole = elbowGoal.sub(shp0.clone().add(clasp).multiplyScalar(0.5)).normalize();
      const claspF = bf(H.finger).normalize(), claspN = bf(H.cross).normalize();
      let target = clasp, pole = claspPole, fDir = claspF, nDir = claspN; let handsOnHips = false, hipW = 0;
      if (opt.restPose === 'hips') { // hands on hips: wrists just outside the body at belt height, elbows out and a little back, fingers forward and down
        const yb = hp.dot(UP) + torso * (opt.hipsHeight ?? 0.16); const probe = hp.clone().addScaledVector(UP, yb - hp.dot(UP));
        let bx = torso * 0.55, bz = 0; if (BANDS) { const k = Math.floor((yb - BANDS.y0) / BANDS.step), b = BANDS.bands[k]; if (b) { bx = b.rx + m(opt.hipsOutSide?.[side] ?? opt.hipsOut ?? 0.035); bz = b.cz - b.rz * (opt.hipsBack ?? 0.05) - probe.dot(FWD); probe.addScaledVector(LAT, b.cx - probe.dot(LAT)); } }
        target = probe.addScaledVector(hipL, sgn * bx).addScaledVector(hipF, bz + m(opt.hipsForward ?? 0)).addScaledVector(hipU, m(0.004) * br);
        pole = hipL.clone().multiplyScalar(sgn).addScaledVector(hipF, -0.2).addScaledVector(hipU, -0.1).normalize();
        fDir = hipF.clone().multiplyScalar(0.9).addScaledVector(hipU, -0.18).addScaledVector(hipL, -sgn * 0.12).normalize(); // handshake orientation: fingers forward, thumb up
        nDir = hipL.clone().multiplyScalar(-sgn).multiplyScalar(side === 'L' ? -1 : 1); // palm toward the body (cross-product side)
        handsOnHips = true; hipW = 1;
      }
      let handQ = null;
      if (side !== s && up > 0 && !handsOnHips) {
        // the resting hand while the other one waves: drops to her side, then comes back
        const shp = pos(W, c.up);
        const hang = hp.clone().add(pos(R, c.hand).sub(h0).applyQuaternion(hr)).addScaledVector(hipL, -sgn * torso * 0.08).addScaledVector(hipF, m(0.02)); // her rest-pose hand, a little closer in
        const ctrl = clasp.clone().lerp(hang, 0.5).addScaledVector(hipF, m(0.05)).addScaledVector(hipL, sgn * m(0.03));
        const u = smoother(Math.min(1, up * 1.15)), a1 = (1 - u) * (1 - u), a2 = 2 * u * (1 - u), a3 = u * u;
        target = clasp.clone().multiplyScalar(a1).addScaledVector(ctrl, a2).addScaledVector(hang, a3);
        pole = claspPole.clone().lerp(hipF.clone().multiplyScalar(-1).addScaledVector(hipL, sgn * 0.4).normalize(), u).normalize();
        handQ = handRotFor(W, side, claspF, claspN).slerp(hr.clone().multiply(rotOf(R, c.hand)), u);
      }
      if (side === s && up > 0) {
        const shp = pos(W, c.up);
        const wavePos = shp.clone().addScaledVector(LAT, sgn * m(opt.waveOut ?? 0.27)).addScaledVector(UP, m(opt.waveUp ?? 0.2)).addScaledVector(FWD, m(0.07)).addScaledVector(LAT, sgn * m(0.03) * osc * wv);
        const start = target.clone(), u = up;
        if (handsOnHips) { // from the hip: the hand comes forward in front of the body first, then up and out (cubic path, no binding at the elbow)
          const c1 = start.clone().addScaledVector(FWD, m(0.24)).addScaledVector(UP, m(0.06)).addScaledVector(LAT, -sgn * m(0.02));
          const c2 = wavePos.clone().addScaledVector(FWD, m(0.2)).addScaledVector(UP, m(-0.12)).addScaledVector(LAT, -sgn * m(0.06));
          const b0 = (1 - u) ** 3, b1 = 3 * u * (1 - u) ** 2, b2 = 3 * u * u * (1 - u), b3 = u ** 3;
          target = start.clone().multiplyScalar(b0).addScaledVector(c1, b1).addScaledVector(c2, b2).addScaledVector(wavePos, b3);
        } else { const ctrl = start.clone().addScaledVector(LAT, sgn * m(0.26)).addScaledVector(UP, m(0.02)).addScaledVector(FWD, m(0.14));
          const a1 = (1 - u) * (1 - u), a2 = 2 * u * (1 - u), a3 = u * u;            // quadratic arc, so the hand sweeps out around the body
          target = start.clone().multiplyScalar(a1).addScaledVector(ctrl, a2).addScaledVector(wavePos, a3); }
        pole = pole.clone().lerp(LAT.clone().multiplyScalar(sgn * 0.55).addScaledVector(UP, -0.8).addScaledVector(FWD, 0.1), handsOnHips ? smoother(u) : smooth(u * 1.4)).normalize();
        const waveF = UP.clone().multiplyScalar(0.92).addScaledVector(LAT, sgn * 0.25).applyAxisAngle(FWD, THREE.MathUtils.degToRad(-sgn * 24 * osc * wv)).normalize();
        const waveN = FWD.clone().addScaledVector(LAT, -sgn * 0.12).normalize().multiplyScalar(side === 'L' ? -1 : 1); // cross-product side (palm faces the camera)
        const k = handsOnHips ? smoother((u - 0.1) / 0.75) : smooth((u - 0.25) / 0.6); fDir = fDir.clone().lerp(waveF, k).normalize(); nDir = nDir.clone().lerp(waveN, k).normalize(); if (handsOnHips) hipW = 1 - k;
      }
      if (presenting && pT >= 0) {
        const bob = m(0.006) * Math.sin((2 * Math.PI * t) / 3.1 + (side === 'L' ? 0 : 1.7));
        if (side === 'L') {
          const pnt = hp.clone().addScaledVector(bf(PRES.point.wrist), torso), rs = hp.clone().addScaledVector(bf(PRES.raise.wrist), torso).addScaledVector(hipU, bob + m(0.012) * fl);
          target = clasp.clone().lerp(pnt, u1).lerp(rs, u2).addScaledVector(hipL, m(0.012) * flOsc * fl);
          const poleP = hipL.clone().multiplyScalar(0.5).addScaledVector(hipU, -0.8).addScaledVector(hipF, -0.2).normalize();
          const poleR = hp.clone().addScaledVector(bf(PRES.raise.elbow), torso).sub(pos(W, c.up).add(rs).multiplyScalar(0.5)).normalize();
          pole = claspPole.clone().lerp(poleP, u1).lerp(poleR, u2).normalize();
          const fP = bf(PRES.point.finger).normalize(), fR0 = bf(PRES.raise.finger).normalize().applyAxisAngle(hipF, THREE.MathUtils.degToRad(-12 * flOsc * fl));
          const nP = hipU.clone(), nR = hipF.clone().addScaledVector(hipL, -0.15).normalize().negate();
          fDir = claspF.clone().lerp(fP, u1).lerp(fR0, u2).normalize(); nDir = claspN.clone().lerp(nP, u1).lerp(nR, u2).normalize();
        } else {
          const pu = hp.clone().addScaledVector(bf(PRES.palmUp.wrist), torso).addScaledVector(hipU, bob);
          target = clasp.clone().lerp(pu, u3);
          const poleU = hp.clone().addScaledVector(bf(PRES.palmUp.elbow), torso).sub(pos(W, c.up).add(pu).multiplyScalar(0.5)).normalize();
          pole = claspPole.clone().lerp(poleU, u3).normalize();
          fDir = claspF.clone().lerp(bf(PRES.palmUp.finger).normalize(), u3).normalize();
          nDir = claspN.clone().lerp(hipU.clone().multiplyScalar(opt.palmUpSign ?? -1), u3).normalize();
        }
      }
      ik(W, c, target, pole);
      if (hipW > 0) { // no wrist twist: fingers carry on from the forearm (bent down over the hip), palm turned in; fades out as the hand leaves the hip
        const fa = pos(W, c.hand).sub(pos(W, c.fore)).normalize(); fDir = fDir.clone().lerp(fa.clone().lerp(fDir, 0.75), hipW).normalize();
        nDir = nDir.clone().addScaledVector(fDir, -nDir.dot(fDir)).normalize(); }
      setRot(W, c.hand, handQ || handRotFor(W, side, fDir, nDir));
      // waving hand: bring the outer fingers in line with the index finger (less fanned)
      if (side === s && up > 0 && opt.waveFingersAlign) { const kf = smooth((up - 0.3) / 0.5) * opt.waveFingersAlign, idx = B(`DEF-f_index.01.${side}`);
        if (idx && kf > 0) { const ref = yAxis(W, idx);
          for (const f of ['f_middle', 'f_ring', 'f_pinky']) for (const n of ['01', '02', '03']) { const bn = B(`DEF-${f}.${n}.${side}`); if (!bn) continue;
            const cur = yAxis(W, bn); rotateAround(W, bn, pos(W, bn), Q().slerpQuaternions(Q(), Q().setFromUnitVectors(cur, ref), kf)); } } }
    }

    // --- rest taken from a capture's first frame (opt.mocapRest), with breathing and head drift on top ---
    const restCap = MOCAP[opt.mocapRest]; if (restCap) { W = mocapPose(restCap, 0);
      if (chest) rotateAround(W, chest, pos(W, chest), Q().setFromAxisAngle(LAT, THREE.MathUtils.degToRad(-0.8 * br)).multiply(Q().setFromAxisAngle(UP, THREE.MathUtils.degToRad(0.8 * yawI))));
      if (headDef) rotateAround(W, headDef, pos(W, headDef), Q().setFromAxisAngle(UP, THREE.MathUtils.degToRad(2.5 * Math.sin((2 * Math.PI * t) / 7.9)))
        .multiply(Q().setFromAxisAngle(LAT, THREE.MathUtils.degToRad(1.6 * nod))).multiply(Q().setFromAxisAngle(FWD, THREE.MathUtils.degToRad(1.4 * tip)))); }
    // --- motion capture clip on top (eased in and out of the rest) ---
    const cap = MOCAP[clip]; if (cap && capT >= 0) { const Dc = cap.duration / cap.speed, ein = cap.blendIn ?? opt.blendIn ?? 0.45, eout = cap.blendOut ?? opt.blendOut ?? 0.55;
      const w = smoother(capT / ein) * (1 - smoother((capT - (Dc - eout)) / eout)); if (w > 0) W = blendW(W, mocapPose(cap, Math.min(capT, Dc) * cap.speed), w); }
    // --- write back (rig space == bone local space) ---
    for (const b of bones) W.get(b).decompose(b.position, b.quaternion, b.scale);
  }
  // head follow: on the flattened rig, rotating the head bone alone leaves its chained nodes (e.g. Max.Head) behind
  const headFollowers = (hb) => { const set = new Set(); for (const r of [headDef, hb]) if (r && kids.has(r)) sub(r).forEach((x) => set.add(x)); set.delete(hb); return [...set].filter((x) => x.parent === hb?.parent); };
  return { pose, waveDur: opt.waveDur, durs, bones, headFollowers, info: { bands: BANDS, torso, h0: h0.toArray(), baseRollDeg: THREE.MathUtils.radToDeg(baseRoll), spineFixDeg: THREE.MathUtils.radToDeg(spineFix), armLen, rigScale } };
}
