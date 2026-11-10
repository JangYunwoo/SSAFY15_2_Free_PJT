// 관리자 메뉴 개인화 (작업지시 6번): 순서 · 고정 · 접기 · 좌우 · 너비 · 로컬 캐시 · 서버 본문
// Value: protects=관리자별 메뉴 배치가 저장 · 복원되고 메뉴가 바뀌어도 깨지지 않음; fails_when=모르는 id 로 탭이 사라지거나 새 탭이 안 보임; seam=adminNavPrefs.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MENU } from '../admin/adminNav.js';
import {
  DEFAULT_PREFS, NAV_WIDTH, PINNED_GROUP, arrangeMenu, clearLocalPrefs, dropId, moveGroup, moveId, moveTab, normalizePrefs, placeGroup, prefsBody, readLocalPrefs, resize, togglePin,
  writeLocalPrefs,
} from '../admin/adminNavPrefs.js';

const ids = (menu) => menu.map((g) => g.id);
const tabs = (menu, id) => menu.find((g) => g.id === id).tabs.map(([t]) => t);

test('설정이 없거나 모양이 틀리면 기본값 (원래 메뉴 그대로)', () => {
  assert.deepEqual(normalizePrefs(null), { ...DEFAULT_PREFS, groupOrder: [], tabOrder: {}, pinned: [] });
  const p = normalizePrefs({ collapsed: 'yes', side: 'top', width: 9999, groupOrder: ['Bad Id', 'agents', 'agents'], pinned: 3 });
  assert.equal(p.collapsed, false);
  assert.equal(p.side, 'left');
  assert.equal(p.width, NAV_WIDTH.max);
  assert.deepEqual(p.groupOrder, ['agents']);
  assert.deepEqual(p.pinned, []);
  assert.deepEqual(ids(arrangeMenu(MENU, null)), MENU.map((g) => g.id));
});

test('묶음 · 항목 순서를 바꾸면 그 순서로, 사라진 id 는 빼고 새 메뉴는 뒤에 붙는다', () => {
  let p = moveGroup(MENU, null, 'today', -2);
  assert.deepEqual(ids(arrangeMenu(MENU, p)).slice(-3), ['today', 'dev', 'content']);
  p = moveGroup(MENU, p, 'agents', -1);
  assert.equal(ids(arrangeMenu(MENU, p))[0], 'agents', '맨 위에서 더 위로는 그대로');
  p = moveTab(MENU, p, 'agents', 'agent-list', -1);
  assert.equal(tabs(arrangeMenu(MENU, p), 'agents')[0], 'agent-list');
  // 메뉴에서 사라진 id · 모르는 묶음은 무시, 저장에 없던 새 탭은 원래 순서로 끝에
  const menu = arrangeMenu(MENU, { groupOrder: ['gone', 'dev'], tabOrder: { dev: ['audit', 'gone-tab'] } });
  assert.equal(menu[0].id, 'dev');
  assert.deepEqual(tabs(menu, 'dev'), ['audit', 'queries']);
  assert.equal(menu.flatMap((g) => g.tabs).length, MENU.flatMap((g) => g.tabs).length, '탭이 하나도 사라지지 않음');
});

