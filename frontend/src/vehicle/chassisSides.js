// ============================================================
//  차종별 옆면 꾸미기 템플릿 (로드맵 7단계)
//  - 모든 차종이 seoul-car v1 과 같은 1024×512 옆면 캔버스 · 같은 projection(1 px = 0.00254 m)을 쓴다
//    → 스티커 문서(Customization v1)의 x·y·scale 이 어느 차종에서든 같은 실제 자리 · 크기다. 이미지 오른쪽 = 차 앞
//  - OPEN 은 seoul-car 템플릿(커밋된 마스크 PNG) 그대로. KEI · SEDAN · SUV · SPORTS 는 vehicleChassis 조각 목록에서
//    차체 · 창 · 바퀴 · 범퍼 · 보조색 영역을 만들고, 그 영역으로 마스크를 그린다 (마스크 해시는 shared chassis-sides.v1.json)
//  - 마스크 규칙: body = 차체 패널 − 바퀴 아치 − 창 − 범퍼 · protected = body ∩ 아치 테두리 · secondary = body ∩ 보조색 띠 − protected
//    창 · 범퍼는 body 에서 빠진다 (스티커가 그 자리에 그려지지 않고 3D decal 면도 생기지 않음)
//  - 합성기(compositor.js) · 3D decal 면(vehicleAppearance.js) · 편집기 미리보기는 이 템플릿 객체를 seoul-car 것과 똑같이 쓴다
//  - 실제 차 모델 차체(realCars.js)를 받아 두었으면 영역 · 마스크를 그 차체 GLB 에서 뽑는다 (옆에서 본 깊이 버퍼).
//    섬에 보이는 차와 편집기 · 맞춤 검사 · 3D 스티커 면이 같은 모양을 본다. 못 받았으면(노드 테스트 · 시간 초과) 박스 영역
//    모델 영역은 shared chassis-sides.v2.json 에도 같은 값으로 들어간다 (서버 · worker 판정용, scripts/build-chassis-sides.mjs)
// ============================================================
import { MANIFEST } from './customization.js';
import { CHASSIS, CHASSIS_PARTS, CHASSIS_CLASSES } from '../game/vehicleChassis.js';
import { CLASS_DEFAULT, REAL_CAR_MODELS, realCarModel, realModelKey } from '../game/realCars.js';
import { sha256Hex } from './png.js';

const W = MANIFEST.logicalSize.width, H = MANIFEST.logicalSize.height;
const P = MANIFEST.projection, MPP = P.metersPerPixel;
const r2 = (v) => Math.round(v * 100) / 100;
export const PX = (z) => r2(((z - P.zFromU.origin) / P.zFromU.span) * W);
export const PY = (y) => r2(((y - P.yFromV.origin) / P.yFromV.span) * H);

const ARCH_GAP_M = 0.04;    // 바퀴 반지름 + 이만큼이 아치 (seoul-car: 0.28 + 0.04 = 126 px)
const TRIM_M = 0.03;        // 아치 테두리 두께 (seoul-car 12 px)
const BUMPER_M = 0.06;      // 앞뒤 끝 범퍼 띠 (스티커 금지)
const TRIM_COLOR = '#34343C';

/**
 * 이 차의 옆면 영역 (캔버스 px): 실제 차 모델을 받아 두었으면 그 차체에서 뽑은 영역, 아니면 차종 박스 영역.
 * { bodyPanels, windows, wheelArches, archTrims, lights, bumpers, secondaryBands, shade }
 */
export function chassisSideRegions(bodyClass, realModel = null) {
  const cls = String(bodyClass ?? 'OPEN').toUpperCase(), key = realModelKey(cls, realModel);
  return key ? modelSideRegions(key) : boxSideRegions(cls);
}

