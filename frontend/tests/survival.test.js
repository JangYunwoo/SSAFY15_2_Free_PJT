import { SURVIVAL_RIFLE } from '../src/game/minigames/survivalRifle.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalModel, segmentCircle, segmentSphere, segmentCover, COVER, survivalDifficulty } from '../src/game/minigames/survivalModel.js';
import { lookFromMouse, movementFromView, viewDirection, threatDirection, survivalClock } from '../src/game/minigames/survivalView.js';
import { MiniGame } from '../src/game/minigames/base.js';
import { ART_W, ART_H, SCOPE_W, SCOPE_H, scopeDimensions, validateBlaster, validateScope, buildDrawnBlaster } from '../src/game/minigames/drawnBlaster.js';
import { SurvivalGame } from '../src/game/minigames/survival.js';
import { defaultScopeBody, buildScopeBody, attachDrawnScope, combineScopeDrawing, scopeProfile, scopeZoomPixels } from '../src/game/minigames/drawnScope.js';
import { Raycaster, Vector3 } from 'three';
import { applyReward, availableRewards } from '../src/game/minigames/survivalRewards.js';

const art = () => {
  const pixels = Array(ART_W * ART_H * 4).fill(0);
  for (let y = 12; y < 24; y++) for (let x = 12; x < 55; x++) pixels.splice((y * ART_W + x) * 4, 4, 50, 130, 230, 255);
  return { pixels, grip: { x: 0.3, y: 0.55 }, muzzle: { x: 0.85, y: 0.4 }, weapon: 'single' };
};

test('zoom rim follows the marked scope colours, leaves a clear opening and excludes the gun below its mount', () => {
  const value = art();
  const paint = (x, y, rgb) => value.pixels.splice((y * ART_W + x) * 4, 4, ...rgb, 255);
  for (let y = 3; y < 10; y++) for (let x = 14; x < 44; x++) paint(x, y, x > 40 ? [0, 255, 0] : [255, 0, 0]);
  for (let y = 10; y < 12; y++) paint(30, y, [255, 0, 0]);
  value.scope = { integrated: true, enabled: true, anchor: { x: 30.5 / ART_W, y: 6.5 / ART_H }, pixels: Array(SCOPE_W * SCOPE_H * 4).fill(0) };
  const profile = scopeProfile(value); assert.equal(profile.top, 3); assert.equal(profile.bottom, 9);
  const fromMount = scopeProfile({ ...value, scope: { ...value.scope, anchor: { x: 30.5 / ART_W, y: 10.5 / ART_H } } });
  assert.equal(fromMount.top, 3); assert.equal(fromMount.bottom, 9);
  const before = JSON.stringify(value), pixels = scopeZoomPixels(value);
  assert.equal(JSON.stringify(value), before);
  assert.equal(pixels[(128 * 256 + 128) * 4 + 3], 0);
  assert.equal(pixels[3], 245);
  let red = 0, green = 0, blue = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] === 255) { if (pixels[i] === 255) red++; if (pixels[i + 1] === 255) green++; if (pixels[i + 2] === 230) blue++; }
  assert.ok(red > 0 && green > 0); assert.equal(blue, 0);
  for (let y = 3; y < 10; y++) for (let x = 14; x < 44; x++) paint(x, y, [240, 190, 10]);
  assert.notDeepEqual(scopeZoomPixels(value), pixels);
});

test('zoom frame contour changes with the drawn silhouette', () => {
  const value = art(); value.pixels.fill(0);
  value.scope = { enabled: true, integrated: true, anchor: { x: 0.5, y: 0.25 }, pixels: Array(SCOPE_W * SCOPE_H * 4).fill(0) };
  for (let y = 4; y < 17; y++) for (let x = 20; x < 44; x++) value.pixels.splice((y * ART_W + x) * 4, 4, 255, 100, 50, 255);
  const rectangle = scopeZoomPixels(value);
  for (let y = 4; y < 17; y++) for (let x = 20; x < 44; x++) if (Math.abs(x - 31.5) / 12 + Math.abs(y - 10) / 7 > 1) value.pixels.splice((y * ART_W + x) * 4, 4, 0, 0, 0, 0);
  assert.notDeepEqual(scopeZoomPixels(value), rectangle);
});

