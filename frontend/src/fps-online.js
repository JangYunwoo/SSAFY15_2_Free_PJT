import './styles/battle-ui.css';
import './styles/fps-prototype.css';
import './styles/fps-online.css';
import './styles/fps-battle-hud.css';
import './styles/battle-menu-settings.css';
import { FIXED_DT, RIFLE_RULES, PLAYER_RULES } from './game/fps/core.js';
import { getFpsMap } from './game/fps/maps.js';
import { FpsPresentation } from './game/fps/presentation.js';
import { FpsDuelInterface } from './game/fps/duel-interface.js';
import { FpsDuelClient } from './game/fps/duel-client.js';
import { BattlePointerLock } from './game/minigames/battlePointerLock.js';
import { WEAPON_IDS, getWeapon, weaponIdForKey, cycleWeaponId } from './game/fps/weapons.js';
import { fpsMouseLook } from './game/fps/mouse-look.js';
import { loadBattleControls, saveBattleControls, CONTROL_KEY } from './game/minigames/battleControls.js';
import { openBattleSettings } from './game/minigames/battleSettings.js';
import { BattleOnboarding } from './game/minigames/battleOnboarding.js';
import { takeFreshEvents } from './game/fps/event-cursor.js';
import { FpsBattleInterface } from './game/fps/battle-interface.js';
import { battleSpectators, cycleBattleChoice, closestBattleLoot, battleWeaponSlots } from './game/fps/battle-play-state.js';
import { call } from './api/v1.js';
import { listenBattleUiSound } from './game/minigames/battleUiSound.js';
import {BattleEntryLoading} from './game/minigames/battleEntryLoading.js';
import {BattleRemoteTimeline} from './game/minigames/battleRealtime.js';
const remoteTimeline=battleIdFromUrl()?new BattleRemoteTimeline({delayMs:50,maxExtrapolationMs:0,maxDistance:10,bounds:Infinity,blocked:()=>false}):null;
let avatarLooks={},guideEnabled=true;
let resolveLooks;const looksReady=battleIdFromUrl()?new Promise(resolve=>{resolveLooks=resolve;}):Promise.resolve();
function battleIdFromUrl(){return new URLSearchParams(location.search).get('battle');}
function receiveLooks(event){
  if(event.origin!==location.origin||event.source!==parent)return;
  if(event.data?.type==='battle-fps-looks'){avatarLooks=event.data.looks||{};guideEnabled=event.data.guideEnabled!==false;resolveLooks?.();}
  if(event.data?.type==='battle-fps-guide'){guideEnabled=event.data.enabled!==false;ui.show();}
  if(event.data?.type==='battle-fps-settings-closed'){controlsChanged({key:CONTROL_KEY});ui.battlePause?.querySelector('[data-action=battle-settings]').focus();}
}
globalThis.addEventListener('message',receiveLooks);

