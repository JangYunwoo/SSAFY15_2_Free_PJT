// @covers frontend/src/game/minigames/fruit.js
// @covers frontend/src/game/minigames/fishing.js
// @covers frontend/src/game/minigames/chicken.js
// @covers frontend/src/game/minigames/bugs.js
// @covers frontend/src/game/minigames/soccer.js
// @covers frontend/src/game/minigames/locks.js
// @covers frontend/src/game/minigames/soccerMultiplayer.js
// @covers frontend/src/game/minigames/soccerLobby.js
// @covers frontend/src/game/minigames/soccerChat.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const dir = new URL('../src/game/minigames/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));
// 번역 대상이 아닌 줄: static meta 블록(다른 작업에서 처리) · 3D 간판 텍스처 · 낚시 도감 저장 키(name)
const withoutMeta = (source) => source.replace(/static meta = \{[\s\S]*?\};/g, '');
const skip = (line) => /signTexture\(/.test(line) || /\bnameKey: 'miniFish/.test(line);

const FILES = ['fruit.js', 'fishing.js', 'chicken.js', 'bugs.js', 'soccer.js', 'locks.js', 'soccerMultiplayer.js', 'soccerLobby.js', 'soccerChat.js'];
const PREFIXES = ['miniFruit', 'miniFish', 'miniChicken', 'miniBug', 'miniLocks', 'miniSoccer'];

// Value: protects=A조 미니게임 9개 파일에 한국어 고정 문구가 남지 않음; fails_when=t() 없이 한국어를 넣음; why_new=미니게임 영문화 2차(A); seam=소스; no_claim=문구 품질
test('group A minigame files route every user-visible string through i18n', () => {
  for (const name of FILES) {
    const leaks = codeLines(withoutMeta(read(name))).filter((line) => HANGUL.test(line) && !skip(line));
    assert.deepEqual(leaks, [], `${name} still has Korean outside comments`);
  }
});

// Value: protects=A조가 더한 mini* 키가 ko/en 양쪽에 있고 영어에 한글이 없음; fails_when=한쪽에만 키를 넣거나 영어에 한국어를 남김; why_new=미니게임 영문화 2차(A); seam=locales; no_claim=번역 품질
test('group A minigame keys exist in both locales and English has no Hangul', () => {
  const keys = Object.keys(ko).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 149, `expected the group A catalog, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
    assert.ok(en[key].length > 0 || ko[key].length === 0, `empty English key: ${key}`);
  }
  // 코드에서 참조하는 키가 모두 카탈로그에 있다
  for (const name of FILES) {
    for (const match of read(name).matchAll(/i18n\.t\('(mini[A-Za-z]+)'/g)) assert.equal(typeof ko[match[1]], 'string', `${name} uses unknown key ${match[1]}`);
    for (const match of read(name).matchAll(/(?:nameKey|labelKey): '(mini[A-Za-z]+)'/g)) assert.equal(typeof ko[match[1]], 'string', `${name} table uses unknown key ${match[1]}`);
  }
});

// Value: protects=바꿔 넣은 한국어가 원래 문구와 글자 하나 다르지 않고 영어는 영어임; fails_when=키 값을 손봄; why_new=미니게임 영문화 2차(A); seam=locales; no_claim=전체 키
test('group A spot checks keep the original Korean and give English players English', () => {
  assert.equal(ko.miniFruitComboBroken, '콤보 끊김');
  assert.equal(ko.miniFishRecastKey, 'Space를 꾹 눌러 다시 던지기');
  assert.equal(ko.miniLocksWrong, '이게 아니야! -{penalty}초');
  assert.equal(ko.miniSoccerLobbyPickTeam, '팀을 고르고 준비하기를 눌러 주세요.');
  assert.equal(ko.miniSoccerMultiNoReward, '멀티 축구는 연습 경기로 냥과 개인 기록을 지급하지 않아요.');
  assert.equal(en.miniFruitComboBroken, 'Combo broken');
  assert.match(en.miniFishRecastKey, /^Hold Space/);
  assert.match(en.miniLocksWrong, /\{penalty\}s$/);
  assert.match(en.miniSoccerMultiNoReward, /Nyang/);
  // 자리표시자는 양쪽에 같은 이름으로 있다 (ko 의 josa 류 추가 자리표시자는 없음)
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((p) => k.startsWith(p)))) {
    const names = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(names(en[key]), names(ko[key]), `placeholders differ for ${key}`);
  }
});
