import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { askText } from './adminDialog.js';
import { ECONOMY_TYPES, GOAL_TYPES, PERSONALITY_TYPES, SPEECH_TYPES, applyEconomy, applyGoals, applyPersonality, applySpeech, randomize, resolveGoals } from './agentCardOptions.js';
import { pickCandidate, toggleGoalKeepingOne } from './agentGeneratorUx.js';

// ============================================================
//  AI 에이전트 운영 화면 (로드맵 11단계)
//  표(검색 · 필터 · 정렬) → 줄을 누르면 오른쪽 상세 → 여러 명 고르면 아래 고정 명령창.
//  내부 코드(fishing · farming …)는 화면에 그대로 보이지 않게 한국어 이름으로.
// ============================================================

export const ACT_LABEL = {
  fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', sell: '물고기 팔기', casino: '카지노', together: '같이 놀기',
  story: '스토리', chat: '대화', home: '집에 가기',
};

/** 명령창 묶음: 생활 · 게임 · 이동 · 대화 · 휴식 · 자동 행동 */
export const COMMAND_GROUPS = [
  { group: '생활', items: [['fishing', '낚시'], ['farming', '농사'], ['sell', '물고기 팔기']] },
  { group: '게임', items: [['minigame', '미니게임'], ['casino', '카지노']] },
  { group: '이동', items: [['explore', '구경'], ['place', '장소로 이동']] },
  { group: '대화', items: [['chat', '말 걸기'], ['together', '같이 놀기']] },
  { group: '휴식', items: [['home', '집에 가기']] },
  { group: '자동 행동', items: [['story', '스토리 진행']] },
];

/** 명령 모드 */
export const MODES = [['once', '지금 한 번 실행'], ['prefer', '당분간 우선'], ['clear', '강제 지시 해제'], ['autonomous', '완전 자율']];
const ONCE_OK = new Set(['fishing', 'farming', 'minigame', 'explore', 'chat', 'home', 'place']);
const PREFER_OK = new Set(['fishing', 'farming', 'minigame', 'explore', 'casino', 'together', 'story', 'sell']);

const STATUS_WORD = { SELECTED: '선택함', STARTED: '시작함', RUNNING: '진행 중', DONE: '완료함', FAILED: '실패함', CANCELLED: '취소함' };
export const STAT_LABEL = { life: '생활', story: '스토리', minigame: '게임', social: '사교', explore: '탐험' };
const CONTENT_LABEL = { fishing: '낚시', farming: '농사', minigame: '미니게임', kart: '레이싱', chat: '수다', explore: '탐험', home: '집 꾸미기', casino: '카지노', story: '스토리', shopping: '쇼핑' };
const CASINO_LABEL = { never: '절대 안 함', rarely: '체험만', sometimes: '가끔', often: '적극적' };
const SPENDING_LABEL = { home: '집', car: '차', style: '옷', furniture: '가구', savings: '저축' };

export function placeLabel(place) {
  if (!place || place === '-') return '-';
  if (place === 'world') return '섬';
  if (place.startsWith('mini:')) return '미니게임 안';
  if (place.startsWith('shop:')) return '가게 안';
  if (place.startsWith('space:')) return '집 안';
  return place;
}

