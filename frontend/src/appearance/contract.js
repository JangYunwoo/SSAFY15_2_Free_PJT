import CONTRACT from '../../../shared/resident-appearance/contract.v1.json' with { type: 'json' };
import SCHEMA from '../../../shared/resident-appearance/appearance-recipe-v1.schema.json' with { type: 'json' };
import { jsonBytes, validateWith } from '../vehicle/schema.js';

export { CONTRACT, SCHEMA };

const templates = new Map(CONTRACT.templates.map((template) => [template.code, template]));

function compatibilityError(recipe) {
  const ref = recipe?.template;
  const template = templates.get(ref?.code);
  if (!template || ref?.version !== template.version) {
    return { path: '/template/code', reason: '지원하지 않는 캐릭터 템플릿입니다' };
  }
  if (ref.manifestDigest !== template.sha256) {
    return { path: '/template/manifestDigest', reason: '템플릿 해시가 현재 런타임과 다릅니다' };
  }
  if (recipe.characterType !== template.characterType) {
    return { path: '/characterType', reason: '템플릿의 캐릭터 타입과 다릅니다' };
  }
  if (recipe.slot !== template.slot) {
    return { path: '/slot', reason: '템플릿의 슬롯과 다릅니다' };
  }
  return null;
}

export function validateAppearanceRecipe(recipe) {
  const result = validateWith(SCHEMA, recipe);
  if (!result.ok) return result;
  if (jsonBytes(recipe) > CONTRACT.limits.maxRecipeBytes) {
    return { ok: false, errors: [{ path: '', reason: `size: ${CONTRACT.limits.maxRecipeBytes} 바이트를 넘습니다` }] };
  }
  const incompatible = compatibilityError(recipe);
  return incompatible ? { ok: false, errors: [incompatible] } : { ok: true, errors: [] };
}

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
  }
  return value;
}

export function canonicalAppearanceRecipe(recipe) {
  const result = validateAppearanceRecipe(recipe);
  if (!result.ok) {
    const error = new TypeError(result.errors[0].reason);
    error.path = result.errors[0].path;
    throw error;
  }
  return JSON.stringify(sorted(recipe));
}
