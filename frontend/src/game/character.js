import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { batchStaticAvatarMeshes } from './avatarMeshBatch.js';
import { charMat, basic, blobShadow } from './toon.js';
import CATALOG, { ITEMS } from '../data/catalog.js';
import { CUSTOM_ITEMS, UNDERWEAR } from '../data/customization.js';
import { DRESS_PAINTERS, PAINT_Y0, PAINT_Y1 } from './dressPaint.js';
import { GARMENT_PAINTERS, paintBeret } from './garmentPaint.js';

// ============================================================
//  동글서울 캐릭터: 동글동글한 사람·동물 주민
//  단위 "칸": 전체 키 22칸. 실제 크기 = 칸 × s (s = 키 / 22)
//   사람·동물 같은 몸: 2등신 (다리 0~4.4, 몸 4.4~10, 머리 10~21.15) · 머리가 어깨보다 훨씬 넓음
//   사람 얼굴은 머리 앞쪽에 그린 그림, 동물은 입체 눈·코·귀
//         목은 따로 보이지 않고 턱이 목둘레 바로 위에 얹힘
//         머리 관절을 headK 만큼 줄여서 그림 → 머리 안쪽 치수(hc·head3·eyeY)는 옛 값 그대로 씀
//  미니게임 소품은 손(joints.handL/R)과 치수(av.P)를 기준으로 붙임
//
//  look(생김새):
//   type · gender · skin · shirt · pants (처음 고르는 것, 남자=짧은 머리 · 여자=단발)
//   hair · fur                 — 머리·털 색 (미용실)
//   top · bottom · hat · acc   — 옷 (shared/items.json 의 id, 기본: tee · pants · none)
//   onepiece · knit · outer · neckAcc · faceAcc · backAcc — 회원 꾸미기 옷 · 소품 (shared/customization.json · 겹쳐 입기: outfitOf)
//   eyes · mouth · brows · cheek — 얼굴 (옷장 무료는 콩알 눈 · 작은 입 · 발그레 · 눈썹, 나머지 모양은 성형외과 아이템)
//   browItem · eyeItem · noseItem · mouthItem · cheekItem — 성형외과에서 산 눈썹 · 눈 · 코 · 입 · 볼 (shared/customization.json, 장착하면 brows · eyes · nose · mouth · cheek 를 덮음)
//   hairStyle                  — 머리 모양 (미용실, 사람만)
//   print                      — 직접 그린 윗옷 표면 (거래소 디자인 버전 id). 반팔 티 몸통·소매에 그림을 입힘
// ============================================================
export const MODEL_HEIGHT = 22;
export const PART_KEYS = ['head', 'body', 'armL', 'armR', 'legL', 'legR'];

// 몸 치수 (칸). 미니게임이 소품 자리를 잡을 때 av.P 로 읽음
//  hc: 머리 관절에서 머리 중심까지 · head3: 머리 반지름(x, y, z) · eyeY: 머리 관절에서 눈 높이
//  headTop: 실제 머리 꼭대기 높이 (사람은 머리카락까지). 키(height)를 이 높이에 맞춰서 사람·동물 키가 같아 보이게
//  headK: 머리 관절 크기 (머리에 붙는 모자·안경·소품도 같이 줄어듦) · headW: 머리 관절 가로만 더 (옆으로 둥근 머리)
//  bodyK: 몸 관절 세로 배율 (몸통·옷 장식·목을 한꺼번에 짧게) · neck: 몸 관절 안에서 목 높이 (bodyK 곱하기 전)
//  elbow: 어깨 관절에서 팔꿈치까지 · knee: 엉덩이 관절에서 무릎까지 (hand 는 팔 전체 길이 그대로)
//  사람·동물이 같은 몸 (종 모양 몸통·A자 팔·장갑 손·짧은 다리·신발)을 쓰고 머리만 다름
const BODY = {
  leg: [1.1, 4.4], body: 4.4, arm: [2.0, 9.15], hand: -4.3, neck: 7, bodyK: 0.88, elbow: -2.05, knee: -2.15,
  bodyY: [4.4, 10.1], bodyW: 2.8, bodyD: 2.3, headTop: 21.15,
};
export const PROP = {
  // 머리카락까지 21.15 가 되게 head = 21.15 - (hc + 머리 반지름 + 머리숱 1.33) × headK
  human: { ...BODY, head: 9.94, headK: 0.86, headW: 1.06, hc: 5.9, head3: [5.6, 5.8, 5.4], eyeY: 5.15 },
  // 사람 머리(머리숱 포함)와 비슷한 크기: 턱이 사람과 같은 높이(10.0)에 오고 정수리가 19.9 쯤 (귀는 그 위로)
  animal: { ...BODY, head: 9.98, headK: 1.0, headW: 1.04, hc: 5, head3: [5.2, 4.95, 4.95], eyeY: 5.35 },
};
// 사람 몸에 옛 옷 장식을 줄여 입힘 (옛 원통 몸 기준으로 만든 옷 코드를 그대로 씀)
const BODY_FIT = { pos: [0, 0.16, 0], scale: [0.625, 0.87, 0.59] };

export const GENDERS = [{ id: 'm', name: '남자' }, { id: 'f', name: '여자' }];
export const baseHair = (gender) => (gender === 'f' ? 'bob' : 'short');

export const TYPES = [
  { id: 'human', label: '사람' }, { id: 'bunny', label: '토끼' }, { id: 'cat', label: '고양이' }, { id: 'bear', label: '곰' },
  { id: 'dog', label: '강아지' }, { id: 'squirrel', label: '다람쥐' }, { id: 'sheep', label: '양' }, { id: 'deer', label: '사슴' },
];
export const SKIN_TONES = ['#ffdcbf', '#f6cba6', '#e8b48a', '#d9a273'];
export const HAIR_COLORS = CATALOG.hairColors.slice(0, 6);
export const FUR_COLORS = CATALOG.furColors.slice(0, 6);
export const CLOTH_COLORS = ['#7bc8f6', '#ff8fa3', '#ffd166', '#7fcb98', '#c3a6ff', '#ffffff', '#ff9f43', '#4a6fa5'];

export function defaultLook() {
  return {
    type: 'human', gender: 'm', skin: '#ffdcbf', hair: '#6b4226', fur: '#ffffff', shirt: '#ffffff', pants: '#4a6fa5', ribbon: '#ff8fa3',
    top: 'tee', bottom: 'pants', belt: 'none', onepiece: 'none', knit: 'none', outer: 'none', neckAcc: 'none', hat: 'none', acc: 'none', faceAcc: 'none', faceDeco: 'none', backAcc: 'none', handAcc: 'none', hairItem: 'none', browItem: 'none', eyeItem: 'none', noseItem: 'none', mouthItem: 'none', cheekItem: 'none', eyes: 'dot', nose: 'base', mouth: 'small', brows: 'none', cheek: 'blush', hairStyle: 'short',
  };
}
export function validLook(l) { return !!l && typeof l === 'object' && TYPES.some((t) => t.id === l.type) && typeof l.shirt === 'string'; }

// 예전 저장(hat: true/false)도 읽을 수 있게 맞춰 줌
export function normalizeLook(l) {
  const d = defaultLook(), o = { ...d, ...l };
  if (typeof o.hat !== 'string') o.hat = l?.hat ? 'straw' : 'none';
  if (o.type !== 'human' && l?.hat === undefined) o.hat = 'none';
  return o;
}

// 미니게임 속 사람들 (팀원·상대·관중)
const ACC = { bunny: '#ffd6e0', cat: '#ffffff', bear: '#e6c8a0', dog: '#9a6a43', squirrel: '#f6e2c4', sheep: '#ffffff', deer: '#f6e6cf' };
// 주둥이가 있는 동물 · NPC 는 주둥이 · 입술 대신 ":)" 미소 한 줄 (mouth: 'smile', 옷장 입 목록에 없는 NPC 전용 값)
const MUZZLE_TYPES = new Set(['squirrel', 'bear', 'dog', 'deer']);
export function npcLook({ shirt = '#f7f3ea', pants = '#3a3f4a', hair = '#3b2416', shoe = '#7a5a43', skin = '#f2c29b', number = null, type = 'human', fur, accent, hairStyle = 'short' } = {}) {
  return { type, shirt, pants, hair, shoe, skin, number, fur: fur || skin, accent: accent || ACC[type] || '#ffffff', hat: 'none', hairStyle, ...(MUZZLE_TYPES.has(type) && { mouth: 'smile' }) };
}

// 옷 · 소품 아이템: 꾸미기 상점(shared/customization.json) → 없으면 기본 상점(shared/items.json)
//  피팅룸 속옷 차림 (UNDERWEAR · 미리보기 전용 · 상점에 없음)
const wearItem = (id) => CUSTOM_ITEMS[id] || UNDERWEAR[id] || ITEMS[id];
// 아이템 id → { style, colors } · 레이싱 NPC (racing/center/islandNpcs): 같은 옷 · 모자에 사람마다 색만 바꿈 (look.topColors · hatColors, 없으면 원래 색)
function wear(slot, id, look) {
  const it = id && id !== 'none' ? wearItem(id) : null;
  if (!it) return null;
  const tint = look[`${slot}Colors`];
  return Array.isArray(tint) && tint.length ? { ...it, colors: tint } : it;
}
// 옷 부위 · 겹치는 순서 (안 → 밖): 몸 → 하의 → 상의 → 목 소품 → 멜빵 가슴판 · 끈 → 니트 → 아우터 → 등 소품 · 한벌옷은 상의 · 하의 자리를 한꺼번에 차지
//  아이템 부위 = customization.json 의 slot · 손님 상점 옷(items.json, top/bottom)은 모양으로 (원피스 · 슈트 = 한벌옷, 멜빵 = 하의, 재킷 = 아우터)
export const WEAR_KEYS = ['top', 'bottom', 'belt', 'onepiece', 'knit', 'outer', 'neckAcc', 'stocking', 'socks', 'shoes', 'bag', 'handAcc'];
const STYLE_SLOT = { dress: 'onepiece', overalls: 'bottom', racesuit: 'onepiece', jacket: 'outer' };
const slotOf = (it) => (WEAR_KEYS.includes(it.slot) ? it.slot : STYLE_SLOT[it.style] || it.kind);
// look → 부위마다 입은 옷 { top, bottom, belt, onepiece, knit, outer, neck, stocking, socks, shoes, bag, handAcc, costume } (없으면 null)
//  벨트는 하의 허리에 차므로 한벌옷 · 코스튬 · 청멜빵(가슴판이 허리를 덮음)을 입으면 없음 (장착은 그대로 · 그리지만 않음)
//  전신 코스튬(아이템 costume)을 입으면 니트 · 아우터 · 양말 · 신발은 없고, 스타킹 · 목 소품 · 가방은 코스튬 속이라 그리지 않음
//  한벌옷이 없으면 상의 = 기본 티셔츠(처음 고른 색), 하의 = 기본 청바지(처음 고른 바지 색) · 한벌옷이 있으면 상의 · 하의는 없음
//  옛 저장처럼 top 에 원피스 · 재킷이 들어 있어도 제 부위로 감 (같은 부위에 둘이면 제 자리 키에 있던 것)
export function outfitOf(look) {
  const L = {};
  for (const key of WEAR_KEYS) {
    const it = wear(key, look[key], look), slot = it && slotOf(it);
    if (!slot || !WEAR_KEYS.includes(slot) || (L[slot] && slot !== key)) continue;
    L[slot] = it;
  }
  if (L.onepiece) L.top = L.bottom = null;
  else {
    // 수영 반바지에 기본 티 (= 상의 안 입음) 면 수영복 차림: 남자 캐릭터는 맨 상체 · 여자 캐릭터는 브라탑
    if (L.bottom?.style === 'swimtrunks' && (look.gender === 'm' || look.gender === 'f') && (!L.top || look.top === 'tee')) L.top = look.gender === 'f' ? UNDERWEAR.underwear_bratop : UNDERWEAR.underwear_bare;
    L.top ||= { style: 'tee', colors: [look.shirt] };
    L.bottom ||= { style: 'pants', colors: [look.pants || look.fur] };
  }
  const costume = !!L.onepiece?.costume, off = (k) => (costume ? null : L[k] || null);
  const belt = !L.onepiece && L.bottom?.style !== 'overalls' ? L.belt || null : null;
  return { top: L.top || null, bottom: L.bottom || null, belt, onepiece: L.onepiece || null, knit: off('knit'), outer: off('outer'), neck: off('neckAcc'),
    stocking: off('stocking'), socks: off('socks'), shoes: off('shoes'), bag: off('bag'), handAcc: off('handAcc'), costume };
}
// 어깨가 드러나는 윗옷 (맨살 몸통 위에 따로 입힘 · 팔은 맨살): 민소매 · 홀터넥 · 캐미솔 · 전신 코스튬
// 책상 위에 손 얹기 (deskPose): 위팔을 앞으로 · 안으로 모으기 · 팔꿈치 굽힘 · 아래팔 안으로
const DESK_ARM = -1.0, DESK_ARM_IN = 0.1, DESK_ELBOW = 0.5, DESK_ELBOW_IN = 0.15;
// 자리 비움 졸기 (dozePose): 바닥에 앉은 다리 [관절, 축, 각도] · 몸통 앞으로 숙임 (dozeDrop 이 이 자세로 앉을 높이를 잼)
const DOZE_LEGS = (J) => [[J.legL, 'x', -1.6], [J.legR, 'x', -1.6], [J.legL, 'z', -0.12], [J.legR, 'z', 0.12], ...(J.kneeL ? [[J.kneeL, 'x', 0.06], [J.kneeR, 'x', 0.02]] : [])];
const DOZE_LEAN = 0.16;
const BARE_TOPS = new Set(['tank', 'halterzip', 'halterstripe', 'cami', 'shrimp', 'tubetop', 'stripecami', 'bratop', 'bare']);
// 치마 원피스 (다리는 맨다리 · 그 밖의 한벌옷은 바지 다리): 기본 원피스 · 엔젤 러플 원피스
// 동화풍 원피스는 STORY_DRESS 의 모양 이름 전부 (치마 · 퍼프 소매)
const STORY_STYLES = ['princessdress', 'dirndl', 'pinafore', 'snowdress', 'dotdress', 'stripedress', 'alinedress'];
const DRESSES = new Set(['dress', 'angeldress', ...STORY_STYLES]);
// 퍼프 소매 원피스 (어깨에서 둥글게 부푼 짧은 소매 · 오므린 소맷단)
const PUFF_DRESSES = new Set(['angeldress', ...STORY_STYLES]);
// 몸통이 맨살인 윗옷 (윗옷은 맨살 위에 따로 입힘): 민소매들 + 배가 드러나는 크롭 티 · V넥 베이비돌 (팔은 소매)
const SKIN_TORSO = new Set([...BARE_TOPS, 'croptee', 'babydoll', 'cropdress']);
// 배꼽 위 크롭 기장 (몸 관절 기준 밑단 높이): 그 아래 배 · 하의 허리 · 벨트가 보임
//  피팅룸 속옷 차림: 브라탑은 가슴 아래까지 · 맨 상체(bare)는 윗옷이 없어 하의 허리 밴드만 보임
const CROP_HEM = { croptee: 2.35, tubetop: 2.4, bratop: 3.05, bare: 6 };
// 베이비돌 블라우스 · 퍼프 원피스: 가슴 아래 절개선 높이 · 원피스 미니 기장 밑단
const BABYDOLL_SEAM = 3.35, PUFF_HEM = -1.35;
// 하의 허리 윗선 (몸 관절 기준): 크롭 상의 아래로 보이는 허리 밴드 · 벨트 자리 (로우라이즈는 골반에 걸침)
const riseOf = (b) => (b?.lowrise ? 0.42 : b?.style === 'pleatskirt' ? 0.82 : 0.95);
// 긴소매 윗옷 · 민소매 윗옷 · 머리를 덮는 모자 (모자 속에 번 · 곱슬 윗부분 · 핀을 숨김)
const LONG_SLEEVE = new Set(['untuckshirt', 'cableknit', 'hoodie', 'jacket', 'stripe', 'racesuit', 'shirt', 'pockethood', 'overshirt', 'henley', 'gingham', 'croptee', 'ribbonblouse', 'alinedress']);
// 후드 · 깃 있는 셔츠 (니트를 입으면 깃을 니트 목선 밖으로 · 넥타이가 깃에 매임)
const HOODS = new Set(['hoodie', 'pockethood']);
const COLLARED = new Set(['untuckshirt', 'shirt', 'overshirt', 'gingham', 'ribbonblouse']);
// 오버핏 상의 · 니트 몸판 겉 반지름 배율 (아우터는 속옷 둘레보다 크게 부풀려 입힘)
const OVER_K = 1.08, KNIT_K = 1.13;
// 상의 · 니트 · 아우터 기장 (몸 관절 기준 아랫단 높이 · 아이템 len, 없으면 기본 몸통 아랫단)
const topHem = (it) => it?.len ?? -0.12;
// 목까지 지퍼를 잠근 아우터 (숏패딩 · 크롭 집업 · 싸피 후드): 목 소품은 그 속에 가려져 그리지 않음 (깃 사이로 비치지 않게)
const CLOSED_NECK = new Set(['puffer', 'zipcrop', 'ssafyhood', 'raincoat']);
// 머리 전체를 감싸는 탈 · 털 후드: 양갈래도 모자 속으로 (그리지 않음)
const FULL_HOODS = new Set(['fishhood', 'ramhood', 'bearfurhood']);
const COVER_HATS = new Set(['propcap', 'fishhood', 'ramhood', 'bearfurhood', 'bandana', 'earflapknit', 'knitbeanie', 'cap', 'beanie', 'helmet', 'straw', 'boater', 'beret', 'catbeanie', 'stripecat', 'bunnybeanie', 'bearbeanie', 'bearhood']);

// ---------- 공용 지오메트리 ----------
const GC = {};
const sph = (w = 16, h = 12) => (GC[`s${w}`] ||= new THREE.SphereGeometry(1, w, h));
const cyl = (t, b, seg = 12) => (GC[`c${t}_${b}_${seg}`] ||= new THREE.CylinderGeometry(t, b, 1, seg));
const cone = (seg = 10) => (GC[`k${seg}`] ||= new THREE.ConeGeometry(1, 1, seg));
const halfSph = () => (GC.half ||= new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2));
// 볼캡 크라운 한 쪽 (6쪽 중 i번째 · 반구를 60° 씩) — 0번은 정면 이음선 바로 왼쪽(-x) · 프로펠러 캡 패널 색을 쪽마다 다르게
const capPanel = (i) => (GC[`capPanel${i}`] ||= new THREE.SphereGeometry(1, 6, 10, Math.PI / 6 + (i * Math.PI) / 3, Math.PI / 3, 0, Math.PI / 2));
const torus = (arc = Math.PI * 2, tube = 0.22) => (GC[`t${arc.toFixed(2)}_${tube}`] ||= new THREE.TorusGeometry(1, tube, 8, 20, arc));
const box = () => (GC.box ||= new THREE.BoxGeometry(1, 1, 1));
const blushM = () => (GC.blush ||= basic({ color: '#ff8fa3', transparent: true, opacity: 0.55 }));
// 직접 그린 윗옷: 몸통과 소매를 한 바퀴 덮는 얇은 껍질 + 그림 (그림을 받기 전엔 안 보임)
//  다른 주민 생김새로도 오는 값이라 id 모양만 받고, 주소는 여기서 만듦 (볼 권한이 없으면 그냥 안 보임)
const PRINT_ID = /^[0-9a-f-]{36}$/i;
const printCache = new Map();
function printedMaterial(map) {
  return charMat({ map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
}
function printMats(id) {
  if (!printCache.has(id)) {
    printCache.set(id, new Promise((resolve) => {
      new THREE.TextureLoader().load(`${import.meta.env?.VITE_API_BASE || ''}/api/v1/appearance/design-versions/${id}/preview`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        // 몸통은 전체 그림을 한 바퀴 사용한다. 소매에는 같은 그림을 반복하지 않고
        // 좌우 가장자리 1/4씩을 사용해 몸통 옆면의 색·무늬가 자연스럽게 이어지게 한다.
        const sleeveMap = (offset) => {
          const map = t.clone(); map.repeat.set(0.25, 1); map.offset.set(offset, 0); map.needsUpdate = true; return map;
        };
        resolve({ torso: printedMaterial(t), armL: printedMaterial(sleeveMap(0)), armR: printedMaterial(sleeveMap(0.75)) });
      }, undefined, () => { printCache.delete(id); resolve(null); });
    }));
  }
  return printCache.get(id);
}

function topSurfaceMats(source) {
  const finish = (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    const sleeve = (offset) => {
      const map = texture.clone(); map.repeat.set(0.25, 1); map.offset.set(offset, 0); map.needsUpdate = true; return map;
    };
    return { torso: printedMaterial(texture), armL: printedMaterial(sleeve(0)), armR: printedMaterial(sleeve(0.75)) };
  };
  if (source && typeof source.getContext === 'function') return Promise.resolve(finish(new THREE.CanvasTexture(source)));
  return new Promise((resolve) => new THREE.TextureLoader().load(source, (texture) => resolve(finish(texture)), undefined, () => resolve(null)));
}

const DRAWN_HAIR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const drawnHairCache = new Map();
const drawnHairGeo = () => (GC.drawnHair ||= (() => {
  const nx = 28, ny = 20, pos = [], uv = [], idx = [];
  for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
    const u = x / nx, v = y / ny, px = (u - 0.5) * 13.4, py = -4.2 + v * 11.5;
    const q = Math.max(0.04, 1 - (px / 6.1) ** 2 - ((py - 0.6) / 6.4) ** 2);
    pos.push(px, py, 5.48 * Math.sqrt(q) + 0.2); uv.push(u, v);
  }
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const a = y * (nx + 1) + x, b = a + nx + 1; idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
})());
function drawnHairMaterial(source) {
  if (!drawnHairCache.has(source)) drawnHairCache.set(source, new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
        const white = Math.min(r, g, b), spread = Math.max(r, g, b) - white;
        pixels.data[i + 3] = white > 238 && spread < 18 ? 0 : Math.max(40, pixels.data[i + 3]);
      }
      context.putImageData(pixels, 0, 0);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      resolve(charMat({ map: texture, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    };
    image.onerror = () => { drawnHairCache.delete(source); resolve(null); };
    image.src = source;
  }));
  return drawnHairCache.get(source);
}

// ---------- 사람 몸: 매끈한 회전체 (동숲 느낌) ----------
//  [반지름, 높이] 칸 단위 점을 아래→위로 부드럽게 이어 돌림. 앞뒤는 메시 scale.z 로 납작하게
const spline = (pts) => new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y)));
const lathe = (key, pts, seg = 24, n = 40) => (GC[`l_${key}`] ||= new THREE.LatheGeometry(spline(pts).getSpacedPoints(n), seg));
// 사람 회전체: 점·둘레를 줄여 삼각형을 아낌 (주민 모두가 씀) · 줄무늬는 높이 STRIPE_H 칸마다 8줄 → 몸통·소매가 같은 굵기로 가로로 감김
const STRIPE_H = 9.6;
const stripeUV = (g, h = STRIPE_H) => { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, p.getY(i) / h); return g; };
const hlathe = (key, pts, seg = 16, n = 18) => (GC[`h_${key}`] ||= stripeUV(new THREE.LatheGeometry(spline(pts).getSpacedPoints(n), seg)));
// 위팔·아래팔 길이만 늘인 모양 (관절 위로 올라간 둥근 끝은 그대로)
const stretch = (pts, k) => pts.map(([r, y]) => [r, y < 0 ? y * k : y]);
const BODY_DEPTH = 0.84; // 몸통 앞뒤 / 좌우
// 몸통 (몸 관절 기준): 거의 곧은 셔츠 → 목에서 비스듬히 흘러내리는 어깨 → 목 아래에서 끝나는 라운드넥
//  아랫단을 좁게 둬서 팔이 몸 옆에 붙어 내려와도 손이 몸통에 묻히지 않음
//  아래로 살짝 퍼지는 종 모양 (아랫단이 가슴보다 넓음)
const TORSO = [[0, -0.12], [2.42, -0.1], [2.74, 0.08], [2.74, 0.5], [2.56, 1.6], [2.34, 3.2], [2.26, 4.5], [2.14, 5.3], [1.88, 6.0], [1.65, 6.28], [1.52, 6.36]];
// 라운드넥 위로 보이는 목 아래 살 (셔츠 끝단 안쪽에서 시작해 목으로 이어짐)
const NECK_BASE = [[1.58, 6.2], [1.4, 6.58], [1.02, 6.98], [0.8, 7.3], [0, 7.42]];
const NECKLINE_Y = 6.36;
// 어깨 높이에서는 앞뒤를 조금 더 납작하게
const torsoDepth = (y) => BODY_DEPTH - 0.08 * Math.exp(-(((y - 5.8) / 0.8) ** 2));
// 어깨 높이에서 옆구리 쪽만 부드럽게 넓힘 → 몸통 한 덩어리가 소매 윗부분을 덮어 어깨가 됨
const shoulderW = (y) => 0.22 * Math.exp(-(((y - 5.5) / 0.9) ** 2));
function shapeTorso(g, points = 0, seg = 0) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    const side = r > 1e-6 ? Math.abs(x) / r : 0;
    p.setX(i, x * (1 + shoulderW(y) * side ** 3)); p.setZ(i, z * torsoDepth(y));
  }
  g.computeVertexNormals();
  // 한 바퀴 도는 회전체는 이음매(뒤쪽) 양쪽 법선을 평균해서 줄이 안 보이게
  if (seg) {
    const n = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let j = 0; j < points; j++) {
      const a = j, b = seg * points + j;
      v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}
// 몸 관절이 세로로 bodyK 만큼 줄어드니 줄무늬는 그만큼 굵게 감아서 소매와 같은 굵기로 보이게
const ring = (key, pts, n, seg = 28) => (GC[key] ||= stripeUV(shapeTorso(new THREE.LatheGeometry(spline(pts).getSpacedPoints(n), seg, Math.PI), n + 1, seg), STRIPE_H * PROP.human.bodyK));
const torsoGeo = () => ring('torsoH', TORSO, 32);
const neckBaseGeo = () => ring('neckH', NECK_BASE, 10, 20);
// 몸통 겉면 (몸 관절 기준): 높이 y 의 반지름 → 앞판·주머니·끈·단추를 겉면에 딱 붙임
let torsoR = null;
function torsoRadius(y) {
  torsoR ||= spline(TORSO).getSpacedPoints(240).filter((p) => p.y > 0.05);
  const i = torsoR.findIndex((p) => p.y >= y);
  if (i <= 0) return torsoR[i < 0 ? torsoR.length - 1 : 0].x;
  const a = torsoR[i - 1], b = torsoR[i];
  return a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y));
}
// 몸통 둘레 각도 phi(0 = 정면, + = 오른쪽) · 높이 y 의 겉면 점 (k = 반지름 배율, 1 보다 크면 살짝 띄움)
function torsoPoint(phi, y, k = 1, out = new THREE.Vector3()) {
  const r = torsoRadius(y) * k, side = Math.abs(Math.sin(phi));
  return out.set(r * Math.sin(phi) * (1 + shoulderW(y) * side ** 3), y, r * Math.cos(phi) * torsoDepth(y));
}
// 몸통 겉면을 덮는 조각: 높이 y0~y1, 그 높이에서 [phi0, phi1] = span(v) (v: 0 아래 ~ 1 위) · k 는 숫자나 k(v)
function torsoPatch(key, y0, y1, span, k, ny = 14, nu = 6) {
  return (GC[`tp_${key}`] ||= (() => {
    const pos = [], uv = [], idx = [], q = new THREE.Vector3();
    for (let i = 0; i <= ny; i++) {
      const v = i / ny, y = y0 + (y1 - y0) * v, [a0, a1] = span(v);
      for (let j = 0; j <= nu; j++) { torsoPoint(a0 + (a1 - a0) * (j / nu), y, typeof k === 'function' ? k(v) : k, q); pos.push(q.x, q.y, q.z); uv.push(j / nu, v); }
    }
    for (let i = 0; i < ny; i++) for (let j = 0; j < nu; j++) {
      const a = i * (nu + 1) + j, c = a + nu + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
const shade = (c, l = -0.06) => `#${new THREE.Color(c).offsetHSL(0, 0, l).getHexString()}`;
// 몸통을 감싸는 옷 (몸 관절 기준, 칸): 둘레 각도 phi(0 정면) 마다 아랫단 y0 ~ 윗단 y1 · 정면 트임 반각 gap(v) · 반지름 배율 k(v, u, phi)
//  y0 · y1 은 숫자나 phi 의 함수 (민소매 목 · 진동 둘레처럼 윗단이 둘레 따라 바뀜) · v: 0 아랫단 ~ 1 윗단 · u: 둘레 0~1 · uv = (u, v)
//  앞이 트인 옷은 gap 만큼 정면을 비우고 등 쪽으로 한 바퀴 · 겉면은 바깥을 봄 (안쪽은 wrapIn 으로 따로)
function wrapGeo(key, { y0, y1, gap = () => 0, k = () => 1, ny = 18, nu = 56 }) {
  return (GC[`wr_${key}`] ||= (() => {
    const pos = [], uv = [], idx = [], q = new THREE.Vector3(), at = (f, phi) => (typeof f === 'function' ? f(phi) : f);
    for (let i = 0; i <= ny; i++) {
      const v = i / ny, g = gap(v);
      for (let j = 0; j <= nu; j++) {
        const u = j / nu, phi = g + (TAU - 2 * g) * u, a = Math.atan2(Math.sin(phi), Math.cos(phi)), lo = at(y0, a), hi = at(y1, a);
        torsoPoint(phi, lo + (hi - lo) * v, k(v, u, a), q); pos.push(q.x, q.y, q.z); uv.push(u, v);
      }
    }
    for (let i = 0; i < ny; i++) for (let j = 0; j < nu; j++) {
      const a = i * (nu + 1) + j, c = a + nu + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 골지(세로 결) · 가로 줄무늬 무늬 (u 둘레 · v 높이 기준)
const texCache = new Map();
function canvasMat(key, w, h, draw, repeat = [1, 1]) {
  if (!texCache.has(key)) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
    texCache.set(key, charMat({ map: t }));
  }
  return texCache.get(key);
}
// ---------- 머리결 그림 (그림 입히기) ----------
//  머리카락 껍질 uv: 가로 = 머리 둘레 (0.25 가 정면) · 세로 = 위(정수리) → 아래(머리끝)
//  머리색 c 를 바탕으로 정수리에서 아래로 빗어 내린 결(골 · 결 사이 밝은 줄) + 윗머리를 두르는 윤기 띠 + 머리끝 그늘
//  wave: 결이 아래로 갈수록 물결침 (웨이브 머리) · 구 · 원뿔 (땋은 마디 · 술) 에 입히면 결이 양 끝으로 모임
//  머리색을 바꿔도 그 색 바탕으로 다시 그림 (색마다 한 장씩 만들어 둠)
const hairStrandMat = (c, wave = 0) => canvasMat(`hairStrand${c}_${wave}`, 512, 256, (g, W, H) => {
  g.fillStyle = c; g.fillRect(0, 0, W, H);
  const edge = g.createLinearGradient(0, H * 0.7, 0, H); edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, shade(c, -0.1) + 'aa');
  g.fillStyle = edge; g.fillRect(0, H * 0.7, W, H * 0.3);
  const sheen = g.createLinearGradient(0, H * 0.2, 0, H * 0.48);
  sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0.32)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sheen; g.fillRect(0, H * 0.2, W, H * 0.28);
  const N = 56, dark = shade(c, -0.1), light = shade(c, 0.07);
  // 결 하나: 위에서 아래로 내려가며 살짝 흔들리고 (wave 면 아래쪽이 크게 물결침)
  const strand = (x0, y0, y1) => {
    g.beginPath();
    for (let k = 0; k <= 24; k++) {
      const t = k / 24, y = y0 + (y1 - y0) * t;
      const dx = Math.sin(x0 * 0.07 + t * 3) * 2.5 + wave * 9 * Math.sin(t * Math.PI * 5) * t;
      k ? g.lineTo(x0 + dx, y) : g.moveTo(x0 + dx, y);
    }
    g.stroke();
  };
  for (let i = 0; i < N; i++) {
    const x = (i / N) * W;
    g.strokeStyle = dark; g.lineWidth = 2.2; g.globalAlpha = 0.75; strand(x, 0, H);
    g.strokeStyle = light; g.lineWidth = 1.4; g.globalAlpha = 0.6; strand(x + W / N / 2, H * 0.05, H * 0.92);
  }
  g.globalAlpha = 1;
});
//  바가지 단발: 가발처럼 매끈한 세로 결 + 정수리 ~ 앞머리 윗단을 두르는 넓은 광택 띠(가운데 가장 밝은 결) + 옆머리 바깥 얇은 광택 세 줄 + 안으로 말린 머리끝 그늘
//  광택 · 그늘은 머리색 밝기만 바꿔서 (검정 #1c1c21 → 광택 #5a5d6b 쯤 · 가장 밝은 결 #8c90a0 쯤 · 그늘 #0d0d10 쯤)
//  line: 그 머리 모양의 머리선 · 세로 uv 는 머리선까지의 비율이라 광택 띠가 둘레 어디서나 같은 높이(정수리에서 0.27π)에 오도록 줄마다 위치를 옮김
const glossStrandMat = (c, line) => canvasMat(`glossStrand${c}`, 512, 256, (g, W, H) => {
  g.fillStyle = c; g.fillRect(0, 0, W, H);
  const dark = shade(c, -0.04), light = shade(c, 0.03), gloss = shade(c, 0.25), hi = shade(c, 0.42);
  const strand = (x, y0, y1) => { g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + Math.sin(x * 0.11) * 3, (y0 + y1) / 2, x + Math.sin(x * 0.07) * 2, y1); g.stroke(); };
  for (let i = 0; i < 96; i++) {
    const x = (i / 96) * W;
    g.strokeStyle = dark; g.lineWidth = 1.4; g.globalAlpha = 0.35; strand(x, 0, H);
    g.strokeStyle = light; g.lineWidth = 1; g.globalAlpha = 0.25; strand(x + W / 192, H * 0.04, H * 0.9);
  }
  const bandAt = (x) => { let a = (x / W) * PI * 2 - PI / 2; a = Math.atan2(Math.sin(a), Math.cos(a)); return Math.min(0.6, (0.27 * PI) / line(a)); };
  // 넓은 광택 띠 (세로 줄 하나씩)
  for (let x = 0; x < W; x += 2) {
    const v = bandAt(x), band = g.createLinearGradient(0, H * (v - 0.2), 0, H * (v + 0.2));
    band.addColorStop(0, gloss + '00'); band.addColorStop(0.5, gloss + 'bb'); band.addColorStop(1, gloss + '00');
    g.globalAlpha = 1; g.fillStyle = band; g.fillRect(x, H * (v - 0.2), 2, H * 0.4);
  }
  // 띠 가운데 가장 밝은 결: 길이 · 밝기가 조금씩 다른 세로 결이 모여 반짝임
  g.strokeStyle = hi; g.lineCap = 'round';
  for (let i = 0; i < 140; i++) {
    const x = (i / 140) * W, v = bandAt(x), len = 0.06 + 0.05 * Math.abs(Math.sin(i * 2.3));
    g.lineWidth = 1.2 + Math.abs(Math.sin(i * 1.7)); g.globalAlpha = 0.3 + 0.35 * Math.abs(Math.sin(i * 0.9));
    strand(x, H * (v - len / 2), H * (v + len / 2));
  }
  // 옆머리 바깥 (둘레 0 · 0.5 가 양옆) 얇은 광택 세 줄
  g.strokeStyle = gloss;
  for (const u of [0, 0.5, 1]) for (const [d, a] of [[-0.035, 0.35], [0, 0.5], [0.03, 0.3]]) {
    g.lineWidth = 1.6; g.globalAlpha = a; strand((u + d) * W, H * 0.5, H * 0.84);
  }
  g.globalAlpha = 1;
  const edge = g.createLinearGradient(0, H * 0.72, 0, H);
  edge.addColorStop(0, dark + '00'); edge.addColorStop(1, shade(c, -0.1) + 'ee');
  g.fillStyle = edge; g.fillRect(0, H * 0.72, W, H * 0.28);
});
//  포마드 가르마: 가르마(POMADE_PART)에서 반대쪽으로 비스듬히 넘겨 빗은 결 + 가르마 쪽은 귀 쪽으로 짧게 내려 빗은 결 · 뒤는 아래로
//  또렷한 가르마 선 (가장 어두운 그늘) + 넘긴 윗머리 곡선을 따라 길쭉한 광택 띠 세 줄 (밝은 띠 가운데 더 밝은 결) · 머리끝 그늘
//  그늘 · 광택은 머리색 밝기만 바꿔서 (검정 #1e1c1e → 그늘 #0e0c0e 쯤 · 하이라이트 #4a4448 쯤 · 광택 #6a6468 쯤)
const POMADE_PART = -0.62; // 가르마 둘레 각도: 보는 사람 기준 왼쪽 (캐릭터 오른쪽) 눈썹 끝 위
const pomadeStrandMat = (c) => canvasMat(`pomadeStrand${c}`, 512, 256, (g, W, H) => {
  g.fillStyle = c; g.fillRect(0, 0, W, H);
  const dark = shade(c, -0.06), light = shade(c, 0.07), hi = shade(c, 0.16), gloss = shade(c, 0.29);
  const up = (((POMADE_PART + PI / 2) / TAU) % 1 + 1) % 1; // 가르마의 가로 uv (0.25 가 정면)
  // 한 획을 둘레 이음매 양쪽에 같이 그림 (u 는 0~1 밖으로 나가도 됨)
  const curve = (u0, v0, u1, v1, bend) => {
    for (const o of [-1, 0, 1]) {
      g.beginPath(); g.moveTo((u0 + o) * W, v0 * H);
      g.quadraticCurveTo(((u0 + u1) / 2 + o) * W, ((v0 + v1) / 2 - bend) * H, (u1 + o) * W, v1 * H); g.stroke();
    }
  };
  g.lineCap = 'round';
  // 뒤 · 옆: 아래로 빗은 결 (넘긴 쪽 끝에서 가르마 쪽 옆머리까지)
  for (let i = 0; i < 70; i++) {
    const u = up + 0.42 + (i / 70) * 0.44;
    g.strokeStyle = dark; g.lineWidth = 1.6; g.globalAlpha = 0.45; curve(u, 0, u + 0.02, 1, 0);
    g.strokeStyle = light; g.lineWidth = 1; g.globalAlpha = 0.35; curve(u + 0.006, 0.05, u + 0.026, 0.92, 0);
  }
  // 넘긴 쪽: 가르마에서 반대쪽 옆 · 뒤로 비스듬히 내려가며 넘긴 결
  for (let i = 0; i < 64; i++) {
    const v0 = 0.04 + (i / 64) * 0.96, u0 = up + 0.004;
    g.strokeStyle = dark; g.lineWidth = 1.8; g.globalAlpha = 0.5; curve(u0, v0, u0 + 0.52, Math.min(1.05, v0 + 0.32), 0.06);
    g.strokeStyle = light; g.lineWidth = 1.1; g.globalAlpha = 0.4; curve(u0, v0 + 0.008, u0 + 0.5, Math.min(1.05, v0 + 0.33), 0.06);
  }
  // 가르마 쪽: 귀 쪽으로 짧게 내려 빗은 결
  for (let i = 0; i < 24; i++) {
    const v0 = 0.25 + (i / 24) * 0.75;
    g.strokeStyle = dark; g.lineWidth = 1.6; g.globalAlpha = 0.5; curve(up - 0.004, v0, up - 0.14, Math.min(1.05, v0 + 0.45), -0.02);
  }
  // 광택 띠: 넘긴 윗머리 곡선을 따라 길쭉하게 (넓고 흐린 하이라이트 → 가운데 가는 광택)
  for (const [v, w] of [[0.28, 1], [0.4, 0.85], [0.52, 0.7]]) {
    g.strokeStyle = hi; g.lineWidth = 12 * w; g.globalAlpha = 0.26; curve(up + 0.04, v, up + 0.3, v + 0.16, 0);
    g.strokeStyle = gloss; g.lineWidth = 4 * w; g.globalAlpha = 0.45; curve(up + 0.06, v, up + 0.26, v + 0.13, 0);
  }
  g.strokeStyle = hi; g.lineWidth = 9; g.globalAlpha = 0.28; curve(up - 0.02, 0.45, up - 0.1, 0.8, -0.01); // 가르마 쪽 짧은 광택
  // 가르마 선
  g.globalAlpha = 1; g.strokeStyle = dark; g.lineWidth = 3.5; curve(up, 0.24, up, 1.02, 0);
  g.strokeStyle = shade(c, -0.09); g.lineWidth = 1.6; curve(up, 0.26, up, 1.02, 0);
  const edge = g.createLinearGradient(0, H * 0.75, 0, H);
  edge.addColorStop(0, dark + '00'); edge.addColorStop(1, dark + 'dd');
  g.fillStyle = edge; g.fillRect(0, H * 0.75, W, H * 0.25);
});
//  롤 컬: 말린 머리다발이 비스듬히 감겨 도는 결 (구 uv 를 빙 두르는 사선 골) + 윗면 윤기
const curlStrandMat = (c) => canvasMat(`curlStrand${c}`, 256, 128, (g, W, H) => {
  g.fillStyle = c; g.fillRect(0, 0, W, H);
  const sheen = g.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.05)'); sheen.addColorStop(0.32, 'rgba(255,255,255,0.3)'); sheen.addColorStop(0.6, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = sheen; g.fillRect(0, 0, W, H);
  g.strokeStyle = shade(c, -0.12); g.lineWidth = 3; g.globalAlpha = 0.7;
  for (let i = -6; i < 14; i++) { const x = (i / 8) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + W * 0.55, H); g.stroke(); }
  g.strokeStyle = shade(c, 0.08); g.lineWidth = 1.5; g.globalAlpha = 0.6;
  for (let i = -6; i < 14; i++) { const x = (i / 8 + 1 / 16) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + W * 0.55, H); g.stroke(); }
  g.globalAlpha = 1;
});
const ribMat = (c) => canvasMat(`rib${c}`, 4, 2, (g) => { g.fillStyle = c; g.fillRect(0, 0, 4, 2); g.fillStyle = shade(c, -0.07); g.fillRect(3, 0, 1, 2); }, [72, 1]);
// 줄무늬 골지 밴드 (밑단 · 소맷단): 바탕 [0] 위 가운데에 [2] · [3] · [2] 가는 가로 줄 + 세로 골지 결 · cuff 면 소맷단 둘레(작은 원통)에 맞춘 결 수
// 위 → 아래 그라데이션 (선글라스 렌즈): 둥근 렌즈 uv 세로 = 높이
const gradMat = (top, bottom) => canvasMat(`grad${top}${bottom}`, 4, 64, (g) => { const l = g.createLinearGradient(0, 0, 0, 64); l.addColorStop(0, top); l.addColorStop(0.35, top); l.addColorStop(1, bottom); g.fillStyle = l; g.fillRect(0, 0, 4, 64); });
const ribStripeMat = ([base, , a = '#27315a', b = '#ffffff'], cuff = false) => canvasMat(`ribStripe${base}${a}${b}${cuff}`, 8, 40, (g) => {
  g.fillStyle = base; g.fillRect(0, 0, 8, 40);
  for (const [col, y, h] of [[a, 9, 7], [b, 16, 8], [a, 24, 7]]) { g.fillStyle = col; g.fillRect(0, y, 8, h); }
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(6, 0, 2, 40);
}, [cuff ? 18 : 64, 1]);
// ---------- 모자 쓴 머리 ----------
//  머리 · 머리카락은 위에서 보면 둥근 사각형(headBox · 단발은 아랫단이 부풂)이고 모자는 둥근 회전체라서, 옆 · 뒤 모서리 머리카락이
//  모자 밴드 아랫선을 뚫고 나와 선이 울퉁불퉁해 보임 → 모자 아랫선 위 머리카락을 모자 안쪽 반지름 안으로 눌러 넣고,
//  아랫선 바로 아래는 밴드 가장자리로 부드럽게 이어지게 조금씩 좁힘 (그 아래 앞머리 · 옆머리 · 뒷머리는 그대로)
// 사람 모자 묶음 자리 (buildHat): 머리 중심 위 HAT_Y · 앞으로 HAT_TILT 기울임 · 배율 HAT_K (머리가 크고 머리숱이 있어서 크게)
const HAT_Y = 0.02 * 11.3 + 0.6, HAT_TILT = -0.12, HAT_K = [1.22, 1.15, 1.22];
// 챙 모자는 둘레·깊이·기울기를 함께 맞춘다. 볼캡은 옆 폭을 줄이고 챙 앞이 살짝 내려오게 쓴다.
const hatPose = (key, drop, tilt, k = HAT_K) => ({ key, drop, tilt, k, cos: Math.cos(tilt), sin: Math.sin(tilt) });
const HAT_POSE = {
  base: hatPose('base', 0, HAT_TILT),
  cap: hatPose('cap', 1.2, 0.045, [1.14, 1.09, 1.17]),
  brim: hatPose('brim', 1.15, -0.025, [1.18, 1.15, 1.2]),
  newsboy: hatPose('newsboy', 1.0, HAT_TILT),
};
const hatWearingPose = (it) => it?.style === 'cap' || it?.style === 'propcap' ? HAT_POSE.cap
  : ['straw', 'boater'].includes(it?.style) ? HAT_POSE.brim
  : it?.style === 'beret' && it.brim ? HAT_POSE.newsboy : HAT_POSE.base;
// 원반 대신 크라운 앞면을 감싸는 얇은 챙. 가운데는 둥글고 끝은 살짝 아래로 휜다.
function capVisorGeo() {
  return (GC.capVisor ||= (() => {
    const shape = new THREE.Shape();
    shape.moveTo(-3.4, 4.25);
    shape.bezierCurveTo(-3.1, 6.3, -1.8, 7.2, 0, 7.2);
    shape.bezierCurveTo(1.8, 7.2, 3.1, 6.3, 3.4, 4.25);
    shape.quadraticCurveTo(0, 6.5, -3.4, 4.25);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.025, bevelSegments: 2, steps: 1, curveSegments: 12 });
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getY(i), thickness = p.getZ(i);
      const bend = 0.1 * Math.max(0, 1 - (x / 3.4) ** 2) - 0.3 * THREE.MathUtils.clamp((z - 5.4) / 1.8, 0, 1);
      p.setXYZ(i, x, 2.6 + thickness + bend, z);
    }
    // (x,y,z) → (x,z,y) 는 좌표축 반사이므로 앞뒤 면 방향도 되돌린다.
    for (const a of Object.values(g.attributes)) for (let i = 0; i < a.count; i += 3) {
      for (let k = 0; k < a.itemSize; k++) { const at = (i + 1) * a.itemSize + k, bt = (i + 2) * a.itemSize + k, v = a.array[at]; a.array[at] = a.array[bt]; a.array[bt] = v; }
    }
    g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  })());
}
// 모자 모양 → 모자 묶음 기준 { cut: 아랫선 높이, r(y): 그 높이의 안쪽 반지름, cz: 모자 가운데 앞뒤 } (buildHat 의 치수와 같음)
const dome = (r0, y0, ry) => (y) => (y <= y0 ? r0 : r0 * Math.sqrt(Math.max(0, 1 - ((y - y0) / ry) ** 2)));
const FUR_BEANIE = { cut: 0.62, r: dome(5.42, 2.45, 5.55), cz: -0.2 }; // 동물 귀 비니: 한 겹 밴드 아랫단 · 반구 몸통
export const HAT_FIT = {
  beanie: { cut: 1.8, r: dome(5.7, 2.2, 5.2), cz: -0.2 },
  beret: { cut: 2.2, r: dome(5.5, 2.6, 4.2), cz: -0.2 }, // 머리를 감싸는 띠 위는 부푼 몸통 속 (띠 아래 앞머리는 그대로)
  cap: { cut: 2.6, r: dome(5.6, 2.6, 4.2), cz: -0.2 },
  propcap: { cut: 2.6, r: dome(5.6, 2.6, 4.2), cz: -0.2 }, // 프로펠러 볼캡: 볼캡과 같은 크라운 (모자 속 머리카락을 안으로 눌러 넣음)
  helmet: { cut: 1.25, r: dome(6.3, 1.4, 6.0), cz: -0.2 },
  straw: { cut: 0.26 * 11.3, r: (y) => (y > 0.57 * 11.3 ? 0 : 0.41 * 11.3 - 0.05 * 11.3 * Math.max(0, (y - 0.27 * 11.3) / (0.3 * 11.3))), cz: 0 }, // 챙 위는 모자 몸통 안
  catbeanie: FUR_BEANIE, stripecat: FUR_BEANIE, bunnybeanie: FUR_BEANIE, bearbeanie: FUR_BEANIE, knitbeanie: FUR_BEANIE, earflapknit: FUR_BEANIE,
  bearhood: { cut: -6.0, r: (y) => hoodR(y), cz: -0.3 }, // 껍질 안쪽 (HOOD.c · 얼굴 앞은 열려 있어 앞머리는 그대로)
  fishhood: { cut: -6.0, r: (y) => fishInnerR(y), cz: -0.2 }, // 물고기 탈: 큰 달걀형 껍질 안쪽 (얼굴 구멍으로 앞머리만 보임)
  ramhood: { cut: -6.3, r: (y, a) => animalHoodInnerR('ramhood', y, a), cz: -0.3 }, // 양 뿔 · 곰 털 후드: 둥근 껍질 안쪽 (앞은 납작 · 얼굴 구멍으로 앞머리만 보임)
  bearfurhood: { cut: -6.3, r: (y, a) => animalHoodInnerR('bearfurhood', y, a), cz: -0.3 },
  boater: { cut: 0.26 * 11.3, r: (y) => (y > 0.53 * 11.3 ? 0 : 0.4 * 11.3), cz: 0 }, // 곧은 원통 몸통 · 평평한 윗면 아래
  // 두건: 아랫선 (둘레 각도마다) 위는 몸통 속 · 그 아래 이마 쪽 (정면 ±0.7 ~ 1.3) 은 머리 속으로 (앞머리를 숨김) · 옆 · 뒤는 그대로 두건 아래로
  bandana: { cut: -0.9, r: (y, a = 0) => (y >= BANDANA.edge(a) + 0.15 ? bandanaR(y) - 0.08 : 3.5 + 4 * sstep(0.7, 1.3, Math.abs(a))), cz: -0.2 }, // 정면 → 옆으로 갈수록 덜 넣음
};
// 두건 (모자 묶음 기준): 비니 돔 몸통 · 아랫선은 앞 (이마 위) 이 높고 뒤 (뒤통수 아래) 로 갈수록 낮음 · uv 가로 = 둘레 (가운데 = 정면) · 세로 = 높이 / top
export const BANDANA = { top: 7.6, edge: (phi) => 0.5 + 0.85 * Math.cos(phi) };
function bandanaR(y) { return y >= 2.3 ? 5.42 * Math.sqrt(Math.max(0, 1 - ((y - 2.3) / 5.25) ** 2)) : 5.42 - 0.22 * ((2.3 - y) / 2.65) ** 1.5; }
function bandanaGeo() {
  return (GC.bandana ||= (() => {
    const nu = 56, nv = 26, pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const phi = -Math.PI + (i / nu) * TAU, e = BANDANA.edge(phi), t = j / nv, y = e + (BANDANA.top - 0.05 - e) * (1 - (1 - t) ** 1.4), r = bandanaR(y);
      pos.push(r * Math.sin(phi), y, r * Math.cos(phi)); uv.push(i / nu, y / BANDANA.top);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 두건 앞 테두리 (살짝 접힌 단): 아랫선을 따라 한 바퀴 도는 굵은 관
const bandanaRimGeo = () => (GC.bandanaRim ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => { const phi = (i / 48) * TAU, y = BANDANA.edge(phi) + 0.1, r = bandanaR(y) + 0.06; return new THREE.Vector3(r * Math.sin(phi), y, r * Math.cos(phi)); }), true), 96, 0.12, 6, true));
// 스포츠 선글라스 (얼굴 감싸는 랩어라운드): 앞에서 본 평면 윤곽 (칸 · 오른쪽 절반: 위 가운데 → 바깥 끝 → 아래 가운데) · 렌즈 안쪽 윤곽
//  평면을 타원 기둥 (옆 반지름 RX · 앞뒤 RZ · 가운데 ZC: 앞은 납작하게 얼굴 앞 · 옆은 관자놀이로 감김) 에 감아 붙임 · uv = 평면 좌표 / (w, h) → 그림 PNG 한 장 (가운데 = 코다리)
//  얼굴 위 크기는 윤곽을 kx · ky 배 (큰 눈을 다 덮게 · 그림 좌표는 그대로)
export const SPORT_SHADES = {
  w: 9.8, h: 2.6, kx: 1.3, ky: 2.0, RX: 6.2, RZ: 1.9, ZC: 3.85,
  rim: [[0, 0.9], [0.9, 0.98], [2.2, 1.05], [3.4, 1.0], [4.3, 0.75], [4.8, 0.42], [4.25, 0.08], [3.5, -0.48], [2.5, -0.9], [1.4, -0.88], [0.8, -0.52], [0.55, -0.08], [0.3, 0.28], [0, 0.4]],
  lens: [[0.72, 0.6], [2.2, 0.68], [3.4, 0.62], [4.25, 0.4], [3.45, -0.32], [2.45, -0.74], [1.45, -0.72], [0.9, -0.42], [0.66, 0.0]],
};
// 윤곽 점 → 부드러운 닫힌 곡선 점 (모양 · 그림이 같은 곡선) · mirror: 오른쪽 절반을 왼쪽으로 뒤집어 한 바퀴
export function sportShadesPath(pts, mirror = false) {
  const all = mirror ? [...pts, ...pts.slice(1, -1).reverse().map(([x, y]) => [-x, y])] : pts;
  return new THREE.CatmullRomCurve3(all.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal').getSpacedPoints(mirror ? 120 : 60).slice(0, -1).map((v) => [v.x, v.y]);
}
function sportShadesGeo() {
  return (GC.sportShades ||= (() => {
    const { w, h, rim, kx, ky, RX, RZ, ZC } = SPORT_SHADES, pts = sportShadesPath(rim, true);
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.14, bevelEnabled: false, curveSegments: 4 });
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), t = p.getZ(i), a = (x * kx) / RX;
      uv.setXY(i, 0.5 + x / w, 0.5 + y / h);
      p.setXYZ(i, (RX + t) * Math.sin(a), y * ky, (RZ + t) * Math.cos(a) + ZC);
    }
    g.computeVertexNormals();
    return g;
  })());
}
const _hl = new THREE.Vector3();
// 머리 중심 기준 점 → 모자 묶음 기준 (기울임 · 배율을 되돌림)
function hatLocal(x, y, z, out = _hl, pose = HAT_POSE.base) {
  const py = y - (HAT_Y - pose.drop), { k, cos, sin } = pose;
  return out.set(x / k[0], (py * cos + z * sin) / k[1], (-py * sin + z * cos) / k[2]);
}
const HAT_MARGIN = 0.15, HAT_BLEND = 1.1; // 모자 안쪽에서 띄울 틈 · 아랫선 아래로 이어 좁히는 높이 (모자 묶음 기준)
function hatHair(key, src, fit, pose = HAT_POSE.base) {
  return (GC[`hatHair_${key}_${pose.key}`] ||= (() => {
    const { k, cos, sin, drop } = pose;
    const g = src.clone(), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      hatLocal(x, y, z, v, pose);
      // 깊게 쓴 볼캡의 뒤통수는 표면에 너무 붙지 않게 여유를 주고, 목덜미 쪽으로 완만하게 풀어 준다.
      const rear = pose.key === 'cap' ? sstep(-0.1, -2.8, v.z) : 0;
      if (v.y < fit.cut - HAT_BLEND - rear * 0.7) continue;
      const dz = v.z - fit.cz, d = Math.hypot(v.x, dz), a = Math.atan2(v.x, dz); // a: 둘레 각도 (0 = 정면 · 두건처럼 아랫선이 비스듬한 모자)
      const lim = (v.y >= fit.cut ? fit.r(v.y, a) : fit.r(fit.cut, a) + (fit.cut - v.y) * (1.4 - rear * 0.5)) - HAT_MARGIN - rear * 0.18;
      if (d <= lim) continue;
      const f = Math.max(0, lim) / d;
      v.x *= f; v.z = fit.cz + dz * f;
      // 모자 묶음 기준 → 머리 중심 기준
      const ly = v.y * k[1], lz = v.z * k[2];
      p.setXYZ(i, v.x * k[0], HAT_Y - drop + ly * cos - lz * sin, ly * sin + lz * cos);
    }
    p.needsUpdate = true; g.computeVertexNormals();
    return g;
  })());
}
// 단색 가로 줄무늬 (n 줄 · 바탕 a · 줄 b): 무늬 없이 두 색만 · 다른 옷과 같은 단색 + 음영
const bandMat = (a, b, n) => canvasMat(`band${a}${b}${n}`, 8, n * 64, (g) => { g.fillStyle = a; g.fillRect(0, 0, 8, n * 64); g.fillStyle = b; for (let i = 0; i < n; i++) g.fillRect(0, i * 64 + 32, 8, 32); }); // 줄 경계가 번지지 않게 큰 칸으로
// 비니 (모자 묶음 기준): 둥근 반구 몸통 + 아래쪽 한 겹 접힌 밴드를 한 덩어리 회전체로 (밴드 윗단이 몸통 속으로 말려 들어가 이음매가 안 보임)
//  BEANIE_TOP: 몸통 (밴드 위 → 정수리) · BEANIE_BAND: 접힌 밴드 (아랫단 안쪽 → 바깥으로 둥글게 → 윗단이 몸통 속으로)
// 곰돌이 귀 후드 (모자 묶음 기준): 머리를 덮는 큰 타원 껍질 · 얼굴 앞은 열리고 옆은 뺨 · 턱까지, 뒤는 목덜미까지 내려옴
//  HOOD_EDGE(θ): 둘레 각도 θ (0 = 정면) 에서 껍질이 끝나는 높이각 (이마 위 → 뺨 옆 → 목덜미) · 그림 PNG 세로 = 높이각 HOOD_LOW(아래 0) ~ 정수리(1)
//  얼굴 구멍: 크게 열림 (앞머리 위 정수리 쪽은 거의 평평 · 옆은 머리카락 바깥 뒤로 둘러 턱 높이까지) → 앞머리 · 옆머리가 다 보임 · 옆 · 뒤는 턱 높이 아랫단
export const HOOD = { c: [0, 1.0, -0.3], r: [6.0, 6.9, 5.9], low: -1.3, rim: 1.45 };
export const HOOD_EDGE = (t) => { const a = Math.abs(t); return a < 0.45 ? 0.55 : a < 1.45 ? 0.55 - 1.6 * ((a - 0.45) / 1.0) ** 2 : mix(-1.05, -1.28, sstep(1.45, Math.PI, a)); };
//  가운데 아래는 덜 오므림 (턱 · 뒤통수 아래 모서리까지 감쌈): 가로 배율 cos(e) ^ 0.45 · hoodR(y) = 그 높이 안쪽 반지름 (머리카락 누르기)
const hoodF = (e) => (e >= 0 ? Math.cos(e) : Math.cos(e) ** 0.45);
const hoodPoint = (t, e, k = 1) => new THREE.Vector3(HOOD.r[0] * k * hoodF(e) * Math.sin(t), HOOD.c[1] + HOOD.r[1] * k * Math.sin(e), HOOD.c[2] + HOOD.r[2] * k * hoodF(e) * Math.cos(t));
const hoodR = (y) => HOOD.r[2] * hoodF(Math.asin(THREE.MathUtils.clamp((y - HOOD.c[1]) / HOOD.r[1], -1, 1)));
function hoodGeo(k = 1, nu = 72, nv = 26) {
  return (GC[`hood${k}`] ||= (() => {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const t = -Math.PI + (i / nu) * TAU, e = mix(Math.PI / 2, HOOD_EDGE(t), j / nv), p = hoodPoint(t, e, k);
      pos.push(p.x, p.y, p.z); uv.push(i / nu, (e - HOOD.low) / (Math.PI / 2 - HOOD.low));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 얼굴 둘레 도톰한 말린 테 (얼굴 구멍 둘레만 · 양 끝은 턱 아래에서 껍질 속으로)
const hoodRimGeo = () => (GC.hoodRim ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => { const t = mix(-HOOD.rim, HOOD.rim, i / 40); return hoodPoint(t, HOOD_EDGE(t) + 0.03, 0.99); })), 120, 0.55, 10, false));
// 파랑 물고기 탈 (모자 묶음 기준 칸): 머리보다 훨씬 큰 달걀형 껍질 (가운데 c · 반지름 r) · 앞 아래쪽에 큰 둥근 얼굴 구멍 (물고기 입 · 앞에서 본 타원 hole) · 아래는 목에서 열림 (y0)
//  uv: 가로 = 둘레 (가운데 = 정면 · 양 끝 = 뒤) · 세로 = 높이 (y0 → 꼭대기) → 그림 PNG 한 장
export const FISH = { c: [0, 0.9, -0.2], r: [6.6, 8.1, 6.4], hole: { cy: -1.6, rx: 4.6, ry: 4.4 }, y0: -6.2 };
const fishTop = () => FISH.c[1] + FISH.r[1];
// 껍질 겉면 점: 둘레 각도 phi (0 = 정면) · 높이 y · 배율 k
function fishPoint(phi, y, k = 1, out = new THREE.Vector3()) {
  const [cx, cy, cz] = FISH.c, [rx, ry, rz] = FISH.r, f = Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
  return out.set(cx + rx * k * f * Math.sin(phi), y, cz + rz * k * f * Math.cos(phi));
}
// 앞에서 본 얼굴 구멍 둘레 a (0 = 오른쪽 · π/2 = 위) → 껍질 겉면 점 (앞쪽)
function fishHolePoint(a, grow = 0, out = new THREE.Vector3()) {
  const { cy, rx, ry } = FISH.hole, x = (rx + grow) * Math.cos(a), y = cy + (ry + grow) * Math.sin(a), [, ccy, cz] = FISH.c, [frx, fry, frz] = FISH.r;
  const z = cz + frz * Math.sqrt(Math.max(0.0025, 1 - (x / frx) ** 2 - ((y - ccy) / fry) ** 2));
  return out.set(x, y, z);
}
const inFishHole = (x, y, z) => z > 0 && (x / FISH.hole.rx) ** 2 + ((y - FISH.hole.cy) / FISH.hole.ry) ** 2 < 1;
// 머리카락 누르기: 그 높이 껍질 안쪽 반지름 (앞뒤 반지름 기준 · 틈)
function fishInnerR(y) { const f = Math.sqrt(Math.max(0, 1 - ((y - FISH.c[1]) / FISH.r[1]) ** 2)); return Math.max(1.2, FISH.r[2] * f - 0.35); }
function fishShellGeo(k = 1) {
  return (GC[`fishShell${k}`] ||= (() => {
    const nu = 96, nv = 64, top = fishTop(), pos = [], uv = [], idx = [], q = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const phi = -Math.PI + (i / nu) * TAU, t = j / nv, y = FISH.y0 + (top - FISH.y0) * (1 - (1 - t) ** 1.15);
      fishPoint(phi, Math.min(y, top - 1e-3), k, q); pos.push(q.x, q.y, q.z); uv.push(i / nu, (q.y - FISH.y0) / (top - FISH.y0));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1, m = [a, a + 1, b, b + 1].reduce((s, n) => [s[0] + pos[n * 3] / 4, s[1] + pos[n * 3 + 1] / 4, s[2] + pos[n * 3 + 2] / 4], [0, 0, 0]);
      if (inFishHole(m[0] / k, m[1], m[2])) continue; // 얼굴 구멍 (가장자리는 입술 테가 덮음)
      idx.push(a, a + 1, b, a + 1, b + 1, b); // 겉면이 바깥을 봄
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 입술: 얼굴 구멍 둘레 테 (한 바퀴) · 위쪽 두툼한 윗입술 띠 (눈 아래를 가로지름)
const fishRimGeo = () => (GC.fishRim ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => fishHolePoint((i / 64) * TAU, 0.05)), true), 160, 0.42, 10, true));
const fishUpperLipGeo = () => (GC.fishUpperLip ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => fishHolePoint(mix(0.18, Math.PI - 0.18, i / 24), 0.6).add(new THREE.Vector3(0, 0, 0.08)))), 80, 0.62, 12, false));
// 물고기 지느러미 (얇게 뽑은 판 · 모자 묶음 기준 칸): dorsal = 꼭대기 등지느러미 (판 가로 + = 앞 · 끝이 뒤로 휨) · pectoral = 귀 자리 부채꼴 (가장자리 물결)
//  …Rays = 같은 판 양면에 얹는 음영 살 (조금 작고 가는 줄)
function fishFinGeo(kind) {
  return (GC[`fishFin_${kind}`] ||= (() => {
    const s = new THREE.Shape(), rays = kind.endsWith('Rays'), base = kind.replace('Rays', '');
    if (rays) {
      const g = [];
      const lines = base === 'dorsal' ? [[[0.4, 0.15], [-1.0, 2.0]], [[-0.4, 0.15], [-1.5, 1.7]], [[-1.1, 0.15], [-1.9, 1.2]]] : [-0.5, 0, 0.5].map((a) => [[0.3 * Math.cos(a), 0.3 * Math.sin(a)], [2.1 * Math.cos(a), 2.1 * Math.sin(a)]]);
      for (const [[x0, y0], [x1, y1]] of lines) {
        const l = Math.hypot(x1 - x0, y1 - y0), b = new THREE.BoxGeometry(l, 0.08, 0.36);
        b.rotateZ(Math.atan2(y1 - y0, x1 - x0)); b.translate((x0 + x1) / 2, (y0 + y1) / 2, 0); g.push(b);
      }
      return mergeGeometries(g);
    }
    if (base === 'dorsal') { s.moveTo(1.3, 0); s.quadraticCurveTo(0.6, 1.6, -1.3, 2.7); s.quadraticCurveTo(-1.6, 1.4, -2.3, 0.6); s.lineTo(-2.1, 0); s.closePath(); }
    else { s.moveTo(0, -0.25); for (let i = 0; i <= 40; i++) { const a = mix(-0.95, 0.95, i / 40), r = 2.55 + 0.1 * Math.cos(a * 9); s.lineTo(r * Math.cos(a), r * Math.sin(a)); } s.lineTo(0, 0.25); s.closePath(); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 12 });
    g.translate(0, 0, -0.15);
    return g;
  })());
}
// 동물 털 후드 (화이트 양 뿔 모자 · 브라운 곰 모자 · 모자 묶음 기준 칸): 머리를 감싸는 둥근 털 껍질 · 앞에 얼굴 구멍 (구멍 아래도 턱 아래까지 감쌈) · 아래는 목에서 열림
//  c · r: 껍질 가운데 · 반지름 (r[2] = 뒤쪽 앞뒤 반지름) · rf: 앞쪽 앞뒤 반지름 (얼굴 깊이에 맞춰 납작 · 얼굴과 테두리 사이에 빈 공간이 안 보이게)
//  hole: 앞에서 본 얼굴 구멍 (가운데 높이 cy · 가로 · 세로 반지름 · 얼굴 윤곽에 맞춰 볼까지 다 보임) · y0: 목 쪽 아랫단 · rim: 얼굴 테두리 굵기
//  uv: 가로 = 둘레 (가운데 = 정면 · 양 끝 = 뒤) · 세로 = 높이 (y0 → 꼭대기) → 그림 PNG 한 장 (painters.js animalHood)
export const ANIMAL_HOOD = {
  ramhood: { c: [0, 0.9, -0.3], r: [6.8, 7.4, 6.5], rf: 4.5, hole: { cy: -1.3, rx: 5.15, ry: 4.25 }, y0: -6.3, rim: 0.85 },
  bearfurhood: { c: [0, 0.9, -0.3], r: [6.7, 7.4, 6.4], rf: 4.5, hole: { cy: -1.25, rx: 5.0, ry: 4.5 }, y0: -6.3, rim: 0.8 },
};
export const animalHoodTop = (key) => ANIMAL_HOOD[key].c[1] + ANIMAL_HOOD[key].r[1];
// 껍질 겉면 점: 둘레 각도 phi (0 = 정면) · 높이 y · 배율 k
export function animalHoodPoint(key, phi, y, k = 1, out = new THREE.Vector3()) {
  const { c: [cx, cy, cz], r: [rx, ry, rz], rf } = ANIMAL_HOOD[key], f = Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)), cp = Math.cos(phi);
  return out.set(cx + rx * k * f * Math.sin(phi), y, cz + (cp > 0 ? rf : rz) * k * f * cp);
}
// 앞에서 본 얼굴 구멍 둘레 a (0 = 오른쪽 · π/2 = 위) → 껍질 겉면 점 (앞쪽) · grow: 구멍보다 이만큼 바깥
function animalHoodHolePoint(key, a, grow = 0, out = new THREE.Vector3()) {
  const S = ANIMAL_HOOD[key], { cy, rx, ry } = S.hole, x = (rx + grow) * Math.cos(a), y = cy + (ry + grow) * Math.sin(a);
  const z = S.c[2] + S.rf * Math.sqrt(Math.max(0.0025, 1 - (x / S.r[0]) ** 2 - ((y - S.c[1]) / S.r[1]) ** 2));
  return out.set(x, y, z);
}
const inAnimalHoodHole = (key, x, y, z) => { const { hole, c } = ANIMAL_HOOD[key]; return z > c[2] && (x / hole.rx) ** 2 + ((y - hole.cy) / hole.ry) ** 2 < 1; };
// 머리카락 누르기: 그 높이 · 둘레 각도 a (0 = 정면) 의 껍질 안쪽 반지름 (앞은 납작한 rf · 틈)
//  얼굴 구멍 안 (앞에서 봐서 구멍 높이 · 폭 안) 은 열려 있어 누르지 않음 → 앞머리가 그대로 보임
const ANIMAL_HOOD_BANG_Y = -1.1; // 눈썹까지 내려오는 일자 앞머리 (버블 양갈래 뱅) 아랫단 바로 아래
function animalHoodInnerR(key, y, a = Math.PI) {
  const { c, r, rf, hole } = ANIMAL_HOOD[key], f = Math.sqrt(Math.max(0, 1 - ((y - c[1]) / r[1]) ** 2)), ca = Math.cos(a), sa = Math.sin(a);
  if (ca <= 0) return Math.max(1.2, f / Math.hypot(sa / r[0], ca / r[2]) - 0.35);
  //  xs: 그 각도로 납작한 앞면에 닿는 점의 가로 위치 · hw: 그 높이 구멍 반폭 (+ 테두리 밑 여유)
  const xs = Math.abs(sa) * f / Math.hypot(sa / r[0], ca / rf), g = 0.45, hw = (hole.rx + g) * Math.sqrt(Math.max(0, 1 - ((y - hole.cy) / (hole.ry + g)) ** 2));
  const shell = Math.max(1.2, f / Math.hypot(sa / r[0], ca / rf) - 0.35);
  if (xs >= hw) return shell; // 구멍 밖: 납작한 앞 껍질 안으로
  //  구멍 안: 앞머리 높이 (BANG_Y 위) 는 테두리까지 다 열어 앞머리가 옆까지 일자로 꽉 차 보이게
  //  그 아래 (얼굴 옆) 는 가운데만 열고 옆머리는 머리 속으로 부드럽게 넣어 안 보이게 (열린 폭 · 넣는 깊이 모두 이어지게 바꿔 뾰족하게 튀지 않음)
  const w = hw - 2.6 * (1 - sstep(ANIMAL_HOOD_BANG_Y - 0.35, ANIMAL_HOOD_BANG_Y, y)), t = sstep(w, w + 0.7, xs);
  const open = Math.max(1.2, f / Math.hypot(sa / r[0], ca / r[2]) - 0.35);
  return open + (2.2 - open) * t;
}
function animalHoodGeo(key, k = 1) {
  return (GC[`animalHood_${key}_${k}`] ||= (() => {
    const S = ANIMAL_HOOD[key], nu = 96, nv = 64, top = animalHoodTop(key), pos = [], uv = [], idx = [], q = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const phi = -Math.PI + (i / nu) * TAU, t = j / nv, y = S.y0 + (top - S.y0) * (1 - (1 - t) ** 1.15);
      animalHoodPoint(key, phi, Math.min(y, top - 1e-3), k, q); pos.push(q.x, q.y, q.z); uv.push(i / nu, (q.y - S.y0) / (top - S.y0));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1, m = [a, a + 1, b, b + 1].reduce((s, n) => [s[0] + pos[n * 3] / 4, s[1] + pos[n * 3 + 1] / 4, s[2] + pos[n * 3 + 2] / 4], [0, 0, 0]);
      if (inAnimalHoodHole(key, m[0] / k, m[1], m[2])) continue; // 얼굴 구멍 (가장자리는 털 테두리가 덮음)
      idx.push(a, a + 1, b, a + 1, b + 1, b); // 겉면이 바깥을 봄
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 얼굴 구멍 둘레 두툼한 털 테두리 (한 바퀴) · grow: 구멍보다 바깥 · dz: 앞뒤로 · r: 굵기
const animalHoodRimGeo = (key, grow = 0.1, dz = 0, r = ANIMAL_HOOD[key].rim) => (GC[`animalHoodRim_${key}_${grow}_${dz}_${r}`] ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 72 }, (_, i) => animalHoodHolePoint(key, (i / 72) * TAU, grow).add(new THREE.Vector3(0, 0, dz))), true), 180, r, 12, true));
// 양 뿔 (모자 묶음 기준 칸 · sx = 오른쪽 +1 / 왼쪽 -1): 머리 양옆 위에서 뒤로 돌아 아래 · 앞으로 동그랗게 말려 올라옴 (옆에서 보면 C 자 소용돌이)
//  밑동은 껍질 속에서 시작 · 굵기는 끝으로 가늘어짐 · 소용돌이 면은 앞쪽으로 turn 만큼 돌림 (앞에서도 말린 뿔이 보임) · uv 세로 = 뿔 길이 (마디 홈 무늬가 가로로 감김)
export const RAM_HORN = { c: [6.95, 2.35, 0.9], start: 100, end: 430, r0: 2.65, r1: 0.75, turn: 0.7 };
const ramHornSpin = (sx) => { const { c: [hx, , hz], turn } = RAM_HORN, cs = Math.cos(-sx * turn), sn = Math.sin(-sx * turn); return ([x, y, z]) => { const dx = x - sx * hx, dz = z - hz; return [sx * hx + dx * cs + dz * sn, y, hz - dx * sn + dz * cs]; }; };
// 뿔 중심선 한 점 (t: 0 밑동 → 1 끝 · k: 소용돌이 반지름 배율)
const ramHornPoint = (sx, t, k = 1) => {
  const { c: [hx, hy, hz], start, end, r0, r1 } = RAM_HORN, th = THREE.MathUtils.degToRad(mix(start, end, t)), R = mix(r0, r1, t ** 0.9) * k;
  return ramHornSpin(sx)([sx * (hx - 1.1 * (1 - t) ** 3 + 0.55 * Math.sin(t * Math.PI)), hy + R * Math.sin(th), hz + R * Math.cos(th)]);
};
// 소용돌이 안쪽 막 (sx): 소용돌이 가운데에서 뿔 중심선까지 부채꼴로 메운 얇은 면 · 뿔 관 뒤에 숨어 앞 모양은 그대로 · 옆에서 봐도 털이 비치는 구멍이 없음
function ramHornWebGeo(sx) {
  return GC[`ramHornWeb${sx}`] ||= (() => {
    const { c: [hx, hy, hz] } = RAM_HORN, n = 64, pos = [...ramHornSpin(sx)([sx * (hx + 0.2), hy, hz])], idx = [];
    for (let i = 0; i <= n; i++) { pos.push(...ramHornPoint(sx, i / n, 0.97)); if (i) idx.push(0, i, i + 1); }
    idx.push(0, n + 1, 1); // 끝 → 밑동 사이 쐐기도 메움 (안쪽 감김과 바깥 줄 사이 틈)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })();
}
function ramHornGeo(sx) {
  const { c: [hx, hy, hz], start, r0 } = RAM_HORN, n = 16, pts = [], rs = [], th = THREE.MathUtils.degToRad(start);
  for (let i = 0; i <= n; i++) { pts.push(ramHornPoint(sx, i / n)); rs.push(mix(1.2, 0.45, (i / n) ** 1.1)); }
  pts.unshift(ramHornSpin(sx)([sx * (hx - 2.4), hy + r0 * Math.sin(th) - 0.3, hz + r0 * Math.cos(th) + 0.2])); rs.unshift(1.2); // 밑동 (껍질 속)
  return taperTube(`ramHorn${sx}`, pts, rs, 90, 16, true);
}
const hornWebMats = new Map();
const hornWebMat = (c) => { if (!hornWebMats.has(c)) hornWebMats.set(c, charMat({ color: c, side: THREE.DoubleSide })); return hornWebMats.get(c); };
// 뿔 마디 홈 결 (가로 = 뿔 둘레 · 세로 = 길이 · 세로로 여러 번 반복): 바탕 · 한쪽 빛 · 반대쪽 그늘 · 가로 홈 줄
const ramHornMat = ([base, shadeC, light, groove]) => canvasMat(`ramHorn${base}${groove}`, 64, 64, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, shadeC); gr.addColorStop(0.3, light); gr.addColorStop(0.55, base); gr.addColorStop(0.85, shadeC); gr.addColorStop(1, shadeC);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = groove; g.fillRect(0, 0, w, 9); g.globalAlpha = 0.45; g.fillRect(0, 9, w, 5); g.globalAlpha = 0.35; g.fillStyle = light; g.fillRect(0, 14, w, 4); g.globalAlpha = 1;
}, [1, 13]);
// 테디베어 그림 PNG 칸 (세로 v 범위 · 아래 0 → 위 1): 조각마다 아래 끝 → 위 끝을 그 칸에 펼침 (painters.js teddy 와 같은 값)
export const TEDDY_UV = { limb: [0, 0.12], ear: [0.12, 0.22], muzzle: [0.22, 0.32], body: [0.32, 0.55], head: [0.55, 1] };
// 크리스탈 펜던트 (목걸이 묶음 · 고리 아래): 위가 짧고 아래로 길쭉한 6면 물방울 · 회전체 uv (둘레 0 = 정면 → 가운데로 밀어 그림 가운데 = 정면 · 세로 = 아래 끝 0 → 위 끝 1)
const CRYSTAL = [[0, -0.95], [0.2, -0.55], [0.3, -0.05], [0.27, 0.3], [0.12, 0.52], [0, 0.56]];
const crystalGeo = () => (GC.crystal ||= new THREE.LatheGeometry(CRYSTAL.map(([r, y]) => new THREE.Vector2(r, y)), 6));
const crystalPngGeo = () => uvShiftGeo('crystalPng', stripGeo('crystal', crystalGeo(), 0, 1, 0, 1), 0.5);
const BEANIE_TOP = Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * (Math.PI / 2) * 0.93; return [5.5 * Math.cos(a) + 0.0, 2.45 + 5.55 * Math.sin(a)]; }).concat([[0, 8.0]]);
const BEANIE_BAND = [[5.35, 0.62], [5.72, 0.72], [5.86, 1.15], [5.86, 2.1], [5.76, 2.55], [5.5, 2.72]];
// 텍스처의 가운데가 정면, 좌우 끝 이음매가 후면 중앙에 오도록 -π~π 로 감음.
// 몸통은 목둘레 바로 아래까지, 반소매는 손이 시작되는 위팔 전까지 같은 표면을 이어 받음.
const printGeoHuman = () => (GC.printH ||= (() => {
  const points = spline(TORSO).getSpacedPoints(80).filter((p) => p.y > 0.12 && p.y < 6.3)
    .map((p) => new THREE.Vector2(p.x * 1.012, p.y));
  return shapeTorso(new THREE.LatheGeometry(points, 32, -Math.PI, Math.PI * 2), points.length, 32);
})());
const printSleeveGeoHuman = () => (GC.printSleeveH ||= (() => {
  const points = spline(SLEEVE).getSpacedPoints(24).map((p) => new THREE.Vector2(p.x * 1.018, p.y));
  return new THREE.LatheGeometry(points, 20, -Math.PI, Math.PI * 2);
})());
// 팔: 어깨 → 팔꿈치(P.elbow) → 손(P.hand). 위팔은 어깨 관절, 아래팔은 팔꿈치 관절 기준
//  위팔 살은 반팔 소매 속에서 시작해 팔꿈치 아래까지 내려오며 가늘어져 아래팔 속으로 들어가고,
//  아래팔 윗부분은 위팔 속에 접혀 묻힘 (무릎과 같은 방식) → 팔꿈치에 주름·혹이 안 생김
//  위팔·아래팔 모양은 옛 길이(팔꿈치 -2.1, 손 -4.3)로 잡고 지금 길이에 맞춰 늘임
const UP_K = -PROP.human.elbow / 2.1, FORE_K = (PROP.human.elbow - PROP.human.hand) / 2.2;
const UPPER_ARM = stretch([[0.5, -2.65], [0.6, -2.2], [0.68, -1.6], [0.76, -0.9], [0, -0.55]], UP_K);
// 손목 쪽이 가늘어져 손과 이어짐
const FOREARM = stretch([[0, -2.15], [0.42, -2.02], [0.5, -1.6], [0.56, -0.9], [0.59, -0.4], [0.56, 0.02], [0.4, 0.22], [0, 0.3]], FORE_K);
const SLEEVE = [[0.86, -1.65], [1.12, -1.6], [1.08, -0.9], [1.0, -0.15], [0.7, 0.2], [0, 0.34]];
// 민소매: 소매 대신 어깨를 둥글게 덮는 맨살 (위팔 살 위쪽으로 이어짐)
const ARM_CAP = [[0.7, -1.7], [0.8, -1.1], [0.86, -0.45], [0.7, 0.12], [0, 0.3]];
// 긴소매: 위팔 소매(팔꿈치에서 닫힘) + 아래팔 소매(손목에 살짝 벌어진 소맷부리)
const SLEEVE_UP = stretch([[0.66, -2.7], [0.77, -2.25], [0.86, -1.3], [1.04, -0.25], [0.74, 0.18], [0, 0.32]], UP_K);
const SLEEVE_FORE = stretch([[0.64, -1.92], [0.8, -1.86], [0.78, -1.0], [0.77, -0.4], [0.73, 0.04], [0.5, 0.24], [0, 0.3]], FORE_K);
// 다리: 엉덩이 → 무릎(P.knee) → 발. 허벅지는 엉덩이 관절, 종아리·신발은 무릎 관절 기준
//  허벅지 쪽은 무릎 아래까지 내려오며 가늘어져 종아리 속으로 들어가고, 종아리 윗부분은 허벅지 속에 묻힘
//  → 두 면이 거의 같은 굵기로 엇갈려서 무릎에 주름·턱·혹이 안 생김 · 종아리는 발목으로 가며 가늘어짐
// 짧고 조금 굵은 다리: 옛 다리(엉덩이 5 · 무릎 -2.45) 모양을 세로 LEG_K · 굵기 LEG_W 로
const LEG_K = PROP.human.knee / -2.45, LEG_W = 1.1;
const leg = (pts) => stretch(pts, LEG_K).map(([r, y]) => [r * LEG_W, y]);
const THIGH = leg([[0.68, -3.0], [0.78, -2.5], [0.88, -1.5], [0.98, -0.1], [0.74, 0.5], [0, 0.7]]);
const SHIN = leg([[0.5, -2.42], [0.56, -2.15], [0.7, -1.2], [0.76, -0.4], [0.72, 0.1], [0.44, 0.34], [0, 0.42]]);
const PANTS_UP = leg([[0.86, -3.0], [0.94, -2.5], [0.98, -1.5], [1.08, -0.1], [0.8, 0.55], [0, 0.75]]);
// 그림 PNG 청바지 아래통: 밑단을 길고 조금 넓게 (운동화 목을 살짝 덮음)
const JEANS_LOW = leg([[1.0, -1.96], [1.02, -1.86], [0.93, -1.0], [0.9, -0.3], [0.85, 0.12], [0.52, 0.34], [0, 0.42]]);
const PANTS_LOW = leg([[0.8, -1.85], [0.9, -1.8], [0.9, -1.0], [0.9, -0.3], [0.85, 0.12], [0.52, 0.34], [0, 0.42]]);
const SHORTS = leg([[0.96, -2.0], [1.16, -1.95], [1.12, -1.0], [1.08, -0.1], [0.8, 0.55], [0, 0.75]]);
// 버뮤다 (엉덩이 관절): 무릎을 살짝 덮는 넓은 반바지 · 와이드 (엉덩이 → 무릎 관절): 허벅지부터 넓게 떨어져 밑단이 바닥에 끌림 (신발 앞코만 보임)
const BERMUDA = leg([[1.06, -2.62], [1.18, -2.56], [1.16, -1.5], [1.1, -0.1], [0.8, 0.55], [0, 0.75]]);
const WIDE_UP = leg([[1.32, -3.05], [1.38, -2.6], [1.33, -1.5], [1.22, -0.1], [0.86, 0.55], [0, 0.75]]);
const WIDE_LOW = leg([[1.52, -2.38], [1.58, -2.32], [1.46, -1.4], [1.36, -0.5], [1.28, 0.1], [0.74, 0.42], [0, 0.48]]);
// 7부 와이드 (아이템 crop · 베이지 체크): 종아리가 짧아 무릎 바로 아래에서 끝남 (밑단 아래로 크루 양말이 보임)
const WIDE_CROP = leg([[1.44, -0.48], [1.5, -0.42], [1.38, -0.15], [1.3, 0.05], [1.28, 0.1], [0.74, 0.42], [0, 0.48]]);
// 바지 허리: 셔츠 아랫단 속에서 내려와 다리 사이만 살짝 덮는 납작한 엉덩이 (옛 공 모양은 아랫단 밑으로 불룩 나왔음)
const HIPS = [[0, -0.62], [1.0, -0.58], [1.65, -0.42], [2.0, -0.15], [2.12, 0.3], [0, 0.45]];
// 치마 (몸 관절 기준): 셔츠 속 허리에서 아랫단까지 넓게 퍼지는 종 모양 · 아래는 열려 있음
//  아랫단을 걷기·달리기 때 앞뒤로 가장 많이 나오는 허벅지보다 넓게 둠
const SKIRT = [[3.3, -1.55], [3.22, -1.4], [2.95, -0.95], [2.58, -0.42], [2.3, -0.04], [2.2, 0.3], [2.1, 0.7]];
const SKIRT_DEPTH = 0.88;
// H라인 스커트 (몸 관절 기준): 윗옷 아랫단 속 허리에서 무릎까지 거의 곧게 · 아랫단 안쪽 접단
const HSKIRT = [[2.36, -2.75], [2.4, -2.62], [2.38, -1.5], [2.31, -0.5], [2.26, 0.2], [2.2, 0.8]];
const HSKIRT_HEM = [[2.37, -2.75], [2.41, -2.58], [2.4, -2.42]];
const HSKIRT_DEPTH = 0.9;
// 후드 (몸 관절 기준): 실제 후드처럼 등 위에 납작하게 얹히고, 목 둘레는 얇은 테두리만 (목을 두꺼운 고리로 감싸 깁스처럼 보이지 않게)
//  k: 옷 크기 (오버핏일수록 크게) · 위쪽 어두운 틈 = 후드 입구
//  open: 앞이 열린 집업은 목둘레 테두리 앞쪽을 그만큼(반각) 비움 (열린 앞섶 위로 목을 가로지르는 천이 보이지 않게)
function hoodParts(add, body, col, k = 1, open = 0) {
  add(body, torus(Math.PI * 2 - 2 * open, 0.2), col, 0, 6.42, -0.12, 1.66 * k, 1.66 * k * 0.86, 1).rotation.set(Math.PI / 2 + 0.28, 0, Math.PI / 2 + open);
  const back = add(body, sph(16, 12), col, 0, 6.05, -1.95 - 0.25 * k, 1.95 * k, 1.35 * k, 0.72 * k); back.rotation.x = -0.42;
  const gap = add(body, sph(12, 8), shade(col, -0.16), 0, 6.62, -1.72 - 0.2 * k, 1.35 * k, 0.36 * k, 0.42 * k); gap.rotation.x = -0.42;
}
// 아우터 아랫단 높이 (몸 관절 기준 · buildOuter 와 같은 값) · 앞이 열린 아우터 → 그 위 높이는 아우터가 덮음
const OUTER_HEM = { bomber: 0.45, cardigan: 0.35, ziphalf: -0.3, puffer: 1.38, zipcrop: 2.2, zipopen: -1.0, tailored: -1.25, suitjacket: -1.05, jacket: -0.2, ssafyhood: -0.65, shirtjacket: -1.15, zipover: -1.0, flannel: -1.2, raincoat: -2.3 };
const OPEN_OUTERS = new Set(['bomber', 'cardigan', 'ziphalf', 'zipopen', 'tailored', 'suitjacket', 'jacket', 'shirtjacket', 'zipover', 'flannel']);
// 아우터 껍질 안쪽 반지름 배율 (가장 좁은 곳) → 속에 오버핏 상의 · 멜빵 · 니트를 입으면 그 둘레보다 크게 옆으로 부풀려 입힘 (속옷이 뚫고 나오지 않게)
const OUTER_IN = { bomber: 1.1, cardigan: 1.08, ziphalf: 1.03, puffer: 1.1, zipcrop: 1.03, zipopen: 1.13, tailored: 1.02, suitjacket: 1.07, jacket: 1.07, ssafyhood: 1.06, shirtjacket: 1.12, zipover: 1.15, flannel: 1.12, raincoat: 1.12 };
const coveredByOuter = (outer, y) => !!outer && y >= (OUTER_HEM[outer.style] ?? -1.3) - 0.05;
// 아우터 겉 반지름 배율 (크로스백 끈이 그 위로 지나가게)
const OUTER_K = { raincoat: 1.18, bomber: 1.2, cardigan: 1.13, ziphalf: 1.08, puffer: 1.27, zipopen: 1.2, zipcrop: 1.07, ssafyhood: 1.1, tailored: 1.12, suitjacket: 1.1, jacket: 1.1, shirtjacket: 1.2, zipover: 1.23, flannel: 1.2 };
// 새우튀김 껍질 (몸통 묶음 기준 칸 · 바닥 0 ~ 머리 꼭대기 21.15): 머리부터 정강이까지 감싼 큰 타원 (위가 조금 더 통통) · 앞뒤는 TEMPURA_D 배
//  발은 아래로 나옴 · 얼굴 구멍: 앞쪽(z>0)에서 가운데 (0, TEMPURA_FACE[0]) 반지름 TEMPURA_FACE[1] × [2] 타원 안쪽 면을 뺌
const TEMPURA = [[0, 1.2], [3.4, 1.7], [5.0, 3.4], [5.6, 6.0], [5.8, 9.0], [6.4, 12.0], [6.6, 15.0], [6.2, 18.0], [4.8, 20.6], [2.6, 22.2], [0, 22.8]];
const TEMPURA_D = 0.95, TEMPURA_FACE = [14.6, 4.0, 4.3];
const tempuraR = (() => { let pts; return (y) => { pts ||= spline(TEMPURA).getSpacedPoints(160); const i = pts.findIndex((p) => p.y >= y); if (i <= 0) return i < 0 ? 0 : pts[0].x; const a = pts[i - 1], b = pts[i]; return a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y)); }; })();
const inFace = (x, y, m = 1) => ((x / (TEMPURA_FACE[1] * m)) ** 2 + ((y - TEMPURA_FACE[0]) / (TEMPURA_FACE[2] * m)) ** 2) < 1;
const tempuraShell = () => (GC.tempura ||= (() => {
  const src = new THREE.LatheGeometry(spline(TEMPURA).getSpacedPoints(70), 56).toNonIndexed(), p = src.attributes.position, keep = [];
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * TEMPURA_D);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    if (!(z > 0 && inFace(x, y))) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); g.computeVertexNormals();
  return g;
})());
// 얼굴 구멍 둘레 테 (껍질 앞면을 따라 도는 관)
const tempuraRim = () => (GC.tempuraRim ||= (() => {
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU, x = Math.cos(a) * TEMPURA_FACE[1], y = TEMPURA_FACE[0] + Math.sin(a) * TEMPURA_FACE[2], r = tempuraR(y);
    pts.push(new THREE.Vector3(x, y, Math.sqrt(Math.max(0, r * r - x * x)) * TEMPURA_D - 0.1));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.42, 8, true);
})());
// 튀김 부스러기: [개수, 크기, 밝기] 세 겹 (밝은 금색 · 금색 · 조금 짙은 금색) · 각진 조각을 바깥으로 비스듬히 세워 촘촘히 겹침
const TEMPURA_CRUMBS = [[520, 0.62, 0.05], [460, 0.5, -0.02], [300, 0.42, 0.11]];
function tempuraCrumbs(layer, n, size) {
  return (GC[`tempuraCrumbs${layer}`] ||= (() => {
    const parts = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
    const rnd = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233 + layer * 31.7) * 43758.5453; return x - Math.floor(x); };
    for (let i = 0; i < n; i++) {
      const y = 1.8 + rnd(i, 1) * 20.4, a = rnd(i, 2) * TAU, r = tempuraR(y), x = Math.sin(a) * r, z = Math.cos(a) * r * TEMPURA_D;
      if (z > 0 && inFace(x, y, 1.18)) continue; // 얼굴 둘레는 비움
      const k = size * (0.7 + 0.6 * rnd(i, 3)), out = 1 + 0.03 * rnd(i, 4);
      q.setFromEuler(e.set(rnd(i, 5) * TAU, rnd(i, 6) * TAU, rnd(i, 7) * TAU));
      m.compose(new THREE.Vector3(x * out, y, z * out), q, sc.set(k * 1.25, k * 0.55, k));
      parts.push(new THREE.IcosahedronGeometry(1, 0).applyMatrix4(m));
    }
    return mergeGeometries(parts);
  })());
}
// 홀터넥 윗단 높이: 앞판은 목까지 (가운데 작은 U 홈 · 지퍼 나시만) · 옆으로 가며 겨드랑이까지 내려가 어깨 · 윗등이 드러남
function halterEdge(a, notch) {
  const A = Math.abs(a), top = NECKLINE_Y - 0.03;
  const u = notch ? 0.4 * Math.max(0, 1 - (A / 0.13) ** 2) : 0;
  return mix(top - u, 4.35, sstep(0.42, 1.2, A));
}
// 캐미솔 윗단 높이: 앞은 가슴 위 일자 · 옆 · 뒤는 조금 낮게
const camiEdge = (a) => { const A = Math.abs(a); return 5.0 - 0.28 * sstep(0.6, 1.4, A) + 0.12 * sstep(2.1, 2.9, A); };
// 물결 테두리 (몸 관절 기준): 높이 edge(phi) 를 따라 위아래로 물결치는 가는 관
function wavyRing(key, edge, k) {
  return (GC[`wave_${key}`] ||= (() => {
    const pts = [];
    for (let i = 0; i < 96; i++) { const a = -Math.PI + (i / 96) * TAU; pts.push(torsoPoint(a, edge(a) + 0.06 * Math.sin(a * 18), k)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 192, 0.065, 5, true);
  })());
}
// 플레어 미니스커트 두 단 (몸 관절 기준): 윗단은 허리에서 퍼지고, 러플 단은 윗단 속에서 나와 더 넓게
const FLARE_TOP = [[2.95, -0.62], [2.86, -0.5], [2.58, -0.15], [2.33, 0.3], [2.2, 0.8]];
const FLARE_RUFFLE = [[3.5, -1.28], [3.42, -1.14], [3.12, -0.84], [2.78, -0.5]];
// 플리츠 미니스커트 (몸 관절 기준 · 아랫단 → 허리): 윗옷 속 허리에서 허벅지 위쪽까지 퍼짐
const PLEAT = [[3.15, -1.25], [3.06, -1.1], [2.82, -0.65], [2.55, -0.15], [2.34, 0.3], [2.2, 0.82]];
// 주름 n 개: 둘레를 2n 칸으로 나눠 바깥 · 안쪽 꺾임을 번갈아 (아래로 갈수록 깊게) · 면마다 법선을 따로 둬 주름 면이 밝고 어둡게 갈림
function pleatGeo(n) {
  return (GC[`pleat${n}`] ||= (() => {
    const src = spline(PLEAT).getSpacedPoints(14), N = src.length, M = n * 2, pos = [], uv = [], idx = [];
    for (let i = 0; i < N; i++) {
      const { x: r, y } = src[i], amp = mix(0.075, 0.012, i / (N - 1));
      for (let j = 0; j <= M; j++) { const a = (j / M) * TAU, rr = r * (j % 2 ? 1 - amp * 0.4 : 1 + amp); pos.push(Math.sin(a) * rr, y, Math.cos(a) * rr); uv.push(j / M, i / (N - 1)); }
    }
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, c = a + M + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    return flat;
  })());
}
// 체크 무늬 (플리츠 스커트): 바탕 + 가는 선 두 색이 가로 · 세로로 교차 (겹친 칸은 조금 진하게) · 주름 두 칸에 한 번
const checkMat = (base, l1, l2, n) => canvasMat(`check${base}${l1}${l2}${n}`, 32, 32, (g) => {
  g.fillStyle = base; g.fillRect(0, 0, 32, 32);
  g.fillStyle = shade(base, -0.06); g.fillRect(0, 10, 32, 7); g.fillRect(10, 0, 7, 32); // 바탕보다 조금 진한 넓은 띠 (체크 칸)
  for (const [col, p, w] of [[l1, 3, 3], [l2, 21, 4]]) { g.fillStyle = col; g.fillRect(p, 0, w, 32); g.fillRect(0, p, 32, w); }
  g.fillStyle = shade(l2, -0.12); g.fillRect(21, 21, 4, 4);
}, [n / 4, 1.7]);
// 양말 (무릎 관절 기준): 발목에서 종아리 가운데까지 · 다리보다 조금 굵게
const SOCK = leg([[0.57, -2.42], [0.64, -2.15], [0.8, -1.2], [0.84, -0.45]]);
// 앵클 삭스: 발목 위로 살짝 (접어 올린 단)
const ANKLE_SOCK = leg([[0.57, -2.42], [0.64, -2.15], [0.74, -1.6]]);
// 니삭스: 종아리 조각(무릎 관절)은 무릎까지 · 허벅지 조각(엉덩이 관절)은 무릎 위를 조금 덮고 밴드로 끝남 → 무릎을 굽혀도 각 조각이 제 다리를 따라감
const KNEE_SOCK = leg([[0.57, -2.42], [0.64, -2.15], [0.8, -1.2], [0.84, -0.45], [0.81, 0.1], [0.74, 0.3]]);
const KNEE_SOCK_UP = leg([[0.73, -3.04], [0.83, -2.5], [0.9, -1.95]]);
// 퍼프 소매 (엔젤 원피스): 어깨에서 둥글게 부푼 짧은 소매 · 소맷단은 오므림
const PUFF_SLEEVE = [[0.82, -1.38], [1.06, -1.46], [1.3, -1.1], [1.36, -0.55], [1.18, 0.02], [0.74, 0.3], [0, 0.4]];
// 엔젤 원피스 티어드 러플 세 단 (몸 관절 기준): 첫 단은 윗치마(주름) 밑단 속에서, 아래 단은 위 단 속에서 나와 점점 넓게 · 맨 아랫단은 무릎 위
const ANGEL_TIERS = [
  [[3.15, -0.9], [3.06, -0.78], [2.86, -0.4], [2.76, 0], [2.7, 0.3]],
  [[3.5, -1.4], [3.42, -1.28], [3.16, -0.98], [2.88, -0.55]],
  [[3.8, -1.85], [3.72, -1.74], [3.46, -1.5], [3.24, -1.15]],
];
// 동화풍 원피스 치마 (몸 관절 기준): 허리선 주름치마(wrapY) 밑단 속에서 나와 무릎 위까지 퍼짐 · 아랫단으로 갈수록 깊어지는 주름 (foldLathe)
//  bell: 종 모양 · balloon: 밑단이 안으로 말려 들어간 풍선 치마
const STORY_WAIST = 2.55;
const STORY_SKIRTS = {
  bell: [[3.82, -2.05], [3.74, -1.93], [3.42, -1.3], [3.1, -0.65], [2.86, -0.15], [2.72, 0.3]],
  // 체크 플리츠 스커트 (하의 · 하이웨이스트): 허리 띠는 상의 겉으로 올라옴 · 무릎 위
  // 무릎 길이 (아이템 len: 'knee') · 네이비 롱스커트: 발목까지 퍼지는 A라인 (허리는 상의 밑단 속)
  pleatLong: [[3.68, -2.36], [3.6, -2.22], [3.26, -1.45], [2.98, -0.6], [2.87, 0.2], [2.76, 0.9], [2.66, 1.5], [2.56, 2.1]],
  maxi: [[4.15, -4.12], [4.05, -3.98], [3.64, -3.0], [3.24, -1.9], [2.97, -0.9], [2.83, -0.1], [2.75, 0.6]],
  pleat: [[3.5, -1.72], [3.42, -1.6], [3.16, -1.0], [2.96, -0.35], [2.87, 0.2], [2.76, 0.9], [2.66, 1.5], [2.56, 2.1]],
  // 같은 미니 길이 · 허리가 엉덩이께 (waist: 'low'): 허리 띠가 상의 밑단 속으로 조금 들어감
  pleatLow: [[3.5, -1.72], [3.42, -1.6], [3.16, -1.0], [2.96, -0.35], [2.8, 0.1], [2.7, 0.3]],
  balloon: [[3.25, -2.12], [3.5, -2.04], [3.74, -1.78], [3.7, -1.15], [3.28, -0.58], [2.92, -0.12], [2.72, 0.3]],
};
// 치마 회전체 반지름 r(y) (띠 · 앞치마를 치마 겉에 맞춤)
const skirtR = (shape) => { const pts = (GC[`skirtR_${shape}`] ||= spline(STORY_SKIRTS[shape]).getSpacedPoints(120)); return (y) => { const i = pts.findIndex((p) => p.y >= y); if (i <= 0) return pts[i < 0 ? pts.length - 1 : 0].x; const a = pts[i - 1], b = pts[i]; return a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y)); }; };
const skirtSlice = (shape, y0, y1, k, n = 6) => { const r = skirtR(shape); return Array.from({ length: n + 1 }, (_, i) => { const y = mix(y0, y1, i / n); return [r(y) * k, y]; }); };
// 주름 회전체: 둘레 각도 따라 waves 번 물결 · 세기는 lo(가장 깊음) → hi(없음) · phi0/phiLen 이면 앞쪽 조각만 (앞치마) · uv 세로 = 높이 (무늬가 몸판과 같은 굵기)
function foldLathe(key, pts, { waves = 16, amp = 0.045, lo, hi, phi0 = 0, phiLen = TAU, seg = 72, n = 16 } = {}) {
  return (GC[`fold_${key}_${waves}_${amp}_${lo}_${hi}_${phi0}_${phiLen}`] ||= (() => {
    const g = new THREE.LatheGeometry(spline(pts).getSpacedPoints(n), seg, phi0, phiLen), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = THREE.MathUtils.clamp((hi - y) / (hi - lo), 0, 1) ** 1.3, k = 1 + amp * Math.sin(waves * Math.atan2(x, z)) * w;
      p.setX(i, x * k); p.setZ(i, z * k); uv.setY(i, y / STRIPE_H);
    }
    g.computeVertexNormals();
    return g;
  })());
}
// 세로 줄무늬 (둘레를 따라 n 번 · 색 여러 개를 차례로) · 물방울 (둘레 · 높이 반복)
const vstripeMat = (cols, n) => flatMat(`vs${cols.join('')}${n}`, cols.length, 1, (g) => cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i, 0, 1, 1); }), [n, 1]);
const dotsMat = (a, b, rep) => canvasMat(`dots${a}${b}${rep}`, 64, 64, (g) => {
  g.fillStyle = a; g.fillRect(0, 0, 64, 64); g.fillStyle = b;
  for (const [x, y] of [[16, 16], [48, 48]]) for (const [dx, dy] of [[0, 0], [64, 0], [0, 64], [-64, 0], [0, -64]]) { g.beginPath(); g.arc(x + dx, y + dy, 5, 0, TAU); g.fill(); }
}, rep);
// 미드나잇 도트 치마: 남색 · 파랑 세로 판이 번갈아 (판 사이 짙은 솔기) · 아래쪽 절반에만 흰 물방울 · 무늬 한 칸 = 치마 높이 (밑단에 맞춤)
function panelDotMat(a, b, dot, shape) {
  const k = `panelDot${a}${b}${dot}${shape}`;
  if (!texCache.has(k)) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = a; g.fillRect(0, 0, 32, 128); g.fillStyle = b; g.fillRect(32, 0, 32, 128);
    g.fillStyle = shade(a, -0.12); g.fillRect(0, 0, 2, 128); g.fillRect(31, 0, 2, 128);
    g.fillStyle = dot;
    for (const [x, y, r] of [[14, 118, 4], [46, 110, 4.5], [24, 96, 3.5], [54, 86, 3], [8, 80, 3], [40, 70, 2.5], [20, 64, 2]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const [lo, hi] = [STORY_SKIRTS[shape][0][1], 0.3], ry = STRIPE_H / (hi - lo);
    t.repeat.set(9, ry); t.offset.set(0, (((-lo / STRIPE_H) * ry) % 1 + 1) % 1);
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
// 그림 입힌 원피스 (아이템 paint: dressPaint.js 의 그림 이름): 몸통 · 주름치마 · 치마에 한 장으로 펼친 그림을 입힘
//  uv: 가로 = 둘레 각도 (정면 0.5 · 등 가운데 0/1, 반복으로 이어짐) · 세로 = 높이 (PAINT_Y0 ~ PAINT_Y1) · phiStart: 원래 회전체가 시작하는 각도
function paintGeo(key, src, phiStart = 0, y0 = PAINT_Y0, y1 = PAINT_Y1) {
  return (GC[`paint_${key}_${y0}_${y1}`] ||= (() => {
    const g = src.clone(), p = g.attributes.position, uv = g.attributes.uv.clone();
    for (let i = 0; i < p.count; i++) uv.setXY(i, (phiStart + uv.getX(i) * TAU) / TAU + 0.5, (p.getY(i) - y0) / (y1 - y0));
    g.setAttribute('uv', uv);
    return g;
  })());
}
// 그 높이의 겉면 반지름 (몸판 · 주름치마 · 치마) → 그림을 겉면 거리(칸)로 그림
const paintR = (y) => (y >= STORY_WAIST ? torsoRadius(y) : y >= -0.12 ? torsoRadius(Math.max(y, 0.1)) * 1.04 : skirtR('bell')(y));
// 그림 PNG 원피스 높이 (몸판 · 허리 주름 · 치마 한 장): 치마 밑단 (-2.05) 아래로 늘려 그 아래 띠에 소매를 그림
const DRESS_PNG_Y = [-3.9, PAINT_Y1];
function dressPaintMat(it) {
  const k = `dressPaint${it.paint}${it.colors}`;
  if (!texCache.has(k)) {
    const W = 1024, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
    const XA = (a) => W * (0.5 + a / TAU), dx = (d, y) => (W * (d / paintR(y))) / TAU;
    const T = { W, H, XA, dx, X: (d, y) => W / 2 + dx(d, y), Y: (y) => ((PAINT_Y1 - y) / (PAINT_Y1 - PAINT_Y0)) * H };
    DRESS_PAINTERS[it.paint](c.getContext('2d'), T, it.colors);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
// 그림 입힌 옷 (아이템 paint: garmentPaint.js 의 그림 이름) · R(y): 그 높이 겉면 반지름 · extra: 그리는 쪽에 넘길 값 (가디건 앞섶 열림 등)
function garmentMat(it, R, extra = {}) {
  const k = `garment${it.paint}${it.colors}`;
  if (!texCache.has(k)) {
    const W = 1024, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
    const XA = (a) => W * (0.5 + a / TAU), dx = (d, y) => (W * (d / R(y))) / TAU;
    const T = { W, H, XA, dx, X: (d, y) => W / 2 + dx(d, y), Y: (y) => ((PAINT_Y1 - y) / (PAINT_Y1 - PAINT_Y0)) * H, ...extra };
    GARMENT_PAINTERS[it.paint](c.getContext('2d'), T, it.colors);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
// 앞이 열린 껍질 (가디건): 둘레 각도를 위치에서 구해 0 ~ 2π 로 (이음매 = 열린 앞섶) · 세로 = 높이
function paintGeoOpen(key, src) {
  return (GC[`painto_${key}`] ||= (() => {
    const g = src.clone(), p = g.attributes.position, uv = g.attributes.uv.clone();
    for (let i = 0; i < p.count; i++) { let a = Math.atan2(p.getX(i), p.getZ(i)); if (a < 0) a += TAU; uv.setXY(i, a / TAU + 0.5, (p.getY(i) - PAINT_Y0) / (PAINT_Y1 - PAINT_Y0)); }
    g.setAttribute('uv', uv);
    return g;
  })());
}
const bodyR = (y) => torsoRadius(Math.max(y, 0.1));
// ---------- 그림 PNG 입힌 옷 (아이템 png: public/textures/<png>.png · 1024×1024 펼친 그림 · scripts/paint-garment-pngs.mjs 로 그림) ----------
//  처음엔 바탕색 재질 → 그림을 받으면 그 재질에 입힘 (node 테스트 · 못 받으면 바탕색) · 같은 그림은 한 장만 받음
const pngTex = new Map(), pngDone = new Map(), pngMats = new Map(), decalMats = new Map();
// PNG 한 장은 한 번만 받음 · 받은 뒤 만든 재질은 바로 입힘 (아이콘이 받은 직후 찍어도 그림이 나오게)
function loadPng(name) {
  if (!pngTex.has(name)) pngTex.set(name, typeof Image === 'undefined' ? Promise.resolve(null) : new Promise((resolve) => new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL || '/'}textures/${name}.png`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; pngDone.set(name, t); resolve(t);
  }, undefined, () => resolve(null))));
  return pngTex.get(name);
}
function withPng(name, m, apply) {
  if (pngDone.has(name)) apply(pngDone.get(name));
  else loadPng(name).then((t) => t && apply(t));
  return m;
}
function pngMat(name, base = '#ffffff') {
  if (!pngMats.has(name)) {
    const m = charMat({ color: base });
    pngMats.set(name, withPng(name, m, (t) => { m.map = t; m.color.set('#ffffff'); m.needsUpdate = true; }));
  }
  return pngMats.get(name);
}
// 상점 아이콘이 그림까지 찍게 그림을 받을 때까지 기다림
export function garmentPngReady(name) { return loadPng(name); }
// 지금까지 받기 시작한 그림 PNG · 직접 그린 머리를 다 받을 때까지 (프로필 얼굴을 그림까지 다시 찍을 때)
export function charTexturesSettled() { return Promise.all([...pngTex.values(), ...drawnHairCache.values()]).then(() => {}); }
// 얼굴 꾸밈 그림 (투명 배경 PNG): 그림을 받기 전에는 안 보임 · 얼굴 그림 위에 겹침
// 오려 낸 그림 PNG (크롭 원피스처럼 맨살 위 껍질에서 그린 곳만 남김): 투명한 곳은 비침 (캐릭터 재질은 셰이더를 같이 써서 alphaTest 대신 반투명)
//  그림을 받기 전에는 안 보임 · side: 치마처럼 안쪽도 보이는 껍질은 양면
const cutMats = new Map();
function pngCutMat(name, side = THREE.FrontSide) {
  const key = `${name}${side}`;
  if (!cutMats.has(key)) {
    const m = charMat({ color: '#ffffff', transparent: true, depthWrite: false, side, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    m.visible = false;
    cutMats.set(key, withPng(name, m, (t) => { m.map = t; m.visible = true; m.needsUpdate = true; }));
  }
  return cutMats.get(key);
}
function pngDecalMat(name) {
  if (!decalMats.has(name)) {
    const m = charMat({ color: '#ffffff', transparent: true, alphaTest: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    m.visible = false;
    decalMats.set(name, withPng(name, m, (t) => { m.map = t; m.visible = true; m.needsUpdate = true; }));
  }
  return decalMats.get(name);
}
// 얼굴 그림 PNG 좌표 (그리는 쪽): 머리 위 (x, y) 칸 → PNG 픽셀 [px, py, 가로 배율, 세로 배율] (얼굴 그림 캔버스를 PNG 크기로 늘린 것 · low = 턱까지 덮는 수염 범위)
export function pngFaceAt(x, y, W = PNG_SIZE, H = PNG_SIZE, low = false) {
  const [px, py, sx, sy] = facePx(x, y, low ? FACE_LOW : FACE), kx = W / FACE.W, ky = H / FACE.H;
  return [px * kx, py * ky, sx * kx, sy * ky];
}
// 펼친 그림 좌표 (PNG 를 그리는 쪽 · scripts/garment-png): 가로 = 둘레 각도 (가운데 정면) · 세로 = 높이 [y0, y1] · 겉면 반지름 R(y) 로 칸 거리 → 각도
export const PNG_SIZE = 1024;
// 노란 우비: 앞을 닫은 A라인 긴 껍질 · 반지름 배율 (높이 y): 엉덩이 아래로 갈수록 퍼짐 · 그림 PNG 높이 범위 (소매 아래 띠 v < 0.14 = y < -3.03)
const RAIN_K = (y) => 1.1 + 0.18 * sstep(0.4, -2.3, y), RAIN_PNG_Y = [-4.6, 6.6];
// 크롭 원피스 (수영복 · 한벌옷): 크롭 상의 껍질 (밑단 hem ~ 목) · 벌룬 미니스커트 (허리 waist 아래) · 그 사이 배는 맨살 · 상의 · 치마 반지름 배율
export const CROP_DRESS = { hem: 2.25, waist: 0.3, topK: 1.022, skirtK: 1.05 };
const PNG_FRAMES = {
  dress: { R: paintR, y0: DRESS_PNG_Y[0], y1: DRESS_PNG_Y[1] },
  shirt: { R: (y) => bodyR(y) * 1.1, y0: PAINT_Y0, y1: PAINT_Y1 },
  knit: { R: bodyR, y0: PAINT_Y0, y1: PAINT_Y1 },
  tee: { R: (y) => bodyR(y) * OVER_K, y0: PAINT_Y0, y1: PAINT_Y1 }, // 오버핏 반팔 티 껍질 (가슴 · 배는 OVER_K 배)
  bomber: { R: (y) => bodyR(y) * 1.14, y0: PAINT_Y0, y1: PAINT_Y1 },
  bomberClosed: { R: (y) => bodyR(y) * 1.14, y0: PAINT_Y0, y1: PAINT_Y1 }, // 지퍼를 잠근 봄버 (앞섶 = BOMBER_CLOSED_GAP)
  pleat: { R: (y) => skirtR('pleat')(y), y0: PAINT_Y0, y1: PAINT_Y1 },
  pleatLow: { R: (y) => skirtR('pleatLow')(y) * 0.98, y0: PAINT_Y0, y1: PAINT_Y1 }, // 허리 낮은 미니 (데님 미니 · 0.98 배로 입힘)
  pleatLong: { R: (y) => skirtR('pleatLong')(y), y0: PAINT_Y0, y1: PAINT_Y1 },
  maxi: { R: (y) => skirtR('maxi')(y), y0: -4.8, y1: 1.2 },
  cropdress: { R: (y) => (y >= CROP_DRESS.waist ? bodyR(y) * CROP_DRESS.topK : skirtR('balloon')(y) * CROP_DRESS.skirtK), y0: DRESS_PNG_Y[0], y1: DRESS_PNG_Y[1] }, // 크롭 원피스: 위 = 크롭 상의 · 아래 = 벌룬 미니스커트 · 맨 아래 띠 = 퍼프 소매
  raincoat: { R: (y) => bodyR(y) * RAIN_K(y), y0: RAIN_PNG_Y[0], y1: RAIN_PNG_Y[1] }, // 무릎 위 기장이라 높이 범위를 아래로 늘림 (아래 띠 소매와 안 겹치게)
};
export function pngFrame(kind, W = PNG_SIZE, H = PNG_SIZE) {
  const { R, y0, y1 } = PNG_FRAMES[kind], XA = (a) => W * (0.5 + a / TAU), dx = (d, y) => (W * (d / R(y))) / TAU;
  return { W, H, XA, dx, X: (d, y) => W / 2 + dx(d, y), Y: (y) => ((y1 - y) / (y1 - y0)) * H, y0, y1, gap: kind === 'bomber' ? BOMBER_GAP : kind === 'bomberClosed' ? BOMBER_CLOSED_GAP : null, hem: kind.startsWith('bomber') ? BOMBER_HEM : null };
}
// 회전체 그림 가로를 du 만큼 밀어 가운데를 정면으로 (모자 · 신발처럼 원래 uv 가 앞에서 시작하지 않는 조각)
function uvShiftGeo(key, src, du) {
  return (GC[`uvShift_${key}_${du}`] ||= (() => { const g = src.clone(), uv = g.attributes.uv.clone(); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + du); g.setAttribute('uv', uv); return g; })());
}
// 소매 · 작은 조각용: 원래 uv(둘레 0~1 · 높이)를 그림의 한 칸 [u0, u1] × [v0, v1] 로 옮김 (높이는 조각의 아래 → 위)
function stripGeo(key, src, u0, u1, v0, v1) {
  return (GC[`strip_${key}_${u0}_${v0}`] ||= (() => {
    const g = src.clone(), p = g.attributes.position, uv = g.attributes.uv.clone();
    g.computeBoundingBox(); const { min, max } = g.boundingBox;
    for (let i = 0; i < p.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + ((p.getY(i) - min.y) / (max.y - min.y)) * (v1 - v0));
    g.setAttribute('uv', uv);
    return g;
  })());
}
// 서스펜더 셔츠 (오버핏 · 밑단을 밖으로 뺀 블라우징): 몸통 껍질 반지름 배율 (높이 y) · 밑단 위가 둥글게 부풀고 아랫단에서 살짝 오므림 · 목으로 가며 몸에 붙음
const SHIRT_HEM = -0.75;
// 다리 그림 PNG (하의 · 양말): 다리 회전체 uv (둘레 · 높이) → 그림 한 칸 [v0, v1] · 가운데 = 다리 앞 · 오른다리는 좌우를 뒤집어 바깥쪽이 같은 자리 (그림 0.25 = 바깥쪽)
//  높이는 관절 기준 칸 [y0, y1] (반바지 · 양말 = 그림 전체 · 청바지 = 위 절반 허벅지 · 아래 절반 종아리)
export const LEG_PNG = { shorts: [-2.75, 0.8], jeansUp: [-2.75, 0.85], jeansLow: [-2.0, 0.5], socks: [-2.2, -0.35],
  wideUp: [WIDE_UP[0][1], WIDE_UP.at(-1)[1]], wideLow: [WIDE_LOW[0][1], WIDE_LOW.at(-1)[1]], wideCrop: [WIDE_CROP[0][1], WIDE_CROP.at(-1)[1]] }; // 와이드 = 그림 위 절반 허벅지 · 아래 절반 종아리
function legGeo(key, src, [y0, y1], v0, v1, mirror) {
  return (GC[`legPng_${key}_${v0}_${mirror}`] ||= (() => {
    const g = src.clone(), p = g.attributes.position, uv = g.attributes.uv.clone();
    for (let i = 0; i < p.count; i++) { const u = uv.getX(i); uv.setXY(i, mirror ? 0.5 - u : u + 0.5, v0 + ((p.getY(i) - y0) / (y1 - y0)) * (v1 - v0)); }
    g.setAttribute('uv', uv);
    return g;
  })());
}
// 백팩 본체 (가방 묶음 기준 · 등에서 바깥이 +z): 둥근 사각을 두께만큼 뽑고 모서리를 둥글게 · uv 는 뒤에서 본 평면 (가로 = 본체 폭 · 세로 = 높이 → 그림 한 장)
//  앞주머니처럼 본체 위 작은 조각도 같은 평면 좌표 (oy: 본체 가운데에서 위아래) 로 → 그림의 그 자리가 입혀짐
export const BACKPACK = { W: 3.9, H: 4.5, bevel: 0.3 };
function backpackGeo(key, w, h, depth, rad, ox = 0, oy = 0) {
  return (GC[`pack_${key}`] ||= (() => {
    const s = new THREE.Shape(), x0 = -w / 2, y0 = -h / 2, b = BACKPACK.bevel;
    s.moveTo(x0 + rad, y0); s.lineTo(x0 + w - rad, y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + rad); s.lineTo(x0 + w, y0 + h - rad * 1.6);
    s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - rad * 1.6, y0 + h); s.lineTo(x0 + rad * 1.6, y0 + h); s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - rad * 1.6); // 위 모서리는 더 둥글게
    s.lineTo(x0, y0 + rad); s.quadraticCurveTo(x0, y0, x0 + rad, y0);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: Math.min(b, depth / 2), bevelSize: b, bevelSegments: 3, curveSegments: 10 });
    g.translate(ox, oy, 0);
    const p = g.attributes.position, uv = g.attributes.uv, PW = BACKPACK.W + 2 * b, PH = BACKPACK.H + 2 * b;
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / PW, 0.5 + p.getY(i) / PH);
    g.computeVertexNormals();
    return g;
  })());
}
// 장우산 (손 관절 기준): 대 길이 L · 천 반지름 R · 높이 H · 기울기 · 천 회전체 (아래 가장자리 → 꼭대기 · uv 가로 = 둘레 (가운데 = 정면) · 세로 = 가장자리 0 → 꼭대기 1)
//  8쪽 살대 사이 가장자리는 안으로 살짝 들어감 (물결) · 머리가 어깨보다 넓어 대는 바깥으로 기울여 머리 옆을 지나고 넓은 천이 머리 위를 덮음
export const UMBRELLA = { L: 17, R: 11, H: 3.8, tilt: 0.22 };
function umbrellaGeo() {
  return (GC.umbrella ||= (() => {
    const { R, H } = UMBRELLA, pts = Array.from({ length: 13 }, (_, i) => { const t = 1 - i / 12; return new THREE.Vector2(R * Math.sin(t * 1.25) / Math.sin(1.25), H * (1 - Math.pow(t, 1.6))); });
    const g = new THREE.LatheGeometry(pts, 64, Math.PI), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), a = Math.atan2(x, z), k = 1 - 0.07 * Math.sin(4 * a) ** 2 * (r / R) ** 3;
      p.setX(i, x * k); p.setZ(i, z * k); p.setY(i, p.getY(i) - 0.25 * Math.sin(4 * a) ** 2 * (r / R) ** 4);
    }
    g.computeVertexNormals();
    return g;
  })());
}
// 그림 PNG 긴소매 [위팔 굵기 · 아래팔 굵기 · 아래팔 길이 배율]
const PNG_SLEEVES = { untuckshirt: [1.3, 1.32, 1.08], cableknit: [1.08, 1.08, 1], alinedress: [1.05, 1.02, 1] };
// 봄버 재킷: 앞을 연 짧은 껍질 (앞섶 반각 · 위로 갈수록 조금 더 벌어짐) · 엉덩이 위 기장
const BOMBER_GAP = (y) => mix(0.36, 0.5, sstep(4.6, 6.36, y)), BOMBER_HEM = 0.45;
// 지퍼를 끝까지 잠근 봄버 (아이템 closed · 브라운 무스탕): 앞섶은 지퍼 폭만큼만 열림
const BOMBER_CLOSED_GAP = () => 0.035;
const shirtK = (y) => 1.075 + 0.12 * Math.exp(-(((y - 0.25) / 0.85) ** 2)) - 0.06 * sstep(-0.3, SHIRT_HEM, y) - 0.06 * sstep(5.7, 6.3, y);
// 니트 짜임 작은 칸 (소매 · 양말처럼 둘레가 작은 곳 · 반복)
const knitTileMat = (c, rep) => canvasMat(`knitTile${c}${rep}`, 32, 32, (g) => {
  g.fillStyle = c; g.fillRect(0, 0, 32, 32); g.lineWidth = 2;
  for (const [ox, oy] of [[0, 0], [16, 16]]) for (const dx of [0, 32]) {
    g.strokeStyle = shade(c, -0.07); g.beginPath(); g.moveTo(ox + dx - 8, oy + 2); g.lineTo(ox + dx, oy + 14); g.lineTo(ox + dx + 8, oy + 2); g.stroke();
  }
}, rep);
// 니트 가디건 앞섶이 열린 반각 (라디안 · 높이 y): 아래는 좁게 · 가슴 위로 V 로 넓게
const CARDIGAN_GAP = (y) => mix(0.17, 0.55, sstep(3.0, 6.36, y));
// 볼륨 베레모 몸통 (베레모 묶음 기준): 띠 위에서 옆으로 넓게 부풀었다가 납작한 윗면으로
const BERET = [[5.58, -0.05], [6.25, 0.45], [6.85, 1.25], [6.95, 2.2], [6.45, 3.2], [5.2, 3.95], [3.0, 4.38], [0, 4.5]];
const beretGeo = () => (GC.beret ||= new THREE.LatheGeometry(spline(BERET).getSpacedPoints(26), 56));
function beretMat(it) {
  const k = `beret${it.colors}`;
  if (!texCache.has(k)) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    paintBeret(c.getContext('2d'), 512, 256, it.colors);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
// 원피스 모양별 부품 (colors 로 색을 정함 · 참고 사진 그대로)
//  shape 치마 모양 · skirt 치마 재질 · folds 주름 수 · bands 치마 띠 [[y0, y1, 색]] · hemLace 밑단 레이스 · puff 소매 크기 · cuff 소맷단
//  laces 레이스업 { y0, y1, n, w, lace, panel, pw } · corset [색, y0, y1, 테두리] · belt 허리 띠 · collar { c, wide } · frill 목 프릴 · brooch 목 장식
//  neckBow { c, k } · waistBow { c, k, tail } · buttons { c, ys, r } · apron { c, w, hem, bib, frill }
//  paint: 그림 입힌 옷 (dressPaint.js · 무늬 · 레이스업 · 칼라 · 띠는 그림이 대신) · keep: 그림과 같이 남길 입체 부품 · neck: 목둘레 테 색 · arm: 소매 속 긴팔 블라우스 색
const STORY_DRESS = {
  // 1 프린세스 [모브 · 잔줄 · 짙은 판 · 아이보리 · 분홍 · 리본]: 아이보리 목 프릴 · 아이보리 레이스 밑단 · 아이보리 소맷단
  princessdress: ([c0, c1, c2, c3]) => ({ keep: ['frill', 'hemLace'], skirt: vstripeMat([c1, c1, c2], 26), bands: [[-1.78, -1.5, shade(c2, -0.06)]], hemLace: c3, frill: c3, neckBow: { c: c3, k: 0.6 },
    laces: { y0: -0.05, y1: 5.15, n: 8, w: 0.12, lace: c3, panel: shade(c0, 0.04), pw: 0.2 }, cuff: c3, neck: c3 }),
  // 2 컨트리 걸 [빨강 · 치마 빨강 · 짙은 빨강 · 아이보리 · 코르셋 갈색 · 금 · 주황]: 큰 퍼프 소매 + 속 흰 긴팔 · 긴 흰 앞치마 (밑단 프릴 · 코르셋 아래부터)
  dirndl: ([c0, c1, c2, c3, c4, c5, c6]) => ({ keep: ['apron'], skirt: c1, puff: 1.15, cuff: c3, arm: c3, neck: c3, bands: [[-1.88, -1.66, c3]], corset: [c4, 1.85, 4.55, c5],
    laces: { y0: 2.05, y1: 4.3, n: 3, w: 0.2, lace: c5 }, neckBow: { c: c6, k: 1.45 }, brooch: c5, apron: { c: c3, w: 0.95, hem: -1.62, frill: true, top: 2.15 } }),
  // 3 블루 에이프런 [하늘 · 하늘 · 흰 · 검정 · 짙은 하늘]: 흰 가슴판 · 어깨끈 · 긴 앞치마 · 큰 검정 목 리본 · 검정 단추 둘은 입체
  pinafore: ([c0, c1, c2, c3]) => ({ keep: ['apron', 'neckBow', 'buttons'], skirt: c1, cuff: shade(c0, -0.05), neckBow: { c: c3, k: 1.75 }, buttons: { c: c3, ys: [4.7, 4.25], r: 0.14 }, apron: { c: c2, w: 1.18, hem: -1.12, bib: true, frill: true } }),
  // 4 레드 리본 [파랑 · 노랑 · 흰 · 빨강 · 짙은 파랑 · 짙은 노랑 · 짙은 갈색]: 아주 큰 빨간 허리 리본 (긴 꼬리) 은 입체
  snowdress: ([c0, c1, c2, c3]) => ({ keep: ['waistBow'], skirt: vstripeMat([c1, c1, c1, shade(c1, -0.1)], 30), folds: 20, puff: 1.1, cuff: shade(c0, -0.12), collar: { c: c2 }, neckBow: { c: c3, k: 0.8 },
    buttons: { c: shade(c0, 0.35), ys: [4.7, 4.1], r: 0.2 }, waistBow: { c: c3, k: 3.1, tail: 1.6 }, belt: c0, bands: [[-1.84, -1.72, shade(c3, -0.15)]], neck: c2 }),
  // 5 미드나잇 도트 [남색 · 밝은 줄 · 흰 · 허리띠 · 판 셋]: 흰 레이스 밑단은 입체 · 소매는 남색 줄무늬 (patternMat)
  dotdress: ([c0, c1, c2, c3, c4]) => ({ keep: ['hemLace'], skirt: panelDotMat(c0, c4 || shade(c0, 0.12), c2, 'bell'), collar: { c: c2, wide: true }, belt: c3, hemLace: c2, cuff: c2, neck: c2,
    buttons: { c: c2, ys: [4.95, 4.45, 3.95, 3.45, 2.95], r: 0.11 } }),
  // 6 브라운 클래식 [조끼 갈색 · 올리브 · 크림 · 흰 · 짙은 끈 · 치마 올리브 · 짙은 줄]: 줄무늬 퍼프 소매 (patternMat) · 풍선 치마
  stripedress: ([c0, c1, c2, c3, c4]) => ({ keep: [], shape: 'balloon', skirt: vstripeMat([c0, c0, c0, c1, c0, c0, c0, c2, c2], 14), frill: c3, cuff: c3, neck: c3,
    laces: { y0: STORY_WAIST - 0.2, y1: 5.1, n: 4, w: 0.15, lace: c4, panel: c2, pw: 0.24 }, brooch: '#d9a93a', belt: shade(c0, -0.1) }),
  // 7 라벤더 스트라이프 (그림 PNG · 긴소매) [크림 · 라벤더그레이 줄 …]: 무늬 · 밑단 띠 · 스캘럽 레이스 · 커프스는 모두 그림 · 종 모양 치마
  alinedress: ([c0, c1]) => ({ keep: [], skirt: c0, cuff: c1, neck: c1 }),
};
const ANGEL_WAIST = 3.55; // 엔젤 원피스 허리선 (가슴 아래 · 몸 관절 기준)
// 러플 단: 회전체 아랫단을 둘레 따라 물결치게 (아랫단으로 갈수록 크게 · 위쪽 이음새는 그대로)
function ruffleLathe(key, pts, waves, amp) {
  return (GC[`ruffle_${key}`] ||= (() => {
    const g = new THREE.LatheGeometry(spline(pts).getSpacedPoints(10), 72), p = g.attributes.position;
    const lo = pts[0][1], hi = pts[pts.length - 1][1];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), w = 1 - sstep(lo, mix(lo, hi, 0.75), p.getY(i)), k = 1 + amp * Math.sin(waves * Math.atan2(x, z)) * w;
      p.setX(i, x * k); p.setZ(i, z * k);
    }
    g.computeVertexNormals();
    return g;
  })());
}
// 반스타킹 (halfknee): 무릎 바로 아래까지 (니삭스 KNEE_SOCK 은 무릎 위까지)
const KNEESOCK = leg([[0.57, -2.42], [0.64, -2.15], [0.8, -1.2], [0.84, -0.45], [0.8, 0.02]]);
// 롱부츠 목 (무릎 관절 기준): 무릎 바로 아래 높이 · 반지름 · 양말이 부츠 위로 보이는 높이
const BOOT_TOP = -0.24, BOOT_R = 1.0, SOCK_PEEK = 0.16;
// 데님 쇼츠 (엉덩이 관절): 허벅지 위쪽까지 짧은 기장
const DENIM_SHORTS = leg([[1.02, -1.62], [1.12, -1.57], [1.11, -0.8], [1.08, -0.1], [0.8, 0.55], [0, 0.75]]);
// 별 선글라스 알 · 테 (머리 관절 기준 칸 · 반지름 1 별, 끝이 살짝 둥근 다섯 꼭지)
const STAR = Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.48 : 1; return [Math.cos(a) * r, Math.sin(a) * r]; });
const starLens = () => (GC.starLens ||= (() => {
  const sh = new THREE.Shape(); STAR.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 2 });
})());
const starFrame = () => (GC.starFrame ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(STAR.map(([x, y]) => new THREE.Vector3(x * 1.08, y * 1.08, 0)), true, 'catmullrom', 0.1), 80, 0.07, 5, true));
// 둥근 사각 안경테 (머리 관절 기준 칸 · 눈 하나): 가로로 조금 긴 둥근 사각형을 따라가는 가는 관
const roundRectFrame = () => (GC.rrFrame ||= (() => {
  const w = 1.75, h = 1.42, r = 0.62, pts = [];
  for (const [cx, cy, a0] of [[w - r, h - r, 0], [-(w - r), h - r, Math.PI / 2], [-(w - r), -(h - r), Math.PI], [w - r, -(h - r), Math.PI * 1.5]])
    for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.15, 6, true);
})());
// 민소매 윗단 높이 (몸 관절 기준, 정면 각도 a): 가운데가 깊게 파인 U넥 · 어깨 · 뒤판은 목둘레까지
function tankEdge(a) {
  const A = Math.abs(a), top = NECKLINE_Y - 0.03;
  const dip = (c, hw, d, p = 1) => Math.max(0, 1 - ((A - c) / hw) ** 2) ** p * d;
  // 앞만 U넥으로 파고 어깨 · 옆 · 뒤는 목둘레까지 덮음 (팔은 몸통 옆에서 따로 나옴 → 어깨 위로 맨살 줄이 안 보이게)
  return top - dip(0, 0.4, 1.3, 0.8); // U넥: 좁고 얕게
}
// 셔츠 카라: 목을 세워 감싸는 깃 + 앞 가운데에서 양쪽으로 접혀 내려온 뾰족한 깃
//  mat: 깃 재질 (무늬 셔츠 · 없으면 c)
function shirtCollar(add, body, c, mat = c, spread = 1) {
  add(body, wrapGeo('collarStand', { y0: 6.05, y1: 6.75, gap: () => 0.18, k: () => 1.0, ny: 3, nu: 30 }), mat, 0, 0.18, 0, 1.06, 1, 1.08);
  for (const sx of [-1, 1]) {
    const leaf = (v) => { const w = mix(0.04, 0.42 * spread, v ** 0.7); return sx > 0 ? [0.03, 0.03 + w] : [-0.03 - w, -0.03]; };
    add(body, torsoPatch(`shirtCollar${sx}${spread}`, 5.25, 6.4, leaf, 1.04, 8, 4), mat, 0, 0, 0, 1);
    // 깃 가장자리 그늘 (흰 깃이 흰 몸판 위에서도 보이게)
    add(body, torsoPatch(`shirtCollarEdge${sx}${spread}`, 5.2, 6.4, (v) => { const [a, b] = leaf(v); return sx > 0 ? [b - 0.01, b + 0.03] : [a - 0.03, a + 0.01]; }, 1.036, 8, 2), shade(c, -0.14), 0, 0, 0, 1);
  }
}
// 아우터 소매 (회전체): 윗옷 소매 모양을 k 배 굵게 · puff 가 있으면 가로 퀼팅 칸 (부풀고 솔기에서 들어감)
//  ky: 관절 아래 길이 배율 (걷어 올린 소매 < 1 < 손등을 덮는 소매) · 무늬가 몸판과 같은 굵기로 감기게 uv 세로 = 높이
function sleeveGeo(key, pts, k, puff = 0, ky = 1) {
  return (GC[`sl_${key}_${ky}`] ||= (() => {
    const src = spline(stretch(pts, ky)).getSpacedPoints(30);
    const g = new THREE.LatheGeometry(src.map((p) => new THREE.Vector2(p.x * k * (puff && p.x > 0.3 ? 1 + 0.08 * Math.abs(Math.sin(p.y * puff * 1.6)) ** 0.6 : 1), p.y)), 16);
    return stripeUV(g);
  })());
}
// 몸통을 감싸는 옷 + 무늬가 몸판과 같은 굵기로 감기게 uv 세로 = 높이 (체크 · 줄무늬 껍질)
const wrapY = (key, opt) => (GC[`wy_${key}`] ||= stripeUV(wrapGeo(key, opt).clone(), STRIPE_H * PROP.human.bodyK));
// 몸통 겉면을 따라가는 띠 (멜빵끈): path = [[phi, y], …] 를 지나는 곡선 · 폭 w · 반지름 배율 k · 겉면을 봄
function surfRibbon(key, path, w, k) {
  return (GC[`rb_${key}`] ||= (() => {
    const curve = new THREE.SplineCurve(path.map(([a, y]) => new THREE.Vector2(a, y))), N = 48, pos = [], idx = [];
    const P = (a, y) => torsoPoint(a, y, k, new THREE.Vector3()), n = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      const c = curve.getPointAt(i / N), d = curve.getTangentAt(i / N), p = P(c.x, c.y);
      const da = P(c.x + 0.01, c.y).sub(p), dy = P(c.x, c.y + 0.01).sub(p);
      n.crossVectors(da, dy).normalize(); t.copy(da).multiplyScalar(d.x).add(dy.clone().multiplyScalar(d.y)).normalize();
      side.crossVectors(n, t).normalize().multiplyScalar(w / 2);
      pos.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z);
      if (i < N) {
        const a = i * 2, flip = side.clone().cross(t).dot(n) < 0;
        idx.push(...(flip ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]));
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 패딩 광택: 겉면 위 반투명 밝은 결 (위쪽 칸 윗부분이 반짝)
const glossCache = new Map();
function gloss(c) {
  if (!glossCache.has(c)) glossCache.set(c, charMat({ color: new THREE.Color(c).offsetHSL(0, -0.05, 0.22), transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  return glossCache.get(c);
}
// 싸피 로고: 파란 버블체 SSAFY (흰 테두리) + 둘레의 짧은 방사형 선 (투명 바탕)
let logoM = null;
function logoMat() {
  if (logoM) return logoM;
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.translate(W / 2, H / 2);
  g.strokeStyle = '#3a8ee6'; g.lineCap = 'round'; g.lineWidth = 5;
  for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; g.beginPath(); g.moveTo(Math.cos(a) * 92, Math.sin(a) * 44); g.lineTo(Math.cos(a) * 112, Math.sin(a) * 56); g.stroke(); }
  g.font = '900 64px "Arial Rounded MT Bold", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 16; g.strokeStyle = '#ffffff'; g.strokeText('SSAFY', 0, 4);
  g.fillStyle = '#2f7fdc'; g.fillText('SSAFY', 0, 4);
  g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillText('SSAFY', -2, 0);
  g.fillStyle = '#2f7fdc'; g.fillText('SSAFY', 0, 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (logoM = charMat({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}
// 둥근 삼각 귀 (밑변 반지름 1, 높이 1 기준): 끝이 뾰족하지 않고 둥글게
const EAR = [[0, -0.5], [0.95, -0.46], [0.8, -0.05], [0.45, 0.32], [0, 0.5]];
// 굵기가 이어지는 굽은 관 (꼬리): 점 pts 를 지나는 곡선 + 점마다 반지름 rs, 양 끝은 둥글게 닫힘
//  withUv: 그림(머리결)을 입힐 uv 도 만듦 (가로 = 둘레 · 세로 = 길이) · 둘레 이음매 점은 uv 가 달라 합치지 않음
function taperTube(key, pts, rs, seg = 40, rad = 14, withUv = false) {
  return (GC[`tt_${key}`] ||= (() => {
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
    const frames = curve.computeFrenetFrames(seg, false), pos = [], uv = [], idx = [];
    const rAt = (t) => { const f = t * (rs.length - 1), i = Math.min(rs.length - 2, Math.floor(f)), u = f - i; return rs[i] + (rs[i + 1] - rs[i]) * (u * u * (3 - 2 * u)); };
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, c = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i];
      const cap = Math.sqrt(Math.max(0, 1 - Math.max(0, Math.abs(t - 0.5) * 2 - 0.88) / 0.12)); // 양 끝 12% 에서 둥글게 오므림
      const r = rAt(t) * cap;
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * TAU, cx = Math.cos(a) * r, sy = Math.sin(a) * r;
        pos.push(c.x + N.x * cx + B.x * sy, c.y + N.y * cx + B.y * sy, c.z + N.z * cx + B.z * sy);
        uv.push(j / rad, 1 - t);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
      const p = i * (rad + 1) + j, q = p + rad + 1;
      idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g = mergeVertices(g, 1e-5); g.computeVertexNormals();
    return g;
  })());
}

const stripeCache = new Map();
// 무늬 천 (단색 칸 · 칸 경계가 번지지 않게 가까운 픽셀로): 깅엄 잔체크 · 플란넬 큰 체크 · 링거 줄무늬 · 핀스트라이프
//  몸판 (uv 가로 = 둘레, 세로 = 높이) · 소매 (둘레가 짧음) 마다 반복 수를 따로 → 칸 크기가 비슷해 보이게
function flatMat(key, w, h, draw, repeat, nearest = true) {
  const k = `${key}|${repeat}`;
  if (!texCache.has(k)) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
    if (nearest) t.magFilter = THREE.NearestFilter;
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
const mixHex = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
const PATTERN_REPEAT = { ribbonblouse: { torso: [64, 1], sleeve: [18, 1] }, cardigan: { sleeve: [18, 34] }, dotdress: { torso: [12, 6], sleeve: [5, 5] }, stripedress: { sleeve: [8, 1] }, princessdress: { torso: [40, 1], sleeve: [14, 1] }, gingham: { torso: [17, 9], sleeve: [6, 10], collar: [3, 2] }, flannel: { torso: [7, 4.6], sleeve: [2.6, 5] }, ringer: { torso: [1, 4.2], sleeve: [1, 4.6] } };
// 아이템 무늬 재질 (where: torso · sleeve) · 무늬 없는 옷이면 null
function patternMat(it, where) {
  const rep = PATTERN_REPEAT[it.style]?.[where], [a, b, c] = it.colors;
  if (!rep) return null;
  if (it.style === 'ribbonblouse') return c ? vstripeMat([a, a, a, a, c], rep[0]) : null;
  if (it.style === 'cardigan') return knitTileMat(a, rep);
  if (it.style === 'dotdress') return it.paint ? vstripeMat([a, a, a, b], where === 'sleeve' ? 12 : 30) : dotsMat(a, b, rep);
  if (it.style === 'stripedress') return vstripeMat([a, a, b, a, a, c], rep[0]);
  if (it.style === 'princessdress') return vstripeMat([a, a, shade(a, -0.07)], rep[0]);
  if (it.style === 'gingham') return flatMat(`gingham${a}${b}`, 2, 2, (g) => { // 하늘 · 흰 잔체크: 겹친 칸은 진하게, 한 줄만 지나는 칸은 중간 색
    g.fillStyle = b; g.fillRect(0, 0, 2, 2); g.fillStyle = mixHex(a, b, 0.45); g.fillRect(1, 0, 1, 1); g.fillRect(0, 1, 1, 1); g.fillStyle = a; g.fillRect(1, 1, 1, 1);
  }, rep);
  if (it.style === 'flannel') return flatMat(`flannel${a}${b}${c}`, 8, 8, (g) => { // 검정 · 흰 · 회색 큰 체크
    g.fillStyle = b; g.fillRect(0, 0, 8, 8); g.fillStyle = c; g.fillRect(0, 0, 4, 8); g.fillRect(0, 0, 8, 4); g.fillStyle = a; g.fillRect(0, 0, 4, 4);
  }, rep);
  return flatMat(`ringer${a}${b}${c}`, 1, 4, (g) => { // 아이보리 바탕에 하늘 · 버건디 줄이 번갈아
    g.fillStyle = a; g.fillRect(0, 0, 1, 4); g.fillStyle = b; g.fillRect(0, 1, 1, 1); g.fillStyle = c; g.fillRect(0, 3, 1, 1);
  }, rep);
}
// 핀스트라이프 (바지 · 둘레를 따라 가는 흰 세로줄)
const pinMat = (a, b) => flatMat(`pin${a}${b}`, 16, 4, (g) => { g.fillStyle = a; g.fillRect(0, 0, 16, 4); g.fillStyle = b; g.fillRect(0, 0, 1, 4); }, [26, 1], false);
function stripeMat(a, b) {
  const key = a + b;
  if (!stripeCache.has(key)) {
    const c = document.createElement('canvas'); c.width = 8; c.height = 64;
    const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(0, i * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    stripeCache.set(key, charMat({ map: t }));
  }
  return stripeCache.get(key);
}

// ============================================================
//  사람 얼굴 그림
//  머리 앞쪽 곡면(가로 ±54°, 세로 65°~137°)에 입히는 캔버스. 그릴 때는 칸 단위 (x, y) 를 씀
//  (x: 오른쪽 +, y: 머리 중심 기준 위 +) · 눈·입·눈썹·볼 모양별로 한 장씩 만들어 같이 씀
// ============================================================
const FACE = { phi: 2.2, t0: Math.PI * 0.36, tl: Math.PI * 0.42, W: 512, H: 353 };
// 턱까지 내려오는 얼굴 꾸밈 (수염): 얼굴 그림 아랫선(140°) 아래 턱 앞까지 (155°) 더 덮는 곡면 · 그림 좌표도 이 범위로 (pngFaceAt low)
const FACE_LOW = { ...FACE, tl: Math.PI * 0.5 }, LOW_DECOS = new Set(['mustache']);
const faceGeo = (low) => (GC[low ? 'faceLow' : 'face'] ||= warpHead(new THREE.SphereGeometry(1, 36, low ? 26 : 22, Math.PI / 2 - FACE.phi / 2, FACE.phi, FACE.t0, low ? FACE_LOW.tl : FACE.tl)));
// 동물 둥근 머리 앞면 (얼굴 꾸밈 그림 · 사람 얼굴 그림과 같은 uv · 머리 모양만 공)
const animalFaceGeo = (low) => (GC[low ? 'animalFaceLow' : 'animalFace'] ||= new THREE.SphereGeometry(1, 36, low ? 26 : 22, Math.PI / 2 - FACE.phi / 2, FACE.phi, FACE.t0, low ? FACE_LOW.tl : FACE.tl));

// 동숲 머리: 정수리까지 넓고 둥근 모양
//  yn = 머리 중심 기준 높이 / 세로 반지름 (-1 턱 ~ 1 정수리) → 가로 배율 (앞뒤는 그 60%)
//  머리·얼굴 그림·머리카락에 똑같이 적용해서 서로 어긋나지 않음
const squircle = (yn, p) => (1 - Math.abs(yn) ** p) ** (1 / p);
const headW = (yn) => {
  yn = THREE.MathUtils.clamp(yn, -0.999, 0.999);
  const c = Math.sqrt(1 - yn * yn);
  return Math.min(1.4, squircle(yn, yn > 0 ? 2.3 : 3.0) / c) * (1 + 0.04 * Math.exp(-(((yn + 0.35) / 0.35) ** 2)));
};
// 위에서 본 단면도 둥근 사각: 앞얼굴·옆면은 평평하게, 볼 쪽 모서리는 통통하게 (c, s = 가로 방향의 cos, sin)
const HEAD_BOX = 3.2;
const headBox = (c, s) => (Math.abs(c) ** HEAD_BOX + Math.abs(s) ** HEAD_BOX) ** (-1 / HEAD_BOX);
function warpHead(g) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), w = headW(p.getY(i));
    const b = r > 1e-6 ? headBox(x / r, z / r) : 1;
    p.setX(i, x * w * b); p.setZ(i, z * (1 + (w - 1) * 0.6) * b);
  }
  g.computeVertexNormals();
  return g;
}
const headGeo = () => (GC.head ||= (() => { const g = new THREE.SphereGeometry(1, 40, 28); g.deleteAttribute('uv'); g.deleteAttribute('normal'); return warpHead(mergeVertices(g)); })());
// 머리 위 (x, y) 칸 → 캔버스 픽셀 [px, py, 가로 배율, 세로 배율]
function facePx(x, y, F = FACE) {
  const [rx, ry] = PROP.human.head3, clamp = THREE.MathUtils.clamp;
  const th = Math.acos(clamp(y / ry, -1, 1));
  const d = Math.asin(clamp(x / (rx * Math.sin(th)), -1, 1));
  return [((d + F.phi / 2) / F.phi) * F.W, ((th - F.t0) / F.tl) * F.H, F.W / (F.phi * rx * Math.sin(th)), F.H / (F.tl * ry)];
}
// (x, y) 자리에 칸 단위 좌표를 깔고 그림 (그 안에서는 아래가 +) · k: 그 안의 그림 크기 배율
function faceAt(g, x, y, draw, k = 1) {
  const [px, py, sx, sy] = facePx(x, y);
  g.save(); g.translate(px, py); g.scale(sx * k, sy * k); draw(); g.restore();
}
// 눈·눈썹 자리: 모양별 좌표(옛 얼굴 기준)를 서로 더 넓게 · 조금 아래로 · 크게 옮겨 그림
const EYE = { spread: 1.18, drop: -0.3, k: 1.3 };
// 사람 주민의 그려진 눈 높이 (m, 키 1.7 기준 · 콩알 눈 가운데) → 1인칭 눈높이 FP_EYE 가 이 값을 따라야 함 (tests/firstPerson.test.js)
export const EYE_HEIGHT = (() => { const P = PROP.human; return (P.head + (P.hc - 0.45 + EYE.drop) * P.headK) * (1.7 / P.headTop); })();

const _headC = new THREE.Vector3(), _headUp = new THREE.Vector3(), _headQ = new THREE.Quaternion();
const LASH = '#24150e', TAU = Math.PI * 2, PI = Math.PI;
// 가로 타원 블러셔 볼 (같은 모양 · 자리, 색 · 진하기만 다름): [가운데, 가장자리] RGB, 진하기 배율 (없으면 1) · 가장자리 바깥은 투명
const BLUSH = { softPink: ['244,166,180', '248,198,206'], apricot: ['242,160,140', '247,194,176'], strawberryMilk: ['242,154,168', '248,196,204', 1.15] };
const blushA = (a, k = 1) => Math.min(1, a * k).toFixed(2);
function drawFace(g, look, closed) {
  const ell = (x, y, rx, ry, fill) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fillStyle = fill; g.fill(); };
  const arc = (x, y, rx, ry, a0, a1, w, col = LASH) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, a0, a1); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
  const line = (x0, y0, x1, y1, w, col = LASH) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
  // 하트 (아래가 뾰족) · 네 갈래 반짝이
  const heart = (x, y, s, fill) => {
    g.beginPath(); g.moveTo(x, y + 0.45 * s);
    g.bezierCurveTo(x - 1.1 * s, y - 0.2 * s, x - 0.5 * s, y - 1.0 * s, x, y - 0.45 * s);
    g.bezierCurveTo(x + 0.5 * s, y - 1.0 * s, x + 1.1 * s, y - 0.2 * s, x, y + 0.45 * s);
    g.fillStyle = fill; g.fill();
  };
  const spark = (x, y, s) => {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i * PI) / 4 - PI / 2, r = i % 2 ? s * 0.28 : s; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#ffffff'; g.fill();
  };

  const eyeAt = (x, y, draw) => faceAt(g, x * EYE.spread, y + EYE.drop, draw, EYE.k);
  // 콩알 눈 (기본)
  const dot = (sx) => eyeAt(sx * 1.9, -0.45, () => { ell(0, 0, 0.5, 0.68, '#2b1d14'); ell(0.17, -0.26, 0.19, 0.19, '#ffffff'); });
  const dotShut = (sx) => eyeAt(sx * 1.9, -0.45, () => arc(0, -0.2, 0.5, 0.32, PI * 0.12, PI * 0.88, 0.2));
  // 반짝 눈: 흰자 + 그라데이션 눈동자 + 반사광 둘 + 굵은 윗속눈썹
  const bigShine = () => { ell(0.34, -0.42, 0.36, 0.4, '#ffffff'); ell(-0.36, 0.66, 0.16, 0.16, '#ffffff'); };
  const big = (sx, shine = bigShine) => eyeAt(sx * 2.05, -0.55, () => {
    g.save();
    ell(0, 0, 1.1, 1.42, '#ffffff');
    g.clip();
    const gr = g.createLinearGradient(0, -1.3, 0, 1.4);
    gr.addColorStop(0, '#21130c'); gr.addColorStop(0.55, '#6a4127'); gr.addColorStop(1, '#c08a5a');
    ell(0, 0.14, 0.98, 1.3, gr);
    ell(0, 0.22, 0.48, 0.7, '#160c07');
    shine();
    g.restore();
    arc(0, 0.12, 1.2, 1.52, PI * 1.06, PI * 1.94, 0.3);
    line(sx * 1.08, -0.62, sx * 1.45, -0.98, 0.2);
  });
  const bigShut = (sx) => eyeAt(sx * 2.05, -0.55, () => { arc(0, -0.35, 1.08, 0.5, PI * 0.08, PI * 0.92, 0.26); line(sx * 1.0, -0.05, sx * 1.35, -0.25, 0.17); });
  // 웃는 눈 ∩
  const happy = (sx) => eyeAt(sx * 1.95, -0.4, () => arc(0, 0.3, 0.7, 0.6, PI * 1.1, PI * 1.9, 0.26));
  // 졸린 눈: 납작한 눈 + 눈꺼풀
  const sleepy = (sx) => eyeAt(sx * 1.9, -0.45, () => { ell(0, 0.12, 0.55, 0.3, '#2b1d14'); arc(0, 0.2, 0.62, 0.4, PI * 1.08, PI * 1.92, 0.16); });
  // ── 성형외과 눈 (eyeItem) ──
  // 별빛 눈: 반짝 눈에 별 반사광
  const starry = (sx) => big(sx, () => { spark(0.3, -0.4, 0.72); spark(-0.4, 0.62, 0.3); });
  // 속눈썹 눈: 큰 콩알 눈 + 바깥쪽 속눈썹 셋
  const lashes = (sx, y) => { line(sx * 0.2, y - 0.8, sx * 0.3, y - 1.2, 0.14); line(sx * 0.45, y - 0.66, sx * 0.72, y - 1.02, 0.14); line(sx * 0.63, y - 0.42, sx * 0.98, y - 0.66, 0.14); };
  const lash = (sx) => eyeAt(sx * 1.95, -0.45, () => {
    ell(0, 0, 0.62, 0.8, '#2b1d14'); ell(0.2, -0.3, 0.22, 0.22, '#ffffff'); ell(-0.18, 0.32, 0.09, 0.09, '#ffffff');
    arc(0, 0.06, 0.72, 0.9, PI * 1.08, PI * 1.92, 0.18); lashes(sx, 0);
  });
  const lashShut = (sx) => eyeAt(sx * 1.95, -0.45, () => { arc(0, -0.2, 0.62, 0.36, PI * 0.1, PI * 0.9, 0.22); line(sx * 0.5, 0.12, sx * 0.78, 0.36, 0.13); line(sx * 0.18, 0.2, sx * 0.26, 0.48, 0.13); });
  // 하트 눈
  const heartEye = (sx) => eyeAt(sx * 1.95, -0.4, () => { heart(0, 0.1, 0.95, '#e8435f'); ell(-0.28, -0.25, 0.16, 0.12, 'rgba(255,255,255,0.85)'); });
  // 시크한 눈: 바깥쪽이 올라간 눈꺼풀이 눈동자 위를 덮음
  const cool = (sx) => eyeAt(sx * 1.95, -0.4, () => {
    g.save(); g.beginPath(); g.moveTo(-sx * 0.9, -0.02); g.lineTo(sx * 0.95, -0.32); g.lineTo(sx * 0.95, 1.2); g.lineTo(-sx * 0.9, 1.2); g.closePath(); g.clip();
    ell(0, 0.08, 0.6, 0.6, '#2b1d14'); ell(sx * 0.18, -0.02, 0.15, 0.15, '#ffffff');
    g.restore();
    line(-sx * 0.72, -0.05, sx * 0.82, -0.3, 0.22); line(sx * 0.78, -0.29, sx * 1.1, -0.52, 0.16);
  });
  const coolShut = (sx) => eyeAt(sx * 1.95, -0.4, () => line(-sx * 0.72, 0.12, sx * 0.85, -0.08, 0.2));
  // ── 참고 사진 눈 (크기는 사진의 "두 눈 사이 거리 대비" 비율을 따름: 너비 ≈ 0.34 · 초롱 눈 높이 ≈ 0.48 · 감은 눈 굵기 ≈ 0.09)
  //   두 눈 사이 거리는 기본 눈과 같음 (얼굴 너비 대비 사진과 같은 0.43)
  // 음영: 위는 어둡고 (눈꺼풀 그늘) 아래로 밝아지는 세로 그라데이션 · soft: 가장자리를 살짝 흐림 (사진처럼 둥글게 보이게)
  const shadeV = (y0, y1, col, top = -0.1, bottom = 0.08) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, shade(col, top)); gr.addColorStop(0.5, col); gr.addColorStop(1, shade(col, bottom));
    return gr;
  };
  const soft = (draw) => { g.save(); g.filter = 'blur(0.7px)'; draw(); g.restore(); };
  // 초롱 눈 (갈색 · 초록): 세로로 긴 눈동자에 위쪽 구멍 + 오른쪽 가운데 틈 → "e" 모양 (두 눈 같은 방향 · 구멍과 틈은 피부가 비침)
  const acorn = (sx, col, rim) => eyeAt(sx * 2.0, -0.5, () => {
    soft(() => { ell(0, 0, 0.65, 1.07, shadeV(-1.07, 1.07, rim, -0.08, 0.04)); ell(0, 0, 0.58, 1.0, shadeV(-1.0, 1.0, col, -0.14, 0.1)); });
    // 아래쪽 반사 (눈동자 아래가 은은하게 밝음)
    g.save(); ell(0, 0, 0.58, 1.0, 'rgba(0,0,0,0)'); g.clip(); ell(0, 0.62, 0.42, 0.3, 'rgba(255,245,230,0.22)'); g.restore();
    g.save(); g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(0.28, 0.05); g.lineTo(0.7, -0.12); g.lineTo(0.7, 0.23); g.closePath(); g.fill();
    g.restore();
    soft(() => ell(0, -0.29, 0.24, 0.21, '#fbf8f1'));
  });
  // 가운데가 두껍고 끝이 가는 눈 선: up = ∩ (웃으며 감은 눈) · 아니면 ︶
  const crescent = (y, w, h, t, col, up) => {
    g.beginPath();
    if (up) { g.ellipse(0, y, w, h, 0, PI, TAU); g.ellipse(0, y, w * 0.94, h - t, 0, TAU, PI, true); }
    else { g.ellipse(0, y, w, h, 0, 0, PI); g.ellipse(0, y, w * 0.94, h - t, 0, PI, 0, true); }
    g.closePath(); g.fillStyle = shadeV(up ? y - h : y, up ? y : y + h, col, 0.08, -0.08);
    g.save(); g.filter = 'blur(0.5px)'; g.fill(); g.restore();
  };
  // 눈두덩: 눈 위로 볼록한 눈꺼풀 · 위쪽은 밝은 하이라이트 → 눈 선 가까이는 그늘 (사진처럼 둥글게 솟아 보임)
  //  bottom: 아랫선이 아래로 처지는 정도 · col: 그늘 색
  const lidCap = (y, w, h, bottom, col) => {
    const gr = g.createLinearGradient(0, y - h, 0, y + bottom);
    gr.addColorStop(0, 'rgba(255,252,246,0)'); gr.addColorStop(0.3, 'rgba(255,252,246,0.55)'); gr.addColorStop(0.7, 'rgba(255,252,246,0.2)'); gr.addColorStop(1, col);
    g.save(); g.filter = 'blur(1px)';
    g.beginPath(); g.ellipse(0, y, w, h, 0, PI, TAU); g.ellipse(0, y, w, bottom, 0, 0, PI); g.fillStyle = gr; g.fill();
    g.restore();
  };
  // 색은 참고 사진에서 뽑음: 눈 선은 부드러운 갈색 · 눈두덩은 살구빛 베이지
  const BEIGE = 'rgba(150,100,60,0.15)', PEACH = 'rgba(205,150,100,0.34)', BROWN = '#8a6f5a';
  // 방긋 감은 눈: 납작하고 굵은 ∩ · 싱글벙글 눈: 조금 더 둥글고 바깥쪽이 더 올라간 ∩
  const beam = (sx) => eyeAt(sx * 1.95, -0.35, () => { g.save(); g.rotate(-sx * 0.12); lidCap(0.22, 0.6, 0.72, 0.02, BEIGE); crescent(0.3, 0.63, 0.48, 0.4, '#886d5a', true); g.restore(); });
  const grin = (sx) => eyeAt(sx * 1.95, -0.38, () => { g.save(); g.rotate(-sx * 0.2); lidCap(0.2, 0.62, 0.74, 0.02, BEIGE); crescent(0.3, 0.65, 0.5, 0.36, '#886e5b', true); g.restore(); });
  // 편안히 감은 눈: 눈두덩 아래 납작하고 굵은 ︶ · 속눈썹 감은 눈: 복숭아빛 눈두덩 + 가는 ︶ + 양 끝이 말려 올라간 속눈썹
  const calm = (sx) => eyeAt(sx * 1.95, -0.4, () => { lidCap(-0.3, 0.58, 0.55, 0.12, BEIGE); crescent(-0.3, 0.56, 0.3, 0.27, '#846a57', false); });
  const dreamy = (sx) => eyeAt(sx * 1.95, -0.4, () => {
    lidCap(-0.3, 0.54, 0.58, 0.12, PEACH);
    g.beginPath(); g.ellipse(0, -0.3, 0.54, 0.12, 0, PI * 0.02, PI * 0.98); g.lineWidth = 0.13; g.strokeStyle = BROWN; g.stroke();
    g.beginPath(); g.moveTo(sx * 0.52, -0.27); g.quadraticCurveTo(sx * 0.64, -0.28, sx * 0.7, -0.44); g.lineWidth = 0.09; g.stroke();
    g.beginPath(); g.moveTo(-sx * 0.52, -0.27); g.quadraticCurveTo(-sx * 0.6, -0.28, -sx * 0.63, -0.39); g.lineWidth = 0.08; g.stroke();
  });
  // 나른한 파란 눈 · 도도한 호박색 눈: 볼록한 눈두덩 + 굵은 윗눈꺼풀 선(끝이 아래로 말림)이 눈동자 위쪽을 덮음
  //  R: 눈동자 반지름 · hook = [안쪽, 바깥쪽] 말림 길이 · inner: 눈동자 안쪽 색 (없으면 동공)
  const halfLid = (sx, col, rim, inner, hook, pupil, R = 0.54) => eyeAt(sx * 1.95, -0.4, () => {
    const L = 0.56, ye = 0.1, ya = -0.28, y0 = 0.42; // 눈꺼풀 선: 양 끝 ye · 가운데 ya
    const lid = () => { g.moveTo(-sx * L, ye); g.quadraticCurveTo(0, 2 * ya - ye, sx * L, ye); };
    lidCap(ya + 0.05, L, 0.6, 0.04, PEACH);
    g.save(); g.beginPath(); lid(); g.lineTo(sx * L, 1.5); g.lineTo(-sx * L, 1.5); g.closePath(); g.clip();
    soft(() => {
      ell(0, y0, R, R * 1.3, shadeV(y0 - R * 1.3, y0 + R * 1.3, rim, -0.08, 0.04)); ell(0, y0, R * 0.83, R * 1.12, shadeV(y0 - R * 1.12, y0 + R * 1.12, col, -0.16, 0.08));
      if (pupil) ell(0, y0 + 0.08, R * 0.39, R * 0.5, shadeV(y0 - R * 0.4, y0 + R * 0.6, pupil, -0.12, 0.06)); else ell(0, y0 + 0.05, R * 0.48, R * 0.62, shadeV(y0 - R * 0.6, y0 + R * 0.7, inner, -0.1, 0.08));
    });
    // 눈꺼풀이 드리운 그늘 (눈꺼풀 선 바로 아래)
    g.save(); g.translate(0, 0.1); g.beginPath(); lid(); g.lineWidth = 0.3; g.strokeStyle = 'rgba(90,55,30,0.2)'; g.filter = 'blur(1.2px)'; g.stroke(); g.restore();
    ell(sx * R * 0.35, y0 - R * 0.4, 0.1, 0.1, '#ffffff');
    g.restore();
    g.save(); g.filter = 'blur(0.4px)'; g.beginPath(); lid(); g.lineWidth = 0.18; g.strokeStyle = BROWN; g.stroke(); g.restore();
    for (const [side, len] of [[-1, hook[0]], [1, hook[1]]]) {
      g.beginPath(); g.moveTo(side * sx * L * 0.98, ye - 0.01); g.quadraticCurveTo(side * sx * (L + len * 0.35), ye, side * sx * (L + 0.02 + len * 0.25), ye + len); g.lineWidth = 0.13; g.strokeStyle = BROWN; g.stroke();
    }
  });
  const lidShut = (sx) => eyeAt(sx * 1.95, -0.4, () => { lidCap(-0.2, 0.66, 0.55, 0.1, BEIGE); crescent(-0.2, 0.64, 0.18, 0.14, BROWN, false); });
  // 또렷한 속눈썹 눈 (두 번째 참고 사진 · 노을빛을 피부색 기준으로 걷어 낸 색): 진한 테두리 안 흰자 + 코 쪽으로 살짝 치우친 큰 회녹색 눈동자
  //  (바깥쪽이 밝음) + 굵은 윗속눈썹 · 바깥 끝 속눈썹 둘 · 크기는 두 눈 사이 대비 너비 0.42 · 높이 0.46 (세로로 긴 눈)
  const doe = (sx) => eyeAt(sx * 1.95, -0.4, () => {
    const ix = -sx * 0.1, iy = -0.06;
    soft(() => ell(0, 0, 0.7, 1.0, '#57331f'));
    g.save(); ell(0, 0, 0.6, 0.89, '#fbf6f0'); g.clip();
    const gr = g.createRadialGradient(ix + sx * 0.3, iy + 0.2, 0.05, ix, iy, 0.8);
    gr.addColorStop(0, '#9a9d98'); gr.addColorStop(0.45, '#5d6352'); gr.addColorStop(1, '#3a4030');
    soft(() => { ell(ix, iy, 0.55, 0.84, gr); ell(ix - sx * 0.05, iy - 0.05, 0.27, 0.44, '#2f3327'); });
    soft(() => ell(0, -0.82, 0.84, 0.42, 'rgba(45,30,20,0.3)')); // 윗눈꺼풀 그늘
    g.restore();
    g.save(); g.filter = 'blur(0.4px)'; g.strokeStyle = '#3e1f12';
    g.beginPath(); g.ellipse(0, 0.03, 0.7, 1.02, 0, PI * 1.08, PI * 1.92); g.lineWidth = 0.26; g.stroke();
    g.beginPath(); g.moveTo(sx * 0.54, -0.72); g.quadraticCurveTo(sx * 0.78, -0.82, sx * 0.92, -1.04); g.lineWidth = 0.13; g.stroke();
    g.beginPath(); g.moveTo(sx * 0.67, -0.46); g.quadraticCurveTo(sx * 0.9, -0.52, sx * 1.04, -0.7); g.lineWidth = 0.12; g.stroke();
    g.restore();
  });
  // 맑은 초록 눈 (세 번째 참고 사진): 동그란 흰자 + 윗눈꺼풀에 걸친 큰 초록 눈동자 (가장자리 진하고 가운데가 밝음 · 반사광 없음)
  //  + 가는 갈색 윗눈꺼풀 선 (코 쪽 끝은 눈 가운데 높이, 바깥 끝은 속눈썹 한 가닥으로 말려 올라감) + 바깥쪽을 따라 내려오는 가는 선
  //  · 크기는 두 눈 사이 대비 너비 0.42 · 높이 0.44 (머리 곡면에 입힌 모습 기준)
  const sage = (sx) => eyeAt(sx * 1.95, -0.4, () => {
    const W = 0.7, H = 0.88, ix = -sx * 0.06, iy = -0.12;
    g.save(); ell(0, 0, W, H, '#f7f4ee'); g.clip();
    const gr = g.createRadialGradient(ix, iy + 0.05, 0.05, ix, iy, 0.68);
    gr.addColorStop(0, '#93ad95'); gr.addColorStop(0.6, '#7a9580'); gr.addColorStop(1, '#55705d');
    soft(() => { ell(ix, iy, 0.5, 0.68, gr); ell(ix, iy, 0.18, 0.25, '#3e5446'); });
    soft(() => ell(0, -H, W * 1.1, 0.26, 'rgba(60,40,28,0.2)')); // 윗눈꺼풀 그늘
    g.restore();
    const lw = W * 1.02, lh = H * 1.04, ly = 0.02, ox = sx * lw * Math.cos(PI * 0.1), oy = ly - lh * Math.sin(PI * 0.1);
    g.save(); g.filter = 'blur(0.4px)'; g.lineCap = 'round';
    g.strokeStyle = '#5a3328';
    g.beginPath(); g.ellipse(0, ly, lw, lh, 0, sx > 0 ? PI : PI * 1.1, sx > 0 ? PI * 1.9 : PI * 2); g.lineWidth = 0.18; g.stroke();
    g.beginPath(); g.moveTo(ox, oy); g.quadraticCurveTo(ox + sx * 0.2, oy - 0.02, ox + sx * 0.3, oy - 0.3); g.lineWidth = 0.1; g.stroke(); // 속눈썹 한 가닥
    g.strokeStyle = '#6b4636';
    g.beginPath(); g.ellipse(0, 0, W, H, 0, sx > 0 ? PI * 1.92 : PI * 0.62, sx > 0 ? PI * 2.38 : PI * 1.08); g.lineWidth = 0.08; g.stroke();
    g.restore();
  });
  // 새침한 남색 눈 (네 번째 참고 사진): 흰자 없이 납작한 남색 반달 (위는 거의 일자인 가는 눈꺼풀 선 · 아래는 깊고 둥긂, 가장자리만 조금 진함)
  //  + 선 위로 둥글게 솟은 크림빛 눈두덩 + 큰 반사광 · 작은 반사광 (두 눈 같은 방향) · 크기는 두 눈 사이 대비 너비 0.45 · 보이는 높이 0.25
  const sassy = (sx) => eyeAt(sx * 1.95, -0.3, () => {
    const L = 0.88, yl = -0.42, D = 1.2; // D: 반달 깊이
    const lid = () => { g.moveTo(-sx * L * 1.02, yl + 0.03); g.quadraticCurveTo(0, yl - 0.1, sx * L * 1.04, yl); };
    // 눈두덩: 선 위로 둥글게 솟은 덮개 · 위는 밝은 크림 → 선 가까이 그늘
    const dg = g.createLinearGradient(0, yl - 0.78, 0, yl);
    dg.addColorStop(0, 'rgba(255,250,236,0.15)'); dg.addColorStop(0.35, 'rgba(255,250,236,0.6)'); dg.addColorStop(0.8, 'rgba(255,248,230,0.35)'); dg.addColorStop(1, 'rgba(150,105,70,0.35)');
    g.save(); g.filter = 'blur(1px)'; g.beginPath(); g.ellipse(0, yl, L * 0.94, 0.78, 0, PI, TAU); g.closePath(); g.fillStyle = dg; g.fill(); g.restore();
    // 눈: 납작한 반달
    const half = () => { g.beginPath(); g.moveTo(-L * 0.93, yl); g.ellipse(0, yl, L * 0.93, D, 0, PI, 0, true); g.closePath(); };
    const gr = g.createLinearGradient(0, yl, 0, yl + D); gr.addColorStop(0, '#2c3280'); gr.addColorStop(0.35, '#3a4196'); gr.addColorStop(1, '#4048a0');
    g.save(); g.filter = 'blur(0.5px)'; half(); g.fillStyle = gr; g.fill(); g.lineWidth = 0.07; g.strokeStyle = '#2a2f74'; g.stroke(); g.restore();
    g.save(); half(); g.clip();
    g.save(); g.translate(-0.12, yl + 0.4); g.rotate(-0.15); ell(0, 0, 0.23, 0.18, '#ffffff'); g.restore();
    ell(0.26, yl + 0.8, 0.1, 0.1, '#ffffff');
    g.restore();
    // 눈꺼풀 선: 가늘고 거의 일자 · 바깥 끝이 눈 밖으로 살짝 나와 조금 올라감
    g.save(); g.filter = 'blur(0.4px)'; g.strokeStyle = '#5a3428'; g.lineCap = 'round';
    g.beginPath(); lid(); g.lineWidth = 0.1; g.stroke();
    g.beginPath(); g.moveTo(sx * L * 1.04, yl); g.quadraticCurveTo(sx * (L + 0.24), yl + 0.02, sx * (L + 0.34), yl - 0.16); g.lineWidth = 0.08; g.stroke();
    g.restore();
  });
  // 곁눈질 갈색 눈 (다섯 번째 참고 사진): 진한 갈색 테두리가 눈 전체를 감쌈 (위가 더 굵음) + 회백색 흰자 (위쪽이 그늘져 어두움)
  //  + 한쪽으로 쏠린 단색 갈색 눈동자 · 작은 동공 (두 눈 같은 방향 · 반사광 없음) + 바깥 위에 작게 말린 속눈썹 둘
  //  · 크기는 두 눈 사이 대비 너비 0.5 · 높이 0.48 (머리 곡면에 입힌 모습 기준)
  const glance = (sx) => eyeAt(sx * 1.95, -0.4, () => {
    const W = 0.92, H = 1.05, ix = 0.35, iy = 0.02;
    g.save(); const sg = g.createLinearGradient(0, -H, 0, H); sg.addColorStop(0, '#c4c4cc'); sg.addColorStop(0.35, '#e4e4e9'); sg.addColorStop(1, '#ededf1');
    ell(0, 0, W, H, sg); g.clip();
    soft(() => { ell(ix, iy, 0.72, 0.86, '#6f4838'); ell(ix, iy, 0.66, 0.8, '#84594a'); ell(ix - 0.04, iy + 0.02, 0.16, 0.19, '#3d2a22'); });
    g.restore();
    g.save(); g.filter = 'blur(0.4px)'; g.strokeStyle = '#563628'; g.lineCap = 'round';
    g.beginPath(); g.ellipse(0, 0, W, H, 0, 0, TAU); g.lineWidth = 0.11; g.stroke();
    g.beginPath(); g.ellipse(0, 0.02, W * 1.01, H * 1.02, 0, PI * 1.08, PI * 1.92); g.lineWidth = 0.17; g.stroke();
    for (const a of [PI * 1.22, PI * 1.06]) { // 바깥 위 속눈썹: 테두리에서 바깥으로 짧게 나와 위로 말림
      const c = Math.cos(a) * -sx, px = sx * Math.abs(c) * W * 1.04, py = Math.sin(a) * H * 1.04;
      g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + sx * 0.16, py + 0.03, px + sx * 0.2, py - 0.1); g.lineWidth = 0.065; g.stroke();
    }
    g.restore();
  });

  // 반짝 동글눈 (몽글몽글 얼굴 · 참고 그림): 크고 동그란 검은 눈 (가장자리는 부드럽게 번짐) + 왼쪽 위 흰 반사광 + 오른쪽 아래 회색 초승달 반사광
  //  (두 눈 같은 방향) · 크기는 두 눈 사이 대비 지름 0.44 (머리 곡면에 입힌 모습 기준)
  const mongle = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    const R = 0.8, Ry = 0.87;
    g.save(); g.filter = 'blur(0.8px)'; ell(0, 0, R, Ry, '#2a2525'); g.restore();
    ell(0, 0, R * 0.95, Ry * 0.95, '#0d0b0b');
    g.save(); g.filter = 'blur(0.3px)';
    g.save(); g.translate(-0.47, -0.2); g.rotate(-0.3); ell(0, 0, 0.19, 0.22, '#ffffff'); g.restore();
    g.beginPath(); g.ellipse(0, 0, R * 0.66, Ry * 0.66, 0, PI * 0.04, PI * 0.42); g.lineWidth = 0.24; g.lineCap = 'round'; g.strokeStyle = '#a89f9f'; g.stroke();
    g.restore();
  });
  const mongleShut = (sx) => eyeAt(sx * 1.95, -0.5, () => { g.lineCap = 'round'; arc(0, -0.25, 0.7, 0.45, PI * 0.12, PI * 0.88, 0.17, '#141010'); });
  // 나른 블루 눈 (여섯 번째 참고 그림): 반짝 동글눈 자리 · 크기 그대로 · 크고 살짝 각진 둥근 눈 + 홍채 위쪽을 덮는 윗눈꺼풀 (나른한 표정)
  //  홍채는 위 남색 → 아래 하늘색 · 진한 동공 · 왼쪽 위 큰 반사광 + 오른쪽 아래 작은 반사광 (두 눈 같은 방향) · 홍채 양옆으로 흰자
  //  굵은 윗속눈썹 선 (바깥 끝이 아래로 처짐 + 짧은 속눈썹 둘) · 가는 아랫속눈썹 (바깥쪽만)
  const SLEEPY_W = 0.86, SLEEPY_LASH = '#2A2A3A';
  const sleepyLid = (sx) => { g.moveTo(-sx * SLEEPY_W, -0.08); g.bezierCurveTo(-sx * 0.55, -0.66, sx * 0.5, -0.7, sx * SLEEPY_W, -0.04); };
  const sleepyBlue = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    const W = SLEEPY_W;
    const shape = () => { g.beginPath(); sleepyLid(sx); g.bezierCurveTo(sx * W * 0.98, 0.58, sx * 0.48, 0.93, 0, 0.93); g.bezierCurveTo(-sx * 0.52, 0.93, -sx * W, 0.52, -sx * W, -0.08); g.closePath(); };
    g.save(); shape(); g.fillStyle = '#FFFFFF'; g.fill(); g.clip();
    soft(() => ell(0, -0.62, W * 1.1, 0.3, '#E2E6EE')); // 윗눈꺼풀 바로 아래 흰자 그늘
    const gr = g.createLinearGradient(0, -0.6, 0, 0.76);
    gr.addColorStop(0, '#3E5A8A'); gr.addColorStop(0.5, '#6E8FBF'); gr.addColorStop(1, '#A9C4E4');
    soft(() => { ell(0, -0.02, 0.6, 0.78, gr); ell(0, 0.04, 0.25, 0.33, '#1E2A44'); });
    soft(() => ell(0, -0.6, W * 1.1, 0.24, 'rgba(30,42,68,0.28)')); // 눈꺼풀이 홍채 위에 드리운 그늘
    g.save(); g.filter = 'blur(0.3px)';
    g.save(); g.translate(-0.24, -0.2); g.rotate(-0.3); ell(0, 0, 0.17, 0.2, '#FFFFFF'); g.restore();
    ell(0.25, 0.42, 0.08, 0.08, '#FFFFFF');
    g.restore();
    g.restore();
    g.save(); g.filter = 'blur(0.35px)'; g.lineCap = 'round'; g.strokeStyle = SLEEPY_LASH;
    g.beginPath(); sleepyLid(sx); g.quadraticCurveTo(sx * (W + 0.12), 0.0, sx * (W + 0.2), 0.16); g.lineWidth = 0.22; g.stroke(); // 바깥 끝이 아래로 처짐
    for (const [x0, y0, x1, y1] of [[0.8, -0.22, 1.12, -0.36], [0.6, -0.44, 0.9, -0.64]]) { g.beginPath(); g.moveTo(sx * x0, y0); g.quadraticCurveTo(sx * (x1 - 0.06), y0 - 0.04, sx * x1, y1); g.lineWidth = 0.09; g.stroke(); }
    g.beginPath(); g.moveTo(sx * W * 0.97, 0.3); g.bezierCurveTo(sx * W * 0.9, 0.62, sx * 0.62, 0.84, sx * 0.36, 0.9); g.lineWidth = 0.06; g.strokeStyle = '#6A6A7A'; g.stroke(); // 아랫속눈썹 (바깥쪽만)
    g.restore();
  });
  // 감으면 굵은 ︶ (바깥 끝이 처지는 윗속눈썹 선 그대로) + 바깥 속눈썹 한 가닥
  const sleepyBlueShut = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    g.save(); g.lineCap = 'round'; g.strokeStyle = SLEEPY_LASH;
    g.beginPath(); g.moveTo(-sx * SLEEPY_W, 0.0); g.quadraticCurveTo(0, 0.42, sx * SLEEPY_W, 0.06); g.quadraticCurveTo(sx * (SLEEPY_W + 0.12), 0.1, sx * (SLEEPY_W + 0.2), 0.22); g.lineWidth = 0.2; g.stroke();
    g.beginPath(); g.moveTo(sx * 0.62, 0.2); g.quadraticCurveTo(sx * 0.74, 0.34, sx * 0.86, 0.46); g.lineWidth = 0.09; g.stroke();
    g.restore();
  });
  // 포근 반달 눈 (일곱 번째 참고 그림): 나른 블루 눈과 같은 자리 · 너비 · 가로로 길고 낮은 반달 (위는 둥글고 아래는 거의 일자 · 편안히 웃듯 살짝 감김)
  //  눈 안을 거의 채우는 흑갈색 눈동자 (아래가 살짝 밝음 · 흰자는 양 끝에만) + 위쪽 작은 반사광 (두 눈 같은 방향)
  //  굵은 윗라인 + 바깥 눈꼬리에서 바깥 위로 뻗는 짧은 속눈썹 셋 (양쪽 대칭) · 아랫라인은 아주 연하게
  const HALF_LINE = '#1E1A1A', HALF_YB = 0.32;
  const halfTop = (sx) => { g.moveTo(-sx * SLEEPY_W, HALF_YB); g.bezierCurveTo(-sx * 0.74, -0.62, sx * 0.74, -0.62, sx * SLEEPY_W, HALF_YB); };
  const halfLashes = (pts) => { for (const [x0, y0, x1, y1] of pts) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1 - Math.sign(x1) * 0.04, y0 - 0.02, x1, y1); g.lineWidth = 0.085; g.stroke(); } };
  const cozyHalfmoon = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    g.save(); g.beginPath(); halfTop(sx); g.quadraticCurveTo(0, HALF_YB + 0.1, -sx * SLEEPY_W, HALF_YB); g.closePath(); g.fillStyle = '#FFFFFF'; g.fill(); g.clip();
    const gr = g.createLinearGradient(0, -0.4, 0, HALF_YB + 0.05);
    gr.addColorStop(0, '#2A2224'); gr.addColorStop(0.55, '#2A2224'); gr.addColorStop(1, '#4A3A38');
    soft(() => ell(0, 0, 0.68, 0.62, gr));
    g.save(); g.filter = 'blur(0.3px)'; ell(-0.18, -0.16, 0.1, 0.1, '#FFFFFF'); g.restore();
    g.restore();
    g.save(); g.filter = 'blur(0.35px)'; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx * SLEEPY_W, HALF_YB); g.quadraticCurveTo(0, HALF_YB + 0.1, -sx * SLEEPY_W, HALF_YB); g.lineWidth = 0.05; g.strokeStyle = 'rgba(30,26,26,0.22)'; g.stroke(); // 아주 연한 아랫라인
    g.strokeStyle = HALF_LINE;
    g.beginPath(); halfTop(sx); g.lineWidth = 0.22; g.stroke();
    halfLashes([[0.85, 0.22, 1.14, 0.06], [0.79, 0.07, 1.08, -0.16], [0.65, -0.13, 0.9, -0.38]].map(([a, b, c, d]) => [sx * a, b, sx * c, d]));
    g.restore();
  });
  // 감으면 굵은 ︶ + 바깥 눈꼬리 속눈썹 둘
  const cozyHalfmoonShut = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    g.save(); g.lineCap = 'round'; g.strokeStyle = HALF_LINE;
    g.beginPath(); g.moveTo(-sx * SLEEPY_W, 0.12); g.quadraticCurveTo(0, 0.48, sx * SLEEPY_W, 0.12); g.lineWidth = 0.2; g.stroke();
    halfLashes([[0.86, 0.12, 1.12, -0.04], [0.72, 0.22, 1.0, 0.02]].map(([a, b, c, d]) => [sx * a, b, sx * c, d]));
    g.restore();
  });
  // 체리 별빛 눈 (여덟 번째 참고 그림): 반짝 동글눈 자리 · 크기 그대로, 세로로 살짝 긴 큰 눈
  //  홍채는 바깥 적갈색 → 가운데 붉은빛 · 아래 분홍 반사 · 진한 동공 가운데 작은 흰 별 · 위 큰 반사광 + 아래 작은 반사광 둘 (두 눈 같은 방향)
  //  굵은 윗속눈썹 선 + 바깥 끝 긴 속눈썹 넷 · 위에 얇은 분홍 쌍꺼풀 선 · 아래로 촘촘한 짧은 속눈썹 · 눈 밑 옅은 분홍 음영
  const CHERRY_LASH = '#3A2420', CHERRY_PINK = '#F2B4B8', CHERRY_R = 0.8, CHERRY_RY = 0.92;
  const cherryLashes = (sx, pts, w) => { g.lineCap = 'round'; g.strokeStyle = CHERRY_LASH; for (const [x0, y0, x1, y1] of pts) { g.beginPath(); g.moveTo(sx * x0, y0); g.quadraticCurveTo(sx * (x1 - 0.05), y0 - 0.03, sx * x1, y1); g.lineWidth = w; g.stroke(); } };
  const cherryStar = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    const R = CHERRY_R, Ry = CHERRY_RY;
    soft(() => ell(0, Ry * 0.98, R * 0.85, 0.26, 'rgba(242,180,184,0.55)')); // 눈 밑 분홍 음영
    g.save(); ell(0, 0, R, Ry, '#FFFFFF'); g.clip();
    const gr = g.createRadialGradient(0, 0.06, 0.05, 0, 0.06, 0.86);
    gr.addColorStop(0, '#B8303A'); gr.addColorStop(0.55, '#9A2A32'); gr.addColorStop(1, '#6A1E22');
    soft(() => { ell(0, 0.06, R * 0.92, Ry * 0.93, gr); ell(0, 0.52, 0.5, 0.26, 'rgba(232,112,122,0.8)'); ell(0, 0.1, 0.3, 0.36, '#3A0E12'); });
    spark(0, 0.1, 0.2); // 동공 가운데 작은 흰 별
    g.save(); g.filter = 'blur(0.3px)'; g.translate(-0.3, -0.38); g.rotate(-0.3); ell(0, 0, 0.17, 0.2, '#FFFFFF'); g.restore();
    ell(0.3, 0.48, 0.075, 0.075, '#FFFFFF'); ell(0.12, 0.64, 0.05, 0.05, '#FFFFFF');
    g.restore();
    g.save(); g.filter = 'blur(0.35px)'; g.lineCap = 'round';
    g.beginPath(); g.ellipse(0, -0.02, R * 1.12, Ry * 1.14, 0, PI * 1.2, PI * 1.8); g.lineWidth = 0.06; g.strokeStyle = CHERRY_PINK; g.stroke(); // 쌍꺼풀 선
    g.beginPath(); g.ellipse(0, 0.04, R * 1.02, Ry * 1.02, 0, PI * 1.04, PI * 1.96); g.lineWidth = 0.24; g.strokeStyle = CHERRY_LASH; g.stroke(); // 윗속눈썹 선
    cherryLashes(sx, [[0.62, -0.68, 0.88, -0.96], [0.78, -0.44, 1.1, -0.66], [0.86, -0.2, 1.18, -0.34], [0.9, 0.04, 1.16, 0.0]], 0.09);
    for (let i = 0; i < 7; i++) { // 아랫속눈썹: 아래로 짧게 촘촘히
      const a = PI * (0.2 + i * 0.1), px = Math.cos(a) * R * 1.02, py = Math.sin(a) * Ry * 1.02;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px * 1.12, py + 0.15); g.lineWidth = 0.045; g.strokeStyle = CHERRY_LASH; g.stroke();
    }
    g.restore();
  });
  // 감으면 굵은 ︶ + 바깥 속눈썹 둘 + 아래로 짧은 속눈썹
  const cherryStarShut = (sx) => eyeAt(sx * 1.95, -0.5, () => {
    g.save(); g.lineCap = 'round'; g.strokeStyle = CHERRY_LASH;
    g.beginPath(); g.moveTo(-sx * 0.78, 0.02); g.quadraticCurveTo(0, 0.5, sx * 0.78, 0.02); g.lineWidth = 0.22; g.stroke();
    cherryLashes(sx, [[0.76, 0.04, 1.08, -0.14], [0.66, 0.14, 1.0, 0.0]], 0.09);
    for (const x of [-0.36, 0, 0.36]) { g.beginPath(); g.moveTo(x, 0.28 - Math.abs(x) * 0.25); g.lineTo(x * 1.1, 0.42 - Math.abs(x) * 0.25); g.lineWidth = 0.045; g.stroke(); }
    g.restore();
  });

  // 볼 (성형외과 cheekItem: 하트 · 별 · 수염 · 복숭아 · 말랑 핑크) · 눈보다 먼저 그려 눈과 겹치는 자리는 눈 아래로 (피부 → 볼 → 눈 → 눈썹 → 입)
  if (look.cheek === 'freckles') {
    for (const sx of [-1, 1]) for (const [dx, dy] of [[0, 0], [0.45, -0.22], [0.4, 0.28]]) faceAt(g, sx * (3.05 + dx), -1.75 + dy, () => ell(0, 0, 0.11, 0.11, '#c98a5a'));
  } else if (look.cheek === 'heart') {
    for (const sx of [-1, 1]) faceAt(g, sx * 3.3, -1.9, () => heart(0, 0, 0.55, 'rgba(255,110,140,0.85)'));
  } else if (look.cheek === 'star') {
    for (const sx of [-1, 1]) faceAt(g, sx * 3.3, -1.9, () => {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i * PI) / 5 - PI / 2, r = i % 2 ? 0.22 : 0.52; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.fillStyle = '#ffc94a'; g.fill();
    });
  } else if (look.cheek === 'whisker') {
    for (const sx of [-1, 1]) faceAt(g, sx * 3.25, -2.0, () => { g.lineCap = 'round'; for (const i of [-1, 0, 1]) line(-sx * 0.7, i * 0.22, sx * 0.75, i * 0.42, 0.09, '#5a3a2a'); });
  } else if (look.cheek === 'peach') { // 복숭아 볼 (세 번째 참고 사진): 기본 볼보다 크고 둥근 살구빛 홍조 + 바깥 위쪽 작은 윤기 점
    for (const sx of [-1, 1]) faceAt(g, sx * 3.3, -2.0, () => {
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1.2);
      rg.addColorStop(0, 'rgba(238,140,128,0.6)'); rg.addColorStop(0.6, 'rgba(240,150,138,0.35)'); rg.addColorStop(1, 'rgba(240,150,138,0)');
      g.save(); g.scale(1, 0.8); ell(0, 0, 1.2, 1.2, rg); g.restore();
      soft(() => ell(sx * 0.42, -0.32, 0.13, 0.11, 'rgba(255,255,255,0.85)'));
    });
  } else if (BLUSH[look.cheek]) { // 말랑 핑크 볼 · 살구 볼 · 딸기우유 볼 (여섯 · 일곱 · 여덟 번째 참고 그림): 눈 바로 아래 가로로 긴 타원 · 가운데 → 가장자리 → 투명 (테두리 선 없음)
    const [mid, edge, k] = BLUSH[look.cheek];
    for (const sx of [-1, 1]) faceAt(g, sx * 3.0, -2.3, () => {
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, `rgba(${mid},${blushA(0.85, k)})`); rg.addColorStop(0.45, `rgba(${mid},${blushA(0.6, k)})`); rg.addColorStop(0.75, `rgba(${edge},${blushA(0.35, k)})`); rg.addColorStop(1, `rgba(${edge},0)`);
      g.save(); g.scale(1.2, 0.62); ell(0, 0, 1, 1, rg); g.restore();
    });
  } else if (look.cheek !== 'none') {
    for (const sx of [-1, 1]) faceAt(g, sx * 3.35, -1.95, () => {
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, 'rgba(255,128,150,0.6)'); rg.addColorStop(1, 'rgba(255,128,150,0)');
      g.scale(1.05, 0.6); ell(0, 0, 1, 1, rg);
    });
  }
  for (const sx of [-1, 1]) {
    switch (look.eyes) {
      case 'round': (closed ? bigShut : big)(sx); break;
      case 'smile': happy(sx); break;
      case 'sleepy': (closed ? dotShut : sleepy)(sx); break;
      case 'wink': if (sx > 0) happy(sx); else (closed ? dotShut : dot)(sx); break;
      case 'sparkle': (closed ? bigShut : starry)(sx); break;
      case 'lash': (closed ? lashShut : lash)(sx); break;
      case 'heart': (closed ? dotShut : heartEye)(sx); break;
      case 'cool': (closed ? coolShut : cool)(sx); break;
      case 'acorn': (closed ? dotShut : (s) => acorn(s, '#cf9b74', '#aa8265'))(sx); break;
      case 'acornGreen': (closed ? dotShut : (s) => acorn(s, '#919f7c', '#7f8466'))(sx); break;
      case 'beam': beam(sx); break;
      case 'grin': grin(sx); break;
      case 'calm': calm(sx); break;
      case 'dreamy': dreamy(sx); break;
      case 'drowsy': (closed ? lidShut : (s) => halfLid(s, '#c6c7d3', '#a2a1ae', null, [0.12, 0.24], '#b0b2c2'))(sx); break;
      case 'doe': (closed ? lashShut : doe)(sx); break;
      case 'sage': (closed ? lashShut : sage)(sx); break;
      case 'sassy': (closed ? lidShut : sassy)(sx); break;
      case 'glance': (closed ? lashShut : glance)(sx); break;
      case 'mongle': (closed ? mongleShut : mongle)(sx); break;
      case 'sleepyBlue': (closed ? sleepyBlueShut : sleepyBlue)(sx); break;
      case 'cozyHalfmoon': (closed ? cozyHalfmoonShut : cozyHalfmoon)(sx); break;
      case 'cherryStar': (closed ? cherryStarShut : cherryStar)(sx); break;
      case 'smug': (closed ? lidShut : (s) => halfLid(s, '#cd9f7a', '#b08262', '#e2bc98', [0.26, 0.1], null, 0.52))(sx); break;
      default: (closed ? dotShut : dot)(sx);
    }
  }
  // 눈썹 (머리 색 · 성형외과 browItem: 갈매기 · 일자 · 하트 · 동글)
  const browCol = look.hair || '#6b4226';
  if (look.brows === 'round' || look.brows === 'thick') {
    const thick = look.brows === 'thick';
    for (const sx of [-1, 1]) eyeAt(sx * 1.95, 1.5, () => arc(0, 0.45, thick ? 0.72 : 0.82, 0.42, PI * 1.15, PI * 1.85, thick ? 0.34 : 0.16, browCol));
  } else if (look.brows === 'arch') {
    for (const sx of [-1, 1]) eyeAt(sx * 1.95, 1.5, () => {
      g.beginPath(); g.moveTo(-sx * 0.8, 0.3); g.lineTo(sx * 0.15, -0.2); g.lineTo(sx * 0.85, 0.25);
      g.lineWidth = 0.22; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = browCol; g.stroke();
    });
  } else if (look.brows === 'straight') {
    for (const sx of [-1, 1]) eyeAt(sx * 1.95, 1.5, () => { g.lineCap = 'round'; line(-0.72, 0.1, 0.72, 0.1, 0.3, browCol); });
  } else if (look.brows === 'heart') {
    for (const sx of [-1, 1]) eyeAt(sx * 1.95, 1.5, () => heart(0, 0.15, 0.42, '#ff7d93'));
  } else if (look.brows === 'mongle') { // 동글 눈썹 (몽글몽글 얼굴): 눈보다 조금 안쪽 · 짧은 머리 앞머리에 안 가리는 높이 · 짧고 가는 검은 곡선 · 바깥이 높고 안쪽으로 내려옴 (왼쪽이 조금 더 가파름) · 끝이 둥긂
    for (const sx of [-1, 1]) eyeAt(sx * 1.95, 1.4, () => {
      const a = sx < 0 ? 0.27 : 0.19, x = -sx * 0.3;
      g.beginPath(); g.moveTo(x + sx * 0.36, -a); g.quadraticCurveTo(x + sx * 0.05, -a * 0.75, x - sx * 0.36, a);
      g.lineWidth = 0.1; g.lineCap = 'round'; g.strokeStyle = '#1d1715'; g.stroke();
    });
  }
  // 코 (기본 · 성형외과 noseItem)
  faceAt(g, 0, -1.8, () => {
    if (look.nose === 'button') { ell(0, 0, 0.32, 0.24, 'rgba(225,130,110,0.55)'); ell(-0.1, -0.08, 0.1, 0.07, 'rgba(255,255,255,0.75)'); }
    else if (look.nose === 'tall') {
      g.beginPath(); g.moveTo(0.04, -0.75); g.quadraticCurveTo(0.26, -0.1, 0.18, 0.02); g.quadraticCurveTo(0.05, 0.12, -0.12, 0.05);
      g.lineWidth = 0.11; g.strokeStyle = 'rgba(180,100,80,0.75)'; g.stroke();
    } else if (look.nose === 'heart') heart(0, 0.05, 0.34, '#ff7d93');
    else if (look.nose === 'coral') { // 산호빛 코: 가로로 납작한 타원 · 위가 밝고 아래가 진함 (두 눈 사이 대비 0.2 × 0.09)
      const gr = g.createLinearGradient(0, -0.3, 0, 0.3); gr.addColorStop(0, '#ee8466'); gr.addColorStop(0.5, '#e46a4c'); gr.addColorStop(1, '#cf5a3e');
      g.save(); g.filter = 'blur(0.6px)'; ell(0, 0, 0.66, 0.3, gr); g.restore();
      ell(-0.16, -0.12, 0.22, 0.08, 'rgba(255,236,222,0.35)');
    }
    else ell(0, 0, 0.11, 0.07, 'rgba(205,120,95,0.7)');
  });
  // 입 (코와 입 사이: 두 눈 사이 대비 약 0.22)
  faceAt(g, 0, -2.8, () => {
    const red = '#8a3b2b';
    if (look.mouth === 'tongue') {
      // 메롱: 웃는 입 아래로 혀
      ell(0.1, 0.22, 0.2, 0.24, '#ff7b8f'); line(0.1, 0.1, 0.1, 0.3, 0.05, '#d9576c');
      arc(0, -0.2, 0.48, 0.3, PI * 0.15, PI * 0.85, 0.13, red);
    } else if (look.mouth === 'teeth') {
      // 토끼 이빨: 웃는 입 가운데 앞니 둘
      g.fillStyle = '#ffffff'; g.strokeStyle = red; g.lineWidth = 0.05;
      for (const x of [-0.22, 0.02]) { g.fillRect(x, 0.04, 0.2, 0.36); g.strokeRect(x, 0.04, 0.2, 0.36); }
      arc(0, -0.2, 0.48, 0.3, PI * 0.12, PI * 0.88, 0.13, red);
    } else if (look.mouth === 'kiss') heart(0, 0.05, 0.42, '#e8566b');
    else if (look.mouth === 'pout') { // 시무룩 입: 작게 벌린 납작한 입 · 윗선이 살짝 솟고 진함 · 안쪽은 아래로 밝아짐 (두 눈 사이 대비 0.14 × 0.05)
      const shape = () => { g.beginPath(); g.moveTo(-0.36, 0.06); g.quadraticCurveTo(0, -0.2, 0.36, 0.06); g.quadraticCurveTo(0, 0.17, -0.36, 0.06); g.closePath(); };
      const gr = g.createLinearGradient(0, -0.08, 0, 0.12); gr.addColorStop(0, '#9a6a52'); gr.addColorStop(1, '#b88a70');
      g.save(); g.filter = 'blur(0.5px)'; shape(); g.fillStyle = gr; g.fill();
      g.beginPath(); g.moveTo(-0.36, 0.06); g.quadraticCurveTo(0, -0.2, 0.36, 0.06); g.lineWidth = 0.1; g.strokeStyle = '#8a5535'; g.stroke(); g.restore();
    }
    else if (look.mouth === 'laugh') { // 함박 웃는 입 (네 번째 참고 사진): 위는 완만하게 웃는 선 · 아래는 크게 둥근 반달로 벌린 입, 갈색빛 테두리
      //  안쪽은 위쪽 붉은 띠 + 아래 6할을 채운 분홍 혀 · 양 끝이 뾰족하게 올라감 (두 눈 사이 대비 0.53 × 0.33)
      const shape = () => { g.beginPath(); g.moveTo(-1.2, -0.28); g.bezierCurveTo(-0.75, 0.08, 0.75, 0.08, 1.2, -0.28); g.bezierCurveTo(1.0, 2.2, -1.0, 2.2, -1.2, -0.28); g.closePath(); };
      g.save(); shape(); g.fillStyle = '#d4525c'; g.fill(); g.clip();
      g.filter = 'blur(0.6px)'; ell(0, 1.45, 1.15, 1.0, '#ec8e96');
      g.restore();
      g.save(); g.filter = 'blur(0.3px)'; shape(); g.lineWidth = 0.09; g.strokeStyle = '#8b4535'; g.stroke(); g.restore();
    }
    else if (look.mouth === 'wavy') { // 물결 입 (다섯 번째 참고 사진): 굵은 갈색 선 하나 · 가운데가 살짝 솟고 그 양옆이 처지는 부드러운 물결 (머리 곡면에서 끝이 들려 보이는 만큼 끝을 낮춤) (두 눈 사이 대비 0.49)
      g.beginPath();
      for (let i = 0; i <= 40; i++) { const x = i / 20 - 1, y = -0.04 + 0.4186 * x * x - 0.3186 * x ** 4; i ? g.lineTo(x * 1.15, y * 1.5) : g.moveTo(x * 1.15, y * 1.5); }
      g.save(); g.filter = 'blur(0.4px)'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 0.15; g.strokeStyle = '#5b3a2e'; g.stroke(); g.restore();
    }
    else if (look.mouth === 'nyang') { // 냥냥 입 (몽글몽글 얼굴): 굵은 검은 ω · 가운데는 뾰족하게 솟고 양 끝은 위로 말려 올라감 · 끝이 둥긂 (두 눈 사이 대비 0.45 × 0.1 · 머리 곡면에서 끝이 들려 보이는 만큼 끝을 낮춤)
      g.beginPath();
      for (const sx of [-1, 1]) { g.moveTo(0, -0.09); g.bezierCurveTo(sx * 0.02, 0.18, sx * 0.27, 0.27, sx * 0.5, 0.24); g.bezierCurveTo(sx * 0.72, 0.2, sx * 0.9, 0.06, sx * 0.96, -0.15); }
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 0.12; g.strokeStyle = '#141010'; g.stroke(); g.restore();
    }
    else if (look.mouth === 'prim') { // 새침 미소 입 (여덟 번째 참고 그림): 냥냥 입 자리 · 아주 작은 곡선 한 줄 · 오른쪽 끝만 살짝 올라감
      g.beginPath(); g.moveTo(-0.24, 0.0); g.quadraticCurveTo(0.0, 0.13, 0.24, -0.08);
      g.save(); g.filter = 'blur(0.3px)'; g.lineCap = 'round'; g.lineWidth = 0.1; g.strokeStyle = '#C8706A'; g.stroke(); g.restore();
    }
    else if (look.mouth === 'smirk') {
      // 씩: 한쪽만 올라간 입꼬리
      g.beginPath(); g.moveTo(-0.38, -0.02); g.quadraticCurveTo(0.05, 0.2, 0.42, -0.16); g.lineWidth = 0.13; g.strokeStyle = red; g.stroke();
      line(0.42, -0.16, 0.5, -0.04, 0.09, red);
    } else if (look.mouth === 'cat') { arc(-0.3, -0.12, 0.3, 0.24, PI * 0.1, PI * 0.9, 0.12, red); arc(0.3, -0.12, 0.3, 0.24, PI * 0.1, PI * 0.9, 0.12, red); }
    else if (look.mouth === 'open') {
      g.beginPath(); g.moveTo(-0.5, -0.12); g.quadraticCurveTo(0, -0.02, 0.5, -0.12); g.quadraticCurveTo(0.42, 0.62, 0, 0.62); g.quadraticCurveTo(-0.42, 0.62, -0.5, -0.12);
      g.fillStyle = '#9b3b35'; g.fill();
      g.save(); g.clip(); ell(0, 0.62, 0.32, 0.22, '#ff9aa8'); g.restore();
    } else if (look.mouth !== 'none') arc(0, -0.18, 0.38, 0.26, PI * 0.18, PI * 0.82, 0.13, red);
  });
}

const faceCache = new Map();
function faceMat(look, closed) {
  const key = [look.eyes, look.nose, look.mouth, look.brows, look.cheek, look.hair, closed].join('|');
  if (!faceCache.has(key)) {
    const cv = document.createElement('canvas'); cv.width = FACE.W; cv.height = FACE.H;
    const g = cv.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round';
    drawFace(g, look, closed);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    faceCache.set(key, charMat({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  }
  return faceCache.get(key);
}

// 옷장 · 성형외과 카드 (사람): 3D 얼굴에 입히는 그 얼굴 그림(drawFace)에서 한 부위만 잘라 동그랗게 보여 줌
//  PART_BOX: [왼쪽 x, 위 y, 오른쪽 x, 아래 y] (얼굴 칸 단위 · 위가 +) · 그림은 머리 곡면에서 가로로 조금 넓어 보이므로 FACE_STRETCH 만큼 펴서 보여 줌
const PART_BOX = { brows: [-3.9, 2.6, 3.9, 0.5], eyes: [-3.7, 0.9, 3.7, -2.0], nose: [-1.2, -1.15, 1.2, -2.45], mouth: [-1.3, -2.3, 1.3, -3.35], cheek: [1.9, -1.3, 4.8, -2.7] }; // 볼은 한쪽만 크게
const FACE_STRETCH = 1.19;
const partCache = new Map();
export function drawFacePart(lookIn, canvas, part) {
  // 다른 부위(눈썹 · 볼 · 입)는 빼고 그 부위만 · 눈은 늘 그려지므로 눈썹 · 볼 칸에서는 작은 기본 눈으로 (잘라 낸 칸에 안 걸리게)
  const base = normalizeLook(lookIn);
  const look = { ...base, brows: part === 'brows' ? base.brows : 'none', cheek: part === 'cheek' ? base.cheek : 'none', mouth: part === 'mouth' ? base.mouth : 'none',
    eyes: part === 'brows' || part === 'cheek' ? 'dot' : base.eyes };
  const key = [part, look.eyes, look.nose, look.mouth, look.brows, look.cheek, look.hair].join('|');
  let src = partCache.get(key);
  if (!src) {
    if (partCache.size > 120) partCache.clear();
    src = document.createElement('canvas'); src.width = FACE.W; src.height = FACE.H;
    const g = src.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round';
    drawFace(g, look, false);
    if (part === 'cheek') { const [ex, ey] = facePx(-4.5, 1.2), [fx, fy] = facePx(4.5, -1.66); g.clearRect(ex, ey, fx - ex, fy - ey); } // 볼 칸에 눈 끝이 안 걸리게
    partCache.set(key, src);
  }
  const [x0, yt, x1, yb] = part === 'mouth' && look.mouth === 'laugh' ? [-1.45, -2.3, 1.45, -4.55] : PART_BOX[part], [ax, ay] = facePx(x0, yt), [bx, by] = facePx(x1, yb);
  const sw = bx - ax, sh = by - ay, ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  const k = Math.min((W * 0.92) / (sw * FACE_STRETCH), (H * 0.92) / sh), dw = sw * FACE_STRETCH * k, dh = sh * k;
  ctx.clearRect(0, 0, W, H);
  ctx.save(); ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2, 0, 7); ctx.clip();
  ctx.fillStyle = look.type === 'human' ? look.skin : look.fur; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(src, ax, ay, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);
  ctx.restore();
}

// ============================================================
//  사람 머리카락: 머리를 덮는 한 덩어리 껍질
//  정수리에서 내려오는 줄마다 "어디까지 덮을지"(머리선)와 "얼마나 부풀지"(두께)를 정해서 깎음
//  a = 정면 기준 각도 (0 정면, ±π/2 귀, ±π 뒤통수) · 머리선은 정수리에서 잰 각도(0~π)
// ============================================================
const sstep = (e0, e1, x) => { const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// 뾰족한 가닥 끝: 끝은 V, 사이는 둥글게
const tips = (a, k, ph) => (1 - Math.abs(Math.sin(k * (a - ph)))) ** 3;
// 둥근 가닥 끝: 끝은 동글동글, 사이만 살짝 V (짧은 머리·묶은 머리 앞머리)
const lobes = (a, k, ph) => Math.abs(Math.cos(k * (a - ph))) ** 0.7;

// front·side·back: 앞머리·옆머리·뒷머리가 끝나는 각도 (π 배수)
// part·sweep: 깻잎머리 앞머리. 가르마(part 각도, + = 오른쪽)에서는 이마가 드러나고, 반대쪽으로 갈수록 sweep 만큼
//  한 번에 비스듬히 쓸려 내려와 눈썹 위·관자놀이를 덮음 (가운데가 솟는 물결 없이 매끈한 사선)
// round: 앞머리·뒷머리 끝을 둥근 가닥으로 (들쭉날쭉 없이) · 귀 앞 옆머리도 뾰족하지 않게 둥글게
function hairLine({ front, side, back, sideAt = [0.95, 1.3], backAt = [1.95, 2.45], tip = 0, k = 8.2, ph = 0.12, ragged = false, round = false, burn = 0, tipS = 0, tipB = 0, part = null, sweep = 0 }) {
  const end = round ? lobes : tips;
  return (a) => {
    const A = Math.abs(a), wS = sstep(...sideAt, A), wB = sstep(...backAt, A);
    const f = part === null ? front : front + sweep * sstep(part, part - 1.3, a);
    let t = mix(mix(f, side, wS), back, wB) * PI;
    // 앞머리 끝 (ragged: 가운데가 길고 오른쪽으로 쓸리고 길이가 들쭉날쭉)
    const len = ragged ? (1 - 0.3 * (A / 1.1) ** 2) * (1 + 0.2 * a) * (round ? 1 : 0.72 + 0.28 * Math.sin(a * 17 + 0.6)) : 1;
    t += (1 - wS) * tip * PI * len * end(a, k, ph);
    t += burn * PI * (round ? Math.exp(-(((A - 1.25) / 0.17) ** 2)) : Math.max(0, 1 - Math.abs(A - 1.27) / 0.2) ** 1.5); // 귀 앞 옆머리
    t += wS * (1 - wB) * tipS * PI * tips(a, 9, 0.2);
    t += wB * tipB * PI * end(a, 6, 0);
    return t;
  };
}
// top: 정수리 두께 · edgeF/edgeS: 앞·옆 끝 두께 · bulge/curl: 아래쪽이 부풀었다 안으로 말림
function hairOff({ top, edgeF, edgeS, sideAt = [0.95, 1.3], pow = 1.6, bulge = 0, curl = 0, ridge = 0.1, k = 7 }) {
  return (v, a) => {
    const wS = sstep(...sideAt, Math.abs(a));
    return mix(top, mix(edgeF, edgeS, wS), v ** pow) + wS * (bulge * sstep(0.3, 0.8, v) - curl * sstep(0.88, 1, v)) + ridge * Math.abs(Math.sin(a * k)) * v;
  };
}
const BOB_SIDE = [0.86, 1.02];
const BOWL_SIDE = [0.74, 0.9]; // 바가지 단발: 옆머리가 눈꼬리 바로 바깥에서 내려와 볼을 감쌈
const UP_LINE = hairLine({ front: 0.365, side: 0.52, back: 0.64, tip: 0.075, k: 5.6, ragged: true, round: true, burn: 0.06 }); // 묶은 머리
const UP_OFF = hairOff({ top: 0.95, edgeF: 0.2, edgeS: 0.3 });
const HAIR = {
  short: { line: hairLine({ front: 0.365, side: 0.53, back: 0.74, tip: 0.075, k: 5.6, ragged: true, round: true, burn: 0.07, tipB: 0.035 }), off: hairOff({ top: 1.15, edgeF: 0.2, edgeS: 0.34 }) },
  bob: {
    line: hairLine({ front: 0.3, side: 0.73, back: 0.7, sideAt: BOB_SIDE, backAt: [2.0, 2.6], part: 0.5, sweep: 0.14 }), // 깻잎머리 앞머리
    off: hairOff({ top: 0.95, edgeF: 0.22, edgeS: 0.7, sideAt: BOB_SIDE, pow: 2, bulge: 0.85, curl: 0.45, ridge: 0 }), // 결 없이 매끈하게
  },
  long: {
    line: hairLine({ front: 0.3, side: 0.86, back: 0.9, sideAt: BOB_SIDE, backAt: [2.0, 2.6], part: 0.5, sweep: 0.14 }), // 깻잎머리 앞머리
    off: hairOff({ top: 0.95, edgeF: 0.22, edgeS: 0.75, sideAt: BOB_SIDE, pow: 2, bulge: 0.6, curl: 0.15, ridge: 0 }),
  },
  ponytail: { line: UP_LINE, off: UP_OFF },
  buns: { line: UP_LINE, off: UP_OFF },
  curly: { line: hairLine({ front: 0.37, side: 0.56, back: 0.74, tip: 0.03, k: 11, ph: 0 }), off: hairOff({ top: 1.4, edgeF: 0.35, edgeS: 0.6, ridge: 0.25, k: 11 }) },
  buzz: { line: hairLine({ front: 0.36, side: 0.5, back: 0.72 }), off: hairOff({ top: 0.45, edgeF: 0.2, edgeS: 0.25, ridge: 0.03 }) },
  // 버블 양갈래 뱅: 눈썹 바로 위 일자 앞머리 · 정수리에서 아래로 퍼지는 빗질 결 · 뒷머리는 목덜미 위에서 깔끔하게
  //  (귀 바로 뒤부터 뒷머리가 땋은 머리 묶은 자리까지 내려와 옆머리와 땋은 머리 사이가 끊기지 않음)
  bubble: { line: hairLine({ front: 0.47, side: 0.53, back: 0.72, backAt: [1.72, 2.05], round: true }), off: hairOff({ top: 1.0, edgeF: 0.34, edgeS: 0.4, ridge: 0.06, k: 14 }) },
  // 엔젤 롤컬 뱅: 눈썹 위 일자 앞머리 · 둥글고 매끈한 정수리 · 옆 · 뒷머리 아랫단은 롤 컬이 덮어서 짧게
  rollcurl: { line: hairLine({ front: 0.47, side: 0.56, back: 0.66, round: true }), off: hairOff({ top: 1.4, edgeF: 0.36, edgeS: 0.55, ridge: 0.04, k: 12 }) },
  // 웨이브: 앞머리 없이 옆으로 넘긴 가르마 · 귀를 덮는 옆머리 · 결이 굵게 (글로시는 더 부풀게)
  wavy: {
    line: hairLine({ front: 0.25, side: 0.86, back: 0.9, sideAt: BOB_SIDE, backAt: [2.0, 2.6], part: 0.6, sweep: 0.22 }),
    off: hairOff({ top: 1.0, edgeF: 0.25, edgeS: 0.85, sideAt: BOB_SIDE, pow: 2, bulge: 0.8, curl: 0.1, ridge: 0.1, k: 9 }),
  },
  wavyFull: {
    line: hairLine({ front: 0.26, side: 0.88, back: 0.92, sideAt: BOB_SIDE, backAt: [2.0, 2.6], part: 0.6, sweep: 0.26 }),
    off: hairOff({ top: 1.25, edgeF: 0.3, edgeS: 1.1, sideAt: BOB_SIDE, pow: 2, bulge: 1.15, curl: 0.1, ridge: 0.14, k: 8 }),
  },
  // 바가지 단발: 눈 바로 위까지 덮는 숱 많은 일자 앞머리 · 봉긋한 버섯 정수리 · 귀를 덮고 턱선 위에서 일자로 끊긴 옆 · 뒷머리 (아랫단은 안으로 C컬)
  bowlcut: {
    line: hairLine({ front: 0.47, side: 0.75, back: 0.72, sideAt: BOWL_SIDE, backAt: [2.0, 2.6], tip: 0.012, k: 16, round: true }),
    off: hairOff({ top: 1.55, edgeF: 0.42, edgeS: 0.75, sideAt: BOWL_SIDE, pow: 2, bulge: 0.95, curl: 0.5, ridge: 0.02, k: 14 }),
  },
  // 일자뱅 양갈래: 눈썹 바로 위 두꺼운 일자 앞머리(끝이 살짝 갈라짐) · 귀를 덮고 턱선 근처까지 내려오는 뾰족한 옆머리 · 목덜미 위 짧은 뒷머리 · 둥근 정수리
  twintail: {
    line: hairLine({ front: 0.47, side: 0.66, back: 0.68, sideAt: BOWL_SIDE, backAt: [2.0, 2.6], tip: 0.022, k: 7, ph: 0, round: true, tipS: 0.05 }),
    off: hairOff({ top: 1.35, edgeF: 0.4, edgeS: 0.55, sideAt: BOWL_SIDE, pow: 2, bulge: 0.45, curl: 0.3, ridge: 0.04, k: 12 }),
  },
  // 땋은 양갈래: 눈썹을 살짝 덮는 가는 시스루 일자 앞머리 · 봉긋한 정수리 · 귀를 덮고 뒷머리는 귀 뒤 묶은 자리까지 (버블 양갈래와 같은 자리)
  braidtwin: {
    line: hairLine({ front: 0.48, side: 0.62, back: 0.76, backAt: [1.72, 2.05], tip: 0.035, k: 12, ph: 0 }),
    off: hairOff({ top: 1.45, edgeF: 0.22, edgeS: 0.45, ridge: 0.05, k: 12 }),
  },
  // 포마드 가르마: 보는 사람 기준 왼쪽에 깊게 탄 2:8 가르마 · 이마를 다 드러낸 깔끔한 헤어라인 · 넘긴 쪽 이마 위만 볼륨을 세움
  //  옆머리는 귀 위에서 짧게 붙어 귀가 다 보이고 구레나룻은 짧게 · 뒷머리는 뒤통수를 따라 목덜미 위에서 짧게
  pomade: {
    line: hairLine({ front: 0.31, side: 0.45, back: 0.63, sideAt: [0.75, 1.3], round: true, burn: 0.05 }),
    off: (v, a) => {
      const wS = sstep(0.75, 1.3, Math.abs(a)), base = mix(1.0, mix(0.3, 0.14, wS), v ** 1.5);
      const quiff = 1.1 * Math.exp(-(((a - 0.15) / 0.7) ** 2)) * sstep(POMADE_PART - 0.05, POMADE_PART + 0.35, a) * sstep(0.15, 0.5, v) * (1 - 0.75 * sstep(0.6, 0.97, v)); // 이마 위 볼륨 (앞으로 튀지 않게 위로)
      const groove = 0.28 * Math.exp(-(((a - POMADE_PART) / 0.07) ** 2)) * sstep(0.25, 0.5, v); // 가르마 선
      return base + quiff - groove;
    },
  },
  // 롱 스트레이트: 긴 머리처럼 옆으로 넘긴 앞머리 · 뒷머리가 어깨 한참 아래까지
  longStraight: {
    line: hairLine({ front: 0.3, side: 0.86, back: 0.9, sideAt: BOB_SIDE, backAt: [2.0, 2.6], part: 0.5, sweep: 0.18 }),
    off: hairOff({ top: 0.95, edgeF: 0.22, edgeS: 0.75, sideAt: BOB_SIDE, pow: 2, bulge: 0.6, curl: 0.15, ridge: 0 }),
  },
};
// 머리결 그림을 입히는 머리 모양 (값: 0 곧은 결 · 1 물결 결 · 'gloss' 가발처럼 반짝이는 결 · 'pomade' 가르마에서 넘겨 빗은 윤기 결) · 나머지 머리는 색만
const STRANDS = { rollcurl: 0, bubble: 0, twintail: 0, braidtwin: 0, pomade: 'pomade', longStraight: 0, wavy: 1, wavyFull: 1, bowlcut: 'gloss' };
const strandMat = (c, st) => (STRANDS[st] === 'gloss' ? glossStrandMat(c, HAIR[st].line) : STRANDS[st] === 'pomade' ? pomadeStrandMat(c) : hairStrandMat(c, STRANDS[st]));
// 웨이브 · 롱 스트레이트의 뒷머리 장막 (hairCurtain 옵션 · 긴 머리는 기본값)
const CURTAINS = {
  wavy: { key: 'curtainWavy', y1: -10.5, wave: 0.65, waveK: 1.6, puff: 0.5, arc: 1.85 },
  wavyFull: { key: 'curtainWavyFull', y1: -11, wave: 0.9, waveK: 1.35, puff: 1.1, arc: 1.95 },
  longStraight: { key: 'curtainLongStraight', y1: -12.5, wave: 0.12, waveK: 0.8, puff: 0.2, arc: 1.8 },
};

function hairGeometry({ line, off }) {
  const [rx, ry, rz] = PROP.human.head3, U = 96, V = 26, pos = [], uv = [], idx = [];
  for (let i = 0; i <= U; i++) {
    const phi = (i / U) * TAU;
    let a = phi - PI / 2; a = Math.atan2(Math.sin(a), Math.cos(a));
    const tm = line(a);
    for (let j = 0; j <= V; j++) {
      const v = j / V, th = v * tm, o = off(v, a), w = headW(Math.cos(th)), b = headBox(Math.cos(phi), Math.sin(phi)); // 머리와 같은 모양으로
      pos.push(-(rx + o) * Math.cos(phi) * Math.sin(th) * w * b, (ry + o) * Math.cos(th), (rz + o) * Math.sin(phi) * Math.sin(th) * (1 + (w - 1) * 0.6) * b);
      uv.push(i / U, 1 - v);
    }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
    const p = i * (V + 1) + j, q = p + V + 1;
    idx.push(p, p + 1, q, q, p + 1, q + 1);
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g = mergeVertices(g, 1e-4); g.computeVertexNormals();
  return g;
}
// 긴 머리 뒷머리 (머리 중심 기준 칸): 뒤통수 머리카락 속에서 나와 등 뒤로 곧게 떨어지는 두께 있는 장막
//  단면은 뒤쪽 호 (바깥 → 안쪽으로 한 바퀴) · 머리 아래로 내려가면 좁아지고 앞 끝이 등 뒤로 물러나서 팔이 앞뒤로 흔들려도 안 닿음
//  가운데가 가장 길고 양옆은 짧은 U자 끝 · 두께는 양옆·아랫단으로 갈수록 0 으로 오므라들어 둥글게 닫힘
//  옵션 (웨이브 · 롱 머리): y1 아랫단 높이 · wave 물결 깊이 · waveK 물결 촘촘함 · puff 옆으로 부푼 정도 · arc 양옆으로 감싸는 각도
const CURTAIN_LONG = { key: 'hairCurtain' };
function hairCurtain({ key, y1 = -9.1, wave = 0, waveK = 1.1, puff = 0, arc = 1.75 } = CURTAIN_LONG) {
  return (GC[key] ||= (() => {
    const V = 30, N = 20, T = 0.9, y0 = -1.0, pos = [], uv = [], idx = [], L = 2 * N;
    for (let i = 0; i <= V; i++) {
      const v = i / V;
      for (let j = 0; j < L; j++) {
        const outer = j < N, u = outer ? j / (N - 1) : 1 - (j - N) / (N - 1), uu = Math.abs(2 * u - 1);
        const y = mix(y0, y1 + 3.4 * uu * uu, v), s = sstep(-4.5, -8.5, y);
        // 물결: 목덜미 아래부터 생겨 아래로 갈수록 깊어지고 옆으로 부풂 (뒤통수 바로 아래는 매끈하게)
        const w = wave * Math.sin((-3.2 - y) * waveK + u * 0.6) * sstep(-3.2, -6, y) + puff * sstep(-3.2, -7.5, y) * (1 - 0.5 * s);
        const rx = mix(6.0, 4.3, s) + w, rz = mix(5.7, 3.3, s) + w * 0.6, c = mix(0, -2.4, s), A = mix(arc, 1.35, s), a = mix(-A, A, u);
        const t = T * Math.sqrt(1 - uu ** 4) * (v > 0.8 ? Math.sqrt(Math.max(0, 1 - ((v - 0.8) / 0.2) ** 2)) : 1);
        const d = outer ? t / 2 : -t / 2;
        pos.push((rx + d) * Math.sin(a), y, c - (rz + d) * Math.cos(a));
        uv.push(u * 0.5, 1 - v); // 머리결 그림: 가로 = 장막 너비 (머리 둘레의 반쯤) · 세로 = 위 → 아래
      }
    }
    for (let i = 0; i < V; i++) for (let j = 0; j < L; j++) {
      const p = i * L + j, p1 = i * L + ((j + 1) % L), q = p + L, q1 = p1 + L;
      idx.push(p, p1, q, p1, q1, q);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  })());
}
// 민소매 안쪽 면: 바깥 천과 거의 같은 색 (뒤쪽 면만 그림)
const tankInside = (c) => (GC[`tankIn_${c}`] ||= charMat({ color: shade(c, -0.02), side: THREE.BackSide }));
// 물방울 무늬 (바탕 a · 물방울 b · 크기 r: 칸 대비 반지름 · repeat: 둘레 · 높이 반복) — 스타킹 · 양말 (단색 원만, 질감 없음)
const dotMat = (a, b, r, repeat) => canvasMat(`dot${a}${b}${r}`, 64, 64, (g) => {
  g.fillStyle = a; g.fillRect(0, 0, 64, 64); g.fillStyle = b;
  for (const [x, y] of [[16, 16], [48, 48]]) for (const [dx, dy] of [[0, 0], [64, 0], [0, 64], [-64, 0], [0, -64]]) { g.beginPath(); g.arc(x + dx, y + dy, r * 32, 0, TAU); g.fill(); }
}, repeat);
// 레이스 니삭스: 바탕에 아주 옅은 마름모 그물 (가까이서만 결이 보이게)
const laceMat = (a, b) => canvasMat(`lace${a}${b}`, 32, 32, (g) => {
  g.fillStyle = a; g.fillRect(0, 0, 32, 32); g.strokeStyle = b; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 16); g.lineTo(16, 0); g.lineTo(32, 16); g.lineTo(16, 32); g.closePath(); g.stroke();
}, [12, 28]);
// 가로 줄무늬 니삭스: 높이 SOCK_STRIPE 칸마다 두 색 (off: 관절 높이 차이 · 줄이 이어지게 무늬를 그만큼 밈)
const KNEE_SOCKS = new Set(['kneesocks', 'stripeknee']), SOCK_STRIPE = 0.5;
function sockStripeMat(a, b, off) {
  const k = `sockStripe${a}${b}${off}`;
  if (!texCache.has(k)) {
    const c = document.createElement('canvas'); c.width = 1; c.height = 2;
    const g = c.getContext('2d'); g.fillStyle = a; g.fillRect(0, 0, 1, 1); g.fillStyle = b; g.fillRect(0, 1, 1, 1);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter;
    t.repeat.set(1, STRIPE_H / SOCK_STRIPE); t.offset.set(0, (off / SOCK_STRIPE) % 1);
    texCache.set(k, charMat({ map: t }));
  }
  return texCache.get(k);
}
// 스타킹 (다리 살 대신): 단색 타이츠 · 흰 바탕 검정 물방울
const legwearMat = (it) => (it.style === 'dottights' ? dotMat(it.colors[0], it.colors[1] || '#1c1c22', 0.2, [10, 15]) : charMat(it.colors[0]));
// 파스텔 낙서 무늬 (민트 티): 작은 고양이 얼굴 · 주먹밥 · 별 · 하트 를 흩뿌림 (단색 도형)
function doodleMat(base) {
  return canvasMat(`doodle${base}`, 128, 128, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    const cat = (x, y, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill(); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * 8, y - 3); g.lineTo(x + s * 6, y - 14); g.lineTo(x + s * 1, y - 7); g.fill(); } g.fillStyle = '#5b4a44'; for (const s of [-1, 1]) g.fillRect(x + s * 4 - 1, y - 2, 2, 3); };
    const rice = (x, y) => { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x, y - 11); g.quadraticCurveTo(x + 13, y + 9, x, y + 8); g.quadraticCurveTo(x - 13, y + 9, x, y - 11); g.fill(); g.fillStyle = '#3d4a46'; g.fillRect(x - 5, y + 1, 10, 7); };
    const star = (x, y, c) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 3 : 7; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); };
    const heart = (x, y, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(x, y + 6); g.bezierCurveTo(x - 9, y - 1, x - 4, y - 8, x, y - 3); g.bezierCurveTo(x + 4, y - 8, x + 9, y - 1, x, y + 6); g.fill(); };
    cat(26, 30, '#ffd9a8'); rice(90, 26); star(60, 64, '#fff3a6'); heart(22, 96, '#ffb8c8'); cat(100, 92, '#d9c8ff'); rice(58, 110); star(112, 58, '#ffc8e0'); heart(84, 6, '#ffb8c8');
  }, [5, 2.2]);
}
// 글자 티셔츠 앞판 그림: egen = 궁서체 '에겐남' (public/textures/tee-egennam.png · 미리 만든 그림) · 404 = 픽셀 글자 (코드로 찍음)
//  둘 다 글꼴 파일 없이 어디서나 같은 모양 · 투명 바탕
const PIXEL = {
  4: ['10001', '10001', '10001', '11111', '00001', '00001', '00001'], 0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
};
const teePrintCache = new Map(), teePrintDone = new Map(); // 준비된 재질은 바로 씀 (상점 아이콘이 글자까지 찍게)
export function teePrintMat(kind) {
  if (!teePrintCache.has(kind)) teePrintCache.set(kind, new Promise((resolve) => {
    const done = (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const m = charMat({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); teePrintDone.set(kind, m); resolve(m); };
    if (kind === 'egen') {
      if (typeof Image === 'undefined') { resolve(null); return; } // node 테스트
      new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL || '/'}textures/tee-egennam.png`, done, undefined, () => resolve(null));
      return;
    }
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const line = (text, px, y) => {
      const w = text.length * 5 * px + (text.length - 1) * px;
      [...text].forEach((ch, i) => PIXEL[ch].forEach((row, r) => [...row].forEach((on, col) => { if (on === '1') g.fillRect(256 - w / 2 + i * 6 * px + col * px, y + r * px, px, px); })));
    };
    g.fillStyle = '#1b1b1f'; line('404', 16, 18); line('ERROR', 9, 160);
    done(new THREE.CanvasTexture(c));
  }));
  return teePrintCache.get(kind);
}
// 머리카락 안쪽 (아래에서 올려다볼 때 보이는 면): 조금 어둡게
const hairInsideCache = new Map();
function hairInside(c) {
  if (!hairInsideCache.has(c)) hairInsideCache.set(c, charMat({ color: new THREE.Color(c).offsetHSL(0, 0, -0.07), side: THREE.BackSide }));
  return hairInsideCache.get(c);
}

// ============================================================
//  Avatar
// ============================================================
export class Avatar {
  constructor(lookIn, { height = 1.7 } = {}) {
    const look = normalizeLook(validLook(lookIn) ? lookIn : defaultLook());
    this.look = look;
    const s = (this.s = height / (look.type === 'human' ? PROP.human : PROP.animal).headTop);
    this.root = new THREE.Group();
    this.torso = new THREE.Group();
    this.root.add(this.torso);
    this.joints = {}; this.meshes = [];
    const fur = look.type === 'human' ? look.skin : (look.fur || '#ffffff');
    const M = (c) => charMat(c);
    // part: 지금 그리는 부위 (몸 · top · bottom · onepiece · outer · neckAcc · hat · faceAcc · backAcc) → 상점 아이콘이 그 부위 메시만 찍음
    this.part = 'body';
    const add = (parent, geo, mat, x, y, z, sx, sy, sz) => {
      const m = new THREE.Mesh(geo, typeof mat === 'string' ? M(mat) : mat);
      m.position.set(x * s, y * s, z * s); m.scale.set(sx * s, (sy ?? sx) * s, (sz ?? sx) * s);
      m.userData.part = this.part;
      parent.add(m); this.meshes.push(m);
      return m;
    };
    this.add = add;
    const joint = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x * s, y * s, z * s); parent.add(g); this.joints[name] = g; return g; };
    // 칸 단위 자리에 늘이고 줄인 묶음 (사람 몸에 옛 옷 모양을 맞출 때)
    const fit = (parent, [x, y, z], [sx, sy, sz]) => { const g = new THREE.Group(); g.position.set(x * s, y * s, z * s); g.scale.set(sx, sy, sz); parent.add(g); return g; };
    const human = look.type === 'human', P = (this.P = human ? PROP.human : PROP.animal);

    // 겹쳐 입기: 몸통을 덮는 옷(inner = 한벌옷 또는 상의) 위에 목 소품 · 멜빵 · 니트 · 아우터 · 등 소품
    const fitting = (this.outfit = outfitOf(look)), bottom = fitting.bottom, outer = fitting.outer, knit = fitting.knit;
    const inner = fitting.onepiece || fitting.top, innerPart = fitting.onepiece ? 'onepiece' : 'top';
    const topCol = inner.colors[0], top2 = inner.colors[1] || '#ffffff';
    // 다리: 원피스 · 치마는 맨다리, 슈트 · 멜빵(하의)은 바지
    const costume = fitting.costume;
    const legStyle = costume ? 'bare' : fitting.onepiece ? (DRESSES.has(inner.style) || inner.style === 'puffdress' || inner.style === 'cropdress' ? 'bare' : 'pants') : ({ skirt: 'bare', hskirt: 'bare', flareskirt: 'bare', pleatskirt: 'bare', checkskirt: 'bare', maxiskirt: 'bare', slacks: 'pants', overalls: 'pants' }[bottom.style] || bottom.style);
    const racingSuit = inner.style === 'racesuit';
    const racingInk = inner.colors[2] || '#15171c';
    const legCol = fitting.onepiece ? (racingSuit ? racingInk : look.pants || look.fur) : bottom.colors[0];
    const legPart = fitting.onepiece ? 'onepiece' : 'bottom';

    // 다리
    const shoe = racingSuit ? '#101217' : look.shoe || '#7a5a43';
    const shoeSole = racingSuit ? '#30343b' : '#f3e6d4';
    for (const [name, sx] of [['legL', -1], ['legR', 1]]) {
      const j = joint(name, this.root, sx * P.leg[0], P.leg[1], 0);
      // 허벅지 (엉덩이 관절) → 무릎 관절 → 종아리·신발. 무릎 구가 굽힌 자리를 메움
      const knee = joint(name === 'legL' ? 'kneeL' : 'kneeR', j, 0, P.knee, 0);
      const foot = -P.leg[1] - P.knee; // 무릎 기준 바닥 높이

      // 겹치는 순서 (안 → 밖): 다리 → 스타킹(다리 살을 타이츠로) → 양말 → 하의 → 신발
      const stock = fitting.stocking, legSkin = stock ? legwearMat(stock) : fur, slim = legStyle === 'pants' || legStyle === 'wide' ? 0.95 : 1;
      this.part = stock ? 'stocking' : 'body';
      add(j, hlathe('thigh', THIGH), legSkin, 0, 0, 0, 1);
      add(knee, hlathe('shin', SHIN), legSkin, 0, 0, 0, slim, 1, slim);
      add(knee, sph(12, 8), stock ? legSkin : fur, 0, 0, 0, 0.75); // 굽힐 때 틈만 메우는 작은 구 (관보다 가늘어 평소엔 안 보임)
      const boots = fitting.shoes?.style === 'longboots';
      if (KNEE_SOCKS.has(fitting.socks?.style)) {
        // 니삭스: 발목 ~ 무릎 위 (종아리 조각 + 허벅지 조각 · 굽힐 때 무릎 틈도 양말 색) · 허벅지 쪽 맨 위 밴드
        this.part = 'socks';
        const [c0, c1 = shade(c0, -0.05)] = fitting.socks.colors, stripe = fitting.socks.style === 'stripeknee';
        // 줄무늬는 무릎 관절 · 엉덩이 관절 조각이 같은 높이에서 같은 줄이 되게 허벅지 조각 무늬를 무릎 높이만큼 밀어 줌
        const mat = stripe ? sockStripeMat(c0, c1, 0) : laceMat(c0, c1), upMat = stripe ? sockStripeMat(c0, c1, -P.knee) : mat;
        add(knee, hlathe('kneeSock', KNEE_SOCK), mat, 0, 0, 0, slim, 1, slim);
        add(j, hlathe('kneeSockUp', KNEE_SOCK_UP), upMat, 0, 0, 0, slim, 1, slim);
        add(knee, sph(12, 8), mat, 0, 0, 0, 0.8 * slim);
        const [rTop, yTop] = KNEE_SOCK_UP[KNEE_SOCK_UP.length - 1];
        add(j, cyl(1, 1, 18), c0, 0, yTop - 0.08, 0, (rTop + 0.04) * slim, 0.28, (rTop + 0.04) * slim);
      } else if (fitting.socks) {
        // 양말: 발목 ~ 종아리 (다리보다 조금 굵게) · 맨 위 밴드 · 반스타킹은 무릎 바로 아래까지 (골지 밴드)
        //  롱부츠를 신으면 양말 끝이 부츠 목 위로 살짝 보이게 (짧은 양말도 부츠 위로 접힌 단만)
        this.part = 'socks';
        const knees = fitting.socks.style === 'halfknee', pts = knees ? KNEESOCK : SOCK;
        const [c0, c1 = '#ffffff', c2 = c0] = fitting.socks.colors;
        const ankle = fitting.socks.style === 'anklesocks', prof = knees ? pts : ankle ? ANKLE_SOCK : SOCK;
        const sockGeo = hlathe(knees ? 'kneesock' : ankle ? 'ankleSock' : 'sock', prof), png = fitting.socks.png && !knees && !ankle; // 그림 PNG 크루 양말 (줄무늬 등)
        add(knee, png ? legGeo('sock', sockGeo, LEG_PNG.socks, 0, 1, sx > 0) : sockGeo, png ? pngMat(fitting.socks.png, c0) : fitting.socks.style === 'dotsocks' ? dotMat(c0, c1, 0.34, [9, 16]) : ankle ? knitTileMat(c0, [14, 30]) : c0, 0, 0, 0, slim, 1, slim);
        let [rTop, yTop] = prof[prof.length - 1];
        if (boots && yTop < BOOT_TOP + SOCK_PEEK) { rTop = 0.82; yTop = BOOT_TOP + SOCK_PEEK; } // 짧은 양말: 부츠 목 위로 접힌 단만
        const bh = boots ? Math.min(knees ? 0.34 : 0.24, yTop - BOOT_TOP - 0.02) : knees ? 0.34 : 0.24; // 밴드는 부츠 목 위에만 (부츠를 뚫지 않게)
        add(knee, cyl(1, 1, 18), knees ? ribMat(c2) : c2, 0, yTop - bh / 2, 0, (rTop + 0.05) * slim, bh, (rTop + 0.05) * slim);
      }
      this.part = legPart;
      if (legStyle === 'pants' && bottom?.png) {
        // 그림 PNG 청바지: 위 절반 = 허벅지 · 아래 절반 = 종아리 (찢어진 무릎 · 워싱 · 박음질) · 밑단은 운동화 목을 살짝 덮음
        const m = pngMat(bottom.png, legCol), r = sx > 0;
        add(j, legGeo('pantsUp', hlathe('pantsUp', PANTS_UP), LEG_PNG.jeansUp, 0.5, 1, r), m, 0, 0, 0, 1);
        add(knee, legGeo('jeansLow', hlathe('jeansLow', JEANS_LOW), LEG_PNG.jeansLow, 0, 0.5, r), m, 0, 0, 0, 1);
        add(knee, hlathe('jeansLow', JEANS_LOW), hairInside(legCol), 0, 0, 0, 1);
      } else if (legStyle === 'pants') {
        add(j, hlathe('pantsUp', PANTS_UP), legCol, 0, 0, 0, 1);
        add(knee, hlathe('pantsLow', PANTS_LOW), legCol, 0, 0, 0, 1);
        add(knee, sph(12, 8), legCol, 0, 0, 0, 0.92);
        if (racingSuit) {
          // 1970s motorsport leather: broad team-colour outside panel with a crisp white seam.
          add(j, box(), topCol, sx * 0.72, -1.0, 0.46, 0.34, 3.9, 0.18);
          add(knee, box(), topCol, sx * 0.68, -1.0, 0.43, 0.31, 3.55, 0.17);
          add(j, box(), top2, sx * 0.46, -1.0, 0.59, 0.065, 3.9, 0.12);
          add(knee, box(), top2, sx * 0.44, -1.0, 0.55, 0.065, 3.55, 0.12);
          add(knee, box(), shade(topCol, -0.12), 0, -3.55, 0.54, 0.76, 0.26, 0.14);
        }
        // 정장 바지: 앞 가운데 세로 주름선 (허벅지 · 종아리 앞면을 따라 살짝 밝게)
        if (bottom?.style === 'slacks') for (const [p, pts] of [[j, PANTS_UP], [knee, PANTS_LOW]]) {
          const [[r0, y0], , , [r1, y1]] = pts, len = Math.hypot(y1 - y0, r1 - r0);
          add(p, box(), shade(legCol, 0.045), 0, (y0 + y1) / 2, (r0 + r1) / 2 + 0.01, 0.05, len, 0.03).rotation.x = Math.atan2(r1 - r0, y1 - y0);
        }
      } else if (legStyle === 'shorts') add(j, hlathe('shorts', SHORTS), legCol, 0, 0, 0, 1);
      else if (legStyle === 'swimtrunks') {
        // 남자 수영 반바지: 반바지 껍질에 그림 PNG (가운데 = 다리 앞 · 0.25 = 바깥쪽) · 밑단 띠
        add(j, legGeo('trunks', hlathe('shorts', SHORTS), [SHORTS[0][1], SHORTS.at(-1)[1]], 0, 1, sx > 0), bottom.png ? pngMat(bottom.png, legCol) : legCol, 0, 0, 0, 1);
        add(j, hlathe('shorts', SHORTS), hairInside(legCol), 0, 0, 0, 1);
      }
      else if (legStyle === 'denimshorts') this.buildShortsLeg(j, bottom, sx);
      else if (legStyle === 'bermuda' || legStyle === 'wide') this.buildPantsLeg(j, knee, bottom, sx);
      this.part = 'body';
      if (fitting.shoes) { this.part = 'shoes'; this.buildShoe(knee, foot, fitting.shoes, sx, legStyle); this.part = 'body'; continue; }
      // 앞코가 둥글고 도톰한 신발: 바닥이 평평한 반구 + 밝은 밑창 · 발끝은 앞을 봄
      add(knee, halfSph(), shoe, 0, foot + 0.12, 0.45, 1.05, 1.26, 2.0);
      add(knee, cyl(1, 1, 18), shoeSole, 0, foot + 0.09, 0.45, 1.11, 0.19, 2.06);
    }
    // 몸: 매끈한 회전체 (사람·동물 같음, 동물은 털 색 목·팔다리)
    //  모자·멜빵 같은 옷 장식은 옛 원통 기준 치수라 torsoG 로 줄여서 붙임
    const body = joint('body', this.torso, 0, P.body, 0);
    if (P.bodyK) body.scale.y = P.bodyK;
    const torsoG = fit(body, BODY_FIT.pos, BODY_FIT.scale);
    const bodyMat = inner.style === 'stripe' ? stripeMat(topCol, top2) : patternMat(inner, 'torso') || M(racingSuit ? racingInk : topCol);
    // 오버핏 상의는 몸판을 한 겹 크게 덮음 (멜빵 · 니트 · 아우터는 그 겉) · 멜빵을 입으면 상의 밑단은 멜빵 속에 넣어 입음
    const untuck = !fitting.onepiece && inner.style === 'untuckshirt'; // 밑단을 밖으로 뺀 셔츠: 하의 허리를 덮음
    this.untuck = untuck;
    const tucked = bottom?.style === 'overalls', topK = (this.topK = !fitting.onepiece && inner.fit === 'over' ? OVER_K : untuck ? 1.12 : 1);
    // 하이웨이스트 체크 스커트도 상의를 속에 넣어 입음 (스커트 허리가 상의 겉) · 허리가 낮은 미니 (waist: 'low' · 데님 미니) 는 상의 밑단이 허리를 덮음
    const tuck = tucked || (bottom?.style === 'checkskirt' && !untuck && bottom.waist !== 'low');
    // 몸통 = 윗옷 (어깨가 드러나는 윗옷은 맨살 몸통 위에 따로 입힘 · 낙서 무늬 티는 몸통에 무늬)
    //  크롭 티 · V넥 베이비돌도 몸통은 맨살 (배 · V넥 사이로 살이 보임 · 소매는 있음)
    const bareTop = BARE_TOPS.has(inner.style), skinTorso = SKIN_TORSO.has(inner.style), bodySkin = inner.style === 'layertee' ? doodleMat(topCol) : bodyMat;
    this.part = skinTorso ? 'body' : innerPart;
    if (inner.paint && DRESS_PAINTERS[inner.paint]) add(body, paintGeo('torso', torsoGeo(), Math.PI), dressPaintMat(inner), 0, 0, 0, 1);
    else if (inner.paint && GARMENT_PAINTERS[inner.paint]) add(body, paintGeo('torso', torsoGeo(), Math.PI), garmentMat(inner, bodyR), 0, 0, 0, 1);
    else if (inner.png && !skinTorso) add(body, paintGeo('torso', torsoGeo(), Math.PI, ...(STORY_DRESS[inner.style] ? DRESS_PNG_Y : [])), pngMat(inner.png, topCol), 0, 0, 0, 1);
    else add(body, torsoGeo(), skinTorso ? fur : bodySkin, 0, 0, 0, 1);
    // 바지 입으면 셔츠 아랫단 속에서 다리 사이를 바지 색 허리로 덮음
    this.part = legPart;
    if (legStyle === 'swimtrunks' && bottom.png) add(body, legGeo('trunksHips', hlathe('hips', HIPS, 20, 12), [HIPS[0][1], HIPS.at(-1)[1]], 0.72, 1, false), pngMat(bottom.png, legCol), 0, 0, 0, 1, 1, BODY_DEPTH); // 수영 반바지 엉덩이도 무늬
    else if (['pants', 'shorts', 'swimtrunks', 'bermuda', 'wide', 'denimshorts'].includes(legStyle)) add(body, hlathe('hips', HIPS, 20, 12), legCol, 0, 0, 0, 1, 1, BODY_DEPTH);
    // 크롭 상의: 밑단 아래로 맨살 배 → 하의 허리 (몸통 아랫단부터 허리 윗선까지 하의 색으로 감쌈 · 로우라이즈는 골반께)
    const cropHem = !fitting.onepiece ? CROP_HEM[inner.style] ?? null : null, rise = riseOf(bottom);
    if (cropHem !== null && !tucked) {
      const wc = bottom.style === 'pleatskirt' ? bottom.colors[0] : legCol, wm = bottom.check ? checkMat(wc, bottom.colors[1], bottom.colors[2], bottom.pleats * 4) : wc;
      add(body, wrapGeo(`waist${rise}`, { y0: -0.14, y1: rise, k: () => 1.022, ny: 4 }), wm, 0, 0, 0, 1);
      add(body, wrapGeo(`waistTop${rise}`, { y0: rise - 0.02, y1: rise + 0.03, k: (v) => 1.022 - 0.03 * v, ny: 1 }), shade(wc, -0.08), 0, 0, 0, 1); // 허리 윗단 (살 쪽으로 접혀 들어감)
      if (bottom.style === 'denimshorts') this.buildShortsWaist(body, bottom, rise);
      if (bottom.style === 'swimtrunks') for (const dx of [-0.13, 0.13]) { // 수영 반바지 앞 조임끈
        const p = torsoPoint(dx, rise - 0.06, 1.05); add(body, cyl(1, 1, 6), bottom.colors[1] || '#ffffff', p.x, p.y - 0.28, p.z, 0.05, 0.56, 0.05).rotation.z = dx;
        add(body, sph(8, 6), bottom.colors[1] || '#ffffff', p.x + dx * 0.3, p.y - 0.58, p.z, 0.09);
      }
    }
    if (['hskirt', 'flareskirt', 'pleatskirt', 'checkskirt', 'maxiskirt'].includes(bottom?.style)) this.buildBottomHuman(body, bottom);
    // 벨트: 하의 허리 윗선에 (상의 밑단 속) · 상의가 허리를 덮으면 그 속이라 그리지 않음 (크롭 상의 아래로만 보임)
    if (fitting.belt && cropHem !== null && cropHem > rise + 0.1) { this.part = 'belt'; this.buildBelt(body, fitting.belt, rise); }
    this.part = innerPart;
    if (look.number) add(torsoG, cyl(1, 1, 10), look.number, 0, 4.2, -3.55, 1.4, 0.2, 1.4).rotation.x = Math.PI / 2;
    const skirtCol = inner.style === 'dress' ? topCol : bottom?.style === 'skirt' ? bottom.colors[0] : null;
    this.buildTopHuman(body, torsoG, inner, topCol, top2, skirtCol, fitting.onepiece ? 'onepiece' : 'bottom', bodyMat);
    if (!fitting.onepiece) this.buildTopShell(body, inner, bodyMat, tuck);
    const drawnTopSource = look.drawnTopCanvas || look.drawnTopSurfaceArt || (look.drawnTopMode === 'surface' && DRAWN_HAIR_ID.test(look.drawnTop || '')
      ? `${import.meta.env?.VITE_API_BASE || ''}/api/v1/appearance/drawn-top/${look.drawnTop}.png` : null);
    let printSurface = null;
    if (inner.style === 'tee' && (drawnTopSource || PRINT_ID.test(look.print || ''))) {
      const m = add(body, printGeoHuman(), bodyMat, 0, 0, 0, 1);
      m.visible = false; m.userData.appearanceSurface = 'torso';
      if (drawnTopSource) { m.userData.clothingPaint = true; m.userData.paintUv = [1, 0]; }
      printSurface = drawnTopSource ? topSurfaceMats(drawnTopSource) : printMats(look.print);
      printSurface.then((mats) => { if (mats) { m.material = mats.torso; m.userData.clothingPaintTexture = mats.torso.map; m.visible = true; } });
    }
    this.part = 'body';
    add(body, cyl(1, 1, 16), fur, 0, P.neck, 0, 0.78, 1.8, 0.74); // 목 (어깨에 거의 묻힘)
    add(body, neckBaseGeo(), fur, 0, 0, 0, 1); // 라운드넥 위로 보이는 살
    this.part = innerPart;
    // 라운드넥 목둘레 (나그랑 · 링거 티는 소매 · 테두리 색)
    const neckRib = { raglan: top2, ringer: inner.colors[2] }[inner.style] || (inner.style === 'tee' && inner.png && top2) || ((inner.paint || inner.png) && STORY_DRESS[inner.style]?.(inner.colors).neck) || bodyMat;
    if (!HOODS.has(inner.style) && !bareTop && inner.style !== 'babydoll' && inner.style !== 'cropdress') add(body, torus(Math.PI * 2, 0.16), neckRib, 0, NECKLINE_Y, 0, 1.55, 1.52 * torsoDepth(NECKLINE_Y), 1.2).rotation.x = Math.PI / 2;
    // 목 소품 (상의 위 · 니트 · 아우터 아래) → 멜빵 가슴판 · 끈 → 니트 → 아우터
    if (fitting.neck && !CLOSED_NECK.has(outer?.style)) {
      this.part = 'neckAcc';
      const ng = topK > 1 ? new THREE.Group() : body; // 오버핏 상의면 그 겉둘레로
      if (ng !== body) { ng.scale.set(topK, 1, topK); body.add(ng); }
      this.buildNeck(ng, fitting.neck, inner, !!outer || !!knit);
    }
    if (tucked) { this.part = 'bottom'; this.buildOveralls(body, bottom, topK); }
    if (knit) { this.part = 'knit'; this.buildKnit(body, knit, inner, bodyMat); }
    // 아우터: 속에 입은 옷 둘레(오버핏 · 멜빵 · 니트)보다 좁으면 옆으로 부풀려 입힘 (몸 가운데 축 기준이라 모양은 그대로)
    const under = knit ? KNIT_K + 0.03 : tuck ? topK + 0.035 : topK;
    this.outerK = outer && under > 1 ? Math.max(1, (under + 0.03) / (OUTER_IN[outer.style] || 1.07)) : 1;
    if (outer) {
      this.part = 'outer';
      const og = new THREE.Group(); og.scale.set(this.outerK, 1, this.outerK); body.add(og);
      this.buildOuter(og, torsoG, outer);
    }
    this.part = 'body';
    // 팔 · 손 (손 관절 = 소품 붙이는 자리) · 아우터를 입으면 윗옷 소매 대신 아우터 소매
    const sleeveMat = inner.style === 'stripe' ? stripeMat(topCol, top2) : inner.style === 'raglan' ? M(top2) : patternMat(inner, 'sleeve') || bodySkin;
    const sleeve = outer ? 'outer' : knit ? 'knit' : bareTop ? 'bare' : LONG_SLEEVE.has(inner.style) ? 'long' : 'short';
    // 니트 속 긴소매 셔츠는 소맷단이 니트 소매 끝 밖으로
    const innerCuff = knit && LONG_SLEEVE.has(inner.style) && !HOODS.has(inner.style) ? sleeveMat : null;
    for (const [name, sx] of [['armL', -1], ['armR', 1]]) {
      // 전신 코스튬: 팔은 튀김 속에 있으니 어깨를 옆 · 아래로 옮겨 손만 허리께 튀김 밖으로 나오게
      const j = costume ? joint(name, this.torso, sx * (P.arm[0] + 2.6), P.arm[1] - 1.5, 0) : joint(name, this.torso, sx * P.arm[0], P.arm[1], 0);
      // 위팔 (어깨 관절) → 팔꿈치 관절 → 아래팔·손. 손 관절은 아래팔 끝 (소품 붙이는 자리)
      //  어깨 관절이 소매 윗부분 한가운데(몸통에 반쯤 묻힌 자리)라서 어떻게 돌려도 어깨에서 안 떨어짐
      const elbow = joint(name === 'armL' ? 'elbowL' : 'elbowR', j, 0, P.elbow, 0);
      const fl = P.hand - P.elbow; // 아래팔 길이 (음수)
      if (sleeve === 'outer') { this.part = 'outer'; this.buildOuterSleeve(j, elbow, outer); }
      else if (sleeve === 'knit') { this.part = 'knit'; this.buildKnitSleeve(j, elbow, knit, innerCuff, innerPart); }
      else if (sleeve === 'long' && PNG_SLEEVES[inner.style]) {
        // 그림 PNG 긴소매 (서스펜더 셔츠: 넓고 손등 쪽으로 · 꽈배기 니트): 그림 아래 띠 (왼팔 왼쪽 절반 · 오른팔 오른쪽 절반 · 위팔 위 · 아래팔 아래)
        this.part = innerPart;
        const [ku, kf, ky] = PNG_SLEEVES[inner.style], st = inner.style;
        const mat = inner.png ? pngMat(inner.png, topCol) : topCol, u0 = name === 'armL' ? 0 : 0.5, up = sleeveGeo(`${st}Up`, SLEEVE_UP, ku), fore = sleeveGeo(`${st}Fore`, SLEEVE_FORE, kf, 0, ky);
        add(j, inner.png ? stripGeo(`${st}Up${u0}`, up, u0, u0 + 0.5, 0.07, 0.14) : up, mat, 0, 0, 0, 1);
        add(elbow, sph(12, 8), topCol, 0, 0, 0, 0.7 * ku);
        add(elbow, inner.png ? stripGeo(`${st}Fore${u0}`, fore, u0, u0 + 0.5, 0, 0.07) : fore, mat, 0, 0, 0, 1);
      } else if (sleeve === 'long') {
        this.part = innerPart;
        // 오버핏은 소매도 굵게 · 헨리넥 맨투맨은 소매를 살짝 걷어 올림 (아래팔이 조금 보이고 접힌 단) · 7부 크롭 티는 팔꿈치 아래까지 (밑단 선)
        const sk = topK > 1 ? 1.14 : 1, roll = { henley: 0.66, croptee: 0.78 }[inner.style] || 1;
        add(j, sk > 1 ? sleeveGeo(`top${sk}`, SLEEVE_UP, sk) : hlathe('sleeveUp', SLEEVE_UP), sleeveMat, 0, 0, 0, 1);
        add(elbow, sph(12, 8), racingSuit ? racingInk : topCol, 0, 0, 0, 0.7 * sk); // 굽힐 때 틈만 메우는 작은 구 (줄무늬가 작은 구에 몰리지 않게 민무늬)
        add(elbow, sk > 1 || roll < 1 ? sleeveGeo(`topFore${sk}`, SLEEVE_FORE, sk, 0, roll) : hlathe('sleeveFore', SLEEVE_FORE), sleeveMat, 0, 0, 0, 1);
        if (roll < 1) add(elbow, cyl(1, 1, 16), shade(topCol, -0.04), 0, SLEEVE_FORE[0][1] * roll + 0.16, 0, 0.84 * sk, 0.36, 0.84 * sk);
        if (inner.style === 'pockethood') add(elbow, sph(12, 8), top2, 0, -0.35, -0.68, 0.48, 0.62, 0.16); // 동그란 팔꿈치 패치 (뒤쪽)
        if (racingSuit) {
          add(j, box(), topCol, sx * 0.62, -1.15, 0.34, 0.3, 3.1, 0.16);
          add(elbow, box(), topCol, sx * 0.52, -0.95, 0.3, 0.27, 2.65, 0.15);
          add(j, box(), top2, sx * 0.39, -1.15, 0.44, 0.06, 3.1, 0.1);
          add(elbow, box(), top2, sx * 0.34, -0.95, 0.4, 0.055, 2.65, 0.09);
          add(elbow, cyl(1, 1, 16), top2, 0, -2.5, 0, 1.0, 0.18, 1.0);
        }
      } else {
        // 반팔 소매 · 민소매는 어깨를 맨살로 둥글게 덮음 · 직접 그린 앞판은 반팔 소매까지 이어 입힘
        this.part = innerPart;
        if (sleeve === 'short' && inner.style === 'cropdress') {
          // 크롭 원피스 퍼프 소매: 그림 PNG 아래 띠 (왼팔 왼쪽 절반 · 오른팔 오른쪽 절반 · 아래 = 소맷단)
          const u0 = name === 'armL' ? 0 : 0.5;
          add(j, inner.png ? stripGeo(`cropPuff${u0}`, hlathe('puffSleeve', PUFF_SLEEVE, 20, 18), u0, u0 + 0.5, 0, 0.14) : hlathe('puffSleeve', PUFF_SLEEVE, 20, 18), inner.png ? pngMat(inner.png, topCol) : sleeveMat, 0, 0, 0, 1);
        } else if (sleeve === 'short' && PUFF_DRESSES.has(inner.style)) {
          const sd = STORY_DRESS[inner.style]?.(inner.colors), pk = sd?.puff || 1;
          add(j, hlathe('puffSleeve', PUFF_SLEEVE, 20, 18), sleeveMat, 0, 0, 0, pk);
          add(j, torus(Math.PI * 2, 0.14), sd?.cuff || top2, 0, (PUFF_SLEEVE[0][1] + 0.06) * pk, 0, 0.86 * pk, 0.86 * pk, 0.86 * pk).rotation.x = Math.PI / 2; // 오므린 소맷단
          if (sd?.arm) { // 퍼프 소매 속 흰 긴팔 블라우스 (손목까지)
            add(j, hlathe('sleeveUp', SLEEVE_UP), sd.arm, 0, 0, 0, 0.94);
            add(elbow, sph(12, 8), sd.arm, 0, 0, 0, 0.66);
            add(elbow, hlathe('sleeveFore', SLEEVE_FORE), sd.arm, 0, 0, 0, 0.94);
          }
        } else if (sleeve === 'short' && inner.style === 'puffdress') {
          // 퍼프 소매: 어깨에서 둥글게 부푼 짧은 소매 + 고무줄로 오므린 소맷단
          add(j, sph(16, 12), sleeveMat, 0, -0.62, 0, 1.3, 1.12, 1.3);
          add(j, cyl(1, 1, 16), shade(topCol, -0.05), 0, -1.48, 0, 0.98, 0.2, 0.98);
          for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; add(j, box(), shade(topCol, -0.07), Math.sin(a) * 1.0, -1.34, Math.cos(a) * 1.0, 0.05, 0.28, 0.05).rotation.y = a; } // 오므린 주름
        } else if (sleeve === 'short') {
          // 그림 PNG 반팔 (체리 티): 그림 아래 띠 (왼팔 왼쪽 절반 · 오른팔 오른쪽 절반 · 아래 = 소맷단)
          //  sleeve: 'elbow' (드롭숄더 오버핏 티): 넉넉하게 굵고 팔꿈치까지 내려오는 소매
          const u0 = name === 'armL' ? 0 : 0.5, elbowLen = inner.sleeve === 'elbow', sg = elbowLen ? sleeveGeo('teeElbow', SLEEVE, 1.16, 0, 1.28) : hlathe('sleeve', SLEEVE);
          add(j, inner.png ? stripGeo(`teeSleeve${elbowLen}${u0}`, sg, u0, u0 + 0.5, 0, 0.14) : sg, inner.png ? pngMat(inner.png, topCol) : sleeveMat, 0, 0, 0, 1);
          if (inner.style === 'ringer') add(j, cyl(1, 1, 16), inner.colors[2], 0, SLEEVE[1][1] + 0.08, 0, 1.13, 0.2, 1.13); // 링거 소매 테두리
          if (printSurface) {
            const printedSleeve = add(j, printSleeveGeoHuman(), sleeveMat, 0, 0, 0, 1);
            printedSleeve.visible = false; printedSleeve.userData.appearanceSurface = name;
            if (drawnTopSource) { printedSleeve.userData.clothingPaint = true; printedSleeve.userData.paintUv = [0.25, name === 'armL' ? 0 : 0.75]; }
            printSurface.then((mats) => { if (mats) { printedSleeve.material = mats[name]; printedSleeve.userData.clothingPaintTexture = mats[name].map; printedSleeve.visible = true; } });
          }
        }
        this.part = 'body';
        if (sleeve === 'bare') add(j, hlathe('armCap', ARM_CAP), fur, 0, 0, 0, 1);
        add(j, hlathe('upperArm', UPPER_ARM), fur, 0, 0, 0, 1);
        add(elbow, sph(12, 8), fur, 0, 0, 0, 0.52); // 굽힐 때 틈만 메우는 작은 구
      }
      this.part = 'body';
      add(elbow, hlathe('forearm', FOREARM), fur, 0, 0, 0, 1);
      // 벙어리장갑 손: 손목보다 조금 큰 둥근 손 + 앞쪽(몸 쪽)으로 나온 엄지
      add(elbow, sph(14, 10), fur, 0, fl - 0.05, 0.04, 0.7, 0.78, 0.62);
      add(elbow, sph(10, 8), fur, -sx * 0.16, fl + 0.12, 0.46, 0.25, 0.36, 0.25).rotation.x = 0.35;
      joint(name === 'armL' ? 'handL' : 'handR', elbow, 0, fl, 0);
    }
    // 머리
    const head = joint('head', this.torso, 0, P.head, 0);
    head.scale.setScalar(P.headK || 1);
    if (P.headW) head.scale.x *= P.headW;
    const hc = (this.hc = P.hc);
    this.eyes = []; this.ears = [];
    if (human) {
      add(head, headGeo(), fur, 0, hc, 0, ...P.head3);
      const earX = (P.head3[0] - 0.05) * headW(-0.6 / P.head3[1]);
      if (!costume) for (const sx of [-1, 1]) add(head, sph(14, 10), fur, sx * earX, hc - 0.6, -0.2, 0.85, 1.2, 0.6).rotation.y = sx * 0.3; // 동그란 귀 (짧은 머리면 옆으로 보임)
      this.buildFacePaint(head, hc, look);
      if (!costume) this.buildHair(head, hc, look); // 전신 코스튬은 얼굴만 보이고 머리카락은 후드 속
    } else {
      add(head, sph(32, 24), fur, 0, hc, 0, ...P.head3);
      this.buildFace(head, hc, look);
      this.buildType(head, hc, look, fur, add, M);
    }

    this.part = 'hat';
    if (!costume) this.buildHat(head, hc, look);
    this.part = 'faceAcc';
    this.buildAcc(head, torsoG, hc, { ...look, acc: look.faceAcc !== 'none' ? look.faceAcc : look.acc });
    // 얼굴 꾸밈 (반창고 등): 얼굴 그림 위에 투명 그림 PNG 한 겹 (얼굴 그림과 같은 자리 · 안경 · 헤어 아래)
    this.part = 'faceDeco';
    //  동물은 둥근 머리 크기에 맞춰 같은 자리 (주둥이 · 입체 눈보다 조금 바깥)
    const deco = look.faceDeco && look.faceDeco !== 'none' ? CUSTOM_ITEMS[look.faceDeco] : null;
    if (deco?.png) { const [rx, ry, rz] = P.head3, k = human ? 1.012 : 1.05, low = LOW_DECOS.has(deco.style); this.add(head, human ? faceGeo(low) : animalFaceGeo(low), pngDecalMat(deco.png), 0, human ? hc : hc + 0.6, 0, rx * k, ry * k, rz * k); }
    this.part = 'backAcc';
    //  가방 부위 백팩을 메면 등 소품 백팩 (노란 가방) 은 그리지 않음 (둘 다 등에 겹침)
    if (!costume && look.backAcc && look.backAcc !== 'none' && look.backAcc !== look.acc && !(fitting.bag?.style === 'backpack' && CUSTOM_ITEMS[look.backAcc]?.style === 'backpack')) this.buildAcc(head, torsoG, hc, { ...look, acc: look.backAcc });
    // 크로스백: 끈이 상의 · 아우터 위로 어깨에서 반대쪽 옆구리까지 대각선 (등 소품과 같이 멤)
    if (fitting.bag) { this.part = 'bag'; this.buildBag(body, fitting.bag, outer); }
    // 손 소품 (인형 등): 그림 쪽 기준 왼손 (handL) 에 쥐고 몸 앞 옆으로 늘어뜨림 · 미니게임은 제 소품을 쥐므로 handProp 을 숨김
    if (fitting.handAcc) { this.part = 'handAcc'; this.handProp = this.buildHandAcc(this.joints.handL, fitting.handAcc); }
    this.part = 'body';
    this.meshBatch = batchStaticAvatarMeshes(this);
    blobShadow(this.root, 4.3 * s);

    this.height = height;
    this.armOut = costume ? 0.5 : 0.15; // 위팔이 몸에서 살짝 벌어지고 팔꿈치에서 조금 더 (A자) · 전신 코스튬은 팔을 튀김옷 밖으로 벌림
    this.fidget = { t: 3 + Math.random() * 4, pose: 0, w: 0 }; // 서 있을 때 가끔 섞는 포즈
    this.phase = 0; this.idleT = 0; this.blinkT = 2 + Math.random() * 3;
  }

  // 1인칭: 머리(머리카락·모자·얼굴 장식 포함)만 숨김 → 내려다보면 내 몸·손·신발이 보임
  setFirstPerson(on) { this.joints.head.visible = !on; }
  // 1인칭이어도 카메라가 실제로 머리 속(머리 가운데에서 0.45m · 몸 크기 비례)에 들어왔을 때만 머리를 숨김
  //  3인칭 ↔ 1인칭으로 카메라가 날아가는 동안(상점 · 대화를 닫은 직후 등) 바깥에서 머리 없는 몸이 보이지 않게
  hideHeadNear(camPos, fp) {
    const k = this.root.scale.y, c = this.headCenter(_headC);
    this.setFirstPerson(fp && c.distanceToSquared(camPos) < (0.45 * k) ** 2);
  }
  // 머리 가운데 (목 관절에서 머리 위쪽으로 0.35 · 몸 크기 비례) + 얼굴 쪽으로 fwd — 머리 관절의 지금 방향을 따름
  //  서 있을 때 머리 가운데 + 얼굴 쪽 FP_FWD ≈ 1인칭 눈자리 (fpEye) · 헤엄치며 엎드리고 고개를 들면 그 머리를 따라감 (engine 1인칭 헤엄 눈)
  headCenter(out, fwd = 0) {
    const k = this.root.scale.y, head = this.joints.head;
    head.getWorldPosition(out);
    return out.add(_headUp.set(0, 0.35 * k, fwd * k).applyQuaternion(head.getWorldQuaternion(_headQ)));
  }

  // 윗옷 모양 (몸 관절 기준, 칸 단위)
  buildTop(body, top, c1, c2) {
    const add = this.add;
    if (top.style === 'hoodie') {
      add(body, torus(Math.PI * 2, 0.45), c1, 0, 7.0, -0.6, 2.6, 2.6, 2.2).rotation.x = Math.PI / 2;
      add(body, sph(12, 8), c1, 0, 7.1, -3.0, 2.4, 1.8, 1.4);
      add(body, box(), c1, 0, 2.2, 3.8, 3.4, 1.6, 0.5);
      for (const sx of [-0.6, 0.6]) add(body, cyl(1, 1, 6), '#ffffff', sx, 5.2, 3.75, 0.12, 2.2, 0.12);
    } else if (top.style === 'racesuit') {
      // 레이싱 슈트 (레이싱 리그 승급 보상): 가운데 지퍼 줄 + 양옆 줄 + 깃
      add(body, box(), c2, 0, 3.8, 3.55, 1.2, 6.6, 0.3);
      for (const sx of [-1, 1]) add(body, box(), c2, sx * 3.3, 3.6, 0, 0.5, 6.4, 6.6);
      add(body, cyl(1, 1, 18), c2, 0, 7.0, 0, 2.6, 0.8, 2.4);
    } else if (top.style === 'jacket') {
      add(body, box(), c2, 0, 3.8, 3.55, 1.5, 6.6, 0.3);
      for (const sx of [-1, 1]) { const l = add(body, box(), c1, sx * 1.15, 6.0, 3.65, 0.9, 2.6, 0.35); l.rotation.z = sx * 0.35; }
      for (const y of [2.2, 4.0]) add(body, sph(6, 6), '#6b4f2e', 0.95, y, 3.75, 0.25);
    }
  }

  // 사람 윗옷: 장식을 몸통 겉면에 딱 붙임 (옆에서 봐도 떠 있지 않게) · 모자·멜빵은 옛 치수(fitG) 그대로
  //  skirtPart: 치마 부위 (원피스 치마 = onepiece · 손님 치마 = bottom) · mat: 몸판 재질 (무늬 셔츠 깃)
  //  오버핏(this.topK > 1)은 몸판 겉껍질(buildTopShell) 위에 장식을 붙임
  buildTopHuman(body, fitG, top, c1, c2, skirtCol, skirtPart, mat = c1) {
    const add = this.add, c3 = top.colors[2] || '#17191d';
    if (top.style === 'cropdress') { this.buildCropDress(body, top); return; }
    if (top.style === 'texttee') {
      // 글자 티셔츠 (흰 반팔 라운드넥): 가슴 가운데 글자 (미리 만든 그림 · 기기 글꼴과 상관없이 같은 모양 · teePrintMat)
      const ready = teePrintDone.get(top.print), m = add(body, torsoPatch('teePrint', 3.15, 5.55, () => [-0.68, 0.68], 1.016, 10, 16), ready || charMat(c1), 0, 0, 0, 1);
      if (!ready) { m.visible = false; teePrintMat(top.print).then((mat) => { if (mat) { m.material = mat; m.visible = true; } }); }
    } else if (top.style === 'halterzip' || top.style === 'halterstripe') {
      // 홀터넥 나시: 앞판이 목까지 올라가 목을 두르는 끈에 걸림 · 어깨와 윗등은 드러남
      //  울트라마린: 골지 · 앞 가운데 은색 지퍼(끝까지 잠금) · 목둘레 작은 U 홈 / 연분홍 줄무늬: 가로 줄무늬 · 둘 다 몸통 길이
      const zip = top.style === 'halterzip', lo = -0.12, mat = zip ? ribMat(c1) : bandMat(c1, c2, 7);
      const edge = (a) => halterEdge(a, zip);
      add(body, wrapGeo(`halter${zip}`, { y0: lo, y1: edge, k: () => 1.014, ny: 22, nu: 96 }), mat, 0, 0, 0, 1);
      add(body, wrapGeo(`halterIn${zip}`, { y0: lo, y1: edge, k: () => 1.01, ny: 22, nu: 96 }), tankInside(c1), 0, 0, 0, 1);
      add(body, torus(Math.PI * 2, 0.17), zip ? c1 : bandMat(c1, c2, 3), 0, 6.62, 0, 1.5, 1.5 * 0.86, 1.2).rotation.x = Math.PI / 2; // 목을 두르는 끈
      if (zip && (!this.outfit?.outer || OPEN_OUTERS.has(this.outfit.outer.style))) { // 지퍼는 아우터 속이면 안 그림 (앞이 열린 아우터면 앞섶 사이로 보임)
        add(body, torsoPatch('halterZip', lo + 0.05, 5.95, () => [-0.03, 0.03], 1.03, 12, 2), c2, 0, 0, 0, 1);
        const p = torsoPoint(0, 5.75, 1.045); add(body, box(), shade(c2, 0.08), p.x, p.y, p.z, 0.16, 0.34, 0.06); // 지퍼 손잡이
      }
    } else if (top.style === 'cami') {
      // 아이보리 캐미솔: 빨간 얇은 어깨끈 · 목선과 밑단에 빨간 물결 테두리 · 가슴 가운데 작은 빨간 리본 · 왼쪽 아래 작은 딸기 둘
      add(body, wrapGeo('cami', { y0: -0.12, y1: camiEdge, k: () => 1.014, ny: 18, nu: 96 }), c1, 0, 0, 0, 1);
      add(body, wrapGeo('camiIn', { y0: -0.12, y1: camiEdge, k: () => 1.01, ny: 18, nu: 96 }), tankInside(c1), 0, 0, 0, 1);
      for (const sx of [-1, 1]) for (const back of [0, 1]) {
        const a = back ? Math.PI - 0.62 : 0.62;
        add(body, torsoPatch(`camiStrap${sx}${back}`, camiEdge(sx * a) - 0.05, NECKLINE_Y - 0.02, () => (sx > 0 ? [a - 0.05, a + 0.05] : [-a - 0.05, -a + 0.05]), 1.022, 8, 2), c2, 0, 0, 0, 1);
      }
      // 몸에서 조금 떠 있는 장식(테두리 · 리본 · 딸기)은 아우터가 덮는 높이면 그리지 않음 (아우터를 뚫고 보이지 않게)
      //  크롭 아우터 아래로 나오는 밑단 · 딸기는 그대로 · 앞이 열린 아우터면 앞섶 사이 리본은 보임
      const covered = (y) => coveredByOuter(this.outfit?.outer, y), open = OPEN_OUTERS.has(this.outfit?.outer?.style);
      if (!covered(camiEdge(1))) add(body, wavyRing('camiTop', camiEdge, 1.026), c2, 0, 0, 0, 1);
      if (!covered(-0.02)) add(body, wavyRing('camiHem', () => -0.02, 1.03), c2, 0, 0, 0, 1);
      const bow = torsoPoint(0, camiEdge(0) - 0.32, 1.04);
      if (!covered(bow.y) || open) {
        for (const bx of [-1, 1]) add(body, cone(8), c2, bow.x + bx * 0.24, bow.y, bow.z, 0.22, 0.32, 0.12).rotation.z = bx * Math.PI / 2;
        add(body, sph(8, 6), shade(c2, -0.08), bow.x, bow.y, bow.z + 0.04, 0.12);
      }
      for (const [a, y] of [[0.42, 1.05], [0.62, 0.55]]) { // 입은 사람 왼쪽 (+x) 아래
        if (covered(y + 0.3)) continue;
        const p = torsoPoint(a, y, 1.03);
        add(body, sph(10, 8), c2, p.x, p.y, p.z, 0.2, 0.25, 0.09);
        add(body, sph(8, 6), c3 || '#3fa34d', p.x, p.y + 0.22, p.z + 0.01, 0.15, 0.07, 0.07);
      }
    } else if (top.style === 'croptee') {
      // 7부 흰색 크롭 티 (슬림핏): 맨살 몸통 위에 배꼽 위까지 · 라운드넥 · 밑단 접단 선 (소매는 7부 긴소매)
      const hem = CROP_HEM.croptee;
      add(body, wrapGeo('cropTee', { y0: hem, y1: NECKLINE_Y, k: () => 1.012, ny: 20, nu: 72 }), c1, 0, 0, 0, 1);
      add(body, wrapGeo('cropTeeIn', { y0: hem, y1: NECKLINE_Y, k: () => 1.006, ny: 20, nu: 72 }), tankInside(c1), 0, 0, 0, 1);
      add(body, wrapGeo('cropTeeHem', { y0: hem, y1: hem + 0.22, k: () => 1.02, ny: 1, nu: 72 }), c2, 0, 0, 0, 1);
    } else if (top.style === 'tubetop') {
      // 블랙 튜브탑: 어깨끈 없이 가슴 위 일자 윗단 · 배꼽 위 기장 · 몸에 붙는 핏 · 가슴 앞 가로 드레이프 주름 (윗단 · 밑단 테두리)
      const hem = CROP_HEM.tubetop, top0 = (a) => 4.95 - 0.25 * sstep(0.8, 2.4, Math.abs(a));
      add(body, wrapGeo('tube', { y0: hem, y1: top0, k: () => 1.016, ny: 16, nu: 80 }), c1, 0, 0, 0, 1);
      add(body, wrapGeo('tubeIn', { y0: hem, y1: top0, k: () => 1.01, ny: 16, nu: 80 }), tankInside(c1), 0, 0, 0, 1);
      add(body, wrapGeo('tubeTopEdge', { y0: (a) => top0(a) - 0.16, y1: top0, k: () => 1.03, ny: 1, nu: 80 }), shade(c1, 0.025), 0, 0, 0, 1);
      add(body, wrapGeo('tubeHem', { y0: hem, y1: hem + 0.16, k: () => 1.026, ny: 1, nu: 80 }), shade(c1, 0.02), 0, 0, 0, 1);
      // 드레이프: 가슴 가운데로 모여 양옆으로 올라가는 부드러운 주름 셋 (같은 검정에서 아주 조금 밝은 결)
      for (let i = 0; i < 3; i++) {
        const y = 3.7 + i * 0.36, w = 0.66 - i * 0.06;
        add(body, surfRibbon(`tubeFold${i}`, [[-w, y + 0.28], [-w * 0.5, y + 0.08], [0, y], [w * 0.5, y + 0.08], [w, y + 0.28]], 0.1, 1.026), shade(c1, 0.018), 0, 0, 0, 1);
      }
    } else if (top.style === 'bratop') {
      // 피팅룸 속옷 브라탑 (여자): 가슴만 덮는 스포츠 브라 · 넓은 어깨끈 · 밑단 고무 밴드 (배는 맨살)
      const hem = CROP_HEM.bratop, edge = (a) => camiEdge(a) + 0.08;
      add(body, wrapGeo('bra', { y0: hem, y1: edge, k: () => 1.016, ny: 12, nu: 80 }), c1, 0, 0, 0, 1);
      add(body, wrapGeo('braIn', { y0: hem, y1: edge, k: () => 1.01, ny: 12, nu: 80 }), tankInside(c1), 0, 0, 0, 1);
      add(body, wrapGeo('braBand', { y0: hem, y1: hem + 0.3, k: () => 1.026, ny: 1, nu: 80 }), c2, 0, 0, 0, 1);
      for (const sx of [-1, 1]) for (const back of [0, 1]) {
        const a = back ? Math.PI - 0.5 : 0.5;
        add(body, torsoPatch(`braStrap${sx}${back}`, edge(sx * a) - 0.05, NECKLINE_Y - 0.02, () => (sx > 0 ? [a - 0.1, a + 0.1] : [-a - 0.1, -a + 0.1]), 1.022, 8, 3), c1, 0, 0, 0, 1);
      }
    } else if (top.style === 'stripecami') {
      // 잔스트라이프 나시: 연보라 · 흰 가는 가로 줄무늬 캐미솔 · 얇은 어깨끈 · 몸통 길이 (윗단 흰 테)
      add(body, wrapGeo('scami', { y0: -0.12, y1: camiEdge, k: () => 1.014, ny: 18, nu: 96 }), bandMat(c1, c2, 22), 0, 0, 0, 1);
      add(body, wrapGeo('scamiIn', { y0: -0.12, y1: camiEdge, k: () => 1.01, ny: 18, nu: 96 }), tankInside(c2), 0, 0, 0, 1);
      add(body, wrapGeo('scamiEdge', { y0: (a) => camiEdge(a) - 0.1, y1: camiEdge, k: () => 1.022, ny: 1, nu: 96 }), c2, 0, 0, 0, 1);
      for (const sx of [-1, 1]) for (const back of [0, 1]) {
        const a = back ? Math.PI - 0.62 : 0.62;
        add(body, torsoPatch(`scamiStrap${sx}${back}`, camiEdge(sx * a) - 0.05, NECKLINE_Y - 0.02, () => (sx > 0 ? [a - 0.035, a + 0.035] : [-a - 0.035, -a + 0.035]), 1.022, 8, 2), c1, 0, 0, 0, 1);
      }
    } else if (top.style === 'babydoll') {
      // 흰색 V넥 베이비돌 블라우스: 맨살 몸통 위 · 적당히 파인 V넥 · 가슴 아래 절개선 · 그 아래로 A라인으로 퍼져 엉덩이를 살짝 덮는 밑단
      const seam = BABYDOLL_SEAM, vy = 4.55, hem = topHem(top), gapY = (y) => (y < vy ? 0 : 0.36 * ((y - vy) / (NECKLINE_Y - vy)) ** 0.8);
      const bod = { y0: seam, y1: NECKLINE_Y, gap: (v) => gapY(mix(seam, NECKLINE_Y, v)), k: () => 1.014, ny: 20, nu: 72 };
      add(body, wrapGeo('dollBodice', bod), c1, 0, 0, 0, 1);
      add(body, wrapGeo('dollBodiceIn', { ...bod, k: () => 1.008 }), tankInside(c1), 0, 0, 0, 1);
      for (const sx of [-1, 1]) add(body, torsoPatch(`dollV${sx}`, vy, NECKLINE_Y, (v) => { const a = gapY(mix(vy, NECKLINE_Y, v)); return sx > 0 ? [a, a + 0.06] : [-a - 0.06, -a]; }, 1.02, 12, 2), c2, 0, 0, 0, 1);
      add(body, wrapGeo('dollBackNeck', { y0: NECKLINE_Y - 0.12, y1: NECKLINE_Y, gap: () => 0.36, k: () => 1.02, ny: 1 }), c2, 0, 0, 0, 1);
      this.flareSkirt(body, 'doll', seam, hem, 1.016, 0.17, c1, c2);
    } else if (top.style === 'puffdress') {
      // 흰색 카라 퍼프 미니 원피스: 둥근 피터팬 카라 · 가슴 아래부터 A라인으로 넓게 퍼지는 미니 기장 (퍼프 소매는 팔에서)
      this.flareSkirt(body, 'puff', BABYDOLL_SEAM, PUFF_HEM, 1.016, 0.42, c1, c2);
      for (const sx of [-1, 1]) {
        // 피터팬 카라: 목둘레 앞에서 양쪽으로 둥글게 내려앉은 납작한 깃 (가운데에서 살짝 벌어짐)
        //  큰 머리에 가리지 않게 가슴께까지 넓게 · 테두리에 그늘 선
        const leaf = (v) => { const w = 0.8 * Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.88)) ** 0.6 + 0.04; return sx > 0 ? [0.04, 0.04 + w] : [-0.04 - w, -0.04]; };
        add(body, torsoPatch(`peterPanEdge${sx}`, 4.3, 6.4, (v) => { const [a, b] = leaf(1 - v); return sx > 0 ? [a - 0.01, b + 0.08] : [a - 0.08, b + 0.01]; }, (v) => 1.034 + 0.02 * v, 12, 10), shade(c1, -0.24), 0, 0, 0, 1);
        add(body, torsoPatch(`peterPan${sx}`, 4.42, 6.4, (v) => leaf(1 - v), (v) => 1.05 + 0.02 * v, 12, 10), c1, 0, 0, 0, 1);
      }
      add(body, wrapGeo('peterPanBack', { y0: 6.1, y1: 6.45, gap: () => 1.0, k: () => 1.03, ny: 1 }), c1, 0, 0, 0, 1);
    } else if (top.style === 'layertee') {
      // 민트 레이어드 반팔티: 낙서 무늬 반팔(몸통 · 소매 = doodleMat) + 목 뒤로 연분홍 줄무늬 홀터 끈 + 밑단 아래로 줄무늬 나시
      add(body, wrapGeo('layerUnder', { y0: -0.16, y1: 0.42, k: () => 1.012, ny: 4 }), bandMat(c2, c3 || '#ffffff', 3), 0, 0, 0, 1);
      add(body, wrapGeo('layerLip', { y0: 0.38, y1: 0.55, k: () => 1.034, ny: 2 }), c1, 0, 0, 0, 1);
      add(body, torus(Math.PI * 2, 0.15), bandMat(c2, c3 || '#ffffff', 3), 0, 6.7, -0.05, 1.42, 1.42 * 0.86, 1.2).rotation.x = Math.PI / 2;
    } else if (top.style === 'shrimp') {
      this.buildCostumeBody(body, top);
    } else if (top.style === 'angeldress') {
      this.buildAngelDress(body, top);
    } else if (top.style === 'untuckshirt') {
      // 서스펜더 셔츠: 몸통보다 넉넉한 껍질 (밑단 위 둥글게 부풂 · 하의 허리를 덮음) · 깃 · 끈 리본 · 서스펜더 · 주름 · 밑단 그늘은 그림 (PNG) · 뒷목 깃 받침만 입체
      const mat = top.png ? pngMat(top.png, c1) : c1, opt = { y0: SHIRT_HEM, y1: 6.3, k: (v) => shirtK(mix(SHIRT_HEM, 6.3, v)), ny: 30, nu: 72 };
      const shell = wrapGeo('untuckShirt', opt);
      add(body, top.png ? paintGeo('untuckShirt', shell) : shell, mat, 0, 0, 0, 1);
      add(body, wrapGeo('untuckShirtIn', { ...opt, k: (v) => opt.k(v) - 0.008 }), hairInside(top.colors[1] || c1), 0, 0, 0, 1);
      add(body, wrapGeo('collarStand', { y0: 6.05, y1: 6.75, gap: () => 0.18, k: () => 1.0, ny: 3, nu: 30 }), c1, 0, 0.18, 0, 1.06, 1, 1.08);
    } else if (top.style === 'ribbonblouse') {
      // 리본 타이 블라우스: 깃 · 리본 · 앞 여밈 · 줄무늬는 그림 (몸통) · 뒷목을 감싸는 깃 받침만 입체
      add(body, wrapGeo('collarStand', { y0: 6.05, y1: 6.75, gap: () => 0.18, k: () => 1.0, ny: 3, nu: 30 }), c1, 0, 0.18, 0, 1.06, 1, 1.08);
    } else if (STORY_DRESS[top.style]) {
      this.buildStoryDress(body, top);
    } else if (top.style === 'tank') {
      // 흰 골지 민소매: 깊게 파인 U넥 · 어깨 · 옆 · 뒤는 목둘레까지 덮고 팔은 맨살로 바로 나옴 (소매 · 어깨 덮개 없음)
      // 목 근처는 몸통이 급하게 휘어 각진 몸통 면이 천 밖으로 물결처럼 비쳐 보임 → 윗단 쪽만 천을 조금 더 띄움
      const loose = (v) => 1.012 + 0.035 * sstep(0.8, 1, v);
      add(body, wrapGeo('tank', { y0: -0.12, y1: tankEdge, k: loose, ny: 24, nu: 96 }), ribMat(c1), 0, 0, 0, 1);
      // 안쪽 면: 바깥과 거의 같은 색 (위에서 내려다볼 때 목둘레 천과 살 사이로 어두운 선이 비치지 않게)
      add(body, wrapGeo('tankIn', { y0: -0.12, y1: tankEdge, k: (v) => loose(v) - 0.004, ny: 24, nu: 96 }), tankInside(c1), 0, 0, 0, 1);
    } else if (top.style === 'blouse') {
      // 아이보리 핀턱 블라우스: 가슴 앞판에 세로 핀턱 여러 줄 (도드라진 가는 주름) · 앞판 가장자리 솔기
      for (let i = 0; i < 7; i++) {
        const a = -0.33 + i * 0.11;
        add(body, torsoPatch(`tuck${i}`, 3.2, 6.05, () => [a - 0.024, a + 0.008], 1.022), shade(c1, 0.04), 0, 0, 0, 1);
        add(body, torsoPatch(`tuckLine${i}`, 3.2, 6.05, () => [a + 0.008, a + 0.02], 1.02), shade(c1, -0.16), 0, 0, 0, 1);
      }
      for (const a of [-0.45, 0.45]) add(body, torsoPatch(`tuckSeam${a}`, 3.1, 6.1, () => [a - 0.012, a + 0.012], 1.014), shade(c1, -0.1), 0, 0, 0, 1);
    } else if (top.style === 'shirt') {
      // 흰 셔츠: 셔츠 카라(목을 세워 감싸는 깃 + 앞으로 접힌 뾰족한 깃 둘) · 앞 단추 여밈
      for (const sx of [-1, 1]) add(body, torsoPatch(`placketEdge${sx}`, 0.3, 6.15, () => [sx * 0.075 - 0.01, sx * 0.075 + 0.01], 1.018), shade(c1, -0.1), 0, 0, 0, 1);
      for (let i = 0; i < 5; i++) { const p = torsoPoint(0, 1.1 + i * 1.1, 1.03); add(body, sph(8, 6), shade(c2, -0.12), p.x, p.y, p.z, 0.17, 0.17, 0.09); }
      shirtCollar(add, body, c1);
    } else if (top.style === 'overshirt' || top.style === 'gingham') {
      // 화이트 오버핏 셔츠 (엉덩이를 덮는 기장) · 블루 잔체크 셔츠: 깃 · 앞 여밈 단 · 단추를 밑단까지 (기본 몸통 아래는 긴 밑단 위)
      const K = this.topK, hem = this.outfit?.bottom?.style === 'overalls' ? -0.12 : topHem(top), kAt = (y) => (K > 1 ? K : y < 0.3 ? 1.02 : 1);
      const gingham = top.style === 'gingham', edge = gingham ? '#ffffff' : shade(c1, -0.1);
      for (const sx of [-1, 1]) add(body, torsoPatch(`placket${top.style}${hem}${sx}`, hem + 0.04, 6.15, (v) => [sx * 0.075 - 0.012, sx * 0.075 + 0.012], (v) => kAt(mix(hem, 6.15, v)) + 0.016, 16, 2), edge, 0, 0, 0, 1);
      const tie = this.outfit?.neck?.style === 'tie';
      for (let y = 5.45; y > hem + 0.3; y -= 0.95) {
        if (tie && y > 1.6) continue; // 넥타이에 가려짐 const p = torsoPoint(0, y, kAt(y) + 0.028); add(body, sph(8, 6), gingham ? '#ffffff' : shade(c2, -0.12), p.x, p.y, p.z, 0.17, 0.17, 0.09);
      }
      shirtCollar(K > 1 ? (p, g, m, x, y, z, sx, sy = sx, sz = sx) => add(p, g, m, x * K, y, z * K, sx * K, sy, sz * K) : add, body, c1, patternMat(top, 'collar') || mat);
    } else if (top.style === 'henley') {
      // 헨리넥 맨투맨 (아이보리 오버핏): 목 아래 짧은 여밈 단 + 단추 셋 · 골지 밑단
      const K = this.topK, hem = this.outfit?.bottom?.style === 'overalls' ? -0.12 : topHem(top);
      add(body, torsoPatch('henleyPlacket', 4.55, 6.32, () => [-0.085, 0.085], K + 0.012, 8, 2), c2, 0, 0, 0, 1);
      for (const y of [4.95, 5.4, 5.85]) { const p = torsoPoint(0, y, K + 0.03); add(body, sph(8, 6), shade(c1, -0.3), p.x, p.y, p.z, 0.13, 0.13, 0.07); }
      add(body, wrapGeo(`henleyHem${hem}`, { y0: hem - 0.02, y1: hem + 0.36, k: () => K + 0.012, ny: 2 }), ribMat(c2), 0, 0, 0, 1);
    } else if (top.style === 'raglan') {
      // 아이보리 블루 나그랑: 목둘레에서 겨드랑이로 비스듬히 내려가는 솔기 위 어깨 · 소매가 블루 (목둘레 테두리도 블루)
      for (const sx of [-1, 1]) add(body, torsoPatch(`raglan${sx}`, 4.25, 6.36, (v) => { const a = mix(1.32, 0.4, v ** 0.9); return sx > 0 ? [a, Math.PI - a] : [-Math.PI + a, -a]; }, 1.012, 10, 14), c2, 0, 0, 0, 1);
    } else if (top.style === 'hoodie' || top.style === 'pockethood') {
      hoodParts(add, body, c1, 1);
      // 캥거루 주머니 (위가 조금 좁은 사다리꼴) · 모자 끈 둘 + 끝 매듭
      add(body, torsoPatch('pocket', 0.85, 2.6, (v) => { const w = mix(0.62, 0.48, v); return [-w, w]; }, 1.018), shade(c1, top.style === 'pockethood' ? -0.1 : -0.05), 0, 0, 0, 1);
      if (top.style === 'pockethood') for (const sx of [-1, 1]) add(body, torsoPatch(`pocketMouth${sx}`, 1.0, 2.5, (v) => { const a = sx * mix(0.6, 0.5, v); return [a - 0.025, a + 0.025]; }, 1.026, 6, 1), shade(c1, -0.22), 0, 0, 0, 1); // 주머니 입구
      for (const sx of [-1, 1]) {
        const a = sx * 0.16;
        add(body, torsoPatch(`cord${sx}`, 3.75, 6.1, () => [a - 0.032, a + 0.032], 1.03), '#ffffff', 0, 0, 0, 1);
        const p = torsoPoint(a, 3.75, 1.04);
        add(body, sph(8, 6), '#ffffff', p.x, p.y, p.z, 0.13, 0.17, 0.1);
      }
    } else if (top.style === 'racesuit') {
      // Rockstar-era racing leather: black body, sweeping team panels, piping and sponsor patches.
      for (const sx of [-1, 1]) {
        add(body, torsoPatch(`raceShoulder${sx}`, 3.45, 6.35, (v) => sx > 0
          ? [0.72 - 0.18 * v, 1.34] : [-1.34, -0.72 + 0.18 * v], 1.026), c1, 0, 0, 0, 1);
        add(body, torsoPatch(`raceWaist${sx}`, 0.35, 3.55, (v) => sx > 0
          ? [0.98 - 0.18 * v, 1.34] : [-1.34, -0.98 + 0.18 * v], 1.025), shade(c1, -0.08), 0, 0, 0, 1);
        add(body, torsoPatch(`racePipe${sx}`, 0.45, 6.2, (v) => {
          const a = sx * (0.72 + 0.22 * (1 - v));
          return [a - 0.027, a + 0.027];
        }, 1.034), c2, 0, 0, 0, 1);
      }
      add(body, torsoPatch('raceZip', 0.7, 6.25, () => [-0.035, 0.035], 1.036), shade(c2, -0.18), 0, 0, 0, 1);
      add(body, torsoPatch('raceBelt', 0.62, 1.18, () => [-1.3, 1.3], 1.032), c1, 0, 0, 0, 1);
      const buckle = torsoPoint(0, 0.9, 1.06);
      add(body, box(), c2, buckle.x, buckle.y, buckle.z, 0.34, 0.27, 0.08);

      // Central band-name patch plus mismatched sponsor badges keeps it handmade, not toy-like.
      add(body, torsoPatch('raceChest', 4.18, 5.18, () => [-0.62, 0.62], 1.042), c2, 0, 0, 0, 1);
      for (const y of [4.48, 4.78]) {
        const p = torsoPoint(0, y, 1.075);
        add(body, box(), c3, p.x, p.y, p.z, y < 4.6 ? 0.43 : 0.3, 0.055, 0.06);
      }
      for (const [a, y, col] of [[-0.88, 5.65, '#f4c430'], [0.86, 5.65, '#2f7fdc'], [-0.9, 3.55, c2], [0.9, 3.55, c1]]) {
        const p = torsoPoint(a, y, 1.065);
        add(body, box(), col, p.x, p.y, p.z, 0.32, 0.28, 0.075);
      }
      add(body, cyl(1, 1, 20), c3, 0, 7.05, 0, 2.15, 0.52, 2.0);
      add(body, box(), c1, 0, 7.08, 1.92, 0.55, 0.42, 0.18);
    } else if (top.style === 'jacket') {
      // 열린 앞섶 사이로 보이는 안쪽 셔츠 + 양쪽 깃(V자로 벌어짐) + 단추
      add(body, torsoPatch('placket', 0.3, 6.15, () => [-0.2, 0.2], 1.016), c2, 0, 0, 0, 1);
      for (const sx of [-1, 1]) add(body, torsoPatch(`lapel${sx}`, 4.1, 6.25, (v) => (sx > 0 ? [0.2, 0.22 + 0.42 * v] : [-0.22 - 0.42 * v, -0.2]), 1.032), shade(c1, -0.05), 0, 0, 0, 1);
      for (const y of [1.7, 3.2]) { const p = torsoPoint(0.29, y, 1.035); add(body, sph(8, 6), '#6b4f2e', p.x, p.y, p.z, 0.17, 0.17, 0.09); }
    } else this.buildTop(fitG, top, c1, c2);
    if (skirtCol) {
      const part = this.part; this.part = skirtPart || part;
      add(body, hlathe('skirt', SKIRT, 24, 14), skirtCol, 0, 0, 0, 1, 1, SKIRT_DEPTH);
      add(body, hlathe('skirt', SKIRT, 24, 14), hairInside(skirtCol), 0, 0, 0, 1, 1, SKIRT_DEPTH);
      this.part = part;
    }
  }

  // 엔젤 러플 원피스 (몸 관절 기준 · 몸판 · 퍼프 소매 · 라운드넥은 공통 코드): 허리 아래 세 단 러플 스커트 (단마다 물결 아랫단 · 안쪽은 그림자 색)
  //  등: 목 아래 키홀 (살이 보이는 작은 물방울 트임 · 그림자 색 테두리)
  buildAngelDress(body, top) {
    const add = this.add, [c0, c1 = shade(c0, -0.1)] = top.colors;
    // 가슴 아래 높은 허리선에서 주름 잡혀 내려오는 윗치마 (몸통에 붙어 손이 묻히지 않게 · 아래로 갈수록 주름이 깊게) + 허리선 리본 띠
    const gather = (v, u, a) => 1.02 + (1 - v) * (0.03 + 0.022 * Math.sin(a * 16));
    add(body, wrapGeo('angelGather', { y0: -0.12, y1: ANGEL_WAIST, k: gather, ny: 16, nu: 96 }), c0, 0, 0, 0, 1);
    add(body, wrapGeo('angelWaist', { y0: ANGEL_WAIST - 0.12, y1: ANGEL_WAIST + 0.2, k: () => 1.03, ny: 2, nu: 64 }), c1, 0, 0, 0, 1);
    ANGEL_TIERS.forEach((pts, i) => {
      const geo = ruffleLathe(`angel${i}`, pts, 12 + i * 4, 0.045);
      add(body, geo, i % 2 ? shade(c0, -0.02) : c0, 0, 0, 0, 1, 1, SKIRT_DEPTH);
      add(body, geo, hairInside(c1), 0, 0, 0, 1, 1, SKIRT_DEPTH);
    });
    if (coveredByOuter(this.outfit?.outer, 4.7)) return; // 아우터가 등을 덮음
    const hole = (w) => (v) => { const h = w * Math.sqrt(Math.max(0, Math.sin(Math.PI * v))); return [Math.PI - h, Math.PI + h]; };
    add(body, torsoPatch('angelKeyRim', 4.62, 5.98, hole(0.15), 1.012, 12, 8), c1, 0, 0, 0, 1);
    add(body, torsoPatch('angelKey', 4.7, 5.9, hole(0.11), 1.018, 12, 8), this.look.type === 'human' ? this.look.skin : this.look.fur || '#ffffff', 0, 0, 0, 1);
  }

  // 동화풍 원피스 (몸 관절 기준 · 몸판 · 퍼프 소매 · 라운드넥은 공통 코드): 허리선 주름치마 + 주름 치마 + 모양별 부품 (STORY_DRESS)
  //  손이 묻히지 않게 몸통 옆은 주름치마로 붙여 입히고 아래로 퍼짐 · 앞판 장식은 닫힌 아우터 속이면 그리지 않음 (뚫고 나오지 않게)
  buildStoryDress(body, top) {
    // 그림 입힌 원피스는 무늬 · 레이스업 · 띠 · 리본 · 단추를 그림이 대신하고 입체 실루엣 (목 프릴 · 밑단 레이스 · 소맷단)만 남김
    //  그림 PNG 원피스도 같음 (몸판 · 허리 주름 · 치마 한 장 · 높이 DRESS_PNG_Y)
    const png = !!top.png, painted = png || !!(top.paint && DRESS_PAINTERS[top.paint]), full = STORY_DRESS[top.style](top.colors), yr = png ? DRESS_PNG_Y : [];
    const d = painted ? Object.fromEntries(['shape', 'folds', ...full.keep].map((k) => [k, full[k]])) : full;
    const add = this.add, c0 = top.colors[0], skirt = png ? pngMat(top.png, c0) : painted ? dressPaintMat(top) : d.skirt || top.colors[1] || c0, shape = d.shape || 'bell';
    const outer = this.outfit?.outer, open = OPEN_OUTERS.has(outer?.style), hide = (y) => coveredByOuter(outer, y) && !open;
    const pts = STORY_SKIRTS[shape], F = { waves: d.folds || 16, amp: 0.045, lo: pts[0][1], hi: pts.at(-1)[1] }, base = typeof skirt === 'string' ? skirt : top.colors[1] || c0;
    // 허리선 주름치마 (앞 가운데 높이 y 의 반지름 배율 = frontK · 레이스업 · 앞치마가 그 겉에 붙음)
    const gather = (v, u, a) => 1.02 + (1 - v) * (0.03 + 0.02 * Math.sin(a * 18));
    const ga = wrapY('storyGather', { y0: -0.12, y1: STORY_WAIST, k: gather, ny: 14, nu: 96 });
    add(body, painted ? paintGeo('storyGather', ga, 0, ...yr) : ga, skirt, 0, 0, 0, 1);
    const sk = foldLathe(`storySkirt${shape}`, pts, F);
    add(body, painted ? paintGeo(`storySkirt${shape}${F.waves}`, sk, 0, ...yr) : sk, skirt, 0, 0, 0, 1, 1, SKIRT_DEPTH);
    add(body, sk, hairInside(base), 0, 0, 0, 1, 1, SKIRT_DEPTH);
    for (const [y0, y1, c] of d.bands || []) add(body, foldLathe(`storyBand${shape}${y0}${y1}`, skirtSlice(shape, y0, y1, 1.012), F), c, 0, 0, 0, 1, 1, SKIRT_DEPTH);
    if (d.hemLace) {
      const [r, y] = pts[0], lace = ruffleLathe(`storyLace${shape}`, [[r * 1.05, y - 0.26], [r * 1.03, y - 0.14], [r * 0.99, y + 0.1]], 34, 0.03);
      add(body, lace, d.hemLace, 0, 0, 0, 1, 1, SKIRT_DEPTH);
      add(body, lace, hairInside(d.hemLace), 0, 0, 0, 1, 1, SKIRT_DEPTH);
    }
    if (d.apron) this.buildApron(body, d.apron, shape, F, hide, painted && d.apron.top ? d.apron.top : d.corset ? d.corset[1] + 0.06 : STORY_WAIST);
    if (d.corset) {
      const [cc, y0, y1, edge = shade(cc, -0.12)] = d.corset;
      add(body, wrapGeo(`storyCorset${y0}${y1}`, { y0, y1, k: () => 1.06, ny: 6, nu: 64 }), cc, 0, 0, 0, 1);
      for (const y of [y0 - 0.02, y1 - 0.1]) add(body, wrapGeo(`storyCorsetEdge${y}`, { y0: y, y1: y + 0.12, k: () => 1.072, ny: 1, nu: 64 }), edge, 0, 0, 0, 1);
    } else if (d.belt) add(body, wrapGeo('storyBelt', { y0: STORY_WAIST - 0.16, y1: STORY_WAIST + 0.2, k: () => 1.045, ny: 2, nu: 64 }), d.belt, 0, 0, 0, 1);
    // 앞 가운데 겉면 배율: 허리 아래는 주름치마 · 위는 몸판 · 코르셋 높이는 코르셋 겉
    const frontK = (y) => (d.corset && y >= d.corset[1] && y <= d.corset[2] ? 1.06 : y < STORY_WAIST ? 1.02 + (1 - (y + 0.12) / (STORY_WAIST + 0.12)) * 0.03 : 1);
    if (d.laces && !hide(d.laces.y1)) this.lacesX(body, d.laces, frontK);
    if (d.collar && !hide(6)) {
      // 둥근 칼라: 목둘레를 두르는 띠 + 앞 가운데에서 양쪽으로 둥글게 내려온 깃 둘 (가장자리 그늘) · wide 면 어깨까지 넓고 깊게
      const W = d.collar.wide ? 1.15 : 0.72, Y = d.collar.wide ? 4.95 : 5.4, c = d.collar.c;
      add(body, wrapGeo(`storyCollarBand${W}`, { y0: d.collar.wide ? 5.55 : 5.95, y1: NECKLINE_Y + 0.04, k: () => 1.03, ny: 3, nu: 64 }), c, 0, 0, 0, 1);
      for (const sx of [-1, 1]) {
        const leaf = (v) => { const w = W * Math.sqrt(Math.max(0, 1 - (1 - v) ** 2)); return sx > 0 ? [0.03, 0.03 + w] : [-0.03 - w, -0.03]; };
        add(body, torsoPatch(`pcollarEdge${sx}${W}`, Y - 0.08, NECKLINE_Y, leaf, 1.034, 8, 10), shade(c, -0.14), 0, 0, 0, 1);
        add(body, torsoPatch(`pcollar${sx}${W}`, Y, NECKLINE_Y, (v) => { const [a, b] = leaf(v); return sx > 0 ? [a, b - 0.03] : [a + 0.03, b]; }, 1.04, 8, 10), c, 0, 0, 0, 1);
      }
    }
    if (d.frill && !hide(6.1)) {
      // 목 프릴: 목둘레에 세운 주름 레이스 (윗단으로 갈수록 물결)
      const f = foldLathe('storyFrill', [[1.7, 6.08], [1.66, 6.3], [1.64, 6.5]], { waves: 24, amp: 0.07, lo: 6.5, hi: 6.08, seg: 64, n: 6 });
      add(body, f, d.frill, 0, 0, 0, 1, 1, 0.8);
      add(body, f, hairInside(d.frill), 0, 0, 0, 1, 1, 0.8);
    }
    if (d.buttons && !hide(d.buttons.ys.at(-1))) for (const y of d.buttons.ys) { const p = torsoPoint(0, y, frontK(y) + (d.apron?.bib ? 0.045 : 0.03)); add(body, sph(8, 6), d.buttons.c, p.x, p.y, p.z, d.buttons.r, d.buttons.r, d.buttons.r * 0.5); }
    if (d.brooch && !hide(5.2)) {
      const p = d.corset ? torsoPoint(0, 5.15, 1.04) : torsoPoint(0, STORY_WAIST + 0.6, frontK(STORY_WAIST + 0.6) + 0.04);
      add(body, box(), d.brooch, p.x, p.y, p.z, 0.62, 0.5, 0.08); add(body, box(), shade(d.brooch, 0.14), p.x, p.y, p.z + 0.03, 0.38, 0.28, 0.06);
    }
    if (d.neckBow && !hide(5.9)) this.bowAt(body, torsoPoint(0, d.collar ? 5.62 : d.apron?.bib ? 5.6 : 5.8, 1.08), d.neckBow.c, d.neckBow.k);
    if (d.waistBow && !hide(STORY_WAIST)) this.bowAt(body, torsoPoint(0, STORY_WAIST + 0.05, 1.12), d.waistBow.c, d.waistBow.k, d.waistBow.tail);
  }
  // 레이스업 (몸 관절 기준 · 앞 가운데): 판(panel) 위로 끈이 X 자로 n 번 엇갈림 · 끝마다 작은 구멍 고리 · 겉면 배율 k(y) 를 따라 붙음
  lacesX(body, { y0, y1, n, w, lace, panel, pw = 0.2 }, k) {
    const add = this.add, A = new THREE.Vector3(), B = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
    if (panel) add(body, torsoPatch(`lacePanel${y0}${y1}${pw}`, y0 - 0.05, y1 + 0.08, () => [-pw, pw], (v) => k(mix(y0 - 0.05, y1 + 0.08, v)) + 0.008, 16, 4), panel, 0, 0, 0, 1);
    for (let i = 0; i < n; i++) {
      const ya = mix(y0, y1, i / n), yb = mix(y0, y1, (i + 1) / n);
      for (const sx of [-1, 1]) {
        torsoPoint(-sx * w, ya, k(ya) + 0.02, A); torsoPoint(sx * w, yb, k(yb) + 0.02, B);
        const m = add(body, box(), lace, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2, A.distanceTo(B) + 0.06, 0.075, 0.035);
        m.quaternion.setFromUnitVectors(X, B.clone().sub(A).normalize());
        add(body, sph(6, 4), shade(lace, -0.25), A.x, A.y, A.z, 0.06);
      }
    }
  }
  // 앞치마 (몸 관절 기준): 허리선 주름치마 겉 앞판 + 치마 겉 앞쪽만 덮는 주름 조각 (양면) · frill 면 밑단 프릴 · bib 면 가슴판 + 어깨끈 (피나포어)
  apronMat(c) { return (GC[`apronMat${c}`] ||= charMat({ color: c, side: THREE.DoubleSide })); }
  buildApron(body, { c, w, hem, bib, frill }, shape, F, hide, top = STORY_WAIST) {
    const add = this.add, mat = this.apronMat(c), A = { ...F, phi0: -w, phiLen: w * 2, seg: 32 };
    // 윗단 top: 허리선 (코르셋이 있으면 코르셋 아랫단 속) · 주름치마 겉면 배율을 따라 붙음
    const gk = (y) => 1.02 + (1 - (y + 0.12) / (STORY_WAIST + 0.12)) * 0.05 + 0.02;
    add(body, torsoPatch(`apronTop${w}${top}`, -0.12, top, (v) => { const a = mix(w * 0.95, w * 0.78, v); return [-a, a]; }, (v) => gk(mix(-0.12, top, v)), 12, 16), mat, 0, 0, 0, 1);
    add(body, foldLathe(`apronLow${shape}${hem}`, skirtSlice(shape, hem, 0.35, 1.035), A), mat, 0, 0, 0, 1, 1, SKIRT_DEPTH);
    if (frill) {
      const r = skirtR(shape)(hem);
      add(body, foldLathe(`apronFrill${shape}${hem}`, [[r * 1.08, hem - 0.3], [r * 1.05, hem - 0.12], [r * 1.03, hem + 0.06]], { ...A, waves: 60, amp: 0.035, lo: hem - 0.3, hi: hem + 0.06 }), mat, 0, 0, 0, 1, 1, SKIRT_DEPTH);
    }
    if (top >= STORY_WAIST) add(body, wrapGeo('apronTie', { y0: STORY_WAIST - 0.12, y1: STORY_WAIST + 0.18, k: () => 1.065, ny: 2, nu: 64 }), mat, 0, 0, 0, 1); // 허리끈 (코르셋이 있으면 그 속)
    if (!bib || hide(5)) return;
    add(body, torsoPatch('pinaBib', STORY_WAIST - 0.1, 5.75, (v) => { const a = mix(0.62, 0.5, v); return [-a, a]; }, 1.035, 12, 8), mat, 0, 0, 0, 1);
    for (const sx of [-1, 1]) {
      // 어깨끈: 가슴판 윗모서리 → 어깨 위 → 등 허리 · 바깥 가장자리에 작은 프릴
      const path = [[0.5, 5.6], [0.6, 5.95], [0.85, 6.18], [1.15, 6.26], [Math.PI / 2, 6.3], [Math.PI - 0.9, 6.15], [Math.PI - 0.6, 5.5], [Math.PI - 0.48, 4.3], [Math.PI - 0.45, STORY_WAIST]].map(([a, y]) => [sx * a, y]);
      add(body, surfRibbon(`pinaStrap${sx}`, path, 0.5, 1.045), mat, 0, 0, 0, 1);
      add(body, surfRibbon(`pinaStrapFrill${sx}`, path.slice(0, 5).map(([a, y]) => [a + sx * 0.2, y - 0.04]), 0.22, 1.05), shade(c, -0.04), 0, 0, 0, 1);
    }
  }
  // 앞판 리본 (몸 관절 기준 점 p): 고리 둘 + 매듭 · tail 이 있으면 그 길이로 아래로 늘어진 끈 둘 (끝은 V 로 자름) · k 크기
  bowAt(body, p, c, k = 1, tail = 0) {
    const add = this.add, g = new THREE.Group(); g.position.set(p.x * this.s, p.y * this.s, p.z * this.s); g.scale.setScalar(k); body.add(g);
    for (const sx of [-1, 1]) {
      add(g, sph(12, 8), c, sx * 0.3, 0.03, 0, 0.33, 0.22, 0.12).rotation.z = sx * 0.22;
      add(g, sph(8, 6), shade(c, -0.12), sx * 0.2, 0.0, 0.07, 0.14, 0.1, 0.06).rotation.z = sx * 0.22; // 고리 안쪽 주름
    }
    add(g, sph(10, 8), shade(c, -0.06), 0, 0, 0.05, 0.12, 0.15, 0.1);
    if (tail) for (const sx of [-1, 1]) {
      const t = new THREE.Group(); t.position.set(sx * 0.06 * this.s, -0.08 * this.s, 0.04 * this.s); t.rotation.set(-0.12, 0, sx * 0.22); g.add(t);
      add(t, box(), c, 0, -tail / k / 2, 0, 0.13, tail / k, 0.03);
      add(t, box(), c, 0, -tail / k, 0, 0.1, 0.1, 0.03).rotation.z = Math.PI / 4;
    }
  }

  // A라인 치마폭 (몸 관절 기준): 절개선 top 에서 밑단 hem 까지 아래로 갈수록 spread 만큼 퍼짐 · 절개선 띠 · 밑단 접단 · 안쪽 면
  //  몸통이 이미 가슴 아래에서 엉덩이로 넓어지니 엉덩이(손 높이) 아래부터만 더 퍼짐 (A자로 벌린 손이 치마폭에 박히지 않게)
  flareSkirt(body, key, top, hem, k0, spread, c1, c2) {
    const add = this.add, k = (v) => { const y = mix(hem, top, v), t = THREE.MathUtils.clamp((0.25 - y) / (0.25 - hem), 0, 1); return k0 + spread * t ** 1.3; };
    add(body, wrapGeo(`flare${key}`, { y0: hem, y1: top, k, ny: 16, nu: 80 }), c1, 0, 0, 0, 1);
    add(body, wrapGeo(`flare${key}In`, { y0: hem, y1: top, k: (v) => k(v) - 0.008, ny: 16, nu: 80 }), hairInside(c1), 0, 0, 0, 1);
    add(body, wrapGeo(`flare${key}Seam`, { y0: top - 0.05, y1: top + 0.07, k: () => k0 + 0.012, ny: 1, nu: 80 }), c2, 0, 0, 0, 1);
    add(body, wrapGeo(`flare${key}Hem`, { y0: hem, y1: hem + 0.16, k: () => k(0) + 0.01, ny: 1, nu: 80 }), shade(c1, -0.04), 0, 0, 0, 1);
  }

  // 상의 몸판 겉껍질 (몸 관절 기준): 오버핏(fit: over)은 몸통 전체를 한 겹 크게 덮고, 기장이 긴 상의(len)는 기본 몸통 아랫단 아래로 밑단을 이음
  //  멜빵 속에 넣어 입으면 기본 아랫단까지만 · 니트 · 아우터보다 길면 그 아래로 밑단이 보임 (아우터는 더 바깥 둘레라 위쪽은 덮임)
  buildTopShell(body, top, mat, tucked) {
    if (top.style === 'untuckshirt') return; // 자기 껍질 (buildTopHuman)
    const add = this.add, K = this.topK, hem = tucked ? -0.12 : Math.min(-0.12, topHem(top)), c = top.colors[0];
    if (K > 1) {
      const k = (v) => mix(K, 1.01, sstep(0.84, 1, v)), opt = { y0: hem, y1: 6.3, k, ny: 24 }; // 목둘레로 가며 몸에 붙음
      // 그림 PNG 오버핏 티 (체리 티): 껍질에 펼친 그림 (가운데 = 정면 · 프레임 tee)
      if (top.png) add(body, paintGeo(`over${K}${hem}`, wrapGeo(`over${K}${hem}`, opt)), pngMat(top.png, c), 0, 0, 0, 1);
      else add(body, wrapY(`over${K}${hem}`, opt), mat, 0, 0, 0, 1);
      add(body, wrapY(`overIn${K}${hem}`, { y0: hem, y1: 6.3, k: (v) => k(v) - 0.006, ny: 24 }), hairInside(c), 0, 0, 0, 1);
    } else if (hem < -0.12) {
      add(body, wrapY(`long${hem}`, { y0: hem, y1: 0.4, k: () => 1.02, ny: 4 }), mat, 0, 0, 0, 1);
      add(body, wrapY(`longIn${hem}`, { y0: hem, y1: 0.4, k: () => 1.014, ny: 4 }), hairInside(c), 0, 0, 0, 1);
    }
  }

  // 청멜빵 (몸 관절 기준 · 하의지만 가슴판 · 끈은 상의 · 목 소품 위, 니트 · 아우터 아래): 진청 · 가슴 주머니 · 금속 버클 · 허리 옆 단추 · 밝은 스티치 · 로고 없음
  //  K: 속 상의 둘레 (오버핏이면 그 겉) · 다리는 일자 바지 (legStyle pants)
  buildOveralls(body, it, K) {
    const add = this.add, [c, st = '#e8d7a6', metal = '#c9ced4'] = it.colors, k = K + 0.025, W = (v) => mix(0.6, 0.5, v);
    add(body, wrapGeo(`ovWaist${k}`, { y0: -0.18, y1: 1.15, k: () => k, ny: 4 }), c, 0, 0, 0, 1); // 허리 (상의 밑단을 덮고 올라옴)
    add(body, wrapGeo(`ovWaistIn${k}`, { y0: -0.18, y1: 1.15, k: () => k - 0.006, ny: 4 }), hairInside(c), 0, 0, 0, 1);
    add(body, torsoPatch(`ovBib${k}`, 1.0, 4.45, (v) => [-W(v), W(v)], k, 12, 8), c, 0, 0, 0, 1); // 가슴판
    // 스티치: 가슴판 양옆 · 윗단 · 허리선 · 주머니 윗단
    for (const sx of [-1, 1]) add(body, torsoPatch(`ovSt${sx}${k}`, 1.15, 4.3, (v) => { const a = sx * (W(mix(1.15, 4.3, v) / 4.45) - 0.07); return [a - 0.012, a + 0.012]; }, k + 0.006, 10, 1), st, 0, 0, 0, 1);
    add(body, torsoPatch(`ovStTop${k}`, 4.27, 4.31, () => [-0.44, 0.44], k + 0.006, 1, 8), st, 0, 0, 0, 1);
    add(body, wrapGeo(`ovStWaist${k}`, { y0: 1.02, y1: 1.06, k: () => k + 0.006, ny: 1 }), st, 0, 0, 0, 1);
    add(body, torsoPatch(`ovPocket${k}`, 2.75, 3.8, () => [-0.24, 0.24], k + 0.012, 4, 4), shade(c, 0.05), 0, 0, 0, 1);
    add(body, torsoPatch(`ovPocketSt${k}`, 3.66, 3.7, () => [-0.22, 0.22], k + 0.018, 1, 4), st, 0, 0, 0, 1);
    for (const sx of [-1, 1]) {
      // 멜빵끈: 가슴판 윗모서리 → 어깨 위 → 등 → 허리 뒤
      const path = [[0.4, 4.3], [0.44, 5.1], [0.6, 5.8], [1.0, 6.16], [Math.PI / 2, 6.24], [Math.PI - 1.0, 6.14], [Math.PI - 0.62, 5.7], [Math.PI - 0.5, 4.6], [Math.PI - 0.44, 2.6], [Math.PI - 0.42, 0.95]].map(([a, y]) => [sx * a, y]);
      add(body, surfRibbon(`ovStrap${sx}${k}`, path, 0.48, k + 0.012), c, 0, 0, 0, 1);
      const b = torsoPoint(sx * 0.4, 4.42, k + 0.03); add(body, box(), metal, b.x, b.y, b.z, 0.4, 0.32, 0.08).rotation.y = sx * 0.4; // 금속 버클
      add(body, box(), shade(metal, -0.25), b.x, b.y, b.z + 0.03, 0.22, 0.1, 0.06).rotation.y = sx * 0.4;
      const w = torsoPoint(sx * 1.32, 0.72, k + 0.02); add(body, sph(8, 6), metal, w.x, w.y, w.z, 0.17, 0.17, 0.09); // 허리 옆 단추
    }
  }

  // 니트 (몸 관절 기준 · 상의 · 목 소품 · 멜빵 위, 아우터 아래): 오버핏 V넥 · 드롭 숄더 · 골지 밑단 · V넥 테두리
  //  속에 입은 깃 셔츠는 깃을 니트 목선 밖으로 다시 그림 (밑단은 buildTopShell · 소맷단은 buildKnitSleeve) · 넥타이는 V넥 사이로 매듭만 보임
  buildKnit(body, it, inner, innerMat) {
    const add = this.add, [c1, c2 = shade(c1, -0.05)] = it.colors, hem = topHem(it), y0 = hem + 0.34, vy = 3.55;
    const kY = (y) => mix(KNIT_K, 1.05, sstep(5.75, 6.36, y)) + 0.025 * Math.exp(-(((y - 5.0) / 0.6) ** 2)); // 어깨가 내려앉아 겨드랑이께가 불룩
    const gapY = (y) => (y < vy ? 0 : 0.52 * ((y - vy) / (6.36 - vy)) ** 0.85);
    const opt = { y0, y1: 6.36, gap: (v) => gapY(mix(y0, 6.36, v)), k: (v) => kY(mix(y0, 6.36, v)), ny: 28 };
    add(body, wrapGeo(`knitBody${hem}`, opt), c1, 0, 0, 0, 1);
    add(body, wrapGeo(`knitBodyIn${hem}`, { ...opt, k: (v) => opt.k(v) - 0.006 }), hairInside(c1), 0, 0, 0, 1);
    add(body, wrapGeo(`knitHem${hem}`, { y0: hem, y1: y0 + 0.04, k: () => KNIT_K + 0.008, ny: 2 }), ribMat(c2), 0, 0, 0, 1); // 골지 밑단
    add(body, wrapGeo(`knitHemIn${hem}`, { y0: hem, y1: y0 + 0.04, k: () => KNIT_K + 0.002, ny: 2 }), hairInside(c1), 0, 0, 0, 1);
    for (const sx of [-1, 1]) add(body, torsoPatch(`knitV${sx}`, vy, 6.36, (v) => { const a = gapY(mix(vy, 6.36, v)); return sx > 0 ? [a, a + 0.085] : [-a - 0.085, -a]; }, (v) => kY(mix(vy, 6.36, v)) + 0.012, 18, 2), ribMat(c2), 0, 0, 0, 1);
    add(body, wrapGeo('knitBackNeck', { y0: 6.2, y1: 6.42, gap: () => 0.52, k: () => 1.07, ny: 1 }), ribMat(c2), 0, 0, 0, 1);
    if (COLLARED.has(inner.style)) { // 셔츠 깃을 니트 V넥 위로
      const f = (kY(5.8) + 0.035) / 1.04;
      this.part = 'top';
      shirtCollar((p, g, m, x, y, z, sx, sy = sx, sz = sx) => this.add(p, g, m, x * f, y, z * f, sx * f, sy, sz * f), body, inner.colors[0], patternMat(inner, 'collar') || innerMat, 1.45);
      this.part = 'knit';
    }
  }
  // 니트 소매: 굵은 오버핏 소매 + 골지 소맷단 · 속 셔츠 소맷단이 그 밖으로 (cuffMat · cuffPart)
  buildKnitSleeve(j, elbow, it, cuffMat, cuffPart) {
    const add = this.add, [c1, c2 = shade(c1, -0.05)] = it.colors, k = 1.17, ky = 0.88, end = SLEEVE_FORE[0][1] * ky;
    add(j, sleeveGeo(`knitUp${k}`, SLEEVE_UP, k), c1, 0, 0, 0, 1);
    add(elbow, sph(12, 8), c1, 0, 0, 0, 0.7 * k);
    add(elbow, sleeveGeo(`knitFore${k}`, SLEEVE_FORE, k, 0, ky), c1, 0, 0, 0, 1);
    add(elbow, cyl(1, 1, 14), ribMat(c2), 0, end + 0.2, 0, 0.66 * k, 0.4, 0.66 * k);
    if (cuffMat) { this.part = cuffPart; add(elbow, cyl(1, 1, 14), cuffMat, 0, end - 0.1, 0, 0.7, 0.36, 0.7); this.part = 'knit'; }
  }

  // 하의 다리 한쪽 (엉덩이 j · 무릎 knee 관절 기준)
  //  버뮤다: 무릎을 살짝 덮는 넓은 반바지 + 옆 카고 주머니 (drawstring: 밑단 조임끈) · 와이드: 바닥에 끌리는 넓은 통
  //  (fade: 무릎 · 허벅지 앞이 밝게 바랜 워싱 · loop: 한쪽 허벅지 작은 고리 · pin: 흰 핀스트라이프 · pleat: 앞 주름 · wide: 통 배율)
  buildPantsLeg(j, knee, it, sx) {
    const add = this.add, [c, c2 = shade(c, 0.12)] = it.colors;
    if (it.style === 'bermuda' && it.png) {
      // 그림 PNG 카고 반바지: 옆 큰 카고 주머니 · 박음질 · 롤업 밑단은 그림 · 주머니 두께만 입체 (바깥쪽)
      add(j, legGeo('bermuda', hlathe('bermuda', BERMUDA), LEG_PNG.shorts, 0, 1, sx > 0), pngMat(it.png, c), 0, 0, 0, 1);
      add(j, hlathe('bermuda', BERMUDA), hairInside(c), 0, 0, 0, 1);
      add(j, cyl(1, 1, 18), shade(c, 0.06), 0, BERMUDA[0][1] + 0.18, 0, BERMUDA[0][0] + 0.06, 0.36, BERMUDA[0][0] + 0.06); // 접어 올린 단
      return;
    } else if (it.style === 'bermuda') {
      add(j, hlathe('bermuda', BERMUDA), c, 0, 0, 0, 1);
      add(j, hlathe('bermuda', BERMUDA), hairInside(c), 0, 0, 0, 1);
      add(j, box(), shade(c, -0.04), sx * 1.24, -1.42, 0.05, 0.2, 0.95, 0.85); // 카고 주머니 + 덮개
      add(j, box(), shade(c, -0.1), sx * 1.29, -0.94, 0.05, 0.16, 0.24, 0.92);
      if (it.drawstring) for (const dz of [-0.14, 0.14]) {
        const x = sx * 0.95, y = BERMUDA[0][1], z = 0.7 + dz;
        add(j, cyl(1, 1, 6), c2, x, y - 0.25, z, 0.07, 0.56, 0.07).rotation.z = sx * 0.12;
        add(j, sph(8, 6), c2, x + sx * 0.04, y - 0.55, z, 0.13);
      }
      return;
    }
    const w = it.wide || 1, mat = it.pin ? pinMat(c, c2) : c;
    if (it.png) {
      // 그림 PNG 와이드 (베이지 체크 7부): 위 절반 = 허벅지 (허리밴드 · 벨트 고리 · 주머니) · 아래 절반 = 종아리 (주름선 · 밑단 박음질) · crop 이면 종아리 중간 기장
      const r = sx > 0, m = pngMat(it.png, c), low = it.crop ? WIDE_CROP : WIDE_LOW, lk = it.crop ? 'wideCrop' : 'wideLow';
      add(j, legGeo('wideUp', hlathe('wideUp', WIDE_UP), LEG_PNG.wideUp, 0.5, 1, r), m, 0, 0, 0, w, 1, w);
      add(knee, legGeo(lk, hlathe(lk, low), LEG_PNG[lk], 0, 0.5, r), m, 0, 0, 0, w, 1, w);
      add(knee, hlathe(lk, low), hairInside(c), 0, 0, 0, w, 1, w);
      add(knee, sph(12, 8), c, 0, 0, 0, 1.15 * w);
      if (sx < 0 && it.colors[2]) add(j, sph(10, 8), it.colors[2], 1.05, WIDE_UP.at(-2)[1] - 0.05, 1.05, 0.16, 0.16, 0.08); // 허리 가운데 단추 (몸 가운데 쪽 · 한 번만)
      return;
    }
    add(j, hlathe('wideUp', WIDE_UP), mat, 0, 0, 0, w, 1, w);
    add(knee, hlathe('wideLow', WIDE_LOW), mat, 0, 0, 0, w, 1, w);
    add(knee, hlathe('wideLow', WIDE_LOW), hairInside(c), 0, 0, 0, w, 1, w);
    add(knee, sph(12, 8), c, 0, 0, 0, 1.15 * w);
    if (it.fade) { // 워싱: 허벅지 앞 · 무릎이 밝게 바램
      add(j, sph(12, 8), mixHex(c, c2, 0.25), 0, -1.6, 1.36 * w, 0.58 * w, 1.2, 0.12);
      add(knee, sph(12, 8), mixHex(c, c2, 0.55), 0, -0.15, 1.42 * w, 0.6 * w, 1.15, 0.12);
    }
    if (it.loop && sx < 0) { // 왼쪽 허벅지 옆 작은 고리
      add(j, box(), shade(c, -0.08), sx * 1.38 * w, -1.0, 0.25, 0.08, 0.5, 0.2);
      add(j, torus(Math.PI * 2, 0.3), shade(c, -0.05), sx * 1.43 * w, -1.34, 0.25, 0.22, 0.22, 0.22).rotation.y = Math.PI / 2;
    }
    if (it.pleat) for (const [p, pts, y0] of [[j, WIDE_UP, null], [knee, WIDE_LOW, null]]) { // 앞 가운데 주름선 (허벅지 · 종아리)
      const [[r0, ya], , , [r1, yb]] = pts, len = Math.hypot(yb - ya, (r1 - r0) * w);
      add(p, box(), shade(c, 0.06), 0, (ya + yb) / 2, ((r0 + r1) / 2) * w + 0.01, 0.05, len, 0.03).rotation.x = Math.atan2((r1 - r0) * w, yb - ya);
    }
    if (it.pleat) add(j, box(), shade(c, -0.1), sx * -0.42, 0.05, 1.18 * w, 0.05, 0.9, 0.03); // 허리 아래 짧은 턱 주름
  }

  // 데님 쇼츠 다리 한쪽 (엉덩이 관절): 허벅지 위쪽 짧은 기장 · 밑단 접단 · 밝은 스티치
  //  flap: 앞 허벅지 위 덮개 달린 주머니 (연청) · 아니면 기본 5포켓 (앞 둥근 주머니 입구 · 뒤 패치 주머니 · 오른쪽 작은 동전 주머니)
  buildShortsLeg(j, it, sx) {
    const add = this.add, [c, wash = shade(c, 0.12), st = '#e8d7a6'] = it.colors, [r0, y0] = DENIM_SHORTS[0];
    add(j, hlathe('denimShorts', DENIM_SHORTS), c, 0, 0, 0, 1);
    add(j, hlathe('denimShorts', DENIM_SHORTS), hairInside(c), 0, 0, 0, 1);
    add(j, cyl(1, 1, 16), shade(c, 0.05), 0, y0 + 0.14, 0, r0 + 0.04, 0.26, r0 + 0.04); // 밑단 접단
    add(j, cyl(1, 1, 16), st, 0, y0 + 0.3, 0, r0 + 0.02, 0.035, r0 + 0.02);            // 접단 위 스티치
    if (it.flap) {
      add(j, box(), shade(c, -0.03), sx * 0.3, 0.05, 1.12, 0.78, 0.6, 0.08).rotation.x = -0.12;  // 앞 주머니
      add(j, box(), shade(c, -0.08), sx * 0.3, 0.32, 1.17, 0.84, 0.24, 0.1).rotation.x = -0.12;   // 덮개
      add(j, sph(8, 6), st, sx * 0.3, 0.25, 1.24, 0.07, 0.07, 0.04);                            // 덮개 단추
    } else {
      add(j, torus(Math.PI * 0.5, 0.05), st, sx * 0.55, 0.55, 1.0, 0.6, 0.6, 0.6).rotation.set(Math.PI / 2 - 0.15, 0, sx > 0 ? Math.PI * 0.75 : -Math.PI * 0.25); // 앞 주머니 입구
      if (sx > 0) add(j, box(), shade(c, -0.04), 0.3, 0.1, 1.13, 0.34, 0.3, 0.06); // 동전 주머니
    }
    add(j, box(), shade(c, -0.04), sx * 0.15, -0.05, -1.13, 0.74, 0.72, 0.08);   // 뒤 패치 주머니
    add(j, box(), st, sx * 0.15, 0.3, -1.17, 0.7, 0.035, 0.04);
  }
  // 데님 쇼츠 허리 (크롭 상의 아래로 보일 때만): 벨트 고리 · 앞 단추 · 지퍼 덮개 선
  buildShortsWaist(body, it, rise) {
    const add = this.add, [c, , st = '#e8d7a6'] = it.colors;
    for (const a of [0.55, 1.45, 2.4, -0.55, -1.45, -2.4, Math.PI]) { const p = torsoPoint(a, rise - 0.2, 1.036); add(body, box(), shade(c, -0.05), p.x, p.y, p.z, 0.12, 0.36, 0.06).rotation.y = a; }
    const b = torsoPoint(0, rise - 0.18, 1.04); add(body, sph(8, 6), '#c9ced4', b.x, b.y, b.z, 0.13, 0.13, 0.06);
    add(body, torsoPatch(`fly${rise}`, -0.12, rise - 0.32, () => [0.03, 0.06], 1.03, 4, 1), st, 0, 0, 0, 1);
  }

  // 벨트 (몸 관절 기준 · 하의 허리 윗선 rise): 가죽 띠 + 앞 가운데 큼직한 금색 사각 버클 · 남는 끝이 입은 사람 왼쪽으로 살짝 늘어짐
  buildBelt(body, it, rise) {
    const add = this.add, [c, gold = '#e3b443'] = it.colors, y0 = rise - 0.44, y1 = rise - 0.02, ym = (y0 + y1) / 2, k = 1.05;
    add(body, wrapGeo(`belt${rise}`, { y0, y1, k: () => k, ny: 1, nu: 72 }), c, 0, 0, 0, 1);
    add(body, wrapGeo(`beltIn${rise}`, { y0, y1, k: () => k - 0.012, ny: 1, nu: 72 }), hairInside(c), 0, 0, 0, 1);
    add(body, wrapGeo(`beltSt${rise}`, { y0: y1 - 0.06, y1: y1 - 0.035, k: () => k + 0.004, ny: 1, nu: 72 }), shade(c, 0.14), 0, 0, 0, 1);
    // 버클: 금색 네모 테 + 가운데 막대 · 띠 끝이 버클을 지나 왼쪽 고리까지 겹쳐 지나감
    const p = torsoPoint(0, ym, k + 0.04), W = 0.82, H = 0.64, T = 0.11;
    for (const [x, y, w, h] of [[0, H / 2, W, T], [0, -H / 2, W, T], [-W / 2, 0, T, H], [W / 2, 0, T, H]]) add(body, box(), gold, p.x + x, p.y + y, p.z, w, h, 0.08);
    add(body, box(), shade(gold, -0.12), p.x - 0.04, p.y, p.z - 0.01, 0.07, H - 0.06, 0.06);
    add(body, box(), gloss(gold), p.x, p.y + H / 2, p.z + 0.03, W, T * 0.6, 0.02);
    add(body, torsoPatch(`beltTip${rise}`, y0 + 0.02, y1 - 0.02, () => [0.08, 0.62], k + 0.02, 1, 8), shade(c, -0.04), 0, 0, 0, 1);
    const q = torsoPoint(0.62, ym, k + 0.03);
    add(body, box(), shade(c, -0.1), q.x, q.y, q.z, 0.08, 0.36, 0.06).rotation.y = 0.62; // 고리
    const tail = add(body, box(), shade(c, -0.04), q.x + 0.12, q.y - 0.28, q.z - 0.06, 0.28, 0.6, 0.06); // 남는 끝: 고리에서 살짝 늘어짐
    tail.rotation.set(0.05, 0.62, 0.32);
    for (let i = 0; i < 3; i++) { const h = torsoPoint(0.25 + i * 0.12, ym, k + 0.026); add(body, sph(6, 4), shade(c, -0.22), h.x, h.y, h.z, 0.045, 0.045, 0.02); } // 구멍
  }

  // 하의 (몸 관절 기준): H라인 스커트 = 허리에서 무릎까지 곧게 떨어지는 일자 치마 · 허리 밴드
  buildBottomHuman(body, bottom) {
    const add = this.add, c = bottom.colors[0];
    if (bottom.style === 'checkskirt') {
      // 체크 플리츠 스커트: 주름 회전체 (허리 띠 아래부터 촘촘한 주름) · 그림 (체크 · 주름 그늘 · 허리 띠) · 속에 입은 상의 둘레보다 크게
      //  허리가 낮은 데님 미니: 주름 대신 부드러운 큰 결 (10번) · 상의 밑단 속에 들도록 조금 좁게
      const low = bottom.waist === 'low', shape = bottom.len === 'knee' ? 'pleatLong' : low ? 'pleatLow' : 'pleat', pts = STORY_SKIRTS[shape];
      const F = low ? { waves: 10, amp: 0.025, lo: pts[0][1], hi: 0.1 } : { waves: 28, amp: 0.035, lo: pts[0][1], hi: 1.1 }, K = low ? 0.98 : this.untuck ? 1 : Math.max(1, (this.topK || 1) + 0.02);
      const sk = foldLathe(`checkSkirt${shape}`, pts, F);
      const mat = bottom.png ? pngMat(bottom.png, c) : bottom.paint && GARMENT_PAINTERS[bottom.paint] ? garmentMat(bottom, skirtR(shape)) : c;
      add(body, bottom.png || bottom.paint ? paintGeo(`checkSkirt${shape}`, sk) : sk, mat, 0, 0, 0, K, 1, K * 0.85);
      add(body, sk, hairInside(c), 0, 0, 0, K, 1, K * 0.85);
      return;
    }
    if (bottom.style === 'maxiskirt') {
      // 네이비 롱스커트: 발목 근처까지 퍼지는 A라인 · 아래로 갈수록 깊어지는 주름 · 바랜 세로 결 · 주름 그늘은 그림 (PNG)
      const pts = STORY_SKIRTS.maxi, sk = foldLathe('maxiSkirt', pts, { waves: 14, amp: 0.05, lo: pts[0][1], hi: 0.2 }), f = PNG_FRAMES.maxi;
      add(body, bottom.png ? paintGeo('maxiSkirt', sk, 0, f.y0, f.y1) : sk, bottom.png ? pngMat(bottom.png, c) : c, 0, 0, 0, 1, 1, SKIRT_DEPTH);
      add(body, sk, hairInside(c), 0, 0, 0, 1, 1, SKIRT_DEPTH);
      return;
    }
    if (bottom.style === 'pleatskirt') {
      // 플리츠 미니스커트: 허리에서 퍼지는 한 방향 주름 (주름 수 pleats · 아래로 갈수록 주름이 깊음) · 허리 밴드 · 밑단 스티치
      //  핑크 체크: 연분홍 바탕 + 흰 · 연갈색 가는 선이 교차 / 네이비 데님: 단색 + 밝은 스티치 (주름 윗부분 박음질 선)
      const n = bottom.pleats || 16, [, a2 = '#ffffff', a3 = '#b8926f'] = bottom.colors;
      const mat = bottom.check ? checkMat(c, a2, a3, n) : c;
      add(body, pleatGeo(n), mat, 0, 0, 0, 1, 1, SKIRT_DEPTH);
      add(body, pleatGeo(n), hairInside(c), 0, 0, 0, 0.995, 1, SKIRT_DEPTH * 0.995);
      const [rh, yh] = PLEAT[0];
      if (!bottom.check) {
        add(body, torus(Math.PI * 2, 0.025), a2, 0, yh + 0.2, 0, rh * 1.01, rh * 1.01 * SKIRT_DEPTH, 1).rotation.x = Math.PI / 2; // 밑단 스티치
        for (let i = 0; i < n; i++) { // 주름 윗부분 박음질 (허리에서 엉덩이까지)
          const a = (i / n) * TAU, r = 2.42, x = Math.sin(a) * r, z = Math.cos(a) * r * SKIRT_DEPTH;
          add(body, box(), a2, x, 0.05, z, 0.03, 0.5, 0.03).rotation.y = a;
        }
      }
      return;
    }
    if (bottom.style === 'flareskirt') {
      // 진청 플레어 미니스커트: 허리에서 퍼지는 윗단 + 그 아래 더 넓게 퍼지는 러플 단 (두 단) · 단 사이 솔기
      for (const [key, pts] of [['flareTop', FLARE_TOP], ['flareRuffle', FLARE_RUFFLE]]) {
        add(body, hlathe(key, pts, 28, 10), key === 'flareTop' ? c : shade(c, 0.03), 0, 0, 0, 1, 1, SKIRT_DEPTH);
        add(body, hlathe(key, pts, 28, 10), hairInside(c), 0, 0, 0, 1, 1, SKIRT_DEPTH);
      }
      add(body, torus(Math.PI * 2, 0.06), shade(c, -0.12), 0, FLARE_TOP[0][1] + 0.08, 0, FLARE_TOP[0][0] - 0.02, (FLARE_TOP[0][0] - 0.02) * SKIRT_DEPTH, 1).rotation.x = Math.PI / 2;
      return;
    }
    add(body, hlathe('hskirt', HSKIRT, 24, 12), c, 0, 0, 0, 1, 1, HSKIRT_DEPTH);
    add(body, hlathe('hskirt', HSKIRT, 24, 12), hairInside(c), 0, 0, 0, 1, 1, HSKIRT_DEPTH);
    add(body, hlathe('hskirtHem', HSKIRT_HEM, 24, 4), shade(c, 0.05), 0, 0, 0, 1, 1, HSKIRT_DEPTH);
  }

  // 신발 (무릎 관절 기준 · 발끝은 앞): 메리제인 = 둥근 앞코 · 발등을 건너는 스트랩 · 밑창 (검정: 광택 · 작은 버클 · 낮은 굽 · 펄: 은은한 광택 · 진주 단추)
  //  하이탑: 발목을 덮는 높은 목 · 흰 앞코 캡 · 두꺼운 흰 밑창 · 흰 끈 / 운동화: 낮은 목 · 둥근 앞코 · 밑창 · 끈
  //  롱부츠: 무릎 바로 아래까지 오는 일자 목 · 둥근 앞코 · 낮은 굽 · 은은한 광택 · 긴바지 · 와이드 팬츠면 목을 바지 밑단 속까지만 (바지가 부츠를 덮음)
  buildShoe(knee, foot, it, sx, legStyle = 'bare') {
    const add = this.add, [c0, c1 = shade(c0, -0.1)] = it.colors, dark = new THREE.Color(c0).getHSL({}).l < 0.3;
    if (it.style === 'longboots') {
      const covered = legStyle === 'pants' || legStyle === 'wide', hemY = covered ? (legStyle === 'wide' ? WIDE_LOW : PANTS_LOW)[0][1] : null;
      const top = covered ? hemY + 0.45 : BOOT_TOP, r = covered ? 0.82 : BOOT_R, ankle = foot + 0.75, h = top - ankle;
      add(knee, halfSph(), c0, 0, foot + 0.14, 0.4, 1.02, 1.18, 1.9);
      add(knee, halfSph(), gloss(c0), 0, foot + 0.14, 0.4, 1.035, 1.195, 1.915);
      add(knee, cyl(1, 1, 18), c1, 0, foot + 0.09, 0.42, 1.08, 0.18, 1.98);                  // 밑창
      add(knee, box(), c1, 0, foot + 0.2, -0.95, 0.9, 0.4, 0.6);                           // 낮은 굽
      add(knee, cyl(0.96, 1, 18), c0, 0, foot + 0.55, -0.06, 1.0, 0.9, 1.08);             // 발목
      add(knee, cyl(1, 0.97, 20), c0, 0, ankle + h / 2, -0.05, r, h, r * 1.02);            // 일자 목 (속 양말 · 스타킹보다 굵게)
      add(knee, box(), gloss(c0), sx * -0.2, ankle + h / 2, r * 0.98, 0.22, h * 0.9, 0.04);     // 앞 광택 (은은한 세로 하이라이트)
      if (!covered) {
        add(knee, cyl(1, 1, 20), shade(c0, 0.05), 0, top - 0.06, -0.05, r + 0.03, 0.12, r * 1.02 + 0.03); // 목 테두리
        add(knee, cyl(1, 1, 20), hairInside(c0), 0, top - 0.3, -0.05, r - 0.02, 0.5, r - 0.02);          // 목 안쪽 (위에서 볼 때)
        add(knee, box(), shade(c0, -0.08), -sx * (r - 0.02), ankle + h * 0.55, -0.05, 0.05, h * 0.8, 0.12); // 안쪽 솔기
      }
      return;
    }
    if (it.style === 'hightop' || it.style === 'sneaker' || it.style === 'bootie') {
      // 앵클부츠: 하이탑 모양 (발목을 덮는 목 · 흰 밑창 테) 에 끈 없이 발목 밴드만 (c1)
      const bootie = it.style === 'bootie', high = it.style === 'hightop' || bootie, trim = high ? c1 : '#ffffff', sole = high ? '#ffffff' : c1;
      // 그림 PNG 면 신발 윗부분 (캔버스 결 · 박음질 · 끈 구멍 · 가운데 = 앞코) · 앞코 캡은 그림이 있으면 생략
      add(knee, it.png ? uvShiftGeo('shoeFront', halfSph(), 0.25) : halfSph(), it.png ? pngMat(it.png, c0) : c0, 0, foot + 0.2, 0.42, 1.04, 1.06, 1.95);
      if (!it.png) add(knee, halfSph(), trim, 0, foot + 0.2, 1.2, 0.98, 0.72, 1.2); // 둥근 앞코 (하이탑은 흰 캡)
      if (!high && !it.png) add(knee, halfSph(), c0, 0, foot + 0.2, 0.1, 1.05, 1.07, 1.45); // 운동화는 앞코도 같은 흰색 → 캡 경계만 살짝
      add(knee, cyl(1, 1, 18), sole, 0, foot + 0.14, 0.45, 1.1, 0.3, 2.04);
      add(knee, cyl(1, 1, 18), shade(sole, -0.08), 0, foot + 0.02, 0.45, 1.11, 0.06, 2.05);
      if (high) {
        // 앵클부츠 목은 조금 넉넉하게 (니삭스 · 양말이 목을 뚫고 나오지 않게) · 발목 밴드는 굵게 + 안쪽 (위에서 볼 때)
        const w = bootie ? 1.1 : 1, z = bootie ? -0.05 : -0.15;
        add(knee, bootie ? cyl(1, 1, 16) : cyl(0.9, 1, 16), c0, 0, foot + 1.25, z, 0.86 * w, 1.3, 0.92 * w); // 발목을 덮는 높은 목
        add(knee, cyl(1, 1, 16), trim, 0, foot + (bootie ? 1.84 : 1.92), z, bootie ? 0.86 * w + 0.04 : 0.8, bootie ? 0.3 : 0.14, bootie ? 0.92 * w + 0.04 : 0.86);
        if (bootie) add(knee, cyl(1, 1, 16), hairInside(c0), 0, foot + 1.7, z, 0.86 * w - 0.03, 0.4, 0.92 * w - 0.03);
      }
      if (bootie) return;
      for (let i = 0; i < (high ? 4 : 3); i++) { // 끈 (발등을 가로지름)
        const z = 0.55 + i * 0.32 - (high ? 0.3 : 0), t = (z - 0.42) / 1.95, yy = foot + 0.2 + 1.06 * Math.sqrt(Math.max(0, 1 - t * t)) + 0.02;
        add(knee, box(), it.colors[2] || (high ? '#ffffff' : shade(c0, -0.12)), 0, Math.min(yy, foot + (high ? 1.6 : 1.3)), z, 0.7, 0.09, 0.12).rotation.x = -0.5 * t; // 끈 색 (colors[2] · 블랙 캔버스는 흰 끈)
      }
      return;
    }
    if (it.style === 'moccasin') {
      // 모카신: 낮고 길쭉한 둥근 앞코 · 얇은 밑창 · 스웨이드 결 · 발등 U자 스티치 · 앞쪽 끈 매듭은 그림 (PNG · 가운데 = 앞코) + 작은 입체 매듭
      const mat = it.png ? pngMat(it.png, c0) : c0;
      add(knee, it.png ? uvShiftGeo('shoeFront', halfSph(), 0.25) : halfSph(), mat, 0, foot + 0.1, 0.45, 1.06, 1.08, 2.0);
      add(knee, cyl(1, 1, 18), c1, 0, foot + 0.07, 0.45, 1.1, 0.14, 2.06);
      for (const sx of [-1, 1]) add(knee, sph(8, 6), shade(c0, -0.12), sx * 0.12, foot + 1.08, 1.3, 0.12, 0.09, 0.09);
      return;
    }
    if (it.style === 'loafer') {
      // 로퍼: 발등까지 덮는 둥근 앞코 · 발등을 가로지르는 새들 띠 (가운데 홈) · 짙은 밑창 · 낮은 굽
      //  그림 PNG (페니 로퍼 · 가운데 = 앞코): 가죽 결 · 앞코 둘레 박음질 · 하이라이트 · colors[2] 발등 띠 · colors[3] 발목 안쪽에 살짝 보이는 깔창
      const strap = it.colors[2] || c1;
      add(knee, it.png ? uvShiftGeo('shoeFront', halfSph(), 0.25) : halfSph(), it.png ? pngMat(it.png, c0) : c0, 0, foot + 0.12, 0.45, 1.04, 1.22, 1.95);
      if (!it.png) add(knee, halfSph(), gloss(c0), 0, foot + 0.12, 0.45, 1.055, 1.235, 1.965);
      add(knee, cyl(1, 1, 18), c1, 0, foot + 0.09, 0.45, 1.09, 0.2, 2.03);
      add(knee, box(), strap, 0, foot + 0.98, 0.95, 1.5, 0.2, 0.42).rotation.x = -0.35; // 새들 띠
      add(knee, box(), shade(strap, -0.25), 0, foot + 1.0, 0.98, 0.5, 0.12, 0.3).rotation.x = -0.35; // 띠 가운데 홈
      if (it.colors[3]) add(knee, cyl(1, 1, 16), it.colors[3], 0, foot + 1.24, -0.45, 0.72, 0.05, 0.85); // 깔창
      add(knee, box(), c1, 0, foot + 0.2, -1.05, 0.85, 0.42, 0.55); // 낮은 굽
      return;
    }
    add(knee, halfSph(), c0, 0, foot + 0.12, 0.45, 1.02, 1.08, 1.95);
    if (it.glossy || it.pearl) add(knee, halfSph(), gloss(c0), 0, foot + 0.12, 0.45, 1.035, 1.095, 1.965);
    add(knee, cyl(1, 1, 18), dark ? '#2e2f36' : shade(c0, -0.06), 0, foot + 0.09, 0.45, 1.08, 0.19, 2.02);
    add(knee, torus(Math.PI, 0.17), dark ? shade(c0, 0.06) : c1, 0, foot + 0.14, 0.12, 1.1, 1.2, 1.1); // 발등 스트랩
    if (it.glossy) add(knee, box(), c1, sx * 0.8, foot + 0.98, 0.12, 0.28, 0.24, 0.1).rotation.z = -sx * 0.75; // 버클
    if (it.pearl) add(knee, sph(12, 10), '#fbf7ee', sx * 0.8, foot + 0.98, 0.2, 0.2); // 펄: 바깥쪽 스트랩 진주 단추
    if (it.heel) add(knee, box(), '#2e2f36', 0, foot + 0.2, -1.05, 0.85, 0.42, 0.55); // 낮은 굽
  }

  // 전신 코스튬 (새우튀김): 몸에 맞추지 않고 머리부터 다리까지 통째로 감싼 큰 타원 튀김 · 얼굴만 뚫림 · 발은 아래로 따로
  //  등 아래에서 위 · 뒤로 뻗친 주황 새우 꼬리 (꼬리 · 꼬리지느러미, 걸을 때 살랑) · 겉은 각진 튀김 부스러기를 촘촘히 겹쳐 바삭하게 (무늬 아님)
  //  몸통(torso) 묶음에 붙어 몸과 같이 흔들리고, 머리는 그 속에서 얼굴 구멍으로 보임
  buildCostumeBody(body, it) {
    const add = this.add, [c0, c1 = shade(c0, -0.1), c2 = '#ff8a4c'] = it.colors, T = this.torso;
    add(T, tempuraShell(), c0, 0, 0, 0, 1);
    add(T, tempuraShell(), hairInside(c0), 0, 0, 0, 1);
    add(T, tempuraRim(), c1, 0, 0, 0, 1);
    // 부스러기는 그림자 지도 한 칸보다 작아 서로 드리운 그림자가 움직일 때마다 얼룩으로 번쩍임 → 받기만 하고 드리우지 않음 (껍질 몸통이 드리움)
    //  shadowSet: world.markShadows 가 다시 켜지 않게 표시 (그림자 설정을 여기서 정함)
    TEMPURA_CRUMBS.forEach(([n, r, l], i) => { const m = add(T, tempuraCrumbs(i, n, r), shade(c0, l), 0, 0, 0, 1); m.castShadow = false; m.receiveShadow = true; m.userData.shadowSet = true; });
    // 새우 꼬리: 튀김 속 등 아래에서 나와 위 · 뒤로 휘어 뻗음 → 끝에 부채꼴 꼬리지느러미 둘
    const tail = new THREE.Group(); tail.position.set(0, 4.2 * this.s, -4.0 * this.s); T.add(tail);
    add(tail, taperTube('tempuraTail', [[0, 0, 0.5], [0, 0.3, -1.6], [0, 1.6, -3.6], [0, 3.6, -5.0]], [1.45, 1.25, 0.95, 0.6]), c2, 0, 0, 0, 1);
    for (const fx of [-1, 1]) {
      const fin = add(tail, sph(16, 10), shade(c2, -0.05), fx * 1.05, 5.0, -5.6, 1.15, 2.1, 0.36);
      fin.rotation.set(-0.6, 0, -fx * 0.6);
    }
    this.tail = tail; // animate 가 살랑살랑 흔듦
  }

  // 크로스백 (몸 관절 기준): 끈이 한쪽 어깨에서 반대쪽 옆구리로 대각선 (상의 · 아우터 겉) · 옆구리 앞에 사과 모양 가방
  buildBag(body, it, outer) {
    const add = this.add, [c0, c1, c2 = '#7a4a2a', c3 = '#4caf50'] = it.colors, fish = it.style === 'mackerelbag', clock = it.style === 'clockbag';
    const inner = this.outfit?.knit ? KNIT_K + 0.03 : this.outfit?.bottom?.style === 'overalls' ? (this.topK || 1) + 0.045 : this.topK || 1.03;
    const K = (outer ? (OUTER_K[outer.style] || 1.2) * (this.outerK || 1) : Math.max(1.03, inner + 0.02)) + 0.04, y = (a) => Math.min(6.2, 3.4 + 2.7 * Math.sin(a));
    if (it.style === 'shoulderbag' || it.style === 'dotshoulder') { this.buildShoulderBag(body, it, K); return; }
    if (it.style === 'backpack') { this.buildBackpack(body, it, K); return; }
    add(body, (GC[`bagStrap${K}`] ||= new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => { const a = -Math.PI + (i / 64) * TAU; return torsoPoint(a, y(a), K); }), true), 128, 0.11, 6, true)), fish || clock ? it.colors[3] : c1, 0, 0, 0, 1);
    const a = -1.05, p = torsoPoint(a, y(a), K + 0.12), g = new THREE.Group(); g.position.set(p.x * this.s, p.y * this.s, p.z * this.s); g.rotation.y = a; body.add(g);
    if (clock) {
      // 시계 크로스백: 동그란 회중시계 (금빛 테 · 흰 판 · 시 눈금 12개 · 시침 분침) · 위에 용두와 끈 고리
      const [rim, face, ink] = it.colors, d = (GC.clockDisk ||= new THREE.CylinderGeometry(1, 1, 1, 32));
      add(g, d, rim, 0, 0, 0, 1.25, 0.5, 1.25).rotation.x = Math.PI / 2;
      add(g, d, face, 0, 0, 0.26, 1.05, 0.04, 1.05).rotation.x = Math.PI / 2;
      add(g, torus(Math.PI * 2, 0.08), shade(rim, 0.1), 0, 0, 0.26, 1.08, 1.08, 1.08);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; add(g, box(), ink, Math.sin(a) * 0.85, Math.cos(a) * 0.85, 0.29, i % 3 ? 0.06 : 0.1, i % 3 ? 0.14 : 0.22, 0.02).rotation.z = -a; }
      add(g, box(), ink, 0.12, 0.25, 0.3, 0.08, 0.55, 0.02).rotation.z = -0.45; // 시침
      add(g, box(), ink, -0.2, 0.32, 0.31, 0.06, 0.72, 0.02).rotation.z = 0.55; // 분침
      add(g, sph(8, 6), ink, 0, 0, 0.32, 0.09);
      add(g, cyl(1, 1, 10), rim, 0, 1.38, 0, 0.18, 0.28, 0.18); // 용두
      add(g, torus(Math.PI * 2, 0.25), rim, 0, 1.62, 0, 0.22, 0.22, 0.22); // 끈 고리
      return;
    }
    if (fish) {
      // 고등어 크로스백: 옆으로 누운 통통한 고등어 (위 진파랑 · 아래 흰 배 · 등 물결 줄) · 동그란 눈 · 노란 꼬리 · 지느러미 · 주황 끈
      const [back, belly, fin] = it.colors;
      add(g, sph(18, 12), belly, 0, 0, 0, 1.75, 0.9, 0.58);
      add(g, halfSph(), back, 0, -0.02, 0, 1.77, 0.93, 0.6);
      for (const x of [-0.7, -0.15, 0.4]) add(g, torus(Math.PI, 0.12), shade(back, -0.12), x, 0.5, 0.4, 0.22, 0.16, 0.2).rotation.z = Math.PI; // 등 물결 줄
      add(g, sph(10, 8), '#ffffff', 1.12, 0.16, 0.44, 0.24, 0.24, 0.14); // 눈
      add(g, sph(8, 6), '#1b1d24', 1.16, 0.16, 0.54, 0.12, 0.12, 0.07);
      add(g, torus(Math.PI * 0.7, 0.1), shade(back, -0.2), 0.85, 0.0, 0.52, 0.32, 0.5, 0.2).rotation.z = -Math.PI * 0.35; // 아가미 선
      for (const sy of [-1, 1]) { const t = add(g, cone(8), fin, -1.95, sy * 0.32, 0, 0.32, 0.8, 0.14); t.rotation.z = Math.PI / 2 + sy * 0.55; } // 꼬리 (V)
      add(g, cone(8), fin, -0.1, 0.98, 0, 0.3, 0.55, 0.1).rotation.z = 0.35; // 등지느러미
      add(g, cone(8), fin, -0.2, -0.92, 0, 0.26, 0.45, 0.1).rotation.z = Math.PI - 0.35; // 배지느러미
      add(g, cone(8), fin, 0.55, -0.2, 0.55, 0.16, 0.42, 0.08).rotation.set(0, 0, 2.2); // 가슴지느러미
      return;
    }
    add(g, sph(16, 12), c0, 0, 0, 0, 1.3, 1.2, 0.62);                          // 하얀 사과
    add(g, torus(Math.PI * 2, 0.13), c1, 0, 0, 0, 1.3, 1.2, 1);               // 빨간 테두리
    add(g, cyl(0.7, 1, 6), c2, 0.05, 1.25, 0, 0.09, 0.5, 0.09).rotation.z = -0.2; // 꼭지
    add(g, sph(10, 8), c3, 0.38, 1.33, 0, 0.42, 0.16, 0.24).rotation.z = -0.5;     // 잎
    for (const x of [-0.24, 0.24]) add(g, sph(8, 6), c2, x, -0.05, 0.6, 0.1, 0.17, 0.06); // 씨 둘
  }

  // 테디베어 인형 (handL 관절 기준 · 몸 쪽 = +x · 앞 = +z): 머리를 쥐고 통통한 몸이 아래로 늘어진 작은 곰
  //  그림 PNG 한 장에 칸을 나눠 입힘 (TEDDY_UV · 가운데 = 정면): 머리 (단추 눈 · 털결) · 몸 · 팔다리 (끝 패드) · 귀 (안쪽 크림) · 주둥이 (코 · 입)
  //  입체는 실루엣만 (둥근 귀 · 볼록한 주둥이 · 짧은 팔다리 · 목 리본)
  buildHandAcc(hand, it) {
    if (it.style === 'umbrella') return this.buildUmbrella(hand, it);
    const add = this.add, [c0, , , , , ribbon = '#f2eef0', ribbonShade = '#d5d0d9'] = it.colors, png = it.png ? pngMat(it.png, c0) : null;
    const part = (key, src, u) => (png ? uvShiftGeo(`teddy_${key}`, stripGeo(`teddy_${key}`, src, 0, 1, ...TEDDY_UV[u]), 0.25) : src);
    const m = png || c0, g = new THREE.Group(); g.position.set(0.4 * this.s, 0.45 * this.s, 1.85 * this.s); g.rotation.set(0.28, -0.4, -0.1); g.scale.setScalar(1.3); hand.add(g); // 치마 앞으로 비스듬히
    add(g, part('head', sph(18, 14), 'head'), m, 0, -0.55, 0, 1.0, 0.92, 0.88);                         // 머리 (손이 쥔 자리)
    add(g, part('muzzle', sph(12, 10), 'muzzle'), m, 0, -0.78, 0.74, 0.42, 0.32, 0.28);                  // 볼록한 주둥이
    for (const sx of [-1, 1]) {
      const e = add(g, part('ear', sph(12, 10), 'ear'), m, sx * 0.72, 0.18, -0.05, 0.36, 0.36, 0.2); e.rotation.z = -sx * 0.4; // 둥근 귀
      add(g, part('arm', sph(12, 10), 'limb'), m, sx * 0.88, -2.0, 0.22, 0.32, 0.6, 0.32).rotation.z = sx * 0.35;           // 짧은 팔
      add(g, part('leg', sph(12, 10), 'limb'), m, sx * 0.48, -3.15, 0.3, 0.38, 0.55, 0.4).rotation.x = -0.35;             // 짧은 다리
    }
    add(g, part('body', sph(18, 14), 'body'), m, 0, -2.2, 0.05, 0.98, 1.2, 0.85);                         // 통통한 몸
    // 목 리본: 매듭 + 고리 둘 + 늘어진 끈 둘 (흰색 · 그늘)
    add(g, sph(10, 8), ribbon, 0, -1.28, 0.72, 0.18, 0.16, 0.12);
    for (const sx of [-1, 1]) {
      add(g, sph(10, 8), ribbon, sx * 0.34, -1.22, 0.66, 0.3, 0.2, 0.1).rotation.z = sx * 0.3;
      add(g, box(), ribbonShade, sx * 0.14, -1.55, 0.74, 0.1, 0.42, 0.04).rotation.z = sx * 0.35;
    }
    return g;
  }

  // 노란 장우산 (손 관절 기준 · 손에 쥔 대가 위로 서고 펼친 천이 머리 위): 8쪽 천 (그림 PNG: 조각마다 밝기 번갈아 · 살대 · 하이라이트 · 가운데 = 정면)
  //  살대 사이 가장자리가 안으로 살짝 물결 · 천 안쪽 그늘 · 살대 끝 캡 · 꼭대기 은색 꼭지 · 곧은 대 · 손 아래 J자 원목 손잡이
  buildUmbrella(hand, it) {
    const add = this.add, [cloth, rib = '#c9970a', metal = '#b8bcc2', shaft = '#8a8e96', wood = '#8a5a3a', woodShade = '#6a4428'] = it.colors;
    const { L, R, H } = UMBRELLA, g = new THREE.Group(); g.rotation.set(0.12, 0, UMBRELLA.tilt); hand.add(g); // 바깥으로 기울여 대가 머리 옆을 지남
    add(g, umbrellaGeo(), it.png ? pngMat(it.png, cloth) : cloth, 0, L, 0, 1);
    add(g, umbrellaGeo(), hairInside(shade(cloth, -0.08)), 0, L - 0.04, 0, 0.995); // 천 안쪽 (아래에서 볼 때)
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; add(g, sph(8, 6), metal, Math.sin(a) * R, L + 0.02, Math.cos(a) * R, 0.2, 0.26, 0.2); } // 살대 끝 캡
    add(g, cyl(1, 1, 10), metal, 0, L + H + 0.45, 0, 0.22, 0.9, 0.22); // 꼭지
    add(g, sph(8, 6), metal, 0, L + H + 0.95, 0, 0.26);
    add(g, cyl(1, 1, 10), shaft, 0, L / 2 + 0.3, 0, 0.16, L + 0.6, 0.16); // 대
    add(g, cyl(1, 1, 12), rib, 0, L - 1.2, 0, 0.32, 0.5, 0.32); // 살대가 모이는 통
    add(g, cyl(1, 1, 12), wood, 0, -0.45, 0, 0.36, 1.5, 0.36); // 손잡이 곧은 부분 (손에 쥠)
    const hook = add(g, torus(Math.PI, 0.32), wood, 0.75, -1.2, 0, 0.75, 0.75, 0.75); hook.rotation.z = Math.PI; // J자 고리
    add(g, sph(8, 6), woodShade, 1.5, -1.2, 0, 0.32);
    return g;
  }

  // 크롭 원피스 (수영복 · 한벌옷 · 몸 관절 기준 · 맨살 몸통 위): 크롭 상의 껍질 + 벌룬 미니스커트 (둘 다 그림 PNG 를 오려 입힘 · 투명한 곳은 맨살) + 스커트 뒤 꼬리 (입체)
  //  tail: fox = 위로 말린 풍성한 꼬리 (끝 밝게) · bunny = 동그란 털 방울 · duck = 위로 솟은 깃털 뭉치 · colors [상의, 스커트, 꼬리, 꼬리 음영, 꼬리 끝]
  buildCropDress(body, it) {
    const add = this.add, { hem, waist, topK, skirtK } = CROP_DRESS, mat = it.png ? pngCutMat(it.png) : it.colors[0];
    add(body, paintGeo('cropDressTop', wrapGeo('cropDressTop', { y0: hem, y1: NECKLINE_Y, k: () => topK, ny: 22, nu: 80 }), 0, ...DRESS_PNG_Y), mat, 0, 0, 0, 1);
    const skirt = hlathe('cropDressSkirt', [...STORY_SKIRTS.balloon.slice(0, -1), [2.72, waist]], 48, 24);
    add(body, paintGeo('cropDressSkirt', skirt, 0, ...DRESS_PNG_Y), it.png ? pngCutMat(it.png, THREE.DoubleSide) : it.colors[1], 0, 0, 0, skirtK, 1, skirtK * SKIRT_DEPTH);
    this.buildDressTail(body, it);
  }

  // 크롭 원피스 꼬리 (스커트 뒤 가운데 · 몸 관절 기준): 앞에서는 몸 뒤로 가려지고 옆에서 살짝 보임
  buildDressTail(body, it) {
    const add = this.add, [, , c = '#8a5a34', dark = shade(c, -0.12), tip = shade(c, 0.2)] = it.colors, y = -0.7;
    const z = -skirtR('balloon')(y) * CROP_DRESS.skirtK * SKIRT_DEPTH, g = new THREE.Group(); g.position.set(0, y * this.s, z * this.s); body.add(g);
    if (it.tail === 'fox') {
      // 위로 말린 풍성한 꼬리: 뿌리에서 뒤 위로 굵어졌다가 끝으로 가늘어지며 말림 · 끝은 밝은 베이지 · 아래쪽 그늘
      [[0, 0, -0.5, 0.75, dark], [0, 0.55, -1.25, 1.05, c], [0, 1.45, -1.75, 1.2, c], [0, 2.45, -1.65, 1.05, c], [0, 3.15, -1.05, 0.85, tip], [0, 3.35, -0.45, 0.55, tip]]
        .forEach(([x, yy, zz, r, col]) => add(g, sph(14, 10), col, x, yy, zz, r, r * 1.05, r * 0.9));
      add(g, sph(12, 8), dark, 0, 1.2, -1.2, 0.9, 1.0, 0.7);
    } else if (it.tail === 'bunny') {
      // 동그란 토끼 꼬리: 털 방울 + 밝은 결 + 아래 그늘 + 삐져나온 작은 털 뭉치
      add(g, sph(16, 12), dark, 0, -0.12, -0.55, 1.0, 0.95, 0.9);
      add(g, sph(16, 12), c, 0, 0, -0.65, 1.0, 1.0, 0.95);
      add(g, sph(10, 8), tip, -0.22, 0.32, -1.25, 0.45, 0.4, 0.3);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; add(g, sph(8, 6), c, Math.cos(a) * 0.85, Math.sin(a) * 0.85, -0.62, 0.32, 0.32, 0.3); }
    } else if (it.tail === 'duck') {
      // 오리 꼬리 깃털: 위 뒤로 뾰족하게 솟은 깃털 셋 (가운데가 가장 큼) · 깃털 끝은 회백색 · 뿌리 그늘
      add(g, sph(12, 8), dark, 0, 0, -0.45, 1.05, 0.85, 0.7);
      for (const [x, rz, h] of [[0, 0, 2.9], [-0.6, 0.4, 2.2], [0.6, -0.4, 2.2]]) {
        const f = new THREE.Group(); f.position.set(x * this.s, 0.2 * this.s, -0.6 * this.s); f.rotation.set(-0.6, 0, rz); g.add(f);
        add(f, cone(10), c, 0, h / 2, 0, 0.6, h, 0.32);
        add(f, cone(10), tip, 0, h - 0.25, 0, 0.17, 0.5, 0.1);
      }
    }
  }

  // 숄더백 (몸 관절 기준 · 상의 · 아우터 겉 K): 짧은 끈을 입은 사람 왼쪽(+x) 어깨에 메고, 가방은 팔 아래 옆구리에 붙음 (조금 뒤쪽이라 팔 뒤로)
  //  shoulderbag: 광택 있는 빨간 가죽 사각 · 앞 덮개 · 금색 버클 · 끈 하나 / dotshoulder: 검정 사각 · 앞면 흰 물방울 · 짧은 손잡이형 끈 둘
  buildShoulderBag(body, it, K) {
    const add = this.add, [c, c2 = '#ffffff'] = it.colors, dots = it.style === 'dotshoulder', A = 1.95, Y = 3.3;
    const strap = (key, da, w) => add(body, surfRibbon(`${key}${K}`, [[A - 0.42 + da, Y + 0.55], [1.32 + da, 5.0], [1.34 + da, 5.85], [Math.PI / 2 + da * 0.5, 6.34], [1.86 + da, 5.85], [2.0 + da, 5.0], [A + 0.42 + da, Y + 0.55]], w, K + 0.03), dots ? c : shade(c, -0.06), 0, 0, 0, 1);
    if (dots) { strap('dotStrapA', -0.1, 0.2); strap('dotStrapB', 0.1, 0.2); } else strap('bagStrap', 0, 0.3);
    const p = torsoPoint(A, Y, K + 0.02), g = new THREE.Group(); g.position.set(p.x * this.s, p.y * this.s, p.z * this.s); g.rotation.y = A; body.add(g);
    const W = 2.3, H = 1.75, D = 0.7;
    add(g, box(), c, 0, 0, D / 2, W, H, D);
    add(g, box(), shade(c, -0.12), 0, -H / 2 + 0.04, D / 2, W + 0.04, 0.08, D + 0.04); // 바닥 테두리
    if (dots) {
      add(g, box(), dotMat(c, c2, 0.16, [3.4, 2.6]), 0, 0, D + 0.006, W - 0.04, H - 0.06, 0.012);
      for (const x of [-0.42, 0.42]) add(g, box(), shade(c, 0.08), x, H / 2 + 0.06, D / 2, 0.16, 0.14, 0.2); // 손잡이 고리
    } else {
      add(g, box(), gloss(c), 0, 0.1, D + 0.008, W - 0.1, H - 0.3, 0.01);
      add(g, box(), shade(c, -0.05), 0, H * 0.2, D + 0.03, W + 0.02, H * 0.62, 0.06);      // 앞 덮개
      add(g, box(), gloss(c), 0, H * 0.34, D + 0.065, W - 0.2, 0.18, 0.01);
      const gold = c2;
      for (const [x, y, w, h] of [[0, 0.21, 0.52, 0.07], [0, -0.21, 0.52, 0.07], [-0.22, 0, 0.07, 0.48], [0.22, 0, 0.07, 0.48]]) add(g, box(), gold, x, -0.05 + y, D + 0.08, w, h, 0.05); // 금색 버클
      add(g, box(), shade(c, -0.18), 0, 0.14, D + 0.07, 0.16, 0.36, 0.03); // 버클 띠
      for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) add(g, box(), gold, x, H / 2 - 0.02, D / 2, 0.1, 0.12, 0.12); // 끈 고리
    }
  }

  // 백팩 (몸 관절 기준 · 상의 · 아우터 겉 K): 등을 거의 덮는 둥근 사각 본체 + 앞주머니 + 위 손잡이 고리 · 양 어깨끈은 어깨를 넘어 겨드랑이로 내려와 본체 아래 옆으로
  //  그림 PNG (가방 그림 · 가운데 = 본체 가운데 · 뒤에서 본 모습 그대로): 본체 · 앞주머니에 같은 평면 좌표로 입힘 (덮개 · 지퍼 · 주머니 · 박음질은 그림)
  buildBackpack(body, it, K) {
    const add = this.add, [c0] = it.colors, mat = it.png ? pngMat(it.png, c0) : c0;
    const W = BACKPACK.W, H = BACKPACK.H, yc = 3.15, back = torsoPoint(Math.PI, yc, K);
    const g = new THREE.Group(); g.position.set(0, yc * this.s, (back.z - 0.05) * this.s); g.rotation.y = Math.PI; body.add(g);
    const D = 0.95; // 본체 두께 (둥근 모서리 · 앞뒤 0.3 씩 더)
    add(g, backpackGeo('body', W, H, D, 0.9), mat, 0, 0, 0, 1);
    add(g, backpackGeo('pocket', 2.3, 1.5, 0.3, 0.45, 0, -1.05), mat, 0, 0, D + 0.3, 1);
    const loop = add(g, torus(Math.PI, 0.16), shade(c0, -0.1), 0, H / 2 + 0.25, D / 2, 0.55, 0.55, 0.55); loop.rotation.y = Math.PI / 2; // 손잡이 고리
    for (const sx of [-1, 1]) {
      // 어깨끈: 본체 윗모서리 → 어깨 위 → 가슴 옆으로 내려와 겨드랑이 → 옆구리 뒤로 돌아 본체 아랫모서리
      const path = [[Math.PI - 0.5, 5.15], [Math.PI - 0.9, 6.0], [Math.PI / 2 + 0.2, 6.32], [0.95, 6.0], [0.9, 5.1], [1.08, 4.1], [1.45, 3.4], [1.95, 2.6], [Math.PI - 0.62, 1.4]].map(([a, y]) => [sx * a, y]);
      add(body, surfRibbon(`packStrap${sx}${K}`, path, 0.62, K + 0.02), c0, 0, 0, 0, 1);
    }
  }

  // 목 소품 (몸 관절 기준 · 상의 겉면 위, 아우터 아래)
  // under: 아우터 속 (앞섶 사이로 보이는 가운데만 · 아우터 겉으로 비치지 않게 몸에 더 붙임)
  buildNeck(body, it, inner, under = false) {
    const add = this.add, c1 = it.colors[0];
    if (it.style === 'tie') {
      // 검정 넥타이: 셔츠 깃 사이 매듭 + 아래로 넓어지다 뾰족하게 끝나는 대검 (상의 겉면에 붙임)
      add(body, torsoPatch('tieBlade', 1.75, 5.75, (v) => { const w = v < 0.1 ? 0.155 * (v / 0.1) ** 0.6 : mix(0.155, 0.08, (v - 0.1) / 0.9); return [-w, w]; }, 1.03, 18, 4), c1, 0, 0, 0, 1);
      add(body, torsoPatch('tieKnot', 5.6, 6.3, (v) => { const w = mix(0.07, 0.1, v); return [-w, w]; }, 1.05, 6, 4), shade(c1, 0.04), 0, 0, 0, 1);
      if (!COLLARED.has(inner.style)) shirtCollar(add, body, '#ffffff'); // 셔츠가 아닐 때도 넥타이가 깃에 매여 보이게
    } else if (it.style === 'goldchain' || it.style === 'pendant') {
      // 골드 체인 목걸이: 굵은 클립 링크 체인 한 줄 (고리를 엇갈려 엮음)
      // 크리스탈 펜던트: 같은 U자 자리에 가는 체인 + 가슴 가운데 길쭉한 물방울 크리스탈 (그림 PNG: 깎인 면 · 반짝임 · 보라빛 반사 · 가운데 = 정면)
      const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), basis = new THREE.Matrix4();
      // 긴 목걸이: 뒷목 · 옆은 목 밑동을 감싸고, 앞은 목 양옆에서 거의 곧게 내려와 가슴 가운데에서 U자로 (어깨로 퍼지지 않게)
      //  앞쪽은 정면에서 본 폭 · 높이로 U자를 그린 뒤 그 자리의 몸 겉면(옷 위)에 얹음 · 목 밑동 위는 목 살(NECK_BASE) 반지름을 따름
      const neckR = (y) => { if (y <= NECK_BASE[0][1]) return torsoRadius(y); const i = NECK_BASE.findIndex(([, py]) => py >= y), [r0, y0] = NECK_BASE[Math.max(1, i) - 1], [r1, y1] = NECK_BASE[Math.max(1, i)]; return r0 + (r1 - r0) * ((y - y0) / (y1 - y0)); };
      const at = (phi, y, k) => { const r = neckR(y) * k, side = Math.abs(Math.sin(phi)); return new THREE.Vector3(r * Math.sin(phi) * (1 + shoulderW(y) * side ** 3), y, r * Math.cos(phi) * torsoDepth(y)); };
      const K = under ? 1.04 : 1.06, TOP = 6.5, W = 1.3, DROP = 2.5, pts = [], link = under ? 0.85 : 1;
      const phi0 = Math.asin(Math.min(1, W / neckR(TOP)));
      for (let i = 0; i <= 16; i++) { const t = -Math.PI / 2 + (i / 16) * Math.PI, x = W * Math.sin(t), y = TOP - DROP * Math.cos(t) ** 1.4; pts.push(at(Math.asin(THREE.MathUtils.clamp(x / (neckR(y) * K), -1, 1)), y, K)); }
      for (let i = 1; i < 12; i++) pts.push(at(phi0 + (i / 12) * (TAU - 2 * phi0), TOP, K)); // 뒷목
      const curve = new THREE.CatmullRomCurve3(pts, true), N = 34;
      if (it.style === 'pendant') {
        // 아우터 속이면 앞섶 사이 U자 아래쪽만 (목 옆 · 뒷목은 아우터에 가려짐)
        add(body, new THREE.TubeGeometry(under ? new THREE.CatmullRomCurve3(pts.slice(3, 14)) : curve, under ? 60 : 160, 0.05, 5, !under), c1, 0, 0, 0, 1); // 가는 체인
        const p = pts[8], out = new THREE.Vector3(p.x, 0, p.z).normalize(), g = new THREE.Group(); // U자 맨 아래 (가슴 가운데)
        g.position.set((p.x + out.x * 0.22) * this.s, (p.y - 0.62) * this.s, (p.z + out.z * 0.22) * this.s); g.rotation.y = Math.atan2(out.x, out.z); body.add(g);
        add(g, sph(8, 6), c1, 0, 0.62, -0.05, 0.11); // 고리
        add(g, it.png ? crystalPngGeo() : crystalGeo(), it.png ? pngMat(it.png, it.colors[1]) : it.colors[1], 0, 0, 0, 1);
        return;
      }
      for (let i = 0; i < N; i++) {
        const p = curve.getPointAt(i / N), q = curve.getPointAt((i + 0.3) / N);
        if (under && Math.abs(Math.atan2(p.x, p.z)) > 0.34) continue;
        X.subVectors(q, p).normalize(); Y.set(p.x, 0, p.z).normalize(); Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X);
        const m = add(body, torus(Math.PI * 2, 0.36), c1, p.x, p.y, p.z, 0.27 * link, 0.16 * link, 0.16 * link);
        m.quaternion.setFromRotationMatrix(basis.makeBasis(X, i % 2 ? Z : Y, i % 2 ? Y.clone().negate() : Z));
      }
    }
  }

  // 아우터 (몸 관절 기준): 상의보다 조금 큰 껍질 · 소매는 buildOuterSleeve
  buildOuter(body, fitG, it) {
    const add = this.add, [c1, c2 = shade(c1, -0.1)] = it.colors, st = it.style;
    const shell = (key, opt, col = c1) => { add(body, wrapGeo(key, opt), col, 0, 0, 0, 1); add(body, wrapGeo(`${key}In`, { ...opt, k: (v, u, a) => opt.k(v, u, a) - 0.006 }), hairInside(col), 0, 0, 0, 1); };
    const zip = (y0, y1, k, col = '#c9ced4') => add(body, torsoPatch(`zip${y0}_${k}`, y0, y1, () => [-0.022, 0.022], k, 10, 2), col, 0, 0, 0, 1);
    const band = (key, y0, y1, k, col, gap = 0) => add(body, wrapGeo(key, { y0, y1, gap: () => gap, k: () => k, ny: 2 }), col, 0, 0, 0, 1);
    const hood = (k, col, open = 0) => hoodParts(add, body, col, k, open);
    if (st === 'ziphalf') {
      // 핫핑크 후드집업 (슬림핏): 지퍼를 가슴 아래까지만 올려 위는 V로 열림 (안쪽 상의가 보임) · 후드 · 배 앞 캥거루 주머니
      //  밑단 · 소맷단: 핑크 · 네이비 · 흰 줄무늬 골지 밴드
      const hem = OUTER_HEM.ziphalf, K = 1.05, zy = 3.3, G = (y) => (y < zy ? 0.022 : mix(0.022, 0.34, ((y - zy) / (6.36 - zy)) ** 0.9)), yOf = (v) => hem + 0.38 + (6.36 - hem - 0.38) * v;
      shell('ziphalf', { y0: hem + 0.38, y1: 6.36, gap: (v) => G(yOf(v)), k: () => K, ny: 22, nu: 64 });
      add(body, wrapGeo('ziphalfHem', { y0: hem, y1: hem + 0.42, gap: () => 0.022, k: () => K + 0.012, ny: 1, nu: 64 }), ribStripeMat(it.colors), 0, 0, 0, 1);
      for (const sx of [-1, 1]) add(body, torsoPatch(`ziphalfTape${sx}`, hem + 0.05, 6.3, (v) => { const g = G(mix(hem + 0.05, 6.3, v)); return sx > 0 ? [g, g + 0.035] : [-g - 0.035, -g]; }, K + 0.02, 16, 2), shade(c2, -0.05), 0, 0, 0, 1);
      const pull = torsoPoint(0, zy, K + 0.05); add(body, box(), '#d9dce2', pull.x, pull.y - 0.18, pull.z, 0.13, 0.34, 0.05); // 가슴 아래 지퍼 손잡이
      hood(1.06, c1, 0.62);
      add(body, torsoPatch('ziphalfPocket', 0.05, 1.75, (v) => { const w = mix(0.66, 0.5, v); return [-w, w]; }, K + 0.018, 6, 10), mixHex(c1, c2, 0.35), 0, 0, 0, 1);
      for (const sx of [-1, 1]) add(body, torsoPatch(`ziphalfMouth${sx}`, 0.2, 1.6, (v) => { const a = sx * mix(0.64, 0.52, v); return [a - 0.03, a + 0.03]; }, K + 0.026, 6, 1), shade(c1, -0.16), 0, 0, 0, 1);
      add(body, torsoPatch('ziphalfZipOnPocket', 0.05, 1.75, () => [-0.03, 0.03], K + 0.03, 4, 1), shade(c2, -0.05), 0, 0, 0, 1);
    } else if (st === 'puffer') {
      // 갈색 숏패딩: 가로로 빵빵하게 나뉜 퀼팅 칸 (칸마다 부풀고 솔기에서 들어감) · 허리 위 크롭 · 목을 감싸는 높은 카라 · 앞 지퍼
      const CH = 5, puff = (v) => 1.13 + 0.07 * Math.sin(Math.PI * ((v * CH) % 1)) ** 0.6;
      shell('puffer', { y0: 1.5, y1: 6.36, k: (v) => puff(v) - 0.03 * v ** 3, ny: 60, nu: 56 });
      add(body, wrapGeo('pufferGloss', { y0: 1.5, y1: 6.36, gap: () => 0.0, k: (v) => puff(v) + 0.004, ny: 60, nu: 56 }), gloss(c1), 0, 0, 0, 1);
      band('pufferHem', 1.38, 1.62, 1.12, c2);
      add(body, cyl(1, 1.12, 20), c1, 0, 6.9, 0, 1.9, 1.35, 1.75 * BODY_DEPTH); // 높은 카라
      add(body, cyl(1, 1, 20), c2, 0, 7.58, 0, 1.92, 0.08, 1.77 * BODY_DEPTH);
      zip(1.4, 6.3, 1.215, shade(c2, -0.1)); add(body, box(), '#d9c7a0', 0, 7.05, 1.62, 0.1, 1.2, 0.08); // 카라 지퍼
    } else if (st === 'zipcrop') {
      // 흰색 크롭 집업 후드 (슬림핏): 배꼽 위 크롭 · 지퍼 끝까지 잠금 · 후드 · 밑단 시보리
      shell('zipcrop', { y0: 2.3, y1: 6.36, k: () => 1.035, ny: 14 });
      band('zipcropHem', 2.2, 2.6, 1.045, shade(c1, -0.05));
      zip(2.25, 6.3, 1.05); hood(0.95, c1);
      add(body, wrapGeo('zipStand', { y0: 6.1, y1: 6.72, k: () => 1.075, ny: 3 }), c1, 0, 0, 0, 1); // 끝까지 잠근 목: 목 밑동을 따라 낮게 선 깃 (두껍게 감싸지 않게)
    } else if (st === 'zipopen' || st === 'zipover') {
      // 연분홍 오버핏 집업 후드 · 블랙 오버핏 후드집업 (더 크고 긴 기장 · 검정 후드끈): 지퍼를 열어 안쪽 상의가 보임 · 후드 · 후드끈 · 지퍼 테이프
      const big = st === 'zipover', K = big ? 1.15 : 1.13, hem = big ? -1.0 : -0.9, G = (v) => (big ? 0.24 + 0.12 * v : 0.2 + 0.1 * v);
      shell(st, { y0: hem + 0.1, y1: 6.36, gap: G, k: (v) => K + 0.03 * (1 - v), ny: 16 });
      band(`${st}Hem`, hem, hem + 0.45, K + 0.03, shade(c1, big ? 0.05 : -0.05), G(0));
      for (const sx of [-1, 1]) add(body, torsoPatch(`zipTape${st}${sx}`, hem + 0.1, 6.3, (v) => (sx > 0 ? [G(v), G(v) + 0.04] : [-G(v) - 0.04, -G(v)]), K + 0.06, 12, 2), big ? '#8d9098' : shade(c2, -0.05), 0, 0, 0, 1);
      hood(big ? 1.18 : 1.12, c1, 0.62); // 앞이 열린 집업: 목둘레 테두리 앞쪽을 비움 (열린 앞섶 위로 목을 가로지르는 천이 보이지 않게)
      for (const sx of [-1, 1]) {
        const a = sx * (big ? 0.4 : 0.34), cord = c2;
        add(body, torsoPatch(`pcord${st}${sx}`, 3.4, 6.2, () => [a - 0.035, a + 0.035], K + 0.07), cord, 0, 0, 0, 1);
        const p = torsoPoint(a, 3.4, K + 0.08); add(body, sph(8, 6), big ? '#3a3c44' : c2, p.x, p.y, p.z, 0.16, 0.22, 0.12);
      }
    } else if (st === 'shirtjacket' || st === 'flannel') {
      // 베이지 셔츠형 자켓 (가슴 주머니 하나) · 공대생 체크셔츠 (큰 체크 · 단추를 다 풀어 걸침): 앞이 열린 오버핏 셔츠 · 셔츠 깃 · 앞 여밈 단 · 단추
      const check = st === 'flannel', mat = check ? patternMat(it, 'torso') : c1, hem = OUTER_HEM[st], K = 1.13;
      const G = (v) => 0.17 + 0.46 * v ** 2.2, yOf = (v) => hem + (6.36 - hem) * v, k = (v) => K + 0.035 * (1 - v) - 0.05 * sstep(0.88, 1, v);
      add(body, wrapY(st, { y0: hem, y1: 6.36, gap: G, k, ny: 22 }), mat, 0, 0, 0, 1);
      add(body, wrapY(`${st}In`, { y0: hem, y1: 6.36, gap: G, k: (v) => k(v) - 0.006, ny: 22 }), hairInside(c1), 0, 0, 0, 1);
      const edge = check ? c1 : c2, solid = check ? it.colors[2] : null; // 체크셔츠 깃 · 여밈 단 · 주머니는 회색 단색 (작은 조각에 체크가 잘게 몰리지 않게)
      for (const sx of [-1, 1]) {
        // 앞 여밈 단 (열린 앞섶 가장자리) · 깃 (어깨 쪽으로 넓게 젖혀짐)
        add(body, torsoPatch(`${st}Placket${sx}`, hem, 5.6, (v) => { const g = G((mix(hem, 5.6, v) - hem) / (6.36 - hem)); return sx > 0 ? [g, g + 0.1] : [-g - 0.1, -g]; }, (v) => k((mix(hem, 5.6, v) - hem) / (6.36 - hem)) + 0.012, 16, 2), solid || shade(c1, -0.03), 0, 0, 0, 1);
        add(body, torsoPatch(`${st}Collar${sx}`, 5.05, 6.45, (v) => { const g = G((mix(5.05, 6.36, v) - hem) / (6.36 - hem)), w = mix(0.08, 0.5, v ** 0.8); return sx > 0 ? [g, g + w] : [-g - w, -g]; }, 1.13, 8, 4), solid || shade(c1, 0.04), 0, 0, 0, 1);
        add(body, torsoPatch(`${st}CollarEdge${sx}`, 5.0, 6.45, (v) => { const g = G((mix(5.0, 6.36, v) - hem) / (6.36 - hem)), w = mix(0.08, 0.5, v ** 0.8); return sx > 0 ? [g + w - 0.01, g + w + 0.03] : [-g - w - 0.03, -g - w + 0.01]; }, 1.125, 8, 2), edge, 0, 0, 0, 1);
      }
      add(body, wrapGeo(`${st}Stand`, { y0: 6.1, y1: 6.7, gap: () => 0.62, k: () => 1.1, ny: 2, nu: 30 }), solid || c1, 0, 0.16, 0, 1.04, 1, 1.06); // 뒷목 깃
      for (let y = 5.0; y > hem + 0.3; y -= 1.05) { // 단추 (입은 사람 오른쪽 앞섶) · 반대쪽 단춧구멍 자리
        const v = (y - hem) / (6.36 - hem), g = G(v), p = torsoPoint(-(g + 0.05), y, k(v) + 0.03);
        add(body, sph(8, 6), check ? '#e9e6dd' : shade(c2, -0.15), p.x, p.y, p.z, 0.15, 0.15, 0.08);
      }
      // 가슴 주머니: 자켓은 입은 사람 왼쪽 하나 · 체크셔츠는 양쪽 (같은 체크 + 덮개 선)
      for (const sx of check ? [-1, 1] : [1]) {
        const v = (4.1 - hem) / (6.36 - hem), kk = k(v) + 0.014;
        add(body, torsoPatch(`${st}Pocket${sx}`, 3.55, 4.55, () => (sx > 0 ? [0.6, 0.98] : [-0.98, -0.6]), kk, 4, 4), solid || shade(c1, -0.04), 0, 0, 0, 1);
        add(body, torsoPatch(`${st}Flap${sx}`, 4.4, 4.62, () => (sx > 0 ? [0.59, 0.99] : [-0.99, -0.59]), kk + 0.01, 1, 4), check ? c1 : shade(c2, -0.06), 0, 0, 0, 1);
      }
    } else if (st === 'tailored' || st === 'suitjacket' || st === 'jacket') {
      // 테일러드(여: 허리 라인 · 단추 1 · 엉덩이 덮는 기장) · 정장(남: 일자 · 단추 2) · 갈색 재킷(단추 2 · 짧은 기장)
      //  노치드 라펠: V로 벌어진 앞섶 위로 접힌 깃(라펠) + 그 위 칼라, 사이에 V 홈 · 양쪽 플랩 주머니
      const women = st === 'tailored', hem = women ? -1.25 : st === 'suitjacket' ? -1.05 : -0.2, btn = women ? [2.5] : st === 'suitjacket' ? [1.25, 2.55] : [1.7, 3.2];
      const vTop = btn[btn.length - 1] + 0.25, open = (y) => (y < vTop ? 0.035 : mix(0.035, 0.5, ((y - vTop) / (6.36 - vTop)) ** 1.1));
      const yOf = (v) => hem + (6.36 - hem) * v;
      const waist = (v) => { const y = yOf(v); return women ? 1.08 - 0.06 * Math.exp(-(((y - 2.3) / 1.1) ** 2)) + 0.05 * sstep(1.2, -1.0, y) : 1.07; };
      shell(st, { y0: hem, y1: 6.36, gap: (v) => open(yOf(v)), k: waist, ny: 24 });
      // 라펠 (깃 · 접혀 젖혀진 앞판) + 칼라 · 노치 (라펠 윗끝과 칼라 사이 V 홈)
      const lapel = shade(c1, 0.05);
      for (const sx of [-1, 1]) {
        add(body, torsoPatch(`lapel_${st}${sx}`, vTop, 5.55, (v) => { const a = open(mix(vTop, 5.55, v)), w = mix(0.04, 0.3, v ** 0.8); return sx > 0 ? [a, a + w] : [-a - w, -a]; }, 1.095, 14, 4), lapel, 0, 0, 0, 1);
        add(body, torsoPatch(`collar_${st}${sx}`, 5.72, 6.38, (v) => { const a = open(mix(5.72, 6.38, v)), w = mix(0.26, 0.42, v); return sx > 0 ? [a - 0.02, a + w] : [-a - w, -a + 0.02]; }, 1.1, 6, 4), lapel, 0, 0, 0, 1);
        // 플랩 주머니
        add(body, torsoPatch(`flap_${st}${sx}`, women ? 0.35 : 0.2, women ? 0.62 : 0.47, () => (sx > 0 ? [0.45, 0.95] : [-0.95, -0.45]), waist(0.25) + 0.02, 2, 4), shade(c1, -0.05), 0, 0, 0, 1);
      }
      if (st === 'jacket') add(body, torsoPatch('jacketPlacket', 0.3, vTop, () => [-0.04, 0.04], 1.1, 6, 2), c2, 0, 0, 0, 1);
      for (const y of btn) { const p = torsoPoint(0.06, y, 1.11); add(body, sph(8, 6), st === 'jacket' ? '#6b4f2e' : shade(c1, 0.2), p.x, p.y, p.z, 0.22, 0.22, 0.1); }
    } else if (st === 'bomber') {
      // 무스탕 칼라 봄버: 앞을 연 짧은 껍질 (엉덩이 위) · 목을 두른 두툼한 양털 칼라 (어깨로 젖혀짐) · 지퍼 테두리 스티치 · 플랩 포켓 · 검정 골지 밑단은 그림 (PNG)
      //  closed (브라운 무스탕): 지퍼를 끝까지 잠가 앞섶이 지퍼 폭만 · 칼라도 목 앞까지 감쌈 · 더 풍성하게
      const hem = BOMBER_HEM, yOf = (v) => mix(hem, 6.36, v), k = (v) => 1.13 + 0.03 * (1 - v) - 0.05 * sstep(0.9, 1, v), G = it.closed ? BOMBER_CLOSED_GAP : BOMBER_GAP, key = it.closed ? 'bomberClosed' : 'bomber';
      const opt = { y0: hem, y1: 6.36, gap: (v) => G(yOf(v)), k, ny: 26, nu: 72 }, mat = it.png ? pngMat(it.png, c1) : c1;
      add(body, it.png ? paintGeoOpen(key, wrapGeo(key, opt)) : wrapGeo(key, opt), mat, 0, 0, 0, 1);
      add(body, wrapGeo(`${key}In`, { ...opt, k: (v) => k(v) - 0.006 }), hairInside(c1), 0, 0, 0, 1);
      // 양털 칼라: 목둘레에 두툼하게 선 띠 (뒤는 높게 · 앞은 앞섶 따라 내려감) · 그림의 칼라 자리 (위쪽 크림 양털) 를 같이 씀
      const col = it.closed ? { y0: 5.35, y1: (a) => 6.65 + 0.3 * Math.cos(a / 2) ** 2, gap: () => 0.07, k: (v) => 1.26 - 0.08 * v, ny: 8, nu: 56 } : { y0: 5.55, y1: (a) => 6.55 + 0.35 * Math.cos(a / 2) ** 2, gap: () => 0.24, k: (v) => 1.22 - 0.08 * v, ny: 8, nu: 56 };
      add(body, it.png ? paintGeoOpen(`${key}Collar`, wrapGeo(`${key}Collar`, col)) : wrapGeo(`${key}Collar`, col), it.png ? mat : it.colors[2] || '#e8dcc4', 0, 0, 0, 1);
      add(body, wrapGeo(`${key}CollarIn`, { ...col, k: (v) => col.k(v) - 0.01 }), hairInside(it.colors[2] || '#e8dcc4'), 0, 0, 0, 1);
    } else if (st === 'cardigan') {
      // 니트 가디건: 앞을 연 껍질 (아래는 좁게 · 가슴 위로 V) · 엉덩이 위 기장 · 니트 짜임 · 체크 · 골지 단 · 단추는 그림 · 뒷목 골지 깃만 입체
      const hem = OUTER_HEM.cardigan, K = 1.115, yOf = (v) => mix(hem, 6.36, v), k = (v) => K + 0.025 * (1 - v) - 0.04 * sstep(0.9, 1, v);
      const opt = { y0: hem, y1: 6.36, gap: (v) => CARDIGAN_GAP(yOf(v)), k, ny: 26, nu: 72 };
      const mat = it.paint && GARMENT_PAINTERS[it.paint] ? garmentMat(it, (y) => bodyR(y) * K, { gap: CARDIGAN_GAP, hem }) : c1;
      add(body, it.paint ? paintGeoOpen('cardigan', wrapGeo('cardigan', opt)) : wrapGeo('cardigan', opt), mat, 0, 0, 0, 1);
      add(body, wrapGeo('cardiganIn', { ...opt, k: (v) => k(v) - 0.006 }), hairInside(c1), 0, 0, 0, 1);
      add(body, wrapGeo('cardiganNeck', { y0: 6.1, y1: 6.58, gap: () => 0.56, k: () => 1.075, ny: 2, nu: 40 }), knitTileMat(it.colors[1] || c1, [12, 2]), 0, 0, 0, 1);
    } else if (st === 'raincoat') {
      // 노란 우비: 앞을 닫은 A라인 긴 껍질 (무릎 위 · 아래로 퍼짐) · 등에 접힌 넉넉한 후드
      //  그림 PNG (frame raincoat): 똑딱단추 · 덮개 주머니 · 비닐 광택 · 주름 · 등 절개선 · 밑단 박음질 · 소매 (아래 띠)
      const hem = OUTER_HEM.raincoat, yOf = (v) => mix(hem, 6.36, v), k = (v) => RAIN_K(yOf(v)) - 0.05 * sstep(5.8, 6.36, yOf(v));
      const opt = { y0: hem, y1: 6.36, k, ny: 30, nu: 72 }, mat = it.png ? pngMat(it.png, c1) : c1;
      add(body, it.png ? paintGeo('raincoat', wrapGeo('raincoat', opt), 0, ...RAIN_PNG_Y) : wrapGeo('raincoat', opt), mat, 0, 0, 0, 1);
      add(body, wrapGeo('raincoatIn', { ...opt, k: (v) => k(v) - 0.008 }), hairInside(c1), 0, 0, 0, 1);
      hood(1.12, c1);
    } else if (st === 'ssafyhood') {
      // 싸피 집업 후드: 지퍼 잠금 · 하늘색 후드끈 2줄(끝 은색 팁) · 왼쪽 가슴 싸피 로고 · 밑단 · 후드
      shell('ssafyhood', { y0: -0.55, y1: 6.36, k: (v) => 1.06 + 0.015 * (1 - v), ny: 16 });
      band('ssafyHem', -0.65, -0.15, 1.08, shade(c1, new THREE.Color(c1).getHSL({}).l < 0.3 ? 0.05 : -0.06));
      zip(-0.6, 6.3, 1.085); hood(1.05, c1);
      for (const sx of [-1, 1]) {
        const a = sx * 0.17;
        add(body, torsoPatch(`scord${sx}`, 3.7, 6.2, () => [a - 0.03, a + 0.03], 1.1), c2, 0, 0, 0, 1);
        const p = torsoPoint(a, 3.62, 1.105); add(body, cyl(1, 1, 8), '#c9ced4', p.x, p.y, p.z, 0.09, 0.32, 0.09);
      }
      add(body, torsoPatch('ssafyLogo', 4.25, 5.35, () => [0.34, 0.86], 1.09, 6, 8), logoMat(), 0, 0, 0, 1); // 입은 사람 왼쪽 가슴 (정면 +z 를 보므로 +x · 앞에서 보면 오른쪽)
    }
  }

  // 아우터 소매: 위팔 · 아래팔 소매를 윗옷 소매보다 굵게 (패딩은 퀼팅 칸 · 오버핏은 더 굵게)
  buildOuterSleeve(j, elbow, it) {
    const add = this.add, c1 = it.colors[0], st = it.style;
    const k = { bomber: 1.22, cardigan: 1.14, ziphalf: 1.07, puffer: 1.32, zipopen: 1.2, zipcrop: 1.06, tailored: 1.1, suitjacket: 1.1, jacket: 1.1, ssafyhood: 1.12, shirtjacket: 1.2, zipover: 1.26, flannel: 1.2, raincoat: 1.24 }[st] || 1.1;
    // 블랙 오버핏 후드집업은 소매가 손등까지 덮음 (아래팔 소매를 길게)
    const ky = st === 'zipover' ? 1.13 : 1, mat = it.png ? pngMat(it.png, c1) : patternMat(it, 'sleeve') || c1;
    const up = sleeveGeo(`up${k}${st === 'puffer'}`, SLEEVE_UP, k, st === 'puffer' ? 2 : 0), fore = sleeveGeo(`fore${k}${st === 'puffer'}`, SLEEVE_FORE, k, st === 'puffer' ? 2 : 0, ky);
    // 그림 PNG 아우터 (봄버): 소매는 그림 아래 띠 (왼팔 왼쪽 절반 · 오른팔 오른쪽 절반 · 위팔 위 · 아래팔 아래)
    const u0 = j === this.joints.armL ? 0 : 0.5;
    add(j, it.png ? stripGeo(`oUp${st}${u0}`, up, u0, u0 + 0.5, 0.07, 0.14) : up, mat, 0, 0, 0, 1);
    add(elbow, sph(12, 8), c1, 0, 0, 0, 0.7 * k);
    add(elbow, it.png ? stripGeo(`oFore${st}${u0}`, fore, u0, u0 + 0.5, 0, 0.07) : fore, mat, 0, 0, 0, 1);
    // 소맷부리 (시보리 · 패딩은 어두운 띠 · 셔츠형은 단추 커프스 · 봄버는 검정 골지)
    if (st === 'bomber') add(elbow, cyl(1, 1, 14), ribMat(it.colors[1] || '#2a2a2a'), 0, SLEEVE_FORE[0][1] * ky + 0.2, 0, 0.7 * k, 0.44, 0.7 * k);
    else if (st === 'ziphalf') add(elbow, cyl(1, 1, 14), ribStripeMat(it.colors, true), 0, SLEEVE_FORE[0][1] * ky + 0.16, 0, 0.68 * k, 0.42, 0.68 * k); // 줄무늬 골지 소맷단
    else if (st !== 'tailored' && st !== 'suitjacket' && st !== 'jacket') add(elbow, cyl(1, 1, 14), st === 'flannel' ? c1 : shade(c1, st === 'zipover' ? 0.05 : -0.07), 0, SLEEVE_FORE[0][1] * ky + 0.12, 0, (st === 'zipover' ? 0.74 : 0.66) * k, 0.32, (st === 'zipover' ? 0.74 : 0.66) * k);
  }

  // 얼굴 (성형외과에서 바꿈)
  buildFace(head, hc, look) {
    const add = this.add, eyeM = '#2b1d14';
    // 눈동자와 반사광을 한 묶음으로 → 깜빡일 때 묶음째 세로로 접혀서 반사광도 같이 감김
    const dot = (sx, big = false) => {
      const g = new THREE.Group(); g.position.set(sx * 1.7 * this.s, (hc + 0.35) * this.s, 4.5 * this.s); head.add(g);
      add(g, sph(16, 12), eyeM, 0, 0, 0, big ? 0.95 : 0.72, big ? 1.1 : 0.98, 0.42);
      add(g, sph(16, 12), basic({ color: '#ffffff' }), 0.25, 0.45, 0.38, big ? 0.32 : 0.24);
      if (big) add(g, sph(16, 12), basic({ color: '#ffffff' }), -0.25, -0.3, 0.4, 0.14);
      this.eyes.push(g);
    };
    const arc = (sx) => add(head, torus(Math.PI, 0.28), eyeM, sx * 1.7, hc + 0.2, 4.6, 0.75, 0.75, 0.75);
    switch (look.eyes) {
      case 'round': case 'sparkle': case 'lash': case 'heart': case 'acorn': case 'acornGreen': case 'doe': case 'sage': case 'glance': case 'mongle': case 'sleepyBlue': case 'cherryStar': dot(-1, true); dot(1, true); break;
      case 'smile': case 'beam': case 'grin': arc(-1); arc(1); break;
      case 'calm': case 'dreamy': for (const sx of [-1, 1]) arc(sx).rotation.z = Math.PI; break; // 감은 눈 ︶
      case 'sleepy': case 'cool': case 'drowsy': case 'smug': case 'sassy': case 'cozyHalfmoon': for (const sx of [-1, 1]) add(head, sph(16, 12), eyeM, sx * 1.7, hc + 0.2, 4.55, 0.85, 0.28, 0.4); break;
      case 'wink': dot(-1); arc(1); break;
      default: dot(-1); dot(1);
    }
    switch (look.mouth) {
      case 'cat': case 'wavy': case 'nyang': for (const sx of [-0.42, 0.42]) add(head, torus(Math.PI, 0.3), '#8a3b2b', sx, hc - 1.45, 4.62, 0.42, 0.42, 0.42).rotation.z = Math.PI; break;
      case 'open': case 'laugh': add(head, halfSph(), '#8a3b2b', 0, hc - 1.3, 4.5, 0.75, 0.6, 0.4).rotation.x = Math.PI; add(head, sph(14, 10), '#ff8fa3', 0, hc - 1.75, 4.62, 0.4, 0.2, 0.2); break;
      case 'none': break;
      case 'smile': {
        // NPC 미소: 코 아래 살짝 띄운 얇은 U자 한 줄 · 얼굴 곡면을 따라 아래쪽을 뒤로 눕혀 묻히거나 뜨지 않게 · 끝은 둥글게
        const g = new THREE.Group(), R = 0.36, w = 0.19; g.position.set(0, (hc - 1.42) * this.s, 4.75 * this.s); g.rotation.x = 0.32; head.add(g);
        add(g, torus(Math.PI, w), '#3b2a20', 0, 0, 0, R, R, R * 0.7).rotation.z = Math.PI;
        for (const sx of [-1, 1]) add(g, sph(10, 8), '#3b2a20', sx * R, 0, 0, R * w, R * w, R * w * 0.7);
        break;
      }
      default: add(head, sph(14, 10), '#8a3b2b', 0, hc - 1.65, 4.55, 0.55, 0.24, 0.2);
    }
    const browCol = look.type === 'human' ? (look.hair || '#6b4226') : '#6b4f2e';
    if (look.brows === 'round' || look.brows === 'thick') {
      const t = look.brows === 'thick';
      for (const sx of [-1, 1]) { const b = add(head, sph(14, 10), browCol, sx * 1.75, hc + 1.75, 4.35, t ? 0.75 : 0.55, t ? 0.26 : 0.17, 0.2); b.rotation.z = -sx * 0.12; }
    } else if (look.brows === 'arch') { // 갈매기: 안쪽은 올라가고 바깥쪽은 내려가는 두 토막
      for (const sx of [-1, 1]) for (const [dx, rot] of [[-0.3, 0.4], [0.3, -0.4]]) add(head, sph(12, 8), browCol, sx * (1.75 + dx), hc + 1.72, 4.35, 0.38, 0.15, 0.2).rotation.z = sx * rot;
    } else if (look.brows === 'straight') {
      for (const sx of [-1, 1]) add(head, sph(14, 10), browCol, sx * 1.75, hc + 1.75, 4.35, 0.75, 0.18, 0.2);
    } else if (look.brows === 'heart') {
      for (const sx of [-1, 1]) add(head, sph(12, 8), '#ff7d93', sx * 1.75, hc + 1.75, 4.35, 0.32, 0.28, 0.2);
    } else if (look.brows === 'mongle') { // 동글: 눈보다 안쪽 · 가늘고 바깥이 올라간 검은 토막
      for (const sx of [-1, 1]) add(head, sph(12, 8), '#1d1715', sx * 1.5, hc + 1.8, 4.4, 0.45, 0.1, 0.15).rotation.z = sx * 0.4;
    }
    if (look.cheek === 'freckles') {
      for (const sx of [-1, 1]) for (const [dx, dy] of [[0, 0], [0.5, 0.25], [0.45, -0.3]]) add(head, sph(10, 8), '#c98a5a', sx * (2.6 + dx), hc - 0.8 + dy, 4.05, 0.13);
    } else if (look.cheek === 'heart' || look.cheek === 'star') {
      for (const sx of [-1, 1]) add(head, sph(14, 10), look.cheek === 'heart' ? '#ff7d93' : '#ffc94a', sx * 2.9, hc - 1.0, 3.85, 0.42, 0.38, 0.3);
    } else if (look.cheek === 'whisker') {
      for (const sx of [-1, 1]) for (const i of [-1, 0, 1]) add(head, sph(8, 6), '#5a3a2a', sx * 3.0, hc - 1.0 + i * 0.28, 3.95, 0.7, 0.05, 0.05).rotation.z = sx * i * 0.18;
    } else if (look.cheek !== 'none') {
      for (const sx of [-1, 1]) add(head, sph(16, 12), blushM(), sx * 2.95, hc - 1.1, 3.7, 0.8, 0.45, 0.35);
      if (look.cheek === 'peach') for (const sx of [-1, 1]) add(head, sph(10, 8), '#ffffff', sx * 3.3, hc - 0.85, 3.8, 0.13, 0.11, 0.1); // 복숭아 볼 윤기 점
    }
  }

  // 사람 얼굴: 머리 앞쪽 곡면에 그림을 입힘 · 깜빡일 때는 감은 눈 그림으로 바꿈
  buildFacePaint(head, hc, look) {
    const [rx, ry, rz] = PROP.human.head3, k = 1.004;
    this.faceOpen = faceMat(look, false);
    this.faceClosed = faceMat(look, true);
    this.face = this.add(head, faceGeo(), this.faceOpen, 0, hc, 0, rx * k, ry * k, rz * k);
  }

  // 머리띠 (머리 관절 기준): 모자와 달리 머리카락을 누르지 않고 그 겉면 위에 얹음 · 앞머리 뒤 · 정수리 앞을 지나 양 귀 위까지
  //  머리 모양마다 머리 · 머리카락 꼭짓점에서 띠가 지나는 방향의 가장 바깥 반지름을 재서 바로 그 위에 둠 (머리카락에 묻히거나 떠 보이지 않게)
  buildHeadband(head, hc, look, it) {
    const human = look.type === 'human', st = HAIR[look.hairStyle] ? look.hairStyle : 'short', key = human ? st : 'animal';
    const geo = (GC[`headband_${key}`] ||= (() => {
      const dirs = [], lens = [], v = new THREE.Vector3();
      const take = (g, [sx, sy, sz]) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { v.set(p.getX(i) * sx, p.getY(i) * sy, p.getZ(i) * sz); lens.push(v.length()); dirs.push(v.clone().normalize()); } };
      take(human ? headGeo() : sph(32, 24), this.P.head3);
      if (human) take(GC[`hair_${st}`] ||= hairGeometry(HAIR[st]), [1, 1, 1]);
      const N = 36, T0 = 1.38, HW = 0.19, TILT = 0.5, COS = Math.cos(0.16);
      const dir = (t, d) => new THREE.Vector3(Math.sin(t), Math.cos(t) * Math.cos(TILT + d), Math.cos(t) * Math.sin(TILT + d));
      const reach = (d) => { let r = 0; for (let i = 0; i < dirs.length; i++) if (lens[i] > r && dirs[i].dot(d) > COS) r = lens[i]; return r; };
      // 띠 앞 · 뒤 가장자리마다 따로 재서 머리 굴곡을 따라감 · 둘레 방향 이웃 중 가장 바깥으로 (삐친 머리카락이 띠를 뚫지 않게)
      const at = (i) => { const t = mix(-T0, T0, i / N), e = (Math.abs(t) / T0) ** 3; return { t, e, hw: HW * (1 - 0.12 * e) }; };
      const raw = [-1, 1].map((sd) => Array.from({ length: N + 1 }, (_, i) => { const { t, hw } = at(i); return Math.max(reach(dir(t, sd * hw)), reach(dir(t, sd * hw * 0.4))); }));
      const D = raw.map((row) => row.map((r, i) => Math.max(row[i - 1] ?? r, r, row[i + 1] ?? r)));
      const R = D.map((row, s) => row.map((r, i) => Math.max(r, D[1 - s][i] - 0.12))); // 앞뒤 가장자리 차이를 줄여 띠가 비틀리지 않게
      const pos = [], idx = [];
      for (let i = 0; i <= N; i++) {
        // 양 끝(귀 위)으로 갈수록 머리에 붙고 조금 가늘어짐 (앞에서 볼 때 머리 밖으로 헤드폰처럼 뜨지 않게)
        const { t, e, hw } = at(i), lift = 1 - 0.7 * e, [rb, rf] = [R[0][i], R[1][i]];
        for (const [d, r, off] of [[-hw, rb, 0.25 * lift], [hw, rf, 0.25 * lift], [hw, rf, 0.05 * lift - 0.03 * e], [-hw, rb, 0.05 * lift - 0.03 * e]]) { const q = dir(t, d).multiplyScalar(r + off); pos.push(q.x, q.y, q.z); }
      }
      for (let i = 0; i < N; i++) for (let e = 0; e < 4; e++) { const a = i * 4 + e, b = i * 4 + ((e + 1) % 4); idx.push(a, a + 4, b, b, a + 4, b + 4); }
      for (const c of [0, N * 4]) idx.push(c, c + 1, c + 2, c, c + 2, c + 3);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return g;
    })());
    this.add(head, geo, it.colors[0], 0, hc, 0, 1);
  }

  // 사람 머리 모양 (미용실): 머리를 덮는 한 덩어리 + 모양별 장식
  buildHair(head, hc, look) {
    const st = HAIR[look.hairStyle] ? look.hairStyle : 'short', h = look.hair || '#6b4226', add = this.add;
    // 머리를 덮는 모자를 쓰면 위로 솟는 머리 장식(양쪽 번 · 곱슬 윗머리 · 단발 핀)은 모자 속에 넣음
    const hatItem = wear('hat', look.hat, look), hatStyle = hatItem?.style, covered = COVER_HATS.has(hatStyle), fit = HAT_FIT[hatStyle], pose = hatWearingPose(hatItem);
    // 모자를 쓰면 모자 속(아랫선 위) 머리카락을 모자 안쪽으로 눌러 넣은 '모자용 머리' (모자 모양 × 머리 모양마다 한 번 만들어 씀 · uv 그대로라 칠한 머리도 같이)
    const geo = fit ? hatHair(`${st}_${hatStyle}`, (GC[`hair_${st}`] ||= hairGeometry(HAIR[st])), fit, pose) : (GC[`hair_${st}`] ||= hairGeometry(HAIR[st]));
    const shell = add(head, geo, st in STRANDS ? strandMat(h, st) : h, 0, hc, 0, 1); shell.userData.hairPaint = true;
    add(head, geo, hairInside(h), 0, hc, 0, 1);
    // 미용실 거래소 헤어 작품(hairPrint): 머리 겉면 그림 = 그 디자인 버전의 미리보기 PNG (미용실 헤어를 입어 보는 중이면 안 씌움)
    const hairPrint = !look.drawnHair && (!look.hairItem || look.hairItem === 'none') && look.hairPrintStyle === st && DRAWN_HAIR_ID.test(look.hairPrint || '')
      ? `${import.meta.env?.VITE_API_BASE || ''}/api/v1/appearance/design-versions/${look.hairPrint}/preview` : null;
    const surfaceSource = look.drawnHairCanvas || look.drawnHairSurfaceArt || (look.drawnHairMode === 'surface' && DRAWN_HAIR_ID.test(look.drawnHair || '')
      ? `${import.meta.env?.VITE_API_BASE || ''}/api/v1/appearance/drawn-hair/${look.drawnHair}.png` : hairPrint);
    if (surfaceSource?.getContext) {
      const texture = new THREE.CanvasTexture(surfaceSource); texture.colorSpace = THREE.SRGBColorSpace;
      shell.material = charMat({ map: texture }); shell.userData.hairPaintTexture = texture;
    } else if (typeof surfaceSource === 'string') {
      new THREE.TextureLoader().load(surfaceSource, (texture) => { texture.colorSpace = THREE.SRGBColorSpace; shell.material = charMat({ map: texture }); });
    }
    const drawnSource = typeof look.drawnHairArt === 'string' && look.drawnHairArt.startsWith('data:image/png;base64,') ? look.drawnHairArt
      : look.drawnHairMode !== 'surface' && DRAWN_HAIR_ID.test(look.drawnHair || '') ? `${import.meta.env?.VITE_API_BASE || ''}/api/v1/appearance/drawn-hair/${look.drawnHair}.png` : null;
    if (drawnSource) {
      const custom = add(head, fit ? hatHair(`drawn_${hatStyle}`, drawnHairGeo(), fit, pose) : drawnHairGeo(), h, 0, hc, 0, 1); custom.visible = false; custom.userData.drawnHair = true;
      drawnHairMaterial(drawnSource).then((material) => { if (material) { custom.material = material; custom.visible = true; } });
    }
    const [rx, , rz] = PROP.human.head3;
    if (st === 'bob' && !covered) {
      const pin = new THREE.Group(); pin.position.set(3.25 * this.s, (hc + 4.1) * this.s, 4.35 * this.s); pin.rotation.set(-0.75, 0.6, 0.55); head.add(pin); // 가르마 옆 머리카락 위
      add(pin, cyl(1, 1, 8), look.ribbon || '#ff8fa3', 0, 0, 0, 0.17, 1.5, 0.17);
      add(pin, cyl(1, 1, 8), '#ffffff', 0.34, 0, 0, 0.17, 1.5, 0.17);
    } else if (st === 'long') {
      add(head, hairCurtain(), h, 0, hc, 0, 1);
      add(head, hairCurtain(), hairInside(h), 0, hc, 0, 1);
    } else if (CURTAINS[st]) {
      // 웨이브 · 롱 스트레이트: 뒷머리 장막을 스타일마다 길이 · 물결 · 볼륨만 다르게
      add(head, hairCurtain(CURTAINS[st]), hairStrandMat(h, STRANDS[st]), 0, hc, 0, 1);
      add(head, hairCurtain(CURTAINS[st]), hairInside(h), 0, hc, 0, 1);
    } else if (st === 'ponytail') {
      // 뒤통수에서 묶은 자리(곱창 밴드)부터 굵기가 이어지는 꼬리가 아래로 흘러 끝이 살짝 안으로 말림
      const tie = new THREE.Group(); tie.position.set(0, (hc + 0.9) * this.s, -(rz + 0.45) * this.s); head.add(tie);
      add(tie, taperTube('pony', [[0, 0.1, 0.3], [0, -0.5, -1.2], [0, -2.6, -2.0], [0, -4.9, -1.5], [0, -6.3, -0.6]], [0.95, 1.45, 1.35, 0.95, 0.4]), h, 0, 0, 0, 1);
      add(tie, torus(Math.PI * 2, 0.42), look.ribbon || '#ff8fa3', 0, -0.5, -1.15, 1.3, 1.3, 1.3).rotation.x = 2.28; // 꼬리를 두르는 밴드
    } else if (st === 'buns') {
      if (!covered) for (const sx of [-1, 1]) add(head, sph(16, 12), h, sx * 4.0, hc + 5.0, -0.9, 2.3);
    } else if (st === 'rollcurl') {
      // 롤 컬 (a: 정면 기준 둘레 각도 · y: 머리 중심 기준 높이): 머리 겉면에 붙여 둥글게 말린 가로 롤을 둘레 방향으로 눕힘
      //  얼굴 양옆은 관자놀이부터 턱선까지 셋이 바깥으로 부풀어 쌓이고, 뒤는 양옆을 타고 내려와 아랫단을 둘러 U자로 이어짐
      const roll = (a, y, k) => {
        const f = Math.sqrt(Math.max(0.3, 1 - (y / 6.8) ** 2));
        add(head, sph(20, 14), curlStrandMat(h), Math.sin(a) * (5.9 * f + 0.95 * k), hc + y, Math.cos(a) * (5.6 * f + 0.95 * k) - 0.3, 1.3 * k, 1.1 * k, 1.55 * k).rotation.y = a + Math.PI / 2;
      };
      for (const sx of [-1, 1]) {
        [[1.45, 1.9, 1.22], [1.5, -0.05, 1.2], [1.6, -2.0, 1.1]].forEach(([a, y, k]) => roll(sx * a, y, k)); // 얼굴 옆
        [[2.05, 1.4, 1.12], [2.05, -0.55, 1.12], [2.1, -2.45, 1.05]].forEach(([a, y, k]) => roll(sx * a, y, k)); // 뒤 양옆 기둥
        [[2.5, -3.2, 1.0], [2.85, -3.45, 0.98]].forEach(([a, y, k]) => roll(sx * a, y, k)); // 아랫단
      }
      roll(Math.PI, -3.55, 0.98);
    } else if (st === 'bubble') {
      // 버블 브레이드: 귀 뒤 아래에서 묶어 동그란 마디 셋이 고무줄로 이어지고, 끝은 붓끝처럼 넓게 퍼진 술
      const band = shade(h, -0.14), strands = hairStrandMat(h); // 마디마다 결이 위아래 고무줄로 모임
      for (const sx of [-1, 1]) {
        // 귀 뒤 옆머리 속에서 묶은 자리까지 모여 내려오는 머리다발 (옆머리와 땋은 머리 사이가 끊겨 보이지 않게)
        //  귀 뒤 (정면 기준 둘레 1.95 라디안) 머리 겉면을 따라 옆머리 끝 위에서 시작해 묶은 자리로
        add(head, taperTube(`bubbleRoot${sx}`, [[sx * 5.15, hc + 1.0, -2.05], [sx * 5.45, hc - 0.7, -2.15], [sx * 5.4, hc - 2.1, -2.05]], [1.25, 1.3, 1.2], 16, 16, true), strands, 0, 0, 0, 1);
        const braid = new THREE.Group(); braid.position.set(sx * 5.35 * this.s, (hc - 2.35) * this.s, -2.0 * this.s); braid.rotation.z = sx * 0.12; head.add(braid);
        add(braid, sph(20, 14), strands, 0, 0, 0, 1.25, 1.3, 1.2); // 묶은 자리
        for (let i = 0; i < 3; i++) {
          const y = -2.0 - i * 1.95, k = 1 - i * 0.08;
          add(braid, cyl(1, 1, 10), band, 0, y + 1.05, 0.12 * i, 0.5 * k, 0.32, 0.5 * k); // 마디 사이 고무줄
          add(braid, sph(20, 14), strands, 0, y, 0.14 * i, 1.15 * k, 1.0 * k, 1.1 * k);
        }
        add(braid, cyl(1, 1, 10), band, 0, -7.0, 0.42, 0.42, 0.32, 0.42);
        add(braid, cone(14), strands, 0, -8.0, 0.45, 1.05, 1.7, 0.9); // 술: 아래로 갈수록 퍼짐
        add(braid, sph(14, 8), strands, 0, -8.85, 0.45, 1.05, 0.28, 0.9); // 술 끝을 둥글게
      }
    } else if (st === 'twintail') {
      // 일자뱅 양갈래: 귀보다 높은 머리 양옆에서 묶어(끈은 머리색 매듭 속) 바깥 위로 뻗었다가 아래로 떨어지는 짧은 다발 · 끝은 셋으로 갈라져 뾰족
      //  물고기 모자 (머리 전체를 감싸는 탈) 를 쓰면 양갈래는 모자 속으로 (그리지 않음)
      const strands = hairStrandMat(h);
      if (!FULL_HOODS.has(hatStyle)) for (const sx of [-1, 1]) {
        add(head, sph(18, 12), strands, sx * 5.0, hc + 3.0, -0.8, 1.35, 1.3, 1.3); // 묶은 자리 (머리 겉면에서 살짝 솟은 매듭)
        [[0, 0, 1.0], [-0.6, -0.4, 0.8], [0.55, 0.45, 0.76]].forEach(([dx, dz, k], i) => add(head, taperTube(`twintail${sx}_${i}`, [
          [sx * 5.3, hc + 3.1, -0.8], [sx * 7.4, hc + 4.0, -0.9 + dz * 0.3], [sx * 9.2, hc + 3.0, -1.0 + dz * 0.6],
          [sx * (9.8 + dx * 0.4), hc + 0.4, -1.0 + dz], [sx * (9.6 + dx), hc - 2.4 - k * 0.8, -0.9 + dz * 1.4],
        ], [1.3 * k, 1.6 * k, 1.5 * k, 1.05 * k, 0.08], 24, 12, true), strands, 0, 0, 0, 1));
      }
    } else if (st === 'braidtwin') {
      // 땋은 양갈래: 버블 양갈래와 같은 귀 뒤 낮은 자리에서 묶어(끈은 머리색) 세 가닥 땋기가 어깨 앞을 지나 허리까지 · 끝은 풀린 붓 모양
      //  땋은 마디 = 비스듬히 누운 타원이 좌우로 번갈아 기울어 겹침 · 마디 사이는 어두운 심지가 메움
      //  얼굴 옆: 귀 앞 관자놀이에서 얼굴선을 따라 턱 아래까지 내려와 끝이 안으로 말리는 긴 옆머리
      const strands = hairStrandMat(h), deep = shade(h, -0.16), down = new THREE.Vector3(0, -1, 0);
      const BRAID = [[5.35, -2.35, -2.0], [5.3, -4.3, -0.6], [4.7, -6.0, 1.4], [4.3, -8.5, 2.6], [4.15, -10.6, 2.75], [4.05, -11.8, 2.65]];
      for (const sx of [-1, 1]) {
        add(head, taperTube(`bubbleRoot${sx}`, [[sx * 5.15, hc + 1.0, -2.05], [sx * 5.45, hc - 0.7, -2.15], [sx * 5.4, hc - 2.1, -2.05]], [1.25, 1.3, 1.2], 16, 16, true), strands, 0, 0, 0, 1);
        add(head, sph(20, 14), strands, sx * 5.35, hc - 2.35, -2.0, 1.25, 1.3, 1.2); // 묶은 자리
        const pts = BRAID.map(([x, y, z]) => [sx * x, hc + y, z]), curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
        add(head, taperTube(`braidCore${sx}`, pts, [1.2, 1.15, 1.05, 0.95, 0.85, 0.75], 40, 10), deep, 0, 0, 0, 1);
        // 뒤통수 머리가 양쪽으로 나뉘어 묶은 자리로 모임
        add(head, taperTube(`braidBack${sx}`, [[sx * 0.9, hc - 3.3, -4.9], [sx * 2.6, hc - 4.4, -4.5], [sx * 4.4, hc - 3.6, -3.4], [sx * 5.25, hc - 2.6, -2.3]], [1.1, 1.2, 1.2, 1.15], 20, 14, true), strands, 0, 0, 0, 1);
        const at = (t) => { const g = new THREE.Group(); g.position.copy(curve.getPointAt(t)).multiplyScalar(this.s); g.quaternion.setFromUnitVectors(down, curve.getTangentAt(t)); head.add(g); return g; };
        for (let i = 0, n = 13; i < n; i++) {
          const t = (i + 0.5) / n, k = 1.5 * (1 - 0.25 * t), lr = i % 2 ? 1 : -1;
          add(at(t), sph(16, 10), strands, lr * 0.35 * k, 0, 0, 1.0 * k, 0.8 * k, 0.85 * k).rotation.z = lr * 0.6;
        }
        const tip = at(1);
        add(tip, sph(14, 10), strands, 0, 0.1, 0, 0.9, 0.7, 0.85); // 끝 묶은 자리
        add(tip, cone(14), strands, 0, -1.0, 0, 1.15, 1.7, 1.0); // 붓 끝: 아래로 갈수록 퍼짐
        add(tip, sph(14, 8), strands, 0, -1.85, 0, 1.15, 0.3, 1.0);
        add(head, taperTube(`braidLock${sx}`, [[sx * 5.1, hc + 1.6, 2.5], [sx * 5.75, hc - 1.4, 2.2], [sx * 5.5, hc - 4.4, 2.1], [sx * 4.9, hc - 6.3, 2.5], [sx * 4.3, hc - 6.7, 3.0]],
          [0.85, 0.95, 0.85, 0.6, 0.18], 24, 10, true), strands, 0, 0, 0, 1);
      }
    } else if (st === 'curly') {
      // 곱슬 뭉치: 아랫선 위로 올라가 모자 몸통 밖으로 비어져 나올 뭉치는 빼고 (모자 속), 밴드 아래 뭉치만
      const shown = (x, y, z, r) => {
        if (!fit) return true;
        const v = hatLocal(x, y, z, _hl, pose), top = v.y + r / pose.k[1], out = Math.hypot(v.x, v.z - fit.cz) + r / pose.k[0];
        return top < fit.cut || out < fit.r(fit.cut) - HAT_MARGIN;
      };
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, x = Math.cos(a) * (rx - 0.6), y = 2.6 + Math.sin(i * 1.7) * 0.6, z = Math.sin(a) * (rz - 0.9) - 0.7;
        if (shown(x, y, z, 2.0)) add(head, sph(10, 8), h, x, hc + y, z, 2.0);
      }
      if (!covered) for (let i = 0; i < 6; i++) add(head, sph(10, 8), h, (i - 2.5) * 1.8, hc + 5.6, -0.9 + (i % 2) * 1.3, 2.0);
    }
  }

  // 종류별 머리 장식 (동물)
  buildType(head, hc, look, fur, add, M) {
    const acc = M(look.accent || ACC[look.type] || '#ffffff');
    const t = look.type, K = 11.3;
    const at = (x, y, z) => [x * K, hc + y * K, z * K];
    if (t === 'bunny') {
      add(head, sph(14, 10), '#ff9eb5', ...at(0, -0.06, 0.44), 0.05 * K);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Group(); ear.position.set(sx * 0.16 * K * this.s, (hc + 0.36 * K) * this.s, -0.02 * K * this.s); ear.rotation.z = -sx * 0.14; head.add(ear);
        add(ear, sph(16, 12), fur, 0, 0.28 * K, 0, 0.11 * K, 0.33 * K, 0.066 * K);
        add(ear, sph(14, 10), acc, 0, 0.28 * K, 0.045 * K, 0.07 * K, 0.18 * K, 0.028 * K);
        this.ears.push(ear);
      }
    } else if (t === 'squirrel' || t === 'bear' || t === 'dog' || t === 'deer') {
      if (look.mouth !== 'smile') add(head, sph(16, 12), acc, ...at(0, -0.1, 0.33), 0.17 * K, 0.12 * K, 0.1 * K); // 주둥이 (NPC 미소 얼굴엔 없음)
      add(head, sph(14, 10), '#3b2a20', ...at(0, -0.05, 0.46), 0.055 * K);
      if (t === 'squirrel') {
        for (const sx of [-1, 1]) add(head, lathe('ear', EAR), fur, ...at(sx * 0.25, 0.46, 0), 0.1 * K, 0.22 * K, 0.06 * K).rotation.z = -sx * 0.3;
        const tail = new THREE.Group(); tail.position.set(0, (this.P.body + 1.4) * this.s, -2.0 * this.s); this.torso.add(tail);
        // 구슬을 꿴 모양 대신 굵기가 이어지는 한 덩어리 복슬 꼬리 (등에서 올라가 끝이 앞으로 말림)
        add(tail, taperTube('tailSq', [[0, 0.02, -0.05], [0, 0.4, -0.3], [0, 0.82, -0.2], [0, 1.05, 0.05]], [0.16, 0.27, 0.25, 0.14]), fur, 0, 0, 0, K);
        this.ears.push(tail);
      } else if (t === 'bear') {
        for (const sx of [-1, 1]) add(head, sph(16, 12), fur, ...at(sx * 0.3, 0.36, 0), 0.14 * K);
      } else if (t === 'dog') {
        for (const sx of [-1, 1]) { const e = add(head, sph(16, 12), acc, ...at(sx * 0.42, 0.1, 0), 0.08 * K, 0.2 * K, 0.1 * K); e.rotation.z = sx * 0.4; this.ears.push(e); }
      } else {
        for (const sx of [-1, 1]) {
          add(head, sph(14, 10), fur, ...at(sx * 0.4, 0.18, 0), 0.15 * K, 0.06 * K, 0.06 * K);
          add(head, cyl(0.7, 1, 6), '#e8d3a8', ...at(sx * 0.15, 0.52, -0.02), 0.035 * K, 0.36 * K, 0.035 * K).rotation.z = -sx * 0.3;
          add(head, cyl(0.8, 1, 6), '#e8d3a8', ...at(sx * 0.26, 0.62, -0.02), 0.025 * K, 0.18 * K, 0.025 * K).rotation.z = -sx * 1.0;
        }
      }
    } else if (t === 'cat') {
      add(head, sph(14, 10), '#ff9eb5', ...at(0, -0.06, 0.45), 0.04 * K);
      // 둥근 삼각 귀 + 안쪽 색
      for (const sx of [-1, 1]) {
        const e = new THREE.Group(); e.position.set(...at(sx * 0.24, 0.44, 0).map((v) => v * this.s)); e.rotation.z = -sx * 0.25; head.add(e);
        add(e, lathe('ear', EAR), fur, 0, 0, 0, 0.13 * K, 0.26 * K, 0.08 * K);
        add(e, lathe('ear', EAR), '#ffb3c4', 0, -0.01 * K, 0.035 * K, 0.075 * K, 0.17 * K, 0.04 * K);
        this.ears.push(e);
      }
      const tail = new THREE.Group(); tail.position.set(0, (this.P.body + 0.8) * this.s, -2.1 * this.s); this.torso.add(tail);
      add(tail, taperTube('tailCat', [[0, 0, 0], [0, 1.6, -1.6], [0, 4.2, -2.3], [0, 6.6, -1.4]], [0.95, 0.85, 0.75, 0.6]), fur, 0, 0, 0, 1);
      this.tail = tail;
    } else if (t === 'sheep') {
      [[0, 0.36, 0], [0.22, 0.3, 0.05], [-0.22, 0.3, 0.05], [0.12, 0.4, -0.18], [-0.12, 0.4, -0.18], [0.34, 0.12, -0.08], [-0.34, 0.12, -0.08], [0, 0.25, -0.3]].forEach((w) => add(head, sph(16, 12), '#ffffff', ...at(w[0], w[1], w[2]), 0.17 * K));
      for (const sx of [-1, 1]) { const e = add(head, sph(14, 10), '#6b5a4e', ...at(sx * 0.44, 0.04, 0), 0.13 * K, 0.05 * K, 0.06 * K); e.rotation.z = sx * 0.3; }
    }
  }

  buildHat(head, hc, look) {
    const it = wear('hat', look.hat, look);
    if (!it) return;
    if (it.style === 'headband') { this.hatRoot = null; this.buildHeadband(head, hc, look, it); return; }
    const add = this.add, c = it.colors || ['#f2d38a'], K = 11.3;
    const human = look.type === 'human';
    const pose = hatWearingPose(it);
    const h = new THREE.Group(); h.position.set(0, (hc + (human ? HAT_Y : 0.02 * K) - pose.drop) * this.s, 0); h.rotation.x = pose.tilt; head.add(h);
    this.hatRoot = h;
    if (human) h.scale.set(...pose.k); // 모자 종류별 머리 둘레 맞춤
    const lift = human ? 0 : 0.6;
    if (it.style === 'straw') {
      add(h, cyl(1, 1, 28), c[0], 0, 0.26 * K + lift, 0, 0.78 * K, 0.04 * K, 0.78 * K);
      add(h, cyl(0.88, 1, 20), c[0], 0, 0.42 * K + lift, 0, 0.41 * K, 0.3 * K, 0.41 * K);
      add(h, cyl(1, 1, 20), look.ribbon || c[1] || '#ff8fa3', 0, 0.32 * K + lift, 0, 0.415 * K, 0.08 * K, 0.415 * K);
    } else if (it.style === 'boater') {
      // 보터햇: 넓고 평평한 챙 + 곧은 원통 몸통 · 평평한 윗면 + 몸통을 두른 띠 (색은 아이템 · 밀짚은 가로 결) · 챙 끝 테두리
      const body = c[0], weave = (GC[`boaterWeave${body}`] ||= bandMat(body, shade(body, -0.05), 6));
      add(h, cyl(1, 1, 32), body, 0, 0.26 * K + lift, 0, 0.66 * K, 0.035 * K, 0.66 * K);
      add(h, torus(Math.PI * 2, 0.03), shade(body, -0.08), 0, 0.26 * K + lift, 0, 0.66 * K, 0.66 * K, 0.66 * K).rotation.x = Math.PI / 2;
      add(h, cyl(1, 1, 28), weave, 0, 0.405 * K + lift, 0, 0.41 * K, 0.29 * K, 0.41 * K);
      add(h, cyl(1, 1, 28), shade(body, 0.04), 0, 0.551 * K + lift, 0, 0.405 * K, 0.004 * K, 0.405 * K); // 평평한 윗면
      add(h, cyl(1, 1, 28), c[1] || '#d0353a', 0, 0.33 * K + lift, 0, 0.416 * K, 0.1 * K, 0.416 * K);
    } else if (it.style === 'cap') {
      // 볼캡: 반구 몸통 + 앞 챙 · 그림 PNG 면 6쪽 패널 · 앞면 레터링 · 아이렛 (가운데 = 정면) · 챙은 조금 어둡게 앞으로 살짝 숙임
      //  crown: 크라운 높이 배율 (트러커 캡 · 머리 맞춤은 볼캡 그대로) · colors[2]: 챙 아랫면 · 가장자리 (흰 테처럼 보임)
      const ch = 4.2 * (it.crown || 1);
      add(h, it.png ? uvShiftGeo('capCrown', halfSph(), 0.25) : halfSph(), it.png ? pngMat(it.png, c[0]) : c[0], 0, 2.6 + lift, -0.2, 5.6, ch, 5.6);
      // 얇고 둥근 접힌 단으로 열린 크라운의 아랫선과 머리카락 경계를 마감한다.
      const band = add(h, torus(Math.PI * 2, 0.018), shade(c[0], -0.04), 0, 2.63 + lift, -0.2, 5.55, 5.55, 5.55);
      band.rotation.x = Math.PI / 2;
      const visor = add(h, capVisorGeo(), shade(c[0], -0.06), 0, lift, 0, 1); visor.userData.capVisor = true;
      if (c[2]) { const under = add(h, capVisorGeo(), c[2], 0, lift - 0.17, 0, 1); under.userData.capVisor = true; }
      add(h, sph(6, 6), it.png ? shade(c[0], -0.08) : '#ffffff', 0, 2.6 + ch + lift, -0.2, 0.6);
    } else if (it.style === 'propcap') {
      // 프로펠러 볼캡 (발표자 등장 모자): 볼캡과 같은 크라운 · 챙 · 쓰는 자리, 6쪽 패널을 노랑 · 빨강 · 파랑으로 번갈아 · 초록 챙
      //  정수리에 파란 프로펠러: 짧은 막대 · 노란 구슬 · 가늘고 긴 날개 둘 (살짝 비틀림) · 꼭대기 작은 구슬
      //  colors: [패널1 노랑, 패널2 빨강, 패널3 파랑, 챙 초록, 프로펠러 파랑, 구슬 노랑]
      const [p0, p1, p2, brimC = '#2f6b45', blade = '#3a5fd9', bead = '#f2c84b'] = c, ch = 4.2, panels = [p0, p1, p2];
      for (let i = 0; i < 6; i++) add(h, capPanel(i), panels[i % 3], 0, 2.6 + lift, -0.2, 5.6, ch, 5.6);
      const band = add(h, torus(Math.PI * 2, 0.018), shade(p2, -0.12), 0, 2.63 + lift, -0.2, 5.55, 5.55, 5.55);
      band.rotation.x = Math.PI / 2;
      const visor = add(h, capVisorGeo(), brimC, 0, lift, 0, 1); visor.userData.capVisor = true;
      const under = add(h, capVisorGeo(), shade(brimC, -0.12), 0, lift - 0.17, 0, 1); under.userData.capVisor = true;
      const top = 2.6 + ch + lift;
      add(h, sph(8, 6), shade(p2, -0.1), 0, top - 0.05, -0.2, 0.55);   // 정수리 단추
      add(h, cyl(1, 1, 8), blade, 0, top + 0.45, -0.2, 0.16, 0.9, 0.16);   // 막대
      add(h, sph(10, 8), bead, 0, top + 0.75, -0.2, 0.36);
      const g = new THREE.Group(); g.position.set(0, (top + 1.15) * this.s, -0.2 * this.s); g.rotation.y = 0.5; h.add(g);
      for (const sx of [-1, 1]) add(g, sph(14, 8), blade, sx * 2.1, 0, 0, 2.0, 0.09, 0.48).rotation.x = sx * 0.28;
      add(g, sph(10, 8), blade, 0, 0, 0, 0.32);   // 날개 가운데 축
      add(g, sph(8, 6), bead, 0, 0.36, 0, 0.2);    // 꼭대기 구슬
    } else if (it.style === 'beanie') {
      add(h, halfSph(), c[0], 0, 2.2 + lift, -0.2, 5.7, 5.2, 5.7);
      add(h, cyl(1, 1, 22), c[0], 0, 2.4 + lift, -0.2, 5.8, 1.2, 5.8);
      add(h, sph(10, 8), '#ffffff', 0, 7.6 + lift, -0.2, 1.2);
    } else if (it.style === 'bow') {
      // 머리 위에 얹는 리본: 곱슬머리는 뭉치가 높이 솟아 있어 그 겉으로 올림 (머리카락 속에 묻히지 않게)
      const puff = human && look.hairStyle === 'curly' ? 1 : 0;
      const g = new THREE.Group(); g.position.set((3.2 + puff * 1.0) * this.s, (4.4 + lift + puff * 1.9) * this.s, (0.8 + puff * 0.4) * this.s); g.rotation.z = -0.4 - puff * 0.15; h.add(g);
      for (const sx of [-1, 1]) add(g, cone(4), c[0], sx * 1.1, 0, 0, 1.3, 2.0, 0.8).rotation.z = sx * Math.PI / 2;
      add(g, sph(8, 6), c[0], 0, 0, 0, 0.6);
    } else if (it.style === 'ribbonband') {
      // 리본 헤어밴드: 귀 위에서 귀 위로 머리를 넘는 가는 띠 + 정수리 앞쪽의 큰 리본 (고리 둘 · 안쪽 주름 · 매듭) · 머리카락은 누르지 않음
      const puff = human && look.hairStyle === 'curly' ? 1.3 : 0, rb = c[0], fold = c[1] || shade(rb, -0.12);
      const band = add(h, torus(Math.PI - 0.5, 0.045), shade(rb, -0.04), 0, 0.1 + lift, 0.9, 5.3, 5.15 + puff, 5.3); band.rotation.z = 0.25;
      const g = new THREE.Group(); g.position.set(0, (5.3 + lift + puff) * this.s, 0.9 * this.s); g.rotation.x = 0.15; h.add(g);
      for (const sx of [-1, 1]) {
        add(g, sph(16, 12), rb, sx * 1.75, 0.55, 0, 1.75, 1.25, 0.85).rotation.z = sx * -0.45;
        add(g, sph(10, 8), fold, sx * 1.1, 0.3, 0.5, 0.7, 0.5, 0.32).rotation.z = sx * -0.35;
      }
      add(g, sph(14, 10), shade(rb, 0.05), 0, 0.05, 0.25, 0.75, 0.8, 0.7);
    } else if (it.style === 'flowerpin') {
      // 꽃 · 진주 헤어 장식: 정수리 오른쪽에 작은 꽃 넷 (꽃잎 다섯 · 노란 꽃술) 과 진주 알이 모인 송이 · 머리카락은 누르지 않음
      const puff = human && look.hairStyle === 'curly' ? 1.2 : 0, [lilac, white, pearl = '#fbf6ec', blush = '#f2b8c6'] = c;
      const g = new THREE.Group(); g.position.set(1.0 * this.s, (4.6 + lift + puff) * this.s, 1.0 * this.s); g.rotation.set(0.3, 0, -0.22); g.scale.setScalar(1.35); h.add(g);
      const flower = (x, z, col, k) => {
        const f = new THREE.Group(); f.position.set(x * this.s, 0.35 * this.s, z * this.s); f.rotation.x = -0.15; f.scale.setScalar(k); g.add(f);
        for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; add(f, sph(10, 8), col, Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42, 0.36, 0.16, 0.36); }
        add(f, sph(8, 6), '#f4d36a', 0, 0.1, 0, 0.17);
      };
      flower(-0.55, 0.35, lilac, 1.1); flower(0.55, 0.5, white, 1); flower(0.05, -0.55, blush, 0.9); flower(0.95, -0.35, lilac, 0.8);
      for (const [x, z, r] of [[-0.25, 1.0, 0.24], [0.2, 0.05, 0.28], [-1.05, -0.3, 0.22], [1.2, 0.55, 0.2], [-0.6, -0.75, 0.2]]) add(g, sph(12, 10), pearl, x, 0.45, z, r);
    } else if (it.style === 'beret') {
      // 볼륨 베레모: 머리 둘레 아랫단에서 옆으로 넓게 부푼 납작한 몸통 (오른쪽으로 살짝 기울여 씀) · 정수리 작은 꼭지 · 솔기 · 아랫단 띠 · 펠트 결은 그림
      //  뉴스보이 캡 (brim): 같은 몸통을 덜 기울여 앞으로 살짝 숙여 씀 · 앞에 짧은 챙 · 정수리 단추 · 그림은 PNG (가운데 = 정면)
      const mat = it.png ? pngMat(it.png, c[0]) : beretMat(it), geo = it.png ? uvShiftGeo('beretFront', beretGeo(), 0.5) : beretGeo();
      const g = new THREE.Group(); g.position.set((it.brim ? 0.1 : 0.35) * this.s, (it.brim ? 2.0 : 2.3) * this.s + lift * this.s, -0.25 * this.s); g.rotation.set(it.brim ? 0.2 : -0.05, 0, it.brim ? -0.05 : -0.12); h.add(g);
      add(g, geo, mat, 0, 0, 0, it.brim ? 0.96 : 1, 1, it.brim ? 0.98 : 1);
      add(g, geo, hairInside(c[0]), 0, 0, 0, it.brim ? 0.96 : 1, 1, it.brim ? 0.98 : 1);
      if (it.brim) {
        // 짧은 챙: 앞쪽 부채꼴 판 (아래로 살짝 숙임) · 정수리 천 단추
        const brim = (GC.capBrim ||= new THREE.CylinderGeometry(1, 0.94, 1, 24, 1, false, -Math.PI * 0.28, Math.PI * 0.56));
        add(g, brim, shade(c[0], -0.08), 0, 0.42, 0, 7.6, 0.3, 7.6).rotation.x = 0.1; // 몸통 아랫단에 붙어 앞머리보다 앞으로 나오게 (앞으로 살짝 숙임)
        add(g, sph(10, 8), c[1] || shade(c[0], -0.1), 0, BERET.at(-1)[1] + 0.12, 0, 0.55, 0.32, 0.55);
      } else {
        add(g, cyl(0.55, 1, 10), shade(c[0], -0.08), 0, BERET.at(-1)[1] + 0.2, 0, 0.32, 0.45, 0.32); // 꼭지
        add(g, sph(8, 6), shade(c[0], -0.04), 0, BERET.at(-1)[1] + 0.45, 0, 0.3);
      }
    } else if (it.style === 'tiara') {
      // 작은 금관: 정수리에 얹은 테 (아래 · 위 굵은 금 띠) + 뾰족한 꼭지 일곱 (끝에 금 구슬 · 사이사이 낮은 꼭지) · 앞 가운데 빨간 보석 · 머리카락은 누르지 않음
      const puff = human && look.hairStyle === 'curly' ? 1.2 : 0, gold = c[0], gem = c[1] || '#d3333c', dark = shade(gold, -0.14);
      const g = new THREE.Group(); g.position.set(0, (5.0 + lift + puff) * this.s, -0.3 * this.s); g.rotation.x = -0.12; h.add(g);
      add(g, cyl(1.08, 1, 28), gold, 0, 0.25, 0, 2.0, 1.1, 2.0);
      add(g, cyl(1.08, 1, 28), hairInside(dark), 0, 0.25, 0, 1.96, 1.1, 1.96);
      for (const y of [-0.28, 0.72]) add(g, torus(Math.PI * 2, 0.07), dark, 0, y, 0, y > 0 ? 2.12 : 2.02, y > 0 ? 2.12 : 2.02, y > 0 ? 2.12 : 2.02).rotation.x = Math.PI / 2;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU, tall = i % 2 === 0, R = 2.08, x = Math.sin(a) * R, z = Math.cos(a) * R, hgt = tall ? 1.55 : 0.7;
        const sp = add(g, cone(8), gold, x * (tall ? 1.02 : 1), 0.78 + hgt / 2, z * (tall ? 1.02 : 1), tall ? 0.42 : 0.3, hgt, tall ? 0.42 : 0.3); sp.rotation.set(Math.cos(a) * 0.12, 0, -Math.sin(a) * 0.12);
        if (tall) add(g, sph(8, 6), shade(gold, 0.08), x * 1.08, 0.82 + hgt, z * 1.08, 0.2);
      }
      add(g, sph(10, 8), gem, 0, 0.3, 2.06, 0.3, 0.32, 0.14);
      for (const sx of [-1, 1]) add(g, sph(8, 6), '#3d7fd6', Math.sin(sx * 0.9) * 2.0, 0.3, Math.cos(sx * 0.9) * 2.0, 0.18);
    } else if (it.style === 'halo') {
      // 천사의 링: 머리 위에 떠 있는 금빛 고리 (머리카락에 닿지 않게 띄움 · 곱슬머리는 뭉치 위로 더) · 안쪽 윗면에 밝은 결
      //  앞쪽이 살짝 내려가게 기울여 정면에서도 타원으로 보임 · animate 가 위아래로 천천히 둥실
      const puff = human && look.hairStyle === 'curly' ? 1.3 : 0;
      const g = new THREE.Group(); g.position.set(0, (7.6 + lift + puff) * this.s, -0.3 * this.s); g.rotation.x = Math.PI / 2 + HAT_TILT - 0.08; h.add(g);
      const ring = (GC.halo ||= new THREE.TorusGeometry(1, 0.11, 10, 56)), shine = (GC.haloShine ||= new THREE.TorusGeometry(1, 0.05, 6, 56));
      add(g, ring, c[0], 0, 0, 0, 3.3);
      add(g, shine, (GC[`haloGlow${c[1]}`] ||= basic({ color: c[1] || '#fff6b8' })), 0, 0, -0.2, 3.2);
      this.halo = g; this.haloY = g.position.y;
    } else if (it.style === 'bigbow') {
      // 정수리 가운데에 얹는 큰 리본: 도톰한 날개 둘 + 안쪽 주름 + 가운데 매듭 (곱슬머리 · 양갈래 똥머리는 뭉치 위로 조금 올림)
      const puff = human && look.hairStyle === 'curly' ? 1.6 : human && look.hairStyle === 'buns' ? 0.6 : 0;
      const g = new THREE.Group(); g.position.set(0, (5.5 + lift + puff) * this.s, -0.7 * this.s); g.rotation.x = -0.35; h.add(g);
      for (const sx of [-1, 1]) {
        add(g, sph(16, 12), c[0], sx * 1.95, 0.25, 0, 2.05, 1.45, 0.95).rotation.z = sx * 0.28;
        add(g, sph(10, 8), c[1] || c[0], sx * 1.2, 0.05, 0.55, 0.75, 0.55, 0.35).rotation.z = sx * 0.2; // 날개 안쪽 주름
      }
      add(g, sph(14, 10), c[0], 0, 0, 0.3, 0.85, 0.95, 0.75); // 매듭
    } else if (it.style === 'helmet') {
      // Matte-black full-face helmet. Tier colour becomes a slim livery, never a plastic shell.
      const accent = c[0], trim = c[1] || '#f7f7f2', shell = '#101217', visor = '#070a10';
      add(h, halfSph(), shell, 0, 1.4 + lift, -0.2, 6.3, 6.0, 6.3);
      add(h, halfSph(), accent, 0, 1.48 + lift, -0.16, 1.18, 6.08, 6.36);
      add(h, halfSph(), trim, 0, 1.54 + lift, -0.12, 0.28, 6.12, 6.4);

      // visorUp (레이싱 NPC): visor parks above the eyes; players get a wide smoked lens.
      if (look.visorUp) {
        const raised = add(h, sph(20, 10), visor, 0, 5.0 + lift, 3.35, 4.45, 0.72, 0.42);
        raised.rotation.x = -0.28;
      } else add(h, sph(20, 10), visor, 0, 2.55 + lift, 4.72, 4.75, 1.62, 0.48);
      add(h, box(), accent, 0, 4.25 + lift, 4.45, 4.82, 0.18, 0.28);
      add(h, box(), trim, 0, 4.52 + lift, 4.25, 3.25, 0.07, 0.18);

      add(h, box(), shell, 0, -0.05 + lift, 3.75, 4.65, 1.72, 1.72);
      for (const sx of [-1, 1]) {
        const jaw = add(h, box(), accent, sx * 3.55, 0.2 + lift, 4.12, 1.18, 1.42, 0.36);
        jaw.rotation.z = -sx * 0.16;
        add(h, cyl(1, 1, 18), accent, sx * 4.92, 2.75 + lift, 0.05, 0.62, 0.18, 0.62).rotation.z = Math.PI / 2;
      }
      add(h, box(), trim, 0, 0.58 + lift, 4.68, 2.7, 0.16, 0.16);
      for (const x of [-0.72, 0, 0.72]) add(h, box(), '#30343b', x, -0.42 + lift, 4.68, 0.34, 0.16, 0.12);
      add(h, cyl(1, 1, 22), shell, 0, 1.45 + lift, -0.2, 6.38, 0.62, 6.38);
      add(h, cyl(1, 1, 22), accent, 0, 1.84 + lift, -0.2, 6.4, 0.12, 6.4);
    } else if (it.style === 'crown') {
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; add(h, sph(8, 6), c[i % c.length], Math.cos(a) * 4.6, 3.4 + lift, Math.sin(a) * 4.6 - 0.2, 0.75); }
      add(h, torus(Math.PI * 2, 0.08), '#7fcb98', 0, 3.3 + lift, -0.2, 4.6, 4.6, 4.6).rotation.x = Math.PI / 2;
    } else if (it.style === 'bandana') {
      // 차콜 두건: 이마 위부터 정수리 · 뒤통수를 덮는 천 (그림 PNG: 면 결 · 정수리 주름 · 하이라이트 · 가운데 = 정면) · 살짝 접힌 앞 테두리
      //  뒤통수 아래 매듭 하나 + 짧게 늘어진 끈 두 갈래 (매듭 아래 그늘 c[1])
      const m = it.png ? pngMat(it.png, c[0]) : c[0], shadeC = c[1] || shade(c[0], -0.1);
      add(h, bandanaGeo(), m, 0, lift, -0.2, 1);
      add(h, bandanaGeo(), hairInside(c[0]), 0, lift, -0.2, 0.985);
      add(h, bandanaRimGeo(), shade(c[0], -0.03), 0, lift, -0.2, 1);
      const ky = BANDANA.edge(Math.PI) + 0.5, kz = -0.2 - bandanaR(ky) - 0.32;
      add(h, sph(12, 10), shadeC, 0, ky - 0.18 + lift, kz + 0.08, 0.95, 0.6, 0.5); // 매듭 아래 그늘
      add(h, sph(12, 10), c[0], 0, ky + lift, kz, 0.85, 0.68, 0.55); // 매듭
      for (const sx of [-1, 1]) {
        const tail = add(h, cone(8), sx < 0 ? c[0] : shade(c[0], -0.04), sx * 0.45, ky - 1.2 + lift, kz + 0.05, 0.5, 1.9, 0.14);
        tail.rotation.set(-0.12, 0, sx * 0.3); // 원뿔 끝 = 매듭 · 아래로 갈수록 넓게 (양쪽으로 살짝 벌어짐)
      }
    } else if (it.style === 'knitbeanie' || it.style === 'earflapknit') {
      // 니트 비니 (곰돌이 비니 몸통 · 접힌 밴드를 그대로 · 귀 없음): 그림 PNG 위 = 몸통 (세로 골지가 정수리로 모임) · 아래 = 접어 올린 밴드
      const top = hlathe('beanieTop', BEANIE_TOP, 32, 22), band = hlathe('beanieBand', BEANIE_BAND, 32, 10), m = it.png ? pngMat(it.png, c[0]) : c[0];
      add(h, it.png ? stripGeo('beanieTopPng', top, 0.5, 1.5, 0.3, 1) : top, m, 0, lift, -0.2, 1);
      add(h, it.png ? stripGeo('beanieBandPng', band, 0.5, 1.5, 0, 0.3) : band, m, 0, lift, -0.2, 1);
      if (it.style === 'earflapknit') {
        // 귀달이 (브라운 퍼 니트캡): 밴드 아래 양옆으로 귀를 덮는 둥근 니트 귀덮개 + 가장자리로 삐져나온 크림 양털 (조금 큰 판을 안쪽 · 아래로) · 뒤 아랫단 양털 띠
        //  귀덮개는 머리 옆에 붙어 내려옴 (짧은 머리에 딱 붙고 단발이면 안쪽이 옆머리에 살짝 묻힘) · 니트 단색 + 바깥 결 그늘
        const [, wool = '#ede3c8', woolShade = shade(wool, -0.08)] = c;
        for (const sx of [-1, 1]) {
          const fur = add(h, sph(18, 14), wool, sx * 5.7, -0.55 + lift, -0.2, 0.85, 2.55, 2.2); fur.rotation.z = sx * 0.12;
          const flap = add(h, sph(18, 14), c[0], sx * 5.88, -0.3 + lift, -0.2, 0.82, 2.3, 1.95); flap.rotation.z = sx * 0.12;
          add(h, sph(12, 8), shade(c[0], -0.06), sx * 6.2, -0.6 + lift, -0.2, 0.62, 1.7, 1.45).rotation.z = sx * 0.12; // 귀덮개 바깥 볼록한 그늘 결
          add(h, sph(10, 8), woolShade, sx * 5.55, -2.75 + lift, -0.2, 0.55, 0.32, 1.25); // 귀덮개 아래 끝 털 뭉치
        }
        const rim = add(h, torus(Math.PI * 0.9, 0.05), wool, 0, 0.66 + lift, -0.2, 5.55, 5.55, 5.55); rim.rotation.set(-Math.PI / 2, 0, Math.PI * 0.05); // 뒤 아랫단 양털
      }
    } else if (it.style === 'bearhood') {
      // 곰돌이 귀 후드: 머리 · 뺨 옆 · 목덜미를 덮는 껍질 (그림 PNG: 플리스 결 · 정수리 하이라이트 · 테 안쪽 · 귀 아래 음영 · 가운데 = 정면) + 안쪽 면 + 도톰한 얼굴 테 + 동그란 곰 귀 (안쪽 진한 회색)
      add(h, hoodGeo(), it.png ? pngMat(it.png, c[0]) : c[0], 0, lift, 0, 1);
      add(h, hoodGeo(0.985), hairInside(shade(c[0], -0.06)), 0, lift, 0, 1);
      add(h, hoodRimGeo(), shade(c[0], 0.02), 0, lift, 0, 1);
      for (const sx of [-1, 1]) {
        const p = hoodPoint(sx * 1.45, 0.7), e = add(h, sph(16, 12), c[0], p.x, p.y + lift, p.z, 2.15, 2.1, 1.0);
        e.rotation.set(-0.1, sx * 0.75, -sx * 0.7);
        const q = new THREE.Vector3(0, -0.08, 0.68).multiplyScalar(this.s).applyEuler(e.rotation).add(e.position), ei = add(h, sph(16, 12), c[2] || shade(c[0], -0.22), 0, 0, 0, 1.3, 1.25, 0.34); // 귀 앞면 가운데
        ei.position.copy(q);
        ei.rotation.copy(e.rotation);
      }
    } else if (it.style === 'fishhood') {
      // 파랑 물고기 탈: 머리보다 큰 달걀형 껍질 (그림 PNG: 갈색 무늬 · 점무늬 · 음영 · 가운데 = 정면) + 안쪽 면 · 앞 아래 큰 얼굴 구멍 (연한 파랑 입술 테 + 두툼한 윗입술 띠)
      //  구멍 위 넓은 앞면에 큰 물고기 눈 2개 (정면을 보는 납작한 원판 · 크림 흰자 · 테두리 음영 · 위로 치우친 눈동자 · 반사광) · 꼭대기 등지느러미 · 귀 높이 양옆 부채꼴 지느러미
      const [body, lip = '#8fb4c8', fin = '#6a9ab8', finShade = shade(fin, -0.12), white = '#eeeacb', pupil = '#1e1e22'] = c;
      add(h, fishShellGeo(), it.png ? pngMat(it.png, body) : body, 0, lift, 0, 1);
      add(h, fishShellGeo(0.985), hairInside(shade(body, -0.1)), 0, lift, 0, 1);
      add(h, fishRimGeo(), lip, 0, lift, 0, 1);
      add(h, fishUpperLipGeo(), shade(lip, 0.03), 0, lift, 0, 1);
      for (const sx of [-1, 1]) {
        const p = fishPoint(sx * 0.42, 4.9), n = p.clone().sub(new THREE.Vector3(FISH.c[0], FISH.c[1], FISH.c[2])).normalize().add(new THREE.Vector3(0, 0, 1.4)).normalize();
        const g = new THREE.Group(); g.position.set(p.x * this.s, (p.y + lift) * this.s, p.z * this.s); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); h.add(g);
        add(g, sph(20, 12), shade(white, -0.18), 0, 0, -0.05, 2.0, 2.0, 0.3);
        add(g, sph(20, 12), white, 0, 0, 0.04, 1.82, 1.82, 0.34);
        add(g, sph(16, 10), pupil, sx * 0.1, 0.55, 0.26, 0.9, 0.95, 0.2);
        add(g, sph(8, 6), '#ffffff', sx * 0.1 + 0.38, 0.95, 0.42, 0.2, 0.2, 0.06);
      }
      const top = fishTop();
      const dorsal = add(h, fishFinGeo('dorsal'), fin, 0, top - 0.8 + lift, FISH.c[2] - 0.6, 1.35); dorsal.rotation.y = -Math.PI / 2;
      const drays = add(h, fishFinGeo('dorsalRays'), finShade, 0, top - 0.8 + lift, FISH.c[2] - 0.6, 1.35); drays.rotation.y = -Math.PI / 2;
      for (const sx of [-1, 1]) {
        const p = fishPoint(sx * Math.PI / 2, -1.2, 0.97), rot = sx > 0 ? -0.25 : Math.PI + 0.25;
        add(h, fishFinGeo('pectoral'), fin, p.x, p.y + lift, p.z, 1.25).rotation.y = rot;
        add(h, fishFinGeo('pectoralRays'), finShade, p.x, p.y + lift, p.z, 1.25).rotation.y = rot;
      }
    } else if (it.style === 'ramhood' || it.style === 'bearfurhood') {
      // 동물 털 후드: 둥근 털 껍질 (그림 PNG: 양털 곱슬 · 곰 털결 · 음영 · 흰 점 · 가운데 = 정면) + 안쪽 면 · 얼굴 구멍 둘레 두툼한 털 테두리
      const key = it.style, ram = key === 'ramhood';
      add(h, animalHoodGeo(key), it.png ? pngMat(it.png, c[0]) : c[0], 0, lift, 0, 1);
      add(h, animalHoodGeo(key, 0.985), hairInside(shade(c[0], -0.08)), 0, lift, 0, 1);
      if (ram) {
        // 화이트 양 뿔 모자 (colors: 양털 · 테두리 · 테두리 음영 · 뿔 · 뿔 음영 · 뿔 빛 · 마디 홈 · 귀 안쪽 · 귀 안쪽 음영)
        const [wool, rimC = '#f2ecd0', rimShade = '#dcd2b0', horn = '#c8864a', hornShade = '#9a5e2e', hornLight = '#e0a468', groove = '#a8703a', earIn = '#f2c4c0', earInShade = '#d8a09c'] = c;
        add(h, animalHoodRimGeo(key, 0.25, -0.1, 0.7), rimShade, 0, lift, 0, 1);
        add(h, animalHoodRimGeo(key), rimC, 0, lift, 0, 1);
        const q = new THREE.Vector3();
        for (let i = 0; i < 44; i++) { // 도톰한 테두리 위 잔잔한 양털 뭉치 (크기 · 높이 조금씩 다르게 · 테에 반쯤 묻힘)
          const a = (i / 44) * TAU, k = 0.58 + 0.12 * Math.abs(Math.sin(i * 2.7));
          animalHoodHolePoint(key, a, 0.15 + 0.15 * Math.sin(i * 1.9) ** 2, q);
          add(h, sph(12, 10), [rimC, shade(rimC, 0.02), shade(rimC, -0.025)][i % 3], q.x, q.y + lift, q.z + 0.42, k, k, k * 0.7);
        }
        const hornMat = ramHornMat([horn, hornShade, hornLight, groove]);
        for (const sx of [-1, 1]) {
          add(h, ramHornGeo(sx), hornMat, 0, lift, 0, 1);
          add(h, ramHornWebGeo(sx), hornWebMat(hornShade), 0, lift, 0, 1); // 소용돌이 안쪽 막 (양면)
          // 처진 양 귀: 뿔 아래 볼 옆에서 바깥 아래로 (바깥 양털 · 안쪽 분홍)
          const p = animalHoodPoint(key, sx * 1.32, -2.1, 0.96), ear = new THREE.Group();
          ear.position.set(p.x * this.s, (p.y + lift) * this.s, p.z * this.s); ear.rotation.set(0.05, sx * 0.45, -sx * 1.95); h.add(ear);
          add(ear, sph(16, 12), wool, 0, 1.45, 0, 1.0, 1.9, 0.55);
          add(ear, sph(14, 10), earInShade, 0, 1.55, 0.36, 0.66, 1.42, 0.24);
          add(ear, sph(14, 10), earIn, 0, 1.65, 0.5, 0.5, 1.15, 0.2);
        }
      } else {
        // 브라운 곰 모자 (colors: 털 · 테두리 안쪽 음영 · 귀 안쪽 · 귀 안쪽 음영 · 털 빛)
        const [fur, rimDeep = '#5a2c14', earIn = '#e8c890', earInShade = '#c8a470'] = c;
        add(h, animalHoodRimGeo(key, -0.15, -0.35, 0.62), rimDeep, 0, lift, 0, 1); // 안쪽으로 말려 들어간 짙은 음영
        add(h, animalHoodRimGeo(key), shade(fur, 0.01), 0, lift, 0, 1);
        for (const sx of [-1, 1]) {
          const p = animalHoodPoint(key, sx * 0.82, 6.45, 0.96), e = add(h, sph(18, 14), fur, p.x, p.y + lift, p.z, 2.05, 2.0, 1.05);
          e.rotation.set(-0.15, sx * 0.55, -sx * 0.45);
          const front = new THREE.Vector3(0, 0, 0.7).multiplyScalar(this.s).applyEuler(e.rotation).add(e.position);
          const ring = add(h, sph(16, 12), earInShade, 0, 0, 0, 1.38, 1.33, 0.36); ring.position.copy(front); ring.rotation.copy(e.rotation);
          const inner = add(h, sph(16, 12), earIn, 0, 0, 0, 1.12, 1.07, 0.34); inner.position.copy(new THREE.Vector3(0, 0.05, 0.92).multiplyScalar(this.s).applyEuler(e.rotation).add(e.position)); inner.rotation.copy(e.rotation);
        }
      }
    } else if (it.style === 'bearbeanie') {
      // 곰돌이 비니 (단색 · 한 겹 접힌 밴드): 위 양쪽에 동그란 곰 귀 · 귀 안쪽은 더 연한 분홍
      add(h, hlathe('beanieTop', BEANIE_TOP, 32, 22), c[0], 0, lift, -0.2, 1);
      add(h, hlathe('beanieBand', BEANIE_BAND, 32, 10), shade(c[0], -0.03), 0, lift, -0.2, 1);
      for (const sx of [-1, 1]) {
        add(h, sph(16, 12), c[0], sx * 3.75, 7.15 + lift, -0.35, 1.55, 1.5, 0.85);
        add(h, sph(16, 12), c[1] || shade(c[0], 0.08), sx * 3.75, 7.1 + lift, 0.3, 0.92, 0.9, 0.32);
      }
    } else if (it.style === 'catbeanie' || it.style === 'stripecat' || it.style === 'bunnybeanie') {
      // 동물 귀 비니 (단색 + 부드러운 음영): 둥근 반구 몸통 + 한 겹 접힌 밴드 · 위 양쪽에 고양이 귀 / 토끼 귀
      //  줄무늬 고양이: 흰 바탕 검정 가로 줄무늬 (몸통 · 밴드 · 귀 모두) · 베이지 고양이: 베이지 단색 · 연분홍 토끼: 귀 안쪽은 더 진한 분홍, 귀 밑동에 작은 리본
      const stripe = it.style === 'stripecat', bunny = it.style === 'bunnybeanie';
      const body = stripe ? bandMat(c[0], c[1], 5) : c[0], band = stripe ? bandMat(c[0], c[1], 2) : shade(c[0], -0.03);
      add(h, hlathe('beanieTop', BEANIE_TOP, 32, 22), body, 0, lift, -0.2, 1);
      add(h, hlathe('beanieBand', BEANIE_BAND, 32, 10), band, 0, lift, -0.2, 1);
      for (const sx of [-1, 1]) {
        if (!bunny) {
          // 짧고 끝이 둥근 삼각 고양이 귀 (몸통 위 양쪽 모서리에서 살짝 바깥으로)
          const e = add(h, lathe('ear', EAR), stripe ? bandMat(c[0], c[1], 2) : c[0], sx * 3.5, 7.75 + lift, -0.4, 1.7, 2.9, 0.9);
          e.rotation.z = -sx * 0.36;
        } else {
          // 길쭉하고 끝이 둥근 토끼 귀 (살짝 바깥으로 기욺) + 진한 분홍 귀 안쪽 + 밑동 리본
          const ear = new THREE.Group(); ear.position.set(sx * 2.4 * this.s, (7.1 + lift) * this.s, -0.4 * this.s); ear.rotation.z = -sx * 0.28; h.add(ear);
          add(ear, sph(16, 12), c[0], 0, 2.7, 0, 1.15, 3.0, 0.62);
          add(ear, sph(16, 12), c[1] || shade(c[0], -0.1), 0, 2.85, 0.42, 0.62, 2.25, 0.26);
          const bow = new THREE.Group(); bow.position.set(sx * 2.7 * this.s, (7.55 + lift) * this.s, 0.85 * this.s); bow.rotation.z = -sx * 0.28; h.add(bow);
          for (const bx of [-1, 1]) add(bow, cone(8), c[1] || c[0], bx * 0.5, 0, 0, 0.45, 0.75, 0.3).rotation.z = bx * Math.PI / 2;
          add(bow, sph(8, 6), shade(c[1] || c[0], -0.06), 0, 0, 0.05, 0.28);
        }
      }
    }
  }

  buildAcc(head, body, hc, look) {
    const it = wear('acc', look.acc, look);
    if (!it) return;
    const add = this.add, c = it.colors[0];
    if (it.style === 'starglasses') {
      // 별 선글라스: 노란 별 모양 알 + 가는 금테 (별 테두리 · 코다리 · 귀로 가는 다리)
      const human = look.type === 'human', lens = it.colors[1] || '#ffd23f';
      for (const sx of [-1, 1]) {
        const ex = human ? sx * 2.05 * EYE.spread : sx * 1.75, ey = human ? hc - 0.5 + EYE.drop : hc + 0.4, ez = human ? 5.5 : 5.0, k = human ? 2.0 : 1.3;
        const g = new THREE.Group(); g.position.set(ex * this.s, ey * this.s, ez * this.s); g.rotation.y = sx * (human ? 0.3 : 0.15); head.add(g);
        add(g, starLens(), lens, 0, 0, 0, k, k, 1);
        add(g, starFrame(), c, 0, 0, 0.12, k, k, 1);
        add(head, box(), c, ex + sx * (human ? 1.85 : 1.25), ey + 0.4, ez - 1.9, 0.12, 0.12, 3.6).rotation.y = sx * 0.25; // 다리
      }
      add(head, cyl(1, 1, 6), c, 0, human ? hc - 0.2 + EYE.drop : hc + 0.55, human ? 5.75 : 5.15, 0.1, human ? 0.9 : 0.8, 0.1).rotation.z = Math.PI / 2;
    } else if (it.style === 'sportshades') {
      // 오렌지 미러 스포츠 선글라스: 얼굴을 감싸는 한 덩어리 렌즈 · 테 (그림 PNG: 위가 두꺼운 테 · 미러 렌즈 그라데이션 · 반사광 · 불투명이라 눈이 안 비침)
      //  두 눈 높이 가운데 · 바깥 끝에서 귀 쪽으로 곧은 다리 (머리카락 속으로)
      //  사람: 넓적한 얼굴 (정면 5.5 · 옆 x 5 에서 4.4) 보다 0.2 ~ 0.5 앞 · 동물: 작게 줄여 둥근 머리 앞으로 (z0)
      const human = look.type === 'human', k = human ? 1 : 0.75, z0 = human ? 0 : 0.99, ey = human ? hc - 0.8 + EYE.drop : hc + 0.35, { kx, ky, RX, RZ, ZC } = SPORT_SHADES;
      add(head, sportShadesGeo(), it.png ? pngMat(it.png, it.colors[1]) : it.colors[1], 0, ey, z0, k);
      const a = (4.5 * kx) / RX, tx = Math.sin(a) * RX * k, tz = (Math.cos(a) * RZ + ZC) * k + z0;
      for (const sx of [-1, 1]) {
        const len = tz + 1.2, arm = add(head, box(), c, sx * (tx + 0.1), ey + 0.62 * ky * k, tz - len / 2, 0.14, 0.3, len);
        arm.rotation.y = sx * 0.04;
      }
    } else if (it.style === 'ovalshades') {
      // 브라운 선글라스: 위는 검정 · 아래로 갈색 그라데이션인 큰 타원 렌즈 (볼록하지 않고 평평한 판) · 얇은 검정 테 · 바깥쪽이 조금만 뒤로 돌아가 얼굴을 살짝 감쌈 · 코다리 · 다리
      const human = look.type === 'human', [lens, dark = '#141418', frame = '#1b1b20'] = it.colors;
      for (const sx of [-1, 1]) {
        //  알이 눈보다 넉넉히 커서 얼굴 가운데를 거의 다 덮음 (코다리 쪽은 가깝게 · 바깥은 관자놀이까지)
        const ex = human ? sx * 2.6 : sx * 2.0, ey = human ? hc - 0.55 + EYE.drop : hc + 0.35, ez = human ? 5.6 : 5.1, k = human ? 1 : 0.72;
        const g = new THREE.Group(); g.position.set(ex * this.s, ey * this.s, ez * this.s); g.rotation.y = sx * (human ? 0.16 : 0.1); head.add(g);
        add(g, sph(24, 16), gradMat(dark, lens), 0, 0, 0, 2.65 * k, 2.0 * k, 0.07 * k);
        add(g, torus(TAU, 0.05), frame, 0, 0, 0, 2.68 * k, 2.03 * k, 1.6 * k);
        add(g, sph(10, 8), gloss('#ffffff'), -sx * 0.9 * k, 0.8 * k, 0.08 * k, 0.5 * k, 0.26 * k, 0.02);
        add(head, box(), frame, ex + sx * (human ? 2.68 : 1.85), ey + 0.5, ez - 2.3, 0.1, 0.12, 4.4).rotation.y = sx * 0.08; // 다리 (귀까지)
      }
      add(head, cyl(1, 1, 6), frame, 0, human ? hc + 0.05 + EYE.drop : hc + 0.6, human ? 5.62 : 5.12, 0.08, human ? 0.7 : 0.6, 0.08).rotation.z = Math.PI / 2;
    } else if (it.style === 'retroshades') {
      // 다리 꺾임점 · 끝 (머리 중심 기준): 머리(반지름 5.7) · 옆머리(6.2) 바깥으로 벌렸다가 귀까지 · 동물은 머리가 작아 0.85 배
      const TEMPLE = [[5.9, 4.0], [6.3, 0.4]];
      // 빨간테 레트로 선글라스 (발표자 등장 안경): 작은 가로 타원 알 · 두꺼운 빨간 테 · 어두운 회색 알 · 굵은 다리
      //  colors: [테, 알]
      const human = look.type === 'human', [frame, lens = '#2c2c32'] = it.colors;
      for (const sx of [-1, 1]) {
        const ex = human ? sx * 2.25 : sx * 1.75, ey = human ? hc - 0.45 + EYE.drop : hc + 0.4, ez = human ? 5.65 : 5.15, k = human ? 1 : 0.72;
        const g = new THREE.Group(); g.position.set(ex * this.s, ey * this.s, ez * this.s); g.rotation.y = sx * (human ? 0.16 : 0.1); head.add(g);
        add(g, sph(24, 16), gradMat('#1a1a1f', lens), 0, 0, 0, 1.85 * k, 1.15 * k, 0.07 * k);
        add(g, torus(TAU, 0.16), frame, 0, 0, 0, 1.95 * k, 1.25 * k, 1.4 * k);
        add(g, sph(10, 8), gloss('#ffffff'), -sx * 0.7 * k, 0.45 * k, 0.1 * k, 0.4 * k, 0.18 * k, 0.02);
        // 굵은 다리: 테 바깥 끝 → 머리 옆면을 따라 귀까지 (머리 속으로 묻히지 않게 바깥으로 벌려 이음)
        const ty = ey + 0.15, pts = [[ex + sx * 1.9 * k, ez - 0.15], ...TEMPLE.map(([x, z]) => [sx * x * (human ? 1 : 0.85), z * (human ? 1 : 0.85)])];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
          add(head, box(), frame, (ax + bx) / 2, ty, (az + bz) / 2, 0.3, 0.42, len + 0.2).rotation.y = Math.atan2(bx - ax, bz - az);
          add(head, sph(10, 8), frame, ax, ty, az, 0.22, 0.24, 0.22);   // 이음매 (경첩 · 꺾임) 를 둥글게
        }
      }
      add(head, cyl(1, 1, 8), frame, 0, human ? hc - 0.25 + EYE.drop : hc + 0.6, human ? 5.75 : 5.2, 0.17, human ? 0.75 : 0.6, 0.17).rotation.z = Math.PI / 2;
    } else if (it.style === 'squareglasses') {
      // 빨간 둥근 사각 뿔테: 렌즈는 비워 눈이 그대로 보임 · 코다리 · 귀로 가는 다리
      const human = look.type === 'human';
      for (const sx of [-1, 1]) {
        const ex = human ? sx * 2.0 * EYE.spread : sx * 1.75, ey = human ? hc - 0.5 + EYE.drop : hc + 0.35, ez = human ? 5.2 : 4.85;
        const m = add(head, roundRectFrame(), c, ex, ey, ez, human ? 1 : 0.68); m.rotation.y = sx * (human ? 0.3 : 0.15);
        add(head, box(), c, ex + sx * (human ? 1.85 : 1.25), ey + 0.45, ez - 1.9, 0.16, 0.16, 3.6).rotation.y = sx * 0.25; // 다리
      }
      add(head, cyl(1, 1, 6), c, 0, (human ? hc - 0.25 + EYE.drop : hc + 0.5), human ? 5.5 : 5.0, 0.13, human ? 1.1 : 0.9, 0.13).rotation.z = Math.PI / 2;
    } else if (look.type === 'human' && (it.style === 'glasses' || it.style === 'sunglasses')) {
      // 사람 눈 자리 (얼굴 그림의 눈 가운데: x ±2.0·EYE.spread, y -0.5 + EYE.drop) · 눈이 커진 만큼 알도 크게
      const sun = it.style === 'sunglasses';
      for (const sx of [-1, 1]) {
        const ex = sx * 2.0 * EYE.spread, ey = hc - 0.5 + EYE.drop;
        const m = sun ? add(head, sph(12, 8), c, ex, ey, 5.1, 1.95, 1.55, 0.45) : add(head, torus(Math.PI * 2, 0.1), c, ex, ey, 5.25, 1.8, 1.8, 1.8);
        m.rotation.y = sx * 0.35;
      }
      add(head, cyl(1, 1, 6), c, 0, hc - 0.25 + EYE.drop, 5.55, sun ? 0.15 : 0.12, 1.2, sun ? 0.15 : 0.12).rotation.z = Math.PI / 2;
    } else if (it.style === 'glasses') {
      for (const sx of [-1, 1]) add(head, torus(Math.PI * 2, 0.12), c, sx * 1.75, hc + 0.35, 4.85, 1.15, 1.15, 1.15);
      add(head, cyl(1, 1, 6), c, 0, hc + 0.5, 5.0, 0.12, 1.1, 0.12).rotation.z = Math.PI / 2;
    } else if (it.style === 'sunglasses') {
      for (const sx of [-1, 1]) add(head, sph(12, 8), c, sx * 1.75, hc + 0.35, 4.75, 1.3, 1.0, 0.45);
      add(head, cyl(1, 1, 6), c, 0, hc + 0.6, 5.0, 0.15, 1.0, 0.15).rotation.z = Math.PI / 2;
    } else if (it.style === 'backpack') {
      add(body, box(), c, 0, 4.2, -4.2, 4.0, 4.6, 1.8);
      add(body, box(), '#ffffff', 0, 3.3, -5.1, 2.6, 1.6, 0.3);
      for (const sx of [-1.4, 1.4]) add(body, box(), c, sx, 5.2, 0, 0.5, 4.4, 7.8);
    } else if (it.style === 'hoops') {
      // 큼직한 은색 링 귀걸이: 귀를 덮는 머리(단발 · 긴 머리 · 곱슬)는 귀 앞쪽 턱선에 걸어 머리카락에 가려지지 않게
      const human = look.type === 'human', front = human && ['bob', 'bowlcut', 'long', 'curly', 'wavy', 'wavyFull', 'longStraight', 'rollcurl', 'twintail', 'braidtwin'].includes(look.hairStyle);
      const a = front ? 0.72 : 1.38, R = human ? 5.75 : this.P.head3[0] * 0.98, y = hc - (human ? (front ? 2.5 : 1.85) : 1.6);
      for (const sx of [-1, 1]) {
        const ring = add(head, torus(Math.PI * 2, 0.11), c, sx * R * Math.sin(a), y - 1.3, R * Math.cos(a) + 0.2, 1.3, 1.3, 1.3);
        ring.rotation.y = sx * (Math.PI / 2 - (front ? 0.95 : 0.55));
        add(head, sph(8, 6), c, sx * R * Math.sin(a), y, R * Math.cos(a) + 0.2, 0.2);
      }
    } else if (it.style === 'scarf') {
      add(body, torus(Math.PI * 2, 0.5), c, 0, 7.0, 0, 3.0, 3.0, 2.6).rotation.x = Math.PI / 2;
      add(body, box(), c, 1.4, 5.4, 3.3, 1.1, 2.8, 0.5).rotation.z = 0.15;
    }
  }

  // 소품 자리 (미터, torso 기준): f = 0 몸 아래 ~ 1 몸 위
  chestY(f = 0.5) { const [a, b] = this.P.bodyY; return (a + (b - a) * f) * this.s; }
  frontZ() { return this.P.bodyD * this.s; }
  // 머리 관절 기준 머리카락 꼭대기
  headTopY() { return (this.P.hc + this.P.head3[1] + (this.look.type === 'human' ? 1.2 : 1)) * this.s; }

  refreshAll() {}
  dispose() { this.root.parent?.remove(this.root); }

  // 차에 탄 동안 캐릭터 몸 전체(얼굴·머리·옷·소품)를 감춤. root 는 그대로 둔다: 이름표·말풍선·근처 주민 수·미니맵이 root.visible 을 본다
  //  감추기 전 보이던 자식만 기억했다가 그대로 되돌림 (원래 숨어 있던 것은 계속 숨김). 같은 값으로 여러 번 불러도 됨
  setRiderHidden(hidden) {
    hidden = !!hidden;
    if (hidden === !!this.riderHidden) return;
    this.riderHidden = hidden;
    for (const c of this.root.children) {
      if (hidden) { c.userData.shownBeforeRide = c.visible; c.visible = false; }
      else if ('shownBeforeRide' in c.userData) { c.visible = c.userData.shownBeforeRide; delete c.userData.shownBeforeRide; }
    }
  }

  // state: { moving, run, air, wave, yaw, armsUp, clap, fidget }
  //  fidget: 서 있을 때 가끔 귀여운 포즈를 섞음 (팔을 직접 덮어쓰는 미니게임에서는 넘기지 않음)
  // 벤치에 앉기: animate 뒤에 다리를 앞으로 접음 (llmNpc POSES.sit 과 같은 각도) · 0..1 무게를 돌려줌 (on 이 꺼지면 천천히 폄)
  //  knee: 무릎 굽힘 (벤치 0.1 = 다리를 앞으로 뻗음 · 의자는 더 굽혀 정강이를 내림)
  seatPose(dt, on, knee = 0.1) {
    const J = this.joints;
    this.seatW = (this.seatW || 0) + ((on ? 1 : 0) - (this.seatW || 0)) * Math.min(1, dt * 8);
    if (this.seatW < 0.001 || !J?.legL) return 0;
    const w = this.seatW, mixTo = (o, v) => { o.rotation.x += (v - o.rotation.x) * w; };
    mixTo(J.legL, -1.45); mixTo(J.legR, -1.45);
    for (const k of [J.kneeL, J.kneeR]) if (k) mixTo(k, knee);
    return w;
  }
  // 헤엄치기 (수영장 · 온탕 · swim.js): animate 뒤에 — 몸은 engine · others 가 앞으로 엎드려 놓고 (swimTransform), 여기선 팔다리만
  //  팔: 자유형 (어깨 x 가 한 방향으로 계속 돎: −π 머리 앞으로 뻗음 → 물속으로 당김 → 엉덩이 옆 → 등 위로 넘겨 다시 앞) · 두 팔은 반 바퀴 엇갈림
  //  다리: 곧게 편 채 위아래로 작게 물장구 · 고개는 들어 앞을 봄 → 헤엄 자세 무게 (0 → 1)
  swimPose(dt, t, on) {
    const J = this.joints;
    this.swimW = (this.swimW || 0) + ((on ? 1 : 0) - (this.swimW || 0)) * Math.min(1, dt * 6);
    // 발밑 동그란 그림자: 엎드리면 세로로 서니 헤엄칠 땐 숨기고, 내가 숨긴 것만 되돌림 (탈것에 숨은 몸 등 다른 숨김은 건드리지 않음)
    const hide = this.swimW >= 0.05;
    if (hide !== !!this.swimHidBlob) for (const c of this.root.children) if (c.userData.blobShadow && c.visible === hide) { c.visible = !hide; this.swimHidBlob = hide; }
    if (!hide) this.swimHidBlob = false;
    if (this.swimW < 0.001 || !J?.legL) return this.swimW = 0;
    const w = this.swimW, mixTo = (o, ax, v) => { if (o) o.rotation[ax] += (v - o.rotation[ax]) * w; };
    if (on) this.swimT = (this.swimT || 0) + dt * 4.2;
    const a = this.swimT || 0, TAU = Math.PI * 2;
    const stroke = (off) => ((((a + off) % TAU) + TAU) % TAU) - Math.PI;
    const sL = stroke(0), sR = stroke(Math.PI), upL = Math.max(0, Math.sin(sL)), upR = Math.max(0, Math.sin(sR)); // up: 등 위로 넘기는 중 (물 밖)
    mixTo(J.armL, 'x', sL); mixTo(J.armR, 'x', sR);
    mixTo(J.armL, 'z', -0.32 - 0.5 * upL); mixTo(J.armR, 'z', 0.32 + 0.5 * upR); // 큰 머리를 비켜 옆으로 벌려 돌림 · 물 밖으로 넘길 땐 더 벌려 잘 보이게
    mixTo(J.elbowL, 'x', -0.2 - 0.9 * upL); mixTo(J.elbowR, 'x', -0.2 - 0.9 * upR); // 넘길 땐 팔꿈치를 높이 굽힘 (자유형)
    mixTo(J.elbowL, 'z', 0); mixTo(J.elbowR, 'z', 0);
    const kick = Math.sin(a * 2.4) * 0.32;
    mixTo(J.legL, 'x', kick); mixTo(J.legR, 'x', -kick);
    mixTo(J.kneeL, 'x', 0.12 + Math.max(0, kick) * 0.6); mixTo(J.kneeR, 'x', 0.12 + Math.max(0, -kick) * 0.6);
    mixTo(J.head, 'x', -0.55); mixTo(J.head, 'y', 0);
    mixTo(this.torso, 'x', 0);
    this.torso.position.y *= 1 - w;
    return w;
  }
  // 책상 앞에 앉아 공부하기: seatPose 뒤에 — 두 손을 앞으로 내밀어 책상 위에 얹음 · w = seatPose 무게
  //  typing: 손을 번갈아 까딱 (자판) · 아니면 한 손으로 가끔 끄적임 · 둘 다 고개를 천천히 살짝 끄덕임
  deskPose(t, w, typing = false) {
    const J = this.joints;
    if (w < 0.001 || !J?.armL) return;
    const mixTo = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * w; };
    const tapL = typing ? Math.max(0, Math.sin(t * 11)) * 0.12 : 0;
    const tapR = typing ? Math.max(0, Math.sin(t * 11 + 2)) * 0.12 : Math.max(0, Math.sin(t * 3)) * (Math.sin(t * 0.7) > 0.3 ? 0.1 : 0);
    mixTo(J.armL, 'x', DESK_ARM - tapL); mixTo(J.armR, 'x', DESK_ARM - tapR);
    mixTo(J.armL, 'z', -DESK_ARM_IN); mixTo(J.armR, 'z', DESK_ARM_IN);
    if (J.elbowL) {
      mixTo(J.elbowL, 'x', -DESK_ELBOW); mixTo(J.elbowR, 'x', -DESK_ELBOW);
      mixTo(J.elbowL, 'z', DESK_ELBOW_IN); mixTo(J.elbowR, 'z', -DESK_ELBOW_IN);
    }
    mixTo(J.head, 'x', 0.1 + Math.max(0, Math.sin(t * 1.6)) * 0.07);
    mixTo(J.head, 'y', 0);
    mixTo(this.torso, 'x', 0.06);
  }
  // 감정 표현 몸 동작 (emotes.js): animate 뒤에 — em = { id, age(초) } 또는 null (끝나면 0.25초 동안 원래 자세로)
  //  팔 · 팔꿈치 · 고개 · 몸통 · 다리를 덮어 씀 · 몸통을 숙이면 엉덩이가 제자리에 있게 몸통을 뒤로 당김 (몸통은 땅 높이를 축으로 돎)
  //  → 몸을 올릴 높이 (root 크기 곱하기 전 · 점프)
  //  wave 는 animate 의 st.wave 가 팔을 흔들고 여기선 처음에 깡충만
  emotePose(dt, t, em) {
    const J = this.joints, S = (this.emo ||= { w: 0, id: null, age: 0, yaw0: 0, eyes: false });
    if (!J?.legL) return 0;
    if (em && em.id !== S.id) { S.id = em.id; S.yaw0 = this.root.rotation.y; }
    if (em) S.age = em.age;
    S.w = THREE.MathUtils.clamp(S.w + (em ? dt / 0.15 : -dt / 0.25), 0, 1);
    const end = () => { this.torso.position.z = 0; this.torso.rotation.z = 0; if (S.eyes) { this.eyesShut = false; S.eyes = false; } };
    if (S.w === 0) { if (S.id) { end(); S.id = null; } return 0; }
    const w = S.w * S.w * (3 - 2 * S.w), a = S.age, H = !!J.elbowL, s = this.s;
    const mix = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * w; };
    const arms = (lx, lz, rx, rz) => { mix(J.armL, 'x', lx); mix(J.armL, 'z', lz); mix(J.armR, 'x', rx); mix(J.armR, 'z', rz); };
    // 팔꿈치: b 앞으로 굽힘 · o 바깥으로 벌림 (음수면 안쪽으로 모음)
    const elbows = (bl, ol, br, or) => { if (!H) return; mix(J.elbowL, 'x', -bl); mix(J.elbowL, 'z', -ol); mix(J.elbowR, 'x', -br); mix(J.elbowR, 'z', or); };
    const head = (x, y, z) => { mix(J.head, 'x', x); mix(J.head, 'y', y); mix(J.head, 'z', z); };
    const ease = (u) => { const v = THREE.MathUtils.clamp(u, 0, 1); return v * v * (3 - 2 * v); };
    const hop = (t0, len, h) => (a > t0 && a < t0 + len ? Math.sin(Math.PI * (a - t0) / len) * h : 0);
    let lift = 0, lean = null, sway = 0, eyes = false;
    switch (S.id) {
      case 'wave': lift = hop(0, 0.35, 0.12); break; // 반가워서 깡충 · 손은 animate
      case 'heart': { // 가슴 앞 손하트: 팔꿈치는 옆으로 벌리고 두 손을 가슴 앞에 모음 · 몸을 좌우로 살랑 (머리가 커서 머리 위로 올린 손은 가려짐)
        arms(-0.9, -0.7, -0.9, 0.7); elbows(1.2, -1.3, 1.2, -1.3);
        sway = Math.sin(a * 5) * 0.1; head(-0.08, 0, -sway * 0.6);
        lift = Math.max(0, Math.sin(a * 10)) * 0.02; break;
      }
      case 'laugh': { // 배를 잡고 깔깔: 두 손을 배에 · 상체를 앞뒤로 들썩 · 고개는 뒤로 · 눈 감음
        const b = Math.abs(Math.sin(a * 13));
        arms(-0.6, 0.15, -0.6, -0.15); elbows(1.4, -0.5, 1.4, -0.5);
        lean = 0.16 + b * 0.12; head(-0.32, 0, Math.sin(a * 6.5) * 0.08);
        lift = b * 0.025; eyes = true; break;
      }
      case 'wow': { // 깜짝 폴짝: 두 팔 번쩍 → 착지 후 두 손을 볼 옆에 · 몸을 살짝 뒤로
        lift = hop(0, 0.45, 0.3);
        if (a < 0.6) { arms(0, -1.65, 0, 1.65); elbows(0.1, 1.3, 0.1, 1.3); head(-0.15, 0, 0); } // 팔은 옆으로 · 아래팔을 세워 손이 머리 옆에 (W 자 · 곧게 들면 큰 머리에 가려짐)
        else { arms(-0.45, -0.85, -0.45, 0.85); elbows(1.7, -0.55, 1.7, -0.55); lean = -0.12; head(-0.18, 0, 0); }
        break;
      }
      case 'clap': { // 박수: 두 손을 앞으로 모았다 폈다
        const c = Math.abs(Math.sin(a * 9)), o = 0.15 + c * 0.45;
        arms(-1.35, o, -1.35, -o); elbows(0.35, -0.35, 0.35, -0.35);
        head(-0.05, 0, Math.sin(a * 4.5) * 0.06); lift = (1 - c) * 0.015; break;
      }
      case 'bow': { // 꾸벅: 허리를 숙였다 폄 · 팔은 옆에 붙임
        const p = a < 0.45 ? ease(a / 0.45) : a < 1.3 ? 1 : 1 - ease((a - 1.3) / 0.5);
        arms(0.05, -0.04, 0.05, 0.04); elbows(0.08, 0, 0.08, 0);
        lean = 0.6 * p; head(0.25 * p, 0, 0); break;
      }
      case 'dance': { // 춤: 박자에 맞춰 통통 · 좌우로 살랑 · 팔을 번갈아 번쩍 · 다리 번갈아 · 끝에 한 바퀴
        const b = a * 7, u = Math.sin(b);
        lift = Math.abs(u) * 0.06; sway = u * 0.12;
        arms(0, -(1.1 + 1.4 * Math.max(0, u)), 0, 1.1 + 1.4 * Math.max(0, -u)); elbows(0.5, 0.35, 0.5, 0.35);
        mix(J.legL, 'x', u * 0.25); mix(J.legR, 'x', -u * 0.25); head(0, 0, -u * 0.12);
        if (a > 2.9 && a < 3.7) this.root.rotation.y = S.yaw0 + Math.PI * 2 * ease((a - 2.9) / 0.8);
        break;
      }
      case 'hooray': { // 만세: 두 팔 번쩍 + 폴짝 두 번
        lift = hop(0, 0.45, 0.25) + hop(0.6, 0.45, 0.25);
        arms(0, -1.65, 0, 1.65); elbows(0.1, 1.3, 0.1, 1.3); head(-0.12, 0, 0); break;
      }
      case 'sad': { // 시무룩: 고개 푹 · 어깨 처짐 · 발끝으로 땅을 콕콕
        arms(-0.05, 0.05, -0.05, -0.05); elbows(0.15, -0.1, 0.15, -0.1);
        lean = 0.1; head(0.45, 0, Math.sin(a * 0.8) * 0.06);
        mix(J.legR, 'x', -0.12 - 0.12 * Math.max(0, Math.sin(a * 5))); if (J.kneeR) mix(J.kneeR, 'x', 0.5); break;
      }
      case 'sobad': { // She's so bad: 캐릭터의 오른팔(화면 왼쪽 · 모델 armL)만 가슴 앞에 접어 "둥 다다당" 3번
        const bar = a % 1, kick = (h) => { const x = bar - h; return x < 0 ? 0 : x < 0.04 ? x / 0.04 : Math.exp(-(x - 0.04) * 16); };
        const p = Math.max(kick(0), 0.75 * kick(0.5), 0.75 * kick(0.625), kick(0.75)); // 둥 · 다 · 다 · 당
        mix(J.armL, 'x', -0.75 - p * 0.2); mix(J.armL, 'z', -0.15 - p * 0.08);
        if (H) { mix(J.elbowL, 'x', -1.9 - p * 0.3); mix(J.elbowL, 'z', 0.6 - p * 0.2); }
        lean = 0.02 + p * 0.16; head(-p * 0.18, 0, 0); lift = p * 0.012; break; // 가슴을 앞으로 툭 · 고개는 앞을 봄
      }
      case 'think': { // 갸웃: 오른손은 턱에 · 왼손은 배 앞으로 받침 · 고개 기울임
        arms(-0.5, 0.2, -1.1, -0.15); elbows(1.5, -0.5, 2.1, -0.35);
        head(-0.05, -0.15, 0.22 + Math.sin(a * 1.2) * 0.04); break;
      }
    }
    if (lean !== null) mix(this.torso, 'x', lean);
    this.torso.rotation.z = sway * w;
    this.torso.position.z = -(this.P.body * s) * Math.sin(this.torso.rotation.x) * w; // 숙인 만큼 엉덩이 자리 그대로
    if (eyes || S.eyes) { this.eyesShut = eyes; S.eyes = eyes; } // 졸기(dozePose)가 매 프레임 눈 값을 다시 써서 감정 표현 중엔 매 프레임 덮어씀
    return lift * w;
  }
  // 자리 비움 졸기: animate · seatPose 뒤에 — 고개를 숙이고 아주 천천히 꾸벅꾸벅 · 눈을 감음 (깜빡임의 감은 눈 그대로)
  //  mode: 'ground' 그 자리에 털썩 주저앉음 (llmNpc POSES.doze) · 'seat' 벤치 · 의자 · 차에 앉은 그대로 고개와 눈만
  //  앉을 땐 힘이 빠지듯 빨라지며 내려앉고 바닥에서 한 번 튕김, 일어날 땐 천천히 폄
  //  → 몸을 내릴 높이 (root 크기 곱하기 전) · 'seat' 은 0
  dozePose(dt, t, on, mode = 'ground') {
    const J = this.joints, d = (this.doze ||= { p: 0, mode, hip: null });
    if (!J?.legL) return 0;
    if (on && d.p === 0) d.mode = mode; // 일어설 때는 앉을 때 모양 그대로 되돌림
    d.p = THREE.MathUtils.clamp(d.p + (on ? dt / 0.5 : -dt / 0.9), 0, 1);
    this.eyesShut = on && d.p > 0.35;
    if (d.p === 0) return 0;
    const w = on ? d.p * d.p : d.p * d.p * (3 - 2 * d.p);
    const mixTo = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * w; };
    const sway = Math.sin(t * 0.45 + this.s * 30); // 사람마다 조금씩 다르게
    mixTo(J.head, 'x', 0.42 + (0.5 + 0.5 * Math.sin(t * 0.9)) * 0.14 + Math.max(0, Math.sin(t * 0.31)) ** 8 * 0.12); // 가끔 고개가 툭 더 떨어짐
    mixTo(J.head, 'y', 0);
    mixTo(J.head, 'z', sway * 0.07);
    mixTo(this.torso, 'x', DOZE_LEAN - 0.02 + Math.sin(t * 0.9) * 0.02);
    if (d.mode !== 'ground') return 0;
    // 다리는 앞으로 털썩 뻗음 (살짝 벌어짐 · 무릎을 굽히면 종아리가 땅을 파고들어 거의 폄) · 팔은 힘 빠져 무릎 쪽으로 늘어짐
    for (const [j, ax, v] of DOZE_LEGS(J)) mixTo(j, ax, v);
    mixTo(J.armL, 'x', -0.35); mixTo(J.armR, 'x', -0.35);
    mixTo(J.armL, 'z', -0.22); mixTo(J.armR, 'z', 0.22);
    if (J.elbowL) {
      mixTo(J.elbowL, 'x', -0.45); mixTo(J.elbowR, 'x', -0.45);
      mixTo(J.elbowL, 'z', -0.1); mixTo(J.elbowR, 'z', 0.1);
    }
    if (d.hip === null) d.hip = this.dozeDrop();
    return d.hip * w;
  }
  // 바닥에 주저앉을 때 내릴 높이 (root 크기 곱하기 전): 다리 · 몸통을 앉은 자세로 잠깐 돌려서
  //  몸통(바지 · 치마 · 코스튬 껍질 포함) · 다리 · 신발 중 가장 낮은 점이 바닥에 막 닿는 만큼 (팔 · 머리 · 그림자는 뺌)
  dozeDrop() {
    const J = this.joints, k = this.root.scale.y || 1, legs = DOZE_LEGS(J);
    const keep = [...legs.map(([j, ax]) => [j, ax, j.rotation[ax]]), [this.torso, 'x', this.torso.rotation.x]];
    for (const [j, ax, v] of legs) j.rotation[ax] = v;
    this.torso.rotation.x = DOZE_LEAN;
    this.root.updateMatrixWorld(true);
    const skip = new Set([J.armL, J.armR, J.head]), box = new THREE.Box3(), part = new THREE.Box3();
    this.root.traverse((o) => {
      if (!o.isMesh || !o.visible || o.parent === this.root) return; // root 바로 아래 = 발밑 그림자
      for (let p = o.parent; p && p !== this.root; p = p.parent) if (skip.has(p)) return;
      box.union(part.setFromObject(o));
    });
    for (const [j, ax, v] of keep) j.rotation[ax] = v;
    this.root.updateMatrixWorld(true);
    return box.isEmpty() ? 0 : Math.max(0, (box.min.y - this.root.position.y) / k);
  }
  // 서 있을 때 엉덩이(다리 관절) 높이 (발바닥 기준 · 앉을 때 몸을 내릴 만큼)
  hipHeight() {
    const J = this.joints;
    if (!J?.legL) return 0;
    this.root.updateMatrixWorld(true);
    const v = J.legL.getWorldPosition(this.root.position.clone());
    return Math.max(0, v.y - this.root.position.y);
  }
  // 의자에 앉을 때 좌석 윗면에서 발밑(root)까지 내릴 높이: 엉덩이가 판 위 (벤치 앉기와 같은 +0.03)
  //  전신 코스튬(새우튀김)은 정강이까지 덮은 껍질이 판을 뚫지 않게 껍질 밑바닥을 판에 얹음 (그만큼 높이 앉음)
  seatDrop() {
    const hip = this.hipHeight() - 0.03;
    return this.outfit?.costume ? Math.min(hip, TEMPURA[0][1] * this.s) : hip;
  }
  animate(dt, t, st = {}) {
    const k = 1 - Math.exp(-dt * 14);
    const J = this.joints;
    const lerp = (obj, prop, v) => { obj[prop] += (v - obj[prop]) * k; };
    if (st.yaw !== undefined) {
      let d = st.yaw - this.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * (1 - Math.exp(-dt * 12));
    }
    const s = this.s;
    let legA = 0, armA = 0, bob = 0, lean = 0, headY = 0, headX = 0, headZ = 0, armZ = 0.12 + this.armOut, armRZ = null, armRX = null;
    // 머리가 커서 팔을 앞·위로 곧게 들면 손이 얼굴에 묻힘 → 점프는 조금 덜 들고 옆으로 벌림,
    //  만세는 머리카락 아랫단 밑으로 크게 벌림 (단발이 가장 넓어 손이 닿는 거리보다 넓음)
    const airX = -1.9;
    if (st.air) {
      legA = 0.5; armRX = airX;
      J.armL.rotation.x += (airX - J.armL.rotation.x) * k;
      armZ = 0.6;
      lean = -0.08;
    } else if (st.moving) {
      this.phase += dt * (st.run ? 15 : 10) * (st.fast || 1); // fast: 커피 각성 (걷는 속도 배율만큼 발도 빠르게)
      const amp = st.run ? 0.95 : 0.7;
      legA = Math.sin(this.phase) * amp;
      armA = -Math.sin(this.phase) * amp * 0.85;
      bob = Math.abs(Math.cos(this.phase)) * (st.run ? 1.2 : 0.8) * s;
      lean = st.run ? 0.14 : 0.05;
      headX = st.run ? -0.08 : 0;
      this.idleT = 0;
    } else {
      this.idleT += dt;
      if (!st.dozing) {
        bob = Math.sin(t * 2.4) * 0.15 * s;
        armZ = 0.12 + this.armOut + Math.sin(t * 2.4) * 0.03;
        // 크게 둘러보다 살짝만 보는 쪽으로 천천히 넘어감 (한 번에 바꾸면 13초쯤마다 고개가 툭 꺾여 몸이 흔들려 보임)
        headY = Math.sin(t * 0.6) * 0.25 * (0.2 + 0.8 * THREE.MathUtils.smoothstep(Math.sin(t * 0.23), -0.4, 0.4));
        headZ = Math.sin(t * 1.4) * 0.05;
      }
    }
    // 사람 손 흔들기: 위팔은 옆으로 들고 팔꿈치를 굽혀 아래팔만 좌우로 (동물은 팔 전체를 머리 위로)
    const H = !!J.elbowL;
    if (st.wave) { armRZ = H ? 1.2 : 2.7 + Math.sin(t * 12) * 0.35; armRX = H ? -0.15 : 0; }
    if (st.work) { armA = -.45; armRX = -.7 + Math.sin(t * 12) * .45; armRZ = .15; armZ = .15; lean = .09; headX = .12; }
    if (st.armsUp) { armA = 0; armRX = 0; armZ = 1.8; armRZ = 1.8; }
    if (st.clap !== undefined) { const a = 0.15 + st.clap * 0.45; armA = -1.35; armRX = -1.35; armZ = -a; armRZ = -a; }

    lerp(J.legL.rotation, 'x', st.air ? -legA : legA);
    lerp(J.legR.rotation, 'x', st.air ? legA * 0.3 : -legA);
    if (!st.air) lerp(J.armL.rotation, 'x', armA);
    lerp(J.armR.rotation, 'x', armRX !== null ? armRX : -armA);
    lerp(J.armL.rotation, 'z', -armZ);
    lerp(J.armR.rotation, 'z', armRZ !== null ? armRZ : armZ);
    if (st.armsUp) J.armL.rotation.x = 0;
    // 갸웃은 현재 머리 각도를 덮어쓰지 않고 목표에 합친 뒤 한 번만 보간한다.
    if (H) headZ = this.animateLimbs(dt, t, st, k, { legA, armA, idle: !st.air && !st.moving, headZ });
    lerp(J.head.rotation, 'y', headY);
    lerp(J.head.rotation, 'x', headX);
    lerp(J.head.rotation, 'z', headZ);
    lerp(this.torso.rotation, 'x', lean);
    this.torso.position.y += (bob - this.torso.position.y) * k;
    this.blinkT -= dt;
    const blink = this.eyesShut || this.blinkT < 0.12 ? 0.15 : 1; // eyesShut: 자리 비움 졸기 (dozePose)
    if (this.blinkT < 0) this.blinkT = 2.5 + Math.random() * 3;
    for (const e of this.eyes) e.scale.y = blink;
    if (this.face) this.face.material = blink < 1 ? this.faceClosed : this.faceOpen;
    for (const e of this.ears) e.rotation.x = Math.sin(t * 2.6 + this.s * 40) * 0.12;
    if (this.tail) this.tail.rotation.y = Math.sin(t * 3) * 0.5;
    if (this.halo) this.halo.position.y = this.haloY + Math.sin(t * 1.7) * 0.28 * s; // 천사의 링이 둥실
  }

  // 사람 팔꿈치·무릎 (어깨·엉덩이는 animate 에서 돌림)
  //  팔꿈치: x 음수 = 아래팔을 앞으로 굽힘, z = 바깥으로 벌림 · 무릎: x 양수 = 종아리를 뒤로 굽힘
  animateLimbs(dt, t, st, k, { legA, armA, idle, headZ }) {
    const J = this.joints, f = this.fidget;
    const lerp = (obj, prop, v) => { obj[prop] += (v - obj[prop]) * k; };
    let bendL = 0.25, bendR = 0.25, outL = 0.34, outR = 0.34, kneeL = 0.03, kneeR = 0.06;
    if (st.air) { bendL = bendR = 0.45; kneeL = 0.75; kneeR = 0.3; }
    else if (st.moving) {
      // 앞으로 올 때 더, 뒤로 갈 때 덜 굽힘 · 발이 뒤로 갈 때 무릎이 굽었다가 앞으로 나오며 펴짐
      const amp = st.run ? 0.95 : 0.7, base = st.run ? 0.75 : 0.3, swing = st.run ? 0.7 : 0.55;
      bendL = base + swing * Math.max(0, -armA) / (amp * 0.85);
      bendR = base + swing * Math.max(0, armA) / (amp * 0.85);
      outL = outR = 0.15;
      const kb = st.run ? 1.2 : 0.85;
      kneeL = 0.12 + kb * Math.max(0, legA) / amp;
      kneeR = 0.12 + kb * Math.max(0, -legA) / amp;
    }
    if (st.wave) { bendR = 0; outR = 1.55 + Math.sin(t * 12) * 0.45; }
    if (st.work) { bendL = .8; bendR = .7 + Math.sin(t * 12) * .25; outL = outR = .08; }
    if (st.armsUp) { bendL = bendR = 0.2; outL = outR = 0; }
    if (st.clap !== undefined) { bendL = bendR = 0.35; outL = outR = -0.35; }

    // 가끔 섞는 포즈: 한쪽 무릎 굽히기 · 손 들기 · 두 손 모으기 · 발 뒤로 들고 갸웃
    const free = st.fidget && idle && !st.wave && !st.work && !st.armsUp && st.clap === undefined;
    if (free) {
      f.t -= dt;
      if (f.t < 0) {
        if (f.pose) { f.pose = 0; f.t = 3 + Math.random() * 4; }
        else { f.pose = 1 + Math.floor(Math.random() * 4); f.cur = f.pose; f.t = 2 + Math.random() * 1.5; }
      }
    } else f.pose = 0;
    f.w += ((f.pose ? 1 : 0) - f.w) * Math.min(1, dt * 4);
    const w = f.w;
    if (w > 0.001) {
      const A = J.armL.rotation, B = J.armR.rotation, mix = (v, to) => v + (to - v) * w;
      if (f.cur === 1) { J.legL.rotation.x = mix(J.legL.rotation.x, -0.22); kneeL = mix(kneeL, 1.0); headZ = mix(headZ, 0.1); }
      else if (f.cur === 2) { B.x = mix(B.x, -0.2); B.z = mix(B.z, 0.85); bendR = mix(bendR, 0.3); outR = mix(outR, 1.35); }
      else if (f.cur === 3) {
        A.x = mix(A.x, -0.35); B.x = mix(B.x, -0.35); A.z = mix(A.z, 0); B.z = mix(B.z, 0);
        bendL = mix(bendL, 0.95); bendR = mix(bendR, 0.95); outL = mix(outL, -0.6); outR = mix(outR, -0.6);
      } else if (f.cur === 4) { kneeR = mix(kneeR, 0.9); J.legR.rotation.x = mix(J.legR.rotation.x, 0.08); headZ = mix(headZ, -0.16); }
    }
    lerp(J.elbowL.rotation, 'x', -bendL); lerp(J.elbowL.rotation, 'z', -outL);
    lerp(J.elbowR.rotation, 'x', -bendR); lerp(J.elbowR.rotation, 'z', outR);
    lerp(J.kneeL.rotation, 'x', kneeL); lerp(J.kneeR.rotation, 'x', kneeR);
    return headZ;
  }
}

// HUD·꾸미기 화면 동그란 얼굴 그림
// only: 한 부위 이름(brows · eyes · nose · mouth · cheek)이면 옷장 얼굴 칸처럼 민머리에 그 부위만 크게 (머리카락 · 모자 · 소품 없이)
const PART_ZOOM = { brows: 1.9, eyes: 1.8, nose: 2.6, mouth: 2.8, cheek: 1.7 };
export function drawPortrait(lookIn, canvas, only = null) {
  const look = normalizeLook(lookIn);
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const fur = look.type === 'human' ? look.skin : look.fur;
  const cx = W / 2, cy = H * 0.56, r = W * 0.36;
  ctx.fillStyle = fur;
  if (look.type === 'bunny') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.4, cy - r * 1.1, r * 0.22, r * 0.55, sx * -0.14, 0, 7); ctx.fill(); }
  if (look.type === 'cat') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sx * r * 0.85, cy - r * 0.45); ctx.lineTo(cx + sx * r * 0.55, cy - r * 1.15); ctx.lineTo(cx + sx * r * 0.15, cy - r * 0.8); ctx.fill(); }
  if (look.type === 'bear') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.65, cy - r * 0.75, r * 0.3, 0, 7); ctx.fill(); }
  if (look.type === 'human' && !only) {
    ctx.fillStyle = look.hair;
    const st = look.hairStyle;
    if (st === 'long') ctx.fillRect(cx - r * 1.02, cy - r * 0.1, r * 2.04, r * 1.25);
    if (st === 'bob' || st === 'bowlcut' || st === 'twintail') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.85, cy + r * 0.2, r * 0.3, r * 0.6, 0, 0, 7); ctx.fill(); }
    if (st === 'twintail') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 1.2, cy - r * 0.15, r * 0.26, r * 0.6, sx * -0.35, 0, 7); ctx.fill(); }
    if (st === 'braidtwin') for (const sx of [-1, 1]) { for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.ellipse(cx + sx * r * (0.88 - i * 0.03), cy + r * (0.35 + i * 0.24), r * 0.17, r * 0.13, sx * 0.5 * (i % 2 ? 1 : -1), 0, 7); ctx.fill(); } }
    if (st === 'pomade') { ctx.beginPath(); ctx.ellipse(cx + r * 0.2, cy - r * 0.85, r * 0.62, r * 0.28, 0.12, 0, 7); ctx.fill(); } // 넘긴 쪽 이마 위 볼륨
    if (st === 'buns') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.7, cy - r * 0.95, r * 0.36, 0, 7); ctx.fill(); }
    if (st === 'ponytail') { ctx.beginPath(); ctx.ellipse(cx + r * 1.0, cy - r * 0.1, r * 0.25, r * 0.55, -0.4, 0, 7); ctx.fill(); }
    if (CURTAINS[st]) { const w = st === 'wavyFull' ? 1.14 : 1.04; ctx.fillRect(cx - r * w, cy - r * 0.1, r * 2 * w, r * (st === 'longStraight' ? 1.5 : 1.35)); }
    if (st === 'rollcurl') for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.98, cy - r * 0.02 + i * r * 0.3, r * 0.21, 0, 7); ctx.fill(); }
    if (st === 'bubble') for (const sx of [-1, 1]) { for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.92, cy + r * (0.28 + i * 0.27), r * 0.15, 0, 7); ctx.fill(); } ctx.beginPath(); ctx.moveTo(cx + sx * r * 0.92, cy + r * 0.95); ctx.lineTo(cx + sx * r * 0.76, cy + r * 1.2); ctx.lineTo(cx + sx * r * 1.08, cy + r * 1.2); ctx.fill(); }
  }
  ctx.fillStyle = fur;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  if (look.type === 'human' && !only) {
    ctx.fillStyle = look.hair;
    const thin = look.hairStyle === 'buzz';
    ctx.beginPath(); ctx.arc(cx, cy - r * 0.05, r * 1.02, Math.PI * (thin ? 1.12 : 1.02), Math.PI * (thin ? 1.88 : 1.98)); ctx.fill();
    if (look.hairStyle === 'curly') for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(cx + (i - 3) * r * 0.32, cy - r * 0.85 - (i % 2) * r * 0.12, r * 0.24, 0, 7); ctx.fill(); }
    if (look.hairStyle === 'bubble' || look.hairStyle === 'rollcurl' || look.hairStyle === 'twintail' || look.hairStyle === 'braidtwin') ctx.fillRect(cx - r * 0.95, cy - r * 0.55, r * 1.9, r * 0.32); // 일자 앞머리
  }
  const hat = !only && look.hat !== 'none' ? (wearItem(look.hat) || null) : null;
  if (hat) {
    const c = hat.colors;
    ctx.fillStyle = c[0];
    if (hat.style === 'boater') { ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.62, r * 1.45, r * 0.2, 0, 0, 7); ctx.fill(); ctx.fillRect(cx - r * 0.75, cy - r * 1.2, r * 1.5, r * 0.58); ctx.fillStyle = c[1]; ctx.fillRect(cx - r * 0.75, cy - r * 0.84, r * 1.5, r * 0.18); }
    else if (hat.style === 'straw') { ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.62, r * 1.45, r * 0.22, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.85, r * 0.78, r * 0.42, 0, Math.PI, 0); ctx.fill(); ctx.fillStyle = look.ribbon || c[1]; ctx.fillRect(cx - r * 0.78, cy - r * 0.8, r * 1.56, r * 0.15); }
    else if (hat.style === 'cap' || hat.style === 'beanie') { ctx.beginPath(); ctx.arc(cx, cy - r * 0.35, r * 1.02, Math.PI, 0); ctx.fill(); if (hat.style === 'cap') { ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.35, r * 0.75, r * 0.15, 0, 0, 7); ctx.fill(); } else { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy - r * 1.42, r * 0.2, 0, 7); ctx.fill(); } }
    else if (hat.style === 'propcap') { for (let i = 0; i < 3; i++) { ctx.fillStyle = c[i]; ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.35); ctx.arc(cx, cy - r * 0.35, r * 1.02, Math.PI + (i * Math.PI) / 3, Math.PI + ((i + 1) * Math.PI) / 3); ctx.closePath(); ctx.fill(); } ctx.fillStyle = c[4] || '#3a5fd9'; ctx.fillRect(cx - r * 0.06, cy - r * 1.62, r * 0.12, r * 0.3); ctx.beginPath(); ctx.ellipse(cx, cy - r * 1.62, r * 0.7, r * 0.1, 0, 0, 7); ctx.fill(); }
    else if (hat.style === 'ribbonband') { for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.32, cy - r * 1.12, r * 0.32, r * 0.22, -sx * 0.45, 0, 7); ctx.fill(); } ctx.beginPath(); ctx.arc(cx, cy - r * 1.05, r * 0.13, 0, 7); ctx.fill(); }
    else if (hat.style === 'flowerpin') { for (const [dx, dy, col] of [[0.3, -0.95, c[0]], [0.52, -0.82, c[1]], [0.42, -1.1, c[3] || c[0]]]) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + r * dx, cy + r * dy, r * 0.13, 0, 7); ctx.fill(); } }
    else if (hat.style === 'knitbeanie') { ctx.beginPath(); ctx.arc(cx, cy - r * 0.35, r * 1.02, Math.PI, 0); ctx.fill(); ctx.fillRect(cx - r * 1.04, cy - r * 0.55, r * 2.08, r * 0.3); }
    else if (hat.style === 'beret') { ctx.beginPath(); ctx.ellipse(cx + r * 0.08, cy - r * 0.82, r * 1.25, r * 0.48, -0.12, 0, 7); ctx.fill(); ctx.fillRect(cx - r * 0.98, cy - r * 0.62, r * 1.96, r * 0.16); }
    else if (hat.style === 'tiara') { ctx.beginPath(); ctx.moveTo(cx - r * 0.32, cy - r * 0.92); for (let i = 0; i <= 4; i++) { ctx.lineTo(cx - r * 0.32 + i * r * 0.16, cy - r * (i % 2 ? 1.05 : 1.3)); } ctx.lineTo(cx + r * 0.32, cy - r * 0.92); ctx.fill(); }
    else if (hat.style === 'halo') { ctx.strokeStyle = c[0]; ctx.lineWidth = r * 0.11; ctx.beginPath(); ctx.ellipse(cx, cy - r * 1.3, r * 0.62, r * 0.17, 0, 0, 7); ctx.stroke(); }
    else if (hat.style === 'bigbow') { for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.36, cy - r * 1.12, r * 0.36, r * 0.24, sx * 0.3, 0, 7); ctx.fill(); } ctx.beginPath(); ctx.arc(cx, cy - r * 1.1, r * 0.15, 0, 7); ctx.fill(); }
    else if (hat.style === 'bow') { ctx.beginPath(); ctx.ellipse(cx + r * 0.55, cy - r * 0.85, r * 0.3, r * 0.18, 0.4, 0, 7); ctx.ellipse(cx + r * 0.95, cy - r * 0.65, r * 0.3, r * 0.18, 0.4, 0, 7); ctx.fill(); }
    else if (hat.style === 'crown') for (let i = 0; i < 7; i++) { ctx.fillStyle = c[i % c.length]; ctx.beginPath(); ctx.arc(cx + (i - 3) * r * 0.3, cy - r * 0.92 + Math.abs(i - 3) * r * 0.07, r * 0.14, 0, 7); ctx.fill(); }
    else if (['catbeanie', 'stripecat', 'bunnybeanie', 'bearbeanie', 'bearhood', 'bearfurhood'].includes(hat.style)) {
      // 퍼 비니 + 고양이 귀 / 옆으로 뻗은 귀 / 늘어진 리본
      for (const sx of [-1, 1]) {
        ctx.fillStyle = hat.style === 'bunnybeanie' ? c[1] || c[0] : c[0];
        ctx.beginPath();
        if (hat.style === 'bearbeanie' || hat.style === 'bearhood' || hat.style === 'bearfurhood') ctx.arc(cx + sx * r * 0.72, cy - r * 1.2, r * 0.26, 0, 7);
        else if (hat.style === 'catbeanie') { ctx.moveTo(cx + sx * r * 0.85, cy - r * 0.95); ctx.lineTo(cx + sx * r * 0.62, cy - r * 1.6); ctx.lineTo(cx + sx * r * 0.25, cy - r * 1.15); }
        else if (hat.style === 'stripecat') { ctx.moveTo(cx + sx * r * 0.85, cy - r * 0.95); ctx.lineTo(cx + sx * r * 0.62, cy - r * 1.6); ctx.lineTo(cx + sx * r * 0.25, cy - r * 1.15); }
        else ctx.ellipse(cx + sx * r * 0.45, cy - r * 1.5, r * 0.2, r * 0.55, -sx * 0.28, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = c[0]; ctx.beginPath(); ctx.arc(cx, cy - r * 0.35, r * 1.06, Math.PI, 0); ctx.fill();
      if (hat.style === 'stripecat') { ctx.fillStyle = c[1]; for (const k of [0.55, 0.85]) ctx.fillRect(cx - r * 0.95, cy - r * (0.35 + k), r * 1.9, r * 0.12); }
      ctx.fillStyle = shade(c[0], -0.06); ctx.fillRect(cx - r * 1.06, cy - r * 0.45, r * 2.12, r * 0.22);
    }
  }
  ctx.fillStyle = '#2b1d14'; ctx.strokeStyle = '#2b1d14'; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
  // 새 눈은 얼굴에서는 사진 비율로 줄여 그리지만, 카드(only)에서는 모양이 잘 보이게 덜 줄임
  const fit = (k) => (only ? Math.min(1.05, k * 1.3) : k);
  // 한 부위를 (x, y) 를 가운데로 그림 · only 면 다른 부위는 건너뛰고 그 부위만 키움
  const part = (name, x, y, draw) => {
    if (only && only !== name) return;
    const k = only ? PART_ZOOM[name] : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y); draw(); ctx.restore();
  };
  // 하트 (아래가 뾰족) · 얼굴 그림(drawFace)과 같은 모양을 작게
  const heart = (x, y, s, fill) => {
    ctx.beginPath(); ctx.moveTo(x, y + 0.45 * s);
    ctx.bezierCurveTo(x - 1.1 * s, y - 0.2 * s, x - 0.5 * s, y - 1.0 * s, x, y - 0.45 * s);
    ctx.bezierCurveTo(x + 0.5 * s, y - 1.0 * s, x + 1.1 * s, y - 0.2 * s, x, y + 0.45 * s);
    ctx.fillStyle = fill; ctx.fill();
  };
  const stroke = (w, col, path) => { ctx.beginPath(); path(); ctx.lineWidth = r * w; ctx.strokeStyle = col; ctx.stroke(); };
  const ell = (x, y, rx, ry, fill, a0 = 0, a1 = 7) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, a0, a1); ctx.fillStyle = fill; ctx.fill(); };
  // 눈 (기본 · 성형외과 eyeItem: 별빛 · 속눈썹 · 하트 · 시크)
  const eye = (sx, kind) => {
    const x = cx + sx * r * 0.34, y = cy + r * 0.08, ink = '#2b1d14';
    part('eyes', x, y, () => {
      if (kind === 'smile') stroke(0.09, ink, () => ctx.arc(x, y + r * 0.06, r * 0.12, Math.PI * 1.15, Math.PI * 1.85));
      else if (kind === 'sleepy') stroke(0.09, ink, () => { ctx.moveTo(x - r * 0.12, y); ctx.lineTo(x + r * 0.12, y); });
      else if (kind === 'heart') heart(x, y + r * 0.02, r * 0.17, '#ff5a7a');
      else if (kind === 'cool') { ell(x, y - r * 0.02, r * 0.14, r * 0.13, ink, 0, Math.PI); stroke(0.05, ink, () => { ctx.moveTo(x - r * 0.16, y - r * 0.02); ctx.lineTo(x + r * 0.16, y - r * 0.02); }); }
      else if (kind === 'acorn' || kind === 'acornGreen') { // "e" 모양: 위쪽 구멍 + 오른쪽 가운데 틈 (두 눈 같은 방향)
        ctx.save(); ctx.translate(x, y); ctx.scale(fit(0.82), fit(0.82)); ctx.translate(-x, -y); // 사진 비율 (두 눈 사이 대비 너비 0.34)
        ell(x, y, r * 0.14, r * 0.2, kind === 'acorn' ? '#cf9b74' : '#919f7c');
        ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, r * 0.145, r * 0.205, 0, 0, 7); ctx.clip(); // 구멍 · 틈은 피부색으로 (작은 그림은 피부와 한 캔버스)
        ell(x, y - r * 0.055, r * 0.052, r * 0.04, fur);
        ctx.beginPath(); ctx.moveTo(x + r * 0.06, y + r * 0.01); ctx.lineTo(x + r * 0.16, y - r * 0.022); ctx.lineTo(x + r * 0.16, y + r * 0.045); ctx.closePath(); ctx.fillStyle = fur; ctx.fill();
        ctx.restore();
        ctx.restore();
      }
      else if (kind === 'beam' || kind === 'grin') { // 가운데가 두꺼운 ∩ · 바깥쪽이 살짝 올라감
        ctx.save(); ctx.translate(x, y); ctx.scale(fit(0.8), fit(0.8)); ctx.translate(-x, -y); // 사진 비율 (두 눈 사이 대비 너비 0.34)
        const [w, h, t] = kind === 'beam' ? [0.15, 0.08, 0.055] : [0.13, 0.095, 0.065];
        ctx.save(); ctx.translate(x, y + r * 0.06); ctx.rotate(-sx * (kind === 'beam' ? 0.12 : 0.2));
        ctx.beginPath(); ctx.ellipse(0, 0, r * w, r * h, 0, Math.PI, Math.PI * 2); ctx.ellipse(0, 0, r * w * 0.94, r * (h - t), 0, Math.PI * 2, Math.PI, true);
        ctx.fillStyle = kind === 'beam' ? '#886d5a' : '#886e5b'; ctx.fill(); ctx.restore();
        ctx.restore();
      }
      else if (kind === 'calm' || kind === 'dreamy') { // 볼록한 눈두덩 + 아래쪽 ︶
        ctx.save(); ctx.translate(x, y); ctx.scale(fit(0.74), fit(0.74)); ctx.translate(-x, -y); // 사진 비율 (두 눈 사이 대비 너비 0.34)
        ctx.beginPath(); ctx.ellipse(x, y, r * 0.16, r * 0.13, 0, Math.PI, Math.PI * 2); ctx.ellipse(x, y, r * 0.16, r * 0.03, 0, 0, Math.PI);
        ctx.fillStyle = kind === 'calm' ? 'rgba(150,100,60,0.15)' : 'rgba(205,150,100,0.34)'; ctx.fill();
        stroke(kind === 'calm' ? 0.045 : 0.03, kind === 'calm' ? '#846a57' : '#917560', () => ctx.ellipse(x, y, r * 0.16, r * 0.035, 0, Math.PI * 0.02, Math.PI * 0.98));
        if (kind === 'dreamy') for (const side of [-1, 1]) stroke(0.022, '#917560', () => { ctx.moveTo(x + side * sx * r * 0.155, y + r * 0.006); ctx.quadraticCurveTo(x + side * sx * r * 0.2, y, x + side * sx * r * 0.21, y - r * 0.035); });
        ctx.restore();
      }
      else if (kind === 'drowsy' || kind === 'smug') { // 볼록한 눈두덩 + 둥근 윗눈꺼풀 선(끝이 아래로 말림)이 눈동자 위를 덮음
        ctx.save(); ctx.translate(x, y); ctx.scale(fit(0.7), fit(0.7)); ctx.translate(-x, -y); // 사진 비율 (두 눈 사이 대비 너비 0.34)
        const [col, rim, inner, hook] = kind === 'drowsy' ? ['#c6c7d3', '#a2a1ae', '#b0b2c2', [0.03, 0.06]] : ['#cd9f7a', '#b08262', '#e2bc98', [0.065, 0.025]];
        const ly = y - r * 0.02, lid = () => { ctx.moveTo(x - sx * r * 0.18, ly + r * 0.025); ctx.quadraticCurveTo(x, ly - r * 0.085, x + sx * r * 0.18, ly + r * 0.025); };
        ctx.beginPath(); ctx.ellipse(x, ly, r * 0.18, r * 0.15, 0, Math.PI, Math.PI * 2); ctx.fillStyle = 'rgba(205,150,100,0.34)'; ctx.fill();
        ctx.save(); ctx.beginPath(); lid(); ctx.lineTo(x + sx * r * 0.18, y + r * 0.3); ctx.lineTo(x - sx * r * 0.18, y + r * 0.3); ctx.closePath(); ctx.clip();
        ell(x, y + r * 0.05, r * 0.13, r * 0.14, rim); ell(x, y + r * 0.05, r * 0.105, r * 0.115, col); ell(x, y + r * 0.065, r * 0.055, r * 0.065, inner);
        ell(x + sx * r * 0.045, y + r * 0.01, r * 0.025, r * 0.025, '#ffffff');
        ctx.restore();
        const line = kind === 'drowsy' ? '#8e7765' : '#8d6f58';
        stroke(0.04, line, lid);
        for (const [side, len] of [[-1, hook[0]], [1, hook[1]]]) stroke(0.03, line, () => { ctx.moveTo(x + side * sx * r * 0.175, ly + r * 0.022); ctx.quadraticCurveTo(x + side * sx * r * 0.19, ly + r * 0.025, x + side * sx * r * 0.19, ly + r * 0.025 + r * len); });
        ctx.restore();
      }
      else if (kind === 'doe') { // 테두리 안 흰자 + 코 쪽 큰 회녹색 눈동자 + 윗속눈썹 · 바깥 끝 속눈썹
        ell(x, y, r * 0.14, r * 0.165, '#57331f'); ell(x, y, r * 0.118, r * 0.143, '#fbf6f0');
        ell(x - sx * r * 0.018, y - r * 0.008, r * 0.105, r * 0.135, '#4a5040'); ell(x + sx * r * 0.02, y + r * 0.03, r * 0.035, r * 0.04, 'rgba(150,155,150,0.85)');
        stroke(0.045, '#3e1f12', () => ctx.ellipse(x, y + r * 0.005, r * 0.15, r * 0.15, 0, Math.PI * 1.08, Math.PI * 1.92));
        stroke(0.025, '#3e1f12', () => { ctx.moveTo(x + sx * r * 0.13, y - r * 0.07); ctx.lineTo(x + sx * r * 0.19, y - r * 0.11); });
      }
      else if (kind === 'sassy') { // 크림빛 눈두덩 + 흰자 없는 납작한 남색 반달 + 가는 일자 눈꺼풀 선 + 반사광 둘
        const yl = y - r * 0.06;
        ctx.beginPath(); ctx.ellipse(x, yl, r * 0.14, r * 0.11, 0, Math.PI, Math.PI * 2); ctx.fillStyle = 'rgba(255,250,236,0.55)'; ctx.fill();
        ctx.save(); ctx.beginPath(); ctx.moveTo(x - r * 0.14, yl); ctx.ellipse(x, yl, r * 0.14, r * 0.17, 0, Math.PI, 0, true); ctx.closePath(); ctx.fillStyle = '#3a4196'; ctx.fill(); ctx.clip();
        ell(x - r * 0.02, yl + r * 0.06, r * 0.035, r * 0.027, '#ffffff'); ell(x + r * 0.04, yl + r * 0.115, r * 0.015, r * 0.015, '#ffffff');
        ctx.restore();
        stroke(0.018, '#5a3428', () => { ctx.moveTo(x - sx * r * 0.145, yl + r * 0.004); ctx.quadraticCurveTo(x, yl - r * 0.014, x + sx * r * 0.15, yl - r * 0.002); ctx.quadraticCurveTo(x + sx * r * 0.19, yl, x + sx * r * 0.205, yl - r * 0.03); });
      }
      else if (kind === 'glance') { // 진한 테두리 + 회백색 흰자 + 한쪽으로 쏠린 단색 갈색 눈동자 · 작은 동공 (두 눈 같은 방향) + 바깥 위 작은 속눈썹 둘
        ell(x, y, r * 0.146, r * 0.136, '#e6e6eb');
        ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, r * 0.146, r * 0.136, 0, 0, 7); ctx.clip();
        ell(x + r * 0.056, y, r * 0.116, r * 0.112, '#7d5545'); ell(x + r * 0.048, y + r * 0.004, r * 0.026, r * 0.028, '#3d2a22');
        ctx.restore();
        stroke(0.022, '#563628', () => ctx.ellipse(x, y, r * 0.146, r * 0.136, 0, 0, 7));
        for (const k of [0, 1]) stroke(0.012, '#563628', () => { const px = x + sx * r * (0.12 + k * 0.022), py = y - r * (0.085 - k * 0.06); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + sx * r * 0.03, py + r * 0.005, px + sx * r * 0.037, py - r * 0.018); });
      }
      else if (kind === 'sage') { // 동그란 흰자 + 큰 초록 눈동자 + 가는 윗눈꺼풀 선 · 바깥 끝 속눈썹 한 가닥 · 바깥쪽 아래 선
        ell(x, y, r * 0.14, r * 0.125, '#f7f4ee');
        ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, r * 0.14, r * 0.125, 0, 0, 7); ctx.clip();
        ell(x - sx * r * 0.012, y - r * 0.015, r * 0.09, r * 0.1, '#718c77'); ell(x - sx * r * 0.012, y - r * 0.015, r * 0.034, r * 0.038, '#3e5446');
        ctx.restore();
        stroke(0.03, '#5a3328', () => ctx.ellipse(x, y + r * 0.004, r * 0.143, r * 0.13, 0, sx > 0 ? Math.PI : Math.PI * 1.1, sx > 0 ? Math.PI * 1.9 : Math.PI * 2));
        stroke(0.022, '#5a3328', () => { ctx.moveTo(x + sx * r * 0.136, y - r * 0.036); ctx.quadraticCurveTo(x + sx * r * 0.175, y - r * 0.04, x + sx * r * 0.195, y - r * 0.095); });
        stroke(0.016, '#6b4636', () => ctx.ellipse(x, y, r * 0.14, r * 0.125, 0, sx > 0 ? Math.PI * 1.92 : Math.PI * 0.62, sx > 0 ? Math.PI * 2.38 : Math.PI * 1.08));
      }
      else if (kind === 'mongle') { // 크고 동그란 검은 눈 + 왼쪽 위 흰 반사광 + 오른쪽 아래 회색 초승달
        ell(x, y, r * 0.15, r * 0.15, '#0d0b0b'); ell(x - r * 0.075, y - r * 0.03, r * 0.03, r * 0.034, '#ffffff');
        stroke(0.03, '#a89f9f', () => ctx.arc(x, y, r * 0.1, Math.PI * 0.04, Math.PI * 0.42));
      }
      else if (kind === 'sleepyBlue') { // 흰자 + 남색 → 하늘색 홍채 · 동공 + 반사광 둘 (두 눈 같은 방향) + 굵은 윗속눈썹 선 (홍채 위를 덮고 바깥 끝이 처짐)
        const lid = () => { ctx.moveTo(x - sx * r * 0.16, y - r * 0.015); ctx.bezierCurveTo(x - sx * r * 0.1, y - r * 0.125, x + sx * r * 0.095, y - r * 0.13, x + sx * r * 0.16, y - r * 0.008); };
        ctx.save(); ctx.beginPath(); lid(); ctx.bezierCurveTo(x + sx * r * 0.16, y + r * 0.11, x + sx * r * 0.09, y + r * 0.17, x, y + r * 0.17); ctx.bezierCurveTo(x - sx * r * 0.1, y + r * 0.17, x - sx * r * 0.16, y + r * 0.1, x - sx * r * 0.16, y - r * 0.015); ctx.closePath();
        ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
        const gr = ctx.createLinearGradient(0, y - r * 0.13, 0, y + r * 0.155); gr.addColorStop(0, '#3E5A8A'); gr.addColorStop(0.5, '#6E8FBF'); gr.addColorStop(1, '#A9C4E4');
        ell(x, y + r * 0.012, r * 0.11, r * 0.145, gr); ell(x, y + r * 0.02, r * 0.046, r * 0.06, '#1E2A44');
        ell(x - r * 0.045, y - r * 0.035, r * 0.032, r * 0.036, '#FFFFFF'); ell(x + r * 0.046, y + r * 0.078, r * 0.015, r * 0.015, '#FFFFFF');
        ctx.restore();
        stroke(0.04, '#2A2A3A', () => { lid(); ctx.quadraticCurveTo(x + sx * r * 0.18, y, x + sx * r * 0.197, y + r * 0.03); });
        stroke(0.018, '#2A2A3A', () => { ctx.moveTo(x + sx * r * 0.148, y - r * 0.04); ctx.quadraticCurveTo(x + sx * r * 0.18, y - r * 0.05, x + sx * r * 0.205, y - r * 0.068); });
      }
      else if (kind === 'cherryStar') { // 세로로 살짝 긴 큰 눈 · 적갈색 → 붉은 홍채 + 아래 분홍 반사 · 동공 가운데 흰 별 · 반사광 + 굵은 윗속눈썹 · 바깥 속눈썹
        ell(x, y + r * 0.165, r * 0.12, r * 0.035, 'rgba(242,180,184,0.6)');
        ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, r * 0.14, r * 0.16, 0, 0, 7); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
        const gr = ctx.createRadialGradient(x, y + r * 0.01, 0, x, y + r * 0.01, r * 0.15); gr.addColorStop(0, '#B8303A'); gr.addColorStop(1, '#6A1E22');
        ell(x, y + r * 0.01, r * 0.13, r * 0.15, gr); ell(x, y + r * 0.09, r * 0.085, r * 0.045, 'rgba(232,112,122,0.8)'); ell(x, y + r * 0.015, r * 0.05, r * 0.06, '#3A0E12');
        ell(x - r * 0.05, y - r * 0.065, r * 0.03, r * 0.034, '#FFFFFF'); ell(x + r * 0.05, y + r * 0.08, r * 0.013, r * 0.013, '#FFFFFF');
        ctx.restore();
        stroke(0.01, '#FFFFFF', () => { ctx.moveTo(x - r * 0.022, y + r * 0.015); ctx.lineTo(x + r * 0.022, y + r * 0.015); ctx.moveTo(x, y - r * 0.008); ctx.lineTo(x, y + r * 0.038); }); // 작은 별
        stroke(0.04, '#3A2420', () => ctx.ellipse(x, y + r * 0.005, r * 0.145, r * 0.165, 0, Math.PI * 1.06, Math.PI * 1.94));
        for (const [a, b, c, d] of [[0.13, -0.08, 0.2, -0.13], [0.145, -0.03, 0.215, -0.055]]) stroke(0.016, '#3A2420', () => { ctx.moveTo(x + sx * r * a, y + r * b); ctx.lineTo(x + sx * r * c, y + r * d); });
      }
      else if (kind === 'cozyHalfmoon') { // 낮은 반달 (아래는 거의 일자) + 흑갈색 눈동자 · 위쪽 작은 반사광 + 굵은 윗라인 · 바깥 위로 뻗는 속눈썹
        const top = () => { ctx.moveTo(x - sx * r * 0.16, y + r * 0.05); ctx.bezierCurveTo(x - sx * r * 0.14, y - r * 0.115, x + sx * r * 0.14, y - r * 0.115, x + sx * r * 0.16, y + r * 0.05); };
        ctx.save(); ctx.beginPath(); top(); ctx.quadraticCurveTo(x, y + r * 0.068, x - sx * r * 0.16, y + r * 0.05); ctx.closePath(); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
        const gr = ctx.createLinearGradient(0, y - r * 0.075, 0, y + r * 0.06); gr.addColorStop(0, '#2A2224'); gr.addColorStop(0.55, '#2A2224'); gr.addColorStop(1, '#4A3A38');
        ell(x, y, r * 0.125, r * 0.115, gr); ell(x - r * 0.035, y - r * 0.035, r * 0.02, r * 0.02, '#FFFFFF');
        ctx.restore();
        stroke(0.04, '#1E1A1A', top);
        for (const [a, b, c, d] of [[0.158, 0.04, 0.21, 0.01], [0.145, 0.012, 0.2, -0.03]]) stroke(0.016, '#1E1A1A', () => { ctx.moveTo(x + sx * r * a, y + r * b); ctx.lineTo(x + sx * r * c, y + r * d); });
      }
      else {
        const big = ['round', 'sparkle', 'lash'].includes(kind);
        ell(x, y, r * (big ? 0.15 : 0.12), r * (big ? 0.19 : 0.17), ink);
        if (kind === 'sparkle') { ell(x + r * 0.05, y - r * 0.07, r * 0.055, r * 0.055, '#ffffff'); ell(x - r * 0.05, y + r * 0.07, r * 0.03, r * 0.03, '#ffffff'); }
        if (kind === 'lash') for (const k of [0, 1, 2]) stroke(0.035, ink, () => { const a = -Math.PI / 2 + sx * (0.5 + k * 0.35); ctx.moveTo(x + Math.cos(a) * r * 0.15, y + Math.sin(a) * r * 0.19); ctx.lineTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.27); });
      }
    });
  };
  if (look.eyes === 'wink') { eye(-1, 'dot'); eye(1, 'smile'); } else { eye(-1, look.eyes); eye(1, look.eyes); }
  // 눈썹 (사람은 앞머리 위에 겹쳐도 보이게 머리색보다 진하게)
  const browCol = look.type === 'human' ? shade(look.hair || '#6b4226', -0.22) : '#6b4f2e';
  for (const sx of [-1, 1]) {
    const x = cx + sx * r * 0.34, y = cy - r * 0.17;
    part('brows', x, y, () => {
      if (look.brows === 'round' || look.brows === 'thick') stroke(look.brows === 'thick' ? 0.09 : 0.05, browCol, () => ctx.arc(x, y + r * 0.1, r * 0.14, Math.PI * 1.2, Math.PI * 1.8));
      else if (look.brows === 'arch') stroke(0.06, browCol, () => { ctx.moveTo(x - sx * r * 0.14, y + r * 0.03); ctx.lineTo(x + sx * r * 0.02, y - r * 0.05); ctx.lineTo(x + sx * r * 0.15, y + r * 0.03); });
      else if (look.brows === 'straight') stroke(0.07, browCol, () => { ctx.moveTo(x - r * 0.13, y); ctx.lineTo(x + r * 0.13, y); });
      else if (look.brows === 'heart') heart(x, y, r * 0.09, '#ff7d93');
      else if (look.brows === 'mongle') stroke(0.025, '#1d1715', () => { const a = r * (sx < 0 ? 0.045 : 0.032), bx = x - sx * r * 0.05; ctx.moveTo(bx + sx * r * 0.06, y - a); ctx.quadraticCurveTo(bx + sx * r * 0.008, y - a * 0.75, bx - sx * r * 0.06, y + a); });
    });
  }
  // 코 (기본 · 성형외과 noseItem)
  const ny = cy + r * 0.27;
  part('nose', cx, ny, () => {
    if (look.nose === 'button') { ctx.fillStyle = 'rgba(225,130,110,0.7)'; ctx.beginPath(); ctx.ellipse(cx, ny, r * 0.08, r * 0.06, 0, 0, 7); ctx.fill(); }
    else if (look.nose === 'tall') stroke(0.035, 'rgba(180,100,80,0.85)', () => { ctx.moveTo(cx + r * 0.01, ny - r * 0.12); ctx.quadraticCurveTo(cx + r * 0.07, ny, cx + r * 0.04, ny + r * 0.02); ctx.lineTo(cx - r * 0.03, ny + r * 0.01); });
    else if (look.nose === 'heart') heart(cx, ny, r * 0.08, '#ff7d93');
    else if (look.nose === 'coral') ell(cx, ny, r * 0.075, r * 0.036, '#e46a4c');
    else { ctx.fillStyle = 'rgba(205,120,95,0.75)'; ctx.beginPath(); ctx.ellipse(cx, ny, r * 0.035, r * 0.022, 0, 0, 7); ctx.fill(); }
  });
  // 입 (기본 · 성형외과 mouthItem · NPC smile)
  const my = cy + r * 0.44, red = '#8a3b2b';
  const smile = (w = 0.035) => stroke(w, red, () => ctx.arc(cx, my - r * 0.06, r * 0.1, Math.PI * 0.15, Math.PI * 0.85));
  part('mouth', cx, my, () => {
    if (look.mouth === 'tongue') { ctx.fillStyle = '#ff7b8f'; ctx.beginPath(); ctx.ellipse(cx + r * 0.02, my + r * 0.05, r * 0.045, r * 0.055, 0, 0, 7); ctx.fill(); smile(); }
    else if (look.mouth === 'teeth') { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = red; ctx.lineWidth = r * 0.012; for (const x of [-0.05, 0.005]) { ctx.fillRect(cx + r * x, my, r * 0.045, r * 0.08); ctx.strokeRect(cx + r * x, my, r * 0.045, r * 0.08); } smile(); }
    else if (look.mouth === 'kiss') heart(cx, my, r * 0.09, '#e8566b');
    else if (look.mouth === 'pout') { ctx.beginPath(); ctx.moveTo(cx - r * 0.05, my + r * 0.01); ctx.quadraticCurveTo(cx, my - r * 0.03, cx + r * 0.05, my + r * 0.01); ctx.quadraticCurveTo(cx, my + r * 0.03, cx - r * 0.05, my + r * 0.01); ctx.fillStyle = '#a77560'; ctx.fill(); stroke(0.014, '#8a5535', () => { ctx.moveTo(cx - r * 0.05, my + r * 0.01); ctx.quadraticCurveTo(cx, my - r * 0.03, cx + r * 0.05, my + r * 0.01); }); }
    else if (look.mouth === 'laugh') {
      const shape = () => { ctx.beginPath(); ctx.moveTo(cx - r * 0.18, my - r * 0.04); ctx.bezierCurveTo(cx - r * 0.11, my + r * 0.012, cx + r * 0.11, my + r * 0.012, cx + r * 0.18, my - r * 0.04); ctx.bezierCurveTo(cx + r * 0.15, my + r * 0.32, cx - r * 0.15, my + r * 0.32, cx - r * 0.18, my - r * 0.04); ctx.closePath(); };
      ctx.save(); shape(); ctx.fillStyle = '#d4525c'; ctx.fill(); ctx.clip(); ell(cx, my + r * 0.21, r * 0.17, r * 0.15, '#ec8e96'); ctx.restore();
      stroke(0.014, '#8b4535', shape);
    }
    else if (look.mouth === 'wavy') stroke(0.026, '#5b3a2e', () => { for (let i = 0; i <= 20; i++) { const t = i / 10 - 1, X = cx + t * r * 0.167, Y = my + (-0.04 + 0.474 * t * t - 0.474 * t ** 4) * r * 0.22; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); } });
    else if (look.mouth === 'nyang') stroke(0.022, '#141010', () => { for (const sx of [-1, 1]) { ctx.moveTo(cx, my - r * 0.017); ctx.bezierCurveTo(cx + sx * r * 0.003, my + r * 0.034, cx + sx * r * 0.05, my + r * 0.05, cx + sx * r * 0.093, my + r * 0.044); ctx.bezierCurveTo(cx + sx * r * 0.135, my + r * 0.037, cx + sx * r * 0.17, my + r * 0.008, cx + sx * r * 0.18, my - r * 0.04); } });
    else if (look.mouth === 'prim') stroke(0.022, '#C8706A', () => { ctx.moveTo(cx - r * 0.045, my); ctx.quadraticCurveTo(cx, my + r * 0.024, cx + r * 0.045, my - r * 0.015); });
    else if (look.mouth === 'smirk') stroke(0.035, red, () => { ctx.moveTo(cx - r * 0.08, my); ctx.quadraticCurveTo(cx + r * 0.01, my + r * 0.045, cx + r * 0.09, my - r * 0.035); });
    else if (look.mouth === 'cat') for (const sx of [-1, 1]) stroke(0.03, red, () => ctx.arc(cx + sx * r * 0.06, my - r * 0.02, r * 0.06, Math.PI * 0.1, Math.PI * 0.9));
    else if (look.mouth === 'open') { ctx.fillStyle = '#9b3b35'; ctx.beginPath(); ctx.arc(cx, my - r * 0.03, r * 0.11, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ff9aa8'; ctx.beginPath(); ctx.ellipse(cx, my + r * 0.05, r * 0.055, r * 0.03, 0, 0, 7); ctx.fill(); }
    else if (look.mouth !== 'none') smile(0.03);
  });
  // 볼 (기본 · 성형외과 cheekItem)
  for (const sx of [-1, 1]) {
    const x = cx + sx * r * 0.58, y = cy + r * 0.36;
    part('cheek', x, y, () => {
      if (look.cheek === 'freckles') { ctx.fillStyle = '#c98a5a'; for (const [dx, dy] of [[0, 0], [0.1, 0.06], [0.09, -0.06]]) { ctx.beginPath(); ctx.arc(cx + sx * r * (0.55 + dx), cy + r * (0.32 + dy), r * 0.03, 0, 7); ctx.fill(); } }
      else if (look.cheek === 'heart') heart(x, y, r * 0.12, 'rgba(255,110,140,0.85)');
      else if (look.cheek === 'star') {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, k = i % 2 ? 0.05 : 0.12; ctx.lineTo(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k); }
        ctx.closePath(); ctx.fillStyle = '#ffc94a'; ctx.fill();
      } else if (look.cheek === 'whisker') for (const i of [-1, 0, 1]) stroke(0.02, '#5a3a2a', () => { ctx.moveTo(x - sx * r * 0.12, y + i * r * 0.04); ctx.lineTo(x + sx * r * 0.14, y + i * r * 0.08); });
      else if (look.cheek === 'peach') { ell(x, y, r * 0.16, r * 0.12, 'rgba(238,140,128,0.55)'); ell(x + sx * r * 0.06, y - r * 0.04, r * 0.025, r * 0.022, 'rgba(255,255,255,0.9)'); }
      else if (BLUSH[look.cheek]) { // 가운데 진하고 가장자리로 투명해지는 가로 타원
        const [mid, edge, k] = BLUSH[look.cheek], rg = ctx.createRadialGradient(x, y, 0, x, y, r * 0.17);
        rg.addColorStop(0, `rgba(${mid},${blushA(0.85, k)})`); rg.addColorStop(0.6, `rgba(${edge},${blushA(0.45, k)})`); rg.addColorStop(1, `rgba(${edge},0)`);
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.6); ctx.translate(-x, -y); ell(x, y, r * 0.17, r * 0.17, rg); ctx.restore();
      }
      else if (look.cheek !== 'none') { ctx.fillStyle = 'rgba(255,143,163,0.55)'; ctx.beginPath(); ctx.ellipse(x, y, r * 0.15, r * 0.09, 0, 0, 7); ctx.fill(); }
    });
  }
  const acc = only ? null : wearItem(look.faceAcc !== 'none' ? look.faceAcc : look.acc);
  if (acc?.style === 'glasses') { ctx.strokeStyle = acc.colors[0]; ctx.lineWidth = r * 0.05; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.34, cy + r * 0.08, r * 0.22, 0, 7); ctx.stroke(); } }
  if (acc?.style === 'sunglasses') { ctx.fillStyle = acc.colors[0]; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.34, cy + r * 0.08, r * 0.25, r * 0.19, 0, 0, 7); ctx.fill(); } }
}
