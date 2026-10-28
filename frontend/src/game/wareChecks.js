// 진열품 물리 검사 (gyeongdongWares 목록): 뜬 물건 · 파고든 물건 · 끈 · 고리 없이 매달린 물건
//  몸통(shape)마다 거리 함수(sdf) + 겉면 점 → 두 몸통이 EPS 보다 깊이 겹치면 파고듦, 받침과 닿아 있지 않으면(틈 > GAP) 뜬 것
import { segDist } from './gyeongdongWares.js';

export const EPS = 0.003; // 파고듦 허용 (모델 단위 · 약 4.5 mm)
export const GAP = 0.004; // 닿았다고 보는 틈

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
function segPoint(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / ((ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2) || 1)));
  return len(sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]));
}
/** 몸통 안이면 음수 · 밖이면 겉면까지 거리. */
export function sdf(s, p) {
  switch (s.t) {
    case 'sphere': return len(sub(p, s.c)) - s.r;
    case 'ell': { const q = [(p[0] - s.c[0]) / s.rx, (p[1] - s.c[1]) / s.ry, (p[2] - s.c[2]) / s.rz]; return (len(q) - 1) * Math.min(s.rx, s.ry, s.rz); }
    case 'cyl': {
      const dr = Math.hypot(p[0] - s.c[0], p[2] - s.c[2]) - s.r, dy = Math.max(s.c[1] - p[1], p[1] - (s.c[1] + s.h));
      return Math.min(Math.max(dr, dy), 0) + Math.hypot(Math.max(dr, 0), Math.max(dy, 0));
    }
    case 'box': {
      const ry = s.ry || 0, c = Math.cos(ry), sn = Math.sin(ry), dx = p[0] - s.c[0], dz = p[2] - s.c[2];
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c, ly = p[1] - (s.c[1] + s.h / 2);
      const q = [Math.abs(lx) - s.w / 2, Math.abs(ly) - s.h / 2, Math.abs(lz) - s.d / 2];
      return len(q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0);
    }
    case 'cap': return segPoint(p, s.a, s.b) - s.r;
    default: return Infinity;
  }
}
const FIB = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const F96 = FIB(96), F320 = FIB(320);
/** 겉면 점 (dense: 받침 닿음 검사용 촘촘히). */
export function samples(s, dense = false) {
  const out = [];
  switch (s.t) {
    case 'sphere': for (const d of dense ? F320 : F96) out.push([s.c[0] + d[0] * s.r, s.c[1] + d[1] * s.r, s.c[2] + d[2] * s.r]); break;
    case 'ell': for (const d of dense ? F320 : F96) out.push([s.c[0] + d[0] * s.rx, s.c[1] + d[1] * s.ry, s.c[2] + d[2] * s.rz]); break;
    case 'cyl': {
      const n = dense ? 24 : 12, m = dense ? 6 : 4;
      for (let j = 0; j <= m; j++) for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; out.push([s.c[0] + Math.cos(a) * s.r, s.c[1] + (s.h * j) / m, s.c[2] + Math.sin(a) * s.r]); }
      for (const y of [s.c[1], s.c[1] + s.h]) for (const f of [0, 0.5]) for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; out.push([s.c[0] + Math.cos(a) * s.r * f, y, s.c[2] + Math.sin(a) * s.r * f]); }
      break;
    }
    case 'box': {
      const n = dense ? 6 : 3, ry = s.ry || 0, c = Math.cos(ry), sn = Math.sin(ry);
      const put = (lx, ly, lz) => out.push([s.c[0] + lx * c + lz * sn, s.c[1] + ly, s.c[2] - lx * sn + lz * c]);
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const u = i / n - 0.5, v = j / n - 0.5;
        put(u * s.w, 0, v * s.d); put(u * s.w, s.h, v * s.d);
        put(-s.w / 2, (u + 0.5) * s.h, v * s.d); put(s.w / 2, (u + 0.5) * s.h, v * s.d);
        put(u * s.w, (v + 0.5) * s.h, -s.d / 2); put(u * s.w, (v + 0.5) * s.h, s.d / 2);
      }
      break;
    }
    case 'cap': {
      const ab = sub(s.b, s.a), L = len(ab) || 1, u = ab.map((v) => v / L);
      // 축에 수직인 두 방향
      const t1 = Math.abs(u[1]) < 0.9 ? norm(cross(u, [0, 1, 0])) : norm(cross(u, [1, 0, 0])), t2 = cross(u, t1);
      const n = dense ? 16 : 8, m = Math.max(2, Math.ceil(L / 0.02));
      for (let j = 0; j <= m; j++) for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, base = s.a.map((v, i) => v + ab[i] * (j / m)); out.push(base.map((v, i) => v + (t1[i] * Math.cos(a) + t2[i] * Math.sin(a)) * s.r)); }
      for (const [e, sg] of [[s.a, -1], [s.b, 1]]) for (const d of dense ? F96 : FIB(24)) if ((d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) * sg > 0) out.push(e.map((v, i) => v + d[i] * s.r));
      break;
    }
  }
  return out;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = len(v) || 1; return v.map((x) => x / l); };