const canvas = document.getElementById('fps-canvas'), keys = new Set();
const params=new URLSearchParams(location.search), battleId=params.get('battle');
let lookControls = battleId ? loadBattleControls(globalThis.localStorage) : null;
function controlsChanged(event) {
  if(!battleId || event.key!==CONTROL_KEY && event.key!==null)return;
  lookControls=loadBattleControls(globalThis.localStorage);
  presentation?.setMotionEnabled(lookControls.motionEnabled);
  ui.root.dataset.motion=lookControls.motionEnabled?'on':'off';
}
const stopUiSound=battleId?listenBattleUiSound(document):null;
let arena = getFpsMap(params.get('map')) || getFpsMap();
const SESSION_KEY = 'dongle-fps-duel-v1';
let presentation, room = null, status = 'closed', yaw = 0, pitch = 0, identity = '', eventCursor;
let mapChange = Promise.resolve();
let inputMode = 'mouse', fireHeld = false, firePressed = false, aimHeld = false, jumpPressed = false, reloadPressed = false, pronePressed=false;
let graphicsPrepared=false,scenePresented=false,firstScenePreparing=false,loadedSent=false;
const loading=battleId?new BattleEntryLoading({onExit:()=>{if(parent!==window&&room?.phase!=='playing')reportLoadFailure();else void leave();},onRetry:()=>location.reload()}):null;
if(loading){loading.title.textContent='경기장을 준비하고 있어요';loading.exit.textContent='대기실로 돌아가기';performance.mark('fps-loading-start');}
function reportLoadFailure(){if(battleId)parent.postMessage({type:'battle-fps-load-failed',loadingId:params.get('loadingId')},location.origin);}
function reportLoaded(){
  if(!battleId||!graphicsPrepared||!scenePresented||loadedSent||status!=='online'||room?.phase!=='loading')return;
  loadedSent=true;
  void client.request(`/rooms/${client.session.roomCode}/loaded`,{loadingId:room.loadingId}).catch(()=>{loadedSent=false;reportLoadFailure();});
}
let accumulator = 0, previous, disposed = false, lastPad = {}, rearm = true, wantedWeaponId = 'rifle';
const preview = { tick:0,time:0,player:{...arena.spawn,pitch:0,vx:0,vy:0,vz:0,eyeHeight:PLAYER_RULES.standingEye,alive:true},rifle:{magazine:RIFLE_RULES.magazineSize,reserve:RIFLE_RULES.reserve,phase:'ready',reloadProgress:0},targets:[],stats:{shots:0,hits:0,kills:0},events:[] };
const Interface=battleId?FpsBattleInterface:FpsDuelInterface;
const ui = new Interface(document.getElementById('fps-ui'), { mapId:arena.id, selectMap(id) { const url=new URL(location.href); url.searchParams.set('map',id); location.assign(url); }, create:(name,code,mapId) => joinRoom(() => client.create(name,mapId)), join:(name,code) => joinRoom(() => client.join(code,name)), enter, rematch, leave, selectWeapon,
  retry:joinBattle,previous:()=>observe(-1),next:()=>observe(1),observed,observerCount:()=>battleSpectators(room,me()).length,choosePickup,selectedSlot:()=>selectedSlot,
  onSettings:showSettings,getGuide:()=>parent!==window?guideEnabled:standaloneGuide.enabled,toggleGuide(){
    if(parent!==window)parent.postMessage({type:'battle-fps-guide',enabled:!guideEnabled},location.origin);
    else standaloneGuide.setEnabled(!standaloneGuide.enabled);
  } });
