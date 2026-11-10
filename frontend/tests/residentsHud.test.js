import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// 👥 주민 수는 왼쪽 위 날짜 카드 안 (구 이름 다음 줄) · 냥 줄에는 없음
test('resident count lives in the clock card next to the district, not in the coin row', () => {
  const hud = read('../src/components/WorldHud.jsx');
  const at = hud.indexOf('<span id="zoneP">'), zone = hud.slice(at, hud.indexOf('\n', at)); // 구 이름 줄 (한 줄)
  assert.match(zone, /className="zone-name"/);
  assert.match(zone, /<span id="zoneP"><ZonePin \/><span className="zone-name">/, 'drawn pin in front of the place name');
  assert.doesNotMatch(zone, /id="area"/, 'no 강북 · 강남 · 실내 chip: the place name alone is enough and stays on one row');
  assert.match(zone, /<ResidentsPanel onOpenChange=\{setResidentsOpen\} \/>/);
  const row = hud.slice(hud.indexOf('className="hud-status-row"'), hud.indexOf('<HudMenu'));
  assert.doesNotMatch(row, /ResidentsPanel/);
  assert.match(hud, /id="clock" className=\{`hud-where\$\{residentsOpen \? ' residents-open' : ''\}`\}/);
});

// 목록은 카드 밑에 이어 붙은 시트 · 밖을 누르거나 Esc 로 닫힘
test('the resident list is a sheet under the card that closes on outside press or Escape', () => {
  const panel = read('../src/components/ResidentsPanel.jsx');
  assert.match(panel, /className=\{`residents-sheet\$\{shown \? '' : ' closing'\}`\}/, 'stays mounted while the closing animation runs');
  assert.match(panel, /<h3>\{t\('residentsSheetTitle'\)\}<\/h3>/, 'sheet title comes from the catalog');
  assert.equal(ko.residentsSheetTitle, '같은 섬 주민들');
  assert.match(panel, /<ResidentsIcon \/>/, 'drawn icon instead of the 👥 emoji');
  assert.match(panel, /addEventListener\('pointerdown'/);
  assert.match(panel, /e\.key === 'Escape'/);
  assert.match(panel, /closest\('\.hud-where'\)/, 'pressing inside the card (chip or sheet) keeps it open');
  const css = read('../src/styles/style.css');
  assert.match(css, /#clock \.residents-sheet \{ position: absolute; top: calc\(100% - 24px\); left: 0; right: 0; z-index: -2;/, 'tucked under the card, same width');
  assert.match(css, /#clock \{ width: max-content; max-width: 100%;/, 'card hugs the time · date row');
  assert.match(css, /\.hud-when em \{[^}]*font-variant-numeric: tabular-nums;/, 'digits keep their width so the card does not wobble every minute');
  assert.match(css, /#zoneP \{[^}]*flex-wrap: wrap;[^}]*contain: inline-size;/, 'the district row never widens the card; long names end in …');
  assert.match(css, /#zoneP \.residents-anchor \{ flex: 1 0 100%;/, 'resident count sits on its own row under the district');
  assert.match(css, /#hud #clock #zoneP, #hud #clock #zoneP > \.zone-name \{ white-space: nowrap; overflow-wrap: normal; \}/, 'district names are not broken mid-word');
  assert.doesNotMatch(css, /#hud #clock \{ width: 236px; \}/, 'narrow screens hug the clock row too');
  assert.doesNotMatch(css, /#clock > \* \{ position: relative; \}/, 'sheet is positioned against the card, not the inner row');
  assert.match(css, /#clock::before \{[^}]*background: var\(--panel\);/, 'card background is a layer above the sheet');
  assert.match(css, /@keyframes residents-sheet-in \{ from \{ clip-path: inset\(0 0 100% 0\); \}/, 'unrolls from the top');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ #clock \.residents-sheet/);
  assert.match(css, /#zoneP \.residents-chip \{[^}]*pointer-events: auto;/, 'clickable through the HUD layer');
});

test('short chip labels fit on the card row', () => {
  const panel = read('../src/components/ResidentsPanel.jsx');
  const chip = panel.match(/const CHIP = \{([^}]+)\}/)[1];
  for (const s of ['off', 'connecting', 'offline', 'kicked', 'away']) {
    const key = chip.match(new RegExp(`${s}: '([^']+)'`))?.[1];
    assert.ok(key, s);
    for (const [locale, messages] of [['ko', ko], ['en', en]]) {
      const v = messages[key];
      assert.equal(typeof v, 'string', `${locale} ${key}`);
      assert.ok([...v].length <= 12, `${locale} ${s} "${v}" is short`);
    }
  }
  assert.match(panel, /tn\('residents', net\.count\)/, 'online count uses the plural catalog entry');
});
