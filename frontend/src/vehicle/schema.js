// ============================================================
//  Customization v1 검사 (shared/vehicle-customization 정본 schema 를 그대로 읽음)
//  - 손으로 옮긴 규칙이 아니라 schema 파일을 해석한다. 키워드는 contract.v1.json schemaSubset 만
//  - 결과: { ok, errors: [{ path(JSON Pointer), reason }] } — 서버 INVALID_CUSTOMIZATION details 와 같은 모양
//  - 직렬화 크기 한도(16 KiB)와 rotation 정규화도 여기서
// ============================================================
import SCHEMA from '../../../shared/vehicle-customization/customization-v1.schema.json' with { type: 'json' };
import CONTRACT from '../../../shared/vehicle-customization/contract.v1.json' with { type: 'json' };

export { SCHEMA, CONTRACT };
export const LIMITS = CONTRACT.limits;

const SUBSET = new Set(CONTRACT.schemaSubset);
const patterns = new Map();
const regex = (p) => { let r = patterns.get(p); if (!r) { r = new RegExp(p, 'u'); patterns.set(p, r); } return r; };
const esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');

function typeOk(type, v) {
  switch (type) {
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    case 'array': return Array.isArray(v);
    case 'string': return typeof v === 'string';
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'integer': return typeof v === 'number' && Number.isInteger(v);
    case 'boolean': return typeof v === 'boolean';
    case 'null': return v === null;
    default: throw new Error(`schema type ${type} 은 해석하지 못해요`);
  }
}

function equal(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

function resolve(root, ref) {
  if (!ref.startsWith('#/')) throw new Error(`외부 $ref(${ref}) 는 지원하지 않아요`);
  return ref.slice(2).split('/').reduce((node, part) => {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!node || !Object.hasOwn(node, key)) throw new Error(`$ref ${ref} 를 찾지 못했어요`);
    return node[key];
  }, root);
}

// 처음 실패한 곳에서 멈추지 않고 모은다. 순서는 schema 키 순서와 상관없이 type → 값 → 하위
function check(root, s, v, path, errors) {
  for (const k of Object.keys(s)) if (!SUBSET.has(k)) throw new Error(`schema 키워드 ${k} 는 subset 밖이에요`);
  if (s.$ref) { check(root, resolve(root, s.$ref), v, path, errors); }
  if (s.type !== undefined && !typeOk(s.type, v)) { errors.push({ path, reason: `type: ${s.type} 이어야 해요` }); return; }
  if (s.const !== undefined && !equal(s.const, v)) errors.push({ path, reason: `const: ${JSON.stringify(s.const)} 이어야 해요` });
  if (s.enum && !s.enum.some((e) => equal(e, v))) errors.push({ path, reason: `enum: ${s.enum.join(', ')} 중 하나여야 해요` });
  if (typeof v === 'string' && s.pattern && !regex(s.pattern).test(v)) errors.push({ path, reason: `pattern: ${s.pattern}` });
  if (typeof v === 'number') {
    if (s.minimum !== undefined && !(v >= s.minimum)) errors.push({ path, reason: `minimum: ${s.minimum}` });
    if (s.maximum !== undefined && !(v <= s.maximum)) errors.push({ path, reason: `maximum: ${s.maximum}` });
    if (s.exclusiveMinimum !== undefined && !(v > s.exclusiveMinimum)) errors.push({ path, reason: `exclusiveMinimum: ${s.exclusiveMinimum}` });
    if (s.exclusiveMaximum !== undefined && !(v < s.exclusiveMaximum)) errors.push({ path, reason: `exclusiveMaximum: ${s.exclusiveMaximum}` });
  }
  if (Array.isArray(v)) {
    if (s.maxItems !== undefined && v.length > s.maxItems) errors.push({ path, reason: `maxItems: ${s.maxItems}` });
    if (s.items) v.forEach((item, i) => check(root, s.items, item, `${path}/${i}`, errors));
  }
  if (typeOk('object', v)) {
    for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) errors.push({ path: `${path}/${esc(k)}`, reason: 'required: 빠졌어요' });
    const props = s.properties ?? {};
    for (const k of Object.keys(v)) {
      if (Object.hasOwn(props, k)) check(root, props[k], v[k], `${path}/${esc(k)}`, errors);
      else if (s.additionalProperties === false) errors.push({ path: `${path}/${esc(k)}`, reason: 'additionalProperties: 모르는 필드예요' });
      else if (typeof s.additionalProperties === 'object') check(root, s.additionalProperties, v[k], `${path}/${esc(k)}`, errors);
    }
  }
  if (s.oneOf) {
    const passing = s.oneOf.filter((sub) => { const e = []; check(root, sub, v, path, e); return e.length === 0; });
    if (passing.length !== 1) errors.push({ path, reason: passing.length ? 'oneOf: 둘 이상과 맞아요' : 'oneOf: 맞는 형식이 없어요' });
  }
}

/** schema 하나로 값 검사. root 는 $ref 를 풀 기준 문서 */
export function validateWith(schema, value, root = schema) {
  const errors = [];
  check(root, schema, value, '', errors);
  return { ok: errors.length === 0, errors };
}

const encoder = new TextEncoder();
export const jsonBytes = (doc) => encoder.encode(JSON.stringify(doc)).length;

/** Customization v1 검사 + 직렬화 크기 한도 */
export function validateCustomization(doc, { maxBytes = LIMITS.maxCustomizationJsonBytes } = {}) {
  const r = validateWith(SCHEMA, doc);
  if (r.ok && jsonBytes(doc) > maxBytes) {
    return { ok: false, errors: [{ path: '', reason: `size: ${maxBytes} 바이트를 넘어요` }] };
  }
  return r;
}

/** r' = ((r + 180) mod 360 + 360) mod 360 − 180  →  [-180, 180) */
export function normalizeRotation(r) {
  if (typeof r !== 'number' || !Number.isFinite(r)) throw new TypeError('rotation 은 유한한 숫자여야 해요');
  const out = ((((r + 180) % 360) + 360) % 360) - 180;
  return Object.is(out, -0) ? 0 : out;
}
