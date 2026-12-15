// АГОРА ТЕХАС — 3D-карта (цифровой двойник). Загружается лениво только в
// режиме «3D» на /map. Без сборки: three.js с CDN как ES-модуль.
//
// Координаты данных (как в мастер-плане): d — метры от дороги на запад,
// y — метры от южной границы на север. В сцене 1 единица = 1 метр, Y — вверх,
// север — направление −Z, восток — +X (дорога у X ≈ 0, участок уходит в −X).
// (В ТЗ указано x = d; это зеркалит карту, поэтому берём x = −d.)
// Привязка к земле — точная граница из межевания (window.AGORA_LAND).
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm';
import { MapControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/MapControls.js/+esm';
import { makeGround } from '/map3d/ground.js';

import { FX, POLY_LOCAL as POLY, span, toScene, fromScene, LOT2D, insideLot, clipX, defaultFence, sunAt, GRID_TO_TRUE } from '/map3d/geo.js';
export { toScene, fromScene };

function shapeGeo(pts2d, y) {
  const shape = new THREE.Shape(pts2d.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

// ─── Цвета ──────────────────────────────────────────────────────────────────
const CAT = {
  building: '#d8b48a', residence: '#c79f7a', lodging: '#e3c49c', wellness: '#d4876a', farm: '#9fbf72',
  utility: '#8aa3b5', infrastructure: '#a19b8f', parking: '#b6b0a3', landmark: '#c4894a', feature: '#e2b25a',
  water: '#5aa6d2', reserve: '#c7c1b2',
};
const PATH_STYLE = {
  ribbon_road: { color: '#b8a888', layer: 'paths' }, road: { color: '#a8987a', layer: 'paths' },
  track: { color: '#a89a6e', layer: 'paths' }, trail: { color: '#e8873a', layer: 'run' },
  walkway: { color: '#6fa85a', layer: 'paths' }, hedge: { color: '#4f7f3d', layer: 'trees' },
  utility: { color: '#8a5a32', layer: 'nets' },
  creek: { color: '#5aa6d2', layer: 'paths' },
};

// ─── Ленты (дороги и тропы) ─────────────────────────────────────────────────
function ribbon(points, width, y, closed) {
  const pts = closed ? points.concat([points[0]]) : points;
  const pos = [], idx = [];
  const half = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const nx = -dz, nz = dx;
    pos.push(p[0] + nx * half, y, p[1] + nz * half, p[0] - nx * half, y, p[1] - nz * half);
    if (i < pts.length - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// Пунктир: режем линию на отрезки «есть / нет»
function dashed(points, on, off, closed) {
  const pts = closed ? points.concat([points[0]]) : points;
  const out = [];
  let draw = true, left = on, cur = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    let a = pts[i]; const b = pts[i + 1];
    let segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (segLen > 0) {
      const step = Math.min(left, segLen), t = step / segLen;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (draw) cur.push(p);
      left -= step; segLen -= step; a = p;
      if (left <= 1e-6) {
        if (draw && cur.length >= 2) out.push(cur);
        draw = !draw; left = draw ? on : off; cur = [p];
      }
    }
  }
  if (draw && cur.length >= 2) out.push(cur);
  return out;
}

// ─── Примитивы объектов ─────────────────────────────────────────────────────
const STONE = '#9a8670';
// Каменная «шероховатость» без трещин: смещение зависит только от координат вершины,
// поэтому совпадающие вершины соседних граней сдвигаются одинаково
function roughen(geo, amount, lift) {
  const p = geo.attributes.position;
  const h = (x, y, z, k) => { const s = Math.sin(Math.round(x * 100) * 12.9898 + Math.round(y * 100) * 4.1414 + Math.round(z * 100) * 78.233 + k) * 43758.5453; return s - Math.floor(s) - 0.5; };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x + h(x, y, z, 1) * amount, y > 0.2 ? y * (1 + h(x, y, z, 2) * lift) : y, z + h(x, y, z, 3) * amount);
  }
  geo.computeVertexNormals();
  return geo;
}
// Сектор кольца (углы — компасные в осях объекта: 0 = север объекта, 90 = восток), высота height
function sectorGeo(r0, r1, a0, a1, height) {
  const s = new THREE.Shape(), n = Math.max(6, Math.round(Math.abs(a1 - a0) / 5));
  const P = (rr, a) => [rr * Math.sin(a * Math.PI / 180), rr * Math.cos(a * Math.PI / 180)];
  for (let i = 0; i <= n; i++) { const [x, y] = P(r1, a0 + (a1 - a0) * i / n); if (i) s.lineTo(x, y); else s.moveTo(x, y); }
  if (r0 > 0.01) for (let i = n; i >= 0; i--) { const [x, y] = P(r0, a0 + (a1 - a0) * i / n); s.lineTo(x, y); }
  else s.lineTo(0, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);   // форма лежит на земле, «север формы» = −Z, высота вверх
  return geo;
}
// Размеры амфитеатра от внешнего радиуса R (нужны и для формы, и для столкновений)
export function amphDims(R) {
  const Ra = R * 0.43;
  return { R, Ra, rock: [-80, 80], seats: [[80, 164], [196, 280]], wallR0: Ra + 6, mesaZ: -0.72 * R, mesaR: 0.42 * R };
}

function rng(seed) { let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function gableRoof(w, l, h) {
  const s = new THREE.Shape();
  s.moveTo(-l / 2 - 0.3, 0); s.lineTo(l / 2 + 0.3, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w + 0.6, bevelEnabled: false });
  g.translate(0, 0, -(w + 0.6) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function buildShape(o, mat, edgeMat) {
  const g = new THREE.Group();
  const w = Number(o.w) || 2, l = Number(o.l) || 2, h = Number(o.h) || 0.3, r = Number(o.r) || 2;
  const add = (geo, m, y, opts) => {
    const mesh = new THREE.Mesh(geo, m || mat);
    mesh.position.y = y || 0;
    if (opts && opts.x) mesh.position.x = opts.x;
    if (opts && opts.z) mesh.position.z = opts.z;
    mesh.userData.pick = o.id;
    g.add(mesh);
    if (edgeMat && !(opts && opts.noEdge)) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat);
      e.position.copy(mesh.position); g.add(e);
    }
    return mesh;
  };
  switch (o.shape) {
    case 'house': {
      const wallH = h * 0.62;
      add(new THREE.BoxGeometry(w, wallH, l), null, wallH / 2);
      add(gableRoof(w, l, h - wallH), null, wallH);
      break;
    }
    case 'pavilion': {
      const postH = h * 0.75;
      for (const sx of [-1, 1]) for (const sz of [-1, 0, 1])
        add(new THREE.CylinderGeometry(0.15, 0.15, postH, 6), null, postH / 2, { x: sx * (w / 2 - 0.3), z: sz * (l / 2 - 0.3), noEdge: true });
      add(gableRoof(w, l, h - postH), null, postH);
      break;
    }
    case 'greenhouse': {
      const geo = new THREE.CylinderGeometry(l / 2, l / 2, w, 16, 1, false, 0, Math.PI);
      geo.rotateZ(Math.PI / 2); geo.rotateX(Math.PI / 2);
      add(geo, null, 0); break;
    }
    case 'cylinder': add(new THREE.CylinderGeometry(r, r, h, 20), null, h / 2); break;
    case 'tower': {
      const legs = 4, top = 0.35;
      for (let i = 0; i < legs; i++) {
        const sx = i < 2 ? -1 : 1, sz = i % 2 ? -1 : 1;
        const leg = new THREE.CylinderGeometry(0.12, 0.18, h, 5);
        const m = add(leg, null, h / 2, { x: sx * (w / 2) * (1 - top / 2), z: sz * (l / 2) * (1 - top / 2), noEdge: true });
        m.rotation.z = -sx * 0.06; m.rotation.x = sz * 0.06;
      }
      for (let k = 1; k <= 3; k++) {
        const y = (h / 4) * k, s = 1 - (top * y) / h;
        add(new THREE.BoxGeometry(w * s, 0.12, 0.12), null, y, { z: (l / 2) * s, noEdge: true });
        add(new THREE.BoxGeometry(w * s, 0.12, 0.12), null, y, { z: -(l / 2) * s, noEdge: true });
        add(new THREE.BoxGeometry(0.12, 0.12, l * s), null, y, { x: (w / 2) * s, noEdge: true });
        add(new THREE.BoxGeometry(0.12, 0.12, l * s), null, y, { x: -(w / 2) * s, noEdge: true });
      }
      const lamp = add(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffb347', emissiveIntensity: 0.6 }), h + 0.7, { noEdge: true });
      lamp.userData.lantern = true;
      if (o.h_final && o.h_final > h) {
        const ghost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, o.h_final - h, 4), new THREE.MeshBasicMaterial({ color: '#c4894a', transparent: true, opacity: 0.4 }));
        ghost.position.y = h + (o.h_final - h) / 2; g.add(ghost);
      }
      break;
    }
    case 'gate': {
      const pw = Math.max(w, 1.2), opening = l * 0.6;
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(pw, h, (l - opening) / 2), null, h / 2, { z: s * (opening / 2 + (l - opening) / 4) });
      const arch = new THREE.TorusGeometry(opening / 2, 0.45, 6, 16, Math.PI);
      arch.rotateY(Math.PI / 2);
      add(arch, null, h * 0.55, { noEdge: true });
      break;
    }
    case 'rock_wall': {
      const geo = new THREE.BoxGeometry(w, h, l, 2, 2, Math.max(2, Math.round(l)));
      const p = geo.attributes.position, rnd = rng(o.id);
      for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) * (0.8 + rnd() * 0.5)); p.setY(i, p.getY(i) * (0.75 + rnd() * 0.5)); }
      geo.computeVertexNormals();
      add(geo, null, h / 2, { noEdge: true });
      break;
    }
    case 'ring': {
      const geo = new THREE.TorusGeometry(r, 0.35, 6, 32); geo.rotateX(Math.PI / 2);
      add(geo, null, Math.max(h, 0.35) / 2);
      add(new THREE.CylinderGeometry(0.8, 0.9, 0.3, 10), new THREE.MeshStandardMaterial({ color: '#6b4a32' }), 0.15, { noEdge: true });
      break;
    }
    case 'ring_path': {
      const geo = new THREE.RingGeometry(r - 1, r + 1, 64); geo.rotateX(-Math.PI / 2);
      add(geo, null, 0.07, { noEdge: true }); break;
    }
    case 'ring_sectors': {
      const geo = new THREE.CircleGeometry(r, 48); geo.rotateX(-Math.PI / 2);
      add(geo, null, 0.06, { noEdge: true });
      const n = Number(o.sectors) || 8, pts = [];
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push(0, 0.09, 0, Math.cos(a) * r, 0.09, Math.sin(a) * r); }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#5c7a3c' })); g.add(lines);
      const rim = new THREE.RingGeometry(r - 0.25, r + 0.25, 64); rim.rotateX(-Math.PI / 2);
      add(rim, new THREE.MeshBasicMaterial({ color: '#7b6a4a' }), 0.08, { noEdge: true });
      break;
    }
    case 'flat': { const geo = new THREE.PlaneGeometry(w, l); geo.rotateX(-Math.PI / 2); add(geo, null, 0.06, { noEdge: true }); break; }
    case 'disc': { const geo = new THREE.CircleGeometry(r, 48); geo.rotateX(-Math.PI / 2); add(geo, null, 0.06, { noEdge: true }); break; }
    case 'berm_ring': {
      // Кольцевая насыпь (бани, жилое кольцо): кольцо от двора до внешнего края, проход 3 м с запада на восток
      const inner = r * (o.id === 'bath_ring' ? 0.4 : 0.556), hh = Number(o.h) || 0.8, gap = Math.asin(Math.min(1, 1.6 / inner)) * 180 / Math.PI;
      for (const [a0, a1] of [[90 + gap, 270 - gap], [270 + gap, 450 - gap]]) add(sectorGeo(inner, r, a0, a1, hh), null, 0, { noEdge: true });
      g.userData.berm = { inner, r, h: hh };
      break;
    }
    case 'flat_dashed': {
      const geo = new THREE.PlaneGeometry(w, l); geo.rotateX(-Math.PI / 2);
      add(geo, new THREE.MeshBasicMaterial({ color: mat.color, transparent: true, opacity: 0.12, depthWrite: false }), 0.05, { noEdge: true });
      const hw = w / 2, hl = l / 2;
      const outline = new THREE.BufferGeometry().setFromPoints([[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl], [-hw, -hl]].map(([x, z]) => new THREE.Vector3(x, 0.1, z)));
      const line = new THREE.Line(outline, new THREE.LineDashedMaterial({ color: '#6d665a', dashSize: 2, gapSize: 1.5 }));
      line.computeLineDistances(); g.add(line);
      break;
    }
    case 'pond': {
      const geo = new THREE.CircleGeometry(0.5, 40); geo.rotateX(-Math.PI / 2); geo.scale(w, 1, l);
      add(geo, new THREE.MeshStandardMaterial({ color: '#4c9ccc', roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 }), 0.08, { noEdge: true });
      break;
    }
    case 'pole': {
      add(new THREE.CylinderGeometry(0.08, 0.08, h, 6), null, h / 2, { noEdge: true });
      add(new THREE.BoxGeometry(0.4, 0.3, 0.3), null, h, { noEdge: true });
      break;
    }
    case 'amphitheater': {
      // Круглая площадь для выступлений: арена, сцена, полукруг трибун со входом с юга,
      // скала-стена с севера (в осях объекта) и каменный козырёк над задней половиной круга.
      const D = amphDims(Number(o.r) || 15), H = Number(o.h) || 12, R = D.R, Ra = D.Ra;
      const floor = new THREE.CircleGeometry(R * 0.995, 64); floor.rotateX(-Math.PI / 2);
      add(floor, null, 0.03, { noEdge: true });                                        // площадь
      add(sectorGeo(2.2, Ra, -75, 75, 0.6), null, 0);                                   // сцена
      for (const [a0, a1] of D.seats) {
        for (let k = 0; k < 4; k++) add(sectorGeo(Ra + k * 1.5, Ra + (k + 1) * 1.5, a0, a1, 0.45 * (k + 1)), null, 0);   // трибуны
        add(roughen(sectorGeo(D.wallR0, R, a0, a1, 3.0), 0.35, 0.12), null, 0, { noEdge: true });                        // внешняя стена
      }
      add(roughen(sectorGeo(Ra, R * 1.05, D.rock[0], D.rock[1], H), 0.7, 0.14), null, 0, { noEdge: true });             // скала
      const mesa = roughen(new THREE.CylinderGeometry(D.mesaR * 0.86, D.mesaR, H * 1.3, 9, 5), 0.9, 0);
      add(mesa, null, H * 0.65, { z: D.mesaZ, noEdge: true });                                                          // вершина горы
      add(roughen(sectorGeo(0, Ra + 1.2, -100, 100, 0.8), 0.25, 0), null, H * 0.45, { noEdge: true });                  // козырёк
      g.userData.amph = D;
      break;
    }
    default: add(new THREE.BoxGeometry(w, h, l), null, h / 2);
  }
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; if (o.shape === 'amphitheater') m.receiveShadow = true; } });
  return g;
}

