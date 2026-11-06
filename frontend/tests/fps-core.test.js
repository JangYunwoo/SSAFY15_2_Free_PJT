import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsSimulation, createFpsWorld, FIXED_DT, RIFLE_RULES } from '../src/game/fps/core.js';
import { WEAPONS, WEAPON_IDS, WEAPON_SWITCH_SECONDS } from '../src/game/fps/weapons.js';
const ground = { id:'floor', x:0,y:-0.3,z:0,width:40,height:0.6,depth:40 };
const target = { id:'target',x:0,y:1.1,z:-8,width:1,height:2,depth:1,maxHp:100 };
const arena = (solids=[],targets=[target]) => ({spawn:{x:0,y:0,z:0,yaw:0},solids:[ground,...solids],targets});
const advance = (sim,seconds,input={}) => { let s; for(let i=0;i<Math.ceil(seconds/FIXED_DT);i++) s=sim.step(input); return s; };
const equip = (sim, weaponId) => { sim.step({ weaponId }); return advance(sim, WEAPON_SWITCH_SECONDS, { weaponId }); };
test('ground, jump, ceiling and landing collide', async () => {
 const sim=await createFpsSimulation(arena([{id:'roof',x:0,y:2.5,z:0,width:5,height:0.3,depth:5}],[]));
 assert.equal(advance(sim,0.2).player.grounded,true); const start=sim.snapshot().player.y;
 assert.ok(sim.step({jumpPressed:true}).events.some(e=>e.type==='jump'));
 let highest=start,landed=false; for(let i=0;i<180;i++){const s=sim.step();highest=Math.max(highest,s.player.y);landed ||= s.events.some(e=>e.type==='land');}
 assert.ok(highest>start+0.2 && highest<0.6); assert.ok(landed); assert.equal(sim.snapshot().player.grounded,true); sim.dispose();
});
test('walls slide and crouching requires clearance to stand',async()=>{
 const sim=await createFpsSimulation(arena([{id:'wall',x:0,y:1,z:-2,width:8,height:2,depth:0.3}],[]));
 advance(sim,0.2); const moved=advance(sim,1,{moveX:0.6,moveZ:1}); assert.ok(moved.player.z>-1.7); assert.ok(moved.player.x>1);
 sim.dispose(); const tunnel=await createFpsSimulation(arena([{id:'roof',x:3,y:1.45,z:0,width:4,height:0.3,depth:4}],[]));
 advance(tunnel,1.1,{moveX:1,crouchHeld:true}); assert.equal(tunnel.step().player.stance,'crouched');
 advance(tunnel,1.2,{moveX:-1,crouchHeld:true}); assert.equal(tunnel.step().player.stance,'standing'); tunnel.dispose();
});
test('rifle hits, cover blocks, reload and respawn',async()=>{
 const sim=await createFpsSimulation(arena()); advance(sim,0.2); assert.equal(sim.step({fireHeld:true,aimHeld:true}).stats.hits,1);
 advance(sim,0.7,{fireHeld:true,aimHeld:true}); assert.equal(sim.snapshot().stats.kills,1); assert.equal(sim.snapshot().targets[0].alive,false);
 advance(sim,3.1); assert.equal(sim.snapshot().targets[0].alive,true); advance(sim,5,{fireHeld:true}); assert.equal(sim.snapshot().rifle.magazine,0);
 assert.equal(sim.step({reloadPressed:true}).rifle.phase,'reloading'); assert.equal(advance(sim,1,{fireHeld:true}).rifle.magazine,0);
 const reloaded=advance(sim,1); assert.equal(reloaded.rifle.magazine,RIFLE_RULES.magazineSize); assert.equal(reloaded.rifle.reserve,120); sim.dispose();
 const blocked=await createFpsSimulation(arena([{id:'cover',x:0,y:1,z:-4,width:3,height:2,depth:0.5}])); advance(blocked,0.2);
 const shot=blocked.step({fireHeld:true}); assert.equal(shot.stats.hits,0); assert.equal(shot.targets[0].hp,100); blocked.dispose();
});


test('muzzle obstruction blocks a clear eye ray and aimed cadence is slower', async () => {
 const obstacle={id:'near',x:0.17,y:1.48,z:-0.35,width:0.16,height:0.14,depth:0.12};
 const blocked=await createFpsSimulation(arena([obstacle])); advance(blocked,0.2);
 assert.equal(blocked.step({fireHeld:true,aimHeld:true}).stats.hits,0); blocked.dispose();
 const hip=await createFpsSimulation(arena([],[])); const aimed=await createFpsSimulation(arena([],[]));
 advance(hip,2,{fireHeld:true}); advance(aimed,2,{fireHeld:true,aimHeld:true});
 assert.ok(hip.snapshot().stats.shots>aimed.snapshot().stats.shots); hip.dispose(); aimed.dispose();
});

test('jump cannot be repeated in the air and lands on a raised surface', async () => {
 const sim=await createFpsSimulation(arena([{id:'platform',x:0,y:0.3,z:-3,width:3,height:0.6,depth:3}],[]));
 advance(sim,0.2); sim.step({jumpPressed:true,moveZ:1});
 assert.equal(sim.step({jumpPressed:true,moveZ:1}).events.some(event=>event.type==='jump'),false);
 advance(sim,0.4,{moveZ:1});
 const landed=advance(sim,0.9);
 assert.equal(landed.player.grounded,true);
 assert.ok(Math.abs(landed.player.y-0.6)<0.04);
 sim.dispose();
});

test('standing capsule stays crouched at a low ceiling rim', async () => {
 const spec=arena([{id:'roof',x:0,y:1.45,z:0,width:4,height:0.3,depth:4}],[]);
 spec.spawn.z=2.31;
 const sim=await createFpsSimulation(spec);
 advance(sim,0.1,{crouchHeld:true});
 assert.equal(sim.step().player.stance,'crouched');
 advance(sim,0.5,{moveZ:-1,crouchHeld:true});
 assert.equal(sim.step().player.stance,'standing');
 sim.dispose();
});

test('reload progress events follow simulation time and full or empty-reserve reloads do nothing', async () => {
 const sim=await createFpsSimulation(arena([],[]));
 assert.equal(sim.step({reloadPressed:true}).rifle.phase,'ready');
 sim.step({fireHeld:true}); sim.step({reloadPressed:true});
 let progress=0;
 for(let i=0;i<90;i++)for(const event of sim.step().events)if(event.type==='reload-progress') { assert.ok(event.progress>=progress); progress=event.progress; }
 assert.ok(progress>0.3 && progress<0.6);
 const paused=sim.snapshot();
 assert.deepEqual(sim.snapshot(),paused);
 advance(sim,2);
 assert.equal(sim.snapshot().rifle.reserve,149);
 for(let mag=0;mag<5;mag++) { advance(sim,4,{fireHeld:true}); sim.step({reloadPressed:true}); advance(sim,2); }
 assert.equal(sim.snapshot().rifle.magazine,29);
 assert.equal(sim.snapshot().rifle.reserve,0);
 advance(sim,4,{fireHeld:true});
 assert.equal(sim.step({reloadPressed:true}).rifle.phase,'ready');
 assert.equal(sim.snapshot().rifle.magazine,0);
 sim.reset();
 assert.equal(sim.snapshot().rifle.magazine,30);
 assert.equal(sim.snapshot().stats.shots,0);
 sim.dispose();
});