/** 생성 화면 프리셋: 모든 값을 고칠 수 있다 */
export const PRESETS = {
  생활형: { summary: '느긋한 생활인', speech: '부드러운 존댓말', talk: 40, risk: 25, saving: 70, casino: 'rarely', stats: { life: 75, story: 45, minigame: 25, social: 40, explore: 45 }, likes: ['farming', 'fishing', 'home'], dislikes: ['casino'], wish: '포근한 집', spending: ['home', 'furniture'] },
  게임형: { summary: '승부욕 강한 게이머', speech: '짧은 반말', talk: 45, risk: 60, saving: 40, casino: 'sometimes', stats: { life: 25, story: 40, minigame: 80, social: 40, explore: 50 }, likes: ['minigame', 'kart'], dislikes: ['farming'], wish: '레이싱 1등', spending: ['car', 'style'] },
  사교형: { summary: '말 많은 분위기 메이커', speech: '밝은 반말', talk: 80, risk: 50, saving: 35, casino: 'sometimes', stats: { life: 35, story: 40, minigame: 45, social: 80, explore: 60 }, likes: ['chat', 'explore'], dislikes: [], wish: '친구 많이 만들기', spending: ['style', 'furniture'] },
  '부자 지향형': { summary: '계산 빠른 저축가', speech: '차분한 존댓말', talk: 35, risk: 45, saving: 85, casino: 'never', stats: { life: 65, story: 50, minigame: 35, social: 30, explore: 35 }, likes: ['fishing', 'farming'], dislikes: ['casino'], wish: '아파트 장만', spending: ['savings', 'home'] },
  균형형: { summary: '이것저것 해 보는 사람', speech: '편한 반말', talk: 50, risk: 50, saving: 50, casino: 'rarely', stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, likes: ['fishing', 'minigame', 'explore'], dislikes: [], wish: '내 차 갖기', spending: ['car', 'style'] },
};

/** 설정 → 예상 행동 비율 (실행기 가중치와 같은 성향 → 활동 연결) */
export function expectedBehavior(card) {
  const s = card.stats || {};
  const w = {
    '낚시 · 농사': (Number(s.life) || 0) * (card.likes?.some((x) => ['fishing', 'farming'].includes(x)) ? 1.35 : 1),
    미니게임: Number(s.minigame) || 0,
    '같이 놀기 · 대화': Number(s.social) || 0,
    구경: Number(s.explore) || 0,
    스토리: Number(s.story) || 0,
  };
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const share = Object.entries(w).map(([k, v]) => [k, Math.round((v / total) * 100)]).sort((a, b) => b[1] - a[1]);
  const notes = [];
  if ((card.saving ?? 50) >= 70) notes.push('돈을 모았다가 크게 쓰는 편');
  if ((card.risk ?? 50) >= 70) notes.push('비싼 집 · 차를 노림');
  notes.push(`카지노 ${CASINO_LABEL[card.casino] || '체험만'}`);
  if ((card.talk ?? 50) >= 70) notes.push('말을 자주 검');
  return { share, notes };
}

function useBoard(setError) {
  const [board, setBoard] = useState(null);
  const load = useCallback(() => call('GET', '/admin/agents/board', null, null, 20_000).then(setBoard).catch((e) => setError(why(e))), [setError]);
  useEffect(() => { load(); }, [load]);
  return [board, load];
}

