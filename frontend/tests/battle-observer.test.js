import test from 'node:test';
import assert from 'node:assert/strict';
import {battleObserverSubject} from '../src/game/minigames/battleObserver.js';

test('an eliminated team player observes the server-selected living ally and uses that ally skin',()=>{
  const me={id:'me',alive:false,look:{shirt:'mine'}},ally={id:'ally',alive:true,look:{shirt:'ally'}},room={observer:'ally',players:[me,ally]};
  const observed=battleObserverSubject(room,me,{shirt:'saved'});
  assert.equal(observed.subject,ally);assert.deepEqual(observed.look,ally.look);assert.match(observed.key,/^ally:/);
});

test('living local player keeps saved skin fallback and missing observer falls back safely',()=>{
  const me={id:'me',alive:true};
  assert.deepEqual(battleObserverSubject({observer:'me',players:[me]},me,{shirt:'saved'}).look,{shirt:'saved'});
  assert.equal(battleObserverSubject({observer:'gone',players:[]},me).subject,me);
});
