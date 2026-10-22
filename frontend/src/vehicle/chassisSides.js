// ============================================================
//  차종별 옆면 꾸미기 템플릿 (로드맵 7단계)
//  - 모든 차종이 seoul-car v1 과 같은 1024×512 옆면 캔버스 · 같은 projection(1 px = 0.00254 m)을 쓴다
//    → 스티커 문서(Customization v1)의 x·y·scale 이 어느 차종에서든 같은 실제 자리 · 크기다. 이미지 오른쪽 = 차 앞
//  - OPEN 은 seoul-car 템플릿(커밋된 마스크 PNG) 그대로. KEI · SEDAN · SUV · SPORTS 는 vehicleChassis 조각 목록에서
//    차체 · 창 · 바퀴 · 범퍼 · 보조색 영역을 만들고, 그 영역으로 마스크를 그린다 (마스크 해시는 shared chassis-sides.v1.json)
//  - 마스크 규칙: body = 차체 패널 − 바퀴 아치 − 창 − 범퍼 · protected = body ∩ 아치 테두리 · secondary = body ∩ 보조색 띠 − protected
//    창 · 범퍼는 body 에서 빠진다 (스티커가 그 자리에 그려지지 않고 3D decal 면도 생기지 않음)
//  - 합성기(compositor.js) · 3D decal 면(vehicleAppearance.js) · 편집기 미리보기는 이 템플릿 객체를 seoul-car 것과 똑같이 쓴다
// ============================================================
import { MANIFEST } from './customization.js';
import { CHASSIS, CHASSIS_PARTS, CHASSIS_CLASSES } from '../game/vehicleChassis.js';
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
 * 차종 옆면 영역 (캔버스 px). OPEN 은 seoul-car manifest 영역을 같은 꼴로 옮긴 것.
 * { bodyPanels, windows, wheelArches, archTrims, lights, bumpers, secondaryBands, shade }
 */
export function chassisSideRegions(bodyClass) {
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
  const radius = r2((c.wheelRadius + ARCH_GAP_M) / MPP), trim = r2(TRIM_M / MPP);
  const wheelArches = c.wheelZ.map((z) => ({ shape: 'circle', cx: PX(z), cy: PY(c.wheelRadius), radius, meshTag: 'protected-wheel' }));
  const archTrims = wheelArches.map((a) => ({ shape: 'ring', cx: a.cx, cy: a.cy, r0: radius, r1: r2(radius + trim), color: TRIM_COLOR, meshTag: 'protected-wheel' }));
  const x0 = Math.min(...bodyPanels.map((r) => r.x0)), x1 = Math.max(...bodyPanels.map((r) => r.x1));
  const y0 = Math.min(...bodyPanels.map((r) => r.y0)), y1 = Math.max(...bodyPanels.map((r) => r.y1)), b = r2(BUMPER_M / MPP);
  const bumpers = [
    { shape: 'rect', x0, y0, x1: r2(x0 + b), y1, meshTag: 'protected-bumper', note: '뒤 범퍼' },
    { shape: 'rect', x0: r2(x1 - b), y0, x1, y1, meshTag: 'protected-bumper', note: '앞 범퍼' },
  ];
  const main = bodyPanels[0]; // 조각 목록 첫 줄 = 아래 큰 차체 상자
  return { bodyPanels, windows, wheelArches, archTrims, lights: [], bumpers, secondaryBands, shade: { top: main.y0, bottom: main.y1 } };
}

