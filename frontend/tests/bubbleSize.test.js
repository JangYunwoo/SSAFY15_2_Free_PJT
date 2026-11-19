import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prefs } from '../src/game/prefs.js';
import { BUBBLE_SIZE, BUBBLE_SIZES, bubbleSize, bubbleScale, setBubbleSize, applyBubbleSize } from '../src/game/bubbleSize.js';

test('말풍선 크기: 기본은 보통, 고르면 prefs 에 저장되고 배율이 커진다', () => {
  prefs.replace({});
  assert.equal(bubbleSize(), 'normal');
  assert.equal(bubbleScale(), 1);
  assert.equal(setBubbleSize('large'), 'large');
  assert.equal(prefs.get(BUBBLE_SIZE), 'large');
  assert.equal(bubbleScale(), 1.3);
  assert.equal(setBubbleSize('xlarge'), 'xlarge');
  assert.equal(bubbleScale(), 1.6);
  assert.equal(setBubbleSize('xxlarge'), 'xxlarge');
  assert.equal(bubbleScale(), 2);
  assert.equal(setBubbleSize('max'), 'max');
  assert.equal(bubbleScale(), 2.5);
  assert.equal(setBubbleSize('normal'), 'normal');
  assert.equal(prefs.get(BUBBLE_SIZE), undefined);
});

test('말풍선 크기: 5단계 모두 한국어 · 영어 이름이 있다', async () => {
  const ko = (await import('../src/i18n/locales/ko.js')).default;
  const en = (await import('../src/i18n/locales/en.js')).default;
  for (const { id } of BUBBLE_SIZES) assert.ok(ko[`phoneBubbleSize_${id}`] && en[`phoneBubbleSize_${id}`], id);
  assert.equal(ko.phoneBubbleSize_max, '최대');
});

test('말풍선 크기: 모르는 값은 무시하고 보통으로 본다', () => {
  prefs.replace({ [BUBBLE_SIZE]: 'huge' });
  assert.equal(bubbleSize(), 'normal');
  assert.equal(setBubbleSize('giant'), 'normal');
  assert.equal(prefs.get(BUBBLE_SIZE), 'huge');
  prefs.replace({});
});

test('말풍선 크기: CSS 변수 --bubble-scale 로 화면에 반영', () => {
  const set = {};
  const root = { style: { setProperty: (k, v) => { set[k] = v; } } };
  prefs.replace({ [BUBBLE_SIZE]: 'xlarge' });
  applyBubbleSize(root);
  assert.equal(set['--bubble-scale'], '1.6');
  prefs.replace({});
  applyBubbleSize(root);
  assert.equal(set['--bubble-scale'], '1');
  assert.deepEqual(BUBBLE_SIZES.map((s) => s.id), ['normal', 'large', 'xlarge', 'xxlarge', 'max']);
});

test('말풍선 CSS 는 배율을 쓰고 휴대폰 폭을 넘지 않는다', () => {
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  const rule = css.match(/\n\.nbubble \{[^}]*\}/)[0];
  assert.match(rule, /font-size: calc\(15px \* var\(--bs\)\)/);
  assert.match(rule, /max-width: min\(calc\(220px \* var\(--bs\)\), 70vw\)/);
});
