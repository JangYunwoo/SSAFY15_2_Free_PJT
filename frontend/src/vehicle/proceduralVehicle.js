// ============================================================
//  장착한 절차형 차(appearanceKind PROCEDURAL)의 겉모습 만들기 — myVehicle.equipMyVehicle 이 부른다
//  active-vehicle 응답의 activeCustomization(JSON 정본) → 검사 → 템플릿·upload decal 받기(해시 확인) → 합성 → 3D 차체
//  - 같은 preset·version 은 한 번만 만든다 (GLB 캐시와 같은 생각: signed URL 은 매번 달라도 id+version 은 같음)
//  - 실패는 기억하지 않는다 (다음 장착 때 다시)
//  - 차종(성능 모델 bodyClass · grade)이 OPEN 이 아니면 그 차종 차체에 차체색·보조색만 입힌다
//    (옆면 스티커 템플릿은 아직 seoul-car 뿐 · 차종별 스티커는 다음 단계)
// ============================================================
import { validateCustomization } from './schema.js';
import { defaultCustomization, MANIFEST } from './customization.js';
import { fetchBytes, loadUploadDecals, sharedTemplate } from './template.js';
import { compositeBoth } from './compositor.js';
import { buildChassisColoredBody, buildCustomizedBody } from './vehicleAppearance.js';
import { chassisOf } from '../game/vehicleChassis.js';

const fail = (code, message) => Object.assign(new Error(message), { code });

/** active-vehicle 응답에서 그릴 Customization v1 과 캐시 열쇠 */
export function lookOf(detail) {
  const c = detail.activeCustomization;
  if (!c) return { key: `default:${detail.vehicleAssetId}`, doc: defaultCustomization(detail.vehicleAssetId), decalFiles: [] };
  return { key: `${c.customizationId}@${c.version}`, doc: c.data, decalFiles: c.decalFiles ?? [] };
}

// 꾸미기 JSON 검사 (스키마 · 이 화면이 아는 템플릿 버전) → { doc, decalFiles }
function checkedLook(detail) {
  const { doc, decalFiles } = lookOf(detail);
  const v = validateCustomization(doc);
  if (!v.ok) throw fail('INVALID_CUSTOMIZATION', `꾸미기 값이 올바르지 않아요 (${v.errors[0].path || '/'} ${v.errors[0].reason})`);
  if (doc.templateCode !== MANIFEST.templateCode || doc.templateVersion !== MANIFEST.templateVersion) {
    throw fail('INCOMPATIBLE_TEMPLATE', `템플릿 ${doc.templateCode} v${doc.templateVersion} 은 이 화면이 모르는 버전이에요`);
  }
  return { doc, decalFiles };
}

/** JSON → { template, doc, sides } (합성까지) */
export async function composeLook(detail, { templateLoader = sharedTemplate, loadBytes = fetchBytes } = {}) {
  const { doc, decalFiles } = checkedLook(detail);
  const template = await templateLoader();
  const uploads = await loadUploadDecals(doc, decalFiles, { loadBytes });
  return { template, doc, sides: compositeBoth(template, doc, { uploads }) };
}

/** 차종 차(OPEN 아님): 스티커 합성 없이 JSON 검사만 하고 색을 입힌다 */
export async function chassisLook(detail, chassis) {
  const { doc } = checkedLook(detail);
  return buildChassisColoredBody(chassis.bodyClass, chassis.grade, doc);
}

const MAX = 4;
const cache = new Map(); // key → Promise<Object3D>
export function loadProceduralBody(detail, opts = {}) {
  const chassis = chassisOf(detail.vehicleTemplate?.model);
  const key = `${lookOf(detail).key}|${chassis.bodyClass}|${chassis.grade}`;
  let hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  hit = chassis.bodyClass !== 'OPEN' ? chassisLook(detail, chassis)
    : composeLook(detail, opts).then(({ template, doc, sides }) => buildCustomizedBody(template, doc, sides));
  hit.catch(() => cache.delete(key));
  cache.set(key, hit);
  while (cache.size > MAX) cache.delete(cache.keys().next().value);
  return hit;
}
