import test from 'node:test';
import assert from 'node:assert/strict';
import { casinoLoungeInteraction, canChooseLoungeGame, loungeRoundAfterCommand } from '../src/game/casinoLoungeEntry.js';

test('the six-game entrance covers only the floor right of the central carpet', () => {
  for (const [x,z] of [[2.1,0],[3,4],[20,-9],[19,13],[3,13]]) {
    assert.equal(casinoLoungeInteraction({x,z})?.kind,'casino-lounge');
  }
  for (const [x,z] of [[3,-10],[3,15.8],[-18,4],[-3,12],[0,4],[2.09,4],[22,0]]) {
    assert.equal(casinoLoungeInteraction({x,z}),null);
  }
});

test('dedicated machines, roulette chairs, cashier and exit retain their interaction', () => {
  for (const kind of ['exit','casino-cashier','roulette-seat','casino-sofa','slot','roulette']) {
    const nearest={kind};
    assert.equal(casinoLoungeInteraction({x:0,z:4,nearest}),nearest);
  }
  for (const kind of ['poker','blackjack']) {
    const nearest={kind};
    assert.equal(casinoLoungeInteraction({x:15,z:4,nearest}).kind,'casino-lounge');
    assert.equal(casinoLoungeInteraction({x:15,z:-12,nearest}),nearest);
  }
});

test('a seated player or open dialog cannot enter the lounge', () => {
  assert.equal(casinoLoungeInteraction({x:0,z:4,seated:true}),null);
  assert.equal(casinoLoungeInteraction({x:0,z:4,busy:true,nearest:{kind:'roulette-seat'}}),null);
});

test('game selection is blocked for an active round and pending or busy requests', () => {
  assert.equal(canChooseLoungeGame({}),true);
  assert.equal(canChooseLoungeGame({activeRound:null,pending:null,busy:false}),true);
  for(const state of [{activeRound:{id:'playing'}},{pending:{key:'retry'}},{busy:true}]) {
    assert.equal(canChooseLoungeGame(state),false);
  }
});

test('world entry opens six-game selection while preserving an unfinished round', () => {
  const settled={id:'settled',game:'sicbo',state:'SETTLED'};
  const active={id:'active',game:'blackjack',state:'PLAYING'};
  assert.equal(loungeRoundAfterCommand({lastRound:settled},{method:'enter',startAtLobby:true}),null);
  assert.equal(loungeRoundAfterCommand({activeRound:active,lastRound:settled},{method:'enter',startAtLobby:true}),active);
  assert.equal(loungeRoundAfterCommand({},{method:'enter',startAtLobby:true}),null);
});

test('standalone reload and recovered commands still reveal their settled result', () => {
  const settled={id:'recovered',game:'roulette',state:'SETTLED'};
  assert.equal(loungeRoundAfterCommand({lastRound:settled},{method:'enter'}),settled);
  for(const method of ['start','action','leave']) {
    assert.equal(loungeRoundAfterCommand({lastRound:settled},{method,startAtLobby:true}),settled);
  }
});