test('shot cadence respects its deadline and blocked reload fire consumes no rounds',async()=>{
 const sim=await createFpsSimulation(arena([],[]));
 assert.equal(sim.step({fireHeld:true}).stats.shots,1);
 for(let i=0;i<Math.ceil(RIFLE_RULES.shotInterval/FIXED_DT)-1;i++)assert.equal(sim.step({fireHeld:true}).stats.shots,1);
 assert.equal(sim.step({fireHeld:true}).stats.shots,2);
 sim.step({reloadPressed:true});
 const rounds=sim.snapshot().rifle.magazine;
 advance(sim,1,{fireHeld:true});
 assert.equal(sim.snapshot().rifle.magazine,rounds);
 sim.dispose();
});

test('crouching behind low cover blocks a shot and standing exposes the target',async()=>{
 const sim=await createFpsSimulation(arena([{id:'cover',x:0,y:0.65,z:-3,width:3,height:1.3,depth:0.5}]));
 advance(sim,0.2,{crouchHeld:true});
 assert.equal(sim.step({crouchHeld:true,fireHeld:true,aimHeld:true}).stats.hits,0);
 advance(sim,0.2);
 assert.equal(sim.step({fireHeld:true,aimHeld:true}).stats.hits,1);
 sim.dispose();
});

test('all actors move before shots and player capsules do not block movement', async () => {
 const world=await createFpsWorld(arena([],[]));
 world.addPlayer('a',{x:0,y:0,z:0,yaw:0});
 world.addPlayer('b',{x:0.31,y:0,z:-4,yaw:0});
 for(let i=0;i<24;i++)world.step();
 const frame=world.step({a:{fireHeld:true,aimHeld:true},b:{moveX:-1}});
 assert.ok(frame.events.some(event=>event.type==='hit' && event.actorId==='a' && event.targetId==='b' && event.damage===25));
 assert.equal(world.player('b').player.alive,true);
 assert.equal('hp' in world.player('b'),false);
 world.resetPlayer('b',{x:0,y:0,z:-1,yaw:0});
 for(let i=0;i<120;i++)world.step({a:{moveZ:1}});
 assert.ok(world.player('a').player.z < -4.8);
 assert.equal(world.addPlayer('a'),false);
 world.setAlive('b',false);
 assert.equal(world.player('b').player.alive,false);
 assert.equal(world.removePlayer('b'),true);
 assert.equal(world.removePlayer('b'),false);
 assert.equal(world.player('b'),null);
 world.dispose();
});

test('checkpoint restores airborne crouch and rifle timers for movement-only replay', async () => {
 const world=await createFpsWorld(arena([],[]));
 world.addPlayer('a',{x:0,y:0,z:0,yaw:0});
 for(let i=0;i<24;i++)world.step();
 world.step({a:{jumpPressed:true,fireHeld:true,crouchHeld:true}});
 world.step({a:{reloadPressed:true,crouchHeld:true}});
 const checkpoint=JSON.parse(JSON.stringify(world.checkpoint('a')));
 assert.ok(checkpoint.player.vy>0);
 assert.equal(checkpoint.player.stance,'crouched');
 const inputs=Array.from({length:60},(_,i)=>({moveX:0.4,moveZ:0.8,crouchHeld:i<25,fireHeld:true,reloadPressed:true}));
 const replay=()=>{ for(const input of inputs) {
   const frame=world.step({a:input},{weapons:false});
   assert.ok(frame.events.every(event=>!['shot','hit','empty','reload-start','reload-progress','reload-end'].includes(event.type)));
 } return world.checkpoint('a'); };
 const expected=replay();
 assert.deepEqual(expected.rifle,checkpoint.rifle);
 assert.deepEqual(expected.stats,checkpoint.stats);
 world.restore('a',checkpoint);
 assert.deepEqual(world.checkpoint('a'),checkpoint);
 assert.deepEqual(replay(),expected);
 world.reset();
 assert.equal(world.player('a').rifle.magazine,30);
 assert.equal(world.player('a').player.stance,'standing');
 world.dispose();
});

test('all destinations holster for 30 ticks, draw for 30 ticks and admit their first attack once', async t => {
 const world = await createFpsWorld(arena([], []));
 t.after(() => world.dispose());
 world.addPlayer('a');
 for (const toId of WEAPON_IDS) {
   const fromId = toId === 'rifle' ? 'smg' : 'rifle';
   world.resetPlayer('a', undefined, fromId);
   const events = [...world.step({ a: { weaponId: toId } }).events];
   assert.deepEqual(world.player('a').rifle.transition, { fromId, toId, progress: 0 });
   assert.equal(world.player('a').weaponId, fromId);
   for (let tick = 1; tick <= 60; tick++) {
     const frame = world.step({ a: { weaponId: toId } });
     events.push(...frame.events);
     const actor = world.player('a');
     assert.equal(actor.weaponId, tick < 30 ? fromId : toId, `${toId} tick ${tick}`);
     assert.equal(actor.rifle.phase, tick < 60 ? 'switching' : 'ready');
     if (tick < 60) assert.ok(Math.abs(actor.rifle.transition.progress - tick / 60) < 1e-9);
     else assert.equal(actor.rifle.transition, null);
     assert.equal(actor.stats.shots, 0);
   }
   assert.deepEqual(events.filter(event => event.type.startsWith('weapon-')), [
     { type: 'weapon-switch-start', actorId: 'a', fromId, toId },
     { type: 'weapon-equipped', actorId: 'a', weaponId: toId },
     { type: 'weapon-switch-end', actorId: 'a', weaponId: toId },
   ]);
   assert.equal(world.checkpoint('a').arsenal.pendingSwitch, null);
   const pressed = world.step({ a: { fireHeld: true } });
   if (toId === 'bow') {
     assert.equal(pressed.events.some(event => event.type === 'shot'), false);
     assert.equal(world.player('a').rifle.phase, 'charging');
     assert.equal(world.step({ a: { fireHeld: false } }).events.some(event => event.type === 'shot'), true);
   } else if (WEAPONS[toId].projectile?.throw) {
     assert.equal(pressed.events.some(event => event.type === 'shot'), false);
     const timing = WEAPONS[toId].projectile.throw;
     assert.equal(world.player('a').rifle.phase, timing.holdToAim ? 'preparing' : 'throwing');
     const windup = Math.ceil((timing.holdToAim ? timing.releaseSeconds : timing.windupSeconds) / FIXED_DT);
     for (let tick = 1; tick <= windup; tick++) assert.equal(world.step(timing.holdToAim ? { a: { fireHeld: false } } : {}).events.some(event => event.type === 'shot'), tick === windup, `${toId} windup ${tick}`);
   } else assert.equal(pressed.events.some(event => event.type === 'shot'), true, toId);
 }
});