test('legacy separate scope drawings merge once into a single gun and retain usable anchors', () => {
  const old = { ...art(), scope: { enabled: true, pixels: art().pixels, bodyPixels: defaultScopeBody() } };
  const original = JSON.stringify(old), combined = combineScopeDrawing(old);
  assert.equal(JSON.stringify(old), original);
  assert.equal(validateBlaster(combined), null);
  assert.equal(combined.scope.integrated, true); assert.equal(combined.scope.bodyPixels, undefined);
  assert.equal(combineScopeDrawing(combined), combined);
  const restored = JSON.parse(JSON.stringify(combined)); assert.equal(validateBlaster(restored), null);
  const disabled = combineScopeDrawing({ ...old, scope: { ...old.scope, enabled: false } });
  assert.equal(disabled.scope.enabled, false); assert.deepEqual(disabled.pixels, combined.pixels);
  const shortBarrel = { ...old, muzzle: { ...old.muzzle, x: old.grip.x + 0.121 } };
  assert.equal(validateBlaster(shortBarrel), null); assert.equal(validateBlaster(combineScopeDrawing(shortBarrel)), null);
  const weapon = buildDrawnBlaster(restored);
  assert.equal(attachDrawnScope(weapon, restored.scope), null); assert.equal(weapon.mesh.children.length, 0);
  assert.ok(restored.pixels.some((n, i) => i % 4 === 3 && n > 64));
  const blankAnchor = { ...restored, scope: { ...restored.scope, anchor: { x: 0, y: 0 } } };
  assert.ok(validateBlaster(blankAnchor));
  assert.ok(validateBlaster({ ...restored, scope: { ...restored.scope, anchor: null } }));
  weapon.dispose();
});

test('a drawn scope becomes its own coloured solid with transparent holes and fits above the gun', () => {
  const pixels = Array(ART_W * ART_H * 4).fill(0);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 40; x++) {
    if (x >= 20 && x < 30 && y >= 15 && y < 25) continue;
    pixels.splice((y * ART_W + x) * 4, 4, 255, 0, 0, 255);
  }
  const scope = { enabled: true, pixels: art().pixels, bodyPixels: pixels };
  assert.equal(validateBlaster({ ...art(), scope: JSON.parse(JSON.stringify(scope)) }), null);
  const body = buildScopeBody(scope); body.mesh.updateMatrixWorld(); body.mesh.geometry.computeBoundingBox();
  const box = body.mesh.geometry.boundingBox;
  assert.ok(Math.abs(box.min.y) < 1e-6 && box.max.y <= 0.42001);
  assert.ok([...body.mesh.geometry.attributes.color.array].some((c) => c === 1));
  const throughHole = new Raycaster(new Vector3(1, box.max.y / 2, 0), new Vector3(-1, 0, 0));
  assert.equal(throughHole.intersectObject(body.mesh).length, 0);
  const throughPaint = new Raycaster(new Vector3(1, box.max.y * 0.9, 0), new Vector3(-1, 0, 0));
  assert.ok(throughPaint.intersectObject(body.mesh).length > 0);
  const example = buildScopeBody({ ...scope, bodyPixels: defaultScopeBody() });
  assert.notDeepEqual([...body.mesh.geometry.attributes.position.array], [...example.mesh.geometry.attributes.position.array]);
  const weapon = buildDrawnBlaster(art()), attachment = attachDrawnScope(weapon, scope);
  assert.equal(attachment.group.parent, weapon.mesh);
  assert.ok(attachment.group.position.y > weapon.mesh.geometry.boundingBox.max.y);
  attachment.dispose(); assert.equal(weapon.mesh.children.length, 0);
  body.dispose(); example.dispose(); weapon.dispose();
  assert.ok(validateScope({ ...scope, bodyPixels: [] }));
  assert.ok(validateScope({ ...scope, bodyPixels: Array(ART_W * ART_H * 4).fill(0) }));
});

