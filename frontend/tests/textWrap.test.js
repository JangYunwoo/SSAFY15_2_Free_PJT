// @covers frontend/src/styles/style.css
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');

// 2026-11-06 줄바꿈 규칙: 낱말 단위로만 끊고(keep-all) 마지막 줄에 한두 글자만 남지 않게(pretty) · 짧은 안내는 줄 길이를 고르게(balance)
test('global line breaking keeps Korean words whole and avoids orphan last lines', () => {
  const rule = css.match(/html, body, button, input, textarea, select \{([^}]+)\}/)?.[1] || '';
  assert.match(rule, /word-break: keep-all/);
  assert.match(rule, /overflow-wrap: break-word/);
  assert.match(rule, /text-wrap: pretty/);
  const balanced = css.match(/([^{}]+)\{ text-wrap: balance; \}/)?.[1] || '';
  for (const sel of ['#toast', '.ft-caption span', '#dialogText', '.tutorial-card p']) assert.ok(balanced.includes(sel), sel);
});

test('long toasts wrap instead of being cut with an ellipsis', () => {
  const toast = css.match(/\n#toast \{([^}]+)\}/)?.[1] || '';
  assert.doesNotMatch(toast, /white-space: nowrap|text-overflow: ellipsis/);
  assert.match(toast, /max-width: min\(560px, calc\(100vw - 32px\)\)/);
});

test('copy: eight Han bridges on the title slides · short bank lotto line in the first tutorial', async () => {
  const title = await readFile(new URL('../src/i18n/locales/ko.js', import.meta.url), 'utf8'); // 타이틀 문구는 언어 파일 (titleIntro3)
  assert.match(title, /한강엔 다리가 여덟 개나 있어요\./);
  const { BRIDGES } = await import('../src/game/seoulMap.js');
  assert.equal(BRIDGES.length, 8, '다리 수가 바뀌면 타이틀 문구도 같이');
  const scripts = await readFile(new URL('../src/game/firstTutorialScript.js', import.meta.url), 'utf8');
  assert.match(scripts, /id: 'lotto', secs: 6, line: '은행에선 로또도 살 수 있어\. 한 장 500냥! 매일 오후 5시 추첨이야'/);
});
