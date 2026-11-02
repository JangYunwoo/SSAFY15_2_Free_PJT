import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { moderationLabel } from './moderationLabel.js';

// ============================================================
//  🚨 신고함 (docs/designs/server-scale-and-admin.md F-2, admin-console.md §4)
//  [주민 신고] 대상별 묶음 · 증거(서버가 복사한 최근 채팅) · 버튼 하나로 기존 제재 API (사유 · reportId 채움)
//              처리하면 신고자에게 "처리됐어요" 폰 메일 (무슨 제재인지는 말하지 않음)
//  [NPC 대사 신고] 기존 /admin/npc/reports 읽기 전용 목록
// ============================================================

export const REASON_LABEL = { ABUSE: '🤬 욕설', SPAM: '🔁 도배', SCAM: '💸 사기', INAPPROPRIATE: '🖼️ 부적절한 그림/이름', OTHER: '❔ 기타',
  CHAT: '채팅', NAME: '이름', BEHAVIOR: '행동', CHEAT: '부정' };
const CHANNEL_LABEL = { ISLAND: '섬 공개 채팅', HOME: '집 안 채팅', BATTLE: '배틀 채팅', UNKNOWN: '모름' };
const STATUS_LABEL = { OPEN: '열림', RESOLVED: '조치함', DISMISSED: '기각', ALL: '전체' };
const WHO_LABEL = { TARGET: '대상', REPORTER: '신고자', OTHER: '' };
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';
const short = (id) => String(id).slice(0, 8);

// 버튼 = [이름, action, 분(null 이면 영구 · 경고)]
const QUICK = [
  ['경고', 'WARNING', null],
  ['채팅 금지 1시간', 'CHAT_MUTE', 60], ['채팅 금지 1일', 'CHAT_MUTE', 1440], ['채팅 금지 7일', 'CHAT_MUTE', 10080],
  ['정지 1일', 'GAME_BAN', 1440], ['정지 7일', 'GAME_BAN', 10080], ['정지 영구', 'GAME_BAN', null],
];

export default function Reports({ onOpenPlayer }) {
  const [tab, setTab] = useState('players');
  return (
    <section>
      <div className="row">
        <button type="button" className={tab === 'players' ? '' : 'ghost'} onClick={() => setTab('players')}>주민 신고</button>
        <button type="button" className={tab === 'npc' ? '' : 'ghost'} onClick={() => setTab('npc')}>NPC 대사 신고</button>
      </div>
      {tab === 'players' ? <PlayerReports onOpenPlayer={onOpenPlayer} /> : <NpcReports />}
    </section>
  );
}

