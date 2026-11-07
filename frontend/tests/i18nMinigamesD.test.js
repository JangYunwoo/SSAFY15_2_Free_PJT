import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

// 미니게임 안내 문구 영문화 — group D: factory · garden · stairs · duckboat · duckboatMulti · duckboatRecords
const HANGUL = /[가-힣]/;
const FILES = ['factory.js', 'garden.js', 'stairs.js', 'duckboat.js', 'duckboatMulti.js', 'duckboatRecords.js'];
const PREFIXES = ['miniFactory', 'miniGarden', 'miniStairs', 'miniDuckboat'];
const dir = new URL('../src/game/minigames/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
// 주석 · static meta 블록 · signTexture(…) 줄은 한국어가 남아도 됨 (세계 장식 · 다른 작업에서 처리)
const codeLines = (source) => source.replace(/static meta = \{[\s\S]*?\};/g, '').split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line) && !line.includes('signTexture('));

// Value: protects=D조 게임 파일에 한국어 고정 문구가 남지 않음; fails_when=i18n.t 없이 한국어를 넣음; why_new=미니게임 영문화 2차(D); seam=소스; no_claim=번역 품질
test('group D minigame files route in-game copy through i18n', () => {
  for (const name of FILES) {
    assert.deepEqual(codeLines(read(name)).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments/meta`);
    if (name !== 'duckboat.js') assert.match(read(name), /import \{ i18n \} from '\.\.\/\.\.\/i18n\.js';/, `${name} imports i18n`);
  }
});

// Value: protects=D조 키가 ko/en 짝을 이루고 영어에 한글이 없음; fails_when=키를 한쪽에만 넣거나 영어에 한국어를 남김; why_new=미니게임 영문화 2차(D); seam=locales; no_claim=번역 품질
test('group D keys exist in both locales and English has no Hangul', () => {
  const keys = Object.keys(ko).filter((key) => PREFIXES.some((p) => key.startsWith(p)));
  assert.ok(keys.length >= 140, `expected group D coverage, got ${keys.length}`);
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
    assert.ok(en[key].length > 0, `empty English: ${key}`);
  }
  for (const key of Object.keys(en).filter((k) => PREFIXES.some((p) => k.startsWith(p)))) assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
  // 자리표시자는 양쪽이 같아야 함 (en 이 {josa} 같은 걸 빼는 경우는 D조에 없음)
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of keys) assert.deepEqual(holes(en[key]), holes(ko[key]), `placeholders differ: ${key}`);
});

// Value: protects=바꾼 한국어 원문이 글자 하나 다르지 않고 영어가 실제 영어임; fails_when=카탈로그 값을 잘못 옮김; why_new=미니게임 영문화 2차(D); seam=locales; no_claim=게임 동작
test('group D spot checks keep the original Korean and give English', () => {
  assert.equal(ko.miniDuckboatCursed, '👻 꽝! 저주의 꽥꽥이 — 방향이 반대로!');
  assert.match(en.miniDuckboatCursed, /reversed/i);
  assert.equal(ko.miniFactoryWrongBin, '{name}는 {name} 상자에!');
  assert.match(en.miniFactoryWrongBin, /bin/);
  assert.equal(ko.miniStairsTopReached, '63층 전망대 도착!');
  assert.match(en.miniStairsTopReached, /63/);
  assert.equal(ko.miniGardenWilt, '물이 넘쳐 {name}가 시들었어요');
  assert.equal(ko.miniDuckboatRankOvertake, '추월! {rank}위');
  assert.equal(ko.miniDuckboatItemGiant, '대왕 고무오리');
});

// Value: protects=아이템 이름 · 봇 이름 · 순위 알림이 언어에 따라 바뀜; fails_when=모듈 상수에 한국어를 굳힘; why_new=미니게임 영문화 2차(D); seam=duckboat 런타임; no_claim=화면 렌더
test('duckboat item labels, rival names and rank calls follow the current language', async () => {
  const { i18n } = await import('../src/i18n.js');
  const { rankCall } = await import('../src/game/minigames/duckboatRecords.js');
  assert.equal(i18n.get(), 'ko');
  assert.equal(rankCall(3, 2, false), '추월! 2위');
  i18n.set('en');
  try {
    assert.equal(rankCall(3, 2, false), 'Overtake! #2');
    assert.equal(rankCall(2, 1, true), en.miniDuckboatRankComeback);
    assert.equal(i18n.t('miniDuckboatPickup', { item: `💦 ${i18n.t('miniDuckboatItemCannon')}` }), 'Got 💦 Water Cannon! Press F');
    assert.equal(i18n.t('miniDuckboatRival1'), 'Ttukseom Duck');
  } finally { i18n.set('ko'); }
});
