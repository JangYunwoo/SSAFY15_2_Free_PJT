// 대규모 실행 (로드맵 10단계)
// node --test agents/test/scale.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supervise } from '../supervisor.mjs';
import { degradation, summarize } from '../tools/load-quality.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));

test('운영 실행기의 기본 동시 에이전트 상한은 150명이다', () => {
  const runner = readFileSync(join(ROOT, 'runner.mjs'), 'utf8');
  assert.match(runner, /Number\(process\.env\.AGENT_MAX\) \|\| 150/);
});

test('운영 설치는 항상 켜 두어도 안전하도록 10명·바다 상주 0명을 기본으로 제한한다', () => {
  const install = readFileSync(join(ROOT, 'ops', 'install-ec2.sh'), 'utf8');
  assert.match(install, /MAX_AGENTS=\$\{AGENT_MAX:-10\}/);
  assert.match(install, /SEA_FISHING_RESIDENTS=\$\{AGENT_SEA_FISHING_RESIDENTS:-0\}/);
  assert.match(install, /-e AGENT_MAX="\$MAX_AGENTS"/);
  assert.match(install, /-e AGENT_SEA_FISHING_RESIDENTS="\$SEA_FISHING_RESIDENTS"/);
});

test('에이전트 하나가 죽으면 그 에이전트만 다시 시작하고, 계속 죽으면 쉬었다가 다시 한다', async () => {
  let t = 0, runs = 0;
  const waits = [];
  const agent = { who: 'A', stopped: false, async run() { runs++; if (runs === 7) { this.stopped = true; return; } throw new Error('boom'); } };
  const result = await supervise(agent, 0, { now: () => t, wait: async (ms) => { waits.push(ms); t += ms; }, limit: 3, cooldownMs: 1000, retryMs: 10 });
  assert.equal(result, 'stopped');
  assert.equal(runs, 7);
  assert.deepEqual(waits, [0, 10, 10, 1000, 10, 10, 1000], '3번 죽으면 쉼, 쉰 뒤엔 다시 셈');
});

test('부하 측정: 우선순위별 AI 비율 · 지연, 동시 인원이 늘면 첫 단계 대비 AI 비율이 얼마나 떨어졌는지', () => {
  const light = summarize([
    { importance: 'normal', ok: true, by: 'ai', ms: 100 }, { importance: 'normal', ok: true, by: 'ai', ms: 120 },
    { importance: 'low', ok: true, by: 'rule', ms: 5 },
  ]);
  assert.equal(light.normal.aiShare, 1);
  assert.equal(light.low.aiShare, 0);
  const heavy = summarize([
    { importance: 'normal', ok: true, by: 'ai', ms: 900 }, { importance: 'normal', ok: true, by: 'rule', ms: 5000 },
    { importance: 'low', ok: false, by: 'rule', ms: 5 },
  ]);
  assert.equal(heavy.normal.p95Ms, 5000);
  const d = degradation([{ concurrency: 1, summary: light }, { concurrency: 20, summary: heavy }]);
  assert.equal(d[1].normal.aiDrop, 0.5);
  assert.equal(d[1].low.errors, 1);
});

test('중요하지 않은 판단(팔기)은 AI 를 부르지 않도록 low, 2~4시간 계획은 normal 로 보낸다', async () => {
  const sent = [];
  const life = new Life({ wander: new Wanderer(grid, { loginId: 's', nickname: 's', spot: { x: 6, z: 4 } }, { rng: () => 0.5 }), card: { stats: {} },
    api: async (method, path, body) => { if (path === '/api/v1/agent/decide') sent.push(body.importance); return { ok: true, json: { pick: body?.rulePick } }; },
    sleep: async () => {}, now: () => 0, rng: () => 0.5 });
  await life.makePlan();
  life.fish = 99; life.sellAt = 1;
  await life.choose();
  assert.deepEqual(sent, ['normal', 'normal', 'normal', 'low']);
});
