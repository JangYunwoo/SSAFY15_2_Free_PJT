import { FpsDuelInterface } from './duel-interface.js';
import { updateWeapon, mountBattlePauseMenu } from './interface.js';
import { getFpsMap } from './maps.js';
import { closestBattleLoot } from './battle-play-state.js';
import { renderBattleMap, updateBattleHud, mountBattleVitals } from './battle-hud.js';
import {BattlePickupPrompt} from './battle-pickup-prompt.js';

const teamName = team => team === 1 ? '블루팀' : team === 2 ? '레드팀' : '';
const lootName = item => item.type === 'wallKit' ? '엄폐벽 키트' : item.type === 'gun' ? '보물상자' : item.type === 'heal' ? '구급상자' : '탄약';
const copy = {
  connecting: ['경기장으로 이동 중', '대기실 참가 정보를 확인하고 있어요.'],
  failed: ['경기에 연결할 수 없어요', '같은 대기실에서 다시 연결할 수 있어요.'],
  assembling: ['참가자를 기다리는 중', '다른 참가자가 경기장을 불러오고 있어요.'],
  pause: ['게임 메뉴', '메뉴를 열어도 경기는 계속됩니다.'],
  reconnecting: ['다시 연결하는 중', '연결되면 같은 경기로 돌아갑니다.'],
  result: ['경기 종료', ''],
};

