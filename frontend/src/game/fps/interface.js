import { reloadLabel } from './rifle-motion.js';
import { WEAPONS, WEAPON_IDS, WEAPON_MENU_GROUPS, nearbyWeaponIds, getWeapon } from './weapons.js';
import { mapChoices, getFpsMap } from './maps.js';
import { mountBattleHud, updateBattleHud } from './battle-hud.js';

export const chargeMarkup = '<div class="fps-charge" data-charge-hud hidden><label for="fps-bow-charge">당기는 힘 <span data-charge-label>준비</span></label><progress id="fps-bow-charge" data-charge max="1" value="0" aria-label="활 당기는 힘"></progress><small>왼쪽 클릭을 눌러 당기고 놓으면 발사</small></div>';

const shortcut = id => { const index = WEAPON_IDS.indexOf(id); return index < 10 ? String((index + 1) % 10) : ''; };
export const weaponChoices = (allowed = WEAPON_IDS) => `<p class="fps-weapon-hint">1~9·0 빠른 선택 · Q/E 또는 마우스 휠로 순환 · 게임패드 LB/RB</p>` + WEAPON_MENU_GROUPS.map(group => ({...group, ids: group.ids.filter(id => allowed.includes(id))})).filter(group => group.ids.length).map(group => `<section class="fps-weapon-group"><h3>${group.label}</h3><div>${group.ids.map(id => { const weapon = WEAPONS[id]; return `<button type="button" data-weapon-choice="${id}" aria-pressed="${id === 'rifle'}"><strong>${weapon.shortLabel}</strong><small>${weapon.modeLabel} · ${weapon.capacity ?? (weapon.ammoMode === 'reserve' ? weapon.reserve : weapon.magazineSize ?? '무제한')}${shortcut(id) ? ` · ${shortcut(id)}` : ''}</small></button>`; }).join('')}</div></section>`).join('');
const nearbyAllowed = (id, allowed) => { const index=allowed.indexOf(id),size=Math.min(5,allowed.length); return index < 0 ? [] : Array.from({length:size},(_,i)=>allowed[(index+i-Math.floor(size/2)+allowed.length)%allowed.length]); };
const slotMarkup = id => `<span data-weapon-slot="${id}" class="${id === 'rifle' ? 'is-active' : ''}"><b>${shortcut(id)}</b> ${WEAPONS[id].shortLabel}</span>`;
export const weaponSlots = () => `<div class="fps-weapon-slots" data-weapon-slots aria-label="장착 무기">${nearbyWeaponIds('rifle').map(slotMarkup).join('')}</div><span class="fps-weapon-pending" data-weapon-pending hidden></span>`;
export function mountBattlePauseMenu(screen) {
  const panel=document.createElement('section');panel.className='fps-battle-pause';panel.hidden=true;
  panel.innerHTML='<span>동글스울 · 함께 노는 경기장</span><h2>게임 메뉴</h2><p class="fps-battle-pause-notice">사격 연습 · 감도를 맞춘 뒤 바로 쏴보세요.</p><button type="button" data-action="battle-resume" class="fps-battle-pause-primary">계속하기</button><button type="button" data-action="battle-settings">플레이 설정</button><button type="button" data-action="battle-leave">멀티플레이 메인으로</button><button type="button" data-action="battle-guide"></button><p class="fps-battle-pause-help">이동 W / A / S / D · 왼쪽 클릭 발사 · 우클릭 조준 · 무기 교체</p><p class="fps-error" role="alert"></p>';
  screen.append(panel);return panel;
}
export function setWeaponAim(root, aim) {
  root.fpsAim = aim;
  const aiming = Boolean(aim && root.fpsAimMode !== 'none' && !root.fpsSwitching);
  root.classList.toggle('is-aiming', aiming);
  root.classList.toggle('is-scoped', Boolean(aiming && root.fpsAimMode === 'scope'));
}
export function updateWeapon(root, rifle) {
  const weapon = getWeapon(rifle.weaponId) || WEAPONS.rifle;
  const ammoMode = weapon.ammoMode || 'magazine';
  root.fpsSwitching = rifle.phase==='switching';
  root.fpsAimMode = weapon.aimMode || 'sights';
  setWeaponAim(root, Boolean(root.fpsAim));
  root.querySelector('[data-weapon-name]').textContent = weapon.label;
  root.querySelector('[data-weapon-mode]').textContent = weapon.modeLabel || (weapon.automatic ? '자동' : '단발');
  root.querySelector('[data-magazine-size]').textContent = weapon.capacity ?? (ammoMode === 'reserve' ? weapon.reserve : weapon.magazineSize);
  root.querySelector('[data-capacity-label]').textContent = weapon.ammoLabel ? `${weapon.ammoLabel} ${ammoMode === 'magazine' ? '탄창 용량' : '보유 한도'} ` : ammoMode === 'fuel' ? '연료 용량 ' : weapon.ammoKind === 'energycell' ? '셀 용량 ' : '탄창 용량 ';
  root.querySelector('[data-capacity]').hidden = ammoMode === 'none';
  root.querySelector('[data-reload-control]').hidden = ammoMode === 'none' || ammoMode === 'reserve';
  root.querySelector('[data-reload-action]').textContent = weapon.ammoLabel ? `${weapon.ammoLabel} 보충` : ammoMode === 'fuel' ? '연료 보충' : weapon.ammoKind === 'energycell' ? '셀 교체' : '장전';
  root.querySelector('[data-ammo]').textContent = ammoMode === 'none' ? '∞' : ammoMode === 'reserve' ? rifle.reserve : rifle.magazine;
  root.querySelector('[data-reserve]').textContent = ammoMode === 'none' || ammoMode === 'reserve' ? '' : rifle.reserve;
  root.querySelector('.fps-ammo-divider').hidden = ammoMode === 'none' || ammoMode === 'reserve';
  root.classList.toggle('is-empty', ammoMode !== 'none' && (ammoMode === 'reserve' ? rifle.reserve : rifle.magazine) === 0);
  root.classList.toggle('is-reloading', ammoMode !== 'none' && rifle.phase === 'reloading');
  root.classList.toggle('is-switching',root.fpsSwitching);
  root.querySelector('[data-weapon-state]').textContent = root.fpsSwitching ? reloadLabel(rifle) : ammoMode === 'reserve' ? rifle.reserve === 0 ? '폭탄이 없어요' : rifle.phase === 'preparing' ? '놓으면 던져요' : '눌렀다 놓아 던지기' : ammoMode === 'none' ? weapon.id === 'bow' ? reloadLabel(rifle) : '근접 공격' : ammoMode === 'fuel'
    ? rifle.phase === 'reloading' ? '연료를 보충하고 있어요' : rifle.magazine === 0 ? 'R을 눌러 연료를 보충해요' : '연료'
    : root.fpsAimMode === 'scope' && rifle.phase !== 'reloading' && rifle.magazine > 0 ? '오른쪽 클릭으로 스코프 조준' : reloadLabel(rifle);
  const chargeHud = root.querySelector('[data-charge-hud]');
  if (chargeHud) {
    const charging = rifle.phase === 'charging', full = charging && rifle.chargeProgress >= 1;
    chargeHud.hidden = weapon.id !== 'bow' || !charging || root.fpsUnarmed === true;
    chargeHud.classList.toggle('is-full', full);
    root.querySelector('[data-charge]').value = charging ? rifle.chargeProgress || 0 : 0;
    root.querySelector('[data-charge-label]').textContent = full ? '완충 · 놓아서 발사' : charging ? `${Math.round((rifle.chargeProgress || 0) * 100)}%` : '준비';
  }
  const slots = root.querySelector('[data-weapon-slots]');
  const pending = root.fpsSwitching ? rifle.transition?.toId : null;
  if (slots && slots.dataset.center !== weapon.id) {
    slots.innerHTML = nearbyAllowed(weapon.id,root.fpsAllowedWeapons || WEAPON_IDS).map(slotMarkup).join('');
    slots.dataset.center = weapon.id;
  }
  const pendingNode = root.querySelector('[data-weapon-pending]');
  if (pendingNode) { pendingNode.hidden = !pending || pending === weapon.id; pendingNode.textContent = pending && getWeapon(pending) ? `교체 중: ${getWeapon(pending).shortLabel}` : ''; }
  root.querySelectorAll?.('[data-weapon-slot]').forEach(node => {
    node.classList.toggle('is-active',node.dataset.weaponSlot===weapon.id);
    node.classList.toggle('is-pending',root.fpsSwitching && node.dataset.weaponSlot===rifle.transition?.toId);
  });
}