/** 차종 박스 영역 (예전 절차형 차체 · v1 계약). OPEN 은 seoul-car manifest 영역을 같은 꼴로 옮긴 것 */
export function boxSideRegions(bodyClass) {
  const cls = String(bodyClass ?? 'OPEN').toUpperCase();
  if (cls === 'OPEN' || !CHASSIS_PARTS[cls]) {
    const R = MANIFEST.regions;
    return { bodyPanels: [R.bodyPanel], windows: [], wheelArches: R.wheelArches, archTrims: R.archTrims, lights: R.lights,
      bumpers: [], secondaryBands: [R.secondaryBand], shade: { top: MANIFEST.composite.shade.top, bottom: MANIFEST.composite.shade.bottom } };
  }
  const def = CHASSIS_PARTS[cls], c = CHASSIS[cls];
  // 기울인 조각(SPORTS 보닛)은 옆에서 본 높이가 h·cos + d·sin 만큼이라 그만큼 덮는다 (앞 코 상자와 틈이 생기지 않게)
  const rectOf = ([, [, h, d], [, y, z], rx = 0], meshTag) => {
    const hh = (h * Math.cos(rx) + d * Math.abs(Math.sin(rx))) / 2;
    return { shape: 'rect', x0: PX(z - d / 2), y0: PY(y + hh), x1: PX(z + d / 2), y1: PY(y - hh), meshTag };
  };
  const panels = def.parts.filter(([k, [w]]) => (k === 'body' || k === 'sec') && w >= 0.5);
  const bodyPanels = panels.map((p) => rectOf(p, p[0] === 'sec' ? 'secondary' : 'body'));
  const windows = def.parts.filter(([k]) => k === 'glass').map((p) => rectOf(p, 'protected-glass'));
  const secondaryBands = def.parts.filter(([k, [w]]) => k === 'sec' && w >= 0.5).map((p) => rectOf(p, 'secondary'));
  const { wheelArches, archTrims } = archesOf(c);
  const x0 = Math.min(...bodyPanels.map((r) => r.x0)), x1 = Math.max(...bodyPanels.map((r) => r.x1));
  const y0 = Math.min(...bodyPanels.map((r) => r.y0)), y1 = Math.max(...bodyPanels.map((r) => r.y1));
  const main = bodyPanels[0]; // 조각 목록 첫 줄 = 아래 큰 차체 상자
  return { bodyPanels, windows, wheelArches, archTrims, lights: [], bumpers: bumpersOf(x0, y0, x1, y1), secondaryBands, shade: { top: main.y0, bottom: main.y1 } };
}

// 바퀴 아치 · 테두리 (박스 · 실제 차 같은 식): c = { wheelZ, wheelRadius }
function archesOf(c) {
  const radius = r2((c.wheelRadius + ARCH_GAP_M) / MPP), trim = r2(TRIM_M / MPP);
  const wheelArches = c.wheelZ.map((z) => ({ shape: 'circle', cx: PX(z), cy: PY(c.wheelRadius), radius, meshTag: 'protected-wheel' }));
  const archTrims = wheelArches.map((a) => ({ shape: 'ring', cx: a.cx, cy: a.cy, r0: radius, r1: r2(radius + trim), color: TRIM_COLOR, meshTag: 'protected-wheel' }));
  return { wheelArches, archTrims };
}
// 차체 앞뒤 끝 범퍼 띠 (스티커 금지)
function bumpersOf(x0, y0, x1, y1) {
  const b = r2(BUMPER_M / MPP);
  return [
    { shape: 'rect', x0, y0, x1: r2(x0 + b), y1, meshTag: 'protected-bumper', note: '뒤 범퍼' },
    { shape: 'rect', x0: r2(x1 - b), y0, x1, y1, meshTag: 'protected-bumper', note: '앞 범퍼' },
  ];
}

// ---------- 실제 차 모델 옆면 (차체 GLB 에서 뽑음) ----------
//  옆에서 본 정사영 깊이 버퍼: 픽셀 중심마다 면 법선 쪽에서 가장 먼저 보이는 조각 → 차체색 · 보조색 · 몰딩 · 창 · 등
//  왼쪽(+x) · 오른쪽(−x) 면을 따로 그려 합친다. 두 면이 다르면 창 > 등 > 몰딩 · 빈 곳 > 보조색 > 차체색 (어느 면에서도 안 가리게)
//  영역 모양은 'runs': 행 y0 + i 의 [x0, x1) 픽셀 구간 목록. 서버 ChassisFit · worker design.py 가 같은 규칙으로 읽는다
const SLOT_CODE = { body: 1, secondary: 2, trim: 0, glass: 4, 'light-head': 5, 'light-tail': 5 };
const SLOT_RANK = [3, 1, 2, 0, 5, 4]; // 코드 → 합칠 때 우선순위 (0 빈 곳 · 몰딩, 1 차체색, 2 보조색, 4 창, 5 등)