test('optional scopes preserve old drawings and reject corrupt or empty enabled lenses', () => {
  const old = art(); assert.equal(validateBlaster(old), null);
  const empty = Array(ART_W * ART_H * 4).fill(0);
  assert.equal(validateScope({ enabled: false, pixels: empty }), null);
  assert.ok(validateScope({ enabled: true, pixels: empty }));
  assert.ok(validateScope({ enabled: true, pixels: [1, 2, 3] }));
  const saved = { ...old, scope: { enabled: true, pixels: art().pixels } };
  const restored = JSON.parse(JSON.stringify(saved));
  assert.equal(validateBlaster(restored), null); assert.deepEqual(restored.scope, saved.scope);
  restored.scope.pixels[0] = NaN; assert.ok(validateBlaster(restored));
  const sharp = { enabled: true, pixels: Array(SCOPE_W * SCOPE_H * 4).fill(255) };
  assert.equal(validateScope(sharp), null); assert.deepEqual(scopeDimensions(sharp), [SCOPE_W, SCOPE_H]);
  assert.deepEqual(scopeDimensions(saved.scope), [ART_W, ART_H]);
});

test('scope only toggles with an equipped lens during play and restores the normal view', () => {
  let projections = 0;
  const game = Object.create(SurvivalGame.prototype);
  Object.assign(game, { state: 'play', firstPerson: true, art: art(), camera: { fov: 72, updateProjectionMatrix() { projections++; } }, viewRig: { visible: true }, flash: { visible: true } });
  game.toggleScope(); assert.equal(projections, 0);
  game.art.scope = { enabled: true, pixels: art().pixels };
  game.toggleScope(); assert.equal(game.scoped, true); assert.equal(game.camera.fov, 32); assert.equal(game.viewRig.visible, false);
  game.resize(1.5); assert.equal(game.camera.fov, 32);
  game.toggleScope(); assert.equal(game.camera.fov, 72); assert.equal(game.viewRig.visible, true);
  game.state = 'paused'; game.toggleScope(); assert.equal(game.scoped, false);
  game.state = 'play'; game.toggleScope(); game.setScoped(false); assert.equal(game.camera.fov, 72);
});

test('first person movement follows the view and mouse pitch stays within bounds', () => {
  const facingRight = movementFromView(0, -1, Math.PI / 2);
  assert.ok(Math.abs(facingRight.x - 1) < 1e-9);
  assert.ok(Math.abs(facingRight.z) < 1e-9);
  const look = lookFromMouse(0, 0, 100, -10000);
  assert.ok(look.yaw > 0); assert.equal(look.pitch, 1.1);
  assert.equal(lookFromMouse(0, 0, 0, 10000).pitch, -1.1);
  const direction = viewDirection(Math.PI / 2, 0.3);
  assert.ok(direction.x > 0 && direction.y > 0);
  assert.ok(Math.abs(Math.hypot(direction.x, direction.y, direction.z) - 1) < 1e-9);
});

