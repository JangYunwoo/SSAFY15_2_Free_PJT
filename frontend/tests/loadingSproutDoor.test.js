import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { sproutPose, SPROUT_BASE } from '../src/game/bootSprout.js';
import { roParticle, enteringText, headingText, islandNameAt, irisCoverRadius } from '../src/game/doorTransition.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
const tKo = (key, v) => fill(ko[key], v), tEn = (key, v) => fill(en[key], v);

test('로딩 새싹: 씨앗 → 떡잎 → 잎 → 꽃봉오리 → 꽃 순서로 자람', () => {
  const at = (p) => sproutPose(p);
  assert.equal(at(0).seed, 1); assert.equal(at(0).stem, null, '처음엔 씨앗만 (줄기 없음)');
  assert.ok(at(0.25).seed < 0.1 && at(0.25).stem && at(0.25).leaves[0].s > 0.9 && at(0.25).leaves[1].s === 0, '25%: 떡잎');
  assert.ok(at(0.65).leaves[2].s > 0.5 && at(0.65).bud === 0, '65%: 잎 세 쌍 · 아직 봉오리 없음');
  assert.ok(at(0.85).bud > 0.5 && at(0.85).bloom === 0, '85%: 꽃봉오리');
  const end = at(1);
  assert.equal(end.bloom, 1); assert.equal(end.bud, 0); assert.equal(end.done, true, '100%: 꽃 · 반짝');
  let last = SPROUT_BASE + 1;
  for (let p = 0; p <= 1.0001; p += 0.05) { const { tipY } = at(p); assert.ok(tipY <= last + 1e-9, `${p.toFixed(2)} 에서 줄기가 줄어듦`); last = tipY; }
  assert.ok(end.tipY < end.leaves[2].y - 10, '꽃은 맨 위 잎보다 위에서 핌');
  assert.deepEqual(at(-1), at(0)); assert.deepEqual(at(5), at(1));
});

test('로딩 화면: 로고 · 하트 · 카드 · 자동차 · 파일 수 없음 · 단계 문구와 퍼센트 같은 크기', () => {
  const jsx = src('components/LoadingScreen.jsx'), css = src('styles/style.css');
  for (const gone of ['boot-logo', 'title-heart', 'boot-card', '🚗', 'boot-car', 'bootFiles']) assert.ok(!jsx.includes(gone), `${gone} 없음`);
  assert.match(jsx, /<Sprout pct=\{pct\} \/>/);
  assert.match(css, /#loading \.boot-step, #loading \.boot-pct \{ font-size: 17px;/);
  assert.doesNotMatch(css, /#loading \.boot-(logo|card|car|files)\b/);
  assert.equal(ko.bootFiles, undefined); assert.equal(en.bootFiles, undefined);
});

test('건물 출입 문구: ○○에 들어가는 중 · ○○(으)로 가는 중 · 받침 따라 로 / 으로', () => {
  assert.equal(roParticle('동글서울'), '로', 'ㄹ 받침');
  assert.equal(roParticle('강원 아일랜드'), '로', '받침 없음');
  assert.equal(roParticle('농장섬'), '으로', 'ㅁ 받침');
  assert.equal(roParticle('ABC'), '로');
  assert.equal(enteringText(tKo, '크림슨 카지노'), '크림슨 카지노에 들어가는 중…');
  assert.equal(headingText(tKo, '농장섬'), '농장섬으로 가는 중…');
  assert.equal(headingText(tKo, '동글서울'), '동글서울로 가는 중…');
  assert.equal(headingText(tEn, '농장섬'), 'Heading to 농장섬…');
  assert.equal(enteringText(tKo, ''), '', '이름 없으면 글자 없음');
  const contains = { farm: (x) => x > 100, gangwon: (x) => x < -100 };
  assert.deepEqual([islandNameAt(200, 0, contains), islandNameAt(-200, 0, contains), islandNameAt(0, 0, contains)], ['농장섬', '강원 아일랜드', '동글서울']);
  assert.equal(irisCoverRadius(0, 0, 300, 400), 500, '가장 먼 모서리까지');
});

test('엔진: 가게 · 집 · 주거 건물은 원형 전환 + 글자 · 처음 화면 · 지하철 · 택시는 예전 그대로', () => {
  const engine = src('game/engine.js'), app = src('App.jsx'), css = src('styles/style.css');
  assert.match(app, /<div id="fade"><span className="fade-text" aria-live="polite" \/><\/div>/);
  assert.match(engine, /function transition\(fn, \{ iris = false, text = '' \} = \{\}\)/);
  assert.match(engine, /\}, doorEnter\(SHOP_INFO\[door\.shop\]\?\.title\)\);/, '가게 (카지노 · 수산시장 포함)');
  assert.match(engine, /\}, doorEnter\(r\.name\)\);/, '집');
  assert.match(engine, /\}, doorEnter\(place\)\);/, '주거 건물 로비 · 층 · 농장 빌딩 층');
  assert.match(engine, /\{ iris: toIsland, text: toIsland \? headingText\(i18n\.t, islandNameAt\(x, z, \{ farm: onFarmIsland, gangwon: onGangwonIsland \}\)\) : '' \}/, '섬으로 나올 때');
  assert.match(engine, /prefers-reduced-motion: reduce/, '움직임 줄이기면 서서히');
  assert.match(css, /#fade\.iris \{[^}]*mask: radial-gradient\(circle at var\(--x, 50%\) var\(--y, 50%\)/);
  assert.equal((engine.match(/doorEnter\(/g) || []).length, 3, '원형 전환 + 들어가는 글자는 가게 · 집 · 주거 3곳만');
});