test('same and malformed selections are no-ops while a busy switch retains only its accepted destination', async t => {
 const world = await createFpsWorld(arena([], []));
 t.after(() => world.dispose());
 world.addPlayer('a');
 for (const weaponId of ['rifle', 'bad', 'toString', '__proto__', null, 2, {}, undefined]) {
   assert.equal(world.step({ a: { weaponId } }).events.some(event => event.type.startsWith('weapon-')), false);
   assert.equal(world.player('a').rifle.transition, null);
 }
 world.step({ a: { weaponId: 'smg' } });
 for (let tick = 1; tick < 60; tick++) {
   world.step({ a: { weaponId: tick < 40 ? 'bat' : 'pistol' } });
   assert.equal(world.player('a').rifle.transition.toId, 'smg');
 }
 const completed = world.step({ a: { weaponId: 'pistol' } });
 assert.deepEqual(completed.events.filter(event => event.type.startsWith('weapon-')).map(event => event.type), ['weapon-switch-end', 'weapon-switch-start']);
 assert.equal(world.player('a').weaponId, 'smg');
 assert.deepEqual(world.player('a').rifle.transition, { fromId: 'smg', toId: 'pistol', progress: 0 });
 for (let tick = 0; tick < 60; tick++) world.step({ a: { weaponId: 'pistol' } });
 assert.equal(world.player('a').weaponId, 'pistol');
 assert.equal(world.player('a').rifle.phase, 'ready');
});

test('switching consumes held semiautomatic presses and reload pulses while automatic fire resumes at completion', async t => {
 const world = await createFpsWorld(arena([], []));
 t.after(() => world.dispose());
 world.addPlayer('a');
 for (const toId of ['pistol', 'sniper', 'shotgun', 'whip', 'bat', 'smg', 'flamethrower']) {
   world.resetPlayer('a');
   const saved = world.checkpoint('a');
   saved.arsenal.activeId = 'rifle';
   saved.arsenal.inventory.rifle.magazine--;
   if (WEAPONS[toId].ammoMode !== 'none') saved.arsenal.inventory[toId].magazine--;
   world.restore('a', saved);
   world.step({ a: { weaponId: toId, fireHeld: true, reloadPressed: true } });
   for (let tick = 1; tick < 60; tick++) {
     const frame = world.step({ a: { weaponId: toId, fireHeld: true, reloadPressed: true } });
     assert.equal(frame.events.some(event => ['shot', 'reload-start'].includes(event.type)), false);
     assert.equal(world.player('a').stats.shots, 0);
     assert.equal(world.player('a').rifle.phase, 'switching');
   }
   const completed = world.step({ a: { weaponId: toId, fireHeld: true } });
   assert.equal(world.player('a').stats.shots, WEAPONS[toId].automatic ? 1 : 0);
   assert.equal(completed.events.some(event => event.type === 'reload-start'), false);
   assert.equal(world.player('a').inventory.rifle.reload, 0);
   assert.equal(world.player('a').inventory[toId].reload, 0);
   if (!WEAPONS[toId].automatic) {
     world.step({ a: { fireHeld: false } });
     assert.equal(world.step({ a: { fireHeld: true } }).events.some(event => event.type === 'shot'), true);
   }
 }
});

test('switch checkpoints are independent, replay freezes combat and death retains the committed stage', async t => {
 const world = await createFpsWorld(arena([], []));
 t.after(() => world.dispose());
 world.addPlayer('a');
 for (const elapsed of [10, 40]) {
   world.reset();
   world.step({ a: { weaponId: 'bat', fireHeld: true } });
   for (let tick = 0; tick < elapsed; tick++) world.step();
   const saved = world.checkpoint('a');
   const expected = structuredClone(saved);
   const rifle = world.player('a').rifle;
   rifle.transition.toId = 'sniper';
   saved.arsenal.pendingSwitch.remaining = 99;
   assert.deepEqual(world.checkpoint('a'), expected);
   world.restore('a', expected);
   expected.arsenal.pendingSwitch.toId = 'sniper';
   assert.equal(world.checkpoint('a').arsenal.pendingSwitch.toId, 'bat');
   const frozen = world.checkpoint('a');
   for (let tick = 0; tick < 180; tick++) {
     const frame = world.step({ a: { moveX: 1, weaponId: 'pistol', fireHeld: tick % 2 === 0, reloadPressed: true } }, { weapons: false });
     assert.equal(frame.events.some(event => event.type.startsWith('weapon-')), false);
   }
   assert.deepEqual(world.checkpoint('a').arsenal, frozen.arsenal);
   assert.deepEqual(world.checkpoint('a').stats, frozen.stats);
   const events = [];
   for (let tick = elapsed; tick < 60; tick++) events.push(...world.step().events);
   assert.equal(events.filter(event => event.type === 'weapon-equipped').length, elapsed < 30 ? 1 : 0);
   assert.equal(events.filter(event => event.type === 'weapon-switch-end').length, 1);
   assert.equal(world.player('a').rifle.phase, 'ready');
   world.restore('a', frozen);
   world.setAlive('a', false);
   assert.equal(world.checkpoint('a').arsenal.pendingSwitch, null);
   const retained = elapsed < 30 ? 'rifle' : 'bat';
   assert.equal(world.player('a').weaponId, retained);
   for (let tick = 0; tick < 90; tick++) assert.equal(world.step().events.some(event => event.type.startsWith('weapon-')), false);
   world.resetPlayer('a');
   assert.equal(world.player('a').weaponId, retained);
   assert.equal(world.player('a').rifle.transition, null);
   assert.equal(world.checkpoint('a').arsenal.triggerDown, false);
 }
 const legacy = world.checkpoint('a');
 delete legacy.arsenal.pendingSwitch;
 world.restore('a', legacy);
 assert.equal(world.checkpoint('a').arsenal.pendingSwitch, null);
 world.reset();
 assert.equal(world.player('a').weaponId, 'rifle');
 assert.equal(world.player('a').rifle.transition, null);
});

test('each weapon retains its own ammunition and a held selection waits for reload completion', async () => {
 const sim = await createFpsSimulation(arena([], []));
 for (const weaponId of ['rifle', 'smg', 'pistol']) {
   equip(sim, weaponId);
   assert.equal(sim.step({ weaponId, fireHeld: true }).rifle.magazine, WEAPONS[weaponId].magazineSize - 1);
 }
 for (const weaponId of ['rifle', 'smg', 'pistol']) {
   const state = equip(sim, weaponId);
   assert.equal(state.weaponId, weaponId);
   assert.equal(state.rifle.weaponId, weaponId);
   assert.equal(state.rifle.magazine, WEAPONS[weaponId].magazineSize - 1);
   assert.equal(state.rifle.reserve, WEAPONS[weaponId].reserve);
 }
 equip(sim, 'rifle');
 sim.step({ reloadPressed: true });
 const blocked = advance(sim, 1, { weaponId: 'smg' });
 assert.equal(blocked.weaponId, 'rifle');
 assert.equal(blocked.rifle.phase, 'reloading');
 assert.equal(blocked.inventory.smg.magazine, 31);
 const completed = advance(sim, 1.3, { weaponId: 'smg' });
 assert.equal(completed.weaponId, 'smg');
 assert.equal(completed.inventory.rifle.magazine, 30);
 assert.equal(completed.inventory.rifle.reserve, 149);
 assert.equal(completed.inventory.smg.magazine, 31);
 assert.equal(completed.inventory.smg.reserve, 160);
 sim.dispose();
});