function sideRaster(parts, dir) {
  const depth = new Float64Array(W * H).fill(-Infinity), code = new Uint8Array(W * H);
  const zo = P.zFromU.origin, zs = P.zFromU.span, yo = P.yFromV.origin, ys = P.yFromV.span;
  for (const { slot, geometry } of parts) {
    const c = SLOT_CODE[slot], pos = geometry.attributes.position.array, idx = geometry.index?.array ?? null;
    const n = idx ? idx.length : pos.length / 3;
    for (let t = 0; t + 2 < n; t += 3) {
      const k0 = (idx ? idx[t] : t) * 3, k1 = (idx ? idx[t + 1] : t + 1) * 3, k2 = (idx ? idx[t + 2] : t + 2) * 3;
      const u0 = ((pos[k0 + 2] - zo) / zs) * W, v0 = ((pos[k0 + 1] - yo) / ys) * H;
      const u1 = ((pos[k1 + 2] - zo) / zs) * W, v1 = ((pos[k1 + 1] - yo) / ys) * H;
      const u2 = ((pos[k2 + 2] - zo) / zs) * W, v2 = ((pos[k2 + 1] - yo) / ys) * H;
      const area = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
      if (area === 0) continue; // 옆에서 보면 선인 삼각형 (위 · 아래 · 앞 · 뒤 면)
      const d0 = dir * pos[k0], d1 = dir * pos[k1], d2 = dir * pos[k2];
      const px0 = Math.max(0, Math.ceil(Math.min(u0, u1, u2) - 0.5)), px1 = Math.min(W - 1, Math.floor(Math.max(u0, u1, u2) - 0.5));
      const py0 = Math.max(0, Math.ceil(Math.min(v0, v1, v2) - 0.5)), py1 = Math.min(H - 1, Math.floor(Math.max(v0, v1, v2) - 0.5));
      for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
        const x = px + 0.5, y = py + 0.5;
        const w0 = ((u1 - x) * (v2 - y) - (u2 - x) * (v1 - y)) / area, w1 = ((u2 - x) * (v0 - y) - (u0 - x) * (v2 - y)) / area, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const d = w0 * d0 + w1 * d1 + w2 * d2, k = py * W + px;
        if (d > depth[k]) { depth[k] = d; code[k] = c; }
      }
    }
  }
  return code;
}

// code 배열에서 pred 를 만족하는 픽셀 → 'runs' 모양 하나 (없으면 빈 목록)
function runsOf(code, pred, meshTag) {
  const rows = [];
  let y0 = -1, y1 = -1;
  for (let py = 0; py < H; py++) {
    const row = [];
    for (let px = 0; px < W; px++) {
      if (!pred(code[py * W + px])) continue;
      if (row.length && row[row.length - 1] === px) row[row.length - 1] = px + 1; else row.push(px, px + 1);
    }
    rows.push(row);
    if (row.length) { if (y0 < 0) y0 = py; y1 = py; }
  }
  return y0 < 0 ? [] : [{ shape: 'runs', y0, rows: rows.slice(y0, y1 + 1), meshTag }];
}

/** 실제 차 모델 한 대(readRealCar 결과 { parts, chassis })의 옆면 영역 */
export function realSideRegions({ parts, chassis }) {
  const left = sideRaster(parts, 1), right = sideRaster(parts, -1), code = new Uint8Array(W * H);
  for (let k = 0; k < code.length; k++) code[k] = SLOT_RANK[left[k]] >= SLOT_RANK[right[k]] ? left[k] : right[k];
  const bodyPanels = runsOf(code, (c) => c === 1 || c === 2 || c === 5, 'body');
  if (!bodyPanels.length) throw new Error('옆에서 본 차체(body · secondary)가 없어요');
  const { y0, rows } = bodyPanels[0], filled = rows.filter((r) => r.length);
  const x0 = Math.min(...filled.map((r) => r[0])), x1 = Math.max(...filled.map((r) => r[r.length - 1])), y1 = y0 + rows.length;
  return {
    bodyPanels, windows: runsOf(code, (c) => c === 4, 'protected-glass'), ...archesOf(chassis),
    lights: runsOf(code, (c) => c === 5, 'protected-light'), bumpers: bumpersOf(x0, y0, x1, y1),
    secondaryBands: runsOf(code, (c) => c === 2, 'secondary'), shade: { top: y0, bottom: y1 },
  };
}

