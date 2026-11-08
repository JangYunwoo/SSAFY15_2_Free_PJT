// ============================================================
//  📅 14일 연속 출석 보상 (회원만) — 서버 attendance 가 규칙 · 보상을 정하고, 여기는 달력 상태만 든다
//   start(): 몽실 사장 인사가 끝난 주민이 섬에 들어오면 한 번 → 오늘 받을 칸이 있으면 달력을 자동으로 연다
//   claim(): [보상 받기] → 받은 것 팝업(received · 아이템 그림 + '~을 받았어요') · 효과음(onClaimed) · 냥 잔액(onCoins) · 옷이 생기면 옷장 다시 읽기(onItems)
// ============================================================

/** 한국어 목적격 조사: 받침 있으면 '을', 없으면 '를' (숫자 · 영어로 끝나면 읽는 소리로) */
export function objectJosa(word) {
  const last = String(word || '').trim().replace(/[)'"\]\s]+$/, '').slice(-1);
  if (!last) return '를';
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 ? '을' : '를';
  if (/[0-9]/.test(last)) return '013678'.includes(last) ? '을' : '를';
  return /[lmnr]/i.test(last) ? '을' : '를';
}

/** 받은 보상 → 팝업 줄 (아이템 · 냥 · 칭호 순): [{ kind: 'item' | 'coins' | 'title', id?, label }] */
export function receivedLines(claimed) {
  const lines = (claimed?.items || []).map((it) => ({ kind: 'item', id: it.id, label: it.name }));
  if (claimed?.coins > 0) lines.push({ kind: 'coins', label: `${Number(claimed.coins).toLocaleString()}냥` });
  if (claimed?.title) lines.push({ kind: 'title', label: `칭호 '${claimed.title}'` });
  return lines;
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
  let state = { view: null, open: false, busy: false, error: null, received: null };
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
    /** 받은 것 팝업 닫기 */
    dismiss() { set({ received: null }); },
    async claim() {
      if (state.busy || state.view?.claimedToday) return null;
      set({ busy: true, error: null });
      try {
        const r = await api.claim();
        const { claimed, coinBalance, ...view } = r || {};
        set({ view, busy: false, open: false, received: claimed || null });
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