test('switching preserves a previous firing deadline without adding the destination interval', async () => {
 const sim = await createFpsSimulation(arena([], []));
 equip(sim, 'sniper');
 assert.equal(sim.step({ fireHeld: true }).stats.shots, 1);
 const previous = sim.checkpoint().arsenal.cooldown;
 equip(sim, 'smg');
 assert.ok(Math.abs(sim.checkpoint().arsenal.cooldown - (previous - WEAPON_SWITCH_SECONDS - FIXED_DT)) < 1e-9);
 assert.equal(sim.snapshot().rifle.phase, 'ready');
 advance(sim, .6, { weaponId: 'smg', fireHeld: true });
 assert.equal(sim.snapshot().stats.shots, 1);
 advance(sim, .1, { weaponId: 'smg', fireHeld: true });
 assert.equal(sim.snapshot().stats.shots, 2);
 sim.dispose();
});

test('equipment events fire once on accepted selection and wait until a blocking reload completes', async () => {
 const world = await createFpsWorld(arena([], []));
 world.addPlayer('a');
 const equipped = state => state.events.filter(event => event.type === 'weapon-equipped');
 assert.deepEqual(equipped(world.step({ a: { weaponId: 'smg' } })), []);
 for (let i = 0; i < 29; i++) assert.deepEqual(equipped(world.step()), []);
 assert.deepEqual(equipped(world.step()), [{ type: 'weapon-equipped', actorId: 'a', weaponId: 'smg' }]);
 assert.deepEqual(equipped(world.step({ a: { weaponId: 'smg' } })), []);
 assert.deepEqual(equipped(world.step({ a: { weaponId: 'invalid' } })), []);
 for (let i = 0; i < 30; i++) world.step();
 world.step({ a: { fireHeld: true } });
 world.step({ a: { reloadPressed: true } });
 for (let i = 0; i < 100; i++) assert.deepEqual(equipped(world.step({ a: { weaponId: 'pistol' } })), []);
 const events = [];
 for (let i = 0; i < 140; i++) events.push(...equipped(world.step({ a: { weaponId: 'pistol' } })));
 assert.deepEqual(events, [{ type: 'weapon-equipped', actorId: 'a', weaponId: 'pistol' }]);
 assert.equal(world.player('a').weaponId, 'pistol');
 world.dispose();
});

test('pistol needs an actual release and blocked presses remain consumed through missing frames', async () => {
 const world = await createFpsWorld(arena([], []));
 world.addPlayer('a');
 const idle = ticks => { for (let i = 0; i < ticks; i++) world.step(); };
 world.step({ a: { weaponId: 'pistol' } });
 idle(60);
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').stats.shots, 1);
 idle(60);
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').stats.shots, 1);
 world.step({ a: { fireHeld: false } });
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').stats.shots, 2);
 world.step({ a: { fireHeld: false } });
 world.step({ a: { fireHeld: true } });
 idle(60);
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').stats.shots, 2);
 world.step({ a: { reloadPressed: true } });
 world.step({ a: { fireHeld: true } });
 idle(180);
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').rifle.magazine, 12);
 assert.equal(world.player('a').rifle.reserve, 70);
 assert.equal(world.player('a').stats.shots, 2);
 world.step({ a: { fireHeld: false } });
 world.step({ a: { fireHeld: true } });
 assert.equal(world.player('a').stats.shots, 3);
 world.dispose();
});

test('holding fire across a pistol switch does not create a new trigger press', async () => {
 const sim = await createFpsSimulation(arena([], []));
 sim.step({ fireHeld: true });
 advance(sim, 0.5, { weaponId: 'pistol', fireHeld: true });
 assert.equal(sim.snapshot().stats.shots, 1);
 assert.equal(sim.snapshot().rifle.magazine, 12);
 sim.step({ fireHeld: false });
 assert.equal(sim.step({ fireHeld: true }).stats.shots, 2);
 sim.dispose();
});

test('checkpoints own all inventory and movement replay leaves every arsenal field unchanged', async () => {
 const world = await createFpsWorld(arena([], []));
 world.addPlayer('a');
 world.step({ a: { fireHeld: true } });
 world.step({ a: { weaponId: 'smg' } });
 for (let i = 0; i < 60; i++) world.step();
 world.step({ a: { fireHeld: true } });
 world.step({ a: { reloadPressed: true, fireHeld: true } });
 const checkpoint = JSON.parse(JSON.stringify(world.checkpoint('a')));
 const snapshot = world.player('a');
 snapshot.inventory.rifle.magazine = 999;
 assert.equal(world.player('a').inventory.rifle.magazine, 29);
 for (let i = 0; i < 220; i++) world.step({ a: { weaponId: 'pistol', fireHeld: i % 2 === 0, reloadPressed: true, moveX: 1 } }, { weapons: false });
 assert.deepEqual(world.checkpoint('a').arsenal, checkpoint.arsenal);
 assert.deepEqual(world.checkpoint('a').rifle, checkpoint.rifle);
 assert.deepEqual(world.checkpoint('a').stats, checkpoint.stats);
 world.restore('a', checkpoint);
 assert.deepEqual(world.checkpoint('a'), checkpoint);
 checkpoint.arsenal.inventory.smg.magazine = 999;
 assert.equal(world.player('a').rifle.magazine, 31);
 world.resetPlayer('a');
 assert.equal(world.player('a').weaponId, 'smg');
 for (const id of WEAPON_IDS) assert.equal(world.player('a').inventory[id].magazine, WEAPONS[id].magazineSize);
 assert.equal(world.checkpoint('a').arsenal.triggerDown, false);
 assert.equal(world.checkpoint('a').arsenal.cooldown, 0);
 world.reset();
 assert.equal(world.player('a').weaponId, 'rifle');
 world.dispose();
});

test('invalid direct selections keep the current weapon and old checkpoints restore the rifle', async () => {
 const sim = await createFpsSimulation(arena([], []));
 equip(sim, 'smg');
 for (const weaponId of ['bad', 'toString', '__proto__', null, 3]) assert.equal(sim.step({ weaponId }).weaponId, 'smg');
 const state = sim.checkpoint();
 delete state.arsenal;
 state.rifle = { magazine: 21, reserve: 100, reload: 0.3, cooldown: 0.1, emptyCooldown: 0 };
 sim.restore(state);
 assert.equal(sim.snapshot().weaponId, 'rifle');
 assert.equal(sim.snapshot().rifle.magazine, 21);
 assert.equal(sim.checkpoint().arsenal.cooldown, 0.1);
 sim.dispose();
});