const modelSides = new WeakMap(); // 받아 둔 모델 객체 → 영역 (모델을 다시 받으면 다시 뽑음)
function modelSideRegions(key) {
  const model = realCarModel(key);
  let r = modelSides.get(model);
  if (!r) { r = realSideRegions(model); modelSides.set(model, r); }
  return r;
}

/** 점 (x, y) 가 모양 안인가 (shared build-template-assets.mjs 와 같은 경계 규칙) */
export function inside(s, x, y) {
  switch (s.shape) {
    case 'rect': return x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1;
    case 'circle': { const dx = x - s.cx, dy = y - s.cy; return dx * dx + dy * dy < s.radius * s.radius; }
    case 'ring': { const dx = x - s.cx, dy = y - s.cy, d2 = dx * dx + dy * dy; return d2 >= s.r0 * s.r0 && d2 < s.r1 * s.r1; }
    case 'runs': {
      const row = s.rows[Math.floor(y) - s.y0], px = Math.floor(x);
      if (!row) return false;
      for (let k = 0; k < row.length; k += 2) if (px >= row[k] && px < row[k + 1]) return true;
      return false;
    }
    case 'roundedRect': {
      if (!(x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1)) return false;
      const r = s.radius, qx = Math.max(s.x0 + r - x, 0, x - (s.x1 - r)), qy = Math.max(s.y0 + r - y, 0, y - (s.y1 - r));
      return qx * qx + qy * qy < r * r;
    }
    default: throw new Error(`모르는 모양 ${s.shape}`);
  }
}
const any = (list, x, y) => list.some((s) => inside(s, x, y));

/**
 * 캔버스 점 하나가 무엇인가: 'visible'(스티커가 보임) · 'outside'(차체 밖) · 'wheel' · 'window' · 'bumper' · 'light'
 * 마스크와 같은 규칙 (body = 패널 − 아치 − 창 − 범퍼, 아치 테두리 · 등은 보호)
 */
export function classifyPoint(regions, x, y) {
  if (any(regions.windows, x, y)) return 'window'; // 창은 차체 패널 밖 조각이라 먼저 본다
  if (!any(regions.bodyPanels, x, y)) return 'outside';
  if (any(regions.wheelArches, x, y) || any(regions.archTrims, x, y)) return 'wheel';
  if (any(regions.bumpers, x, y)) return 'bumper';
  if (any(regions.lights, x, y)) return 'light';
  return 'visible';
}

/** 이 차의 마스크 세 장 + 편집기 바탕 그림 (1024×512 RGBA) */
export const rasterizeChassis = (bodyClass, realModel = null) => rasterizeRegions(chassisSideRegions(bodyClass, realModel));

/** 영역 → 마스크 세 장 + 편집기 바탕 그림. body = 패널 − 아치 − 창 − 범퍼 − 등 */
export function rasterizeRegions(R) {
  const n = W * H;
  const body = new Uint8Array(n * 4), sec = new Uint8Array(n * 4), prot = new Uint8Array(n * 4), base = new Uint8Array(n * 4);
  const put = (buf, o, [r, g, b]) => { buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = 255; };
  const WHITE = [255, 255, 255];
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = px + 0.5, y = py + 0.5, o = (py * W + px) * 4;
    const panel = any(R.bodyPanels, x, y), arch = any(R.wheelArches, x, y), win = any(R.windows, x, y), bump = any(R.bumpers, x, y);
    const light = any(R.lights, x, y), inBody = panel && !arch && !win && !bump && !light;
    if (inBody) put(body, o, WHITE);
    const isProt = inBody && any(R.archTrims, x, y);
    if (isProt) put(prot, o, WHITE);
    if (inBody && !isProt && any(R.secondaryBands, x, y)) put(sec, o, WHITE);
    // 바탕 그림 (표시용): 바퀴 · 창 · 범퍼 · 차체 윤곽
    if (arch) put(base, o, [43, 43, 51]);
    else if (win) put(base, o, [207, 234, 246]);
    else if (bump && panel) put(base, o, [200, 200, 208]);
    else if (light && panel) put(base, o, [255, 236, 170]);
    else if (panel) put(base, o, [236, 236, 242]);
  }
  const img = (data) => ({ width: W, height: H, data });
  return { regions: R, masks: { body: img(body), secondary: img(sec), protected: img(prot) }, base: img(base) };
}