export class FpsBattleInterface extends FpsDuelInterface {
  constructor(root, actions) {
    super(root, actions);
    this.root.classList.add('fps-battle-ui');
    this.root.querySelector('.fps-brand small').textContent = '배틀로얄';
    this.root.querySelector('.fps-eyebrow').textContent = '동글스울 레인저';
    this.root.querySelector('.fps-duel-score').innerHTML = '<strong data-survivors></strong><span data-battle-team></span>';
    this.root.querySelector('.fps-duel-score').setAttribute('aria-label','생존 인원과 내 팀');
    this.root.querySelector('.fps-location > span').remove();
    this.root.querySelector('.fps-controls').innerHTML = '<span><kbd>F</kbd> 줍기</span><span><kbd>H</kbd> 회복</span><span><kbd>C</kbd> 엎드리기</span><span><kbd>Ctrl</kbd> 웅크리기</span><span><kbd>1 · 2 · 3 · 4</kbd> 장비</span><span><kbd>G</kbd> 버리기</span><span data-reload-control><kbd>R</kbd> <span data-reload-action>장전</span></span><span><kbd>Esc</kbd> 메뉴</span>';
    mountBattleVitals(this.root);
    this.root.querySelector('.fps-weapon').insertAdjacentHTML('beforeend','<div class="fps-battle-slots" data-battle-slots></div>');
    this.root.querySelector('.fps-hud').insertAdjacentHTML('beforeend','<div class="fps-battle-pickup" hidden></div><nav class="fps-battle-observer" aria-label="관전 대상" hidden><button type="button" data-action="previous" aria-label="이전 관전 대상">‹</button><strong data-observed aria-live="polite"></strong><button type="button" data-action="next" aria-label="다음 관전 대상">›</button><button type="button" data-action="leave">나가기</button></nav>');
    this.controls.retry = document.createElement('button');
    this.controls.retry.type='button'; this.controls.retry.dataset.action='retry'; this.controls.retry.textContent='다시 연결';
    this.controls.enter.before(this.controls.retry);
    this.root.querySelector('.fps-weapon-choices').hidden = true;
    this.root.querySelector('.fps-hud').insertAdjacentHTML('beforeend',
      '<svg class="fps-battle-map" role="img" aria-label="안전지대와 내 위치"><g class="fps-battle-map-terrain"></g><circle class="fps-battle-zone"/><path class="fps-battle-marker" d="M 0 -8 L 5 5 L 0 3 L -5 5 Z"/></svg>');
    this.setMap(actions.mapId);
    this.root.querySelectorAll('.fps-return,.fps-menu-note,[data-weapon-slots]').forEach(node => { node.hidden = true; });
    this.root.querySelector('.fps-bottom').insertAdjacentHTML('beforeend',
      '<section class="fps-weapon" data-kit-panel hidden aria-label="설치 장비"><small>엄폐벽 키트</small><div><strong data-kit-count></strong>개</div></section>');
    this.kitPanel = this.root.querySelector('[data-kit-panel]');
    this.kitCount = this.kitPanel.querySelector('[data-kit-count]');
    this.kitHint = document.createElement('span');
    this.kitHint.className = 'fps-kit-hint';
    this.root.querySelector('.fps-hud').append(this.kitHint);
    this.kitHint.hidden = true;
    this.battleUiReady = true;
    this.pickupPrompt=new BattlePickupPrompt(this.root.querySelector('.fps-hud'),value=>this.actions.choosePickup?.(value));
    this.battlePause=mountBattlePauseMenu(this.screen);
    this.battlePause.querySelector('.fps-battle-pause-notice').textContent='경기는 계속됩니다. 메뉴 중에도 피해를 받습니다.';
    this.stack=['connecting'];this.show();
  }
  showWallKit(held, preview, valid, count, cooldown=0) {
    this.kitPanel.hidden = true;
    this.kitHint.hidden = !held;
    if (!held) return;
    const hint = cooldown>0 ? `엄폐벽 재사용 ${Math.ceil(cooldown)}초` : preview ? (valid ? '좌클릭 설치 · 우클릭 취소' : '설치할 바닥과 공간을 확인하세요 · 우클릭 취소') : '좌클릭 설치 · 우클릭 미리보기';
    if (this.kitHint.textContent !== hint) this.kitHint.textContent = hint;
    if (this.kitCount.textContent !== String(count)) this.kitCount.textContent = String(count);
  }
  ready() {}
  prefill() {}
  setMap(id) {
    const arena=getFpsMap(id);
    if(!arena)return;
    this.root.querySelector('.fps-location > div').firstChild.textContent=arena.label;
    renderBattleMap(this.root.querySelector('.fps-battle-map'),arena);
  }
  accept(room,id,captured,status) {
    this.room=room;this.playerId=id;
    const me=room?.players.find(p=>p.id===id);
    const mode=!me ? this.failed?'failed':'connecting' : room.phase==='finished'?'result' : status!=='online'?'reconnecting' : room.pausedForReconnect||room.phase!=='playing'?'assembling' : me.hp<=0?'spectating' : this.mode==='pause'?'pause' : 'playing';
    this.stack=[mode];
    if(me) {
      this.setMap(room.mapId);
      const count=room.players.filter(p=>p.hp>0&&!p.left).length;
      this.root.querySelector('[data-survivors]').textContent=`생존 ${count}/${room.players.length}`;
      this.root.querySelector('[data-battle-team]').textContent=teamName(me.team)||'개인전';
      this.root.querySelector('[data-connection]').textContent=status==='online'?'연결됨':'연결 확인 중';
      const subject=this.actions.observed?.()||me;
      const pose=subject.actor.player,zone=room.zone;
      if(zone){
        const outside=Math.hypot(pose.x-zone.x,pose.z-zone.z)-zone.radius;
        this.root.querySelector('[data-round]').textContent=outside>0?`안전지대까지 ${Math.ceil(outside)} m`:`안전지대 안 · 반경 ${Math.ceil(zone.radius)} m`;
      }
      const held=subject.weaponIds||[];
      this.root.querySelector('.fps-weapon').hidden=!this.kitPanel.hidden;
      const selected=subject===me?(this.actions.selectedSlot?.()??subject.selectedSlot):subject.selectedSlot;
      if(subject.weaponSlots?!!subject.weaponSlots[selected]:held.length)updateWeapon(this.root,subject.actor.rifle);
      else {this.root.querySelector('[data-weapon-name]').textContent='빈손';this.root.querySelector('[data-ammo]').textContent='—';this.root.querySelector('[data-reserve]').textContent='';}
      updateBattleHud(this.root,{hp:subject.hp,heals:subject.heals,healIn:subject.healIn,weaponIds:held,active:subject.actor.weaponId||subject.actor.rifle?.weaponId,kitHeld:selected===3,slotIds:subject.weaponSlots,selectedSlot:selected,wallKits:subject.wallKits,wallCooldown:subject.wallCooldown,pose,zone});
      const item=closestBattleLoot(room.loot,pose),prompt=this.root.querySelector('.fps-battle-pickup');
      prompt.hidden=mode!=='playing'||!item||!!subject.pickupOffer;
      if(!prompt.hidden)prompt.textContent=`F　${lootName(item)} 줍기`;
      const observer=this.root.querySelector('.fps-battle-observer');
      observer.hidden=mode!=='spectating';
      if(!observer.hidden){
        const observed=this.actions.observed?.();
        this.root.querySelector('[data-observed]').textContent=observed?`관전 중 · ${observed.name}`:'생존자를 기다리는 중';
        const single=this.actions.observerCount()<2;
        observer.querySelectorAll('button:not([data-action=leave])').forEach(button=>{button.disabled=single;});
      }
      const winner=room.gameMode==='team'?teamName(room.winnerTeam):room.players.find(p=>p.id===room.winnerId)?.name;
      this.root.querySelector('[data-result]').textContent=[winner&&winner+' 승리',me.placement>0&&`내 순위 ${me.placement}위`,`${me.kills||0}처치`].filter(Boolean).join(' · ');
    }
    this.show();
  }
  joinFailure(message) { this.failed=true;this.stack=['failed'];this.show();this.error(message); }
  setPickupOffer(offer,mode){this.pickupPrompt.show(offer,mode);}
  dispose(){this.pickupPrompt?.dispose();super.dispose();}
  pause() { if(this.mode==='playing'){this.stack=['pause'];this.show();} }
  resume() { if(this.mode==='pause'){this.stack=['playing'];this.show();} }
  focusable() { return this.mode==='pause'?[...this.battlePause.querySelectorAll('button:not(:disabled)')].filter(button=>!button.hidden):super.focusable(); }
  act(action,mode='mouse') {
    if(action==='battle-resume')this.actions.enter(mode);
    else if(action==='battle-settings')this.actions.onSettings();
    else if(action==='battle-leave')this.actions.leave();
    else if(action==='battle-guide'){this.actions.toggleGuide();this.show();}
    else super.act(action,mode);
  }
  show() {
    if(!this.battleUiReady)return;
    const mode=this.mode,changed=this.shown!==mode;
    this.shown=mode;this.root.dataset.screen=mode;
    this.screen.hidden=mode==='playing'||mode==='spectating';
    this.battlePause.hidden=mode!=='pause';this.menu.hidden=mode==='pause';
    if(mode==='pause'){
      this.screen.setAttribute('aria-label','게임 메뉴');this.screen.removeAttribute('aria-labelledby');
      this.battlePause.querySelector('[data-action=battle-guide]').textContent=`첫 경기 안내 ${this.actions.getGuide?.()!==false?'끄기':'켜기'}`;
      if(changed)this.battlePause.querySelector('[data-action=battle-resume]').focus();
      return;
    }
    this.screen.removeAttribute('aria-label');this.screen.setAttribute('aria-labelledby','fps-title');
    if(this.screen.hidden)return;
    const [title,intro]=copy[mode];
    this.root.querySelector('h1').textContent=title;this.root.querySelector('.fps-intro').textContent=intro;
    this.lobby.hidden=true;this.root.querySelector('[data-room]').hidden=true;
    this.root.querySelector('[data-countdown]').hidden=true;this.root.querySelector('[data-result]').hidden=mode!=='result';
    this.controls.enter.hidden=true;
    this.controls.retry.hidden=mode!=='failed';this.controls.rematch.hidden=mode!=='result';
    this.controls.rematch.textContent='같은 참가자와 재경기';
    this.controls.leave.hidden=false;
    if(changed){const target=[this.controls.enter,this.controls.retry,this.controls.rematch,this.controls.leave].find(button=>!button.hidden);target?.focus();}
  }
}