test('shot profiles apply their damage, cadence, reload duration and range', async () => {
 for (const weaponId of ['rifle', 'smg', 'pistol']) {
   const rules = WEAPONS[weaponId];
   const sim = await createFpsSimulation(arena());
   equip(sim, weaponId);
   const shot = sim.step({ fireHeld: true, aimHeld: true });
   assert.equal(shot.targets[0].hp, 100 - rules.damage);
   assert.equal(shot.events.find(event => event.type === 'hit').weaponId, weaponId);
   sim.step({ reloadPressed: true });
   advance(sim, rules.reloadSeconds - 2 * FIXED_DT);
   assert.equal(sim.snapshot().rifle.phase, 'reloading');
   advance(sim, 2 * FIXED_DT);
   assert.equal(sim.snapshot().rifle.magazine, rules.magazineSize);
   assert.equal(sim.snapshot().rifle.reserve, rules.reserve - 1);
   sim.dispose();
   const distant = await createFpsSimulation(arena([], [{ ...target, z: -(rules.range + 2) }]));
   equip(distant, weaponId);
   const missed = distant.step({ fireHeld: true, aimHeld: true });
   assert.equal(missed.stats.hits, 0);
   assert.equal(missed.events.find(event => event.type === 'shot').distance, rules.range);
   distant.dispose();
 }
});

test('automatic weapon cadence matches each profile in hip fire and aim', async () => {
 for (const weaponId of ['rifle', 'smg']) for (const aimHeld of [false, true]) {
   const sim = await createFpsSimulation(arena([], []));
   equip(sim, weaponId);
   sim.step({ fireHeld: true, aimHeld });
   const interval = aimHeld ? WEAPONS[weaponId].aimedShotInterval : WEAPONS[weaponId].shotInterval;
   const deadline = Math.ceil(interval / FIXED_DT);
   for (let tick = 1; tick < deadline; tick++) assert.equal(sim.step({ fireHeld: true, aimHeld }).stats.shots, 1);
   assert.equal(sim.step({ fireHeld: true, aimHeld }).stats.shots, 2);
   sim.dispose();
 }
});

test('hit events carry the ray impact and wall obstruction uses its own ray direction', async () => {
 const sim = await createFpsSimulation(arena());
 advance(sim, 0.2);
 const state = sim.step({ fireHeld: true, aimHeld: true });
 const shot = state.events.find(event => event.type === 'shot');
 const hit = state.events.find(event => event.type === 'hit');
 assert.equal(hit.targetType, 'target');
 assert.deepEqual(shot.contact, { kind: 'victim', targetType: hit.targetType, targetId: hit.targetId, nx: hit.nx, ny: hit.ny, nz: hit.nz });
 assert.equal(shot.blockedByMuzzle, false);
 for (const [point, direction] of [['x', 'dx'], ['y', 'dy'], ['z', 'dz']]) {
   assert.ok(Math.abs(hit[point] - (shot[point] + shot[direction] * shot.distance)) < 1e-6);
   assert.equal(hit[direction], shot[direction]);
 }
 assert.ok(Math.abs(hit.z + 7.5) < 1e-5);
 assert.ok(Math.abs(Math.hypot(hit.nx, hit.ny, hit.nz) - 1) < 1e-5);
 sim.dispose();
 const obstacle = { id: 'near', kind: 'cover', x: 0.17, y: 1.48, z: -0.35, width: 0.16, height: 0.14, depth: 0.12 };
 const blocked = await createFpsSimulation(arena([obstacle]));
 advance(blocked, 0.2);
 const stopped = blocked.step({ fireHeld: true, aimHeld: true });
 assert.equal(stopped.events.some(event => event.type === 'hit'), false);
 const obstruction = stopped.events.find(event => event.type === 'shot');
 assert.equal(obstruction.blockedByMuzzle, true);
 assert.equal(obstruction.contact.kind, 'surface');
 assert.equal(obstruction.contact.solidId, 'near');
 assert.equal(obstruction.contact.solidKind, 'cover');
 const impact = { x: obstruction.x + obstruction.dx * obstruction.distance, y: obstruction.y + obstruction.dy * obstruction.distance, z: obstruction.z + obstruction.dz * obstruction.distance };
 assert.ok(obstruction.dx > 0.3);
 assert.ok(impact.x >= 0.09 && impact.x <= 0.25);
 assert.ok(impact.y >= 1.40999 && impact.y <= 1.55001);
 assert.ok(impact.z >= -0.41001 && impact.z <= -0.28999);
 blocked.dispose();
});

test('resolved shot contacts preserve misses, exact arena surfaces and player victim identity', async () => {
 for (const covered of [false, true]) {
   const solid = { id: 'actual-wall', kind: 'wall', x: 0, y: 1.5, z: -4, width: 3, height: 3, depth: .5 };
   const sim = await createFpsSimulation(arena(covered ? [solid] : [], []));
   advance(sim, .2);
   const state = sim.step({ fireHeld: true, aimHeld: true }), shot = state.events.find(event => event.type === 'shot');
   assert.equal(state.stats.hits, 0); assert.equal(state.rifle.magazine, 29); assert.equal(shot.blockedByMuzzle, false);
   if (covered) {
     assert.deepEqual(shot.contact, { kind: 'surface', solidId: 'actual-wall', solidKind: 'wall', nx: 0, ny: 0, nz: 1 });
     assert.ok(Math.abs(shot.z + shot.dz * shot.distance + 3.75) < 1e-6);
   } else { assert.deepEqual(shot.contact, { kind: 'miss' }); assert.equal(shot.distance, WEAPONS.rifle.range); }
   sim.dispose();
 }
 const world = await createFpsWorld(arena([], [])); world.addPlayer('shooter'); world.addPlayer('victim', { x: 0, y: 0, z: -3 });
 for (let i = 0; i < 30; i++) world.step();
 const events = world.step({ shooter: { fireHeld: true, aimHeld: true } }).events;
 const shot = events.find(event => event.type === 'shot'), hit = events.find(event => event.type === 'hit');
 assert.equal(shot.contact.kind, 'victim'); assert.equal(shot.contact.targetType, 'player'); assert.equal(shot.contact.targetId, 'victim'); assert.equal(hit.damage, 25);
 world.dispose();
});

