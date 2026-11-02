import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { when, why } from './adminFormat.js';
import { payloadLines } from './adminWords.js';

// 감사 로그: 관리자가 한 일 (누가 · 언제 · 무엇을 · 왜)

const ACTION_LABEL = {
  COIN_ADJUST: '냥 지급 · 회수', MAIL_SEND: '우편', PLAYER_KICK: '섬에서 내보내기', NICKNAME_RESET: '닉네임 초기화', ADMIN_NICKNAME_CHANGE: '닉네임 변경',
  NPC_NICKNAMES_RESET: '주민 별명 초기화', PII_REVEAL: '로그인 아이디 보기', SANCTION_ISSUE: '제재', SANCTION_REVOKE: '제재 해제', REPORT_RESOLVE: '신고 처리', REPORT_DISMISS: '신고 기각',
  ANNOUNCE: '공지', ANNOUNCE_CANCEL: '공지 내리기', MAINTENANCE_SCHEDULE: '점검 예약', MAINTENANCE_END: '점검 끝', MAINTENANCE_EXTEND: '점검 연장',
  FEATURE_SWITCH_SET: '기능 스위치 바꾸기', FEATURE_SWITCH_RESET: '기능 스위치 기본값', BATTLE_FORCE_END: '배틀 강제 종료',
  DESIGN_MODERATE: '디자인 심사', DESIGN_TARGET_PROVISION: '디자인 대상 만들기',
  TICKET_UPDATE: 'QA 티켓 바꾸기', BETA_TESTER_SET: '베타 테스터 켜기 · 끄기', QA_TODO_RUN: 'qatodo 다시 만들기', TICKET_REPLY: '문의 공개 답장', TICKET_AUTOFIX: 'QA 자동 작업 맡김', QA_FAIL_TICKET: 'QA 실패 → 티켓',
  RACE_SEASON_CREATE: '레이스 시즌 만들기', RACE_SEASON_ACTIVATE: '레이스 시즌 켜기', RACE_SEASON_END: '레이스 시즌 끝',
  CAMPAIGN_CREATE: '보상 캠페인 만들기', CAMPAIGN_RUN: '보상 캠페인 실행', CAMPAIGN_DONE: '보상 캠페인 끝', CAMPAIGN_CANCEL: '보상 캠페인 취소',
  MAIN_STORY_MOVE: '메인 스토리 단계 이동', MAIN_STORY_REVIEW_MODE: '스토리 검토 모드 켜기 · 끄기', MAIN_STORY_REVIEW_STEP: '스토리 검토 이전 · 다음',
  SQL_CONSOLE: '읽기 전용 SQL', METRICS_REBUILD: '하루 숫자 다시 계산', DRAWN_VEHICLE_HIDE: '그린 차 숨기기', DRAWN_VEHICLE_UNHIDE: '그린 차 되돌리기',
};
const actionLabel = (a) => ACTION_LABEL[a] || a;

const AUDIT_PAGE = 100;

export default function Audit() {
  const [f, setF] = useState({ admin: '', target: '', action: '', from: '', to: '' });
  const [actions, setActions] = useState([]);
  const [rows, setRows] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [applied, setApplied] = useState({});
  const [error, setError] = useState('');
  // 100줄씩. [더 보기]는 같은 거르기로 다음 100줄을 이어 붙인다
  const load = useCallback((filter, offset = 0) => {
    setError('');
    const q = new URLSearchParams({ limit: String(AUDIT_PAGE), offset: String(offset) });
    Object.entries(filter).forEach(([k, v]) => { if (v) q.set(k, v); });
    call('GET', `/admin/audit?${q}`).then((r) => {
      setRows((prev) => (offset ? [...(prev || []), ...r.actions] : r.actions));
      setHasMore(!!r.hasMore);
      setApplied(filter);
    }).catch((e) => setError(why(e)));
  }, []);
  useEffect(() => {
    load({});
    call('GET', '/admin/audit/actions').then((r) => setActions(r.actions)).catch(() => {});
  }, [load]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => { e.preventDefault(); load(f); };
  const clear = () => { const empty = { admin: '', target: '', action: '', from: '', to: '' }; setF(empty); load(empty); };
  return (
    <section>
      <form className="card inner" onSubmit={submit}>
        <div className="row">
          <input placeholder="관리자 닉네임" value={f.admin} onChange={set('admin')} />
          <input placeholder="대상 닉네임 · ID" value={f.target} onChange={set('target')} />
          <select value={f.action} onChange={set('action')}>
            <option value="">모든 종류</option>
            {actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
          </select>
        </div>
        <div className="row">
          <label className="check">언제부터 <input type="date" value={f.from} onChange={set('from')} /></label>
          <label className="check">언제까지 <input type="date" value={f.to} onChange={set('to')} /></label>
          <button type="submit">거르기</button>
          <button type="button" className="ghost" onClick={clear}>모두 보기</button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
      {!rows ? <p className="muted">불러오는 중…</p> : rows.length === 0 ? <p className="muted">기록이 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>관리자</th><th>한 일</th><th>대상</th><th>사유</th><th>내용</th><th>요청 ID</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.createdAt)}</td><td>{r.adminNickname}</td><td>{actionLabel(r.action)}</td>
                <td>{r.targetNickname || <small>{r.targetType} {r.targetId}</small>}</td>
                <td>{r.reason}</td><td><dl className="payload">{payloadLines(r.payload).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></td>
                <td>{r.requestId ? <code title={r.requestId}>{String(r.requestId).slice(0, 8)}</code> : <small className="muted">-</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hasMore && <button type="button" className="ghost more" onClick={() => load(applied, rows.length)}>더 보기 ({rows.length}줄 봄)</button>}
    </section>
  );
}