const COPY = {
  welcome: ['골목 사격장', '동글스울의 작은 골목에서, 한 발씩.'],
  pause: ['잠깐 쉬어가기', '준비되면 같은 자리에서 이어가요.'],
};

export class FpsInterface {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    root.fpsAllowedWeapons = actions.allowedWeaponIds || WEAPON_IDS;
    this.stack = [actions.skipWelcome ? 'playing' : 'welcome'];
    root.innerHTML = `
      <div class="fps-scope" aria-hidden="true"><div class="fps-scope-lens"><i></i><b></b><span>스코프</span></div></div><div class="fps-hud" aria-label="훈련 정보">
        <header class="fps-top"><div class="fps-brand"><span class="fps-seal">동</span><div>동글스울<small>골목 사격장</small></div></div><span class="fps-session">자유 훈련 <i></i> LOCAL</span></header>
        <div class="fps-location"><span>01</span><div>느티나무 골목<small>무기 기초 훈련</small></div></div>
        <div class="fps-reticle" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div>
        <div class="fps-hit" aria-hidden="true">×</div>
        <div class="fps-feedback" role="status" aria-live="polite"></div>
        <footer class="fps-bottom"><div class="fps-bottom-left"><div class="fps-score"><small>명중 / 발사</small><strong data-score>0 <span>/ 0</span></strong><small><span data-kills>0</span>개 표적 완료</small></div>${weaponSlots()}</div><div class="fps-controls"><span><kbd>WASD</kbd> 이동</span><span><kbd>SPACE</kbd> 점프</span><span><kbd>C</kbd> 앉기</span><span data-reload-control><kbd>R</kbd> <span data-reload-action>장전</span></span><span><kbd>ESC</kbd> 쉬기</span></div><div class="fps-weapon"><small><span data-weapon-name>DS-01 라이플</span><span data-weapon-mode>자동</span></small><div><strong data-ammo>30</strong><span class="fps-ammo-divider">/</span><span data-reserve>150</span></div><small data-capacity><span data-capacity-label>탄창 용량 </span><span data-magazine-size>30</span></small>${chargeMarkup}<div class="fps-reload-track"><i></i></div><small data-weapon-state>오른쪽 클릭을 누르면 정밀 조준</small></div></footer>
      </div>
      <div class="fps-screen" role="dialog" aria-modal="true" aria-labelledby="fps-title"><div class="fps-menu"><span class="fps-eyebrow">DONGLE SEOUL · FIELD NOTES 01</span><h1 id="fps-title"></h1><p class="fps-intro"></p><div class="fps-menu-rule"></div><div class="fps-lessons"><p><span>01</span> 마우스로 둘러보고, 오른쪽 클릭으로 조준해요.</p><p><span>02</span> 왼쪽 클릭으로 공격해요.</p><p><span>03</span> 상자를 뛰어넘고, C를 눌러 엄폐해요.</p></div><div class="fps-weapon-choices" role="group" aria-label="무기 선택">${weaponChoices(actions.allowedWeaponIds)}</div><div class="fps-menu-actions"><button type="button" data-action="play" disabled>사격장 준비 중…</button><button type="button" data-action="reset">처음부터 연습</button></div><p class="fps-menu-note">혼자 연습하는 프로토타입 · 대전 기록과 보상 없음</p><a class="fps-return" href="/battle-play.html">배틀로얄로 돌아가기 ↗</a><p class="fps-error" role="alert"></p></div></div>`;
    this.screen = root.querySelector('.fps-screen');
    this.menu = root.querySelector('.fps-menu');
    root.querySelector('.fps-hud').append(root.querySelector('[data-charge-hud]'));
    if (actions.battleHud) {
      mountBattleHud(root,getFpsMap(actions.mapId));
      this.battleKitHint=document.createElement('span');this.battleKitHint.className='fps-kit-hint';this.battleKitHint.hidden=true;root.querySelector('.fps-hud').append(this.battleKitHint);
    }
    if (actions.onSettings) {
      this.battlePause = mountBattlePauseMenu(this.screen);
    }
    this.menu.querySelector('.fps-menu-rule').insertAdjacentHTML('afterend', mapChoices(actions.mapId));
    this.mapSelect = root.querySelector('[data-map-choice]');
    if(actions.onLeave){
      this.mapSelect.closest('label').hidden=true;
      const back=this.menu.querySelector('.fps-return');
      back.textContent='연습 종료 · 로비로';back.onclick=e=>{e.preventDefault();actions.onLeave();};
    }
    this.mapChange = () => actions.selectMap?.(this.mapSelect.value);
    this.mapSelect.addEventListener('change', this.mapChange);
    const arena = getFpsMap(actions.mapId);
    if (arena?.size > 100) {
      root.querySelector('.fps-location > div').firstChild.textContent = arena.label;
      root.querySelector('.fps-brand small').textContent = arena.theme==='yard'?'옛 경기장':'정원 사격장';
      const panels = arena.solids.filter(solid => solid.destructible === true).length;
      root.querySelector('.fps-menu-note').textContent = `기관총으로 파괴 가능한 표시 벽 ${panels}곳 · 다른 엄폐물은 견고해요`;
    }
    this.play = root.querySelector('[data-action=play]');
    this.reset = root.querySelector('[data-action=reset]');
    this.feedback = root.querySelector('.fps-feedback');
    this.onClick = event => {
      const choice = event.target.closest('[data-weapon-choice]')?.dataset.weaponChoice;
      if (choice) { this.setWeaponChoice(choice); actions.selectWeapon?.(choice); return; }
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'battle-resume') actions.play();
      if (action === 'battle-settings') actions.onSettings();
      if (action === 'battle-leave') actions.onLeave();
      if (action === 'battle-guide') { actions.toggleGuide(); this.show(); }
      if (action === 'play') actions.play();
      if (action === 'reset') actions.reset();
    };
    this.onKey = event => {
      if (this.mode === 'playing') return;
      const controls = [...(this.mode === 'pause' && this.battlePause ? this.battlePause : this.menu).querySelectorAll('button:not(:disabled), select, a')].filter(node => !node.hidden);
      if (event.target.tagName === 'SELECT' && event.code !== 'Tab') return;
      const index = controls.indexOf(document.activeElement);
      if (['ArrowDown', 'ArrowUp', 'Tab'].includes(event.code)) {
        event.preventDefault();
        const delta = event.code === 'ArrowUp' || event.shiftKey ? -1 : 1;
        controls[(index + delta + controls.length) % controls.length]?.focus();
      }
    };
    root.addEventListener('click', this.onClick);
    root.addEventListener('keydown', this.onKey);
    this.show();
  }
  get mode() { return this.stack.at(-1); }
  ready() { this.play.disabled = false; this.show(); }
  show() {
    const mode = this.mode;
    this.screen.hidden = mode === 'playing';
    this.root.dataset.screen = mode;
    if (this.battlePause) {
      this.battlePause.hidden = mode !== 'pause';
      this.menu.hidden = mode === 'pause';
      this.screen.setAttribute('aria-label', mode === 'pause' ? '게임 메뉴' : '');
      if (mode === 'pause') this.screen.removeAttribute('aria-labelledby');
      else this.screen.setAttribute('aria-labelledby', 'fps-title');
      if (mode === 'pause') {
        this.battlePause.querySelector('[data-action=battle-guide]').textContent = `첫 경기 안내 ${this.actions.getGuide()?'끄기':'켜기'}`;
        this.battlePause.querySelector('[data-action=battle-resume]').focus();
        return;
      }
    }
    if (mode === 'playing') return;
    const arena = getFpsMap(this.actions.mapId);
    const [title, intro] = mode === 'welcome' && arena?.size > 100 ? [arena.label, '경기장을 탐색하며 엄폐와 사격을 연습해요.'] : COPY[mode];
    this.root.querySelector('h1').textContent = title;
    this.root.querySelector('.fps-intro').textContent = intro;
    this.reset.hidden = mode === 'welcome';
    if (!this.play.disabled) this.play.textContent = mode === 'welcome' ? '사격장 들어가기' : '계속 연습하기';
    this.play.focus();
  }
  start() { this.stack = ['playing']; this.show(); }
  pause() { if (this.mode === 'playing') { this.stack.push('pause'); this.show(); } }
  resume() { if (this.mode === 'pause') this.stack.pop(); else this.stack = ['playing']; this.show(); }
  error(message) { this.root.querySelectorAll('.fps-error').forEach(node=>{node.textContent=message;}); }
  setWeaponChoice(id) {
    if (!getWeapon(id) || (this.actions.allowedWeaponIds && !this.actions.allowedWeaponIds.includes(id))) return;
    this.desiredWeaponId = id;
    this.root.querySelectorAll('[data-weapon-choice]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.weaponChoice === id)));
  }
  setAim(aim) { setWeaponAim(this.root, aim); }
  updateBattleKit({count,cooldown,held,preview,valid}) {
    this.battleKit={count,cooldown,held};
    this.battleKitHint.hidden=!held;
    if(held)this.battleKitHint.textContent=cooldown>0?`엄폐벽 재사용 ${Math.ceil(cooldown)}초`:preview?(valid?'좌클릭 설치 · 우클릭 취소':'설치할 바닥과 공간을 확인하세요 · 우클릭 취소'):'좌클릭 설치 · 우클릭 미리보기';
  }
  update(snapshot) {
    const selectedSlot=this.actions.battleSlot?.(),slotIds=this.actions.battleSlots?.();
    const unarmed=!!slotIds && (selectedSlot===3 || !slotIds[selectedSlot]);
    this.root.fpsUnarmed=unarmed;
    updateWeapon(this.root, snapshot.rifle);
    if(unarmed){this.setAim(false);this.root.querySelector('[data-weapon-name]').textContent=selectedSlot===3?'베리어':'빈손';for(const selector of ['[data-ammo]','[data-reserve]','[data-weapon-mode]','[data-weapon-state]'])this.root.querySelector(selector).textContent='';this.root.querySelector('[data-capacity]').hidden=true;this.root.querySelector('.fps-ammo-divider').hidden=true;}
    if (this.actions.battleHud) updateBattleHud(this.root,{hp:100,weaponIds:this.actions.battleWeapons(),active:snapshot.weaponId,pose:snapshot.player,wallKits:this.battleKit?.count||0,wallCooldown:this.battleKit?.cooldown||0,kitHeld:selectedSlot===3 || this.battleKit?.held||false,slotIds,selectedSlot});
    this.root.querySelector('[data-score]').innerHTML = `${snapshot.stats.hits} <span>/ ${snapshot.stats.shots}</span>`;
    this.root.querySelector('[data-kills]').textContent = snapshot.stats.kills;
  }
  consume(events, snapshot) {
    if (!events.length) return;
    if (events.some(event => event.type !== 'reload-progress')) this.update(snapshot);
    for (const event of events) {
      if (event.type === 'reload-start') this.root.style.setProperty('--reload-progress', '0');
      if (event.type === 'reload-progress') { this.root.style.setProperty('--reload-progress', String(event.progress)); updateWeapon(this.root, snapshot.rifle); }
      if (event.type === 'hit') {
        this.root.classList.remove('has-hit');
        void this.root.offsetWidth;
        this.root.classList.add('has-hit');
        this.feedback.textContent = event.killed ? '표적 완료!' : '명중';
        clearTimeout(this.feedbackTimer);
        this.feedbackTimer = setTimeout(() => { this.feedback.textContent = '';this.root.classList.remove('has-hit'); }, 850);
      }
    }
  }
  navigateGamepad(direction, confirm) {
    if (this.mode === 'playing') return;
    const controls = [...(this.mode === 'pause' && this.battlePause ? this.battlePause : this.menu).querySelectorAll('button:not(:disabled), a')].filter(node => !node.hidden);
    if (direction) {
      const index = controls.indexOf(document.activeElement);
      controls[(index + direction + controls.length) % controls.length]?.focus();
    }
    if (confirm) {
      const action = document.activeElement?.dataset.action;
      if (action === 'play') this.actions.play('gamepad');
      else if (action === 'battle-resume') this.actions.play('gamepad');
      else if (action === 'reset') this.actions.reset('gamepad');
      else document.activeElement?.click();
    }
  }
  dispose() {
    this.mapSelect.removeEventListener('change', this.mapChange);
    clearTimeout(this.feedbackTimer);
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKey);
    this.root.replaceChildren();
  }
}