test('a shotgun retains all eight mixed contacts and its blocked branch remains one resolved ray', async () => {
 const wall = { id: 'left-cover', kind: 'cover', x: -.4, y: 1.5, z: -2, width: .7, height: 3, depth: .1 };
 const tinyTarget = { ...target, z: -3, y: 1.64, width: .12, height: .12, depth: .1, maxHp: 500 };
 const sim = await createFpsSimulation(arena([wall], [tinyTarget])); equip(sim, 'shotgun');
 const state = sim.step({ fireHeld: true, aimHeld: true }), shot = state.events.find(event => event.type === 'shot');
 assert.equal(shot.rays.length, 8); assert.deepEqual(new Set(shot.rays.map(ray => ray.contact.kind)), new Set(['miss', 'surface', 'victim']));
 const pellets = shot.rays.filter(ray => ray.contact.kind === 'victim').length;
 const hit = state.events.find(event => event.type === 'hit'); assert.equal(hit.damage, pellets * 15); assert.equal(hit.pelletCount, pellets);
 assert.ok(shot.rays.filter(ray => ray.contact.kind === 'surface').every(ray => ray.contact.solidId === 'left-cover' && ray.contact.solidKind === 'cover'));
 sim.dispose();
 const blocked = await createFpsSimulation(arena([{ id: 'post', kind: 'wall', x: .17, y: 1.48, z: -.35, width: .16, height: .14, depth: .12 }])); equip(blocked, 'shotgun');
 const blockedState = blocked.step({ fireHeld: true, aimHeld: true }), stopped = blockedState.events.find(event => event.type === 'shot');
 assert.equal(stopped.blockedByMuzzle, true); assert.equal(stopped.rays, undefined); assert.equal(stopped.contact.kind, 'surface'); assert.equal(stopped.contact.solidId, 'post');
 assert.equal(blockedState.stats.hits, 0); assert.equal(blockedState.rifle.magazine, 7); blocked.dispose();
});

const attackEvents = (sim, weaponId, input = {}) => {
 const events = [...sim.step({ fireHeld: true, aimHeld: true, ...input }).events];
 if (WEAPONS[weaponId].attackType === 'melee') {
   for (let i = 0; i < Math.ceil(WEAPONS[weaponId].windupSeconds / FIXED_DT); i++) events.push(...sim.step(input).events);
 }
 return events;
};

test('every new attack respects reach and cover, and firearm or flame muzzle obstructions block damage', async () => {
 for (const weaponId of ['sniper', 'shotgun', 'whip', 'bat', 'flamethrower']) {
   const rules = WEAPONS[weaponId];
   for (const condition of ['visible', 'distant', 'cover', 'muzzle']) {
     const distance = condition === 'distant' ? rules.range + 2 : Math.min(3, rules.range - 0.4);
     const obstacles = condition === 'cover' ? [{ x: 0, y: 1.5, z: -distance / 2, width: 5, height: 3, depth: 0.15 }]
       : condition === 'muzzle' ? [{ x: 0.17, y: 1.48, z: -0.35, width: 0.16, height: 0.14, depth: 0.12 }] : [];
     const sim = await createFpsSimulation(arena(obstacles, [{ ...target, z: -distance, maxHp: 500 }]));
     equip(sim, weaponId);
     const events = attackEvents(sim, weaponId);
     const hits = events.filter(event => event.type === 'hit');
     assert.equal(hits.length > 0, condition === 'visible' || condition === 'muzzle' && rules.attackType === 'melee', `${weaponId} ${condition}`);
     assert.equal(events.filter(event => event.type === 'shot').length, 1);
     if (condition === 'visible') {
       assert.equal(hits[0].attackId, 1);
       assert.equal(hits[0].attackType, rules.attackType);
       assert.ok(Math.abs(Math.hypot(hits[0].nx, hits[0].ny, hits[0].nz) - 1) < 1e-5);
       for (const key of ['x', 'y', 'z', 'dx', 'dy', 'dz', 'distance']) assert.ok(Number.isFinite(hits[0][key]));
     }
     if (rules.ammoMode === 'none') assert.equal(sim.snapshot().rifle.magazine, null);
     else assert.equal(sim.snapshot().rifle.magazine, rules.magazineSize - 1);
     sim.dispose();
   }
 }
});

test('sniper is a one-hit scoped ray with a full semi-automatic recovery and matching reload', async () => {
 const sim = await createFpsSimulation(arena());
 equip(sim, 'sniper');
 const shot = sim.step({ fireHeld: true, aimHeld: true });
 assert.equal(shot.targets[0].hp, 0);
 assert.equal(shot.rifle.magazine, 2);
 assert.equal(shot.events.find(event => event.type === 'hit').damage, 100);
 advance(sim, 1.3, { fireHeld: true, aimHeld: true });
 assert.equal(sim.snapshot().stats.shots, 1);
 sim.step({ fireHeld: false });
 assert.equal(sim.step({ fireHeld: true, aimHeld: true }).stats.shots, 2);
 sim.step({ reloadPressed: true });
 advance(sim, 2.6 - FIXED_DT);
 assert.equal(sim.snapshot().rifle.phase, 'reloading');
 assert.equal(sim.step().rifle.magazine, 3);
 assert.equal(sim.snapshot().rifle.reserve, 23);
 sim.dispose();
});

test('shotgun aggregates all eight pellets before disabling a killed target and applies range falloff', async () => {
 for (const distance of [3, 18]) {
   const sim = await createFpsSimulation(arena([], [{ ...target, z: -distance, width: 8, height: 5, maxHp: distance === 3 ? 100 : 500 }]));
   equip(sim, 'shotgun');
   const state = sim.step({ fireHeld: true, aimHeld: true });
   const shots = state.events.filter(event => event.type === 'shot');
   const hits = state.events.filter(event => event.type === 'hit');
   assert.equal(shots.length, 1);
   assert.equal(shots[0].rays.length, 8);
   assert.equal(hits.length, 1);
   assert.equal(hits[0].pelletCount, 8);
   assert.equal(state.rifle.magazine, 7);
   assert.equal(state.stats.hits, 1);
   if (distance === 3) {
     assert.equal(hits[0].damage, 120);
     assert.equal(hits[0].killed, true);
     assert.equal(state.stats.kills, 1);
   } else assert.ok(hits[0].damage > 42 && hits[0].damage < 48);
   advance(sim, 1.1, { fireHeld: true });
   assert.equal(sim.snapshot().stats.shots, 1);
   sim.dispose();
 }
});

test('shotgun pellets stop at separate cover while one activation can damage two visible victims', async () => {
 const targets = [{ ...target, id: 'left', x: -0.26, z: -3, width: 0.5, maxHp: 500 }, { ...target, id: 'right', x: 0.26, z: -3, width: 0.5, maxHp: 500 }];
 for (const covered of [false, true]) {
   const sim = await createFpsSimulation(arena(covered ? [{ x: -0.35, y: 1.5, z: -2, width: 0.7, height: 3, depth: 0.1 }] : [], targets));
   equip(sim, 'shotgun');
   const state = sim.step({ fireHeld: true, aimHeld: true });
   const hits = state.events.filter(event => event.type === 'hit');
   assert.equal(hits.length, covered ? 1 : 2);
   assert.equal(new Set(hits.map(hit => hit.targetId)).size, hits.length);
   assert.equal(state.stats.hits, 1);
   if (covered) assert.equal(state.targets.find(target => target.id === 'left').hp, 500);
   sim.dispose();
 }
});

