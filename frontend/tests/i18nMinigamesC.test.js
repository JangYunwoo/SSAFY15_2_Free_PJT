import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const FILES = ['flight.js', 'fashion.js', 'claw.js', 'homerun.js', 'conductor.js', 'kpop.js'];
const PREFIXES = ['miniFlight', 'miniFashion', 'miniClaw', 'miniHomerun', 'miniConductor', 'miniKpop'];
const dir = new URL('../src/game/minigames/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
// 주석 · static meta 블록 · signTexture(3D 간판) 줄은 뺀 코드 줄
const codeLines = (source) => source.replace(/static meta = \{[\s\S]*?\};/g, '').split(/\r?\n/)
  .filter((line) => !/signTexture\(/.test(line))
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=group C 게임 파일(비행기 · 패션 · 인형뽑기 · 홈런 · 지휘자 · K-팝)에 한국어 고정 문구가 남지 않음; fails_when=i18n.t 없이 한국어를 넣음; why_new=미니게임 안내 문구 영문화 2차; seam=소스; no_claim=번역 품질
test('group C minigame files route every in-game string through i18n', () => {
  for (const name of FILES) {
    assert.deepEqual(codeLines(read(name)).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments/meta/signTexture`);
    assert.match(read(name), /import \{ i18n \} from '\.\.\/\.\.\/i18n\.js';/, `${name} imports i18n`);
  }
});

// Value: protects=group C 키가 ko/en 양쪽에 있고 영어에 한글이 없으며, 소스가 쓰는 키가 모두 카탈로그에 있음; fails_when=키를 한쪽에만 넣거나 오타; why_new=미니게임 안내 문구 영문화 2차; seam=locales; no_claim=번역 품질
test('group C keys stay paired, English has no Hangul and every key used in source exists', () => {
  const keys = Object.keys(ko).filter((key) => PREFIXES.some((p) => key.startsWith(p)));
  assert.ok(keys.length >= 140, `expected the group C block, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(en).filter((k) => PREFIXES.some((p) => k.startsWith(p)))) assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
  for (const name of FILES) {
    const used = [...read(name).matchAll(/'(mini[A-Za-z]+)'/g)].map((m) => m[1]).filter((key) => PREFIXES.some((p) => key.startsWith(p)));
    for (const key of used) assert.equal(typeof ko[key], 'string', `${name} uses unknown key ${key}`);
  }
});

// Value: protects=한국어 값이 원래 화면 문구와 글자 하나 다르지 않고 영어가 영어임; fails_when=값을 바꾸거나 자리표시자를 깨뜨림; why_new=미니게임 안내 문구 영문화 2차; seam=locales; no_claim=전체 키
test('group C spot checks keep the original Korean copy and natural English', () => {
  assert.equal(ko.miniFlightCancelled, '{plane} 항공편이 결항되었습니다.');
  assert.equal(en.miniFlightCancelled, 'Flight {plane} has been cancelled.');
  assert.equal(ko.miniClawCamHint, '✋ 손을 움직이면 집게가 따라가요 (손을 위로 올리면 안쪽으로) → ✊ 주먹을 쥐면 내려가서 집기!');
  assert.equal(ko.miniKpopHowHeart, '두 손을 머리 위에서 모으기');
  assert.equal(ko.miniConductorTipAdagio, '천천히… 아주 느긋하게');
  assert.equal(ko.miniHomerunHrStreak, '홈런!! {streak}연속 +{pts}');
  assert.match(en.miniHomerunHrStreak, /^HOME RUN!! \{streak\} in a row \+\{pts\}$/);
  assert.equal(ko.miniFashionItem, en.miniFashionItem);
});
