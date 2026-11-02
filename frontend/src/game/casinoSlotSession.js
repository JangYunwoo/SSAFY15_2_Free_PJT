const INITIAL_REELS = Object.freeze([7, 7, 7]);
const initial = () => ({ kind: 'slot', phase: 'READY', loading: true, busy: false, reels: [...INITIAL_REELS], result: null,
  serverResult: null, spinId: null, chipBalance: null, balanceVerified: false, error: null, recoverable: false });

export function slotPendingStorage(playerId, storage) {
  const key = `seoulisland.slot.pending:${playerId}`;
  return {
    get() { try { return (storage ?? globalThis.sessionStorage)?.getItem(key) ?? null; } catch { return null; } },
    set(value) { try { const target = storage ?? globalThis.sessionStorage; if (value) target?.setItem(key, value); else target?.removeItem(key); } catch {} },
  };
}

export function createCasinoSlotSession({ client, onState, onReveal = () => {}, newKey, owner = () => '', pending = slotPendingStorage('guest'), now = Date.now }) {
  let state = initial(), active = false, generation = 0, operationKey = pending.get(), spinFlight = null;
  const current = (token, identity) => active && token === generation && identity === owner();
  const publish = (patch) => { state = { ...state, ...patch }; if (active) onState(state); };
  const clearOperation = (expected = operationKey) => {
    if (operationKey !== expected) return;
    operationKey = null;
    if (pending.get() === expected) pending.set(null);
  };
  async function refreshBalance(token, identity) {
    try {
      const rules = await client.status();
      if (current(token, identity)) publish({ chipBalance: rules.chipBalance, balanceVerified: true, balanceError: null });
    } catch (error) {
      if (current(token, identity)) publish({ balanceVerified: false, balanceError: error.message || '현재 칩 잔액을 확인하지 못했어요.' });
    }
  }
  return {
    get state() { return state; },
    async open() {
      active = true;
      const token = ++generation, identity = owner();
      operationKey = pending.get();
      state = initial(); publish({});
      try {
        if (spinFlight) await spinFlight.catch(() => {});
        if (!current(token, identity)) return;
        const rules = await client.status();
        if (!current(token, identity)) return;
        const last = rules.lastSpin ?? null;
        if (operationKey && last?.idempotencyKey === operationKey) clearOperation();
        publish({ ...rules, phase: operationKey ? 'ERROR' : last ? 'RESULT' : 'READY', loading: false,
          reels: last?.reels ?? [...INITIAL_REELS], result: last, serverResult: null, balanceVerified: true,
          recoverable: !!operationKey, error: operationKey ? '이전 스핀의 결과를 확인해 주세요. 같은 요청으로 다시 확인하며 칩을 중복 차감하지 않아요.' : null });
      } catch (error) {
        if (current(token, identity)) publish({ phase: 'ERROR', loading: false, error: error.message || '슬롯 정보를 불러오지 못했어요.', recoverable: !!operationKey });
      }
    },
    close() { active = false; generation++; },
    async spin() {
      if (!active || state.loading || state.phase === 'SPINNING' || !operationKey && (!state.balanceVerified || state.chipBalance < state.wager)) return;
      const token = generation, identity = owner();
      operationKey ||= newKey(); pending.set(operationKey);
      const spinId = operationKey;
      publish({ phase: 'SPINNING', busy: true, result: null, serverResult: null, spinId, spinStartedAt: now(),
        resultReceivedAt: null, error: null, recoverable: false, balanceVerified: false, balanceError: null });
      try {
        const flight = client.spin(spinId);
        spinFlight = flight;
        const result = await flight;
        if (spinFlight === flight) spinFlight = null;
        if (identity !== owner()) return;
        clearOperation(spinId);
        if (!current(token, identity)) return;
        publish({ serverResult: result, resultReceivedAt: now() });
        await refreshBalance(token, identity);
      } catch (error) {
        spinFlight = null;
        if (!current(token, identity)) return;
        if (error.status >= 400 && error.status < 500 && ![401, 403, 408, 429].includes(error.status)) clearOperation();
        publish({ phase: 'ERROR', busy: false, serverResult: null, recoverable: !!operationKey,
          error: operationKey ? '결과를 받지 못했어요. 결과 확인을 누르면 같은 요청으로 확인해요. 칩은 중복 차감되지 않아요.' : error.message || '스핀을 시작하지 못했어요.' });
        await refreshBalance(token, identity);
      }
    },
    reveal(spinId) {
      if (!active || state.phase !== 'SPINNING' || state.spinId !== spinId || !state.serverResult) return;
      const result = state.serverResult;
      publish({ phase: 'RESULT', busy: false, reels: result.reels, result, serverResult: null });
      onReveal(result);
    },
    async refresh() { if (active) await refreshBalance(generation, owner()); },
  };
}