function PlayerReports({ onOpenPlayer }) {
  const [status, setStatus] = useState('OPEN');
  const [reason, setReason] = useState('');
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    call('GET', `/admin/player-reports?status=${status}${reason ? `&reason=${reason}` : ''}`).then(setData).catch((e) => setError(why(e)));
  }, [status, reason]);
  useEffect(load, [load]);

  return (
    <>
      <div className="row">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="상태">
          {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}{data?.counts?.[v] != null ? ` (${data.counts[v]})` : ''}</option>)}
        </select>
        <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="까닭">
          <option value="">까닭 전체</option>
          {['ABUSE', 'SPAM', 'SCAM', 'INAPPROPRIATE', 'OTHER'].map((v) => <option key={v} value={v}>{REASON_LABEL[v]}</option>)}
        </select>
        <button type="button" className="ghost" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      <section className="split">
        <div>
          {!data ? <p className="muted">불러오는 중…</p> : data.groups.length === 0 ? <p className="muted">신고가 없어요.</p> : data.groups.map((g) => (
            <div key={g.targetId} className="card inner report-group">
              <div className="row">
                <b>{g.targetName}</b>
                <span className="prio P1">신고 {g.count}건</span>
                <small className="muted">최근 {when(g.latestAt)}</small>
                <button type="button" className="ghost" onClick={() => onOpenPlayer(g.targetId)}>유저 화면 →</button>
              </div>
              <small className="muted">{Object.entries(g.reasons).map(([k, n]) => `${REASON_LABEL[k] || k} ${n}`).join(' · ')}</small>
              <table>
                <tbody>
                  {g.reports.map((r) => (
                    <tr key={r.id} className={selected === r.id ? 'on' : ''} onClick={() => setSelected(r.id)} style={{ cursor: 'pointer' }}>
                      <td>{when(r.createdAt)}</td>
                      <td>{REASON_LABEL[r.reason] || r.reason}{r.repeat > 1 ? <small> ×{r.repeat}</small> : null}</td>
                      <td>{r.reporterName}<br /><small className="muted">{r.note || ''}</small></td>
                      <td>{STATUS_LABEL[r.status]}<br /><small className="muted">채팅 {r.chatLines}줄</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        <div>{selected ? <ReportDetail id={selected} onDone={load} onOpenPlayer={onOpenPlayer} /> : <p className="muted">왼쪽에서 신고를 고르세요.</p>}</div>
      </section>
    </>
  );
}

function ChatLines({ lines }) {
  if (!lines?.length) return <p className="muted">없음</p>;
  return (
    <table className="report-chat">
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className={l.who === 'TARGET' ? 'target' : ''}>
            <td><small>{when(l.at)}</small></td>
            <td><b>{l.name}</b>{WHO_LABEL[l.who] ? <small className="muted"> ({WHO_LABEL[l.who]})</small> : null}</td>
            <td>{l.text}</td>
            <td><small className="muted">{l.place}</small></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReportDetail({ id, onDone, onOpenPlayer }) {
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [group, setGroup] = useState(true);
  const [publicReason, setPublicReason] = useState('');
  const load = useCallback(() => {
    setError('');
    call('GET', `/admin/player-reports/${id}`).then(setR).catch((e) => setError(why(e)));
  }, [id]);
  useEffect(() => { setMsg(''); load(); }, [load]);

  const act = (label, action, minutes) => {
    const reason = window.prompt(`${label} — 사유 (기록용, 꼭 써 주세요)`, `신고 ${short(id)} 확인: ${REASON_LABEL[r.reason] || r.reason}`);
    if (reason === null) return;
    if (!reason.trim()) { setMsg('사유를 써야 해요.'); return; }
    const many = group && r.targetOpen > 1 ? ` 이 사람의 열린 신고 ${r.targetOpen}건을 같이 닫아요.` : '';
    if (!window.confirm(`${r.targetName} 님: ${label} 할까요?${action === 'GAME_BAN' ? ' 바로 접속이 끊겨요.' : ''}${many}`)) return;
    setMsg('');
    call('POST', `/admin/player-reports/${id}/resolve`, {
      action, durationMinutes: minutes, reason: reason.trim(), publicReason: publicReason.trim() || null, group,
    }).then((res) => { setMsg(res.changed === false ? '이미 처리된 신고예요 (다른 관리자가 먼저 처리했을 수 있어요).' : `처리했어요 (신고 ${res.handled}건, 직접 신고한 주민에게는 메일).`); setR(res.report); onDone?.(); })
      .catch((e) => setMsg(why(e)));
  };

  if (error) return <p className="error">{error}</p>;
  if (!r) return <p className="muted">불러오는 중…</p>;
  const ev = r.evidence || {};
  const t = ev.target || {};
  return (
    <div className="card">
      <h2>{r.targetName} <small className="muted">신고 {r.targetTotal}건 · 열림 {r.targetOpen}</small></h2>
      <div className="row"><button type="button" className="ghost" onClick={() => onOpenPlayer(r.targetId)}>유저 한 화면 열기 →</button></div>
      <dl>
        <dt>까닭</dt><dd>{REASON_LABEL[r.reason] || r.reason}{r.repeat > 1 ? ` (같은 신고자 ${r.repeat}번)` : ''}</dd>
        <dt>설명</dt><dd>{r.note || '-'}</dd>
        <dt>신고자</dt><dd>{r.reporterName}</dd>
        {ev.moderation && <><dt>자동 판정</dt><dd>{moderationLabel(ev.moderation)}</dd></>}
        <dt>신고 시각</dt><dd>{when(r.createdAt)}{r.updatedAt !== r.createdAt ? ` (마지막 ${when(r.updatedAt)})` : ''}</dd>
        {ev.channel && <><dt>채널</dt><dd>{CHANNEL_LABEL[ev.channel] || ev.channel}{ev.matchId ? <> · 경기 <code>{short(ev.matchId)}</code></> : null}</dd></>}
        <dt>대상 (그때)</dt><dd>{t.nickname} · <code>{t.publicId}</code> · {t.place || '-'} {t.online ? '🟢' : ''}</dd>
        <dt>상태</dt><dd>{STATUS_LABEL[r.status]}{r.handledBy ? ` · ${r.handledBy} · ${when(r.handledAt)} · ${r.handleNote}` : ''}{r.sanctionId ? <> · 제재 <code>{short(r.sanctionId)}</code></> : null}</dd>
      </dl>
      <h3>대상의 최근 채팅 <small className="muted">(신고 순간 서버가 복사{ev.note === 'NO_CHAT_IN_BUFFER' ? ' · 버퍼에 채팅 없음' : ''})</small></h3>
      <ChatLines lines={ev.chat} />
      {(ev.selected || ev.selectedNote) && (
        <>
          <h3>신고자가 고른 줄 <small className="muted">(서버 기록과 맞춘 것만{ev.selectedNote ? ' · 버퍼에 없어 비움' : ''})</small></h3>
          {ev.selected && <ChatLines lines={[ev.selected]} />}
        </>
      )}
      <h3>주변 대화 <small className="muted">({ev.contextPlace || '-'} · 최근 2분, 다른 사람은 주민A · B)</small></h3>
      <ChatLines lines={ev.context} />
      {r.status === 'OPEN' && (
        <div className="card inner">
          <h3>처리</h3>
          <div className="row">
            {QUICK.map(([label, action, minutes]) => (
              <button key={label} type="button" className={action === 'GAME_BAN' ? 'danger' : ''} onClick={() => act(label, action, minutes)}>{label}</button>
            ))}
            <button type="button" className="ghost" onClick={() => act('기각', 'DISMISS', null)}>기각</button>
          </div>
          <div className="row">
            <input placeholder="유저에게 보일 제재 사유 (선택)" value={publicReason} onChange={(e) => setPublicReason(e.target.value)} maxLength={200} />
          </div>
          <label className="check"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} /> 이 사람의 다른 열린 신고도 같이 처리 ({Math.max(0, r.targetOpen - 1)}건)</label>
        </div>
      )}
      {msg && <p className="muted">{msg}</p>}
    </div>
  );
}

function NpcReports() {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { call('GET', '/admin/npc/reports?limit=100').then((r) => setReports(r.reports)).catch((e) => setError(why(e))); }, []);
  if (error) return <p className="error">{error}</p>;
  if (!reports) return <p className="muted">불러오는 중…</p>;
  if (reports.length === 0) return <p className="muted">NPC 대사 신고가 없어요.</p>;
  return (
    <table>
      <thead><tr><th>시각</th><th>주민</th><th>모드</th><th>대사</th><th>노트</th><th>신고한 사람 · 까닭</th></tr></thead>
      <tbody>
        {reports.map((r) => (
          <tr key={r.id}>
            <td>{when(r.at)}</td><td>{r.name}</td><td>{r.mode === 'rest' ? '쉬는 모드' : '대화 모드'}</td><td>{r.speech}</td>
            <td>{r.noteId ? <code>{r.noteId}</code> : '-'}</td><td>{r.nickname}{r.reason ? <><br /><small>{r.reason}</small></> : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
