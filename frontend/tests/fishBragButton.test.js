import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('HUD: 버그 신고 단추 자리에 물고기 자랑하기 단추 · 누르면 가방 물고기 칸', () => {
  const hud = read('../src/components/WorldHud.jsx');
  assert.match(hud, /className="beta-feedback-button fish-brag-button" onClick=\{\(\) => engine\?\.openBag\('fish'\)\}/);
  assert.doesNotMatch(hud, /openPhone\('feedback'\)/, 'HUD 에서 버그 신고는 빠짐');
  assert.match(read('../src/components/Phone.jsx'), /feedback/, '버그 신고는 폰 안에 남음');
  // 글자 없이 🐟 그림만 · 이름은 aria-label
  assert.match(hud, /aria-label=\{t\('hudFishBrag'\)\}><span aria-hidden="true">🐟<\/span><\/button>/);
});

test('가방 물고기 칸: 줄을 눌러도 자랑 · 자랑 단추는 두 번 부르지 않음', () => {
  const bag = read('../src/components/BagPanel.jsx');
  assert.match(bag, /onClick=\{onShow && !showing \? \(\) => onShow\(item\) : undefined\}/);
  assert.match(bag, /e\.stopPropagation\(\); onShow\(item\);/);
});

test('문구: 한국어 · 영어', async () => {
  const ko = (await import('../src/i18n/locales/ko.js')).default;
  const en = (await import('../src/i18n/locales/en.js')).default;
  assert.equal(ko.hudFishBrag, '물고기 자랑하기');
  assert.ok(en.hudFishBrag && en.hudFishBragTitle && ko.hudFishBragTitle);
});
