import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { i18n } from '../src/i18n.js';
import { INTRO } from '../src/game/minigames/intro.js';
import { miniTitle, miniHint, miniResultTitle, miniIntroLines } from '../src/game/minigames/metaText.js';

const HANGUL = /[가-힣]/;
const dir = new URL('../src/game/minigames/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=미니게임 셸 번역 키가 ko/en 짝을 이루고 영어에 한글이 없음; fails_when=키를 한쪽에만 넣거나 영어에 한국어를 남김; why_new=미니게임 영문화 1차; seam=locales; no_claim=번역 품질
test('minigame shell translation keys stay paired and English contains no Hangul', () => {
  const keys = Object.keys(en).filter((key) => key.startsWith('mini'));
  assert.ok(keys.length >= 130, `expected broad minigame coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => k.startsWith('mini'))) assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
});

// Value: protects=게임 제목 · 힌트 · 결과 제목 · 소개 문구의 한국어가 static meta · intro.js 와 글자 하나 다르지 않음; fails_when=한쪽만 고침; why_new=미니게임 영문화 1차; seam=소스 문자열; no_claim=게임 동작
test('Korean catalog entries mirror every game meta and intro line exactly', () => {
  const files = readdirSync(dir).filter((name) => name.endsWith('.js'));
  const metas = new Map();
  for (const name of files) {
    const source = read(name);
    for (const block of source.matchAll(/static meta = \{([\s\S]*?)\};/g)) {
      const id = /\bid: '([a-z]+)'/.exec(block[1])?.[1] || (block[1].includes('...CatchBallGame.meta') ? 'catchball' : null); // fielding.js 가 index.js 의 'catchball'
      if (!id) continue;
      const pick = (field) => new RegExp(`\\b${field}: '((?:[^'\\\\]|\\\\.)*)'`).exec(block[1])?.[1];
      metas.set(id, { title: pick('title'), hint: pick('hint'), resultTitle: pick('resultTitle'), raw: block[1] });
    }
  }
  const ids = Object.keys(ko).filter((key) => key.startsWith('miniTitle_')).map((key) => key.slice('miniTitle_'.length));
  assert.ok(ids.length >= 20, `expected the solo and duo games, got ${ids.length}`);
  for (const id of ids) {
    const meta = metas.get(id);
    assert.ok(meta, `static meta for ${id}`);
    if (meta.title) assert.equal(ko[`miniTitle_${id}`], meta.title, `${id} title`);
    if (meta.hint) assert.equal(ko[`miniHint_${id}`], meta.hint, `${id} hint`);
    if (meta.resultTitle) assert.equal(ko[`miniResult_${id}`], meta.resultTitle, `${id} result title`);
    if (INTRO[id]) assert.equal(ko[`miniIntro_${id}`], INTRO[id].lines.join('|'), `${id} intro lines`);
  }
  // 템플릿 값이 든 두 게임: 자리표시자만 다르다
  assert.equal(ko.miniHint_locks, /hint: `([^`]*)`/.exec(metas.get('locks').raw)[1].replace('${PENALTY}', '{penalty}').replace('${GOAL}', '{goal}'));
  assert.equal(ko.miniTitle_flight, /title: `([^`]*)`/.exec(metas.get('flight').raw)[1].replace('${FLIGHT}', '{plane}'));
});

// Value: protects=셸 코드(소개 화면 · 카운트다운 · 연습 · 카메라 조작)에 한국어 고정 문구가 남지 않음; fails_when=t() 없이 한국어를 넣음; why_new=미니게임 영문화 1차; seam=소스; no_claim=게임별 안내 문구(2차)
test('minigame shell modules route fixed copy through i18n', () => {
  for (const name of ['base.js', 'metaText.js', 'camctl.js']) {
    assert.deepEqual(codeLines(read(name)).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  const camera = readFileSync(new URL('../src/game/cameraGames.js', import.meta.url), 'utf8');
  assert.match(camera, /export const handBonusBadge = \(\) => i18n\.t\('miniHandBonus'/);
  assert.match(camera, /i18n\.t\('miniCameraDenied'\)/);
});

// Value: protects=영어에서 제목 · 힌트 · 결과 · 소개가 영어로 나오고, 키가 없는 게임은 meta 값을 그대로 쓰며, 판마다 정한 결과 제목이 우선; fails_when=fallback 이 깨지거나 영어 키를 못 찾음; why_new=미니게임 영문화 1차; seam=metaText.js; no_claim=DOM 렌더
test('metaText resolves English copy, keeps unknown games as-is and prefers per-round result titles', () => {
  const fruit = { id: 'fruit', title: '과일 받기', hint: 'A/D', resultTitle: '수확 끝!' };
  const locks = { id: 'locks', title: '사랑의 자물쇠 찾기', hint: 'x', resultTitle: '자물쇠 찾기 끝!', params: { penalty: 3, goal: 8 } };
  const unknown = { id: 'battleroyale', title: '그림 총 배틀로얄 · 데모', hint: 'WASD', resultTitle: '끝' };
  const before = i18n.get();
  try {
    i18n.set('ko');
    assert.equal(miniTitle(fruit), '과일 받기');
    assert.equal(miniIntroLines('fruit')[0], INTRO.fruit.lines[0]);
    i18n.set('en');
    assert.equal(miniTitle(fruit), 'Fruit Catch');
    assert.equal(miniHint(fruit), en.miniHint_fruit);
    assert.equal(miniResultTitle(fruit, fruit), 'Harvest over!');
    assert.match(miniHint(locks), /A miss costs 3s — find all 8/);
    assert.equal(miniTitle(unknown), unknown.title);
    assert.equal(miniHint(unknown), unknown.hint);
    assert.equal(miniResultTitle({ ...unknown, resultTitle: undefined }, unknown), 'Done!');
    assert.equal(miniResultTitle({ ...fruit, resultTitle: 'Finished in place 2!' }, fruit), 'Finished in place 2!');
    assert.deepEqual(miniIntroLines('stairs').length, 3);
    assert.doesNotMatch(miniIntroLines('duckboat').join(' '), HANGUL);
    assert.equal(miniIntroLines('nope'), null);
  } finally { i18n.set(before); }
});
