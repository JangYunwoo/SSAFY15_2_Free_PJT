import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { i18n } from '../src/i18n.js';
import { localizeLandmark, localizeNpcName, localizePlace, localizeShopTitle, localizeZone } from '../src/i18n/content.js';
import { GU } from '../src/game/seoulData.js';
import { PROPERTY_MESSAGES, blockerText, propertyMessage } from '../src/game/housing.js';

const HANGUL = /[가-힣]/;
// 데이터 모듈은 three.js · DOM 을 끌어오므로 소스에서 이름만 읽는다
const source = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const names = async (path, pattern) => [...(await source(path)).matchAll(pattern)].map((m) => m[1]);

// Value: protects=명소 · 25개 구 · 상점 · 주민 이름이 영어에서 전부 영어로 바뀌고 한국어는 그대로; fails_when=데이터에 이름을 더했는데 표에 없음; why_new=동적 콘텐츠 영문화; seam=content.js 표; no_claim=표기 품질
test('every landmark, district, shop and NPC name has an English label and Korean stays untouched', async () => {
  const landmarks = await names('../src/data/landmarkSites.js', /^  [a-zA-Z0-9_]+: \{ name: '([^']+)'/gm);
  assert.ok(landmarks.length >= 45, `landmark sites parsed: ${landmarks.length}`);
  for (const name of landmarks) {
    assert.doesNotMatch(localizeLandmark(name, 'en'), HANGUL, `landmark ${name}`);
    assert.equal(localizeLandmark(name, 'ko'), name);
  }
  for (const gu of GU) assert.equal(localizeZone(gu.name, 'en'), gu.eng);
  const interior = await source('../src/game/interior.js');
  const shopInfo = interior.slice(interior.indexOf('export const SHOP_INFO = {'));
  const titles = [...shopInfo.matchAll(/\btitle: '([^']+)'/g)].map((m) => m[1]);
  const keepers = [...shopInfo.matchAll(/keeper: \{ name: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(titles.length >= 9 && keepers.length >= 7, `shops parsed: ${titles.length} / ${keepers.length}`);
  for (const title of titles) assert.doesNotMatch(localizeShopTitle(title, 'en'), HANGUL, `shop ${title}`);
  for (const keeper of keepers) assert.doesNotMatch(localizeNpcName(keeper, 'en'), HANGUL, `keeper ${keeper}`);
  const npcs = await names('../src/game/npcs.js', /^  [a-zA-Z0-9_]+: \{ name: '([^']+)'/gm);
  const six = await names('../src/game/sixNpcs.js', /code: '[a-z]+', name: '([^']+)'/g);
  assert.ok(npcs.length >= 20 && six.length >= 8, `npcs parsed: ${npcs.length} / ${six.length}`);
  for (const name of [...npcs, ...six]) {
    assert.doesNotMatch(localizeNpcName(name, 'en'), HANGUL, `npc ${name}`);
    assert.equal(localizeNpcName(name, 'ko'), name);
  }
  assert.equal(localizeZone('63빌딩', 'en'), '63 Building');
  assert.equal(localizePlace({ id: 'b63', name: '63빌딩', cat: '명소' }, 'en').name, '63 Building');
  assert.equal(localizeNpcName('김싸피', 'en'), 'Kim SSAFY');
  assert.equal(localizeNpcName('', 'en'), '');
  assert.equal(localizeZone(undefined, 'en'), undefined);
});

// Value: protects=부동산 오류 문구가 코드마다 ko/en 짝을 이루고, 한국어는 housing.js 표와 같으며, 영어를 고르면 영어가 나옴; fails_when=표에 코드를 더했는데 카탈로그에 없음; why_new=동적 콘텐츠 영문화; seam=housing.js propertyMessage; no_claim=서버 코드 목록
test('property error messages come from the catalog per code, identical in Korean', () => {
  for (const [code, message] of Object.entries(PROPERTY_MESSAGES)) {
    assert.equal(ko[`housingError_${code}`], message, code);
    assert.equal(typeof en[`housingError_${code}`], 'string', `en ${code}`);
    assert.doesNotMatch(en[`housingError_${code}`], HANGUL, `en ${code}`);
  }
  const before = i18n.get();
  try {
    i18n.set('ko');
    assert.equal(propertyMessage('INSUFFICIENT_COIN'), PROPERTY_MESSAGES.INSUFFICIENT_COIN);
    assert.equal(blockerText({ code: 'PROPERTY_COLLATERALIZED', details: { loanStatus: 'OVERDUE' } }), ko.housingErrorOverdue);
    i18n.set('en');
    assert.equal(propertyMessage('INSUFFICIENT_COIN'), 'Not enough Nyang');
    assert.equal(propertyMessage('UNKNOWN_CODE'), undefined);
    assert.match(blockerText({ code: 'PROPERTY_COLLATERALIZED', details: { loanStatus: 'OVERDUE' } }), /overdue loan/);
  } finally { i18n.set(before); }
});

// Value: protects=HUD 위치 카드 · 주민 목록 · 대화창 · 퀘스트 수첩이 이름표를 거쳐 그린다; fails_when=원문을 바로 그리도록 되돌림; why_new=동적 콘텐츠 영문화; seam=컴포넌트 소스; no_claim=렌더 결과
test('HUD, residents, dialog and quest log route dynamic names through the label tables', async () => {
  const read = (name) => readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
  assert.match(await read('WorldHud.jsx'), /inside \? localizeShopTitle\(place, language\) : localizeZone\(hud\.zone, language\)/);
  assert.match(await read('ResidentsPanel.jsx'), /localizeZone\(r\.where, language\)/);
  assert.match(await read('Dialog.jsx'), /localizeNpcName\(dialog\.name, language\)/);
  assert.match(await read('QuestLog.jsx'), /localizeNpcName\(g\.giver, language\)/);
});