/** 차종 · 실제 차 모델 manifest: seoul-car 계약을 그대로 쓰고 영역 · 명암 · 반사 띠 · 자산 해시만 그 차 것 */
export function chassisManifest(bodyClass, regions, hashes = {}, realModel = null) {
  const cls = String(bodyClass).toUpperCase();
  const { top, bottom } = regions.shade, span = bottom - top, at = (k) => r2(top + span * k);
  return {
    ...MANIFEST,
    templateCode: modelTemplateCode(cls, realModel),
    description: realModel
      ? `${cls} 차종 실제 차 모델 ${realModel} 옆면. 캔버스 · projection · 합성식은 seoul-car v1 과 같고 영역은 차체 GLB 에서 뽑았다 (frontend/src/vehicle/chassisSides.js)`
      : `${cls} 차종 옆면. 캔버스 · projection · 합성식은 seoul-car v1 과 같고 영역만 다르다 (frontend/src/vehicle/chassisSides.js)`,
    bodyClass: cls,
    ...(realModel ? { realModel } : {}),
    regions: { bodyPanels: regions.bodyPanels, windows: regions.windows, wheelArches: regions.wheelArches, archTrims: regions.archTrims,
      lights: regions.lights, bumpers: regions.bumpers, secondaryBands: regions.secondaryBands },
    composite: {
      ...MANIFEST.composite,
      shade: { ...MANIFEST.composite.shade, top, bottom },
      reflection: {
        matte: [],
        glossy: [{ center: at(0.15), halfWidth: 14, alpha: 0.2 }],
        metallic: [{ center: at(0.15), halfWidth: 16, alpha: 0.28 }, { center: at(0.62), halfWidth: 10, alpha: 0.12 }],
        formula: MANIFEST.composite.reflection.formula,
      },
    },
    assets: { bodyMask: { rawRgbaSha256: hashes.body }, secondaryMask: { rawRgbaSha256: hashes.secondary },
      protectedMask: { rawRgbaSha256: hashes.protected }, baseImage: { rawRgbaSha256: hashes.base }, maskEncoding: MANIFEST.assets.maskEncoding },
  };
}
const modelTemplateCode = (cls, realModel) => (realModel ? `seoul-${cls.toLowerCase()}-${realModel}` : `seoul-${cls.toLowerCase()}`);

async function maskHashes({ masks, base }) {
  return { body: await sha256Hex(masks.body.data), secondary: await sha256Hex(masks.secondary.data),
    protected: await sha256Hex(masks.protected.data), base: await sha256Hex(base.data) };
}

/** 마스크 해시까지 계산한 차종 박스 옆면 정의 (shared chassis-sides.v1.json 과 같은 값) */
export async function chassisSideSpec(bodyClass) {
  const regions = boxSideRegions(bodyClass), { masks, base } = rasterizeRegions(regions);
  return { regions, hashes: await maskHashes({ masks, base }), masks, base };
}

const FIT = { samples: 16, minVisible: 0.5, rule: '스티커 사각형을 16×16 칸 중심점으로 나눠 forward 변환한 점이 visible 인 비율 ≥ minVisible 이면 그 차종에 맞는다. 점 분류 순서: 창(window) → body 패널 밖(outside) → 아치/아치 테두리(wheel) → 범퍼(bumper) → 등(light) → visible' };