const standaloneGuide=battleId&&parent===window?new BattleOnboarding(localStorage,'seoul-island-fps-guide-v1'):null;
let settingsGame,pointerCaptured=false;
function showSettings(){
  if(parent!==window){parent.postMessage({type:'battle-fps-settings'},location.origin);return;}
  settingsGame??={fpsFrame:canvas,persistControls(){lookControls=this.controls;const saved=saveBattleControls(localStorage,lookControls);controlsChanged({key:CONTROL_KEY});return saved;},setScoped(){aimHeld=false;ui.setAim(false);}};
  settingsGame.controls=lookControls;
  openBattleSettings(settingsGame,()=>ui.battlePause.querySelector('[data-action=battle-settings]').focus(),'controls');
}
let kitHeld = false, kitPreview = false, selectedSlot=0;
function selectSlot(slot){if(!Number.isInteger(slot)||slot<0||slot>3)return;if(pickupOffer())choosePickup(false);selectedSlot=slot;kitHeld=slot===3;kitPreview=false;fireHeld=firePressed=aimHeld=reloadPressed=false;wantedWeaponId=me()?.weaponSlots?.[slot]||wantedWeaponId;ui.setWeaponChoice(wantedWeaponId);paint();}
function selectWeapon(id) { if (WEAPON_IDS.includes(id)&&(!battleId||me()?.weaponIds?.includes(id))) { if(pickupOffer())choosePickup(false);kitHeld = kitPreview = false; if(battleId)selectedSlot=(me()?.weaponSlots||battleWeaponSlots(me()?.weaponIds)).indexOf(id);wantedWeaponId = id; ui.setWeaponChoice(id); } }
function cycleWeapon(delta) { if(battleId)selectSlot((selectedSlot+Math.sign(delta)+4)%4);else selectWeapon(cycleWeaponId(wantedWeaponId,delta)); }
const client = new FpsDuelClient({ onState:accept, onMap(map, current) {
  mapChange = mapChange.catch(() => {}).then(async () => {
    if (disposed || !current() || map.id === arena.id && presentation) return;
    presentation?.dispose(); presentation = null;
    const next = await FpsPresentation.create(canvas,{...map,targets:[]},{battle:!!battleId});
    if (disposed || !current()) { next.dispose(); return; }
    if(battleId){await looksReady;next.setAvatarLook(avatarLooks[client.session.playerId]);loading?.setPhase(1);await next.prepare();if(disposed||!current()){next.dispose();return;}graphicsPrepared=true;performance.mark('fps-graphics-ready');performance.measure('fps-map-loading','fps-loading-start','fps-graphics-ready');parent.postMessage({type:'battle-fps-prepared'},location.origin);}
    presentation = next; arena = map;
    Object.assign(preview.player, arena.spawn); yaw=arena.spawn.yaw; pitch=0;
    ui.setMap(arena.id);
    const url=new URL(location.href); url.searchParams.set('map',arena.id); history.replaceState(null,'',url);
  });
  return mapChange;
}, onStatus(value) {
  status = value === 'connected' ? 'online' : value;
  if(value==='reconnecting'){loadedSent=false;if(room&&['loading','countdown'].includes(room.phase))reportLoadFailure();}
  reportLoaded();
  if (value === 'reconnecting') { clearInput(); lock.release(); }
  paint();
}, onError(error) { if (client.session) ui.error('연결 상태를 확인하고 있어요. 복구되면 이어서 진행해요.'); } });
const lock = new BattlePointerLock(canvas, {
  allowed:() => !!room && room.phase === 'playing' && !room.pausedForReconnect && !disposed && (!battleId||ui.mode==='playing'),
  onChange(locked) { const released=pointerCaptured&&!locked;pointerCaptured=locked;clearInput(); accumulator = 0; previous = undefined; if (locked) { ui.stack = []; paint(); canvas.focus(); } else {if(battleId&&released)ui.pause();paint();} },
  onFailure() { if(battleId)ui.message('화면을 클릭하면 시점 조작을 시작해요.');else ui.error('마우스 잠금을 시작하지 못했어요. 대전 들어가기를 다시 눌러 주세요.'); paint(); },
});
const captured = () => inputMode === 'gamepad' || lock.locked;
const interactive = () => captured() || !!battleId&&document.hasFocus();
const me = () => room?.players.find(player => player.id === client.session?.playerId);
function clearInput() { if(pickupOffer())choosePickup(false);kitPreview = false; keys.clear(); fireHeld = firePressed = aimHeld = jumpPressed = reloadPressed = pronePressed = false; rearm = true; ui.setAim(false); }
function holdBarrier() { selectSlot(3); }
function paint() { ui.accept(room, client.session?.playerId, captured(), status); }
let joiningBattle=false,actionPending=false,dismissedOffer=0,cancelAfterAction=null;
const pickupOffer=()=>battleId?ui.pickupPrompt?.offer:null;
function choosePickup(confirm){
  const offer=pickupOffer();if(!offer||confirm&&actionPending)return;
  dismissedOffer=offer.id;ui.setPickupOffer(null);fireHeld=firePressed=aimHeld=reloadPressed=false;kitPreview=false;ui.setAim(false);rearm=true;
  if(!confirm&&actionPending)cancelAfterAction=offer.id;
  else void battleAction(confirm?'confirmPickup':'cancelPickup',offer.id);
}
async function joinBattle(){
  if(joiningBattle)return;
  joiningBattle=true;ui.failed=false;ui.error('');paint();
  try{
    const ticket=await call('POST',`/survival/battle/rooms/${encodeURIComponent(battleId)}/fps-session`,{loadingId:params.get('loadingId')});
    if(disposed)return;
    const result=await client.request('/battle/session',ticket,{session:null});
    if(!disposed)await client.start(result);
  }catch(error){if(!disposed){ui.joinFailure(error.message);loading?.fail(error.message);reportLoadFailure();}}
  finally{joiningBattle=false;}
}
function observed(){
  if(!battleId||me()?.hp>0)return null;
  return room?.players.find(p=>p.id===room.observerId&&p.id!==me()?.id&&p.actor&&p.hp>0);
}
async function battleAction(kind,id,aim,extra={}){
  if(actionPending||!client.session||status!=='online')return;
  actionPending=true;
  try{await client.request(`/rooms/${client.session.roomCode}/action`,{kind,id,aim,...extra});}
  catch{if(!disposed)ui.message('지금은 이 동작을 할 수 없어요.');}
  finally{actionPending=false;if(cancelAfterAction!==null){const id=cancelAfterAction;cancelAfterAction=null;void battleAction('cancelPickup',id);}}
}
function observe(direction){
  const candidates=battleSpectators(room,me()).map(player=>player.id);
  const id=cycleBattleChoice(candidates,room?.observerId,direction);
  if(id&&id!==room?.observerId)void battleAction('observe',id);
}
function pickup(){
  const item=closestBattleLoot(room?.loot,me()?.actor?.player);
  if(item&&!pickupOffer())void battleAction('pickup',item.id,undefined,{slot:selectedSlot});
}
async function joinRoom(connect) {
  ui.setBusy(true); ui.error('');
  try { await connect(); if (!disposed) sessionStorage.setItem(SESSION_KEY,JSON.stringify(client.session)); }
  catch (error) { if (!disposed) ui.error(error.message.includes('409') ? '방이 꽉 찼거나 이미 끝난 경기예요.' : error.message.includes('404') ? '방 코드를 찾지 못했어요.' : '대전 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
  finally { if (!disposed) ui.setBusy(false); }
}
function accept(state) {
  if (disposed) return;
  const previousWeapons=me()?.weaponSlots;
  if(battleId)state={...state,players:state.players.map(p=>({...p,look:avatarLooks[p.id]}))};
  room = state;
  if(battleId)remoteTimeline.push({id:battleId,elapsed:state.time,players:state.players.map(p=>({id:p.id,...p.actor?.player,visible:!!p.actor,alive:p.hp>0,lift:p.actor?.player.y||0,crouched:p.actor?.player.stance==='crouched',prone:p.actor?.player.stance==='prone'}))});
  if(battleId&&graphicsPrepared){
    if(room.phase==='playing')void loading?.reveal();
    else if(['loading','countdown'].includes(room.phase)){loading?.setPhase(2);loading.status.textContent=room.phase==='countdown'?`${Math.ceil(room.countdown)}초 후 함께 시작해요`:`참가자 준비 ${room.loadedCount||0}/${room.loadingTotal||0}명 · 모두의 준비를 기다리고 있어요`;}
    reportLoaded();
  }
  const own = me();
  if(battleId){
    const offer=own?.pickupOffer;
    if(offer&&offer.id!==dismissedOffer&&own.hp>0&&status==='online'&&room.phase==='playing'&&!room.pausedForReconnect){
      if(pickupOffer()?.id!==offer.id){fireHeld=firePressed=aimHeld=reloadPressed=false;kitPreview=false;ui.setAim(false);rearm=true;}
      ui.setPickupOffer(offer,inputMode);
    }else ui.setPickupOffer(null);
  }
  if (!own?.wallKits || !own.hp) kitHeld = kitPreview = false;
  if (own) {
    const nextIdentity = `${room.epoch}:${own.lifeId}`;
    if (identity !== nextIdentity) {
      identity = nextIdentity; yaw = own.actor.player.yaw; pitch = own.actor.player.pitch;
      kitHeld=false;selectedSlot=own.selectedSlot??0;
      if(!battleId&&room.phase!=='waiting')selectWeapon(own.actor.rifle.transition?.toId||own.actor.rifle.weaponId||'rifle');
      clearInput(); accumulator = 0; presentation?.reset();
    }
    if(battleId&&previousWeapons?.join()!==own.weaponSlots?.join()){selectedSlot=own.selectedSlot??0;kitHeld=selectedSlot===3;wantedWeaponId=own.weaponSlots?.[selectedSlot]||wantedWeaponId;}
    if (own.hp <= 0) {clearInput();if(battleId)lock.release();}
  }
  const fresh = takeFreshEvents(room, eventCursor);
  eventCursor = fresh.cursor;
  const events = fresh.events;
  if (events.length) {
    // A queued pre-pickup frame can still report the previously selected empty slot.
    for(const event of events)if(battleId&&event.type==='weapon-equipped'&&event.actorId===client.session.playerId&&Number.isInteger(event.weaponSlot))selectSlot(event.weaponSlot);
    presentation?.consumeDuel(events, client.session.playerId, room.epoch); ui.consume(events,client.session.playerId);
    const shot = events.find(event => event.type === 'shot' && event.actorId === client.session.playerId);
    for(const e of events)if(e.actorId===client.session.playerId&&e.message)ui.message(e.message);
    if (shot) pitch = Math.min(1.48,pitch + (aimHeld ? .004 : .007) * (getWeapon(shot.weaponId)?.cameraRecoil ?? 1));
  }
  if (room.phase === 'finished' || room.pausedForReconnect) { clearInput(); lock.release(); }
  paint();
}
function enter(mode = 'mouse') {
  if (!room || room.phase !== 'playing' || !presentation) return;
  inputMode = mode; presentation.enableAudio(); ui.error('');
  if(battleId)ui.resume();
  if (mode === 'gamepad') { clearInput(); ui.stack = []; lock.release(); paint(); canvas.focus(); }
  else lock.request(battleId?lookControls.rawInput:true);
}
function pause() {
  if (!room || room.phase !== 'playing') return;
  clearInput(); ui.pause(); lock.release(); paint();
}
async function leave() {
  clearInput(); lock.release(); ui.setBusy(true);
  let leaveFailed = false;
  try { await client.leave(); } catch { leaveFailed = true; }
  if(battleId){
    if(window.parent!==window)window.parent.postMessage({type:'battle-fps-leave'},location.origin);
    else location.assign('/battle-play.html');
    return;
  }
  room = null; identity = ''; eventCursor = undefined; inputMode = 'mouse'; yaw = arena.spawn.yaw; pitch = 0;
  sessionStorage.removeItem(SESSION_KEY); presentation?.reset(); presentation?.syncDuelPlayers([], '', 0); ui.stack = []; ui.setBusy(false); ui.error(leaveFailed ? '방 나가기를 완료하지 못했어요. 서버 연결을 확인해 주세요.' : ''); paint();
}
async function rematch(){
  if(!battleId)return client.rematch().catch(error=>ui.error(error.message));
  if(room?.phase!=='finished'||actionPending)return;
  actionPending=true;ui.setBusy(true);clearInput();lock.release();
  try{
    const next=await call('POST',`/survival/battle/rooms/${encodeURIComponent(battleId)}/rematch`,{});
    if(window.parent!==window)window.parent.postMessage({type:'battle-fps-rematch',room:next},location.origin);
    else location.assign('/battle-play.html');
  }catch(error){ui.error(error.message);}
  finally{actionPending=false;ui.setBusy(false);}
}
function keyDown(event) {
  if(pickupOffer()){
    const button=event.target.closest?.('.fps-battle-pickup-confirm button');
    if(button&&['Enter','Space'].includes(event.code)){event.preventDefault();if(!event.repeat)button.click();return;}
    if(['Escape','Enter'].includes(event.code)){event.preventDefault();if(!event.repeat)choosePickup(event.code==='Enter');return;}
    if(/^(Digit[1234]|Key[QE])$/.test(event.code))choosePickup(false);
    else if(['KeyF','KeyG','KeyH','KeyR','Space'].includes(event.code)){event.preventDefault();return;}
  }
  if(battleId&&ui.mode==='spectating'&&['ArrowLeft','ArrowRight'].includes(event.code)){
    event.preventDefault();if(!event.repeat)observe(event.code==='ArrowLeft'?-1:1);return;
  }
  if (event.code === 'Escape') { if(settingsGame?.settingsDialog?.open)return;pause(); return; }
  if (ui.mode !== 'playing' || !interactive() || !me()?.hp || status !== 'online' || room?.pausedForReconnect) return;
  if(battleId&&['KeyF','KeyH','KeyG'].includes(event.code)){
    event.preventDefault();if(event.repeat)return;
    if(event.code==='KeyG' && kitHeld) return;
    else if(event.code==='KeyH'){if(!me().heals)ui.message('힐팩이 없어요.');else if(me().hp>=100)ui.message('체력이 가득 찼어요.');else void battleAction('heal');}
    else if(event.code==='KeyG')void battleAction('drop');
    else pickup();
    return;
  }
  if (battleId && /^Digit[1234]$/.test(event.code)) {
    event.preventDefault();
    if (!event.repeat) selectSlot(Number(event.code.at(-1))-1);
    return;
  }
  const direct = battleId?(/^Digit[123]$/.test(event.code)?battleWeaponSlots(me().weaponIds)[Number(event.code.slice(-1))-1]:undefined):weaponIdForKey(event.code);
  if (direct) { event.preventDefault(); if (!event.repeat) selectWeapon(direct); return; }
  if (event.code === 'KeyQ' || event.code === 'KeyE') { event.preventDefault(); if (!event.repeat) cycleWeapon(event.code === 'KeyQ' ? -1 : 1); return; }
  if (['Space','KeyW','KeyA','KeyS','KeyD','KeyC','ControlLeft','KeyR','Tab'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if(battleId&&!event.repeat&&event.code==='KeyC')pronePressed=true;
  if (!event.repeat && event.code === 'Space') jumpPressed = true;
  if (!event.repeat && event.code === 'KeyR') reloadPressed = true;
}
let lastWheelAt = -Infinity;
function wheel(event) { if (ui.mode !== 'playing' || !interactive() || !me()?.hp || status !== 'online' || room?.pausedForReconnect || !event.deltaY || event.target.closest?.('.fps-screen')) return; event.preventDefault(); if (event.timeStamp - lastWheelAt < 120) { lastWheelAt = event.timeStamp; return; } lastWheelAt = event.timeStamp; cycleWeapon(Math.sign(event.deltaY)); }
function keyUp(event) { keys.delete(event.code); }
function mouseMove(event) {
  if (!lock.locked || ui.mode !== 'playing') return;
  ({yaw, pitch} = fpsMouseLook(yaw, pitch, event, aimHeld, me()?.actor.rifle, lookControls));
}
function wallCandidate() {
  return client.world?.coverPlacement(client.session.playerId, yaw, pitch);
}
function placeBattleWall() {
  if (me()?.wallCooldown>0) { ui.message(`엄폐벽 재사용 ${Math.ceil(me().wallCooldown)}초`); return; }
  const wall=wallCandidate();
  if (wall && !actionPending) { kitPreview=false;void battleAction('placeWall',undefined,{x:wall.x,y:wall.y,z:wall.z,yaw,pitch}); }
  else if (!wall) ui.message('설치할 바닥과 공간을 확인하세요.');
}
function mouseDown(event) {
  if(battleId&&ui.mode==='playing'&&!lock.locked){if(event.button===0)enter('mouse');return;}
  if(pickupOffer()){event.preventDefault();if(event.button===0||event.button===2)choosePickup(event.button===0);return;}
  if (kitHeld && lock.locked && ui.mode === 'playing') {
    if (event.button === 2) kitPreview = !kitPreview;
    if (event.button === 0) placeBattleWall();
    return;
  }
  if (!lock.locked || ui.mode !== 'playing'||battleId&&!me()?.weaponIds?.length) return; if (event.button===0) { fireHeld=true; firePressed=true; } if (event.button===2) { aimHeld=battleId&&lookControls?.aimMode==='toggle'?!aimHeld:true; ui.setAim(aimHeld); } }
function mouseUp(event) { if (event.button===0) fireHeld=false; if (event.button===2&&!(battleId&&lookControls?.aimMode==='toggle')) { aimHeld=false; ui.setAim(false); } }
function context(event) { event.preventDefault(); }
function visibility() { if (document.hidden) pause(); }
function resize() { presentation?.resize(); }
// Per-frame scratch objects: the render loop fills these instead of allocating new ones every frame.
const NO_PAD=Object.freeze({}),NO_PLAYERS=Object.freeze([]);
const frameInput={},stepInput={},battleFrame={viewerId:undefined,gameMode:undefined},renderOptions={};
function firstGamepad(){const pads=navigator.getGamepads?.();if(pads)for(const pad of pads)if(pad)return pad;return null;}
function gamepad(dt) {
  const pad = firstGamepad();
  if (!pad) { if (inputMode==='gamepad' && ui.mode==='playing') { inputMode='mouse'; pause(); } lastPad=NO_PAD; return NO_PAD; }
  const buttons = Object.fromEntries(pad.buttons.map((button,index)=>[index,button.pressed]));
  const edge = index => buttons[index]&&!lastPad[index];
  if(battleId&&ui.mode==='spectating'){
    if(edge(4)||edge(14))observe(-1);
    if(edge(5)||edge(15))observe(1);
    const exit=ui.root.querySelector('.fps-battle-observer [data-action=leave]');
    if(edge(9))exit.focus();
    if(edge(0)&&document.activeElement===exit)exit.click();
    lastPad=buttons;return {};
  }
  if (edge(9)) { if (ui.mode==='playing') pause(); else enter('gamepad'); }
  if (ui.mode!=='playing') { ui.navigateGamepad(edge(13)?1:edge(12)?-1:0,!!edge(0)); lastPad=buttons; return {}; }
  if (inputMode!=='gamepad') { lastPad=buttons; return {}; }
  const deadzone = value => Math.abs(value||0)>.18?value:0;
  if(pickupOffer()){
    if(rearm){lastPad=buttons;if(!buttons[0]&&!buttons[1])rearm=false;return {moveX:deadzone(pad.axes[0]),moveZ:-deadzone(pad.axes[1])};}
    if(edge(0)||edge(1))choosePickup(!!edge(0));
    lastPad=buttons;return {moveX:deadzone(pad.axes[0]),moveZ:-deadzone(pad.axes[1])};
  }
  const idle = !buttons[0]&&!buttons[2]&&!buttons[6]&&!buttons[7]&&pad.axes.every(value=>Math.abs(value)<.18);
  if (rearm&&!idle) { lastPad=buttons; return {}; } rearm=false;
  if (edge(4)) cycleWeapon(-1);
  if (edge(5)) cycleWeapon(1);
  if(battleId){if(edge(3))pickup();if(edge(12))void battleAction('heal');if(edge(13)&&!kitHeld)void battleAction('drop');if(edge(15)&&me()?.wallKits)holdBarrier();}
  if(kitHeld&&edge(6))kitPreview=!kitPreview;
  if(kitHeld&&edge(7))placeBattleWall();
  yaw -= deadzone(pad.axes[2])*dt*2.4; pitch=Math.max(-1.48,Math.min(1.48,pitch-deadzone(pad.axes[3])*dt*1.8));
  const result={moveX:deadzone(pad.axes[0]),moveZ:-deadzone(pad.axes[1]),fireHeld:buttons[7],aimHeld:buttons[6],crouchHeld:buttons[1],sprintHeld:buttons[10],jumpPressed:edge(0),reloadPressed:edge(2),pronePressed:edge(11)};
  lastPad=buttons; return result;
}
function frame(now) {
  if (disposed) return;
  if (!presentation) { previous=undefined; requestAnimationFrame(frame); return; }
  const dt=previous===undefined?0:Math.min(.05,(now-previous)/1000); previous=now;
  const pad=gamepad(dt), own=me(), active=ui.mode==='playing'&&interactive()&&own?.hp>0&&status==='online'&&!room.pausedForReconnect;
  const input=frameInput;
  input.kitHeld=active && kitHeld;input.fireCancelled=!active;
  input.moveX=active?Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+(pad.moveX||0):0;input.moveZ=active?Number(keys.has('KeyW'))-Number(keys.has('KeyS'))+(pad.moveZ||0):0;
  input.yaw=yaw;input.pitch=pitch;input.fireHeld=active&&(fireHeld||pad.fireHeld);input.aimHeld=active&&(aimHeld||pad.aimHeld);input.pronePressed=active&&(pronePressed||pad.pronePressed);
  input.crouchHeld=active&&((!battleId&&keys.has('KeyC'))||keys.has('ControlLeft')||keys.has('ControlRight')||pad.crouchHeld);input.sprintHeld=active&&(keys.has('ShiftLeft')||pad.sprintHeld);
  input.jumpPressed=active&&(jumpPressed||pad.jumpPressed);input.reloadPressed=active&&(reloadPressed||pad.reloadPressed);input.weaponSlot=undefined;input.weaponId=undefined;
  if (kitHeld || battleId&&!own?.weaponSlots?.[selectedSlot]) { input.fireCancelled = true; input.aimHeld = input.fireHeld = input.reloadPressed = false; }
  if(pickupOffer()){input.fireCancelled=true;input.aimHeld=input.fireHeld=input.reloadPressed=false;}
  if (room && status==='online') {
    if(battleId)input.weaponSlot=selectedSlot;
    input.weaponId = active ? wantedWeaponId : (own?.actor.rifle.transition?.toId || own?.actor.rifle.weaponId || 'rifle');
    accumulator+=dt;
    // advance() copies the fields it needs, so one scratch object serves every fixed step.
    while(accumulator>=FIXED_DT) { Object.assign(stepInput,input);stepInput.fireHeld=input.fireHeld||(active&&firePressed);client.advance(stepInput); firePressed=jumpPressed=reloadPressed=pronePressed=false; input.jumpPressed=input.reloadPressed=input.pronePressed=false; accumulator-=FIXED_DT; }
  } else accumulator=0;
  const spectator=observed(),actor=spectator?.actor||client.localActor()||own?.actor||preview;
  const eyeId=spectator?.id||client.session?.playerId;
  const view={...actor,armed:!battleId||(spectator?spectator.armed:!!own?.weaponSlots?.[selectedSlot]),player:{...actor.player,yaw:spectator?actor.player.yaw:yaw,pitch:spectator?actor.player.pitch:pitch,alive:spectator||!own?true:own.hp>0},time:room?.time||0,targets:[],epoch:room?.epoch,destruction:room?.destruction,projectiles:status==='online'?room?.projectiles||[]:[]};
  const players=!room?.players?NO_PLAYERS:battleId?room.players.map(p=>{const pose=remoteTimeline.sample(p.id);return pose&&p.actor?{...p,actor:{...p.actor,player:{...p.actor.player,...pose,y:pose.lift}}}:p;}):room.players;
  if(battleId){battleFrame.viewerId=own?.id;battleFrame.gameMode=room?.gameMode;}
  presentation.syncDuelPlayers(players,eyeId,status==='online' && room?.phase==='playing' && !room.pausedForReconnect ? dt : 0,battleId?battleFrame:null);
  if(battleId && room) {
    presentation.setAvatarLook?.(spectator?.look||own?.look);presentation.syncBattleField(room);
    const previewWall = active && kitHeld && kitPreview ? wallCandidate() : null;
    presentation.showWallKit(Boolean(active && kitHeld || spectator?.kitHeld), previewWall);
    ui.showWallKit(active && kitHeld, kitPreview, Boolean(previewWall), own?.wallKits || 0, own?.wallCooldown || 0);
  }
  const localBeam = active ? client.previewBeam(input, presentation.queryPlayers()) : null;
  ui.root.dataset.motion=presentation.motionEnabled?'on':'off';
  renderOptions.active=active;renderOptions.localBeam=localBeam;renderOptions.remoteBeams=client.remoteBeams();renderOptions.selfId=eyeId;renderOptions.effectsActive=status==='online'&&room?.phase==='playing'&&!room.pausedForReconnect;
  presentation.render(view,dt,input,renderOptions); ui.setAim(!!input.aimHeld&&view.armed&&!['reloading','switching'].includes(actor.rifle.phase));
  if(battleId&&graphicsPrepared&&own&&!scenePresented&&!firstScenePreparing){
    firstScenePreparing=true;
    void presentation.prepare().then(()=>{if(!disposed){scenePresented=true;reportLoaded();}}).catch(error=>{if(!disposed){loading?.fail(error.message);reportLoadFailure();}});
  }
  requestAnimationFrame(frame);
}
async function boot() {
  try {
    await document.fonts.ready;
    if (disposed) return;
    if(!battleId){
      presentation=await FpsPresentation.create(canvas,{...arena,targets:[]});
      if (disposed) { presentation.dispose(); return; }
    }
    ui.prefill(new URLSearchParams(location.search).get('room')); ui.ready();
    if (import.meta.env.DEV) window.fpsOnline={map:()=>arena,weapon:()=>presentation.weaponSnapshot(),snapshot:()=>room,local:()=>client.localActor(),network:()=>({seq:client.seq,unacked:client.history.length,pending:client.pending.length,fireHeld,firePressed,aimHeld,status}),view:()=>({yaw:presentation.camera.rotation.y,pitch:presentation.camera.rotation.x,pointerMode:lock.mode,inputMode}),get playerId(){return client.session?.playerId;},get mode(){return ui.mode;},get locked(){return lock.locked;}};
    requestAnimationFrame(frame);
    if(battleId){if(parent!==window)parent.postMessage({type:'battle-fps-looks-request'},location.origin);else {try{const profile=await call('GET','/me/customization');const ticketLook=profile.look||profile;avatarLooks=new Proxy({}, {get:()=>ticketLook});}catch{}resolveLooks?.();}document.title='동글스울 · 배틀로얄';canvas.setAttribute('aria-label','배틀로얄 경기장');await joinBattle();return;}
    let session; try { session=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null'); } catch { sessionStorage.removeItem(SESSION_KEY); }
    if (session?.roomCode && session?.resumeToken) await joinRoom(()=>client.resume(session));
  } catch (error) { if (!disposed) ui.error(`경기장을 준비하지 못했어요. ${error.message}`); }
}
function dispose() {
  if (disposed) return;
  disposed=true;settingsGame?.settingsDialog?.close();globalThis.removeEventListener('message',receiveLooks); loading?.dispose();stopUiSound?.(); lock.dispose(); clearInput(); client.close(); presentation?.dispose(); ui.dispose();
  for(const [type,handler] of listeners)removeEventListener(type,handler);
  document.removeEventListener('visibilitychange',visibility); canvas.removeEventListener('mousedown',mouseDown); canvas.removeEventListener('contextmenu',context);
}
const listeners=[['wheel',wheel],['keydown',keyDown],['keyup',keyUp],['mousemove',mouseMove],['mouseup',mouseUp],['blur',pause],['resize',resize],['storage',controlsChanged],['pagehide',dispose]];
for(const [type,handler]of listeners)addEventListener(type,handler,type==='wheel'?{passive:false}:undefined);
document.addEventListener('visibilitychange',visibility); canvas.addEventListener('mousedown',mouseDown); canvas.addEventListener('contextmenu',context);
if(import.meta.hot)import.meta.hot.dispose(dispose);
void boot();
