// 레이싱 리그 3b 서울 실제 코스 굽기 (설계 5-1장). scripts/racing-seoul.mjs 가 번들해서 실행.
//   OpenStreetMap(Overpass) 도로를 받아 → 코스마다 정한 경유점을 실제 도로로 잇고(이름 우선 최단 경로)
//   → 꼬임 · 왕복 자르기 → 매끄럽게 · 최소 반경 → 가장 긴 직선에 출발선 → 주변 건물 · 숲 · 길
//   → shared/racing-tracks/seoul-<코스>.json + maps.json (티어별 맵 목록)
//   OSM 응답은 OSM_CACHE (기본 OS 임시 폴더/racing-seoul-osm) 에 캐시. 저장소에는 결과만 넣는다.
//   도로 데이터 © OpenStreetMap contributors (ODbL)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OsmData } from 'racing/world/OsmScenery';
import { checkTrack, TRACK_RULES } from 'racing/world/TrackGenerator';
import type { RacingMaps, SeoulCourse } from 'racing/world/tracks/seoul';
import { CIRCUIT_FILES } from 'racing/world/tracks/circuits';

declare const OUT_DIR: string;
const CACHE = process.env.OSM_CACHE ?? join(tmpdir(), 'racing-seoul-osm');

type V2 = [number, number];
/** [위도, 경도, 그 점이 놓인 도로 이름 ('|' 로 여럿, '' = 이름 없는 길)] — 경유점은 교차로가 아니라 도로 중간에. */
type Waypoint = [number, number, string];
interface Spec { id: string; name: string; location: string; area: string; waypoints: Waypoint[] }

/** Overpass 로 받는 범위 [남, 서, 북, 동]. */
const AREAS: Record<string, [number, number, number, number]> = {
  namsan: [37.535, 126.972, 37.566, 127.012],
  banpo: [37.5, 126.975, 37.535, 127.025],
  cityhall: [37.558, 126.968, 37.578, 126.995],
  yeouido: [37.515, 126.905, 37.538, 126.945],
  jamsil: [37.503, 127.055, 37.527, 127.09],
};

const COURSES: Spec[] = [
  { id: 'seoul-namsan', name: '남산 소파로', location: '서울 중구 · 남산', area: 'namsan', waypoints: [[37.5555, 126.979, '소월로'], [37.554, 126.9845, '소파로'], [37.559, 126.9875, '소파로'], [37.5605, 126.985, '퇴계로']] },
  { id: 'seoul-cityhall', name: '시청 · 광화문', location: '서울 중구 · 종로구', area: 'cityhall', waypoints: [[37.57, 126.977, '세종대로'], [37.576, 126.9815, '율곡로'], [37.572, 126.988, '삼일대로'], [37.5662, 126.984, '을지로']] },
  { id: 'seoul-cityhall-short', name: '시청 · 종각', location: '서울 중구 · 종로구', area: 'cityhall', waypoints: [[37.5685, 126.977, '세종대로'], [37.5703, 126.98, '종로'], [37.568, 126.9828, '남대문로'], [37.5662, 126.9805, '을지로']] },
  { id: 'seoul-yeouido', name: '여의도 한 바퀴', location: '서울 영등포구 · 여의도', area: 'yeouido', waypoints: [[37.5337, 126.9122, '여의서로'], [37.5307, 126.9259, '여의서로'], [37.5229, 126.9377, '여의동로'], [37.5175, 126.93, '여의동로'], [37.5206, 126.9185, '여의동로']] },
  { id: 'seoul-yeouido-park', name: '여의도공원', location: '서울 영등포구 · 여의도', area: 'yeouido', waypoints: [[37.5265, 126.9255, '여의대로'], [37.522, 126.923, '의사당대로'], [37.525, 126.9195, '여의공원로'], [37.5285, 126.923, '국회대로|여의공원로']] },
  { id: 'seoul-banpo', name: '반포대교 · 올림픽대로', location: '서울 서초구 · 용산구', area: 'banpo', waypoints: [[37.52, 126.9955, '녹사평대로'], [37.5285, 127.003, '강변북로'], [37.526, 127.012, '한남대로'], [37.515, 127.006, '올림픽대로']] },
  { id: 'seoul-banpo-short', name: '반포 · 서초', location: '서울 서초구', area: 'banpo', waypoints: [[37.51, 126.9965, '반포대로'], [37.5045, 127.004, '사평대로'], [37.506, 127.0115, '서초중앙로|고무래로'], [37.51, 127.008, '신반포로']] },
  { id: 'seoul-jamsil', name: '잠실 종합운동장', location: '서울 송파구 · 잠실', area: 'jamsil', waypoints: [[37.5112, 127.08, '올림픽로'], [37.514, 127.0784, '백제고분로'], [37.5168, 127.085, '한가람로']] },
];

