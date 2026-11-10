import { createFpsSimulation, FIXED_DT } from './game/fps/core.js';
import { getFpsMap } from './game/fps/maps.js';
import { FpsPresentation } from './game/fps/presentation.js';
import { FpsInterface } from './game/fps/interface.js';
import { BattlePointerLock } from './game/minigames/battlePointerLock.js';
import { getWeapon, weaponIdForKey } from './game/fps/weapons.js';
import { practiceWeapons, cyclePracticeWeapon, equipPracticeWeapon, practiceLoadout, cyclePracticeSlot } from './game/fps/practice-weapons.js';
import { openBattleSettings } from './game/minigames/battleSettings.js';
import { fpsMouseLook } from './game/fps/mouse-look.js';

export function mountPractice({canvas,root,params,onLeave,yardWorld,battleGame,loadout}) {
const {battle:battleEntry,allowed:allowedWeapons,initial:initialWeapon} = practiceWeapons(params);
const arena = getFpsMap(params.get('map')) || getFpsMap();
const keys = new Set();
let simulation, presentation, snapshot, previous, accumulator = 0, yaw = arena.spawn.yaw, pitch = 0;
let fireHeld = false, firePressed = false, aimHeld = false, jumpPressed = false, reloadPressed = false, disposed = false;
let kitHeld=false, kitPreview=false;
let lastPad = {}, lastInput = {}, rearm = false;
let inputMode = 'mouse';
let bootFailed=false;
const slots=practiceLoadout(loadout,initialWeapon);
let selectedSlot=Math.max(0,slots.includes(initialWeapon)?slots.indexOf(initialWeapon):slots.findIndex(Boolean));
let wantedWeaponId = battleEntry ? slots[selectedSlot]||initialWeapon : initialWeapon;
const armed=()=>!battleEntry || selectedSlot<3 && !!slots[selectedSlot];
const ui = new FpsInterface(root, { onLeave,play, reset: restart, selectWeapon, allowedWeaponIds:allowedWeapons, mapId:arena.id,battleHud:battleEntry,
  battleWeapons:()=>slots.filter(Boolean),battleSlots:()=>slots,battleSlot:()=>selectedSlot,skipWelcome:battleEntry,
  onSettings:battleGame?()=>openBattleSettings(battleGame,()=>root.querySelector('[data-action=battle-settings]')?.focus(),'controls'):undefined,
  getGuide:battleGame?()=>battleGame.onboarding.enabled:undefined,
  toggleGuide:battleGame?()=>battleGame.onboarding.setEnabled(!battleGame.onboarding.enabled):undefined,
  selectMap(id) { const url = new URL(location.href); url.searchParams.set('map', id); location.assign(url); } });
function selectWeapon(id) {
  if (!allowedWeapons.includes(id)) return;
  if(battleEntry){
    const index=slots.indexOf(id);if(index>=0)selectSlot(index);return;
  }
  wantedWeaponId = id; ui.setWeaponChoice(id);
}
function selectSlot(index) {
  simulation?.stopBeams();simulation?.cancelPreparedAttacks();
  fireHeld=firePressed=aimHeld=reloadPressed=false;
  lastInput={...lastInput,fireHeld:false,aimHeld:false,reloadPressed:false,fireCancelled:true};ui.setAim(false);
  selectedSlot=index;kitHeld=index===3;kitPreview=false;
  if(slots[index]){wantedWeaponId=slots[index];ui.setWeaponChoice(wantedWeaponId);}
}
function cycleWeapon(delta) { if(battleEntry)selectSlot(cyclePracticeSlot(selectedSlot,delta));else selectWeapon(cyclePracticeWeapon(allowedWeapons,wantedWeaponId,delta)); }
const lock = new BattlePointerLock(canvas, {
  allowed: () => (!!simulation || !!onLeave) && !disposed,
  onChange(locked) {
    clearInput(); accumulator = 0; previous = undefined;
    if (locked) { if(simulation){ui.resume(); canvas.focus(); ui.error('');} }
    else if (inputMode === 'mouse') ui.pause();
  },
  onFailure() { ui.pause(); ui.error('마우스 잠금을 시작하지 못했어요. 계속 연습하기를 다시 눌러 주세요.'); },
});

function clearInput() {
  simulation?.stopBeams();
  simulation?.cancelPreparedAttacks();
  if (simulation) snapshot = simulation.snapshot();
  keys.clear(); fireHeld = firePressed = aimHeld = jumpPressed = reloadPressed = false;
  lastInput = {}; rearm = true; ui.setAim(false);
}
function play(mode = 'mouse') {
  if (!simulation) { if(bootFailed){bootFailed=false;lock.request(true);void boot();}return; }
  inputMode = mode;
  presentation.enableAudio();
  if (mode === 'gamepad') {
    clearInput(); accumulator = 0; previous = undefined;
    lock.release(); ui.resume(); canvas.focus(); ui.error('');
  } else lock.request(true);
}
function restart(mode = 'mouse') {
  if(!simulation){void boot();return;}
  const oldWalls=snapshot?.walls||[];
  simulation.reset(); if (battleEntry) equipInitialWeapon(); snapshot = simulation.snapshot();
  if(!battleEntry)selectWeapon(snapshot.rifle.weaponId);
  yaw = arena.spawn.yaw; pitch = 0;
  presentation.reset();
  presentation.removeBattleWalls(oldWalls);
  ui.update(snapshot); clearInput(); accumulator = 0;
  play(mode);
}
function pause() {
  clearInput(); accumulator = 0; previous = undefined;
  lock.release(); ui.pause();
}
function keyDown(event) {
  if (event.code === 'Escape') { if (battleGame?.settingsDialog?.open) return; if (ui.mode === 'playing') pause(); else if (battleGame && ui.mode === 'pause') play(inputMode); return; }
  if (ui.mode !== 'playing' || !lock.locked) return;
  if (battleEntry && /^Digit[1-4]$/.test(event.code)) {event.preventDefault();if(!event.repeat)selectSlot(Number(event.code.slice(-1))-1);return;}
  const direct = battleEntry ? undefined : weaponIdForKey(event.code);
  if (direct) { event.preventDefault(); if (!event.repeat) selectWeapon(direct); return; }
  if (event.code === 'KeyQ' || event.code === 'KeyE') { event.preventDefault(); if (!event.repeat) cycleWeapon(event.code === 'KeyQ' ? -1 : 1); return; }
  if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'ControlLeft', 'KeyR', 'Tab'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (!event.repeat && event.code === 'Space') jumpPressed = true;
  if (!event.repeat && event.code === 'KeyR') reloadPressed = true;
}
let lastWheelAt = -Infinity;
function wheel(event) { if (ui.mode !== 'playing' || !lock.locked || !event.deltaY || event.target.closest?.('.fps-screen')) return; event.preventDefault(); if (event.timeStamp - lastWheelAt < 120) { lastWheelAt = event.timeStamp; return; } lastWheelAt = event.timeStamp; cycleWeapon(Math.sign(event.deltaY)); }
function keyUp(event) { keys.delete(event.code); }
function mouseMove(event) {
  if (!lock.locked || ui.mode !== 'playing') return;
  ({yaw, pitch} = fpsMouseLook(yaw, pitch, event, aimHeld, snapshot?.rifle, battleGame?.controls));
}
function mouseDown(event) {
  if (!lock.locked || ui.mode !== 'playing') return;
  if (kitHeld) {
    if(event.button===2)kitPreview=!kitPreview;
    if(event.button===0)placeWall();
    return;
  }
  if(!armed())return;
  if (event.button === 0) { fireHeld = true; firePressed = true; }
  if (event.button === 2) { aimHeld = battleGame?.controls.aimMode === 'toggle' ? !aimHeld : true; ui.setAim(aimHeld); }
}
function mouseUp(event) {
  if (event.button === 0) fireHeld = false;
  if (event.button === 2 && battleGame?.controls.aimMode !== 'toggle') { aimHeld = false; ui.setAim(false); }
}
function placeWall() {
  if(simulation.placeWall(yaw,pitch)){
    kitPreview=false;snapshot=simulation.snapshot();presentation.syncBattleField({walls:snapshot.walls});
  }
}
function contextMenu(event) { event.preventDefault(); }
function visibility() { if (document.hidden) pause(); }
function resize() { presentation?.resize(); }
function gamepad(dt) {
  const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (!pad) { if (inputMode === 'gamepad' && ui.mode === 'playing') pause(); lastPad = {}; return {}; }
  const buttons = Object.fromEntries(pad.buttons.map((button, index) => [index, button.pressed]));
  const edge = index => buttons[index] && !lastPad[index];
  if (edge(9)) { if (ui.mode === 'playing') pause(); else play('gamepad'); }
  if (ui.mode !== 'playing') {
    ui.navigateGamepad(edge(13) ? 1 : edge(12) ? -1 : 0, !!edge(0));
    lastPad = buttons;
    return {};
  }
  if (inputMode !== 'gamepad') { lastPad = buttons; return {}; }
  const deadzone = value => Math.abs(value || 0) > .18 ? value : 0;
  const idle = !buttons[0] && !buttons[2] && !buttons[6] && !buttons[7] && pad.axes.every(value => Math.abs(value) < .18);
  if (rearm && !idle) { lastPad = buttons; return {}; }
  rearm = false;
  if (edge(4)) cycleWeapon(-1);
  if (edge(5)) cycleWeapon(1);
  if (battleEntry && edge(15)) selectSlot(3);
  if (kitHeld && edge(7)) placeWall();
  if (kitHeld && edge(6)) kitPreview=!kitPreview;
  yaw -= deadzone(pad.axes[2]) * dt * 2.4;
  pitch = Math.max(-1.48, Math.min(1.48, pitch - deadzone(pad.axes[3]) * dt * 1.8));
  const input = { moveX: deadzone(pad.axes[0]), moveZ: -deadzone(pad.axes[1]), fireHeld: armed()&&buttons[7], aimHeld: armed()&&buttons[6], crouchHeld: buttons[1], sprintHeld: buttons[10], jumpPressed: edge(0), reloadPressed: armed()&&edge(2) };
  lastPad = buttons;
  return input;
}
function frame(now) {
  if (disposed) return;
  const dt = previous === undefined ? 0 : Math.min(.05, (now - previous) / 1000);
  previous = now;
  const pad = gamepad(dt);
  if (simulation && ui.mode === 'playing' && (inputMode === 'gamepad' || lock.locked)) {
    const input = { moveX: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + (pad.moveX || 0), moveZ: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + (pad.moveZ || 0), yaw, pitch, fireHeld: armed()&&(fireHeld || pad.fireHeld), fireCancelled:!armed(), aimHeld: armed()&&(aimHeld || pad.aimHeld), crouchHeld: keys.has('KeyC') || keys.has('ControlLeft') || pad.crouchHeld, sprintHeld: keys.has('ShiftLeft') || pad.sprintHeld, jumpPressed: jumpPressed || pad.jumpPressed, reloadPressed: armed()&&(reloadPressed || pad.reloadPressed) };
    input.weaponId = wantedWeaponId;
    jumpPressed = input.jumpPressed; reloadPressed = input.reloadPressed;
    accumulator += dt;
    while (accumulator >= FIXED_DT) {
      snapshot = simulation.step({ ...input, fireHeld: input.fireHeld || firePressed, jumpPressed, reloadPressed });
      firePressed = false;
      jumpPressed = reloadPressed = false;
      presentation.consume(snapshot.events); ui.consume(snapshot.events, snapshot);
      const shot = snapshot.events.find(event => event.type === 'shot');
      if (shot) {
        pitch = Math.min(1.48, pitch + (input.aimHeld ? .004 : .007) * (getWeapon(shot.weaponId)?.cameraRecoil ?? 1));
        input.pitch = pitch;
      }
      accumulator -= FIXED_DT;
    }
    ui.update(snapshot);
    lastInput = input;
    ui.setAim(!!input.aimHeld && !['reloading','switching'].includes(snapshot.rifle.phase));
  }
  if (snapshot) {
    if(battleEntry){const wall=kitHeld&&kitPreview?simulation.previewWall(yaw,pitch):null;presentation.showWallKit(kitHeld&&snapshot.wallKits>0,wall);ui.updateBattleKit({count:snapshot.wallKits,cooldown:snapshot.wallCooldown,held:kitHeld,preview:kitPreview,valid:!!wall});}
    presentation.setMotionEnabled(battleGame?.controls.motionEnabled!==false);
    root.dataset.motion=presentation.motionEnabled?'on':'off';
    const renderInput = ui.mode === 'playing' ? { ...lastInput, yaw, pitch, weaponId: wantedWeaponId, fireHeld: armed()&&(fireHeld || pad.fireHeld),fireCancelled:!armed() } : { fireCancelled: true };
    presentation.render({ ...snapshot, armed:armed(), player: { ...snapshot.player, yaw, pitch } }, dt, renderInput, { active: ui.mode === 'playing', effectsActive: ui.mode === 'playing', localBeam: ui.mode === 'playing' && armed() ? simulation.previewBeam(renderInput) : null });
  }
  requestAnimationFrame(frame);
}
function equipInitialWeapon() { equipPracticeWeapon(simulation,wantedWeaponId); }
async function boot() {
  try {
    await document.fonts.ready;
    presentation = await FpsPresentation.create(canvas, arena, {yardWorld,motionEnabled:battleGame?.controls.motionEnabled!==false});
    if (disposed) { presentation.dispose(); return; }
    simulation = await createFpsSimulation(arena,{battlePractice:battleEntry});
    if (disposed) { simulation.dispose(); return; }
    if (battleEntry) equipInitialWeapon(); snapshot = simulation.snapshot(); if(battleEntry)ui.updateBattleKit({count:snapshot.wallKits,cooldown:snapshot.wallCooldown,held:false,preview:false,valid:false}); ui.setWeaponChoice(initialWeapon); ui.update(snapshot); ui.ready();
    if(onLeave && lock.locked){ui.resume();canvas.focus();presentation.enableAudio();}else if(battleEntry)ui.pause();
    if (import.meta.env.DEV) window.fpsPrototype = { map: () => arena, teleport(pose) { const state = simulation.checkpoint(); Object.assign(state.player, pose, { vx:0, vy:0, vz:0 }); state.position = { x:state.player.x, y:state.player.y + (state.player.stance === 'crouched' ? .575 : .9), z:state.player.z }; simulation.restore(state); snapshot=simulation.snapshot(); yaw=state.player.yaw; pitch=state.player.pitch; presentation.reset(); }, weapon:()=>presentation.weaponSnapshot(), snapshot: () => simulation.snapshot(), view: () => ({ yaw: presentation.camera.rotation.y, pitch: presentation.camera.rotation.x, inputMode, pointerMode: lock.mode }), get mode() { return ui.mode; }, get locked() { return lock.locked; } };
    requestAnimationFrame(frame);
  } catch (error) { if (!disposed) {bootFailed=true;simulation?.dispose();simulation=undefined;snapshot=undefined;presentation?.dispose();presentation=undefined;lock.release();ui.pause();ui.error(`사격장을 준비하지 못했어요. ${error.message}`); } }
}
function dispose() {
  if (disposed) return;
  disposed = true; if(import.meta.env.DEV)delete window.fpsPrototype;lock.dispose(); clearInput(); simulation?.dispose(); presentation?.dispose(); ui.dispose();
  for (const [type, handler] of listeners) removeEventListener(type, handler);
  document.removeEventListener('visibilitychange', visibility);
  canvas.removeEventListener('mousedown', mouseDown); canvas.removeEventListener('contextmenu', contextMenu);
}
const listeners = [['wheel', wheel], ['keydown', keyDown], ['keyup', keyUp], ['mousemove', mouseMove], ['mouseup', mouseUp], ['resize', resize], ['blur', pause], ['pagehide', dispose]];
for (const [type, handler] of listeners) addEventListener(type, handler, type === 'wheel' ? { passive: false } : undefined);
document.addEventListener('visibilitychange', visibility);
canvas.addEventListener('mousedown', mouseDown); canvas.addEventListener('contextmenu', contextMenu);
if(onLeave)lock.request(true);
void boot();
return dispose;
}
