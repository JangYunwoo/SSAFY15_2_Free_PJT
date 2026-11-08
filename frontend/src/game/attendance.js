// ============================================================
//  📅 14일 연속 출석 보상 (회원만) — 서버 attendance 가 규칙 · 보상을 정하고, 여기는 달력 상태만 든다
//   start(): 몽실 사장 인사가 끝난 주민이 섬에 들어오면 한 번 → 오늘 받을 칸이 있으면 달력을 자동으로 연다
//   claim(): [받기] → 퀘스트 완료 카드(onClaimed) · 냥 잔액(onCoins) · 옷이 생기면 옷장 다시 읽기(onItems)
// ============================================================

/** 받은 보상 → 퀘스트 완료 카드 (ui.questCompleted) — 정착 지원금 cityHallFundCard 와 같은 모양 */
export function attendanceCard(claimed) {
  const items = (claimed?.items || []).map((it) => it.name);
  const note = [...items, ...(claimed?.title ? [`칭호 '${claimed.title}'`] : [])].join(' · ') || null;
  return {
    icon: '📅', kicker: 'ATTENDANCE', heading: `${claimed?.day || 1}일째 출석!`,
    title: claimed?.day === 14 ? '14일 연속 출석 완주!' : '오늘의 출석 보상', coins: Number(claimed?.coins) || 0, note,
  };
}

/** 달력 칸 상태: 'done' 도장 · 'today' 오늘 받을 칸 · 'todayDone' 오늘 받은 칸 · 'later' 아직 */
export function cellState(view, day) {
  if (!view) return 'later';
  if (view.claimedToday && day === view.day) return 'todayDone';
  if (day <= view.stamped) return 'done';
  if (!view.claimedToday && day === view.day) return 'today';
  return 'later';
}

export function createAttendance({ api, onClaimed = () => {}, onCoins = () => {}, onItems = () => {} } = {}) {
  let state = { view: null, open: false, busy: false, error: null };
  const listeners = new Set();
  const set = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn(state); };
  const self = {
    started: false,
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async load() {
      try { set({ view: await api.view(), error: null }); } catch (e) { set({ error: e?.message || '출석 정보를 불러오지 못했어요' }); }
      return state.view;
    },
    /** 섬에 들어온 뒤 한 번: 읽고, 오늘 받을 게 있으면 달력을 연다 */
    async start() {
      if (self.started) return;
      self.started = true;
      const view = await self.load();
      if (view && !view.claimedToday) set({ open: true });
    },
    open() { set({ open: true }); if (!state.view) void self.load(); },
    close() { set({ open: false }); },
    async claim() {
      if (state.busy || state.view?.claimedToday) return null;
      set({ busy: true, error: null });
      try {
        const r = await api.claim();
        const { claimed, coinBalance, ...view } = r || {};
        set({ view, busy: false, open: false });
        if (Number.isFinite(coinBalance)) onCoins(coinBalance);
        if (claimed) {
          onClaimed(claimed);
          if (claimed.items?.length) onItems(claimed.items);
        }
        return claimed || null;
      } catch (e) {
        set({ busy: false, error: e?.message || '출석 보상을 받지 못했어요. 잠시 뒤 다시 눌러 주세요' });
        return null;
      }
    },
  };
  return self;
}