test('aiming over a robot or cover misses instead of using a flat collision', () => {
  const enemy = { x: 0, z: 0, r: 0.46 };
  assert.notEqual(segmentSphere({ x: -2, y: 0.65, z: 0 }, { x: 2, y: 0.65, z: 0 }, enemy), null);
  assert.equal(segmentSphere({ x: -2, y: 2, z: 0 }, { x: 2, y: 2, z: 0 }, enemy), null);
  assert.equal(segmentCover({ x: -2, y: 2, z: 0 }, { x: 2, y: 2, z: 0 }, enemy), null);
  assert.notEqual(segmentCover({ x: -2, y: 1, z: 0 }, { x: 2, y: 1, z: 0 }, enemy), null);
  const sim = new SurvivalModel({ spawning: false });
  sim.shoot({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 5, z: -10 });
  assert.ok(sim.bullets[0].vy > 0 && sim.bullets[0].vz < 0);
});
test('invalid/blank art and reversed muzzle anchors cannot become a weapon', () => {
  assert.ok(validateBlaster({ pixels: 'invalid' }));
  assert.ok(validateBlaster({ ...art(), pixels: Array(ART_W * ART_H * 4).fill(0) }));
  assert.ok(validateBlaster({ ...art(), muzzle: { x: 0.1, y: 0.4 } }));
  assert.equal(validateBlaster(art()), null);
});
test('the weapon preserves colour and thickness, and its muzzle is ahead of the grip', () => {
  const weapon = buildDrawnBlaster(art());
  weapon.mesh.geometry.computeBoundingBox();
  const bounds = weapon.mesh.geometry.boundingBox;
  assert.ok(Math.abs(bounds.max.x - bounds.min.x - 0.13) < 1e-6);
  assert.ok(bounds.max.z - bounds.min.z < 1.36);
  assert.ok(weapon.muzzle.z > 0.5);
  assert.equal(weapon.mesh.geometry.attributes.color.count, weapon.mesh.geometry.attributes.position.count);
  assert.ok([...weapon.mesh.geometry.attributes.position.array].every(Number.isFinite));
  weapon.dispose();
});
test('swept hits detect tunnelling and correctly reject a tangent miss or stationary miss', () => {
  assert.ok(segmentCircle(-5, 0, 5, 0, { x: 0, z: 0, r: 0.4 }) > 0);
  assert.equal(segmentCircle(-5, 1, 5, 1, { x: 0, z: 0, r: 0.4 }), null);
  assert.equal(segmentCircle(0, 0, 0, 0, { x: 3, z: 0, r: 0.4 }), null);
  assert.equal(segmentCircle(0, 0, 0, 0, { x: 0, z: 0, r: 0.4 }), 0);
});
test('only the first enemy on a bullet segment takes damage', () => {
  const sim = new SurvivalModel({ spawning: false, random: () => 0 });
  const first = sim.spawn('chaser'), second = sim.spawn('chaser');
  for (const [enemy, x] of [[first, 1], [second, 3]]) { enemy.x = x; enemy.z = 0; enemy.ai.position.set(x, 0, 0); }
  sim.bullets.push({ id: 99, x: -1, z: 0, vx: 100, vz: 0, life: 1, enemy: false, damage: 10 });
  sim.tick(0.05);
  assert.equal(sim.kills, 1); assert.equal(sim.enemies[0].id, second.id); assert.equal(second.hp, 2.5);
});
test('cover stops a bullet before it reaches an enemy behind it', () => {
  const sim = new SurvivalModel({ spawning: false, random: () => 0 }), enemy = sim.spawn('chaser');
  enemy.x = -3; enemy.z = -5; enemy.ai.position.set(-3, 0, -5);
  sim.bullets.push({ id: 99, x: -8, z: -5, vx: 130, vz: 0, life: 1, enemy: false, damage: 10 });
  sim.tick(0.05);
  assert.equal(enemy.hp, 2.5); assert.equal(sim.kills, 0); assert.equal(sim.bullets.length, 0);
});
test('a long drawn barrel cannot start bullets on the other side of cover', () => {
  const sim = new SurvivalModel({ spawning: false });
  sim.player.x = -7; sim.player.z = -5;
  sim.shoot({ x: -3, z: -5 }, { x: 0, z: -5 });
  assert.equal(sim.bullets.length, 0);
});
test('dash respects cover and arena walls, and has a cooldown', () => {
  const sim = new SurvivalModel({ spawning: false }); sim.player.x = 11.8;
  sim.tick(0.05, { x: 1, z: 0, dash: true });
  assert.ok(sim.player.x <= 12.64); assert.ok(sim.dashCooldown > 0);
  sim.player.x = COVER[0].x - 1.5; sim.player.z = COVER[0].z;
  for (let i = 0; i < 20; i++) sim.tick(0.05, { x: 1, z: 0 });
  assert.ok(sim.player.x < COVER[0].x - COVER[0].r);
});
test('Yuka enemies pursue the player and contact damage has invulnerability', () => {
  const sim = new SurvivalModel({ spawning: false, random: () => 0 }), enemy = sim.spawn('chaser');
  for (let i = 0; i < 40; i++) sim.tick(0.05);
  assert.ok(enemy.x < 12.5);
  sim.hurt(); sim.hurt(); assert.equal(sim.hp, 4);
  sim.dashLeft = 0.1; sim.invincible = 0; sim.hurt(); assert.equal(sim.hp, 4);
});
test('saved spread mode still starts with a single bullet, level-up pauses simulation and upgrades apply once', () => {
  const sim = new SurvivalModel({ spawning: false, weapon: 'spread', random: () => 0 });
  sim.shoot({ x: 0, z: 0 }, { x: 0, z: 8 }); sim.shoot({ x: 0, z: 0 }, { x: 0, z: 8 });
  assert.equal(sim.bullets.length, 1); assert.equal(sim.burstCount, 1); assert.equal(sim.pellets, 1);
  sim.kills = 6; sim.tick(0.05); assert.ok(sim.upgradeDue);
  const elapsed = sim.elapsed; sim.tick(0.05); assert.equal(sim.elapsed, elapsed);
  const card = sim.upgradeChoices().find((c) => c.kind === 'power');
  assert.equal(sim.upgrade(card.id), true); assert.ok(sim.damage > 1); assert.equal(sim.upgrade(card.id), false);
  sim.hp = 0; sim.tick(0.05); assert.equal(sim.elapsed, elapsed);
});

