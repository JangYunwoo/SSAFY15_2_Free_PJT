import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { i18n } from '../src/i18n.js';

const HANGUL = /[가-힣]/;
const dir = new URL('../src/game/minigames/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));
// static meta 블록 · signTexture(3D 간판 그림) · 조사 계산용 한국어 이름(nameKey 가 함께 있는 표)과 josa() 조사 인자는 번역 대상이 아님
const stripMeta = (source) => source.replace(/static meta = \{[\s\S]*?\};/g, '');
const allowed = (line) => /signTexture\(/.test(line) || /^const shops = \[/.test(line.trim()) || (/nameKey: 'mini/.test(line) && /\bname: '/.test(line)) || /josa\(/.test(line);

const FILES = ['catchball.js', 'fielding.js', 'feed.js', 'karaoke.js', 'guide.js', 'parade.js'];
const PREFIXES = ['miniCatchball', 'miniFielding', 'miniFeed', 'miniKaraoke', 'miniGuide', 'miniParade'];

// Value: protects=B조 미니게임(캐치볼 · 수비왕 · 먹이 주기 · 노래방 · 길 안내 · 퍼레이드)에 한국어 고정 문구가 남지 않음; fails_when=t() 없이 한국어를 넣음; why_new=미니게임 영문화 2차; seam=소스; no_claim=번역 품질
test('group B minigames route fixed copy through i18n', () => {
  for (const name of FILES) {
    const leaks = codeLines(stripMeta(read(name))).filter((line) => HANGUL.test(line) && !allowed(line));
    assert.deepEqual(leaks, [], `${name} still has Korean outside comments / meta / sign textures`);
  }
});

// Value: protects=B조 키가 ko/en 양쪽에 있고 영어에 한글이 없음; fails_when=키를 한쪽에만 넣거나 영어에 한국어를 남김; why_new=미니게임 영문화 2차; seam=locales; no_claim=번역 품질
test('group B keys exist in both locales and English has no Hangul', () => {
  const keys = Object.keys(ko).filter((key) => PREFIXES.some((p) => key.startsWith(p)));
  assert.ok(keys.length >= 140, `expected the group B block, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(en).filter((k) => PREFIXES.some((p) => k.startsWith(p)))) assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
  // 게임 소스가 쓰는 키는 모두 카탈로그에 있어야 함
  for (const name of FILES) {
    for (const m of read(name).matchAll(/'(mini[A-Za-z]+)'/g)) {
      if (PREFIXES.some((p) => m[1].startsWith(p))) assert.equal(typeof ko[m[1]], 'string', `${name} uses unknown key ${m[1]}`);
    }
  }
});

// Value: protects=한국어 값이 바꾸기 전 원문과 글자 하나 다르지 않고, 영어는 영어로 나오며 조사 자리표시자가 동작함; fails_when=원문을 바꾸거나 영어 번역을 빠뜨림; why_new=미니게임 영문화 2차; seam=locales; no_claim=게임 동작
test('group B spot checks keep the original Korean and read as English', () => {
  assert.equal(ko.miniCatchballThrowPerfect, '스트라이크 송구! +10');
  assert.equal(en.miniCatchballThrowPerfect, 'Strike throw! +10');
  assert.equal(ko.miniFieldingSitHitSecond, '안타 · 주자 2루 · 홈 송구로 실점 방지!');
  assert.equal(ko.miniParadeCamHudHint, '허리 위가 카메라에 다 보이게 서서 — 대장이 보여 준 동작을 "내 차례"에 박자 맞춰 몸으로! (키보드도 돼요)');
  assert.match(en.miniParadeCamHudHint, /your turn/);
  const before = i18n.get();
  try {
    i18n.set('ko');
    assert.equal(i18n.t('miniFeedHungry', { name: '코끼리', josa: '가' }), '코끼리가 배고파요!');
    assert.equal(i18n.t('miniGuideNear', { dir: '북동' }), '거의 맞아요! (북동쪽) +5');
    i18n.set('en');
    assert.equal(i18n.t('miniFeedHungry', { name: 'Elephant', josa: '가' }), 'Elephant is hungry!');
    assert.equal(i18n.t('miniFieldingSafeBase', { base: i18n.t('miniFieldingBaseThird') }), 'Safe! Runner reaches 3rd');
  } finally { i18n.set(before); }
});
