import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

test('mail reader centers a single button and keeps action buttons the same width', (t) => {
  const chrome = process.env.CHROME_PATH || (process.platform === 'win32' && 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (!chrome || !existsSync(chrome)) return t.skip('Set CHROME_PATH to run the browser layout check');
  const dir = mkdtempSync(join(tmpdir(), 'mail-layout-'));
  try {
    const css = new URL('../src/styles/style.css', import.meta.url).href;
    const html = `<!doctype html><link rel="stylesheet" href="${css}">
      <div class="exit-confirm mail-reader"><div class="exit-confirm-actions"><button class="btn">닫기 <kbd>Esc</kbd></button></div></div>
      <div class="exit-confirm mail-reader"><div class="exit-confirm-actions"><button class="btn">닫기 <kbd>Esc</kbd></button><button class="btn green">👥 친구 보기</button><button class="btn green">🎁 100,000냥 받기</button></div></div>
      <script>
        const readers = [...document.querySelectorAll('.mail-reader')];
        const one = readers[0].querySelector('button').getBoundingClientRect();
        const parent = readers[0].getBoundingClientRect();
        const widths = [...readers[1].querySelectorAll('button')].map(b => b.getBoundingClientRect().width);
        document.body.dataset.result = JSON.stringify({centered: Math.abs((one.left + one.right) / 2 - (parent.left + parent.right) / 2) < 1, widths: [one.width, ...widths]});
      </script>`;
    const fixture = join(dir, 'fixture.html');
    writeFileSync(fixture, html);
    const output = execFileSync(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files', '--dump-dom', pathToFileURL(fixture).href], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const encoded = output.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(encoded, 'browser must report layout measurements');
    const result = JSON.parse(encoded.replaceAll('&quot;', '"'));
    assert.equal(result.centered, true);
    assert.ok(result.widths.every((width) => Math.abs(width - result.widths[0]) < 1));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
