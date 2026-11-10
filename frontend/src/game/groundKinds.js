// 땅 그림 픽셀마다 바닥 종류 판정 (world.buildGround)
//  픽셀 1,100만 개를 지도 · 물가 곡선으로 판정하는 게 섬 짓기에서 가장 무거운 계산이라
//  배포 빌드 때 node 로 한 번 구워 두고 (vite.config.js groundBakePlugin) 로딩 때 받아서 씀
//  구운 게 없거나(개발 서버) 지도가 달라졌으면 지금처럼 그 자리에서 계산 → 결과는 같음
import { NX, NZ, HX, HZ } from './mapConst.js';
import { T, ZN } from './seoulMap.js';
import { field, groundMasks, sample, visibleTerrain } from './terrainSurface.js';
import { inYeouidoOutline } from './yeouidoFloor.js';

export const GROUND_P = 8; // 땅 그림 픽셀 수 (1칸)
// 픽셀 값: 아래 4비트 = 종류 번호 (0: 땅이 안 보임 · 물 · 다리 상판) · 16 = 차도 겉면을 막음
export const GROUND_KINDS = ['grass', 'forest', 'sand', 'path', 'plaza', 'plazaDark', 'brickGray', 'city', 'dirt', 'soil'];
export const GROUND_BLOCK = 16;
const CODE = Object.fromEntries(GROUND_KINDS.map((k, i) => [k, i + 1]));
const ORDER = [['soil', 0.5], ['city', 0.5], ['plaza', 0.5], ['path', 0.42], ['sand', 0.5], ['forest', 0.55]];
const MAGIC = 0x31444e47; // 'GND1'
const HEAD = 16;

// 부드러운 바닥 값 (타일마다 0/1 을 이웃과 평균 → 픽셀 사이를 이어 붙여 0.5 에서 자르면 모서리가 둥근 모양)
//  지천(중랑천·안양천·청계천…)·석촌호수: 1~2칸이라 둥글게 다듬으면 땅에 묻혀 버려서, 다듬지 않은 값(stream)으로 따로 파냄
export function groundFields(m) {
  const land = (k) => m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE;
  const masks = groundMasks(m);
  const F = {
    land: masks.land,
    forest: field((k) => land(k) && m.zone[k] === ZN.FOREST && m.tile[k] === T.GRASS, 2),
    sand: field((k) => m.tile[k] === T.SAND),
    // 황토 보행로(T.PATH)와 시멘트 차도(T.ROAD, 강변도로 제외)는 따로 그림
    path: field((k) => m.tile[k] === T.PATH),
    plaza: field((k) => m.tile[k] === T.PLAZA || !!m.plazaFloor?.[k]), // 여의도: 칸은 잔디 · 그림만 보도블록 (yeouidoFloor.js)
    city: field((k) => !!(m.downtown?.[k] || m.downtownFloor?.[k])), // 강남 도심 블록 바닥 (gangnamCity.js · 회색 보도블록 · 블록 안 랜드마크 앞마당도)
    soil: field((k) => m.tile[k] === T.SOIL),
  };
  return { F, stream: masks.stream };
}