test('끌어 놓기 · 위아래 이동: 끝을 넘거나 같은 자리면 그대로', () => {
  assert.deepEqual(moveId(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(moveId(['a', 'b', 'c'], 'a', 1), ['b', 'a', 'c']);
  assert.deepEqual(dropId(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(dropId(['a', 'b'], 'a', 'a'), ['a', 'b']);
  const p = moveTab(MENU, null, 'today', 'reports', 'dashboard');
  assert.equal(tabs(arrangeMenu(MENU, p), 'today')[0], 'reports');
});

test('고정: 맨 위 "자주 쓰는 항목" 묶음에 나오고 원래 자리에도 남는다 · 다시 누르면 풀림 · 고정 안 순서도 바꿈', () => {
  let p = togglePin(null, 'agent-list');
  p = togglePin(p, 'audit');
  const menu = arrangeMenu(MENU, p);
  assert.equal(menu[0].id, PINNED_GROUP);
  assert.deepEqual(menu[0].tabs.map(([t]) => t), ['agent-list', 'audit']);
  assert.ok(tabs(menu, 'agents').includes('agent-list'));
  p = moveTab(MENU, p, PINNED_GROUP, 'audit', -1);
  assert.deepEqual(arrangeMenu(MENU, p)[0].tabs.map(([t]) => t), ['audit', 'agent-list']);
  p = togglePin(togglePin(p, 'audit'), 'agent-list');
  assert.notEqual(arrangeMenu(MENU, p)[0].id, PINNED_GROUP, '고정이 없으면 묶음도 없음');
});

test('꾹 눌러 끌기: 묶음을 다른 묶음 앞 · 맨 끝으로, 모르는 id 는 그대로', () => {
  const order = (p) => ids(arrangeMenu(MENU, p));
  let p = placeGroup(MENU, null, 'today', 'agents');
  assert.deepEqual(order(p), ['today', 'agents', 'users', 'analytics', 'dev', 'content']);
  p = placeGroup(MENU, p, 'agents', null);
  assert.deepEqual(order(p), ['today', 'users', 'analytics', 'dev', 'content', 'agents']);
  assert.deepEqual(order(placeGroup(MENU, p, 'users', 'users')), order(p), '제자리');
  assert.deepEqual(order(placeGroup(MENU, p, 'gone', 'users')), order(p), '모르는 묶음');
  assert.deepEqual(order(placeGroup(MENU, p, 'users', 'gone')).at(-1), 'users', '모르는 자리는 맨 끝');
  // 고정 묶음이 있어도 묶음 순서만 바뀐다 (고정은 늘 맨 위)
  const pinned = arrangeMenu(MENU, placeGroup(MENU, togglePin(null, 'audit'), 'dev', 'agents'));
  assert.deepEqual(ids(pinned).slice(0, 3), [PINNED_GROUP, 'dev', 'agents']);
});

test('너비는 240~360 (예전에 저장한 좁은 너비는 240 으로) · 서버 본문은 정리된 설정', () => {
  assert.equal(resize(null, 50).width, 240);
  assert.equal(normalizePrefs({ width: 200 }).width, 240);
  assert.equal(normalizePrefs({}).width, 260);
  assert.equal(resize(null, 999).width, 360);
  assert.equal(resize(null, 283.4).width, 283);
  assert.deepEqual(Object.keys(prefsBody({ collapsed: true, junk: 1 }).prefs).sort(), ['collapsed', 'groupOrder', 'pinned', 'side', 'tabOrder', 'width']);
});

test('로컬 캐시: 저장 · 복원 · 지우기, 저장소가 막혀도 조용히 기본값', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  assert.equal(writeLocalPrefs({ collapsed: true, side: 'right' }, storage), true);
  assert.equal(readLocalPrefs(storage).side, 'right');
  clearLocalPrefs(storage);
  assert.equal(readLocalPrefs(storage).side, 'left');
  const broken = { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); }, removeItem: () => { throw new Error('막힘'); } };
  assert.equal(readLocalPrefs(broken).collapsed, false);
  assert.equal(writeLocalPrefs({}, broken), false);
  assert.doesNotThrow(() => clearLocalPrefs(broken));
});

test('화면: 접기 · 편집 · 고정 · 좌우 · 너비 · 초기화 · 모바일 서랍 · 서버 자동 저장', () => {
  const src = readFileSync(new URL('../admin/AdminSideNav.jsx', import.meta.url), 'utf8') + readFileSync(new URL('../admin/AdminApp.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../admin/admin.css', import.meta.url), 'utf8');
  for (const key of ['adminNavCollapse', 'adminNavExpand', 'adminNavEdit', 'adminNavPin', 'adminNavReset', 'adminNavOpen', 'adminNavResize', 'adminNavRight']) assert.ok(src.includes(`'${key}'`), key); // 화면 글자는 번역 키로 (관리자 셸 i18n 규칙)
  assert.match(src, /call\('PUT', '\/admin\/me\/preferences'/);
  assert.match(src, /call\('DELETE', '\/admin\/me\/preferences'/);
  assert.match(src, /draggable=\{editing\}/);
  assert.match(src, /onPointerDown=\{group\.pinned \? undefined : \(e\) => startGroupDrag\(e, group\.id\)\}/, '묶음 제목을 꾹 눌러 끈다');
  assert.ok(src.includes("'adminNavGroupDragHint'"));
  assert.doesNotMatch(css, /\.side-resize \{[^}]*right: -/, '너비 손잡이가 메뉴 밖으로 나가면 가로 스크롤이 생긴다');
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*nav\.side\.open \{ transform: none; \}/, '모바일은 서랍');
  assert.match(css, /\.admin\.nav-right \{ flex-direction: row-reverse; \}/);
});
