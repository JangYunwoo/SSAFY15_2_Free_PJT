import test from 'node:test';
import assert from 'node:assert/strict';
import {battleObserverPresentation,battleObserverSubject} from '../src/game/minigames/battleObserver.js';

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

test('spectator presentation names the watched ally and maps team one to blue',()=>{
  const me={id:'me',name:'나',alive:false,team:1},ally={id:'ally',name:'지우',alive:true,team:1};
  assert.deepEqual(battleObserverPresentation({gameMode:'team',observer:'ally',players:[me,ally]},me),{
    active:true,subject:ally,key:'ally',team:1,teamKey:'blue',teamLabel:'블루팀',opponent:false,relation:'관전 중',name:'지우',text:'관전 중 · 블루팀 · 지우'
  });
});

test('spectator presentation labels an enemy fallback and red team without relying on color alone',()=>{
  const me={id:'me',alive:false,team:1},enemy={id:'enemy',name:'하민',alive:true,team:2};
  const view=battleObserverPresentation({gameMode:'team',observer:'enemy',players:[me,enemy]},me);
  assert.equal(view.teamKey,'red');assert.equal(view.opponent,true);assert.equal(view.text,'상대 관전 중 · 레드팀 · 하민');
  assert.equal(battleObserverPresentation({observer:'me',players:[me]},me).active,false);
});