/** 티어별 맵 목록 (설계 3장 표): 실버 · 골드 = 서울, 플래티넘 = 짧은 F1 서킷 8, 다이아 = F1 서킷 전부. */
const TIER_MAPS: Record<string, string[]> = {
  silver: ['seoul-cityhall-short', 'seoul-yeouido-park', 'seoul-banpo-short', 'seoul-jamsil', 'seoul-namsan'],
  gold: ['seoul-namsan', 'seoul-cityhall', 'seoul-yeouido', 'seoul-banpo', 'seoul-jamsil'],
  platinum: ['monaco', 'spielberg', 'zandvoort', 'mexicocity', 'saopaulo', 'budapest', 'montreal', 'catalunya'],
  diamond: Object.keys(CIRCUIT_FILES),
};

/** 서울 코스 공통 (골드 기준 — 실버와 같이 쓰는 코스가 있어 넓은 쪽). 시가지: 도로 끝에 벽, 탈출로 좁게. */
const ROAD_WIDTH = TRACK_RULES.gold.roadWidth;
const RUNOFF = 3;
const MIN_RADIUS = 15;
const THEME = 'parkland';
const SCENERY_RADIUS = 260;
const ATTRIBUTION = '코스 · 주변: © OpenStreetMap contributors (ODbL)';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
interface OsmWay { type: string; id: number; nodes: number[]; geometry: { lat: number; lon: number }[]; tags: Record<string, string> }

async function overpass(query: string): Promise<{ elements: OsmWay[] }> {
  for (let a = 0; a < 12; a++) {
    const url = OVERPASS[a % OVERPASS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'seoul-island-racing/0.1 (offline course build)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(120000),
      });
      if (res.ok) {
        const j = (await res.json()) as { elements: OsmWay[]; remark?: string };
        if (!j.remark || !/error|timed out/i.test(j.remark)) return j;
      }
      console.warn(`  ${new URL(url).host}: ${res.status}`);
    } catch (e) {
      console.warn(`  ${new URL(url).host}: ${e instanceof Error ? e.message : e}`);
    }
    await new Promise((r) => setTimeout(r, 3000 * (a + 1)));
  }
  throw new Error('Overpass 요청 실패 (OSM_CACHE 에 캐시가 있으면 네트워크 없이 다시 만들 수 있음)');
}