/** 몸통의 가장 낮은 점 · 가운데. */
function bottom(s) {
  if (s.t === 'sphere') return s.c[1] - s.r;
  if (s.t === 'ell') return s.c[1] - s.ry;
  if (s.t === 'cyl' || s.t === 'box') return s.c[1];
  if (s.t === 'cap') return Math.min(s.a[1], s.b[1]) - s.r;
  return 0;
}
function center(s) {
  if (s.t === 'cap') return s.a.map((v, i) => (v + s.b[i]) / 2);
  if (s.t === 'cyl' || s.t === 'box') return [s.c[0], s.c[1] + s.h / 2, s.c[2]];
  return s.c;
}
function bounds(s) {
  const p = samples(s);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of p) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  return { lo, hi };
}
/** 받침이 무게중심 아래를 받치는지 (가로 방향): 상자 · 원기둥은 윗면 안, 공 여럿은 그 가운데들이 이루는 다각형 안 (홈). */
function underneath(c, sups) {
  const flat = sups.filter((s) => s.t === 'box' || s.t === 'cyl' || s.t === 'ell');
  for (const s of flat) {
    if (s.t === 'cyl' && Math.hypot(c[0] - s.c[0], c[2] - s.c[2]) <= s.r + 1e-6) return true;
    if (s.t === 'ell' && ((c[0] - s.c[0]) / s.rx) ** 2 + ((c[2] - s.c[2]) / s.rz) ** 2 <= 1) return true;
    if (s.t === 'box') { const ry = s.ry || 0, dx = c[0] - s.c[0], dz = c[2] - s.c[2], lx = dx * Math.cos(ry) - dz * Math.sin(ry), lz = dx * Math.sin(ry) + dz * Math.cos(ry); if (Math.abs(lx) <= s.w / 2 + 1e-6 && Math.abs(lz) <= s.d / 2 + 1e-6) return true; }
  }
  const pts = sups.filter((s) => s.t === 'sphere').map((s) => [s.c[0], s.c[2], s.r]);
  if (pts.length === 1) return Math.hypot(c[0] - pts[0][0], c[2] - pts[0][1]) <= pts[0][2] * 0.25;
  if (pts.length === 2) return segPoint([c[0], 0, c[2]], [pts[0][0], 0, pts[0][1]], [pts[1][0], 0, pts[1][1]]) <= 0.005;
  if (pts.length >= 3) {
    // 볼록 껍질 안
    const P = pts.map(([x, z]) => [x, z]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of [...P].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const hull = [...lo.slice(0, -1), ...up.slice(0, -1)];
    return hull.every((a, i) => cr(a, hull[(i + 1) % hull.length], [c[0], c[2]]) >= -1e-9);
  }
  return false;
}

/**
 * 한 노점 검사 → 문제 목록 [{ kind, id, with?, detail }]
 *  kind: 'float' (받침에서 뜸 · 받침 없음) · 'unstable' (무게중심이 받침 밖) · 'penetrate' (파고듦) · 'outside' (그릇 밖으로 나옴)
 *        'hang' (매달렸는데 끈 · 고리가 없거나 막대에 안 닿음) · 'stem' (꽃줄기가 병 · 양동이 · 화분 안에 안 꽂힘)
 */
export function checkStall({ id, items }) {
  const by = new Map(items.map((it) => [it.id, it])), out = [];
  const bad = (kind, it, detail, other) => out.push({ stall: id, kind, id: it.id, type: it.type, with: other?.id, detail });
  const solid = items.filter((it) => it.shape);
  const ancestors = (it) => { const a = new Set(); let c = it; while (c?.in && !a.has(c.in)) { a.add(c.in); c = by.get(c.in); } return a; };
  const anc = new Map(solid.map((it) => [it.id, ancestors(it)]));
  const S = new Map(solid.map((it) => [it.id, samples(it.shape)]));
  const B = new Map(solid.map((it) => [it.id, bounds(it.shape)]));

  // 1. 파고듦: 서로 다른 두 몸통 (같은 틀끼리 · 담긴 것과 그릇 · 고리와 막대는 뺌)
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j];
    if (a.fixed && b.fixed) continue;
    if (anc.get(a.id).has(b.id) || anc.get(b.id).has(a.id)) continue;
    if ((a.hang?.bar && a.hang.bar === b.id) || (b.hang?.bar && b.hang.bar === a.id)) continue;
    const ba = B.get(a.id), bb = B.get(b.id);
    if ([0, 1, 2].some((k) => ba.hi[k] < bb.lo[k] - 0.01 || bb.hi[k] < ba.lo[k] - 0.01)) continue;
    let worst = 0;
    for (const p of S.get(a.id)) worst = Math.min(worst, sdf(b.shape, p));
    for (const p of S.get(b.id)) worst = Math.min(worst, sdf(a.shape, p));
    if (worst < -EPS) bad('penetrate', a, `${(-worst * 1.5 * 1000).toFixed(1)} mm`, b);
  }

  for (const it of items) {
    if (it.fixed || !it.shape && !it.stem) continue;
    // 2. 그릇 안: 담긴 물건은 그릇 안쪽(벽 안 · 바닥 위)에
    if (it.in && it.shape) {
      const box = by.get(it.in);
      if (!box?.inner) bad('outside', it, `그릇 ${it.in} 없음`);
      else { const worst = Math.max(...S.get(it.id).map((p) => sdf(box.inner, p))); if (worst > EPS) bad('outside', it, `${(worst * 1.5 * 1000).toFixed(1)} mm 밖`, box); }
    }
    // 3. 꽃줄기: 아래 끝이 그릇 안 · 입구 높이에서 입구 안
    if (it.stem) {
      const h = by.get(it.stem.in), { a, b } = it.stem;
      if (!h?.inner) { bad('stem', it, '꽂힌 그릇 없음'); continue; }
      const lim = h.soil ?? h.rim;
      if (sdf(h.inner, a) > 0 || a[1] >= lim) bad('stem', it, '줄기 끝이 그릇 밖', h);
      const t = (lim - a[1]) / (b[1] - a[1]);
      if (!(t > 0 && t < 1)) bad('stem', it, '줄기가 입구를 지나지 않음', h);
      else { const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t; if (Math.hypot(x - h.shape.c[0], z - h.shape.c[2]) > h.inner.r - 0.004) bad('stem', it, '줄기가 그릇 테를 뚫음', h); }
      continue;
    }
    // 4. 매달린 물건: 끈 · 고리 → 막대
    if (it.hang) {
      if (it.hang.bar) {
        const bar = by.get(it.hang.bar);
        if (!bar || bar.shape?.t !== 'cap') { bad('hang', it, '걸 막대 없음'); continue; }
        const d = segDist(it.shape.a, it.shape.a, bar.shape.a, bar.shape.b);
        if (Math.abs(d - bar.shape.r) > GAP) bad('hang', it, `끈 · 고리 위 끝이 막대에서 ${(d * 1500).toFixed(1)} mm`, bar);
      } else {
        const rope = by.get(it.hang.by);
        if (!rope || !(rope.type === 'rope' || rope.type === 'hook') || !rope.hang?.bar) { bad('hang', it, '끈 · 고리 없이 매달림'); continue; }
        if (segPoint(it.hang.at, rope.shape.a, rope.shape.b) > rope.shape.r + GAP) bad('hang', it, '묶인 자리가 끈 · 고리에 안 닿음', rope);
        const d = segDist(it.shape.a, it.shape.b, rope.shape.a, rope.shape.b) - it.shape.r - rope.shape.r;
        if (d > GAP + 0.04) bad('hang', it, `몸통이 끈 · 고리에서 ${(d * 1500).toFixed(1)} mm 떨어짐`, rope);
      }
      if (it.on?.length) bad('hang', it, '매달렸는데 받침도 있음');
      continue;
    }
    // 5. 받침: 하나 이상 닿고 (틈 ≤ GAP · 파고듦은 1번) · 무게중심이 받침 위
    if (it.bloomOf) {
      const st = by.get(it.bloomOf);
      if (!st?.stem || len(sub(st.stem.b, it.shape.c)) > it.shape.r + GAP) bad('float', it, '꽃송이가 줄기 끝에 안 붙음', st);
      continue;
    }
    if (!it.on?.length) { if (!it.support || !it.fixed) bad('float', it, '받침 없음'); continue; }
    const sups = it.on.map((s) => by.get(s)).filter(Boolean);
    if (sups.length !== it.on.length) { bad('float', it, `받침 ${it.on} 중 없는 것`); continue; }
    const dense = samples(it.shape, true), low = bottom(it.shape);
    const touching = sups.filter((sp) => {
      if (sp.inner && it.in === sp.id) return Math.abs(low - sp.floor) <= GAP; // 그릇 바닥에 놓임
      if (sp.top !== undefined && sp.shape?.t === 'box' && !sp.inner) { // 받침 윗면
        const g = Math.min(...dense.map((p) => sdf(sp.shape, p)));
        return g <= GAP && Math.abs(low - sp.top) <= GAP;
      }
      const g = Math.min(...dense.map((p) => sdf(sp.shape, p)));
      return g <= GAP && g >= -EPS - 0.002;
    });
    if (!touching.length) {
      const gap = Math.min(...sups.map((sp) => (sp.inner && it.in === sp.id ? low - sp.floor : Math.min(...dense.map((p) => sdf(sp.shape, p))))));
      bad('float', it, `받침과 틈 ${(gap * 1500).toFixed(1)} mm`, sups[0]);
      continue;
    }
    const cs = sups.map((sp) => (sp.inner && it.in === sp.id ? sp.inner : sp.shape));
    if (!underneath(center(it.shape), cs)) bad('unstable', it, '무게중심이 받침 밖', sups[0]);
  }
  return out;
}