// F: buildGround 의 부드러운 바닥 값 (land · forest · sand · path · plaza · city · soil) · roadDeck(섬 x, z): 차도용 작은 다리 상판 위인지
export function classifyGround(m, F, stream, roadDeck) {
  const P = GROUND_P, W = NX * P, H = NZ * P, out = new Uint8Array(W * H);
  const ovs = [m.groundOverride, ...(m.groundOverrides || [])].filter(Boolean).map((o) => ({ kind: o.kind, x0: (o.x0 + HX) * P, x1: (o.x1 + HX) * P, z0: (o.z0 + HZ) * P, z1: (o.z1 + HZ) * P }));
  for (let py = 0; py < H; py++) {
    const fz = (py + 0.5) / P;
    for (let px = 0; px < W; px++) {
      const fx = (px + 0.5) / P, i = py * W + px;
      // 땅이 안 보이는 곳(물·다리 상판)은 차도 겉면도 막음 — 차도용 작은 다리(지천을 건너는 차도 칸)는 차도가 그대로 이어지게 안 막음 (상판은 city.js)
      if (!visibleTerrain(m, F.land, stream, fx - HX, fz - HZ)) { if (!roadDeck(fx - HX, fz - HZ)) out[i] = GROUND_BLOCK; continue; }
      let v = m.viaduct?.[Math.floor(fz) * NX + Math.floor(fx)] ? GROUND_BLOCK : 0; // 한강공원 고가 밑: 다리 도로를 땅에 그리지 않음 (상판은 city.js · 밑은 공원)
      let kind = 'grass';
      for (const [name, thr] of ORDER) if (sample(F[name], fx, fz) > thr) { kind = name; break; }
      for (const ov of ovs) if (px >= ov.x0 && px < ov.x1 && py >= ov.z0 && py < ov.z1) kind = ov.kind(fx - HX, fz - HZ, kind);
      // 여의도 섬 보도블록 (yeouidoFloor.js · 국회의사당 · 63빌딩 앞마당 포함): 반포한강공원과 같은 밝은 회색 벽돌 · 선로 밑 녹지 띠 없이 끝까지
      if (kind === 'plaza' && m.plazaFloor && inYeouidoOutline(fx - HX, fz - HZ)) kind = 'brickGray';
      const c = CODE[kind];
      if (!c) throw new Error(`unknown ground kind ${kind}`);
      out[i] = v | c;
    }
  }
  return out;
}

// 구운 값이 이 지도에서 나온 것인지 (칸 · 구역 · 바닥 덮개 범위로 지문)
export function groundFingerprint(m) {
  let h = 0x811c9dc5;
  const mix = (v) => { h ^= v & 0xff; h = Math.imul(h, 0x01000193); };
  for (const a of [m.tile, m.zone, m.wk, m.bkind, m.viaduct, m.plazaFloor, m.downtown, m.downtownFloor].filter(Boolean)) { for (let i = 0; i < a.length; i++) mix(a[i] ? a[i] : 0); mix(a.length); }
  for (const o of [m.groundOverride, ...(m.groundOverrides || [])].filter(Boolean)) for (const v of [o.x0, o.x1, o.z0, o.z1]) mix(Math.round(v * 8));
  return h >>> 0;
}

// 머리(16바이트: GND1 · 가로 · 세로 · 지문) + 픽셀 값
export function packGround(kinds, fingerprint) {
  const out = new Uint8Array(HEAD + kinds.length), v = new DataView(out.buffer);
  v.setUint32(0, MAGIC, true); v.setUint32(4, NX * GROUND_P, true); v.setUint32(8, NZ * GROUND_P, true); v.setUint32(12, fingerprint, true);
  out.set(kinds, HEAD);
  return out;
}
export function unpackGround(bytes, fingerprint) {
  if (!bytes || bytes.length < HEAD) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), W = NX * GROUND_P, H = NZ * GROUND_P;
  if (v.getUint32(0, true) !== MAGIC || v.getUint32(4, true) !== W || v.getUint32(8, true) !== H || v.getUint32(12, true) !== fingerprint) return null;
  if (bytes.length !== HEAD + W * H) return null;
  return bytes.subarray(HEAD);
}

// 로딩: engine.js 가 섬 짓기 전에 받아 둠 (gzip · 브라우저 DecompressionStream) · 못 받으면 null → 그 자리에서 계산
let baked = null;
export async function preloadGroundBake(url) {
  baked = null;
  if (!url || typeof DecompressionStream === 'undefined' || typeof fetch === 'undefined') return false;
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const raw = new Uint8Array(await res.arrayBuffer());
    // 서버가 gzip 을 벗겨서 줄 수도 있음 (Content-Encoding) → gzip 머리(1f 8b)가 있을 때만 풂
    baked = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
    return true;
  } catch { baked = null; return false; }
}
// 한 번만 씀 (11MB · 섬을 다시 지을 일은 없음)
export function takeGroundBake(m) {
  const b = baked; baked = null;
  return b ? unpackGround(b, groundFingerprint(m)) : null;
}
