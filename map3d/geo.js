// Геометрия участка без three.js (нужна и 3D-сцене, и SVG-фолбэку).
// d — метры от дороги на запад, y — метры от южной границы на север.
// План (сцена): X = −d (восток → +X), Z = −север (север → −Z).
const LAND = window.AGORA_LAND;
export const FX = 694.687;                 // x межевания у дороги, d = 0
const POLY = LAND.local;
const SOUTH = [POLY[3], POLY[4], POLY[5], POLY[6]];

export function southY(xs) {
  if (xs >= SOUTH[0][0]) return SOUTH[0][1];
  for (let i = 0; i < SOUTH.length - 1; i++) {
    const a = SOUTH[i], b = SOUTH[i + 1];
    if (xs <= a[0] && xs >= b[0]) return a[1] + (b[1] - a[1]) * (a[0] - xs) / (a[0] - b[0]);
  }
  return SOUTH[SOUTH.length - 1][1];
}
// Южный и северный край участка (в метрах межевания) на линии x
export function span(xs) {
  const ys = [];
  for (let i = 0, j = POLY.length - 1; i < POLY.length; j = i++) {
    const a = POLY[j], b = POLY[i];
    if ((a[0] - xs) * (b[0] - xs) <= 0 && a[0] !== b[0]) ys.push(a[1] + (b[1] - a[1]) * (xs - a[0]) / (b[0] - a[0]));
  }
  ys.sort((p, q) => p - q);
  return ys.length >= 2 ? [ys[0], ys[ys.length - 1]] : null;
}
export function toScene(d, y) { const xs = FX - d; return [-d, -(y + southY(xs))]; }
export function fromScene(X, Z) { const d = -X, xs = FX - d; return [d, -Z - southY(xs)]; }
export const POLY_LOCAL = POLY;
export const LOT2D = POLY.map((p) => [p[0] - FX, -p[1]]);
export function insideLot(X, Z) {
  let c = false;
  for (let i = 0, j = LOT2D.length - 1; i < LOT2D.length; j = i++) {
    const [xi, zi] = LOT2D[i], [xj, zj] = LOT2D[j];
    if (((zi > Z) !== (zj > Z)) && (X < (xj - xi) * (Z - zi) / (zj - zi) + xi)) c = !c;
  }
  return c;
}
// Обрезка многоугольника полосой X ∈ [x0, x1]
export function clipX(poly, x0, x1) {
  function cut(pts, keep, edgeX) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ina = keep(a[0]), inb = keep(b[0]);
      if (ina) out.push(a);
      if (ina !== inb) { const t = (edgeX - a[0]) / (b[0] - a[0]); out.push([edgeX, a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  }
  return cut(cut(poly, (x) => x >= x0, x0), (x) => x <= x1, x1);
}
// Будущий забор (пока «призрак»): по границе участка западнее линии ворот
// (d = gateD), плюс кусок на линии ворот от северного крыла забора-скалы
// до северной границы. Парковка у дороги остаётся снаружи.
// Возвращает массив ломаных в координатах сцены [[X, Z], ...].
export function defaultFence(gateD = 29, wingNorthY = 32) {
  const XF = -gateD, poly = clipX(LOT2D, -1e5, XF), n = poly.length, on = (p) => Math.abs(p[0] - XF) < 1e-6;
  let i0 = -1;
  for (let i = 0; i < n; i++) if (on(poly[i]) && on(poly[(i + 1) % n])) { i0 = i; break; }
  if (i0 < 0) return [];
  const main = [];
  for (let k = 1; k <= n; k++) main.push(poly[(i0 + k) % n]);   // от poly[i0+1] по кругу до poly[i0]
  const out = [main];
  const sp = span(FX + XF);
  if (sp) {
    const zWing = toScene(gateD, wingNorthY)[1], zNorth = -sp[1];
    if (zNorth < zWing - 0.5) out.push([[XF, zWing], [XF, zNorth]]);
  }
  return out;
}
// ─── Солнце ──────────────────────────────────────────────────────────────────
// Центр участка на карте мира
export const SITE_LL = (() => {
  const ll = LAND.latlng; let a = 0, b = 0;
  ll.forEach((p) => { a += p[0]; b += p[1]; });
  return [a / ll.length, b / ll.length];
})();
// Сетка межевания повёрнута относительно истинного севера на δ градусов:
// истинный азимут = азимут по сетке + δ
export const GRID_TO_TRUE = (() => {
  let s = 0, c = 0;
  for (const [i, j] of [[6, 3], [7, 0], [0, 1]]) {
    const a = POLY[i], b = POLY[j], la = LAND.latlng[i], lb = LAND.latlng[j];
    const bl = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const bg = Math.atan2((lb[1] - la[1]) * Math.cos(la[0] * Math.PI / 180), lb[0] - la[0]);
    s += Math.sin(bg - bl); c += Math.cos(bg - bl);
  }
  return Math.atan2(s, c) * 180 / Math.PI;
})();
// Положение солнца (упрощённый алгоритм NOAA, точность ~0,5°).
// ms — время UTC; ответ: азимут от истинного севера по часовой, высота над горизонтом, градусы.
export function sunPosition(ms, lat = SITE_LL[0], lon = SITE_LL[1]) {
  const rad = Math.PI / 180, n = ms / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24;
  const H = (gmst * 15 + lon) * rad - ra, phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { az: (az / rad + 360) % 360, alt: alt / rad };
}
// Дни для изучения тени (местное время Техаса: летом UTC−5, зимой UTC−6)
export const SUN_DAYS = {
  summer: { m: 6, d: 21, utc: 5 },
  equinox: { m: 9, d: 22, utc: 5 },
  winter: { m: 12, d: 21, utc: 6 },
};
export function sunAt(dayKey, minutes) {
  const D = SUN_DAYS[dayKey] || SUN_DAYS.summer;
  return sunPosition(Date.UTC(2027, D.m - 1, D.d, 0, 0) + (minutes + D.utc * 60) * 60000);
}

// Центр полосы зоны (для подписи)
export function zoneMid(dFrom, dTo) {
  const xm = -(Number(dFrom) + Number(dTo)) / 2, sp = span(FX + xm);
  return sp ? [xm, -(sp[0] + sp[1]) / 2] : null;
}