export function AgentConsole({ overview, onReload, error, setError, extra }) {
  const [board, loadBoard] = useBoard(setError);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('warnings');
  const [selected, setSelected] = useState(() => new Set());
  const [openId, setOpenId] = useState(null);
  const reload = () => { loadBoard(); onReload?.(); };
  const rows = useMemo(() => {
    let list = board?.agents || [];
    if (query.trim()) list = list.filter((a) => a.nickname.includes(query.trim()));
    if (filter === 'warn') list = list.filter((a) => (a.warnings || []).length);
    if (filter === 'online') list = list.filter((a) => a.status === '접속 중');
    if (filter === 'off') list = list.filter((a) => a.status !== '접속 중');
    const by = {
      warnings: (a, b) => (b.warnings?.length || 0) - (a.warnings?.length || 0),
      name: (a, b) => a.nickname.localeCompare(b.nickname, 'ko'),
      coins: (a, b) => (b.assets?.coins || 0) - (a.assets?.coins || 0),
      recent: (a, b) => String(b.lastActivityAt || '').localeCompare(String(a.lastActivityAt || '')),
    }[sort];
    return [...list].sort(by);
  }, [board, query, filter, sort]);
  const toggle = (id) => setSelected((before) => { const next = new Set(before); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const open = rows.find((a) => a.playerId === openId) || null;
  return (
    <div className="agent-console">
      {error && <p className="error">{error}</p>}
      <div className="row">
        <input aria-label="에이전트 검색" placeholder="이름 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="필터" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">전체</option><option value="warn">경고 있음</option><option value="online">접속 중</option><option value="off">접속 안 함 · 꺼짐</option>
        </select>
        <select aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="warnings">경고 많은 순</option><option value="name">이름순</option><option value="coins">돈 많은 순</option><option value="recent">최근 활동순</option>
        </select>
        <button type="button" className="ghost" onClick={reload}>새로고침</button>
        <span className="muted">{rows.length}명 · {selected.size}명 선택</span>
      </div>
      <div className="agent-layout">
        <div className="agent-table-wrap">
          <table className="agent-table">
            <thead><tr>
              <th><input type="checkbox" aria-label="전체 선택" checked={rows.length > 0 && rows.every((a) => selected.has(a.playerId))}
                onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((a) => a.playerId)) : new Set())} /></th>
              <th>이름</th><th>상태</th><th>위치</th><th>지금 행동</th><th>장기 목표</th><th>다음 목표</th><th>막힌 이유</th><th>최근 활동</th><th>자산</th><th>경고</th>
            </tr></thead>
            <tbody>{!board ? <tr><td colSpan={11} className="muted">불러오는 중…</td></tr> : rows.map((a) => (
              <tr key={a.playerId} className={a.playerId === openId ? 'on' : ''} onClick={() => setOpenId(a.playerId)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`${a.nickname} 선택`} checked={selected.has(a.playerId)} onChange={() => toggle(a.playerId)} /></td>
                <td><b>{a.nickname}</b></td>
                <td>{a.status}{a.forced ? ' · 지시 중' : ''}</td>
                <td>{placeLabel(a.place)}</td>
                <td>{a.doing}{a.waiting ? <small className="muted"> · {a.waiting}</small> : null}</td>
                <td>{a.longGoal || '-'}</td>
                <td>{a.nextGoal || '-'}</td>
                <td className={a.blocked ? 'error' : ''}>{a.blocked || '-'}</td>
                <td>{when(a.lastActivityAt)}</td>
                <td>{(a.assets?.coins ?? 0).toLocaleString('ko-KR')}냥 · 집 {a.assets?.homes ?? 0} · 차 {a.assets?.vehicles ?? 0}</td>
                <td>{(a.warnings || []).map((w) => <span key={w.code} className="warn-chip" title={w.cause}>{w.label}</span>)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {open && <DetailPanel row={open} overview={overview?.agents?.find((x) => x.playerId === open.playerId)} onClose={() => setOpenId(null)}
          onChanged={reload} setError={setError} extra={extra} />}
      </div>
      {selected.size > 0 && <CommandBar ids={[...selected]} names={rows.filter((a) => selected.has(a.playerId)).map((a) => a.nickname)}
        onDone={reload} onClear={() => setSelected(new Set())} setError={setError} />}
    </div>
  );
}

/** 여러 명 선택 시 화면 아래 고정 명령창 */
function CommandBar({ ids, names, onDone, onClear, setError }) {
  const [mode, setMode] = useState('once');
  const [hours, setHours] = useState(2);
  const send = async (activity) => {
    if (mode === 'once' && activity && !ONCE_OK.has(activity)) { setError('이 행동은 "당분간 우선"으로 지시해 주세요.'); return; }
    if (mode === 'prefer' && activity && !PREFER_OK.has(activity)) { setError('이 행동은 "지금 한 번 실행"으로 지시해 주세요.'); return; }
    let place = null;
    if (activity === 'place') { place = await askText('이동할 장소 ID (예: coex, noryangjin, gyeongbok)'); if (!place) return; }
    const label = MODES.find(([m]) => m === mode)[1];
    const reason = await askText(`${names.join(', ')}에게 "${label}${activity ? ` · ${ACT_LABEL[activity] || '장소 이동'}` : ''}" 지시하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    const body = { playerIds: ids, mode, reason: reason.trim() };
    if (activity === 'place') body.place = place.trim(); else if (activity) body.activity = activity;
    if (mode === 'prefer') body.hours = Number(hours) || 2;
    call('POST', '/admin/agents/command-mode', body).then(onDone).catch((e) => setError(why(e)));
  };
  const natural = async () => {
    const text = await askText('자연어로 지시하세요. 예: 모두 코엑스로 가서 구경해');
    if (!text) return;
    const reason = await askText('이 명령을 내리는 이유');
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents/command', { playerIds: ids, text: text.trim(), reason: reason.trim() }).then(onDone).catch((e) => setError(why(e)));
  };
  return (
    <div className="command-bar" role="region" aria-label="일괄 명령">
      <b>{ids.length}명</b>
      <select aria-label="명령 모드" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select>
      {mode === 'prefer' && <label>시간 <input type="number" min={1} max={24} value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 56 }} /></label>}
      {['once', 'prefer'].includes(mode) ? COMMAND_GROUPS.map((g) => (
        <span key={g.group} className="cmd-group"><small className="muted">{g.group}</small>
          {g.items.map(([id, label]) => <button type="button" className="ghost" key={id} onClick={() => send(id)}>{label}</button>)}</span>
      )) : <button type="button" onClick={() => send(null)}>{MODES.find(([m]) => m === mode)[1]}</button>}
      <button type="button" className="ghost" onClick={natural}>자연어 지시</button>
      <button type="button" className="ghost" onClick={onClear}>선택 해제</button>
    </div>
  );
}

function DetailPanel({ row, overview, onClose, onChanged, setError, extra }) {
  const [d, setD] = useState(null);
  const [align, setAlign] = useState(null);
  useEffect(() => {
    setD(null); setAlign(null);
    call('GET', `/admin/agents/${row.playerId}/detail`, null, null, 20_000).then(setD).catch((e) => setError(why(e)));
    call('GET', `/admin/agents/${row.playerId}/alignment`).then(setAlign).catch(() => {});
  }, [row.playerId, setError]);
  const runOnce = async (w) => {
    const reason = await askText(`${row.nickname}: "${w.label}" 추천 조치로 ${ACT_LABEL[w.run] || w.run} 한 번 실행하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents/command-mode', { playerIds: [row.playerId], mode: 'once', activity: w.run, reason: reason.trim() })
      .then(onChanged).catch((e) => setError(why(e)));
  };
  const goals = (d?.goals?.goals || []).filter((g) => ['ACTIVE', 'BLOCKED'].includes(g.status));
  const long = goals.find((g) => g.level === 'long');
  const mid = goals.find((g) => g.level === 'mid');
  const short = goals.find((g) => g.level === 'short');
  return (
    <aside className="agent-detail card" aria-label={`${row.nickname} 상세`}>
      <div className="row"><h3 style={{ margin: 0 }}>{row.nickname}</h3><span className="muted">{row.status} · {placeLabel(row.place)}</span>
        <button type="button" className="ghost" onClick={onClose}>닫기</button></div>
      <p><b>목표 사슬:</b> {long?.title || '장기 목표 없음'} → {mid?.title || '-'} → {short?.title || '-'} → 지금 {row.doing}{row.blocked ? <span className="error"> · 막힘: {row.blocked}</span> : null}</p>
      {(row.warnings || []).length > 0 && <div className="card inner warn">
        <b>행동 누락 감시</b>
        {row.warnings.map((w) => (
          <div key={w.code}>
            <details><summary>{w.label} — 원인 보기</summary><p className="muted">{w.cause}</p><p>추천 조치: {w.recommend}</p></details>
            <div className="row">{w.run && <button type="button" className="ghost" onClick={() => runOnce(w)}>한 번 실행</button>}
              <button type="button" className="ghost" onClick={() => extra?.tune(overview || row)}>성향 · 목표 수정</button></div>
          </div>
        ))}
      </div>}
      <p><b>콘텐츠 참여:</b> 오늘 {(row.coverage?.day || []).join(' · ') || '없음'} / 7일 {(row.coverage?.week || []).join(' · ') || '없음'} ({Math.round((row.coverage?.weekShare || 0) * 100)}%) · 한 번도 안 함: {(row.coverage?.never || []).join(' · ') || '없음'}</p>
      <p><b>자산:</b> {(row.assets?.coins ?? 0).toLocaleString('ko-KR')}냥 · 부채 {(row.assets?.debt ?? 0).toLocaleString('ko-KR')}냥 · 집 {row.assets?.homes ?? 0} · 차 {row.assets?.vehicles ?? 0} · 옷 {row.assets?.outfits ?? 0} · 가구 {row.assets?.furniture ?? 0} · 물고기 {row.assets?.fish ?? 0}</p>
      {!d ? <p className="muted">상세 불러오는 중…</p> : <>
        <h4>7일 활동 분포 <small className="muted">성향과 실제 행동 일치도 {align ? `${Math.round(align.score * 100)}%` : '-'}</small></h4>
        <div className="bars">{(d.week || []).map((x) => (
          <div key={x.activity} className="bar-row"><span>{x.activity}</span><span className="bar" style={{ width: `${Math.min(100, Number(x.done) * 6)}%` }} /><small>{x.done}번{x.failed ? ` · 실패 ${x.failed}` : ''}</small></div>
        ))}</div>
        <h4>최근 24시간</h4>
        <table><thead><tr><th>시각</th><th>행동</th><th>상태</th><th>이유</th></tr></thead>
          <tbody>{(d.timeline || []).slice(0, 20).map((t, i) => (
            <tr key={i}><td>{when(t.at)}</td><td>{t.activity}</td><td>{STATUS_WORD[t.status] || t.status}</td><td className="muted">{t.failure || t.detail || ''}</td></tr>
          ))}</tbody></table>
        <h4>기억한 대화 · 인간관계</h4>
        <p className="muted">{(d.memories || []).slice(0, 6).map((m) => m.content).join(' · ') || '없음'}</p>
        <p className="muted">{(d.relations || []).map((r) => `${r.nickname} (${(r.kinds || []).map((k) => ({ friend: '친구', regular: '단골', rival: '라이벌', team: '팀' })[k]).join(' · ') || '아는 사이'})`).join(' · ') || '없음'}</p>
        <h4>관리자 개입 기록</h4>
        <p className="muted">{(d.interventions || []).slice(0, 6).map((x) => `${when(x.at)} ${x.reason}`).join(' · ') || '없음'}</p>
      </>}
      {extra?.render?.(overview || row)}
    </aside>
  );
}

export const LOCALE_LABEL = { 'ko-KR': '한국어권', 'en-US': '영어권', 'ja-JP': '일본어권', 'zh-CN': '중국어권' };
export const KOREAN_LEVEL_LABEL = { none: '한국어 못 함', basic: '한국어 초급', conversational: '한국어 대화 가능', fluent: '한국어 유창' };

/** 에이전트 생성 화면 (프리셋 · 슬라이더 · 예상 행동 미리 보기) */
export function CreateAgent({ onCreated, setError }) {
  const blank = { nickname: '', gender: 'm', look: { skin: '#f6cba6', hair: '#3b2416', shirt: '#7bc8f6', pants: '#4a6fa5' }, firstGoal: '', ...PRESETS.균형형 };
  const [card, setCard] = useState(blank);
  const [draft, setDraft] = useState(null); // 12단계 자동 생성 초안: { by, reason, expected, issues } — 저장은 검토 뒤 [추가]
  const [candidates, setCandidates] = useState([]); // 닉네임 후보 (서버: 낱말 조합 · 욕설/사칭/비슷한 이름 제외)
  /** 닉네임 후보 받기. fill 이면 첫 후보를 바로 칸에 넣는다 (저장은 아님) */
  const loadNicknames = (fill) => call('GET', '/admin/agents/nickname-candidates?count=5', null, null, 15_000).then((r) => {
    const list = r?.candidates || [];
    setCandidates(list);
    if (fill && list.length) setCard((c) => pickCandidate(c, list[0]));
    if (!list.length) setError('닉네임 후보를 만들지 못했어요. 다시 눌러 주세요.');
  }).catch((e) => setError(why(e)));
  /** AI로 생성: 초안만 받는다 (계정은 만들지 않음). mode all 전체 · partial 일부만 · similar 비슷한 에이전트 */
  const generate = async (mode) => {
    let regenerate;
    if (mode === 'partial') {
      const raw = await askText('다시 만들 칸 (쉼표로): nickname, summary, speech, stats, likes, wish, quirk …', 'nickname,summary');
      if (!raw) return;
      regenerate = raw.split(',').map((x) => x.trim()).filter(Boolean);
    }
    if (mode === 'identity') { mode = 'partial'; regenerate = ['identity']; } // 15단계: 이름 · 언어권 · 한국어 수준 · 시간대를 함께
    if (mode === 'profile') { mode = 'partial'; regenerate = ['profile']; } // 15단계: 접속 시간 · 선호 활동 · 집/차 목표 (사람 집단 분포에서)
    const body = { mode, count: 1 };
    if (mode !== 'all') body.base = card;
    if (regenerate) body.regenerate = regenerate;
    call('POST', '/admin/agents/generate', body, null, 30_000).then((r) => {
      const d = r?.drafts?.[0];
      if (!d) return;
      setCard({ ...blank, ...d.card, firstGoal: d.card.firstGoal || '' });
      setDraft({ by: d.by, reason: d.reason, expected: d.expected, issues: d.issues || [] });
    }).catch((e) => setError(why(e)));
  };
  const set = (patch) => setCard((c) => ({ ...c, ...patch }));
  const dice = (part) => setCard((c) => randomize(c, part)); // 2026-11-07: 칸마다 무작위
  /** 전부 랜덤: 미리보기만 채운다 (저장은 [추가]). 닉네임도 후보에서 */
  const randomAll = () => { setDraft(null); dice('all'); loadNicknames(true); };
  const toggleGoal = (code) => setCard((c) => toggleGoalKeepingOne(c, code, applyGoals));
  const setStat = (k, v) => setCard((c) => ({ ...c, stats: { ...c.stats, [k]: Math.max(0, Math.min(100, Number(v) || 0)) } }));
  const toggleList = (key, id) => setCard((c) => ({ ...c, [key]: c[key].includes(id) ? c[key].filter((x) => x !== id) : [...c[key], id] }));
  const preview = expectedBehavior(card);
  const submit = async () => {
    if (!card.nickname.trim() || [...card.nickname.trim()].length > 8) { setError('닉네임은 1~8글자입니다.'); return; }
    const reason = await askText(`${card.nickname.trim()} 에이전트를 추가하는 이유`);
    if (!reason || reason.trim().length < 2) return;
    call('POST', '/admin/agents/full', { card: { ...card, nickname: card.nickname.trim() }, reason: reason.trim() })
      .then(() => { setCard(blank); setDraft(null); onCreated?.(); }).catch((e) => setError(why(e)));
  };
  return (
    <div className="card">
      <h3>에이전트 추가</h3>
      <div className="row">{Object.keys(PRESETS).map((p) => <button type="button" className="ghost" key={p} onClick={() => set(PRESETS[p])}>{p}</button>)}
        <button type="button" className="ghost" onClick={() => generate('partial')}>일부만 다시 생성</button>
        <button type="button" className="ghost" onClick={() => generate('similar')}>비슷한 에이전트 생성</button>
        <button type="button" className="ghost" onClick={() => generate('identity')}>이름 · 언어 다시 생성</button>
        <button type="button" className="ghost" onClick={() => generate('profile')}>행동 프로필 다시 생성</button></div>
      {draft && <p className="muted">초안 ({draft.by === 'ai' ? 'AI' : '규칙 생성기'}) · 생성 이유: {draft.reason} · 서버 예상: {Object.entries(draft.expected || {}).map(([k, v]) => `${k} ${v}%`).join(' · ')}{draft.issues.length ? ` · ${draft.issues.join(' / ')}` : ''} — 검토 · 수정 뒤 [추가]를 눌러야 저장됩니다.</p>}
      <fieldset><legend>기본 정보</legend><div className="row">
        <input aria-label="새 에이전트 닉네임" value={card.nickname} maxLength={8} placeholder="닉네임 1~8글자" onChange={(e) => set({ nickname: e.target.value })} />
        <button type="button" className="ghost" onClick={() => loadNicknames(false)}>🎲 닉네임만 다시 뽑기</button>
        <select aria-label="성별" value={card.gender} onChange={(e) => set({ gender: e.target.value })}><option value="m">남자</option><option value="f">여자</option></select>
        <select aria-label="언어권" value={card.locale || 'ko-KR'} onChange={(e) => { const l = e.target.value; const p = l.slice(0, 2); set({ locale: l, primaryLanguage: p, chatLanguages: p === 'ko' ? ['ko'] : [p], koreanLevel: p === 'ko' ? 'fluent' : 'none', nicknameStyle: undefined, timezone: undefined }); }}>
          {Object.entries(LOCALE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {card.locale && card.locale !== 'ko-KR' && <select aria-label="한국어 수준" value={card.koreanLevel || 'none'} onChange={(e) => { const v = e.target.value; const p = card.primaryLanguage || card.locale.slice(0, 2); set({ koreanLevel: v, chatLanguages: v === 'none' ? [p] : [p, 'ko'] }); }}>
          {Object.entries(KOREAN_LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
        {['skin', 'hair', 'shirt', 'pants'].map((k) => <label key={k}>{({ skin: '피부', hair: '머리', shirt: '윗옷', pants: '바지' })[k]} <input type="color" value={card.look[k]} onChange={(e) => set({ look: { ...card.look, [k]: e.target.value } })} /></label>)}
      </div>
      {candidates.length > 0 && <div className="row" role="group" aria-label="닉네임 후보"><small className="muted">후보 (눌러서 고르기)</small>
        {candidates.map((n) => <button type="button" key={n} className={card.nickname === n ? '' : 'ghost'} aria-pressed={card.nickname === n} onClick={() => setCard((c) => pickCandidate(c, n))}>{n}</button>)}</div>}
      </fieldset>
      <fieldset><legend>성격과 대화 <button type="button" className="ghost" onClick={() => { dice('personality'); dice('speech'); }}>🎲</button></legend><div className="row">
        <select aria-label="성격 종류" value={card.personalityType || ''} onChange={(e) => setCard((c) => applyPersonality(c, e.target.value))}>
          <option value="">성격 고르기</option>{PERSONALITY_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select>
        <select aria-label="말투 종류" value={card.speechType || ''} onChange={(e) => setCard((c) => applySpeech(c, e.target.value))}>
          <option value="">말투 고르기</option>{SPEECH_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select>
        <input aria-label="성격 설명" value={card.summary} maxLength={60} onChange={(e) => set({ summary: e.target.value })} />
        <input aria-label="말투" value={card.speech} maxLength={40} onChange={(e) => set({ speech: e.target.value })} />
        <label>대화 빈도 <input type="range" min={0} max={100} value={card.talk} onChange={(e) => set({ talk: Number(e.target.value) })} /> {card.talk}</label>
      </div>
      <div className="row"><small className="muted">좋아하는 것</small>{Object.entries(CONTENT_LABEL).map(([id, l]) => <label key={id}><input type="checkbox" checked={card.likes.includes(id)} onChange={() => toggleList('likes', id)} />{l}</label>)}</div>
      <div className="row"><small className="muted">싫어하는 것</small>{Object.entries(CONTENT_LABEL).map(([id, l]) => <label key={id}><input type="checkbox" checked={card.dislikes.includes(id)} onChange={() => toggleList('dislikes', id)} />{l}</label>)}</div>
      </fieldset>
      <fieldset><legend>5가지 성향 <button type="button" className="ghost" onClick={() => dice('stats')}>🎲 값마다 랜덤</button></legend>{Object.entries(STAT_LABEL).map(([k, l]) => (
        <div className="row" key={k}><span style={{ width: 48 }}>{l}</span>
          <input type="range" aria-label={`${l} 성향`} min={0} max={100} value={card.stats[k]} onChange={(e) => setStat(k, e.target.value)} />
          <input type="number" aria-label={`${l} 성향 숫자`} min={0} max={100} value={card.stats[k]} onChange={(e) => setStat(k, e.target.value)} style={{ width: 64 }} /></div>
      ))}</fieldset>
      <fieldset><legend>목표와 경제 <button type="button" className="ghost" onClick={() => { dice('goals'); dice('economy'); }}>🎲</button></legend>
      <div className="row"><small className="muted">목표 종류 (최대 3개 섞기)</small>{GOAL_TYPES.map((g) => <label key={g.code}><input type="checkbox" checked={(card.goalTypes || []).includes(g.code)} onChange={() => toggleGoal(g.code)} />{g.label}</label>)}</div>
      <div className="row">
        <select aria-label="경제 성향" value={card.economyType || ''} onChange={(e) => setCard((c) => resolveGoals(applyEconomy(c, e.target.value), c.goalTypes || []))}>
          <option value="">경제 성향 고르기</option>{ECONOMY_TYPES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select>
        <input aria-label="장기 목표" value={card.wish} maxLength={40} placeholder="장기 목표 (예: 포근한 집)" onChange={(e) => set({ wish: e.target.value })} />
        <input aria-label="첫 단기 목표" value={card.firstGoal} maxLength={40} placeholder="첫 단기 목표" onChange={(e) => set({ firstGoal: e.target.value })} />
        <label>저축 <input type="range" min={0} max={100} value={card.saving} onChange={(e) => set({ saving: Number(e.target.value) })} /> {card.saving}</label>
        <label>위험 감수 <input type="range" min={0} max={100} value={card.risk} onChange={(e) => set({ risk: Number(e.target.value) })} /> {card.risk}</label>
        <select aria-label="카지노 성향" value={card.casino} onChange={(e) => set({ casino: e.target.value })}>{Object.entries(CASINO_LABEL).map(([k, l]) => <option key={k} value={k}>카지노 {l}</option>)}</select>
      </div>
      <div className="row"><small className="muted">소비 우선순위</small>{Object.entries(SPENDING_LABEL).map(([id, l]) => <label key={id}><input type="checkbox" checked={card.spending.includes(id)} onChange={() => toggleList('spending', id)} />{l}</label>)}</div>
      </fieldset>
      <p><b>예상 행동:</b> {preview.share.map(([k, v]) => `${k} ${v}%`).join(' · ')} — {preview.notes.join(' · ')}</p>
      <div className="row agent-create-actions">
        <button type="button" className="ghost" onClick={randomAll}>🎲 전부 랜덤</button>
        <button type="button" className="ghost" onClick={() => generate('all')}>AI로 생성</button>
        <button type="button" onClick={submit} disabled={!card.nickname.trim()}>추가</button>
        <span className="muted">랜덤 · AI 생성은 위 칸만 채웁니다 (저장 안 함). 확인 뒤 [추가]를 누르면 실행기가 15초 안에 카드를 읽고 같은 공통 비밀번호로 계정을 만든 뒤 입장합니다.</span></div>
    </div>
  );
}