test('melee contact waits for windup, resolves once without input and locks selection for the full swing', async () => {
 for (const weaponId of ['whip', 'bat']) {
   const rules = WEAPONS[weaponId];
   const world = await createFpsWorld(arena([], [{ ...target, z: -1.8, maxHp: 500 }]));
   world.addPlayer('a');
   world.step({ a: { weaponId } });
   for (let i = 0; i < 120; i++) world.step();
   const started = world.step({ a: { fireHeld: true, reloadPressed: true } });
   assert.equal(started.events.some(event => event.type === 'hit'), false);
   assert.equal(world.player('a').rifle.phase, 'attacking');
   assert.equal(world.player('a').rifle.attackProgress, 0);
   const contacts = [];
   const windup = Math.ceil(rules.windupSeconds / FIXED_DT - 1e-9);
   for (let i = 1; i < windup; i++) assert.equal(world.step().events.some(event => event.type === 'hit'), false);
   contacts.push(...world.step().events.filter(event => event.type === 'hit'));
   assert.equal(contacts.length, 1);
   assert.equal(contacts[0].attackId, 1);
   assert.equal(world.checkpoint('a').arsenal.pendingAttack.contactResolved, true);
   assert.equal(world.player('a').rifle.magazine, null);
   assert.equal(world.player('a').rifle.reserve, null);
   assert.equal(world.player('a').inventory[weaponId].reload, 0);
   let previous = world.player('a').rifle.attackProgress;
   for (let i = windup + 1; i < Math.round(rules.attackSeconds / FIXED_DT); i++) {
     const state = world.step({ a: { weaponId: 'rifle', fireHeld: true, reloadPressed: true } });
     assert.equal(world.player('a').weaponId, weaponId);
     assert.equal(world.player('a').rifle.phase, 'attacking');
     assert.ok(world.player('a').rifle.attackProgress > previous);
     previous = world.player('a').rifle.attackProgress;
     assert.equal(state.events.some(event => ['hit', 'empty', 'reload-start'].includes(event.type)), false);
   }
   world.step({ a: { weaponId: 'rifle' } });
   assert.equal(world.player('a').weaponId, weaponId);
   assert.equal(world.player('a').rifle.phase, 'switching');
   assert.equal(world.checkpoint('a').arsenal.pendingAttack, null);
   for (let i = 0; i < 60; i++) world.step();
   assert.equal(world.player('a').weaponId, 'rifle');
   assert.equal(world.player('a').rifle.phase, 'ready');
   world.dispose();
 }
});

test('melee measures box surfaces, narrow and wide arcs, and only the nearest visible victim', async () => {
 for (const weaponId of ['whip', 'bat']) {
   const rules = WEAPONS[weaponId];
   const surface = await createFpsSimulation(arena([], [{ ...target, z: -(rules.range + 0.4), maxHp: 500 }]));
   equip(surface, weaponId);
   assert.equal(attackEvents(surface, weaponId).filter(event => event.type === 'hit').length, 1);
   surface.dispose();
   for (const angle of [30, 85]) {
     const radians = angle * Math.PI / 180;
     const sim = await createFpsSimulation(arena([], [{ ...target, x: Math.sin(radians) * 1.8, z: -Math.cos(radians) * 1.8, width: 0.1, depth: 0.1, maxHp: 500 }]));
     equip(sim, weaponId);
     assert.equal(attackEvents(sim, weaponId).some(event => event.type === 'hit'), weaponId === 'bat' && angle === 30, `${weaponId} angle ${angle}`);
     sim.dispose();
   }
 }
 const sim = await createFpsSimulation(arena([], [{ ...target, id: 'far', z: -3 }, { ...target, id: 'near', z: -1.8 }]));
 equip(sim, 'whip');
 assert.deepEqual(attackEvents(sim, 'whip').filter(event => event.type === 'hit').map(event => event.targetId), ['near']);
 sim.dispose();
});

test('bat rejects the 79th-tick repeat and accepts the 80th-tick repeat after its 1.2 speed increase', async () => {
 for(const ticks of [79,80]) {
   const sim=await createFpsSimulation(arena([],[]));
   equip(sim,'bat');
   sim.step({fireHeld:true});
   for(let tick=1;tick<ticks;tick++)sim.step({fireHeld:false});
   const state=sim.step({fireHeld:true});
   assert.equal(state.stats.shots,ticks===80?2:1);
   assert.equal(state.rifle.phase,'attacking');
   if(ticks===80)assert.equal(state.rifle.attackProgress,0);
   sim.dispose();
 }
});

test('melee uses the moved and crouched capsule at contact and death cancels pending contact', async () => {
 const world = await createFpsWorld(arena([], []));
 world.addPlayer('a');
 world.addPlayer('b', { x: 0, y: 0, z: -2.55, yaw: 0 });
 world.step({ a: { weaponId: 'bat' } });
 for (let i = 0; i < 120; i++) world.step();
 world.step({ a: { fireHeld: true } });
 for (let i = 1; i < Math.ceil(WEAPONS.bat.windupSeconds / FIXED_DT - 1e-9); i++) assert.equal(world.step().events.some(event => event.type === 'hit'), false);
 assert.ok(world.step({ b: { moveZ: -1 } }).events.some(event => event.type === 'hit' && event.targetId === 'b'));
 world.resetPlayer('a');
 world.resetPlayer('b', { x: 0, y: 0, z: -1.8, yaw: 0 });
 for (let i = 0; i < 30; i++) world.step({ b: { crouchHeld: true } });
 world.step({ a: { fireHeld: true, pitch: -0.3 }, b: { crouchHeld: true } });
 let hit;
 for (let i = 0; i < 24; i++) hit ||= world.step({ b: { crouchHeld: true } }).events.find(event => event.type === 'hit');
 assert.equal(hit.targetId, 'b');
 assert.ok(hit.y <= 1.18);
 world.resetPlayer('a');
 world.step({ a: { fireHeld: true } });
 world.setAlive('a', false);
 assert.equal(world.checkpoint('a').arsenal.pendingAttack, null);
 for (let i = 0; i < 120; i++) assert.equal(world.step().events.some(event => event.type === 'hit'), false);
 world.dispose();
});

