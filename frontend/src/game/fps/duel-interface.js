import { getWeapon } from './weapons.js';
import { weaponChoices, weaponSlots, chargeMarkup, updateWeapon, setWeaponAim } from './interface.js';
import { mapChoices, getFpsMap } from './maps.js';
const TEXT = {
  lobby: ['골목에서 만나요', '익숙한 골목에서 친구와 먼저 3킬을 달성해요.'],
  waiting: ['친구를 기다려요', '친구에게 아래 방 코드를 알려 주세요. 두 명이 모이면 대전을 시작해요.'],
  ready: ['대전 준비 완료', '경기는 이미 시작됐어요. 준비되면 골목으로 들어가요.'],
  pause: ['잠깐 쉬어가기', '메뉴를 열어도 온라인 경기는 계속돼요.'],
  dead: ['다시 만날 준비 중', '잠시 뒤 같은 골목에서 다시 시작해요.'],
  result: ['한 판이 끝났어요', '둘 다 재경기에 동의하면 같은 방에서 다시 시작해요.'],
  reconnecting: ['연결을 다시 찾는 중', '연결이 복구될 때까지 경기를 잠시 멈췄어요.'],
};

export class FpsDuelInterface {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    this.stack = ['lobby'];
    this.room = null;
    this.busy = false;
    root.classList.add('battle-ui', 'fps-duel-ui');
    root.innerHTML = `
      <div class="fps-scope" aria-hidden="true"><div class="fps-scope-lens"><i></i><b></b><span>스코프</span></div></div><div class="fps-hud" aria-label="온라인 대전 정보">
        <header class="fps-top"><div class="fps-brand"><span class="fps-seal">동</span><div>동글스울<small>골목 1:1 대전</small></div></div><div class="fps-duel-score" aria-label="대전 점수"><span data-my-name>나</span><strong data-my-score>0</strong><i>:</i><strong data-peer-score>0</strong><span data-peer-name>친구</span></div><span class="fps-session" data-connection>서버 연결 준비</span></header>
        <div class="fps-location"><span>01</span><div>느티나무 골목<small data-round>3킬 선승 · 게스트 대전</small></div></div>
        <div class="fps-reticle" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div><div class="fps-hit" aria-hidden="true">×</div><div class="fps-duel-damage" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="fps-feedback" role="status" aria-live="polite"></div>
        <footer class="fps-bottom">${weaponSlots()}<div class="fps-controls"><span><kbd>WASD</kbd> 이동</span><span><kbd>SPACE</kbd> 점프</span><span><kbd>C</kbd> 앉기</span><span data-reload-control><kbd>R</kbd> <span data-reload-action>장전</span></span><span><kbd>ESC</kbd> 메뉴</span></div><section class="fps-weapon" aria-label="무기 탄약"><small><span data-weapon-name>DS-01 라이플</span><span data-weapon-mode>자동</span></small><div><strong data-ammo>30</strong><span class="fps-ammo-divider">/</span><span data-reserve>150</span></div><small data-capacity><span data-capacity-label>탄창 용량 </span><span data-magazine-size>30</span></small>${chargeMarkup}<div class="fps-reload-track"><i></i></div><small data-weapon-state>오른쪽 클릭을 누르면 정밀 조준</small></section></footer>
      </div>
      <div class="fps-screen" role="dialog" aria-modal="true" aria-labelledby="fps-title"><div class="fps-menu fps-duel-menu"><span class="fps-eyebrow">DONGLE SEOUL · DUEL 01</span><h1 id="fps-title"></h1><p class="fps-intro"></p>
        <form class="fps-duel-lobby" data-lobby><label>내 이름<input name="name" maxlength="16" autocomplete="nickname" value="골목 주민" required></label><button class="battle-ui-button" data-ui-action="primary" type="button" data-action="create" disabled>방 만들기</button><div class="fps-duel-divider">친구 방에 들어가기</div><label>방 코드<input name="code" maxlength="6" autocomplete="off" placeholder="예: ABC123" pattern="[A-Za-z0-9]{6}"></label><button class="battle-ui-button" type="submit" data-action="join" disabled>참가하기</button></form>
        <section class="fps-duel-room" data-room hidden><small>친구에게 알려 줄 방 코드</small><output data-room-code></output><button class="battle-ui-button" type="button" data-action="copy">방 코드 복사</button><p data-roster></p></section>
        <div class="fps-duel-countdown" data-countdown hidden></div><div class="fps-duel-result" data-result hidden></div>
        <div class="fps-weapon-choices" role="group" aria-label="무기 선택">${weaponChoices()}</div><div class="fps-menu-actions"><button type="button" data-action="enter" hidden>대전 들어가기</button><button type="button" data-action="rematch" hidden>재경기 동의</button><button type="button" data-action="leave" hidden>방 나가기</button></div>
        <p class="fps-menu-note">게스트 대전 · 계정 기록과 보상 없음</p><a class="fps-return" href="/fps-prototype.html">혼자 연습하기 ↗</a><a class="fps-return" href="/battle-play.html">기존 배틀로얄 ↗</a><p class="fps-error" role="alert"></p>
      </div></div>`;
    this.screen = root.querySelector('.fps-screen');
    this.menu = root.querySelector('.fps-menu');
    root.querySelector('.fps-hud').append(root.querySelector('[data-charge-hud]'));
    this.controls = Object.fromEntries([...root.querySelectorAll('[data-action]')].map(node => [node.dataset.action, node]));
    this.lobby = root.querySelector('[data-lobby]');
    this.lobby.insertAdjacentHTML('afterbegin', mapChoices(actions.mapId));
    this.mapSelect = root.querySelector('[data-map-choice]');
    this.mapChange = () => actions.selectMap?.(this.mapSelect.value);
    this.mapSelect.addEventListener('change', this.mapChange);
    this.setMap(actions.mapId || 'alley');
    this.click = event => {
      const choice = event.target.closest('[data-weapon-choice]')?.dataset.weaponChoice;
      if (choice) { this.setWeaponChoice(choice); actions.selectWeapon?.(choice); return; }
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (!action || action === 'join') return;
      if (action === 'copy') {
        navigator.clipboard?.writeText(this.room?.roomCode || '').then(() => this.message('방 코드를 복사했어요.')).catch(() => this.message('방 코드를 선택해서 복사해 주세요.'));
      } else this.act(action);
    };
    this.submit = event => { event.preventDefault(); this.act('join'); };
    this.key = event => {
      if (this.mode === 'playing') return;
      if (event.code !== 'Tab' && !['ArrowDown','ArrowUp'].includes(event.code)) return;
      if (event.code !== 'Tab' && ['INPUT','SELECT'].includes(event.target.tagName)) return;
      const controls = this.focusable();
      if (!controls.length) return;
      event.preventDefault();
      const direction = event.shiftKey || event.code === 'ArrowUp' ? -1 : 1;
      controls[(controls.indexOf(document.activeElement) + direction + controls.length) % controls.length].focus();
    };
    root.addEventListener('click', this.click);
    this.lobby.addEventListener('submit', this.submit);
    root.addEventListener('keydown', this.key);
    this.show();
  }
  get mode() { return this.stack.at(-1); }
  focusable() { return [...this.menu.querySelectorAll('button:not(:disabled),input,select:not(:disabled),a')].filter(node => node.getClientRects().length); }
  setMap(id) {
    const arena = getFpsMap(id);
    if (!arena) return;
    this.mapSelect.value = id;
    this.root.querySelector('.fps-location > div').firstChild.textContent = arena.label;
    const panels = arena.solids.filter(solid => solid.destructible === true).length;
    this.root.querySelector('.fps-menu-note').textContent = panels ? `표시 벽 ${panels}곳은 기관총으로 파괴 가능 · 게스트 대전` : '게스트 대전 · 계정 기록과 보상 없음';
    this.root.querySelector('a[href^="/fps-prototype.html"]').href = `/fps-prototype.html?map=${id}`;
  }
  act(action, mode = 'mouse') {
    if (this.busy) return;
    const name = this.lobby.elements.name.value.trim() || '골목 주민';
    const code = this.lobby.elements.code.value.trim().toUpperCase();
    if (action === 'join' && !/^[A-Z0-9]{6}$/.test(code)) { this.error('방 코드 6자리를 확인해 주세요.'); this.lobby.elements.code.focus(); return; }
    if (action === 'create' || action === 'join') this.actions[action](name, code, this.mapSelect.value);
    else this.actions[action]?.(mode);
  }
  ready() { this.controls.create.disabled = false; this.controls.join.disabled = false; this.controls.create.focus(); }
  setBusy(value) { this.busy = value; this.controls.create.disabled = value; this.controls.join.disabled = value; this.mapSelect.disabled = value; }
  prefill(code) { this.lobby.elements.code.value = /^[A-Z0-9]{6}$/i.test(code || '') ? code.toUpperCase() : ''; }
  error(message) { this.root.querySelector('.fps-error').textContent = message; }
  message(message) {
    this.root.querySelector('.fps-feedback').textContent = message;
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => { this.root.querySelector('.fps-feedback').textContent = '';this.root.classList.remove('has-hit'); }, 1000);
  }
  setWeaponChoice(id) {
    if (!getWeapon(id)) return;
    this.desiredWeaponId = id;
    this.root.querySelectorAll?.('[data-weapon-choice]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.weaponChoice === id)));
  }
  setAim(value) { setWeaponAim(this.root, value); }
  pause() { if (['playing','ready','dead'].includes(this.mode)) { this.stack.push('pause'); this.show(); } }
  accept(room, id, captured, status = 'online') {
    this.room = room;
    if (room?.mapId) this.setMap(room.mapId);
    this.playerId = id;
    const me = room?.players.find(player => player.id === id), peer = room?.players.find(player => player.id !== id);
    const wasPaused = this.mode === 'pause';
    let mode = !room ? 'lobby' : room.phase === 'waiting' ? 'waiting' : room.phase === 'finished' ? 'result' : room.pausedForReconnect || status !== 'online' ? 'reconnecting' : me?.hp <= 0 ? 'dead' : captured ? 'playing' : 'ready';
    this.stack = [mode];
    if (wasPaused && ['playing','ready','dead'].includes(mode)) this.stack.push('pause');
    this.root.querySelector('[data-connection]').textContent = room ? `${status === 'online' ? '접속 중' : '다시 연결 중'} · ${room.roomCode}` : '게스트 대전';
    if (me) {
      this.root.querySelector('[data-my-name]').textContent = me.name;
      this.root.querySelector('[data-peer-name]').textContent = peer?.name || '친구';
      this.root.querySelector('[data-my-score]').textContent = me.kills;
      this.root.querySelector('[data-peer-score]').textContent = peer?.kills || 0;
      if ((this.damageEpoch !== undefined && this.damageEpoch !== room.epoch) || (this.wasDead !== undefined && this.wasDead !== (me.hp <= 0))) this.clearDamage();
      this.damageEpoch = room.epoch;
      this.wasDead = me.hp <= 0;
      const rifle = me.actor.rifle;
      updateWeapon(this.root, rifle);
      this.root.style.setProperty('--reload-progress', String(rifle.reloadProgress));
      this.root.querySelector('[data-round]').textContent = `${room.winKills}킬 선승 · ${room.epoch}번째 경기`;
      this.root.querySelector('[data-countdown]').textContent = `${Math.max(0, Math.ceil(me.respawnIn || 0))}초 뒤 리스폰`;
      this.root.querySelector('[data-result]').textContent = `${room.winnerId === null ? '무승부예요!' : room.winnerId === id ? '내가 이겼어요!' : '다음에는 이겨봐요!'} ${me.kills} : ${peer?.kills || 0}`;
      const voted = room.rematchVotes.includes(id);
      this.controls.rematch.disabled = voted;
      this.controls.rematch.textContent = voted ? '상대방 동의를 기다리는 중' : '재경기 동의';
    }
    if (room) {
      this.root.querySelector('[data-room-code]').textContent = room.roomCode;
      this.root.querySelector('[data-roster]').textContent = room.players.map(player => `${player.name}${player.connected ? '' : ' · 재접속 중'}`).join(' / ');
    }
    this.show();
  }
  show() {
    const mode = this.mode, changed = mode !== this.shown;
    this.shown = mode;
    this.root.dataset.screen = mode;
    this.screen.hidden = mode === 'playing';
    if (mode === 'playing') return;
    const [title, intro] = TEXT[mode];
    this.root.querySelector('h1').textContent = title;
    this.root.querySelector('.fps-intro').textContent = intro;
    this.lobby.hidden = mode !== 'lobby';
    this.root.querySelector('[data-room]').hidden = mode !== 'waiting';
    this.root.querySelector('[data-countdown]').hidden = mode !== 'dead';
    this.root.querySelector('[data-result]').hidden = mode !== 'result';
    this.controls.enter.hidden = !['ready','pause'].includes(mode);
    this.controls.enter.textContent = mode === 'pause' ? '계속 대전하기' : '대전 들어가기';
    this.controls.rematch.hidden = mode !== 'result';
    this.controls.leave.hidden = mode === 'lobby' || mode === 'dead';
    this.screen.classList.toggle('is-dead-screen', mode === 'dead');
    if (changed) {
      const target = mode === 'lobby' ? this.controls.create : mode === 'waiting' ? this.controls.copy : mode === 'result' ? this.controls.rematch : this.controls.enter.hidden ? this.controls.leave : this.controls.enter;
      if (!target.hidden && !target.disabled) target.focus();
    }
  }
  consume(events, id) {
    for (const event of events) {
      if (event.type !== 'hit' || event.targetType !== 'player') continue;
      if (event.actorId === id) {
        this.root.classList.remove('has-hit'); void this.root.offsetWidth; this.root.classList.add('has-hit');
        this.message('명중');
      }
      if (event.targetId === id) {
        this.root.classList.remove('has-damage'); void this.root.offsetWidth; this.root.classList.add('has-damage');
        clearTimeout(this.damageTimer);
        this.damageTimer = setTimeout(() => this.clearDamage(), 900);
      }
    }
  }
  clearDamage() {
    clearTimeout(this.damageTimer);
    this.root.classList.remove('has-damage');
  }
  navigateGamepad(direction, confirm) {
    if (this.mode === 'playing') return;
    const controls = this.focusable();
    if (direction && controls.length) controls[(controls.indexOf(document.activeElement) + direction + controls.length) % controls.length].focus();
    if (confirm) {
      const action = document.activeElement?.dataset.action;
      if (action === 'enter' || action === 'battle-resume') this.act(action, 'gamepad');
      else document.activeElement?.click();
    }
  }
  dispose() {
    this.mapSelect.removeEventListener('change', this.mapChange);
    clearTimeout(this.messageTimer);
    this.clearDamage();
    this.root.removeEventListener('click', this.click);
    this.root.removeEventListener('keydown', this.key);
    this.lobby.removeEventListener('submit', this.submit);
    this.root.replaceChildren();
  }
}
