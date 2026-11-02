import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TABS, parseRoute } from '../admin/adminNav.js';

// 관리자 중복 제거: 같은 화면 · 같은 버튼이 두 곳에 있지 않게
const src = (f) => readFileSync(new URL(`../admin/${f}`, import.meta.url), 'utf8');

test('수입 밸런스는 경제 지표에만, AI 생성 지표는 AI 생성 탭에만', () => {
  const app = src('AdminApp.jsx');
  assert.match(app, /tab === 'story' && <MainStoryFunnel api=\{api\} \/>\}/);
  assert.match(app, /tab === 'economy' && <><EconomyMetrics api=\{api\} \/><IncomeBalance api=\{api\} \/><\/>/);
  assert.doesNotMatch(src('Ops.jsx'), /GenerationMetrics/);
  assert.match(src('Generation.jsx'), /<GenerationMetrics \/>/);
});

test('NPC 대사 신고는 처리할 수 있는 NPC 탭 하나에만', () => {
  assert.doesNotMatch(src('Reports.jsx'), /\/admin\/npc\/reports/);
  assert.match(src('Npc.jsx'), /\/admin\/npc\/reports\/\$\{id\}\/resolve/);
});

test('콘텐츠 신고 + 디자인 심사 = 콘텐츠 관리 하나, 예전 #design 주소는 그 안으로', () => {
  const ids = TABS.map(([id]) => id);
  assert.ok(ids.includes('content') && !ids.includes('design'));
  assert.deepEqual(parseRoute('#design'), { tab: 'content', player: null, filter: 'design' });
  assert.match(src('ContentAdmin.jsx'), /<DesignReview/);
  assert.match(src('ContentAdmin.jsx'), /<ContentReports/);
});

test('기능 끄기 스위치는 기능 스위치 탭 한 곳 (서비스 · 낚시 · NPC 모드)', () => {
  const sw = src('Switches.jsx');
  assert.match(sw, /<FeatureSwitches \/>/);
  assert.match(sw, /api\.setFlag\(/);
  assert.match(sw, /'\/admin\/npc\/control'/);
  assert.doesNotMatch(src('Ops.jsx'), /<FeatureSwitches/);
  assert.doesNotMatch(src('FishingAdmin.jsx'), /setFlag\(/);
  assert.doesNotMatch(src('Npc.jsx'), /\/admin\/npc\/control/);
  assert.ok(TABS.some(([id]) => id === 'switches'));
});

test('물고기 3D 승인은 낚시 탭으로', () => {
  assert.match(src('FishingAdmin.jsx'), /<FishModelReview \/>/);
  assert.doesNotMatch(src('Generation.jsx'), /ContentReview/);
});
