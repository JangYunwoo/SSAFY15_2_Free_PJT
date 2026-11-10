import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { MENU, NAV_KEYS, TAB_KEYS, TABS, tabLabel, tabLabelIn } from '../admin/adminNav.js';

const HANGUL = /[가-힣]/;
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=관리자 셸(메뉴 · 로그인 · 점검 띠) 번역 키가 ko/en 짝을 이루고 메뉴 한국어가 adminNav 원문과 같음; fails_when=탭을 더했는데 키가 없거나 라벨이 어긋남; why_new=관리자 셸 영문화; seam=adminNav 키 표; no_claim=관리자 화면 본문(한국어 유지)
test('admin shell keys stay paired and mirror the Korean menu labels', () => {
  const keys = Object.keys(en).filter((key) => key.startsWith('admin'));
  assert.ok(keys.length >= 45, `admin keys: ${keys.length}`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const group of MENU) assert.equal(ko[NAV_KEYS[group.id]], group.label, `group ${group.id}`);
  for (const [id, label] of TABS) assert.equal(ko[TAB_KEYS[id]], label, `tab ${id}`);
  const t = (key) => en[key] ?? key;
  assert.equal(tabLabelIn('heatmap', t), 'Island map');
  assert.equal(tabLabelIn('heatmap', (key) => key), tabLabel('heatmap'), 'unknown language falls back to Korean');
  assert.equal(tabLabelIn('nope', t), tabLabel('nope'));
});

// Value: protects=AdminApp · Login 에 고정 한국어가 남지 않고 언어 선택이 있음; fails_when=t() 없이 문구를 넣음; why_new=관리자 셸 영문화; seam=소스; no_claim=각 탭 화면
test('admin app shell and login route fixed copy through i18n and offer a language switch', async () => {
  for (const name of ['AdminApp.jsx', 'AdminSideNav.jsx', 'Login.jsx']) {
    const source = await readFile(new URL(`../admin/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  const app = await readFile(new URL('../admin/AdminSideNav.jsx', import.meta.url), 'utf8'); // 메뉴 · 언어 선택은 AdminSideNav (작업지시 6번 메뉴 개인화)
  assert.match(app, /<select value=\{language\} onChange=\{\(e\) => setLanguage\(e\.target\.value\)\}>/);
});
