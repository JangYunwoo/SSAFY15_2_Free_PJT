import test from 'node:test';
import assert from 'node:assert/strict';
import { sitePrompt, promptBlocked, secondsLeft, clock, panelView, holdProgress, constructionView } from '../src/game/coopRules.js';

// docs/designs/coop-build-quest.md "현장 상태별 E 동작" 표 7행
test('협동 공정은 기초·두 철골·외벽·조립·지붕 순서로 건물 외형과 일치한다',()=>{
  const limits=[0,.1,.27,.45,.78,.82,1];
  for(let index=0;index<6;index++){
    const state={team:true,status:'PLAYING',skillGame:true,goal:11,assembled:Math.min(10,index*2),buildStage:{index,progress:.5}};
    assert.equal(constructionView(state).progress,(limits[index]+limits[index+1])/2);
    assert.equal(panelView({...state,players:[]},'a',0).team,true);
  }
  const complete={team:true,status:'FINISHED',goal:11,assembled:11,resetAt:2000,buildStage:{index:5,progress:1}};
  assert.equal(constructionView(complete,1000).complete,true);
  assert.equal(constructionView(complete,3000).progress,0);
  assert.equal(constructionView({...complete,status:'WAITING'},1000).progress,0);
});

const site = (session) => ({ siteId: 's', name: '광화문 공사 현장', session });
const member = { online: true, member: true, mine: false };

test('현장 상태별 E 문구와 막힘 여부가 설계 표와 같다', () => {
  const now = 1_000_000;
  const rows = [
    [site(null), member, '광화문 공사 현장 · 공사 참여하기', false],
    [site({ status: 'WAITING', players: 2, maxPlayers: 4 }), member, '광화문 공사 현장 · 공사 참여 (2/4)', false],
    [site({ status: 'READY', players: 4, maxPlayers: 4 }), member, '일꾼이 꽉 찼어요 (4/4)', true],
    [site({ status: 'PLAYING', players: 3, maxPlayers: 4, endsAt: now + 125_000 }), member, '공사 진행 중 (3분 남음)', true],
    [site({ status: 'PLAYING', players: 3, maxPlayers: 4, endsAt: now + 1_000 }), { ...member, mine: true }, '광화문 공사 현장 · 공사 창 열기', false],
    [site(null), { online: true, member: false, mine: false }, '공사 현장 · 로그인하면 참여할 수 있어요', true],
    [site(null), { online: false, member: true, mine: false }, '공사 현장 · 서버 연결이 필요해요', true],
  ];
  for (const [s, who, label, blocked] of rows) {
    assert.equal(sitePrompt(s, who, now), label);
    assert.equal(promptBlocked(s, who), blocked, label);
  }
});

test('남은 시간은 서버 시각 기준으로 센다', () => {
  // 내 시계가 서버보다 2초 느림 (offset +2000)
  assert.equal(secondsLeft(10_000, 2_000, 5_000), 3);
  assert.equal(secondsLeft(10_000, 2_000, 9_000), 0);
  assert.equal(clock(125), '2:05');
  assert.equal(clock(-3), '0:00');
});

test('서버 판을 내 기준 화면 값으로 정리한다', () => {
  const v = panelView({
    sessionId: 'x', siteId: 's', status: 'FINISHED', minPlayers: 2, maxPlayers: 4,
    players: [{ playerId: 'a', nickname: '가', carry: 0, score: 4, left: 'NONE', online: true }, { playerId: 'b', nickname: '나', carry: 1, score: 2, left: 'GRACE', online: false, graceEndsAt: 0 }],
    goal: 4, assembled: 4, stock: 0, outcome: 'SUCCESS', delta: 4,
    results: [{ playerId: 'a', nickname: '가', score: 4, amount: 60, pay: 'PAID', left: 'NONE' }],
  }, 'a', 0, 0);
  assert.equal(v.me.nickname, '가');
  assert.equal(v.myResult.amount, 60);
  assert.equal(v.players.find((p) => p.playerId === 'b').me, false);
  assert.equal(panelView(null, 'a', 0), null);
});

test('조립 홀드 진행률은 0~1', () => {
  assert.equal(holdProgress({ by: 'a', since: 1_000, holdMs: 4_000 }, 0, 3_000), 0.5);
  assert.equal(holdProgress({ by: 'a', since: 1_000, holdMs: 4_000 }, 0, 9_000), 1);
  assert.equal(holdProgress({ by: null }, 0, 9_000), 0);
});