test('survival has no time cutoff beyond three minutes and stops when health is exhausted', () => {
  const game = Object.create(SurvivalGame.prototype), model = new SurvivalModel({ spawning: false });
  assert.equal(SurvivalGame.meta.duration, 0);
  let finished = false;
  Object.assign(game, { state: 'play', duration: SurvivalGame.meta.duration, model, time: 0, maxHearts: 5, hearts: 5, hitFlash: 0, renderHud() {}, step(dt) { model.tick(dt); this.hearts = model.hp; }, finish() { finished = true; } });
  for (let i = 0; i < 4000; i++) MiniGame.prototype.update.call(game, 0.05, i * 0.05, new Set());
  assert.ok(model.elapsed > 199); assert.equal(finished, false); assert.equal(survivalClock(199), '3:19');
  model.hp = 0; MiniGame.prototype.update.call(game, 0.05, 200, new Set()); assert.equal(finished, true);
});

test('restarting a survival run resets upgrades, health, elapsed time and direction markers', () => {
  const game = Object.create(SurvivalGame.prototype), old = new SurvivalModel({ spawning: false });
  for (const kind of ['burst', 'pellets', 'power', 'heal']) applyReward(old, { kind, rarity: 'common' });
  old.elapsed = 250; old.hp = 1;
  Object.assign(game, { model: old, hearts: 1, maxHearts: 6, threatMarkers: [{ until: 999 }], player: { position: { set() {} } }, camera: { updateProjectionMatrix() {} }, clearCombat() {}, mountViewWeapon() {}, showFirstPersonHud() {}, pose() {} });
  game.reset();
  assert.equal(game.model.elapsed, 0); assert.equal(game.model.damage, 1); assert.equal(game.model.level, 1);
  assert.equal(game.model.burstCount, 1); assert.equal(game.model.pellets, 1); assert.equal(game.model.fireRate, 1);
  assert.equal(game.hearts, 5); assert.equal(game.maxHearts, 5); assert.deepEqual(game.threatMarkers, []);
});

test('difficulty increases enemy health and pressure while spawn count and speed remain bounded', () => {
  const start = survivalDifficulty(0), later = survivalDifficulty(180), veryLate = survivalDifficulty(3600);
  assert.equal(start.stage, 1); assert.equal(survivalDifficulty(30).stage, 2);
  assert.ok(later.health > start.health && later.spawnInterval < start.spawnInterval && later.speed > start.speed);
  assert.ok(later.enemyFireInterval < start.enemyFireInterval && later.bulletSpeed > start.bulletSpeed);
  assert.ok(veryLate.maxEnemies <= 64 && veryLate.spawnInterval >= 0.22 && veryLate.speed <= 1.85);
  const sim = new SurvivalModel({ spawning: false, random: () => 0 });
  const early = sim.spawn('chaser'); sim.elapsed = 180; const late = sim.spawn('chaser');
  assert.ok(late.hp > early.hp && late.ai.maxSpeed > early.ai.maxSpeed);
  sim.player.x = 12.5; const safe = sim.spawn('runner'); assert.ok(Math.hypot(safe.x - sim.player.x, safe.z - sim.player.z) >= 5);
});

