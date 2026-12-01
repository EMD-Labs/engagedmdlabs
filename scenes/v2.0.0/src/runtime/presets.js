// Saved scene layouts. A scene is plain data: frame, cast (in greeting order), interfaces, camera and fit.
export const PRESETS = {
  // Homepage hero (600x578 comp): tablet left, Doc behind-left, Flo in front-right
  hero: (src = {}) => ({
    frame: { width: 600, height: 578 },
    cast: [
      { name: 'doc', src: src.doc, x: -0.16, z: -0.14, rotY: 0.04 },
      { name: 'flo', src: src.flo, x: 0.14, z: 0.3, rotY: -0.06, scale: 0.9 },
    ],
    interfaces: [{ type: 'tablet', rect: [0.06, 0.0294, 0.5867, 0.839] }],
    camera: { fov: 20, position: [-0.45, 1.5, 6.4], target: [0.0, 0.84, 0.0] },
    fit: [0.632, 0.284, 0.968, 0.958],
    stagger: 1.85,
  }),
};
