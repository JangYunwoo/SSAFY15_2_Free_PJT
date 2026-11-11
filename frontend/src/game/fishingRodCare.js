// 무료 제자리 수리. 회원은 서버 시계·내구도가 기준이며 손님 체험만 메모리에서 처리한다.
export class FishingRodCare {
  constructor(fishing, getApi, { now = () => performance.now(), view = null } = {}) {
    this.fishing = fishing; this.getApi = getApi; this.now = now;
    this.guest = { durability: 60, maxDurability: 60, repairing: false, remainingMs: 0 };
    this.view = view || this.createView(fishing.hud);
    this.view.repair.onclick = () => { this.view.repair.blur?.(); void this.repair(); };
    this.session = 0;
  }

  createView(parent) {
    const box = parent.ownerDocument.createElement('div');
    box.className = 'sea-fishing-rod';
    box.innerHTML = '<span class="sea-fishing-rod-label" role="status"></span><progress max="60" value="60" aria-label="낚싯대 내구도"></progress><button type="button">무료 수리 · 2초</button>';
    parent.appendChild(box);
    return { box, label: box.querySelector('span'), progress: box.querySelector('progress'), repair: box.querySelector('button') };
  }

  open() {
    this.session++; this.active = true; this.busy = false; this.state = null; this.error = ''; this.notice = ''; this.repairPrompt = false;
    void this.load();
  }
  close() { this.session++; this.active = false; this.busy = false; this.repairPrompt = false; this.render(); }

  sync(state) {
    if (!state) return;
    this.state = state;
    if (state.repairing || state.durability >= 2) { this.repairPrompt = false; this.notice = ''; }
    this.restrictedUntil = this.now() + Math.max(0, Number(state.restrictionRemainingMs) || 0);
    this.readyAt = this.now() + Math.max(0, Number(state.remainingMs) || 0);
    this.warn = state.durability <= 20 && !state.repairing;
    this.render();
  }

  async request(action) {
    const session = this.session, api = this.getApi();
    this.busy = true; this.error = ''; this.render();
    try {
      const state = await action(api);
      if (session === this.session && this.active) this.sync(state);
    } catch (error) {
      if (session === this.session && this.active) this.error = error.message || '낚싯대 상태를 확인하지 못했어요';
    } finally {
      if (session === this.session && this.active) { this.busy = false; this.render(); }
    }
  }

  load() { return this.request(api => api ? api.rod() : this.guest); }
  canCast() { return !!this.state && !this.busy && !this.state.repairing && this.state.durability >= 2 && !this.error && !(this.restrictedUntil > this.now()); }

  async attemptCast() {
    if (!this.active || this.busy || !this.state || this.error) return;
    if (!this.state.repairing && this.state.durability < 2) { this.repairPrompt = true; this.render(); }
    if (this.restrictedUntil > this.now()) {
      this.fishing.message?.(`${this.restrictionText()}${this.repairPrompt ? ' · 강조된 수리 버튼을 눌러 주세요.' : ''}`);
      return;
    }
    if (this.state.repairing || this.state.durability >= 2) return;
    const session = this.session;
    const api = this.getApi();
    if (api) await this.request(() => api.rodAttempt());
    if (session !== this.session || !this.active) return;
    this.notice = this.restrictedUntil > this.now() ? this.restrictionText()
      : '낚싯대 내구도가 없어요. 강조된 수리 버튼을 눌러 무료로 수리해 주세요. 안내 후 10초 안에 5회 더 시도하면 낚시가 제한돼요.';
    this.fishing.message?.(this.notice);
    this.render();
  }

  restrictionText() {
    const seconds = Math.max(0,Math.ceil(((this.restrictedUntil || 0)-this.now())/1000));
    const left = seconds >= 60 ? `${Math.floor(seconds/60)}분 ${seconds%60}초` : `${seconds}초`;
    return `낚시 제한 · 남은 ${left} · 무료 수리는 할 수 있어요`;
  }

  async repair() {
    if (this.busy || !this.active || this.fishing.phase !== 'ready') return;
    if (!this.state || this.error) { await this.load(); return; }
    if (this.state.repairing) { if (this.now() >= this.readyAt) await this.finish(); return; }
    if (this.state.durability === this.state.maxDurability) return;
    const session = this.session;
    await this.request(api => {
      if (api) return api.repairRod();
      return this.guest = { ...this.guest, repairing: true, remainingMs: 2000 };
    });
    if (session === this.session && this.active && !this.error && this.state?.repairing) this.fishing.message?.('낚싯대를 수리하고 있어요. 잠시만 기다려 주세요.');
  }

  async finish() {
    const session = this.session;
    await this.request(api => {
      if (api) return api.finishRodRepair(this.state.repairId);
      return this.guest = { ...this.guest, durability: 60, repairing: false, remainingMs: 0 };
    });
    if (session === this.session && this.active && !this.error && this.state && !this.state.repairing && this.state.durability >= 2) {
      this.fishing.message?.(this.restrictedUntil > this.now() ? this.restrictionText() : '수리가 완료됐어요. 다시 낚시할 수 있어요.');
    }
  }

  caught(fish) {
    if (fish?.rod) this.sync(fish.rod);
    else if (!this.getApi()) { this.guest = { ...this.guest, durability: Math.max(0, this.guest.durability - 2) }; this.sync(this.guest); }
  }

  update() {
    if (!this.active) return;
    if (this.state?.repairing && !this.busy && !this.error && this.now() >= this.readyAt) void this.finish();
    this.render();
  }

  render() {
    const { box, label, progress, repair } = this.view, state = this.state;
    const remaining = Math.max(0, (this.readyAt || 0) - this.now());
    const restricted = !!state && this.restrictedUntil > this.now();
    const needsRepair = !!(this.active && this.repairPrompt && state && state.durability < 2 && !state.repairing && !this.error);
    label.textContent = this.error || (!state ? '낚싯대 확인 중…' : state.repairing ? `수리 중… ${(remaining / 1000).toFixed(1)}초` : `낚싯대 ${state.durability}/${state.maxDurability}${state.durability === 0 ? ' · 수리 필요' : this.warn ? ' · 내구도 부족' : ''}`);
    if (restricted) label.textContent += ` · ${this.restrictionText()}`;
    else if (state?.durability < 2 && this.notice && !state.repairing) label.textContent += ' · 반복 시도 주의';
    if (needsRepair) label.textContent += ' · 수리 버튼을 눌러 주세요';
    box.classList.toggle('low', !!this.warn || restricted);
    box.classList.toggle('repair-required', needsRepair);
    progress.max = state?.repairing ? 100 : state?.maxDurability ?? 60;
    progress.value = state?.repairing ? Math.min(100, Math.max(0, 100 - remaining / 20)) : state?.durability ?? 0;
    progress.setAttribute('aria-label', state?.repairing ? '낚싯대 수리 진행률' : '낚싯대 내구도');
    repair.textContent = this.error || !state ? '다시 확인' : state.repairing ? this.busy ? '수리 확인 중…' : remaining > 0 ? '수리 중…' : '수리 완료 확인' : needsRepair ? '🔧 무료 수리 · 2초' : '무료 수리 · 2초';
    repair.disabled = !!this.busy || this.fishing.phase !== 'ready' || (!this.error && (!!state?.repairing && remaining > 0 || !!state && state.durability === state.maxDurability));
  }
}
