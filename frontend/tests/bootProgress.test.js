import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOOT_STEPS, bootPercent, startBootProgress } from '../src/game/bootProgress.js';

// 처음 로딩 화면: 진짜로 끝낸 단계 · 받은 파일 수로 퍼센트를 셈
const fakeManager = () => ({ onStart: undefined, onProgress: undefined, onLoad: undefined, onError: undefined });

test('단계 몫을 다 더하면 100', () => {
  assert.equal(BOOT_STEPS.reduce((sum, [, w]) => sum + w, 0), 100);
});

test('끝낸 단계와 받은 파일 비율만큼 채우고, finish 전엔 100 이 안 됨', () => {
  assert.equal(bootPercent(new Set()), 0);
  assert.equal(bootPercent(new Set(['fonts'])), 10);
  assert.equal(bootPercent(new Set(['fonts', 'world']), 3, 6), 10 + 20 + 22);
  assert.equal(bootPercent(new Set(['fonts', 'world']), 0, 0), 30); // 받을 파일이 아직 없으면 그 몫은 0
  assert.equal(bootPercent(new Set(BOOT_STEPS.map(([s]) => s))), 99);
});

test('로딩 관리자 알림으로 진행률이 오르고, 받을 개수가 늘어도 줄어들지 않음', () => {
  const manager = fakeManager(), seen = [];
  const boot = startBootProgress(manager, (b) => seen.push(b));
  boot.done('fonts'); boot.done('world');
  manager.onStart('a.glb', 0, 2);
  manager.onProgress('a.glb', 1, 2);
  const high = seen.at(-1).pct;
  manager.onStart('b.glb', 1, 10); // 새 파일이 줄을 서면 비율은 줄지만 화면 값은 그대로
  assert.equal(seen.at(-1).pct, high);
  assert.deepEqual([seen.at(-1).loaded, seen.at(-1).total], [1, 10]);
  manager.onError('b.glb'); // 못 받은 파일도 끝난 것으로 셈
  assert.equal(seen.at(-1).loaded, 2);
});

test('finish 는 100% 를 알리고 로딩 관리자를 원래대로 되돌림', () => {
  const before = () => {};
  const manager = { ...fakeManager(), onLoad: before }, seen = [];
  const boot = startBootProgress(manager, (b) => seen.push(b));
  assert.notEqual(manager.onLoad, before);
  boot.finish();
  assert.equal(manager.onLoad, before);
  assert.deepEqual(seen.at(-1).pct, 100);
  manager.onProgress?.('late.glb', 1, 1); // 끝난 뒤 받는 파일(카지노 등)은 로딩 화면 값을 안 바꿈
  assert.equal(seen.at(-1).pct, 100);
});

test('엔진이 부팅 단계마다 진행률을 알리고 App 이 로딩 화면을 씀', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  for (const step of ['fonts', 'world', 'assets', 'save']) assert.ok(engine.includes("boot.done('" + step + "')"), step);
  assert.match(engine, /boot\.finish\(\)/);
  assert.match(engine, /finally \{ boot\.stop\(\); \}/);
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<LoadingScreen error=\{error\} \/>/);
});

test('오래 걸리는 단계는 한 만큼(progress) 막대를 채움 · 줄어들지 않음', () => {
  const four = new Set(['fonts', 'world', 'assets', 'save']);
  assert.equal(bootPercent(four), 85);
  assert.equal(bootPercent(four, 0, 0, { warm: 0.5 }), 92);
  assert.equal(bootPercent(four, 0, 0, { warm: 1 }), 99); // 100 은 finish 때만
  const seen = [];
  const boot = startBootProgress(fakeManager(), (b) => seen.push(b));
  for (const s of four) { boot.step(s); boot.done(s); }
  boot.step('warm');
  boot.progress('warm', 0.2);
  const low = seen.at(-1).pct;
  boot.progress('warm', 0.8);
  assert.ok(seen.at(-1).pct > low);
  boot.progress('warm', 0.1);
  assert.ok(seen.at(-1).pct > low, '되돌아가지 않음');
});

test('섬 GPU 올리기는 로딩 화면 동안 나눠서 · 끝난 뒤 타이틀을 띄움 (타이틀이 멈추지 않게) · 숨은 탭은 한꺼번에', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /await preloadIslandSlowly\(\(k\) => boot\.progress\('warm', k\)\);[^\n]*\r?\n\s*boot\.finish\(\);/);
  assert.doesNotMatch(engine, /boot\.finish\(\);\s*preloadIsland\(\);/, '로딩이 끝난 직후 한꺼번에 올리지 않음');
  assert.match(engine, /document\.hidden \? parts\.length : size/);
  assert.match(engine, /if \(prev === 'title' \|\| prev === 'make'\) preloadIsland\(\);/, '섬에 들어갈 때 남은 것 · 늦게 붙은 GLB');
});