const ID = /^[a-z][a-z0-9_-]{0,39}$/;
const HEX = /^#[0-9a-f]{6}$/i;
export const VISUAL_TYPES = ['bodyColor','wheelScale','partVisibility','visualReset','partColor'];
// 부위별 색 (1116 그림 모드 미리 만든 차 · 능력 material-slot-v1). body 는 paint.primary, 나머지는 paint.parts
export const SLOT_KIND = 'material-slot-v1';
export const PART_SLOTS = Object.freeze(['secondary', 'trim', 'light-head', 'light-tail']);
export const PAINT_SLOT_LABELS = Object.freeze({ body: '차체', secondary: '보조색', trim: '장식', 'light-head': '앞등', 'light-tail': '뒷등' });
/** 저장 · 비교용 부위 색: 아는 부위 · 올바른 색만, 순서 고정. 없으면 null */
export function readParts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  for (const slot of PART_SLOTS) if (typeof value[slot] === 'string' && HEX.test(value[slot])) out[slot] = value[slot].toUpperCase();
  return Object.keys(out).length ? out : null;
}
export const visualDefaults = () => ({ schemaVersion: 1, wheelScale: 1, hiddenParts: [] });
export function validateVisual(value) {
  if (value === null) return null;
  if (!value || Object.keys(value).length !== 3 || value.schemaVersion !== 1 || typeof value.wheelScale !== 'number'
    || !Number.isFinite(value.wheelScale) || value.wheelScale < .5 || value.wheelScale > 1.5 || !Array.isArray(value.hiddenParts)
    || value.hiddenParts.length > 16 || value.hiddenParts.some(id => typeof id !== 'string' || !ID.test(id))
    || new Set(value.hiddenParts).size !== value.hiddenParts.length) throw new Error('외형 값이 허용 범위를 벗어났습니다.');
  return value.wheelScale === 1 && !value.hiddenParts.length ? null : { schemaVersion: 1, wheelScale: value.wheelScale, hiddenParts: [...value.hiddenParts].sort() };
}
export function readVisual(value) { try { return validateVisual(value ?? null); } catch { return null; } }
export function visualCommandValue(command, primary, visual, capability, parts = null) {
  const fields = { bodyColor:['type','value'], wheelScale:['type','value','relative'], partVisibility:['type','part','visible'], visualReset:['type'], partColor:['type','part','value'] }[command?.type];
  if (!fields || !command || Object.keys(command).length !== fields.length || fields.some(k => !Object.hasOwn(command,k))) throw new Error('지원하지 않는 외형 명령입니다.');
  const cap = capability?.visual ?? {}, next = { ...(readVisual(visual) ?? visualDefaults()) };
  let color = primary, nextParts = readParts(parts);
  if (command.type === 'bodyColor') {
    if (!['vertex-weight-v1','material-role-v1','vertex-tint-v1',SLOT_KIND].includes(capability?.primaryPaint)) throw new Error('창문과 구분되는 차체 재질을 식별할 수 없습니다.');
    if (command.value !== null && (typeof command.value !== 'string' || !HEX.test(command.value))) throw new Error('색은 #RRGGBB 형식이어야 합니다.');
    color = command.value?.toUpperCase() ?? null;
  } else if (command.type === 'wheelScale') {
    if (!cap.wheelNodes?.length) throw new Error('분리된 바퀴 mesh를 식별할 수 없습니다.');
    if (typeof command.value !== 'number' || !Number.isFinite(command.value) || typeof command.relative !== 'boolean'
      || (command.relative && Math.abs(command.value) > 1)) throw new Error('올바른 바퀴 크기가 필요합니다.');
    next.wheelScale = command.relative ? Number((next.wheelScale + command.value).toFixed(6)) : command.value;
  } else if (command.type === 'partVisibility') {
    if (typeof command.part !== 'string' || !ID.test(command.part) || !Object.hasOwn(cap.parts ?? {},command.part) || typeof command.visible !== 'boolean') throw new Error('명시된 기존 부품이 아닙니다.');
    next.hiddenParts = command.visible ? next.hiddenParts.filter(id => id !== command.part) : [...new Set([...next.hiddenParts,command.part])];
  } else if (command.type === 'partColor') {
    if (capability?.primaryPaint !== SLOT_KIND || !Array.isArray(capability.slots) || !capability.slots.includes(command.part)) throw new Error('이 차는 그 부위만 따로 칠할 수 없습니다.');
    if (command.value !== null && (typeof command.value !== 'string' || !HEX.test(command.value))) throw new Error('색은 #RRGGBB 형식이어야 합니다.');
    const value = command.value?.toUpperCase() ?? null;
    if (command.part === 'body') color = value;
    else nextParts = readParts({ ...(nextParts ?? {}), [command.part]: value });
  } else return { primary:null, visual:null, parts:null };
  return { primary:color, visual:validateVisual(next), parts:nextParts };
}