// Материал по статусу: planned — «призрак» с контуром; in_progress — каркас;
// done — сплошной цвет категории.
function materialsFor(o) {
  const color = new THREE.Color(o.shape === 'amphitheater' ? STONE : (CAT[o.category] || '#cccccc'));
  if (o.status === 'done') return { mat: new THREE.MeshStandardMaterial({ color, roughness: 0.85 }), edge: null };
  if (o.status === 'in_progress') {
    return { mat: new THREE.MeshStandardMaterial({ color, roughness: 0.9, wireframe: true }),
             edge: new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.6) }) };
  }
  return { mat: new THREE.MeshStandardMaterial({ color, roughness: 0.9, transparent: true, opacity: 0.38, depthWrite: false }),
           edge: new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.55), transparent: true, opacity: 0.85 }) };
}

// ─── Сцена ──────────────────────────────────────────────────────────────────
export function createScene(container, data, opts = {}) {
  let needs = true, raf = 0, frameHook = null;   // рендер по требованию
  const walk = { on: false, yaw: 0, pitch: 0, keys: new Set(), joy: { x: 0, y: 0 }, goal: null, last: 0, dirty: false };
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;            // тени считаются только в режиме «Солнце»
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 8000);
  const controls = new MapControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 8;
  controls.maxDistance = 2200;
  controls.screenSpacePanning = false;

  const hemi = new THREE.HemisphereLight('#f4efe2', '#6d7a4f', 1.1);
  const sun = new THREE.DirectionalLight('#fff3dc', 1.6);
  sun.position.set(-200, 400, 300);
  scene.add(hemi, sun);

  const layers = { zones: new THREE.Group(), objects: new THREE.Group(), paths: new THREE.Group(), run: new THREE.Group(),
                   trees: new THREE.Group(), nets: new THREE.Group(), context: new THREE.Group() };
  Object.values(layers).forEach((g) => scene.add(g));

  // Земля — сменный модуль (сейчас плоская; потом карта высот)
  const ground = makeGround(THREE, { lot: LOT2D, shapeGeo, fx: FX, renderer });
  layers.context.add(ground.object);
  ground.object.traverse((m) => { if (m.isMesh) m.receiveShadow = true; });

  // Зоны — полосы по d, обрезанные контуром
  const zoneLabels = [];
  for (const z of data.zones) {
    const x0 = -Number(z.d_to), x1 = -Number(z.d_from);
    const poly = clipX(LOT2D, x0, x1);
    if (poly.length < 3) continue;
    const mat = new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: z.no_build ? 0.55 : 0.42, depthWrite: false });
    const mesh = new THREE.Mesh(shapeGeo(poly, 0.04), mat);
    layers.zones.add(mesh);
    const xm = (x0 + x1) / 2, sp = span(FX + xm);
    if (sp) zoneLabels.push({ text: z.name_ru, text_en: z.name_en, pos: new THREE.Vector3(xm, 0.5, -(sp[0] + sp[1]) / 2), zone: true, noBuild: z.no_build });
  }
  // Граница участка
  const border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(LOT2D.map(([x, z]) => new THREE.Vector3(x, 0.15, z))),
    new THREE.LineBasicMaterial({ color: '#c2185b' }));
  layers.context.add(border);

  // Дорога CR 132 и опоры ЛЭП (вне участка, вдоль передней границы)
  {
    const a = POLY[3], b = POLY[1];
    const dir = new THREE.Vector2(b[0] - a[0], b[1] - a[1]).normalize();       // вдоль дороги (межевание)
    const east = new THREE.Vector2(dir.y, -dir.x);                                // наружу, на восток
    const mid = new THREE.Vector2((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const P = (t, off) => { const p = mid.clone().add(dir.clone().multiplyScalar(t)).add(east.clone().multiplyScalar(off)); return [p.x - FX, -p.y]; };
    const roadPts = []; for (let t = -400; t <= 400; t += 20) roadPts.push(P(t, 11));
    layers.context.add(new THREE.Mesh(ribbon(roadPts, 7.5, 0.03), new THREE.MeshStandardMaterial({ color: '#8f8676', roughness: 1 })));
    const poleMat = new THREE.MeshStandardMaterial({ color: '#6e5a44' });
    const wire = [];
    for (let t = -330; t <= 330; t += 60) {   // опоры не встают напротив ворот
      const [x, z] = P(t, 3);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9, 6), poleMat);
      pole.position.set(x, 4.5, z); layers.context.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.2), poleMat);
      arm.position.set(x, 8.6, z); arm.rotation.y = Math.atan2(dir.x, dir.y); layers.context.add(arm);
      wire.push(new THREE.Vector3(x, 8.6, z));
    }
    layers.context.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: '#3d3d3d' })));
  }

  // Пути
  const pathItems = [];
  for (const p of data.paths) {
    const st = PATH_STYLE[p.type] || PATH_STYLE.walkway;
    const pts = (p.points || []).map(([d, y]) => toScene(Number(d), Number(y)));
    const g = new THREE.Group();
    const planned = p.status !== 'done';
    const color = new THREE.Color(st.color);
    if (p.type === 'ribbon_road') {
      // две гравийные колеи
      for (const off of [-0.9, 0.9]) {
        const shifted = pts.map(([x, z], i) => { const n = pts[Math.min(i + 1, pts.length - 1)], pr = pts[Math.max(i - 1, 0)]; const dx = n[0] - pr[0], dz = n[1] - pr[1], len = Math.hypot(dx, dz) || 1; return [x - (dz / len) * off, z + (dx / len) * off]; });
        g.add(new THREE.Mesh(ribbon(shifted, 0.6, 0.09), new THREE.MeshBasicMaterial({ color, transparent: planned, opacity: planned ? 0.75 : 1 })));
      }
    } else if (p.type === 'trail' || p.type === 'utility') {
      const segs = dashed(pts, p.type === 'trail' ? 6 : 3, p.type === 'trail' ? 4 : 3, p.closed);
      for (const s of segs) g.add(new THREE.Mesh(ribbon(s, Number(p.width) || 1, 0.11), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })));
    } else if (p.type === 'hedge') {
      const shrub = new THREE.SphereGeometry(1, 8, 6);
      const total = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
      const n = Math.max(2, Math.floor(total / 2.5));
      const inst = new THREE.InstancedMesh(shrub, new THREE.MeshStandardMaterial({ color, transparent: planned, opacity: planned ? 0.6 : 1 }), n);
      const m = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { const t = i / (n - 1); const x = pts[0][0] + (pts[pts.length - 1][0] - pts[0][0]) * t, z = pts[0][1] + (pts[pts.length - 1][1] - pts[0][1]) * t; m.compose(new THREE.Vector3(x, 0.8, z), new THREE.Quaternion(), new THREE.Vector3(1.1, 0.9, 1.1)); inst.setMatrixAt(i, m); }
      g.add(inst);
    } else {
      g.add(new THREE.Mesh(ribbon(pts, Number(p.width) || 2, p.type === 'walkway' ? 0.1 : 0.08),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: p.phase >= 2 && planned ? 0.45 : (planned ? 0.85 : 1), depthWrite: false })));
    }
    g.userData = { phase: p.phase, status: p.status, kind: 'path' };
    (layers[st.layer] || layers.paths).add(g);
    pathItems.push(g);
  }

  // Объекты
  const objectItems = new Map();
  const labels = [...zoneLabels];
  const LABELED = new Set(['building', 'wellness', 'landmark', 'farm', 'feature', 'water', 'lodging', 'residence']);
  const plantObjs = [];
  for (const o of data.objects) {
    if (o.category === 'plant') {
      // Растения рисуются стаей (InstancedMesh) ниже; здесь — только «якорь» для поиска, фокуса и выделения
      const [X, Z] = toScene(Number(o.d), Number(o.y));
      const g = new THREE.Group(); g.position.set(X, 0, Z);
      g.userData = { id: o.id, obj: o, phase: o.phase, status: o.status, kind: 'plant' };
      objectItems.set(o.id, g); plantObjs.push(o);
      continue;
    }
    const { mat, edge } = materialsFor(o);
    const g = buildShape(o, mat, edge);
    const [X, Z] = toScene(Number(o.d), Number(o.y));
    g.position.set(X, 0, Z);
    g.rotation.y = -THREE.MathUtils.degToRad(Number(o.rotation_deg) || 0);
    g.userData = { id: o.id, obj: o, phase: o.phase, status: o.status, kind: 'object' };
    layers.objects.add(g);
    objectItems.set(o.id, g);
    if (LABELED.has(o.category)) labels.push({ text: o.name_ru, text_en: o.name_en, pos: new THREE.Vector3(X, (Number(o.h) || 1) + 2.5, Z), id: o.id });
  }

  // Постройки, стоящие на кольцевой насыпи (бани, дома), поднимаем на её высоту
  {
    const berms = [...objectItems.values()].filter((g) => g.userData.obj.shape === 'berm_ring')
      .map((g) => ({ g, inner: Number(g.userData.obj.r) * (g.userData.obj.id === 'bath_ring' ? 0.4 : 0.556), r: Number(g.userData.obj.r), h: Number(g.userData.obj.h) || 0.8 }));
    for (const g of objectItems.values()) {
      if (g.userData.kind !== 'object' || g.userData.obj.shape === 'berm_ring') continue;
      for (const b of berms) { const dd = Math.hypot(g.position.x - b.g.position.x, g.position.z - b.g.position.z); if (dd > b.inner && dd < b.r) g.position.y = b.h; }
    }
  }

  // ─── Растения по породам (атлас озеленения) ───────────────────────────────
  // Каждая порода — свой цвет и силуэт; размер — крона и высота взрослого растения.
  const SPECIES = new Map((data.species || []).map((s) => [s.code, s]));
  const plantGroup = new THREE.Group(); layers.trees.add(plantGroup);
  const plantMeshes = [];          // InstancedMesh с userData.ids — для выбора и фильтров
  {
    const unit = {
      trunk: (() => { const g = new THREE.CylinderGeometry(0.5, 0.65, 1, 6); g.translate(0, 0.5, 0); return g; })(),
      ball: new THREE.IcosahedronGeometry(0.5, 1),
      cone: (() => { const g = new THREE.ConeGeometry(0.5, 1, 8); g.translate(0, 0.5, 0); return g; })(),
      spike: (() => { const g = new THREE.ConeGeometry(0.5, 1, 7, 1, true); g.translate(0, 0.5, 0); return g; })(),
      cane: (() => { const g = new THREE.CylinderGeometry(0.5, 0.35, 1, 7); g.translate(0, 0.5, 0); return g; })(),
      pot: (() => { const g = new THREE.CylinderGeometry(0.5, 0.4, 1, 10); g.translate(0, 0.5, 0); return g; })(),
    };
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f36', roughness: 1 });
    const potMat = new THREE.MeshStandardMaterial({ color: '#a0603a', roughness: 1 });
    // Части силуэта: [геометрия, материал ('trunk' | 'pot' | 'crown'), (cr, h) → [позиция y, масштаб x, y, z]]
    const PARTS = {
      tree:   [['trunk', 'trunk', (c, h) => [0, c * 0.07, h * 0.42, c * 0.07]], ['ball', 'crown', (c, h) => [h * 0.62, c, h * 0.6, c]]],
      palm:   [['trunk', 'trunk', (c, h) => [0, 0.32, h * 0.82, 0.32]], ['ball', 'crown', (c, h) => [h * 0.86, c, h * 0.28, c]]],
      banana: [['trunk', 'trunk', (c, h) => [0, 0.3, h * 0.5, 0.3]], ['ball', 'crown', (c, h) => [h * 0.66, c, h * 0.55, c]]],
      column: [['cone', 'crown', (c, h) => [0, c, h, c]]],
      agave:  [['spike', 'crown', (c, h) => [0, c, h, c]]],
      bamboo: [['cane', 'crown', (c, h) => [0, c, h, c]]],
      shrub:  [['ball', 'crown', (c, h) => [h * 0.5, c, h, c]]],
      bed:    [['ball', 'crown', (c, h) => [h * 0.4, c, h, c]]],
      tub:    [['pot', 'pot', (c, h) => [0, 0.7, 0.6, 0.7]], ['ball', 'crown', (c, h) => [0.6 + h * 0.4, c, h * 0.8, c]]],
    };
    const groups = new Map();        // species|status → [объекты]
    for (const o of plantObjs) {
      const key = (o.species || 'X') + '|' + (o.status || 'planned');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const [key, list] of groups) {
      const [code, status] = key.split('|'), sp = SPECIES.get(code) || { kind: 'tree', color: '#6c9a3e', crown: 4, height: 4 };
      const color = new THREE.Color(sp.color);
      const crownMat = status === 'done' ? new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true })
        : status === 'in_progress' ? new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, transparent: true, opacity: 0.8 })
          : new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, transparent: true, opacity: 0.55, depthWrite: false });
      for (const [geoKey, matKey, fn] of PARTS[sp.kind] || PARTS.tree) {
        const mat = matKey === 'trunk' ? trunkMat : matKey === 'pot' ? potMat : crownMat;
        const mesh = new THREE.InstancedMesh(unit[geoKey], mat, list.length);
        mesh.userData = { ids: list.map((o) => o.id), base: [], plant: true };
        list.forEach((o, i) => {
          const c = (Number(o.r) || sp.crown / 2) * 2, h = Number(o.h) || sp.height, [py, sx, sy, sz] = fn(c, h);
          const g = objectItems.get(o.id);
          v.set(g.position.x, py, g.position.z); sc.set(sx, sy, sz); m4.compose(v, q, sc);
          mesh.setMatrixAt(i, m4); mesh.userData.base.push(m4.clone());
        });
        mesh.castShadow = true;
        plantGroup.add(mesh); plantMeshes.push(mesh);
      }
    }
  }
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function applyPlantFilter(ok) {
    for (const mesh of plantMeshes) {
      mesh.userData.ids.forEach((id, i) => { const g = objectItems.get(id); mesh.setMatrixAt(i, ok(g.userData) ? mesh.userData.base[i] : ZERO); });
      mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
    }
  }

  // Забор-призрак: форма видна, цвета нет — его ещё не построили
  const fenceSegs = [];                       // [ax, az, bx, bz] — для столкновений в прогулке
  const fenceGroup = new THREE.Group();
  fenceGroup.userData = { phase: 1, status: 'planned', kind: 'fence' };
  {
    const wing = data.objects.find((o) => o.id === 'rock_fence_n'), gate = data.objects.find((o) => o.id === 'gate');
    const lines = defaultFence(gate ? Number(gate.d) : 29, wing ? Number(wing.y) + (Number(wing.l) || 0) / 2 : 32);
    const H = 1.6, panel = [], rails = [], posts = [];
    for (const pts of lines) {
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        fenceSegs.push([ax, az, bx, bz]);
        panel.push(ax, 0.05, az, bx, 0.05, bz, bx, H, bz, ax, 0.05, az, bx, H, bz, ax, H, az);
        for (const y of [H, H * 0.5]) rails.push(ax, y, az, bx, y, bz);
        const n = Math.max(1, Math.round(len / 2.5));
        for (let k = 0; k < n; k++) posts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
      }
      const last = pts[pts.length - 1]; posts.push(last);
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(panel, 3));
    fenceGroup.add(new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: '#f4f1e8', transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })));
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rails, 3));
    fenceGroup.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#f2eee2', transparent: true, opacity: 0.75 })));
    const postGeo = new THREE.BoxGeometry(0.1, H + 0.1, 0.1); postGeo.translate(0, (H + 0.1) / 2, 0);
    const inst = new THREE.InstancedMesh(postGeo, new THREE.MeshBasicMaterial({ color: '#ebe5d5', transparent: true, opacity: 0.5, depthWrite: false }), posts.length);
    const m = new THREE.Matrix4();
    posts.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); inst.setMatrixAt(i, m); });
    fenceGroup.add(inst);
    layers.objects.add(fenceGroup);
  }

  // Деревья — инстансами
  const treeItems = [];
  {
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 1.6, 5); trunkGeo.translate(0, 0.8, 0);
    const coneGeo = new THREE.ConeGeometry(1.6, 4.5, 7); coneGeo.translate(0, 3.6, 0);
    const ballGeo = new THREE.IcosahedronGeometry(1.7, 0); ballGeo.translate(0, 2.9, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f36' });
    for (const ta of data.trees) {
      const spots = [];
      if (ta.type === 'line_offset_from_north') {
        for (let d = Number(ta.d_from); d <= Number(ta.d_to); d += Number(ta.spacing) || 8) {
          const sp = span(FX - d); if (!sp) continue;
          spots.push([-d, -(sp[1] - (Number(ta.offset) || 3))]);
        }
      } else {
        const rnd = rng(ta.id), excl = (ta.exclude || []).map((id) => data.objects.find((x) => x.id === id)).filter(Boolean);
        let guard = 0;
        while (spots.length < (Number(ta.count) || 30) && guard++ < 5000) {
          const d = Number(ta.d_from) + rnd() * (Number(ta.d_to) - Number(ta.d_from));
          const sp = span(FX - d); if (!sp) continue;
          const yy = sp[0] + 4 + rnd() * Math.max(0, sp[1] - sp[0] - 8);
          const [X, Z] = [-d, -yy];
          if (!insideLot(X, Z)) continue;
          if (excl.some((e) => { const [ex, ez] = toScene(Number(e.d), Number(e.y)); return Math.hypot(ex - X, ez - Z) < (Number(e.r) || 10) + 3; })) continue;
          spots.push([X, Z]);
        }
      }
      const crownGeo = ta.type === 'scatter' ? ballGeo : coneGeo;
      const planned = ta.status !== 'done';
      const crownMat = new THREE.MeshStandardMaterial({ color: ta.type === 'scatter' ? '#6c9a3e' : '#3f6b35', transparent: planned, opacity: planned ? 0.55 : 1, flatShading: true });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
      const m = new THREE.Matrix4(), rnd = rng(ta.id + 's');
      spots.forEach(([x, z], i) => { const s = 0.8 + rnd() * 0.45; m.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)); trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m); });
      const g = new THREE.Group(); g.add(trunks, crowns);
      g.userData = { phase: ta.phase, status: ta.status, kind: 'trees' };
      layers.trees.add(g); treeItems.push(g);
    }
  }

  // Звёзды (ночной режим)
  const stars = (() => {
    const n = 1800, pos = new Float32Array(n * 3), rnd = rng('stars');
    for (let i = 0; i < n; i++) {
      const u = rnd(), v = rnd() * 0.5 + 0.02, th = u * Math.PI * 2, ph = Math.acos(1 - v);
      pos[i * 3] = Math.sin(ph) * Math.cos(th) * 3500 - 350; pos[i * 3 + 1] = Math.cos(ph) * 3500; pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 3500 - 75;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff8e8', size: 2.2, sizeAttenuation: false, fog: false }));
    p.visible = false; scene.add(p); return p;
  })();
  const lanternLight = new THREE.PointLight('#ffb347', 0, 120, 1.6);
  const lh = objectItems.get('lighthouse');
  if (lh) { lanternLight.position.set(lh.position.x, (Number(lh.userData.obj.h) || 6) + 1, lh.position.z); scene.add(lanternLight); }

  // ─── Камеры ───────────────────────────────────────────────────────────────
  const CENTER = new THREE.Vector3(-347, 0, -72);
  const views = {
    road: { pos: new THREE.Vector3(150, 240, 150), target: new THREE.Vector3(-290, 0, -70) },
    top: { pos: new THREE.Vector3(CENTER.x, 820, CENTER.z + 0.01), target: CENTER.clone() },
  };
  camera.position.copy(views.road.pos); controls.target.copy(views.road.target); controls.update();

  let anim = null;
  // free: камера сама смотрит на цель (без ограничений MapControls) — для входа в прогулку и выхода
  function flyTo(pos, target, ms = 700, extra = {}) {
    anim = { t0: performance.now(), ms, p0: camera.position.clone(), t0v: controls.target.clone(), p1: pos.clone(), t1: target.clone(),
             free: !!extra.free, onDone: extra.onDone || null };
    request();
  }
  function setView(name) {
    const v = views[name]; if (!v) return;
    // на узком экране отодвигаем камеру, чтобы участок поместился
    const k = Math.max(1, 1.25 / Math.max(0.3, camera.aspect));
    flyTo(v.target.clone().add(v.pos.clone().sub(v.target).multiplyScalar(k)), v.target);
  }
  function focusObject(id) {
    const g = objectItems.get(id); if (!g) return false;
    const o = g.userData.obj, size = Math.max(Number(o.w) || 0, Number(o.l) || 0, (Number(o.r) || 0) * 2, 8);
    const target = new THREE.Vector3(g.position.x, 0, g.position.z);
    const dist = Math.max(30, size * 3.2);
    flyTo(new THREE.Vector3(target.x + dist * 0.75, dist * 0.8, target.z + dist * 0.55), target);
    return true;
  }

  // ─── Видимость: слои, фаза, «только построенное» ──────────────────────────
  const state = { phase: 3, doneOnly: false, layers: { zones: true, objects: true, paths: true, run: true, trees: true, nets: false, labels: true }, night: false };
  function applyFilters() {
    const ok = (u) => u.phase <= state.phase && (!state.doneOnly || u.status === 'done');
    for (const [k, g] of Object.entries(layers)) if (k !== 'context') g.visible = state.layers[k] !== false;
    objectItems.forEach((g) => { g.visible = ok(g.userData); });
    pathItems.forEach((g) => { g.visible = ok(g.userData); });
    treeItems.forEach((g) => { g.visible = ok(g.userData); });
    applyPlantFilter(ok);
    fenceGroup.visible = ok(fenceGroup.userData);
    request();
  }
  function setNight(on) {
    state.night = on;
    scene.background = new THREE.Color(on ? '#0b1020' : '#cfe0ea');
    scene.fog = on ? new THREE.Fog('#0b1020', 900, 4200) : new THREE.Fog('#cfe0ea', 1400, 5200);
    hemi.intensity = on ? 0.25 : 1.1; sun.intensity = on ? 0.12 : 1.6;
    stars.visible = on; lanternLight.intensity = on ? 2.6 : 0;
    scene.traverse((m) => { if (m.userData && m.userData.lantern) m.material.emissiveIntensity = on ? 2.2 : 0.6; });
    request();
  }
  setNight(false);
  applyFilters();

  // ─── Солнце: настоящее положение над участком и тени ─────────────────────
  const sunStudy = { on: false, day: 'summer', minutes: 8 * 60 };
  const DAY_SUN_POS = sun.position.clone();
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun.target);
  // Направление на солнце в сцене (с поправкой сетки межевания на истинный север)
  function sunDir(az, alt) {
    const ag = (az - GRID_TO_TRUE) * Math.PI / 180, e = alt * Math.PI / 180;
    return new THREE.Vector3(Math.sin(ag) * Math.cos(e), Math.sin(e), -Math.cos(ag) * Math.cos(e));
  }
  function amphGroup() { for (const g of objectItems.values()) if (g.userData.obj.shape === 'amphitheater') return g; return null; }
  const rc = new THREE.Raycaster();
  // Какая доля круга арены в тени, если солнце в направлении dir
  function arenaShade(dir) {
    const a = amphGroup(); if (!a) return null;
    a.updateMatrixWorld(true);
    const D = amphDims(Number(a.userData.obj.r) || 15), meshes = [], p = new THREE.Vector3();
    a.traverse((m) => { if (m.isMesh) meshes.push(m); });
    let n = 0, sh = 0;
    for (let x = -D.Ra; x <= D.Ra; x += 1) for (let z = -D.Ra; z <= D.Ra; z += 1) {
      if (x * x + z * z > D.Ra * D.Ra) continue;
      p.set(x, 0.7, z).applyMatrix4(a.matrixWorld);
      rc.set(p, dir); rc.far = 300;
      n++; if (rc.intersectObjects(meshes, false).length) sh++;
    }
    return n ? sh / n : null;
  }
  function applySun() {
    const s = sunAt(sunStudy.day, sunStudy.minutes), dir = sunDir(s.az, s.alt), up = s.alt > 0;
    const a = amphGroup(), c = a ? a.position.clone() : CENTER.clone();
    sun.target.position.copy(c); sun.target.updateMatrixWorld();
    sun.position.copy(c).addScaledVector(dir, 400);
    sun.castShadow = up;
    sun.intensity = up ? 2.6 * Math.min(1, 0.3 + s.alt / 25) : 0;
    hemi.intensity = up ? 0.6 : 0.25;
    scene.background = new THREE.Color(up ? '#cfe0ea' : '#3a4560');
    request();
    return { az: s.az, alt: s.alt, shade: up ? arenaShade(dir) : 1 };
  }
  // На время изучения тени амфитеатр — сплошной камень (призрак плохо читается)
  const SOLID_STONE = new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.95, flatShading: true });
  function stoneMode(on) {
    const a = amphGroup(); if (!a) return;
    a.traverse((m) => {
      if (m.isMesh) { if (!m.userData.ghostMat) m.userData.ghostMat = m.material; m.material = on ? SOLID_STONE : m.userData.ghostMat; }
      else if (m.isLineSegments) m.visible = !on;
    });
  }
  function setSunStudy(o2) {
    Object.assign(sunStudy, o2);
    stoneMode(sunStudy.on);
    if (!sunStudy.on) {
      sun.castShadow = false; sun.position.copy(DAY_SUN_POS); sun.target.position.set(0, 0, 0); sun.target.updateMatrixWorld();
      setNight(state.night); return null;
    }
    return applySun();
  }
  // Сводка за день: средняя доля тени на арене, в жаркие часы (11–17) и когда в тени больше половины круга
  function amphDayStats(day = 'summer') {
    if (!amphGroup()) return null;
    let sum = 0, cnt = 0, hot = 0, hotN = 0, open = null;
    const spans = [];
    for (let m = 4 * 60; m <= 22 * 60; m += 10) {
      const s = sunAt(day, m);
      if (s.alt <= 0) { if (open != null) { spans.push([open, m]); open = null; } continue; }
      const f = arenaShade(sunDir(s.az, s.alt)); sum += f; cnt++;
      if (m >= 11 * 60 && m <= 17 * 60) { hot += f; hotN++; }
      if (f >= 0.5) { if (open == null) open = m; } else if (open != null) { spans.push([open, m]); open = null; }
    }
    if (open != null) spans.push([open, 22 * 60]);
    return { avg: cnt ? sum / cnt : 0, hot: hotN ? hot / hotN : 0, spans };
  }

  // ─── Выделение ─────────────────────────────────────────────────────────────
  const sel = new THREE.Mesh(new THREE.RingGeometry(1, 1.25, 48), new THREE.MeshBasicMaterial({ color: '#ff8a3d', transparent: true, opacity: 0.95, depthWrite: false }));
  sel.rotation.x = -Math.PI / 2; sel.visible = false; scene.add(sel);
  function select(id) {
    const g = id && objectItems.get(id);
    if (!g) { sel.visible = false; request(); return; }
    cellSel.visible = false;
    const o = g.userData.obj, rad = Math.max(Number(o.r) || 0, Math.hypot(Number(o.w) || 2, Number(o.l) || 2) / 2) + 1.5;
    sel.scale.setScalar(rad); sel.position.set(g.position.x, 0.2, g.position.z); sel.visible = true; request();
  }

  // Выделенная клетка 1×1 м (и её сотка 10×10 м) — по метрам межевания
  const cellSel = new THREE.Group(); cellSel.visible = false; scene.add(cellSel);
  {
    const sq = new THREE.PlaneGeometry(1, 1); sq.rotateX(-Math.PI / 2);
    const fill = new THREE.Mesh(sq, new THREE.MeshBasicMaterial({ color: '#ff8a3d', transparent: true, opacity: 0.55, depthWrite: false }));
    fill.position.y = 0.13; fill.name = 'cell';
    const edge = (s, y, color, op) => {
      const h = s / 2, ln = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => new THREE.Vector3(x, y, z))),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: op }));
      return ln;
    };
    const cellEdge = edge(1, 0.15, '#ff6a00', 1); cellEdge.name = 'cellEdge';
    const blockEdge = edge(10, 0.14, '#ff8a3d', 0.9); blockEdge.name = 'block';
    cellSel.add(fill, cellEdge, blockEdge);
  }
  // cx, cy — номер клетки в метрах межевания (левый нижний угол)
  function selectCell(cx, cy) {
    if (cx == null) { cellSel.visible = false; request(); return; }
    sel.visible = false;
    const X = cx + 0.5 - FX, Z = -(cy + 0.5);
    cellSel.getObjectByName('cell').position.set(X, 0.13, Z);
    cellSel.getObjectByName('cellEdge').position.set(X, 0, Z);
    const bx = Math.floor(cx / 10) * 10, by = Math.floor(cy / 10) * 10;
    cellSel.getObjectByName('block').position.set(bx + 5 - FX, 0, -(by + 5));
    cellSel.visible = true; request();
  }

  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    // Плоское на земле (парковка, огород, резервы, кольца) не перехватывает клик — открывается клетка,
    // а сам объект виден в её карточке в «Что здесь»
    const FLAT = ['flat', 'flat_dashed', 'ring_path', 'ring_sectors'];
    const hits = raycaster.intersectObjects(layers.objects.children, true).filter((h) => {
      const id = h.object.userData.pick, g = id && objectItems.get(id);
      return g && h.object.parent.visible && !FLAT.includes(g.userData.obj.shape);
    });
    // Растения: попадание в экземпляр стаи → id растения; берём ближайшее из построек и растений
    const ph = state.layers.trees ? raycaster.intersectObjects(plantMeshes, false).filter((h) => h.instanceId != null) : [];
    const best = [...hits.map((h) => ({ dist: h.distance, id: h.object.userData.pick })), ...ph.map((h) => ({ dist: h.distance, id: h.object.userData.ids[h.instanceId] }))]
      .filter((h) => { const g = objectItems.get(h.id); return g && g.visible; })
      .sort((a, b) => a.dist - b.dist)[0];
    if (best) return { id: best.id };
    const gh = raycaster.intersectObject(ground.object, true)[0];
    if (gh) { const [d, y] = fromScene(gh.point.x, gh.point.z); return { ground: { d, y, X: gh.point.x, Z: gh.point.z, inside: insideLot(gh.point.x, gh.point.z) } }; }
    return null;
  }

  // ─── Подписи (DOM) ─────────────────────────────────────────────────────────
  const labelLayer = document.createElement('div');
  labelLayer.className = 'm3-labels';
  container.appendChild(labelLayer);
  labels.forEach((L) => { L.el = document.createElement('div'); L.el.className = 'm3-label' + (L.zone ? ' zone' : '') + (L.noBuild ? ' nobuild' : ''); labelLayer.appendChild(L.el); });
  function setLabelTexts(lang) { labels.forEach((L) => { L.el.textContent = (lang === 'en' && L.text_en) ? L.text_en : L.text; }); }
  const v3 = new THREE.Vector3();
  function placeLabels() {
    const show = state.layers.labels;
    const W = renderer.domElement.clientWidth, H = renderer.domElement.clientHeight;
    const camDist = camera.position.distanceTo(controls.target);
    const eye = !controls.enabled;   // прогулка: подписи только у ближних построек
    labels.forEach((L) => {
      let vis = show;
      if (vis && L.id) { const g = objectItems.get(L.id); vis = g && g.visible && state.layers.objects && (eye ? camera.position.distanceTo(L.pos) < 70 : camDist < 330); }
      if (vis && L.zone) vis = !eye && state.layers.zones && camDist > 120;
      if (vis) { v3.copy(L.pos).project(camera); vis = v3.z < 1 && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1; }
      if (!vis) { L.el.style.display = 'none'; return; }
      L.el.style.display = 'block';
      L.el.style.transform = 'translate(-50%,-100%) translate(' + ((v3.x + 1) / 2 * W).toFixed(1) + 'px,' + ((1 - v3.y) / 2 * H).toFixed(1) + 'px)';
    });
  }

  // ─── Прогулка от первого лица ─────────────────────────────────────────────
  const EYE = 1.7, R = 0.35;
  // Полоса дороги CR 132 перед участком: можно ходить вдоль неё
  const RA = LOT2D[3], RB = LOT2D[1];
  const roadU = (() => { const ax = RB[0] - RA[0], az = RB[1] - RA[1], len = Math.hypot(ax, az); return { ux: ax / len, uz: az / len, len }; })();
  const roadN = (() => { let nx = -roadU.uz, nz = roadU.ux; if (nx < 0) { nx = -nx; nz = -nz; } return { nx, nz }; })();
  function roadStrip(X, Z) {
    const px = X - RA[0], pz = Z - RA[1];
    const along = px * roadU.ux + pz * roadU.uz, east = px * roadN.nx + pz * roadN.nz;
    return east > -1 && east < 15.5 && along > -300 && along < roadU.len + 300;
  }
  // Препятствия: постройки (прямоугольники в своих осях) и круглые баки
  const obstacles = [];
  for (const o of data.objects) {
    const g = objectItems.get(o.id), h = Number(o.h) || 0, w = Number(o.w) || 0, l = Number(o.l) || 0, r = Number(o.r) || 0;
    if (o.shape === 'amphitheater') { obstacles.push({ g, amph: amphDims(r || 15) }); continue; }
    if (o.shape === 'gate') {
      const opening = l * 0.6, q = (l - opening) / 4;
      for (const s of [-1, 1]) obstacles.push({ g, hw: Math.max(w, 1.2) / 2, hl: q, ox: 0, oz: s * (opening / 2 + q) });
      continue;
    }
    if (o.category === 'plant') {           // сквозь ствол дерева не пройти, сквозь куст и траву — можно
      const sp = (data.species || []).find((s) => s.code === o.species);
      if (sp && ['tree', 'palm', 'banana', 'column'].includes(sp.kind)) obstacles.push({ g, r: 0.35 });
      continue;
    }
    if (['flat', 'flat_dashed', 'ring_path', 'ring_sectors', 'ring', 'pavilion', 'berm_ring', 'disc'].includes(o.shape)) continue;
    if (o.shape !== 'pond' && h < 0.8) continue;
    if (o.shape === 'cylinder') obstacles.push({ g, r });
    else if (o.shape === 'pole') obstacles.push({ g, r: 0.3 });
    else obstacles.push({ g, hw: w / 2, hl: l / 2, ox: 0, oz: 0 });
  }
  function segDist(px, pz, ax, az, bx, bz) {
    const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
  }
  function blocked(X, Z) {
    if (!(insideLot(X, Z) || roadStrip(X, Z))) return true;
    if (!state.layers.objects) return false;
    for (const ob of obstacles) {
      if (!ob.g.visible) continue;
      const lx = X - ob.g.position.x, lz = Z - ob.g.position.z;
      if (ob.amph) {
        // В амфитеатр входят через проём с юга; скала, вершина горы и внешняя стена — препятствия
        const D = ob.amph, a = ob.g.rotation.y, c = Math.cos(a), s = Math.sin(a);
        const x2 = c * lx - s * lz, z2 = s * lx + c * lz, dist = Math.hypot(x2, z2);
        if (dist > D.R * 1.06 + R && Math.hypot(x2, z2 - D.mesaZ) > D.mesaR + R) continue;
        if (Math.hypot(x2, z2 - D.mesaZ) < D.mesaR + R) return true;
        const phi = Math.atan2(x2, -z2) * 180 / Math.PI, p360 = (phi + 360) % 360;
        if (Math.abs(phi) <= 80 && dist > D.Ra - R) return true;
        if (D.seats.some(([a0, a1]) => p360 >= a0 && p360 <= a1) && dist > D.wallR0 - R && dist < D.R + R) return true;
        continue;
      }
      if (ob.r != null) { if (Math.hypot(lx, lz) < ob.r + R) return true; continue; }
      const a = ob.g.rotation.y, c = Math.cos(a), s = Math.sin(a);
      const x2 = c * lx - s * lz, z2 = s * lx + c * lz;
      if (Math.abs(x2 - ob.ox) < ob.hw + R && Math.abs(z2 - ob.oz) < ob.hl + R) return true;
    }
    if (fenceGroup.visible) for (const s of fenceSegs) if (segDist(X, Z, s[0], s[1], s[2], s[3]) < R) return true;
    return false;
  }
  function tryMove(dx, dz) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25)), sx = dx / n, sz = dz / n, p = camera.position;
    let any = false;
    for (let i = 0; i < n; i++) {
      if (!blocked(p.x + sx, p.z + sz)) { p.x += sx; p.z += sz; }
      else if (!blocked(p.x + sx, p.z)) p.x += sx;        // скользим вдоль стены
      else if (!blocked(p.x, p.z + sz)) p.z += sz;
      else return any;
      any = true;
    }
    return any;
  }
  function stepWalk(dt) {
    dropStaleKeys();
    const k = walk.keys, p = camera.position;
    let f = 0, s = 0, turn = 0, changed = walk.dirty;
    walk.dirty = false;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD')) s += 1;
    if (k.has('KeyA')) s -= 1;
    if (k.has('ArrowLeft') || k.has('KeyQ')) turn += 1;
    if (k.has('ArrowRight') || k.has('KeyE')) turn -= 1;
    f -= walk.joy.y; s += walk.joy.x;
    if (turn) { walk.yaw += turn * 1.8 * dt; changed = true; }
    let speed = (k.has('ShiftLeft') || k.has('ShiftRight')) ? 11 : 4.5;
    if (f || s) walk.goal = null;
    else if (walk.goal) {
      const dx = walk.goal.x - p.x, dz = walk.goal.z - p.z, dist = Math.hypot(dx, dz), now = performance.now();
      // Не застреваем у стены: если за 2 с не подошли ближе хотя бы на 0,5 м — останавливаемся
      if (!walk.goal.t) { walk.goal.t = now; walk.goal.best = dist; }
      if (dist < walk.goal.best - 0.5) { walk.goal.best = dist; walk.goal.t = now; }
      if (dist < 0.8 || now - walk.goal.t > 2000) walk.goal = null;
      else {
        const want = Math.atan2(-dx, -dz), dy = ((want - walk.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        walk.yaw += dy * Math.min(1, dt * 6); f = 1; speed = Math.min(6, dist * 2 + 1); changed = true;
      }
    }
    if (f || s) {
      const len = Math.hypot(f, s); if (len > 1) { f /= len; s /= len; }
      const sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw);
      if (tryMove((-sy * f + cy * s) * speed * dt, (-cy * f - sy * s) * speed * dt)) changed = true;
      else if (walk.goal) walk.goal = null;
    }
    p.y = EYE;
    camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ');
    return changed;
  }
  function setEyeCamera(on) {
    camera.near = on ? 0.1 : 0.5; camera.fov = on ? 62 : 45; camera.updateProjectionMatrix();
  }
  // Перелёт на уровень глаз в точку (x, z), взгляд на (lx, ly, lz) — дальше ходим сами
  function goEye(x, z, lx, lz, ly = EYE, ms = 1100) {
    walk.on = false; walk.goal = null; controls.enabled = false; setEyeCamera(true);
    flyTo(new THREE.Vector3(x, EYE, z), new THREE.Vector3(lx, ly, lz), ms, { free: true, onDone() {
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      walk.yaw = e.y; walk.pitch = e.x; walk.on = true; walk.last = 0;
      if (opts.onWalk) opts.onWalk(true);
      request();
    } });
  }
  function enterWalk() {
    const gate = data.objects.find((o) => o.id === 'gate');
    const gd = gate ? Number(gate.d) : 29, gy = gate ? Number(gate.y) : 14.5;
    const [ex, ez] = toScene(-10, gy), [gx, gz] = toScene(gd, gy);   // стоим на дороге, смотрим на ворота
    goEye(ex, ez, gx, gz, 2.2, 1500);
  }
  function exitWalk() {
    walk.on = false; releaseKeys(); walk.goal = null;
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    controls.target.set(camera.position.x + fwd.x * 30, 0, camera.position.z + fwd.z * 30);
    setEyeCamera(false);
    const v = views.road, k = Math.max(1, 1.25 / Math.max(0.3, camera.aspect));
    flyTo(v.target.clone().add(v.pos.clone().sub(v.target).multiplyScalar(k)), v.target, 1100, { free: true, onDone() {
      controls.enabled = true; controls.update(); if (opts.onWalk) opts.onWalk(false); request();
    } });
  }
  // Подойти к объекту: встать в нескольких метрах и посмотреть на него
  function walkTo(id) {
    const g = objectItems.get(id); if (!g) return false;
    const o = g.userData.obj, size = Math.max(Number(o.w) || 0, Number(o.l) || 0, (Number(o.r) || 0) * 2, 2);
    const c = g.position, dist = size / 2 + 5;
    let dx = camera.position.x - c.x, dz = camera.position.z - c.z;
    const d0 = Math.hypot(dx, dz) || 1; dx /= d0; dz /= d0;
    for (let i = 0; i < 24; i++) {
      const a = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.27, ca = Math.cos(a), sa = Math.sin(a);
      const rx = dx * ca - dz * sa, rz = dx * sa + dz * ca, x = c.x + rx * dist, z = c.z + rz * dist;
      if (!blocked(x, z)) { goEye(x, z, c.x, c.z, Math.max(1, (Number(o.h) || 1) * 0.5), 1000); return true; }
    }
    return false;
  }
  function walkToPoint(X, Z) { if (walk.on) { walk.goal = { x: X, z: Z }; request(); } }
  function setJoy(x, y) { walk.joy = { x, y }; request(); }
  function faceNorth() { if (walk.on) { walk.yaw = 0; walk.dirty = true; request(); } }

  // Клавиши и взгляд мышью/пальцем.
  // Браузер иногда не присылает «клавиша отпущена» (сменили раскладку, открылось меню,
  // фокус ушёл в адресную строку) — тогда человечек шёл бы сам. Поэтому:
  //  • все клавиши сбрасываются при потере фокуса, скрытии вкладки, контекстном меню,
  //    переходе в поле ввода и при нажатии Alt / Win / Cmd;
  //  • последняя нажатая клавиша, пока её держат, повторяется системой каждые ~30 мс —
  //    если повторы пропали дольше 0,6 с, считаем её отпущенной.
  const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable);
  const keyInfo = new Map();      // code → { t: время последнего события, rep: были ли автоповторы }
  let lastKey = null;
  function releaseKeys() { walk.keys.clear(); keyInfo.clear(); lastKey = null; walk.joy = { x: 0, y: 0 }; request(); }
  const onKeyDown = (e) => {
    if (['AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'].includes(e.code)) { releaseKeys(); return; }
    if (!walk.on || typing(e) || !MOVE_KEYS.has(e.code)) return;
    e.preventDefault();
    const prev = keyInfo.get(e.code);
    walk.keys.add(e.code);
    keyInfo.set(e.code, { t: performance.now(), rep: e.repeat || !!(prev && prev.rep && e.code === lastKey) });
    if (!e.repeat) lastKey = e.code;
    request();
  };
  const onKeyUp = (e) => { walk.keys.delete(e.code); keyInfo.delete(e.code); if (lastKey === e.code) lastKey = null; };
  const onBlur = () => releaseKeys();
  const onVis = () => { if (document.hidden) releaseKeys(); };
  const onFocusIn = (e) => { if (typing(e)) releaseKeys(); };
  window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
  window.addEventListener('contextmenu', onBlur); document.addEventListener('visibilitychange', onVis); document.addEventListener('focusin', onFocusIn);
  function dropStaleKeys() {
    if (!lastKey) return;
    const k = keyInfo.get(lastKey);
    if (k && k.rep && performance.now() - k.t > 600) { walk.keys.delete(lastKey); keyInfo.delete(lastKey); lastKey = null; }
  }
  let look = null;
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => {
    walk.goal = null;                                   // любой клик по сцене останавливает «Пойти сюда»
    if (!walk.on) return;
    look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* не критично */ }
  });
  cv.addEventListener('pointermove', (e) => {
    if (look && e.pointerType === 'mouse' && e.buttons === 0) { look = null; return; }   // кнопку отпустили за пределами карты
    if (!walk.on || !look || e.pointerId !== look.id) return;
    const dx = e.clientX - look.x, dy = e.clientY - look.y; look.x = e.clientX; look.y = e.clientY;
    // Мышь — как в шутерах: ведёшь вправо — смотришь вправо, вверх — смотришь вверх.
    // Палец — «тянешь картинку» (так привычнее на телефоне).
    const k = e.pointerType === 'mouse' ? -0.004 : 0.0045;
    walk.yaw += dx * k; walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch + dy * k));
    walk.dirty = true; request();
  });
  const endLook = (e) => { if (look && e.pointerId === look.id) look = null; };
  cv.addEventListener('pointerup', endLook); cv.addEventListener('pointercancel', endLook); cv.addEventListener('lostpointercapture', endLook);

  // ─── Рендер по требованию ─────────────────────────────────────────────────

  function request() { needs = true; if (!raf) raf = requestAnimationFrame(loop); }
  function loop(now) {
    raf = 0;
    let free = false;
    if (anim) {
      const a = anim, k = Math.min(1, (now - a.t0) / a.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      camera.position.lerpVectors(a.p0, a.p1, e); controls.target.lerpVectors(a.t0v, a.t1, e);
      free = a.free;
      if (free) camera.lookAt(controls.target);
      if (k >= 1) { anim = null; if (a.onDone) a.onDone(); }
      needs = true;
    }
    let moved = false;
    if (walk.on) {
      const dt = walk.last ? Math.min(0.12, (now - walk.last) / 1000) : 0;
      walk.last = now;
      if (stepWalk(dt)) needs = true;
    } else if (!free && controls.enabled) moved = controls.update();
    if (needs || moved || anim) {
      needs = false;
      renderer.render(scene, camera);
      placeLabels();
      if (frameHook) frameHook(camera, controls);
    }
    if (anim || moved || walk.on) raf = requestAnimationFrame(loop);
  }
  controls.addEventListener('change', request);

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); request();
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  { const v = views.road, k = Math.max(1, 1.25 / Math.max(0.3, camera.aspect));
    camera.position.copy(v.target.clone().add(v.pos.clone().sub(v.target).multiplyScalar(k))); controls.update(); request(); }

  return {
    THREE, renderer, scene, camera, controls, state, objectItems,
    setView, flyTo, focusObject, select, pick, applyFilters, setNight, request, setLabelTexts,
    selectCell, setSunStudy, amphDayStats, sunDir, enterWalk, exitWalk, walkTo, walkToPoint, setJoy, faceNorth, canStand: (X, Z) => !blocked(X, Z), get walking() { return walk.on || !controls.enabled; },
    onFrame(fn) { frameHook = fn; },
    dispose() { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      window.removeEventListener('contextmenu', onBlur); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('focusin', onFocusIn); ro.disconnect(); cancelAnimationFrame(raf); controls.dispose(); renderer.dispose(); container.innerHTML = ''; },
  };
}
