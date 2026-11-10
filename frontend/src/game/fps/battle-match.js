import { createFpsWorld, FIXED_DT } from './core.js';
import { compactQueuedInputs } from './duel.js';
import { BATTLE_WEAPON_IDS, getWeapon } from './weapons.js';
import { BATTLE_COVER_COUNT, BATTLE_COVER_COOLDOWN } from './battle-cover.js';
import playerRules from '../../../../shared/battle-player-rules.json' with {type:'json'};
import {createBattleLootLayout,battleLootGraph} from './battle-loot-layout.js';
import {battlePickupTarget} from './battle-play-state.js';

const ticks = seconds => Math.ceil(seconds / FIXED_DT);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const eyes = pose => ({ ...pose, y: pose.y + 1 });

export async function createFpsBattle({ code, arena, roster, gameMode, zones, difficulty = 'normal', random = Math.random, loadingId = null }) {
  const seats = new Map();
  const allied = (a, b) => gameMode === 'team' && seats.get(a).team === seats.get(b).team;
  const world = await createFpsWorld({ ...arena, targets: [] }, { canDamagePlayer: (a, b) => !allied(a, b) });
  const loot = new Map(), events = [];
  const clockScale = roster.length === 4 ? .75 : 1;
  const profile = playerRules.difficulty[difficulty] || playerRules.difficulty.normal;
  const duration = zones.at(-1).end * clockScale;
  const mapScale = Math.max(1, ...arena.spawns.map(p => (Math.hypot(p.x, p.z) + 5) / zones[0].from));
  let tick = 0, played = 0, elapsed = 0, serial = 0, eventId = 0, offerSerial=0;
  let phase = loadingId ? 'loading' : 'playing', assembling = true, endReason = null, winnerId = null, winnerTeam = null, countdownTicks = ticks(3);
  const loaded = new Set();
  const humans = () => [...seats.values()].filter(p => !p.bot);
  function ready(id, attempt) {
    const p=seats.get(id);
    if(!loadingId||attempt!==loadingId||phase!=='loading'||!p?.connected||p.bot||p.left)return false;
    loaded.add(id);return true;
  }
  let center = world.lootGround(0,0) || arena.spawn || arena.spawns[0];
  const circles = zones.map(rule => {
    const start = center, angle = random() * 2 * Math.PI;
    const shift = (rule.from - rule.to) * mapScale * random() * .45;
    const next = { x: start.x + Math.cos(angle) * shift, z: start.z + Math.sin(angle) * shift };
    if (world.lootGround(next.x, next.z)) center = next;
    return { ...rule, startCenter: start, endCenter: center };
  });
  function zoneAt() {
    const time = elapsed / clockScale;
    const c = circles.find(row => row.end >= time) || circles.at(-1);
    const t = Math.min(1, Math.max(0, (time - c.start) / (c.end - c.start)));
    return { x: c.startCenter.x + t * (c.endCenter.x - c.startCenter.x), z: c.startCenter.z + t * (c.endCenter.z - c.startCenter.z),
      radius: (c.from + t * (c.to - c.from)) * mapScale, damage: c.damage };
  }
  function emit(event) {
    events.push({ ...event, epoch: 1, tick, eventId: ++eventId });
    if (events.length > 128) events.shift();
  }
  function place(type, point, weaponId, ammo) {
    const item = { id: ++serial, type, ...point, weaponId, ammo };
    loot.set(item.id, item);
  }
  for (const [i, member] of roster.entries()) {
    const spawn = arena.spawns[Math.floor(i * arena.spawns.length / roster.length)];
    world.addPlayer(member.id, spawn);world.setBattleSlot(member.id,0,null);
    seats.set(member.id, { ...member, hp: 100, kills: 0, damage: 0, placement: 0, survived: 0, left: false,
      connected: member.bot, awaySince: 0, queue: [], ack: -1, acceptedSeq: -1,
      heals: 0, healEnd: 0, wallKits: BATTLE_COVER_COUNT, wallReadyAt: 0, weaponIds: [], engaged: false, botInput: {} });
    if(!arena.bounds){
      const point = world.lootGround(spawn.x - Math.sin(spawn.yaw) * 1.5, spawn.z - Math.cos(spawn.yaw) * 1.5) || spawn;
      place('gun', point, ['rifle','smg','shotgun','pistol'][i % 4]);
      place('heal', world.lootGround(spawn.x + 1, spawn.z) || spawn);
    }
  }
  function randomGround(radius) {
    for (let i = 0; i < 50; i++) {
      const x = (random() * 2 - 1) * radius, z = (random() * 2 - 1) * radius;
      const point = world.lootGround(x,z);
      if (point) return point;
    }
    return arena.spawns[serial % arena.spawns.length];
  }
  if(arena.bounds){
    try{for(const item of createBattleLootLayout(arena,world,roster.map((_,i)=>arena.spawns[Math.floor(i*arena.spawns.length/roster.length)]),random))place(item.type,item,item.weaponId);}
    catch(error){world.dispose();throw error;}
  }else{
    for (const id of BATTLE_WEAPON_IDS) place('gun', randomGround(120), id);
    for (let i = 0; i < 24; i++) place('heal', randomGround(110));
  }

  const reachable=(p,item)=>!!item&&distance(world.feet(p.id),item)<=2.6&&world.visibleFrom(p.id,{...item,y:item.y+.4});
  function offerValid(p){
    const offer=p.pickupOffer;
    return !!offer&&p.connected&&!p.left&&p.hp>0&&phase==='playing'&&!assembling&&reachable(p,loot.get(offer.itemId))&&
      world.player(p.id).weaponSlots[offer.slot]===offer.old&&world.player(p.id).selectedSlot===offer.selectedSlot&&world.player(p.id).weaponId===offer.equipped;
  }

  const walls = [];
  function action(id, {kind, id: itemId, aim, slot}) {
    const p = seats.get(id);
    if (!p || phase !== 'playing' || assembling || !p.connected) return false;
    if (kind === 'observe') {
      const target = observerOptions(p).find(other => other.id === itemId);
      if (p.hp > 0 || !target) return false;
      p.observing = target.id;
      return true;
    }
    if (p.hp <= 0) return false;
    if(kind==='cancelPickup'){if(p.pickupOffer?.id===itemId)p.pickupOffer=null;return true;}
    if(kind==='confirmPickup'){
      const offer=p.pickupOffer;if(offer?.id!==itemId)return false;
      const valid=offerValid(p);p.pickupOffer=null;
      if(!valid)return false;
      return takeGun(p,loot.get(offer.itemId),offer.slot);
    }
    if (kind === 'placeWall') {
      if (world.player(id).selectedSlot!==3 || !p.wallKits || played < p.wallReadyAt || !aim) return false;
      const wall = world.coverPlacement(id, aim.yaw, aim.pitch, aim);
      if (!wall || !(distance(wall, aim) < .025) || walls.some(other =>
        Math.abs(other.x-wall.x) < (other.width+wall.width)/2 &&
        Math.abs(other.z-wall.z) < (other.depth+wall.depth)/2 &&
        Math.abs(other.y-wall.y) < wall.height)) return false;
      wall.id = 'kit-wall-' + (walls.length + 1);
      world.addCoverWall(wall);
      walls.push(wall);
      p.wallKits--;
      p.wallReadyAt = played + ticks(BATTLE_COVER_COOLDOWN);
      return true;
    }
    if (kind === 'drop') {
      p.pickupOffer=null;
      const actor=world.player(id),entry=actor.slotAmmo[actor.selectedSlot];
      if(!entry)return false;
      place('gun',world.feet(id),entry.id,{magazine:entry.magazine,reserve:entry.reserve});
      world.setBattleSlot(id,actor.selectedSlot,null);p.weaponIds=world.player(id).weaponSlots.filter(Boolean);
      return true;
    }
    if (kind === 'heal') {
      if (!p.heals || p.healEnd || p.hp >= 100) return false;
      p.healEnd = played + ticks(3);
      return true;
    }
    const item = loot.get(itemId);
    if (kind !== 'pickup' || !reachable(p,item)) return false;
    p.pickupOffer=null;
    if (item.type === 'heal') {
      if (p.heals >= 2) return false;
      p.heals++;
    } else if (item.type === 'ammo') {
      return false;
    } else {
      if(Number.isInteger(slot)&&slot>=0&&slot<=3)world.selectBattleSlot(id,slot);
      const actor=world.player(id),{slot:target,message}=battlePickupTarget(actor.weaponSlots,actor.selectedSlot,item.weaponId),old=actor.weaponSlots[target];
      if(message){emit({type:'pickup-denied',actorId:id,message});return true;}
      if(old){p.pickupOffer={id:++offerSerial,itemId:item.id,slot:target,old,equipped:actor.weaponId,selectedSlot:actor.selectedSlot};return true;}
      return takeGun(p,item,target);
    }
    loot.delete(itemId);
    return true;
  }

  function takeGun(p,item,slot){
    const old=world.player(p.id).slotAmmo[slot];
    if(old)place('gun',world.feet(p.id),old.id,{magazine:old.magazine,reserve:old.reserve});
    world.setBattleSlot(p.id,slot,item.weaponId,item.ammo);
    p.weaponIds=world.player(p.id).weaponSlots.filter(Boolean);p.kitHeld=false;
    p.engaged=true;p.pickupOffer=null;loot.delete(item.id);
    emit({type:'weapon-equipped',actorId:p.id,weaponId:item.weaponId,weaponSlot:slot});return true;
  }

  function eliminate(p, cause, attacker) {
    p.hp = 0; p.healEnd = 0; p.survived = elapsed; p.queue = [];p.pickupOffer=null;
    const spot = world.feet(p.id), actor = world.player(p.id);
    for (const entry of actor.slotAmmo.filter(Boolean)) {
      place('gun',spot,entry.id,{magazine:entry.magazine,reserve:entry.reserve});
    }
    for (let i = 0; i < p.heals; i++) place('heal', spot);
    p.wallKits = 0;
    p.weaponIds = []; p.heals = 0;
    world.setAlive(p.id, false);
    if (attacker) attacker.kills++;
    emit({ type: 'death', actorId: attacker?.id, targetId: p.id, lifeId: 1, cause });
  }
  function settle() {
    const all = [...seats.values()], alive = all.filter(p => p.hp > 0);
    const teams = new Set(alive.map(p => p.team));
    for (const p of all) if (p.hp <= 0 && !p.placement) p.placement = gameMode === 'team' ? 2 : alive.length + 1;
    if (all.every(p => p.bot || p.left)) endReason = 'all_left';
    else if (gameMode === 'team' ? teams.size <= 1 : alive.length <= 1) endReason = 'last_standing';
    else if (elapsed >= duration) endReason = 'time_limit';
    if (!endReason) return;
    if (endReason !== 'all_left' && gameMode === 'team') {
      const scores = new Map();
      for (const p of alive) scores.set(p.team, (scores.get(p.team) || 0) + 1000 + p.hp);
      const best = Math.max(...scores.values());
      const winners = [...scores.keys()].filter(team => scores.get(team) === best);
      winnerTeam = winners.length === 1 ? winners[0] : null;
      for (const p of all) p.placement = winners.includes(p.team) ? 1 : 2;
    } else if (endReason !== 'all_left') {
      for (const p of alive) p.placement = 1;
      if (alive.length === 1) winnerId = alive[0].id;
    }
    for (const p of alive) p.survived = elapsed;
    world.stopBeams(); world.cancelPreparedAttacks(); world.clearProjectiles(); world.clearBurns();
    phase = 'finished';
    emit({ type: 'finished', winnerId, winnerTeam, reason: endReason });
  }
  function leaveMany(ids) {
    if(loadingId&&['loading','countdown'].includes(phase)&&ids.some(id=>seats.has(id))){phase='cancelled';return true;}
    if (phase !== 'playing') return false;
    for (const id of ids) {
      const p = seats.get(id);
      if (!p || p.left) continue;
      p.left = true; p.connected = false;
      if (p.hp > 0) eliminate(p, 'leave');
    }
    settle();
    return true;
  }
  function setConnected(id, connected) {
    const p = seats.get(id);
    if (!p || p.left || p.bot) return false;
    if (p.connected !== connected) {
      if(loadingId&&['loading','countdown'].includes(phase)&&!connected){phase='cancelled';loaded.delete(id);}
      p.connected = connected; p.awaySince = tick; p.queue = []; p.healEnd = 0;
      if (!connected) { p.pickupOffer=null;world.stopBeams(id); world.cancelPreparedAttacks(id); }
    }
    return true;
  }
  function submitInput(id, frame) {
    const p = seats.get(id);
    if (!p?.connected || p.hp <= 0 || assembling || phase !== 'playing' || frame.epoch !== 1 || frame.lifeId !== 1 ||
      !Number.isSafeInteger(frame.seq) || frame.seq <= p.acceptedSeq || p.queue.length >= 240) return false;
    p.queue.push(frame); p.acceptedSeq = frame.seq;
    return true;
  }
  function think(p, zone) {
    const point = world.feet(p.id);
    if (p.healEnd) return {};
    const nearbyKit = [...loot.values()].find(item => item.type === 'heal' && distance(item,point) < 2.6);
    if (nearbyKit && p.heals < 2) action(p.id,{kind:'pickup',id:nearbyKit.id});
    if (p.hp < 65 && action(p.id,{kind:'heal'})) return {};
    if (!p.weaponIds.length) {
      const nearest = [...loot.values()].filter(item => item.type === 'gun').sort((a,b) => distance(a,point)-distance(b,point))[0];
      if (nearest && !action(p.id,{kind:'pickup',id:nearest.id})) return walk(p,point,nearest);
    }
    const outside = Math.hypot(point.x-zone.x,point.z-zone.z) > zone.radius * .85;
    const enemies = [...seats.values()].filter(e => e !== p && e.hp > 0 && !allied(e.id,p.id))
      .map(e => ({id:e.id,...world.feet(e.id)})).sort((a,b) => distance(a,point)-distance(b,point));
    const target = enemies.find(e => distance(e,point)<65 && world.visibleFrom(p.id,eyes(e)));
    if (target?.id !== p.targetId) {
      p.targetId = target?.id;
      p.acquired = played;
    }
    if (outside) return walk(p,point,zone);
    if (!target) {
      if (!p.goal || Math.hypot(point.x-p.goal.x,point.z-p.goal.z)<4 || played>=p.goalUntil) {
        const angle=random()*2*Math.PI, radius=random()*zone.radius*.55;
        p.goal=world.lootGround(zone.x+Math.cos(angle)*radius,zone.z+Math.sin(angle)*radius) || zone;
        p.goalUntil=played+ticks(8);
      }
      return walk(p,point,p.goal);
    }
    const dist=distance(target,point), actor=world.player(p.id);
    // 상주 에이전트 자리는 그 에이전트의 숙련도(반응 · 조준 오차 · 사격 리듬)로, 연습봇은 방 난이도로 (작업지시 3번 실력 성장)
    const skill=botSkill(p, profile);
    const jitter=skill.aimError * .5 * Math.sin(tick*.08+p.id.charCodeAt(0));
    const ms=(played-p.acquired)*FIXED_DT*1000-skill.reactionMs;
    return {yaw:Math.atan2(point.x-target.x,point.z-target.z)+jitter,pitch:Math.atan2(target.y-point.y-.35,dist),
      moveZ:dist>35?1:0,aimHeld:true,fireHeld:ms>=0&&ms%skill.burstPeriodMs<skill.burstMs,reloadPressed:actor.rifle.magazine===0};
  }
  function walk(p,from,to) {
    const heading=Math.atan2(from.x-to.x,from.z-to.z);
    if (p.lastWalk && played>=p.detourUntil && distance(from,p.lastWalk)<.3) {
      const side=random()<.5?1:-1;
      p.detour=heading+side*Math.PI*.48;
      p.detourUntil=played+ticks(.8+random()*.6);
    }
    p.lastWalk=from;
    p.detourUntil??=0;
    return {yaw:played<p.detourUntil?p.detour:heading,moveZ:1,sprintHeld:true,jumpPressed:played<p.detourUntil};
  }
  function step() {
    tick++;
    if(phase==='loading'){
      if(humans().every(p=>p.connected&&!p.left&&loaded.has(p.id)))phase='countdown';
      return;
    }
    if(phase==='countdown'){
      if(humans().some(p=>!p.connected||p.left)){phase='cancelled';return;}
      if(--countdownTicks>0)return;
      phase='playing';assembling=false;emit({type:'started'});return;
    }
    if(phase==='cancelled')return;
    if (phase === 'finished') return;
    const expired = [...seats.values()].filter(p => !p.bot && !p.left && !p.connected && tick-p.awaySince >= ticks(30));
    if (expired.length) leaveMany(expired.map(p => p.id));
    if (phase === 'finished') return;
    if (assembling) {
      if ([...seats.values()].some(p => !p.bot && !p.left && !p.connected)) return;
      assembling = false; emit({type:'started'});
    }
    elapsed = ++played * FIXED_DT;
    const zone = zoneAt(), inputs = new Map();
    for (const p of seats.values()) {
      if (p.hp <= 0 || !p.connected) continue;
      let input;
      if (p.bot) {
        if (played % 20 === 1) p.botInput = think(p,zone);
        input = { ...p.botInput, fireHeld:p.botInput.fireHeld && played % 20 !== 0 };
      } else {
        if (p.queue.length > 12) {
          const {arsenal} = world.checkpoint(p.id);
          compactQueuedInputs(p.queue,arsenal.activeId,arsenal.triggerDown);
        }
        input = p.queue.shift();
        if (input) p.ack = input.seq;
      }
      if (input) {
        if(p.pickupOffer&&(Number.isInteger(input.weaponSlot)?input.weaponSlot!==p.pickupOffer.selectedSlot:input.weaponId&&input.weaponId!==p.pickupOffer.equipped))p.pickupOffer=null;
        if(p.pickupOffer)input={...input,fireHeld:false,aimHeld:false,reloadPressed:false,fireCancelled:true};
        if (input.fireHeld || Math.hypot(input.moveX||0,input.moveZ||0)>.01) p.healEnd = 0;
        const actor=world.player(p.id);
        const weaponSlot=Number.isInteger(input.weaponSlot)&&input.weaponSlot>=0&&input.weaponSlot<=3?input.weaponSlot:input.kitHeld?3:input.weaponId&&actor.weaponSlots.includes(input.weaponId)?actor.weaponSlots.indexOf(input.weaponId):actor.selectedSlot;
        const isArmed=!!actor.weaponSlots[weaponSlot];
        p.kitHeld=weaponSlot===3;
        inputs.set(p.id,{...input,weaponId:undefined,weaponSlot,fireCancelled:!isArmed||input.fireCancelled,fireHeld:isArmed&&!!input.fireHeld,reloadPressed:isArmed&&!!input.reloadPressed});
      }
      if (p.healEnd && played >= p.healEnd) { p.healEnd=0; p.heals--; p.hp=Math.min(100,p.hp+35); }
    }
    const deaths = new Map();
    for (const event of world.step(inputs,{snapshot:false}).events) {
      if (event.type !== 'hit' || event.targetType !== 'player') { emit(event); continue; }
      const victim = seats.get(event.targetId), attacker = seats.get(event.actorId);
      if (!victim || victim.hp<=0 || allied(attacker.id,victim.id)) continue;
      const damage = Math.min(victim.hp,event.damage);
      victim.hp-=damage; attacker.damage+=damage; victim.healEnd=0;
      emit({...event,hp:victim.hp,killed:victim.hp===0});
      if (victim.hp===0) deaths.set(victim,attacker);
    }
    for (const [victim,attacker] of deaths) eliminate(victim,'combat',attacker);
    for (const p of seats.values()) {
      if (p.hp<=0) continue;
      if(p.pickupOffer&&!offerValid(p))p.pickupOffer=null;
      const pos=world.feet(p.id);
      if (Math.hypot(pos.x-zone.x,pos.z-zone.z)>zone.radius) {
        p.hp=Math.max(0,p.hp-zone.damage*FIXED_DT); p.healEnd=0;
        if (p.hp===0) eliminate(p,'zone');
      }
    }
    if ([150,270].some(at => played === ticks(at*clockScale))) {
      if(arena.bounds){
        const nodes=battleLootGraph(arena,world).nodes.slice().sort((a,b)=>Math.hypot(a.x-zone.x,a.z-zone.z)-Math.hypot(b.x-zone.x,b.z-zone.z));
        for(let i=0;i<7;i++){const point=nodes.find(n=>world.lootPosition(n.x,n.z)&&[...loot.values()].every(p=>distance(p,n)>=2));if(point)place('heal',point);}
      }else{const point=world.lootGround(zone.x,zone.z)||randomGround(10);for(let i=0;i<7;i++)place('heal',point);}
      emit({type:'supply',x:zone.x,y:0,z:zone.z});
    }
    settle();
  }

  function report() {
    return {phase,elapsed,endReason,loadingId,loadedCount:loaded.size,loadingTotal:humans().length,countdown:countdownTicks*FIXED_DT,players:[...seats.values()].map(p => ({id:p.id,hp:p.hp,kills:p.kills,damage:p.damage,
      placement:p.placement,survived:p.hp>0?elapsed:p.survived,left:p.left,engaged:p.engaged}))};
  }
  function observerOptions(viewer) {
    const alive = [...seats.values()].filter(p => p.hp > 0 && !p.left);
    const teammates = alive.filter(p => allied(viewer.id,p.id));
    return teammates.length ? teammates : alive;
  }
  function snapshot(viewerId, state=world.snapshot()) {
    const all=[...seats.values()], viewer=seats.get(viewerId);
    const options=viewer && viewer.hp<=0 ? observerOptions(viewer) : [];
    const observer=options.find(p=>p.id===viewer.observing)||options[0]||viewer;
    const eye=observer && world.feet(observer.id);
    const visible=new Set(all.filter(p=>!viewer || p.id===viewer.id || allied(p.id,viewer.id) || p===observer ||
      (p.hp>0 && world.visibleFrom(observer.id,eyes(world.feet(p.id))))).map(p=>p.id));
    return {mode:'battle',roomCode:code,mapId:arena.id,gameMode,phase,epoch:1,tick,time:elapsed,duration,loadingId,loadedCount:loaded.size,loadingTotal:humans().length,countdown:countdownTicks*FIXED_DT,
      pausedForReconnect:assembling&&phase==='playing',winnerId,winnerTeam,endReason,observerId:observer?.id,zone:zoneAt(),
      walls:[...walls], loot:[...loot.values()].filter(item=>!eye||distance(eye,item)<45).map(({ammo,weaponId,...item})=>viewerId?item:{...item,weaponId}),
      projectiles:state.projectiles.filter(p=>!eye || distance(eye,p.position)<90 && (visible.has(p.actorId)||world.visibleFrom(observer.id,p.position))),
      destruction:state.destruction,rematchVotes:[],events:events.filter(e=>tick-e.tick<=ticks(1) &&
        (!viewer||!e.actorId||visible.has(e.actorId)||e.targetId===viewer.id)),
      players:all.map(p=>{
        const own=!viewer||p.id===viewer.id;
        let actor=visible.has(p.id)?state.players.find(a=>a.id===p.id):null;
        if(actor&&!own){ const {inventory,slotAmmo,...remote}=actor; actor=remote; }
        return { id:p.id,name:p.name,team:p.team,bot:p.bot,connected:p.connected,left:p.left,hp:p.hp,kills:p.kills,damage:p.damage,
          deaths:p.hp<=0?1:0,placement:p.placement,lifeId:1,respawnIn:0,actor,
          ...(actor?{kitHeld:Boolean(p.wallKits && p.kitHeld),armed:actor.armed}:{}),
          ...(own||p===observer?{wallKits:p.wallKits||0,wallCooldown:Math.max(0,p.wallReadyAt-played)*FIXED_DT,weaponIds:[...p.weaponIds],weaponSlots:actor?.weaponSlots||[null,null,null],selectedSlot:actor?.selectedSlot??0,heals:p.heals,healIn:Math.max(0,p.healEnd-played)*FIXED_DT}:{}),
          ...(own?{pickupOffer:p.pickupOffer?{id:p.pickupOffer.id,slot:p.pickupOffer.slot}:null,checkpoint:world.checkpoint(p.id),ack:p.ack,acceptedSeq:p.acceptedSeq}:{}) };
      }) };
  }
  function snapshots(viewers) {
    const state=world.snapshot();
    return new Map(viewers.map(id=>[id,snapshot(id,state)]));
  }
  return {step,snapshot,snapshots,report,ready,action,setConnected,submitInput,leaveMany,leave:id=>leaveMany([id]),dispose:world.dispose};
}

/** 봇 한 자리의 실력: 상주 에이전트면 서버가 준 skill (범위 안으로), 아니면 방 난이도 */
export function botSkill(seat, profile) {
  const s = seat?.skill;
  if (!s || typeof s !== 'object') return profile;
  const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
  return {
    reactionMs: clamp(s.reactionMs, 300, 2500, profile.reactionMs),
    aimError: clamp(s.aimError, 0.02, 0.4, profile.aimError),
    burstMs: clamp(s.burstMs, 150, 1200, profile.burstMs),
    burstPeriodMs: clamp(s.burstPeriodMs, 800, 5000, profile.burstPeriodMs),
  };
}