/** 점 (x, y) 가 모양 안인가 (shared build-template-assets.mjs 와 같은 경계 규칙) */
export function inside(s, x, y) {
  switch (s.shape) {
    case 'rect': return x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1;
    case 'circle': { const dx = x - s.cx, dy = y - s.cy; return dx * dx + dy * dy < s.radius * s.radius; }
    case 'ring': { const dx = x - s.cx, dy = y - s.cy, d2 = dx * dx + dy * dy; return d2 >= s.r0 * s.r0 && d2 < s.r1 * s.r1; }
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

/** 신규 차종 마스크 세 장 + 편집기 바탕 그림 (1024×512 RGBA) */
export function rasterizeChassis(bodyClass) {
  const R = chassisSideRegions(bodyClass), n = W * H;
  const body = new Uint8Array(n * 4), sec = new Uint8Array(n * 4), prot = new Uint8Array(n * 4), base = new Uint8Array(n * 4);
  const put = (buf, o, [r, g, b]) => { buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = 255; };
  const WHITE = [255, 255, 255];
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = px + 0.5, y = py + 0.5, o = (py * W + px) * 4;
    const panel = any(R.bodyPanels, x, y), arch = any(R.wheelArches, x, y), win = any(R.windows, x, y), bump = any(R.bumpers, x, y);
    const inBody = panel && !arch && !win && !bump;
    if (inBody) put(body, o, WHITE);
    const isProt = inBody && any(R.archTrims, x, y);
    if (isProt) put(prot, o, WHITE);
    if (inBody && !isProt && any(R.secondaryBands, x, y)) put(sec, o, WHITE);
    // 바탕 그림 (표시용): 바퀴 · 창 · 범퍼 · 차체 윤곽
    if (arch) put(base, o, [43, 43, 51]);
    else if (win) put(base, o, [207, 234, 246]);
    else if (bump && panel) put(base, o, [200, 200, 208]);
    else if (panel) put(base, o, [236, 236, 242]);
  }
  const img = (data) => ({ width: W, height: H, data });
  return { regions: R, masks: { body: img(body), secondary: img(sec), protected: img(prot) }, base: img(base) };
}

/** 신규 차종 manifest: seoul-car 계약을 그대로 쓰고 영역 · 명암 · 반사 띠 · 자산 해시만 그 차종 것 */
export function chassisManifest(bodyClass, regions, hashes = {}) {
  const cls = String(bodyClass).toUpperCase();
  const { top, bottom } = regions.shade, span = bottom - top, at = (k) => r2(top + span * k);
  return {
    ...MANIFEST,
    templateCode: `seoul-${cls.toLowerCase()}`,
    description: `${cls} 차종 옆면. 캔버스 · projection · 합성식은 seoul-car v1 과 같고 영역만 다르다 (frontend/src/vehicle/chassisSides.js)`,
    bodyClass: cls,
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

/** 마스크 해시까지 계산한 차종 옆면 정의 (shared chassis-sides.v1.json 과 같은 값) */
export async function chassisSideSpec(bodyClass) {
  const { regions, masks, base } = rasterizeChassis(bodyClass);
  const hashes = { body: await sha256Hex(masks.body.data), secondary: await sha256Hex(masks.secondary.data),
    protected: await sha256Hex(masks.protected.data), base: await sha256Hex(base.data) };
  return { regions, hashes, masks, base };
}

/** shared/vehicle-customization/templates/chassis-sides.v1.json 내용 (tools 스크립트 · 테스트가 씀) */
export async function chassisSidesDocument() {
  const classes = {};
  for (const cls of CHASSIS_CLASSES) {
    if (cls === 'OPEN') { classes.OPEN = { templateCode: MANIFEST.templateCode, regions: chassisSideRegions('OPEN') }; continue; }
    const { regions, hashes } = await chassisSideSpec(cls);
    classes[cls] = { templateCode: `seoul-${cls.toLowerCase()}`, regions, rawRgbaSha256: hashes };
  }
  return {
    kind: 'ChassisSides', version: 1,
    description: '차종별 옆면 꾸미기 영역. 캔버스·projection 은 seoul-car v1 과 같다. frontend/src/vehicle/chassisSides.js 가 만들고 (node scripts/build-chassis-sides.mjs), 백엔드는 호환 판정에 쓴다. 손으로 고치지 않는다',
    canvas: { width: W, height: H, imageFront: 'right', metersPerPixel: MPP },
    fit: { samples: 16, minVisible: 0.5, rule: '스티커 사각형을 16×16 칸 중심점으로 나눠 forward 변환한 점이 visible 인 비율 ≥ minVisible 이면 그 차종에 맞는다. 점 분류 순서: 창(window) → body 패널 밖(outside) → 아치/아치 테두리(wheel) → 범퍼(bumper) → 등(light) → visible' },
    classes,
  };
}

// ---------- 런타임 템플릿 (loadTemplate 결과와 같은 꼴) ----------
const runtime = new Map(); // cls → template
/** base: seoul-car loadTemplate() 결과 (stock decal 이미지를 같이 씀). OPEN 이면 base 그대로 */
export function chassisTemplateFor(bodyClass, base) {
  const cls = String(bodyClass ?? 'OPEN').toUpperCase();
  if (cls === 'OPEN' || !CHASSIS_PARTS[cls]) return base;
  let t = runtime.get(cls);
  if (!t || t.stock !== base.stock) {
    const { regions, masks, base: baseImage } = rasterizeChassis(cls);
    const manifest = chassisManifest(cls, regions);
    const protectedRgb = new Uint8Array(W * H * 3);
    const trim = [0x34, 0x34, 0x3c];
    for (let p = 0; p < W * H; p++) if (masks.protected.data[p * 4 + 3]) protectedRgb.set(trim, p * 3);
    t = { manifest, size: MANIFEST.logicalSize, masks, base: baseImage, protectedRgb, stock: base.stock, bodyClass: cls };
    runtime.set(cls, t);
  }
  return t;
}
