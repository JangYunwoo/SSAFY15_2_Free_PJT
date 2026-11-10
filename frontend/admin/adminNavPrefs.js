// 관리자 메뉴 개인화 (작업지시 6번) — 화면 없이 도는 순수 함수 (tests/adminNavPrefs.test.js)
//  설정 모양 = 서버 /admin/me/preferences 의 prefs:
//    { collapsed, side: 'left'|'right', width: 240~360 (서버는 160~360 을 받는다 · 예전에 저장한 좁은 너비는 240 으로 올려 그린다), groupOrder: [묶음 id], tabOrder: { 묶음 id: [탭 id] }, pinned: [탭 id] }
//  모르는 id · 사라진 메뉴는 조용히 빼고, 새로 생긴 메뉴는 원래 자리(끝)에 붙인다 → 메뉴가 바뀌어도 설정이 깨지지 않는다.

export const NAV_WIDTH = Object.freeze({ min: 240, max: 360, base: 260 });
export const DEFAULT_PREFS = Object.freeze({ collapsed: false, side: 'left', width: NAV_WIDTH.base, groupOrder: [], tabOrder: {}, pinned: [] });
export const PINNED_GROUP = 'pinned';

const ID = /^[a-z][a-z0-9-]{0,39}$/;
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ID.test(x)))] : []);

/** 서버 · 로컬에서 읽은 값을 안전한 설정으로 (모양이 틀린 칸은 기본값) */
export function normalizePrefs(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const width = Number.isInteger(p.width) ? Math.min(NAV_WIDTH.max, Math.max(NAV_WIDTH.min, p.width)) : NAV_WIDTH.base;
  const tabOrder = {};
  if (p.tabOrder && typeof p.tabOrder === 'object') for (const [g, list] of Object.entries(p.tabOrder)) if (ID.test(g)) tabOrder[g] = ids(list);
  return { collapsed: p.collapsed === true, side: p.side === 'right' ? 'right' : 'left', width, groupOrder: ids(p.groupOrder), tabOrder, pinned: ids(p.pinned) };
}

/** 저장 순서대로 고르고, 목록에 없는 것은 원래 순서로 뒤에 */
function ordered(items, order, key) {
  const pos = new Map(order.map((id, i) => [id, i]));
  return [...items].map((x, i) => ({ x, i })).sort((a, b) => (pos.get(key(a.x)) ?? 1e6 + a.i) - (pos.get(key(b.x)) ?? 1e6 + b.i)).map((v) => v.x);
}

/**
 * MENU(adminNav.js) + 설정 → 화면에 그릴 묶음 목록. 고정 항목이 있으면 맨 위 '자주 쓰는 항목' 묶음 (원래 묶음에도 그대로 남음).
 * 돌려주는 값: [{ id, label, tabs: [[id, label]], pinned? }]
 */
export function arrangeMenu(menu, prefs) {
  const p = normalizePrefs(prefs);
  const known = new Map(menu.flatMap((g) => g.tabs.map((t) => [t[0], t])));
  const groups = ordered(menu, p.groupOrder, (g) => g.id).map((g) => ({ ...g, tabs: ordered(g.tabs, p.tabOrder[g.id] || [], (t) => t[0]) }));
  const pins = p.pinned.filter((id) => known.has(id)).map((id) => known.get(id));
  return pins.length ? [{ id: PINNED_GROUP, label: '자주 쓰는 항목', tabs: pins, pinned: true }, ...groups] : groups;
}

/** 목록에서 id 를 delta 칸 옮긴 새 목록 (끝을 넘으면 그대로) */
export function moveId(list, id, delta) {
  const i = list.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  out.splice(i, 1);
  out.splice(j, 0, id);
  return out;
}

/** 끌어 놓기: from 을 to 자리로 */
export function dropId(list, from, to) {
  const i = list.indexOf(from), j = list.indexOf(to);
  if (i < 0 || j < 0 || i === j) return list;
  const out = [...list];
  out.splice(i, 1);
  out.splice(j, 0, from);
  return out;
}

/** 묶음 순서 바꾸기 (화면 순서 기준) */
export function moveGroup(menu, prefs, groupId, delta) {
  const p = normalizePrefs(prefs);
  const current = ordered(menu, p.groupOrder, (g) => g.id).map((g) => g.id);
  return { ...p, groupOrder: moveId(current, groupId, delta) };
}

/** 꾹 눌러 끌기: 묶음 groupId 를 beforeId 묶음 바로 앞으로 (beforeId 가 없으면 맨 끝). 고정 묶음은 움직이지 않는다 */
export function placeGroup(menu, prefs, groupId, beforeId) {
  const p = normalizePrefs(prefs);
  const current = ordered(menu, p.groupOrder, (g) => g.id).map((g) => g.id);
  if (!current.includes(groupId) || groupId === beforeId) return p;
  const rest = current.filter((id) => id !== groupId);
  const at = beforeId && rest.includes(beforeId) ? rest.indexOf(beforeId) : rest.length;
  rest.splice(at, 0, groupId);
  return { ...p, groupOrder: rest };
}

/** 묶음 안 항목 순서 바꾸기 (delta 또는 끌어 놓기 대상 id) */
export function moveTab(menu, prefs, groupId, tabId, deltaOrTarget) {
  const p = normalizePrefs(prefs);
  if (groupId === PINNED_GROUP) {
    const next = typeof deltaOrTarget === 'number' ? moveId(p.pinned, tabId, deltaOrTarget) : dropId(p.pinned, tabId, deltaOrTarget);
    return { ...p, pinned: next };
  }
  const group = menu.find((g) => g.id === groupId);
  if (!group) return p;
  const current = ordered(group.tabs, p.tabOrder[groupId] || [], (t) => t[0]).map((t) => t[0]);
  const next = typeof deltaOrTarget === 'number' ? moveId(current, tabId, deltaOrTarget) : dropId(current, tabId, deltaOrTarget);
  return { ...p, tabOrder: { ...p.tabOrder, [groupId]: next } };
}

/** 고정 켜기 · 끄기 */
export function togglePin(prefs, tabId) {
  const p = normalizePrefs(prefs);
  return { ...p, pinned: p.pinned.includes(tabId) ? p.pinned.filter((x) => x !== tabId) : [...p.pinned, tabId] };
}

/** 너비 조절 (끌기 · 키보드): 범위 안으로 */
export function resize(prefs, width) {
  const p = normalizePrefs(prefs);
  return { ...p, width: Math.min(NAV_WIDTH.max, Math.max(NAV_WIDTH.min, Math.round(Number(width) || NAV_WIDTH.base))) };
}

/** 서버에 보낼 값 (기본값과 같으면 빈 객체가 아니라 그대로 — 서버는 알려진 칸만 저장) */
export function prefsBody(prefs) {
  return { prefs: normalizePrefs(prefs) };
}

/** 로컬 캐시 (서버가 늦거나 안 될 때 먼저 그린다) — 저장소가 막혀도 조용히 */
const LOCAL_KEY = 'admin.navPrefs.v1';
export function readLocalPrefs(storage = globalThis.localStorage) {
  try { return normalizePrefs(JSON.parse(storage?.getItem(LOCAL_KEY) || 'null')); } catch { return normalizePrefs(null); }
}
export function writeLocalPrefs(prefs, storage = globalThis.localStorage) {
  try { storage?.setItem(LOCAL_KEY, JSON.stringify(normalizePrefs(prefs))); return true; } catch { return false; }
}
export function clearLocalPrefs(storage = globalThis.localStorage) {
  try { storage?.removeItem(LOCAL_KEY); } catch { /* 막힘 */ }
}
