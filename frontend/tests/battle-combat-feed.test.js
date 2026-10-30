import test from 'node:test';
import assert from 'node:assert/strict';
import {battleEliminationText} from '../src/game/minigames/battleCombatFeed.js';
import {battleWinnerPresentation} from '../src/game/minigames/battleResults.js';

test('elimination copy names killer, victim and weapon while zone deaths stay honest',()=>{
  assert.equal(battleEliminationText({killer:'지우',victim:'하민',weapon:'rifle',cause:'combat'}),'지우 → 하민 · 라이플');
  assert.equal(battleEliminationText({victim:'서연',weapon:'zone',cause:'zone'}),'서연 · 자기장 탈락');
  assert.equal(battleEliminationText({killer:'지우',victim:'하민',weapon:'melee',cause:'melee'}),'지우 → 하민 · 맨손');
});

test('winner presentation supports solo, team and tied team winners',()=>{
  const solo={phase:'finished',gameMode:'solo',players:[{name:'지우',placement:1},{name:'하민',placement:2}]};
  assert.deepEqual(battleWinnerPresentation(solo),{title:'지우 우승',names:['지우']});
  const team={phase:'finished',gameMode:'team',players:[{name:'지우',team:1,placement:1},{name:'서연',team:1,placement:1},{name:'하민',team:2,placement:2}]};
  assert.deepEqual(battleWinnerPresentation(team),{title:'블루팀 우승',names:['지우','서연']});
  const tied={...team,players:team.players.map(player=>({...player,placement:1}))};
  assert.equal(battleWinnerPresentation(tied).title,'공동 우승 · 블루팀, 레드팀');
  assert.equal(battleWinnerPresentation({...solo,phase:'playing'}),null);
});
