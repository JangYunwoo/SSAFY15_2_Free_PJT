import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Run against Vite. PLAYWRIGHT_MODULE / CHROME_PATH can use an existing host runtime.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [], checks = {};
page.on('pageerror', e => errors.push(e.message));
const output = resolve('../docs/evidence/battle-demo');
await mkdir(output, { recursive: true });
const screenshot = name => page.screenshot({ path: resolve(output, name + '.png') });
try {
  await page.goto((process.env.BATTLE_PREVIEW_URL || 'http://127.0.0.1:5188') + '/tests/fixtures/battle-royale.html');
  await page.waitForFunction(() => window.fixtureReady);
  await screenshot('workshop');
  await page.locator('.battle-class-card').nth(1).getByRole('button', { name: '그림 편집', exact: true }).click();
  await page.getByRole('button', { name: '계정에 그림 저장', exact: true }).click();
  await page.waitForSelector('.battle-workshop');
  checks.artSaveRevision = await page.evaluate(() => battleFixture.storage.rifle.revision);
  assert.equal(checks.artSaveRevision, 2);

  await page.evaluate(() => battleFixture.select('empty'));
  await page.waitForFunction(() => battleFixture.game.weapon.mesh.visible === false);
  checks.emptyWeaponVisible = await page.evaluate(() => battleFixture.game.weapon.mesh.visible);
  checks.initialFov = await page.evaluate(() => battleFixture.game.camera.fov);
  assert.equal(checks.initialFov, 72);
  checks.defaultView = await page.evaluate(() => battleFixture.game.cameraMode);
  assert.equal(checks.defaultView, 'third');
  assert.equal(await page.evaluate(() => battleFixture.game.player.visible), true);
  checks.emptyInventory = await page.locator('.battle-inventory').innerText();
  assert.match(checks.emptyInventory, /빈손.*\[1\] 빈 슬롯.*\[2\] 빈 슬롯/s);
  await page.keyboard.press('e');
  checks.pickupSent = await page.evaluate(() => battleFixture.sent.some(v => Array.isArray(v) && v[0] === 'pickup'));
  assert.equal(checks.pickupSent, true);
  await screenshot('empty-start');

  await page.evaluate(() => battleFixture.select('combat'));
  await screenshot('third-person');
  const weaponBefore = await page.evaluate(() => JSON.stringify(battleFixture.game.me.guns));
  await page.keyboard.press('v');
  checks.firstPersonToggle = await page.evaluate(() => battleFixture.game.cameraMode === 'first' && !battleFixture.game.player.visible && battleFixture.game.weapon.mesh.parent === battleFixture.game.viewRig);
  assert.equal(checks.firstPersonToggle, true);
  await screenshot('first-person');
  await page.getByRole('button', { name: '1인칭 [V]', exact: true }).click();
  checks.thirdPersonReturn = await page.evaluate(() => battleFixture.game.cameraMode === 'third' && battleFixture.game.player.visible && battleFixture.game.weapon.mesh.parent === battleFixture.game.scene);
  assert.equal(checks.thirdPersonReturn, true);
  assert.equal(await page.evaluate(() => JSON.stringify(battleFixture.game.me.guns)), weaponBefore);
  await page.keyboard.press('r');
  await page.keyboard.press('q');
  checks.categoryZoom = await page.evaluate(() => battleFixture.game.camera.fov);
  assert.equal(checks.categoryZoom, 44);
  assert.equal(await page.evaluate(() => battleFixture.game.cameraMode), 'third');
  checks.reloadSent = await page.evaluate(() => battleFixture.sent.some(v => Array.isArray(v) && v[0] === 'reload'));
  assert.equal(checks.reloadSent, true);
  await page.keyboard.press('q');
  await page.waitForFunction(() => battleFixture.game.player.visible && !battleFixture.game.scoped);
  checks.adsReturnsToThirdPerson = true;
  await screenshot('combat');

  await page.evaluate(() => battleFixture.select('upgrade'));
  await page.getByRole('button', { name: /위력 1 → 2/ }).click();
  checks.upgradeToken = await page.evaluate(() => battleFixture.sent.find(v => Array.isArray(v) && v[0] === 'upgrade')?.[2]?.token);
  assert.equal(checks.upgradeToken, 'offered');
  await screenshot('upgrade');

  await page.evaluate(() => battleFixture.select('result'));
  await page.getByRole('button', { name: '관전 계속', exact: true }).click();
  await page.evaluate(() => battleFixture.game.receiveBattle(battleFixture.game.snapshot));
  checks.spectatePanelClosed = await page.locator('.battle-result').count() === 0;
  assert.equal(checks.spectatePanelClosed, true);
  await screenshot('spectating');

  await page.evaluate(() => battleFixture.select('workshop'));
  await page.locator('.battle-class-card').nth(1).getByRole('button', { name: '사격 연습 · 기록 없음', exact: true }).click();
  await page.waitForFunction(() => battleFixture.game.training && battleFixture.game.firstPerson);
  await page.evaluate(() => { battleFixture.game.yaw = 0; battleFixture.game.pitch = 0; battleFixture.game.firing = true; });
  await page.waitForFunction(() => battleFixture.game.training.hits > 0);
  await page.evaluate(() => { battleFixture.game.firing = false; });
  checks.trainingHits = await page.evaluate(() => battleFixture.game.training.hits);
  assert.ok(checks.trainingHits > 0);
  await screenshot('training');
  await page.evaluate(() => battleFixture.select('workshop'));
  await page.getByRole('button', { name: '봇 7명과 한 판 시작', exact:true }).click();
  await page.waitForFunction(() => battleFixture.game.snapshot?.practice);
  checks.practiceBotCount=await page.evaluate(() => battleFixture.game.snapshot.players.filter(p=>p.bot).length);
  assert.equal(checks.practiceBotCount,7);
  assert.match(await page.locator('.battle-top').innerText(),/BOT 연습.*생존/);
  assert.equal(await page.evaluate(() => battleFixture.game.me.weapon),null);
  await screenshot('bot-practice-fixture');
  await page.evaluate(() => {
    const r=battleFixture.game.snapshot;r.phase='finished';r.resultSaved=false;r.players[0].alive=false;r.players[0].hp=0;r.players[0].placement=8;
    for(let i=1;i<r.players.length;i++){r.players[i].alive=i===1;r.players[i].placement=i===1?1:8-i;}
    r.observer=r.players[1].id;battleFixture.game.receiveBattle(r);
  });
  assert.match(await page.locator('[data-result-state]').innerText(),/봇 연습 종료/);
  await screenshot('bot-result-fixture');
  await page.getByRole('button',{name:'봇과 다시 한 판',exact:true}).click();
  await page.waitForFunction(() => battleFixture.game.snapshot?.practice && battleFixture.game.snapshot.phase==='countdown');
  checks.practiceReplay=true;
  checks.pageErrors = errors;
  assert.deepEqual(errors, []);
  checks.passed = true;
} finally {
  await writeFile(resolve(output, 'browser-checks.json'), JSON.stringify(checks, null, 2) + '\n');
  await browser.close();
}
console.log(JSON.stringify(checks));