/** shared/vehicle-customization/templates/chassis-sides.v1.json 내용: 차종 박스 영역 (tools 스크립트 · 테스트가 씀) */
export async function chassisSidesDocument() {
  const classes = {};
  for (const cls of CHASSIS_CLASSES) {
    if (cls === 'OPEN') { classes.OPEN = { templateCode: MANIFEST.templateCode, regions: boxSideRegions('OPEN') }; continue; }
    const { regions, hashes } = await chassisSideSpec(cls);
    classes[cls] = { templateCode: `seoul-${cls.toLowerCase()}`, regions, rawRgbaSha256: hashes };
  }
  return {
    kind: 'ChassisSides', version: 1,
    description: '차종별 옆면 꾸미기 영역. 캔버스·projection 은 seoul-car v1 과 같다. frontend/src/vehicle/chassisSides.js 가 만들고 (node scripts/build-chassis-sides.mjs), 백엔드는 호환 판정에 쓴다. 손으로 고치지 않는다',
    canvas: { width: W, height: H, imageFront: 'right', metersPerPixel: MPP },
    fit: FIT,
    classes,
  };
}

/**
 * shared/vehicle-customization/templates/chassis-sides.v2.json 내용: v1 차종 박스 영역 + 실제 차 모델 영역.
 * REAL_CAR_MODELS 를 모두 받아 두어야 한다 (scripts/build-chassis-sides.mjs 가 GLB 를 읽어 registerRealCar).
 * 판정: 모델이 정해진 차(appearance.realModel)는 models[그 모델], 아니면 models[classDefault[차종]]. 모델이 없으면 classes[차종]
 */
export async function chassisSidesDocumentV2() {
  const v1 = await chassisSidesDocument(), models = {};
  for (const [key, { bodyClass }] of Object.entries(REAL_CAR_MODELS)) {
    if (!realCarModel(key)) throw new Error(`${key} 모델을 먼저 받아 두세요 (registerRealCar)`);
    const regions = modelSideRegions(key);
    models[key] = { bodyClass, templateCode: modelTemplateCode(bodyClass, key), regions, rawRgbaSha256: await maskHashes(rasterizeRegions(regions)) };
  }
  return {
    kind: 'ChassisSides', version: 2,
    description: '차종 · 실제 차 모델별 옆면 꾸미기 영역. classes 는 v1 과 같은 박스 영역(모델을 못 받았을 때), models 는 차체 GLB 를 옆에서 본 깊이 버퍼로 뽑은 영역. frontend/src/vehicle/chassisSides.js 가 만들고 (node scripts/build-chassis-sides.mjs), 백엔드 · worker 는 호환 판정에 쓴다. 손으로 고치지 않는다',
    canvas: v1.canvas,
    fit: { ...FIT, runs: "'runs' 모양: rows[i] 는 픽셀 행 y0 + i 의 [x0, x1) 구간을 이어 쓴 목록. 점 (x, y) 는 floor(y) 행에서 x0 <= floor(x) < x1 인 구간이 있으면 안" },
    classDefault: { ...CLASS_DEFAULT },
    classes: v1.classes,
    models,
  };
}

// ---------- 런타임 템플릿 (loadTemplate 결과와 같은 꼴) ----------
const runtime = new Map(); // 'cls' · 'cls/모델' → template
/**
 * base: seoul-car loadTemplate() 결과 (stock decal 이미지를 같이 씀).
 * 실제 차 모델(realModel · 없으면 차종 기본)을 받아 두었으면 그 차체 템플릿, 아니면 차종 박스 템플릿 (OPEN 박스는 base 그대로)
 */
export function chassisTemplateFor(bodyClass, base, realModel = null) {
  const cls = String(bodyClass ?? 'OPEN').toUpperCase(), key = realModelKey(cls, realModel);
  if (!key && (cls === 'OPEN' || !CHASSIS_PARTS[cls])) return base;
  const id = key ? `${cls}/${key}` : cls, model = key ? realCarModel(key) : null;
  let t = runtime.get(id);
  if (!t || t.stock !== base.stock || t.model !== model) {
    const regions = chassisSideRegions(cls, key), { masks, base: baseImage } = rasterizeRegions(regions);
    const manifest = chassisManifest(cls, regions, {}, key);
    const protectedRgb = new Uint8Array(W * H * 3);
    const trim = [0x34, 0x34, 0x3c];
    for (let p = 0; p < W * H; p++) if (masks.protected.data[p * 4 + 3]) protectedRgb.set(trim, p * 3);
    t = { manifest, size: MANIFEST.logicalSize, masks, base: baseImage, protectedRgb, stock: base.stock, bodyClass: cls, realModel: key, model };
    runtime.set(id, t);
  }
  return t;
}
