// ============================================================
//  협동 건설 퀘스트: 화면 문구 · 시간 계산 (three.js 없이 테스트하는 순수 함수)
//  docs/designs/coop-build-quest.md "현장 상태별 E 동작"
// ============================================================

export const STAGE_NAMES = ['기초 공사', '철골·로비 공사', '유리 외벽 설치', '지붕·입구 마감', '완공'];

export function constructionView(state, now = Date.now()) {
  const visible = state?.status === 'PLAYING' || state?.status === 'FINISHED' && now < state.resetAt;
  let progress = visible && state.goal > 0 ? Math.max(0, Math.min(1, state.assembled / state.goal)) : 0;
  if(visible&&state.skillGame&&progress<1){
    progress=state.phase==='ROOF'?.82+.18*Math.max(0,Math.min(1,state.roofProgress||0)):
      .82*Math.max(0,Math.min(1,state.assembled/Math.max(1,state.goal-1)));
  }
  if(visible&&state.team&&state.buildStage&&progress<1){
    const stops=[0,.1,.27,.45,.78,.82,1],stage=state.buildStage;
    const i=Math.max(0,Math.min(5,stage.index));
    progress=stops[i]+(stops[i+1]-stops[i])*Math.max(0,Math.min(1,stage.progress||0));
  }
  return { progress, stage: Math.min(4, Math.floor(progress * 4)), complete: progress >= 1,
    ...(state?.skillGame&&state.phase==='ROOF'&&visible&&progress<1?{roofProgress:state.roofProgress||0}:{}),
    ...(state?.skillGame?{boosted:!!(visible&&state.phase==='ROOF'&&now<state.boostUntil&&progress<1)}:{}),
    working: visible && state.status === 'PLAYING' ? (state.slots || []).map(s => !!s.by) : [] };
}

// 조립 홀드 중 이만큼 움직이면 손을 뗀 것으로 보고 취소를 보냄 (서버도 따로 확인함)
export const HOLD_CANCEL_MOVE = 0.5;
export function holdMoved(hold,pos,inside=false) {
  return !inside&&!!hold&&Math.hypot(pos.x-hold.x,pos.z-hold.z)>HOLD_CANCEL_MOVE;
}
export function acceptSession(next,previous,dismissedSessionId) {
  return !next || next.sessionId!==dismissedSessionId &&
    !(previous?.sessionId===next.sessionId && next.serverNow<previous.serverNow);
}

// 현장 E 알약 문구. who = { online(서버 연결), member(로그인 회원), mine(내가 이 현장 판에 있음) }, now = 서버 시각(ms)
export function sitePrompt(site, who, now) {
  if (!site || !who.online) return '공사 현장 · 서버 연결이 필요해요';
  if (!who.member) return '공사 현장 · 로그인하면 참여할 수 있어요';
  if (who.mine) return `${site.name} · 공사 창 열기`;
  const s = site.session;
  if (!s) return `${site.name} · 공사 참여하기`;
  if (s.status === 'WAITING' || s.status === 'READY') {
    return s.players >= s.maxPlayers ? `일꾼이 꽉 찼어요 (${s.maxPlayers}/${s.maxPlayers})` : `${site.name} · 공사 참여 (${s.players}/${s.maxPlayers})`;
  }
  if (s.status === 'PLAYING') return `공사 진행 중 (${Math.max(1, Math.ceil(Math.max(0, s.endsAt - now) / 60000))}분 남음)`;
  return `${site.name} · 공사 참여하기`;
}

// 이 문구일 때 E 를 눌러도 아무 일도 안 하는가 (안내만)
export function promptBlocked(site, who) {
  if (!site || !who.online || !who.member) return true;
  if (who.mine) return false;
  const s = site.session;
  if (!s) return false;
  if (s.status === 'PLAYING') return true;
  return (s.status === 'WAITING' || s.status === 'READY') && s.players >= s.maxPlayers;
}

// 서버 시각 기준 남은 초 (offset = serverNow - 내 Date.now())
export function secondsLeft(until, offset, now = Date.now()) {
  if (!until) return 0;
  return Math.max(0, Math.ceil((until - (now + offset)) / 1000));
}

export function clock(secs) {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// 서버가 보낸 판(session)을 화면용으로 정리
export function panelView(session, myId, offset, now = Date.now()) {
  if (!session) return null;
  const players = (session.players || []).map((p) => ({
    ...p, me: p.playerId === myId,
    grace: p.graceEndsAt ? secondsLeft(p.graceEndsAt, offset, now) : 0,
  }));
  const me = players.find((p) => p.me) || null;
  const results = (session.results || []).map((r) => ({ ...r, me: r.playerId === myId }));
  return {
    sessionId: session.sessionId,
    siteId: session.siteId,
    status: session.status,
    team:!!session.team,
    players,
    me,
    minPlayers: session.minPlayers,
    maxPlayers: session.maxPlayers,
    countdown: session.status === 'READY' ? secondsLeft(session.startAt, offset, now) : 0,
    left: session.status === 'PLAYING' ? secondsLeft(session.endsAt, offset, now) : 0,
    goal: session.goal || 0,
    assembled: session.assembled || 0,
    skillGame:!!session.skillGame,phase:session.phase||'BUILD',roofProgress:session.roofProgress||0,
    shiftMinutes:session.shiftMinutes||0,shiftPlans:session.shiftPlans||[],host:session.hostId===myId,
    buildStages:session.buildStages||[],buildStage:session.buildStage||null,
    completedRounds:session.completedRounds||0,
    tourLeft:session.phase==='CELEBRATE'?secondsLeft(session.tourEndsAt||session.resetAt,offset,now):0,
    progress:constructionView(session,now+offset).progress,
    timingSlot:(session.slots||[]).find(s=>s.by===myId&&!s.hit)||null,serverOffset:offset,
    boostCharges:session.boostCharges||0,
    boostLeft:session.status==='PLAYING'?secondsLeft(session.boostUntil,offset,now):0,
    combo: session.status === 'PLAYING' && now + offset < session.comboExpiresAt ? session.combo || 0 : 0,
    comboLeft: session.status === 'PLAYING' ? secondsLeft(session.comboExpiresAt, offset, now) : 0,
    stock: session.stock || 0,
    slots:session.slots || [],carryMax:session.carryMax || 3,
    outcome: session.outcome || null,
    delta: session.delta || 0,
    results,
    myResult: results.find((r) => r.me) || null,
  };
}

export const OUTCOME_TEXT = { SUCCESS: '공사 성공!', TIMEOUT: '시간이 다 됐어요', ALL_LEFT: '모두 자리를 떠났어요',SHIFT_COMPLETE:'근무 완료!' };

// 조립 홀드 진행률 0~1 (서버 시각 기준)
export function holdProgress(slot, offset, now = Date.now()) {
  if (!slot?.by || !slot.since) return 0;
  return Math.min(1, Math.max(0, (now + offset - slot.since) / (slot.holdMs || 1)));
}

export function timingProgress(slot,offset=0,now=Date.now()){
  if(!slot?.by||!slot.timingMs)return 0;
  return Math.max(0,Math.min(1,(now+offset-slot.since)/slot.timingMs));
}