test('melee checkpoint round trips keep progress and movement replay cannot advance any combat state', async () => {
 const world = await createFpsWorld(arena([], [{ ...target, z: -1.8 }]));
 world.addPlayer('a');
 world.step({ a: { weaponId: 'whip' } });
 for (let i = 0; i < 100; i++) world.step();
 world.step({ a: { fireHeld: true } });
 for (let i = 0; i < 5; i++) world.step();
 const saved = JSON.parse(JSON.stringify(world.checkpoint('a')));
 const hp = world.snapshot().targets[0].hp;
 for (let i = 0; i < 180; i++) {
   const state = world.step({ a: { moveX: 1, weaponId: 'flamethrower', fireHeld: true, reloadPressed: true } }, { weapons: false });
   assert.equal(state.events.some(event => ['shot', 'hit', 'weapon-equipped', 'empty', 'reload-start', 'reload-end'].includes(event.type)), false);
 }
 assert.deepEqual(world.checkpoint('a').arsenal, saved.arsenal);
 assert.deepEqual(world.checkpoint('a').stats, saved.stats);
 assert.equal(world.snapshot().targets[0].hp, hp);
 world.restore('a', saved);
 assert.deepEqual(world.checkpoint('a'), saved);
 saved.arsenal.pendingAttack.remaining = 999;
 assert.notEqual(world.checkpoint('a').arsenal.pendingAttack.remaining, 999);
 const hits = [];
 for (let i = 0; i < 10; i++) hits.push(...world.step().events.filter(event => event.type === 'hit'));
 assert.equal(hits.length, 1);
 const contacted = JSON.parse(JSON.stringify(world.checkpoint('a')));
 assert.equal(contacted.arsenal.pendingAttack.contactResolved, true);
 world.restore('a', contacted);
 assert.deepEqual(world.checkpoint('a'), contacted);
 for (let i = 0; i < 100; i++) assert.equal(world.step().events.some(event => event.type === 'hit'), false);
 assert.equal(world.player('a').rifle.phase, 'ready');
 world.dispose();
});

test('old three-weapon checkpoints default new entries and reset refills all profiles', async () => {
 const sim = await createFpsSimulation(arena([], []));
 const old = JSON.parse(JSON.stringify(sim.checkpoint()));
 delete old.arsenal.pendingAttack;
 for (const id of ['sniper', 'shotgun', 'whip', 'bat', 'flamethrower']) delete old.arsenal.inventory[id];
 sim.restore(old);
 assert.equal(sim.checkpoint().arsenal.pendingAttack, null);
 for (const id of WEAPON_IDS) assert.deepEqual(sim.snapshot().inventory[id], { magazine: WEAPONS[id].magazineSize, reserve: WEAPONS[id].reserve, reload: 0, emptyCooldown: 0 });
 equip(sim, 'flamethrower');
 advance(sim, 0.3, { fireHeld: true });
 sim.reset();
 assert.equal(sim.snapshot().weaponId, 'rifle');
 assert.equal(sim.snapshot().inventory.flamethrower.magazine, 100);
 assert.equal(sim.snapshot().inventory.bat.magazine, null);
 sim.dispose();
});

test('flame pulses share the fuel clock, stop on release and reload, and cannot accelerate by tapping', async () => {
 const sim = await createFpsSimulation(arena([], [{ ...target, z: -3, maxHp: 500 }]));
 equip(sim, 'flamethrower');
 const events = [];
 for (let i = 0; i < 120; i++) events.push(...sim.step({ fireHeld: true }).events);
 assert.equal(events.filter(event => event.type === 'shot').length, 10);
 assert.equal(events.filter(event => event.type === 'hit' && event.damageKind !== 'burn').length, 10);
 assert.equal(events.filter(event => event.damageKind === 'burn').length, 1);
 assert.equal(sim.snapshot().rifle.magazine, 90);
 assert.ok(Math.abs(sim.snapshot().targets[0].hp - 436) < 1e-8);
 advance(sim, 0.2, { fireHeld: false });
 assert.equal(sim.snapshot().rifle.magazine, 90);
 let taps = 0;
 for (let i = 0; i < 120; i++) taps += sim.step({ fireHeld: i % 2 === 0 }).events.filter(event => event.type === 'shot').length;
 assert.equal(taps, 10);
 sim.step({ reloadPressed: true });
 advance(sim, 2.9, { fireHeld: true });
 assert.equal(sim.snapshot().rifle.magazine, 80);
 assert.equal(sim.snapshot().rifle.phase, 'reloading');
 advance(sim, 0.1);
 assert.equal(sim.snapshot().rifle.magazine, 100);
 assert.equal(sim.snapshot().rifle.reserve, 280);
 sim.dispose();
});

test('flame cone rejects angle edges, clips the visual at cover, and caps victims without inflating accuracy', async () => {
 const specs = [
   { ...target, id: 'visible', x: 0.3, z: -3, width: 0.2, depth: 0.2, maxHp: 500 },
   { ...target, id: 'outside', x: 1.7, z: -3, width: 0.2, depth: 0.2, maxHp: 500 },
   { ...target, id: 'blocked', x: -0.3, z: -3, width: 0.2, depth: 0.2, maxHp: 500 },
 ];
 const sim = await createFpsSimulation(arena([{ x: -0.44, y: 1.5, z: -2, width: 0.9, height: 3, depth: 0.2 }], specs));
 equip(sim, 'flamethrower');
 const state = sim.step({ fireHeld: true });
 assert.deepEqual(state.events.filter(event => event.type === 'hit').map(event => event.targetId), ['visible']);
 assert.ok(state.events.find(event => event.type === 'shot').distance <= 2);
 sim.dispose();
 const crowded = await createFpsSimulation(arena([], Array.from({ length: 6 }, (_, i) => ({ ...target, id: `victim-${i}`, x: (i - 2.5) * 0.1, z: -3, maxHp: 500 }))));
 equip(crowded, 'flamethrower');
 const pulse = crowded.step({ fireHeld: true });
 assert.equal(pulse.events.filter(event => event.type === 'hit').length, 4);
 assert.equal(pulse.stats.shots, 1);
 assert.equal(pulse.stats.hits, 1);
 crowded.dispose();
});

test('fuel exhaustion emits no further attack and a refill follows the three-second reload', async () => {
 const sim = await createFpsSimulation(arena([], []));
 equip(sim, 'flamethrower');
 advance(sim, 10, { fireHeld: true });
 assert.equal(sim.snapshot().stats.shots, 100);
 assert.equal(sim.snapshot().rifle.magazine, 0);
 const empty = sim.step({ fireHeld: true });
 assert.equal(empty.events.some(event => event.type === 'empty'), true);
 advance(sim, 0.2, { fireHeld: true });
 assert.equal(sim.snapshot().stats.shots, 100);
 sim.step({ reloadPressed: true });
 advance(sim, 3);
 assert.equal(sim.snapshot().rifle.magazine, 100);
 assert.equal(sim.snapshot().rifle.reserve, 200);
 sim.dispose();
});

test('a right-side muzzle post does not block a visible left bat arc but a wall on its path does', async () => {
 const post = { x: 0.17, y: 1.48, z: -0.35, width: 0.16, height: 0.14, depth: 0.12 };
 const victim = { ...target, x: -1, y: 1.55, z: -1.2, width: 0.2, height: 0.2, depth: 0.2 };
 for (const wall of [false, true]) {
   const sim = await createFpsSimulation(arena([post, ...(wall ? [{ x: -0.5, y: 1.55, z: -0.6, width: 0.6, height: 1, depth: 0.3 }] : [])], [victim]));
   equip(sim, 'bat');
   assert.equal(attackEvents(sim, 'bat').some(event => event.type === 'hit'), !wall);
   sim.dispose();
 }
});
