import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

test('로컬 개발 화면에서 별도 URL 매개변수 없이 촬영 패널을 사용할 수 있다', async () => {
  const vite = await createServer({ configFile: false, cacheDir: join(tmpdir(), 'seoulisland-filming-enabled-test'),
    server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { FILMING_ENABLED } = await vite.ssrLoadModule('/src/game/filmingEnabled.js');
    assert.equal(FILMING_ENABLED, true);
  } finally {
    await vite.close();
  }
});