test('burst upgrades fire staggered rounds after release, multi-shot adds bullets and upgrade limits apply', () => {
  const sim = new SurvivalModel({ spawning: false });
  for (const kind of ['burst', 'pellets', 'haste']) assert.equal(applyReward(sim, { kind, rarity: 'common' }), true);
  const origin = { x: 0, y: 1.2, z: 0 }, aim = { x: 0, y: 1.2, z: -10 };
  sim.shoot(origin, aim); assert.equal(sim.bullets.length, 2);
  sim.shoot(origin, aim, false); assert.equal(sim.bullets.length, 2);
  sim.tick(0.05); sim.shoot(origin, aim, false); assert.equal(sim.bullets.length, 2);
  sim.tick(0.05); sim.shoot(origin, aim, false); assert.equal(sim.bullets.length, 4);
  assert.equal(sim.burstRemaining, 0); assert.ok(sim.fireRate > 1);
  for (let i = 0; i < 10; i++) { applyReward(sim, { kind: 'burst', rarity: 'common' }); applyReward(sim, { kind: 'pellets', rarity: 'common' }); }
  assert.equal(sim.burstCount, 5); assert.equal(sim.pellets, 5);
  sim.upgradeDue = true; assert.equal(sim.upgrade('burst'), false);
  assert.ok(!availableRewards(sim).some((kind) => kind === 'burst' || kind === 'pellets'));
  sim.upgradeDue = false; applyReward(sim, { kind: 'power', rarity: 'common' }); sim.fireAt = 0; sim.shoot(origin, aim); sim.cancelFire(); assert.equal(sim.burstRemaining, 0);
});

test('incoming projectiles warn before impact and damage keeps the original attack direction', () => {
  const sim = new SurvivalModel({ spawning: false });
  sim.bullets.push({ id: 99, x: 0, y: 0.95, z: 4, vx: 0, vz: -6, life: 2, enemy: true, source: { x: 0, z: 4 } });
  sim.tick(0.05); assert.equal(sim.hp, 5); assert.equal(sim.events[0].type, 'threat');
  const events = [...sim.events];
  for (let i = 0; i < 20; i++) { sim.tick(0.05); events.push(...sim.events); }
  assert.equal(events.filter((e) => e.type === 'threat').length, 1); assert.equal(sim.hp, 4);
  const hit = events.find((e) => e.type === 'hurt'); assert.deepEqual(hit.source, { x: 0, z: 4 });
  assert.equal(threatDirection(hit.source, sim.player, 0).label, '뒤쪽');
  const blocked = new SurvivalModel({ spawning: false }); blocked.player.x = -7; blocked.player.z = -5;
  blocked.bullets.push({ id: 99, x: -3, y: 0.95, z: -5, vx: -6, vz: 0, life: 2, enemy: true });
  blocked.tick(0.05); assert.ok(!blocked.events.some((e) => e.type === 'threat'));
});

test('attack indicators follow camera rotation for front, back and both sides', () => {
  const p = { x: 0, z: 0 };
  assert.equal(threatDirection({ x: 0, z: -5 }, p, 0).label, '정면');
  assert.equal(threatDirection({ x: 5, z: 0 }, p, 0).label, '오른쪽');
  assert.equal(threatDirection({ x: -5, z: 0 }, p, 0).label, '왼쪽');
  assert.equal(threatDirection({ x: 0, z: 5 }, p, 0).label, '뒤쪽');
  assert.equal(threatDirection({ x: 5, z: 0 }, p, Math.PI / 2).label, '정면');
  assert.equal(threatDirection({ x: 0, z: -5 }, p, Math.PI / 2).label, '왼쪽');
});

test('the starting rifle can fire and aim immediately with the supplied optic', () => {
  assert.equal(validateBlaster(SURVIVAL_RIFLE), null);
  const weapon = buildDrawnBlaster(SURVIVAL_RIFLE);
  const scope = attachDrawnScope(weapon, SURVIVAL_RIFLE.scope);
  assert.ok(weapon.muzzle.z > 0);
  assert.equal(scope.group.parent, weapon.mesh);
  scope.dispose();
  weapon.dispose();
});
