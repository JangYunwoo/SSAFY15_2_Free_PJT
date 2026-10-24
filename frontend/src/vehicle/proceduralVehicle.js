// ============================================================
//  장착한 절차형 차(appearanceKind PROCEDURAL)의 겉모습 만들기 — myVehicle.equipMyVehicle 이 부른다
//  active-vehicle 응답의 activeCustomization(JSON 정본) → 검사 → 템플릿·upload decal 받기(해시 확인) → 합성 → 3D 차체
//  - 같은 preset·version 은 한 번만 만든다 (GLB 캐시와 같은 생각: signed URL 은 매번 달라도 id+version 은 같음)
//  - 실패는 기억하지 않는다 (다음 장착 때 다시)
//  - 차종(성능 모델 bodyClass · grade)이 OPEN 이 아니면 그 차종 차체 + 그 차종 옆면 템플릿으로 스티커 (chassisSides.js)
//    OPEN(기본 카트)은 색만
// ============================================================
import { validateCustomization } from './schema.js';
import { defaultCustomization } from './customization.js';
import { safeCustomization } from './presets.js';
import { fetchBytes, loadUploadDecals, sharedTemplate } from './template.js';
import { compositeBoth } from './compositor.js';
import { buildChassisColoredBody } from './vehicleAppearance.js';
import { buildLookBody } from './lookBody.js';
import { chassisOf } from '../game/vehicleChassis.js';
import { chassisTemplateFor } from './chassisSides.js';
import { decalFit, fitMessage } from './decalFit.js';


/** active-vehicle 응답에서 그릴 Customization v1 과 캐시 열쇠 */
export function lookOf(detail) {
  const c = detail.activeCustomization;
  if (!c) return { key: `default:${detail.vehicleAssetId}`, doc: defaultCustomization(detail.vehicleAssetId), decalFiles: [] };
  return { key: `${c.customizationId}@${c.version}`, doc: c.data, decalFiles: c.decalFiles ?? [] };
}

// 꾸미기 JSON 검사 (스키마 · 이 화면이 아는 템플릿 버전) → { doc, decalFiles, fallback }
//  11단계: 옛 · 깨진 문서는 오류로 끝내지 않고 안전한 기본값으로 읽는다 (알아볼 수 있는 색 · 마감만 살리고 스티커는 뺌)
function checkedLook(detail) {
  const { doc, decalFiles } = lookOf(detail);
  const safe = safeCustomization(doc, validateCustomization, defaultCustomization(detail.vehicleAssetId));
  return { doc: safe.doc, decalFiles: safe.fallback ? [] : decalFiles, fallback: safe.fallback ? safe.reason : null };
}
const marked = (body, fallback) => { if (fallback) body.userData.lookFallback = fallback; return body; };

/** JSON → { template, doc, sides } (합성까지). chassis 를 주면 그 차의 옆면 템플릿 (OPEN 실제 차 모델) */
export async function composeLook(detail, { templateLoader = sharedTemplate, loadBytes = fetchBytes, chassis = null } = {}) {
  const { doc, decalFiles, fallback } = checkedLook(detail);
  const base = await templateLoader();
  const template = chassis ? chassisTemplateFor(chassis.bodyClass, base, chassis.realModel) : base;
  const uploads = await loadUploadDecals(doc, decalFiles, { loadBytes });
  return { template, doc, sides: compositeBoth(template, doc, { uploads }), fallback };
}

/**
 * 차종 차(OPEN 아님): 그 차종 옆면 템플릿으로 스티커까지 합성해 그 차체에 붙인다.
 * 스티커가 없으면 색만. 스티커가 이 차종에 맞지 않으면(창·바퀴·범퍼에 가림) 스티커 없이 색만 입히고 이유를 남긴다
 * (서버가 비호환 장착을 막지만, 그 전에 저장된 꾸미기 · 차종 변경 경합에서도 엉뚱한 자리에 그리지 않게)
 */
export async function chassisLook(detail, chassis, { templateLoader = sharedTemplate, loadBytes = fetchBytes } = {}) {
  const { doc, decalFiles, fallback } = checkedLook(detail);
  if (!doc.decals.length) return marked(buildChassisColoredBody(chassis.bodyClass, chassis.grade, doc, chassis.realModel), fallback);
  const fit = decalFit(doc, chassis.bodyClass, decalFiles, chassis.realModel);
  if (!fit.ok) {
    const g = buildChassisColoredBody(chassis.bodyClass, chassis.grade, doc, chassis.realModel);
    g.userData.decalBlocked = { bodyClass: chassis.bodyClass, problems: fit.problems, message: fitMessage(chassis.bodyClass, fit) };
    return g;
  }
  const template = chassisTemplateFor(chassis.bodyClass, await templateLoader(), chassis.realModel);
  const uploads = await loadUploadDecals(doc, decalFiles, { loadBytes });
  return buildLookBody(template, doc, { uploads, grade: chassis.grade, realModel: chassis.realModel }); // 편집기 "주행 모습" 과 같은 함수
}

/** 캐시 없이 새 몸체 하나 (카트 레이스처럼 섬 차와 따로 쓰고 따로 버릴 때 — 14단계) */
export function buildProceduralBody(detail, opts = {}) {
  const chassis = chassisOf(detail.vehicleTemplate?.model);
  if (chassis.bodyClass !== 'OPEN') return chassisLook(detail, chassis, opts);
  // 기본 카트: 색 · 마감만 (스티커는 상점 슈퍼카를 사야 붙는다 · lookBody 와 같은 규칙)
  const { doc, fallback } = checkedLook(detail);
  const g = buildChassisColoredBody('OPEN', chassis.grade, doc);
  if (doc.decals.length) g.userData.decalBlocked = { bodyClass: 'OPEN', problems: [], message: '기본 카트에는 스티커를 붙일 수 없어요' };
  return Promise.resolve(marked(g, fallback));
}

const MAX = 4;
const cache = new Map(); // key → Promise<Object3D>
export function loadProceduralBody(detail, opts = {}) {
  const chassis = chassisOf(detail.vehicleTemplate?.model);
  const key = `${lookOf(detail).key}|${chassis.bodyClass}|${chassis.grade}|${chassis.realModel ?? ''}`;
  let hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  hit = buildProceduralBody(detail, opts);
  hit.catch(() => cache.delete(key));
  cache.set(key, hit);
  while (cache.size > MAX) cache.delete(cache.keys().next().value);
  return hit;
}