async function areaData(area: string, kind: 'roads' | 'buildings'): Promise<OsmWay[]> {
  const file = join(CACHE, `${area}_${kind}.json`);
  if (!existsSync(file)) {
    const [s, w, n, e] = AREAS[area];
    const bb = `(${s},${w},${n},${e})`;
    const q = kind === 'roads'
      ? `[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]${bb};out geom;`
      : `[out:json][timeout:90];(way["building"]${bb};way["natural"="water"]${bb};way["leisure"="park"]${bb};way["landuse"="forest"]${bb};way["natural"="wood"]${bb};);out geom;`;
    console.log(`  Overpass: ${area} ${kind}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify(await overpass(q)));
  }
  return (JSON.parse(readFileSync(file, 'utf8')) as { elements: OsmWay[] }).elements;
}

const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * 경유점을 실제 도로로 잇는다: 그 구간 도로 이름이면 1배, 연결로 2.5배, 다른 길 6배 비용인 최단 경로.
 * 일방통행(분리 차로 · 고속화도로)을 거꾸로 가면 `wrongWay` 배 — 한쪽 차로로만 돈다.
 */
function route(ways: OsmWay[], spec: Spec, proj: (lat: number, lon: number) => V2, wrongWay: number): { pts: V2[]; names: Map<string, number> } {
  const pos = new Map<number, V2>();
  const adj = new Map<number, { v: number; len: number; name: string; hw: string; wrong: boolean }[]>();
  for (const w of ways) {
    w.geometry.forEach((g, i) => pos.set(w.nodes[i], proj(g.lat, g.lon)));
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i];
      const len = dist(pos.get(a)!, pos.get(b)!);
      const t = w.tags;
      const oneway = t.oneway === 'yes' || t.oneway === '1' || (/motorway|trunk/.test(t.highway) && t.oneway !== 'no') ? 1 : t.oneway === '-1' ? -1 : 0;
      for (const [u, v, wrong] of [[a, b, oneway === -1], [b, a, oneway === 1]] as [number, number, boolean][]) {
        if (!adj.has(u)) adj.set(u, []);
        adj.get(u)!.push({ v, len, name: t.name ?? '', hw: t.highway, wrong });
      }
    }
  }
  const legNames = spec.waypoints.map((p) => p[2].split('|'));
  const nodes = spec.waypoints.map(([lat, lon], i) => {
    const p = proj(lat, lon);
    let best = -1, bd = Infinity;
    for (const [id, edges] of adj) {
      if (!edges.some((e) => legNames[i].includes(e.name))) continue;
      const d = dist(pos.get(id)!, p);
      if (d < bd) [bd, best] = [d, id];
    }
    if (best < 0) throw new Error(`${spec.id}: 경유점 ${i} 근처에 ${spec.waypoints[i][2]} 없음`);
    return best;
  });
  const loop: number[] = [];
  const names = new Map<string, number>();
  for (let i = 0; i < nodes.length; i++) {
    const s = nodes[i], t = nodes[(i + 1) % nodes.length];
    const prefer = [...legNames[i], ...legNames[(i + 1) % nodes.length]];
    const d = new Map([[s, 0]]), prev = new Map<number, { u: number; name: string; len: number }>(), done = new Set<number>();
    const queue: [number, number][] = [[0, s]];
    while (queue.length) {
      let bi = 0;
      for (let k = 1; k < queue.length; k++) if (queue[k][0] < queue[bi][0]) bi = k;
      const [du, u] = queue.splice(bi, 1)[0];
      if (done.has(u)) continue;
      done.add(u);
      if (u === t) break;
      for (const e of adj.get(u) ?? []) {
        const cost = du + e.len * (prefer.includes(e.name) ? 1 : /link/.test(e.hw) ? 2.5 : 6) * (e.wrong ? wrongWay : 1);
        if (cost < (d.get(e.v) ?? Infinity)) {
          d.set(e.v, cost);
          prev.set(e.v, { u, name: e.name, len: e.len });
          queue.push([cost, e.v]);
        }
      }
    }
    if (!prev.has(t)) throw new Error(`${spec.id}: 경유점 ${i} → ${i + 1} 길 없음`);
    const path = [t];
    while (path[0] !== s) {
      const p = prev.get(path[0])!;
      if (p.name) names.set(p.name, (names.get(p.name) ?? 0) + p.len);
      path.unshift(p.u);
    }
    loop.push(...path.slice(0, -1));
  }
  return { pts: loop.map((n) => pos.get(n)!), names };
}

function resample(loop: V2[], step: number): V2[] {
  const p = [...loop, loop[0]];
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + dist(p[i - 1], p[i]));
  const total = cum[cum.length - 1], n = Math.round(total / step), out: V2[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (k * total) / n;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(cum[j + 1] - cum[j], 1e-9);
    out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t]);
  }
  return out;
}

/** 길이 다시 자기 곁(25 m 안)으로 돌아오면 짧은 쪽을 잘라 낸다 — 양방향 분리 차로 왕복 · 교차로 꼬임. */
function cutKnots(pts: V2[], step: number): V2[] {
  const minArc = Math.ceil(80 / step);
  for (let changed = true; changed;) {
    changed = false;
    const n = pts.length;
    outer: for (let i = 0; i < n; i++) {
      for (let k = minArc; k <= n - minArc; k++) {
        if (dist(pts[i], pts[(i + k) % n]) >= 25 || Math.min(k, n - k) > n / 3) continue;
        const keepInner = k > n - k;
        pts = pts.filter((_, m) => {
          const off = (m - i + n) % n;
          return keepInner ? off <= k : off === 0 || off >= k;
        });
        changed = true;
        break outer;
      }
    }
  }
  return pts;
}

function smooth(pts: V2[], passes: number, only?: (i: number) => boolean): V2[] {
  let cur = pts;
  const n = pts.length;
  for (let p = 0; p < passes; p++) {
    cur = cur.map((b, i) => {
      if (only && !only(i)) return b;
      const a = cur[(i - 1 + n) % n], c = cur[(i + 1) % n];
      return [0.25 * a[0] + 0.5 * b[0] + 0.25 * c[0], 0.25 * a[1] + 0.5 * b[1] + 0.25 * c[1]] as V2;
    });
  }
  return cur;
}

/** 세 점(±2칸) 외접원 반경. */
function radii(p: V2[]): number[] {
  const n = p.length;
  return p.map((b, i) => {
    const a = p[(i - 2 + n) % n], c = p[(i + 2) % n];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return cross === 0 ? Infinity : (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * Math.abs(cross));
  });
}

/** 반경이 MIN_RADIUS 아래인 곳만 주변까지 더 편다 (90° 교차로 → 반경 15 m 코너). */
function limitRadius(pts: V2[], step: number): V2[] {
  let p = pts;
  for (let it = 0; it < 400; it++) {
    const r = radii(p);
    const tight = new Set<number>();
    r.forEach((x, i) => {
      if (x < MIN_RADIUS * 1.05) for (let k = -6; k <= 6; k++) tight.add((i + k + p.length) % p.length);
    });
    if (!tight.size) break;
    p = resample(smooth(p, 2, (i) => tight.has(i)), step);
  }
  return p;
}

/** 가장 긴 직선 (반경 220 m 넘는 구간) 가운데보다 조금 앞을 0번으로 — 출발 그리드가 그 뒤에 선다. */
function startOnStraight(p: V2[]): V2[] {
  const r = radii(p), n = p.length;
  let best = 0, bestEnd = 0, run = 0;
  for (let i = 0; i < n * 2; i++) {
    run = r[i % n] > 220 ? run + 1 : 0;
    if (run > best && run <= n) [best, bestEnd] = [run, i];
  }
  const s = (bestEnd - Math.floor(best * 0.4) + n) % n;
  return [...p.slice(s), ...p.slice(0, s)];
}

const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
const r05 = (x: number) => Math.round(x * 2) / 2 + 0;

function scenery(ways: OsmWay[], roads: OsmWay[], course: V2[], toWorld: (lat: number, lon: number) => V2): OsmData {
  const cell = 50, grid = new Map<string, V2[]>();
  for (const p of course) {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(p);
  }
  const reach = Math.ceil(SCENERY_RADIUS / cell);
  const near = ([x, z]: V2) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) if (grid.get(`${cx + i},${cz + j}`)?.some((q) => dist(q, [x, z]) < SCENERY_RADIUS)) return true;
    return false;
  };
  const out: OsmData = { attribution: '© OpenStreetMap contributors (ODbL)', buildings: [], forests: [], water: [], parking: [], roads: [] };
  const flat = (pts: V2[]) => pts.flatMap(([x, z]) => [r05(x), r05(z)]);
  for (const w of ways) {
    const pts = w.geometry.map((g) => toWorld(g.lat, g.lon));
    const closed = pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    if (!closed || !pts.some(near)) continue;
    const ring = pts.slice(0, -1);
    const t = w.tags;
    if (t.building) out.buildings.push([Math.round(buildingHeight(t)), BUILDING_KIND[t.building] ?? 0, ...flat(ring)]);
    else if (t.natural === 'water') out.water.push(flat(ring));
    else if (t.landuse === 'forest' || t.natural === 'wood' || t.leisure === 'park') out.forests.push(flat(ring));
  }
  for (const w of roads) {
    if (w.tags.bridge || w.tags.tunnel) continue;
    const pts = w.geometry.map((g) => toWorld(g.lat, g.lon));
    if (pts.some(near)) out.roads.push([ROAD_WIDTHS[w.tags.highway] ?? 8, ...flat(pts)]);
  }
  return out;
}

function buildingHeight(tags: Record<string, string>): number {
  const h = parseFloat(tags.height ?? '');
  if (Number.isFinite(h) && h > 2 && h < 300) return h;
  const levels = parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return Math.min(levels * 3.2 + 1, 250);
  return tags.building === 'apartments' ? 40 : tags.building === 'house' ? 7 : 12;
}
const BUILDING_KIND: Record<string, number> = { house: 2, detached: 2, residential: 2, apartments: 0 };
const ROAD_WIDTHS: Record<string, number> = { motorway: 16, trunk: 16, primary: 14, secondary: 11, tertiary: 9 };

async function build(spec: Spec): Promise<SeoulCourse> {
  const [lat0, lon0] = [spec.waypoints.reduce((s, p) => s + p[0], 0) / spec.waypoints.length, spec.waypoints.reduce((s, p) => s + p[1], 0) / spec.waypoints.length];
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110540;
  // 게임 좌표: x = 동쪽, z = 남쪽 (TUMFTM csv 와 같은 방향).
  const toWorld = (lat: number, lon: number): V2 => [(lon - lon0) * kx, -(lat - lat0) * ky];
  const roads = await areaData(spec.area, 'roads');
  const STEP = 5;
  // 일방통행을 지키는 길 / 무시하는 길 중 꼬임을 자르고 더 많이 남는 쪽 (한쪽만 지키면 막다른 왕복이 되는 코스가 있음).
  const tries = [10, 1].map((wrongWay) => {
    const r = route(roads, spec, toWorld, wrongWay);
    return { ...r, p: cutKnots(resample(r.pts, STEP), STEP) };
  });
  const { p: knotFree, names } = tries[0].p.length >= tries[1].p.length * 0.9 ? tries[0] : tries[1];
  let p = knotFree;
  p = resample(smooth(resample(p, 1), 250), STEP);
  p = startOnStraight(limitRadius(p, STEP));
  const check = checkTrack(p, { ...TRACK_RULES.gold, roadWidth: ROAD_WIDTH, runoff: RUNOFF, minRadius: MIN_RADIUS * 0.95, straight: [0, 1e9], corners: [0, 1e9] });
  if (!check.ok) throw new Error(`${spec.id}: 검사 실패 (${check.reason})`);
  const points = resample(p, 2.5).map(([x, z]) => [r1(x), r1(z)] as V2);
  let len = 0;
  for (let i = 0; i < points.length; i++) len += dist(points[i], points[(i + 1) % points.length]);
  const main = [...names].filter(([, m]) => m > 150).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const sc = scenery(await areaData(spec.area, 'buildings'), roads, p, toWorld);
  console.log(`  ${spec.id}: ${(len / 1000).toFixed(2)} km · 코너 ${check.corners} · 직선 ${check.straight} m · ${main.join(' · ')} · 건물 ${sc.buildings.length} · 숲 ${sc.forests.length}`);
  return {
    id: spec.id,
    name: spec.name,
    location: spec.location,
    roads: main,
    km: Math.round(len / 10) / 100,
    roadWidth: ROAD_WIDTH,
    runoff: RUNOFF,
    theme: THEME,
    points,
    scenery: sc,
    attribution: `${ATTRIBUTION} · ${main.join(' · ')}`,
  };
}

const only = process.env.COURSES?.split(',');
const maps: RacingMaps = { _doc: '레이싱 리그 티어별 실제 맵 목록 · 서울 코스 메뉴 정보. npm run racing:seoul 이 만든다 (tests/racing/seoulCourses.ts 의 TIER_MAPS · COURSES). 서울 코스 점 배열은 seoul-<id>.json, F1 서킷은 frontend/src/racing/world/tracks/data/<file>.csv', tiers: TIER_MAPS, seoul: [] };
mkdirSync(OUT_DIR, { recursive: true });
for (const spec of COURSES) {
  const file = join(OUT_DIR, `${spec.id}.json`);
  const course = !only || only.includes(spec.id) ? await build(spec) : (JSON.parse(readFileSync(file, 'utf8')) as SeoulCourse);
  if (!only || only.includes(spec.id)) writeFileSync(file, `${JSON.stringify(course)}\n`);
  maps.seoul.push({ id: course.id, name: course.name, location: course.location, km: course.km, roads: course.roads });
}
writeFileSync(join(OUT_DIR, 'maps.json'), `${JSON.stringify(maps, null, 2)}\n`);
console.log(`→ ${OUT_DIR}`);
