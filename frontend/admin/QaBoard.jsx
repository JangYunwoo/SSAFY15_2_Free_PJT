import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import CHECKLIST from '../../docs/qa/checklist.json' with { type: 'json' };

// ============================================================
//  🐞 QA 보드 · ✅ QA 체크리스트 (docs/designs/server-scale-and-admin.md F-1, admin-console.md §2)
//  보드: 상태 칸 6개, 카드를 끌어 옮기거나 상세에서 바꾼다. 우선순위 · 담당 · 중복 묶기 · 내부 메모 / 공개 답장(폰 메일)
//  체크리스트: docs/qa/checklist.json 항목을 배포 버전마다 통과 · 실패 · 메모. 실패는 버튼 하나로 티켓
// ============================================================

export const STATUSES = [
  ['NEW', '새로 옴'], ['TRIAGED', '확인함'], ['IN_PROGRESS', '고치는 중'], ['RESOLVED', '해결'], ['WONTFIX', '안 고침'], ['DUPLICATE', '중복'],
];
export const CATEGORY_LABEL = { BUG: '🐞 버그', IDEA: '💡 아이디어', QUESTION: '❓ 질문', APPEAL: '⚖️ 이의 신청' };
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';
const short = (id) => String(id).slice(0, 8);

/** [GitLab 이슈 내용 복사] 에 쓰는 마크다운 (MVP: 버튼은 복사만) */
export function gitlabIssueText(t) {
  const c = t.context || {};
  const lines = [
    `## ${t.title}`,
    '',
    `- 종류: ${CATEGORY_LABEL[t.category] || t.category} · 상태: ${t.status}${t.priority ? ` · 우선순위: ${t.priority}` : ''}`,
    `- 티켓: \`${t.id}\` · 신고: ${t.reporter} · ${new Date(t.createdAt).toISOString()}`,
    c.build ? `- 빌드: ${c.build}` : null,
    c.browser ? `- 브라우저: ${c.browser}` : null,
    c.place ? `- 장소: ${c.place}${c.area ? ` (${c.area})` : ''} · 좌표 ${c.x ?? '-'}, ${c.z ?? '-'}` : null,
    c.fps != null ? `- FPS: ${c.fps}` : null,
    c.source === 'QA_CHECKLIST' ? `- QA 체크리스트 항목: ${c.item}` : null,
    '',
    '### 내용',
    '',
    t.body,
  ];
  if (c.errors?.length) lines.push('', '### 최근 콘솔 오류', '', '```', ...c.errors, '```');
  if (t.screenshotUrl) lines.push('', '(스크린샷은 관리자 콘솔 QA 보드에서 보기 — 링크는 5분만 유효)');
  return lines.filter((l) => l !== null).join('\n');
}

export function QaBoard({ focus, onFocused }) {
  const [f, setF] = useState({ category: '', priority: '', assignee: '' });
  const [data, setData] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    const q = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) q.set(k, v); });
    call('GET', `/admin/tickets?${q}`).then(setData).catch((e) => setError(why(e)));
  }, [f]);
  useEffect(load, [load]);
  useEffect(() => { call('GET', '/admin/tickets/assignees').then((r) => setAdmins(r.admins)).catch(() => {}); }, []);
  useEffect(() => { if (focus) { setSelected(focus); onFocused?.(); } }, [focus, onFocused]);

  const move = (id, status) => {
    const body = { status };
    if (status === 'DUPLICATE') {
      const raw = window.prompt('어느 티켓의 중복인가요? 원본 티켓 번호(앞 8자리 이상)', '');
      if (!raw) return;
      const target = data.tickets.find((t) => t.id.startsWith(raw.trim().toLowerCase()) && t.id !== id);
      if (!target) { setError('그 번호의 티켓을 이 목록에서 못 찾았어요. 거르기를 풀고 다시 해 보세요.'); return; }
      body.duplicateOf = target.id;
    }
    setError('');
    call('PATCH', `/admin/tickets/${id}`, body).then(load).catch((e) => setError(why(e)));
  };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const columns = useMemo(() => STATUSES.map(([s, label]) => [s, label, (data?.tickets || []).filter((t) => t.status === s)]), [data]);

  return (
    <section>
      <div className="row">
        <select value={f.category} onChange={set('category')} aria-label="종류">
          <option value="">모든 종류</option>
          {Object.entries(CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={f.priority} onChange={set('priority')} aria-label="우선순위">
          <option value="">모든 우선순위</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          <option value="none">우선순위 없음</option>
        </select>
        <select value={f.assignee} onChange={set('assignee')} aria-label="담당">
          <option value="">모든 담당</option>
          <option value="me">내 것</option>
          <option value="none">담당 없음</option>
          {admins.map((a) => <option key={a.id} value={a.id}>{a.nickname}</option>)}
        </select>
        <button type="button" className="ghost" onClick={load}>새로고침</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!data ? <p className="muted">불러오는 중…</p> : (
        <div className="board">
          {columns.map(([s, label, list]) => (
            <div key={s} className="board-col" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const t = data.tickets.find((x) => x.id === id); if (t && t.status !== s) move(id, s); }}>
              <h3>{label} <small>{data.counts[s] ?? 0}</small></h3>
              {list.map((t) => (
                <button key={t.id} type="button" draggable className={`ticket-card${selected === t.id ? ' on' : ''}`}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)} onClick={() => setSelected(t.id)}>
                  <span className="ticket-meta">{t.priority && <b className={`prio ${t.priority}`}>{t.priority}</b>} {CATEGORY_LABEL[t.category]} <code>{short(t.id)}</code></span>
                  <b>{t.title}</b>
                  <small>{t.reporter} · {when(t.createdAt)}{t.hasScreenshot ? ' · 📷' : ''}{t.notes ? ` · 💬${t.notes}` : ''}{t.assignee ? ` · 👤${t.assignee}` : ''}</small>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {selected && <TicketDetail id={selected} admins={admins} onChanged={load} onClose={() => setSelected(null)} onOpen={setSelected} />}
    </section>
  );
}

function TicketDetail({ id, admins, onChanged, onClose, onOpen }) {
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [pub, setPub] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setT(null); setError('');
    call('GET', `/admin/tickets/${id}`).then(setT).catch((e) => setError(why(e)));
  }, [id]);
  const patch = (body) => {
    setError('');
    call('PATCH', `/admin/tickets/${id}`, body).then((r) => { setT(r); onChanged(); }).catch((e) => setError(why(e)));
  };
  const dup = () => {
    const raw = window.prompt('원본 티켓 id (전체 또는 앞 8자리 — 보드 카드의 번호)', '');
    if (!raw) return;
    const v = raw.trim().toLowerCase();
    if (v.length === 36) { patch({ duplicateOf: v }); return; }
    call('GET', '/admin/tickets').then((r) => {
      const target = r.tickets.find((x) => x.id.startsWith(v) && x.id !== id);
      if (target) patch({ duplicateOf: target.id }); else setError('그 번호의 티켓을 못 찾았어요.');
    }).catch((e) => setError(why(e)));
  };
  const addNote = (e) => {
    e.preventDefault();
    if (!note.trim()) return;
    if (pub && !window.confirm('유저에게 폰 메일로 답장이 가요. 보낼까요?')) return;
    call('POST', `/admin/tickets/${id}/notes`, { isPublic: pub, body: note.trim() })
      .then((r) => { setT(r); setNote(''); setPub(false); onChanged(); })
      .catch((err) => setError(why(err)));
  };
  const copy = () => {
    navigator.clipboard?.writeText(gitlabIssueText(t)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })
      .catch(() => window.prompt('복사해서 쓰세요', gitlabIssueText(t)));
  };
  if (error && !t) return <div className="card"><p className="error">{error}</p></div>;
  if (!t) return <div className="card"><p className="muted">불러오는 중…</p></div>;
  const c = t.context || {};
  return (
    <div className="card ticket-detail">
      <div className="row">
        <h2>{CATEGORY_LABEL[t.category]} {t.title}</h2>
        <button type="button" className="ghost" onClick={copy}>{copied ? '복사했어요' : 'GitLab 이슈 내용 복사'}</button>
        <button type="button" className="ghost" onClick={onClose}>닫기</button>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="muted"><code>{t.id}</code> · {t.reporter} (문의 {t.reporterTickets}건) · {when(t.createdAt)}</p>
      <div className="row">
        <label className="check">상태
          <select value={t.status} onChange={(e) => (e.target.value === 'DUPLICATE' ? dup() : patch({ status: e.target.value }))}>
            {STATUSES.map(([v, l]) => <option key={v} value={v} disabled={v === 'NEW' && t.status !== 'NEW'}>{l}</option>)}
          </select>
        </label>
        <label className="check">우선순위
          <select value={t.priority || ''} onChange={(e) => patch({ priority: e.target.value })}>
            <option value="">없음</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="check">담당
          <select value={t.assigneeId || ''} onChange={(e) => patch({ assignee: e.target.value })}>
            <option value="">없음</option>
            {admins.map((a) => <option key={a.id} value={a.id}>{a.nickname}</option>)}
          </select>
        </label>
        <button type="button" className="ghost" onClick={dup}>중복으로 묶기</button>
      </div>
      {t.duplicateOf && <p>원본: <button type="button" className="ghost" onClick={() => onOpen(t.duplicateOf)}><code>{short(t.duplicateOf)}</code></button></p>}
      {t.duplicates.length > 0 && <p>이 티켓의 중복: {t.duplicates.map((d) => <button key={d.id} type="button" className="ghost" onClick={() => onOpen(d.id)}>{d.title}</button>)}</p>}
      <pre className="ticket-body">{t.body}</pre>
      {t.screenshotUrl && <a href={t.screenshotUrl} target="_blank" rel="noreferrer"><img className="ticket-shot" src={t.screenshotUrl} alt="스크린샷" /></a>}
      <h3>자동 첨부</h3>
      <dl>
        <dt>빌드</dt><dd>{c.build || '-'}</dd>
        <dt>브라우저</dt><dd><small>{c.browser || '-'}</small></dd>
        <dt>장소</dt><dd>{c.place || '-'}{c.area ? ` · ${c.area}` : ''}</dd>
        <dt>좌표</dt><dd>{c.x ?? '-'}, {c.z ?? '-'}</dd>
        <dt>FPS</dt><dd>{c.fps ?? '-'}</dd>
        {c.source === 'QA_CHECKLIST' && <><dt>QA 항목</dt><dd>{c.item}</dd></>}
      </dl>
      {c.errors?.length > 0 && <><h3>최근 콘솔 오류 {c.errors.length}줄</h3><pre className="ticket-errors">{c.errors.join('\n')}</pre></>}
      <h3>메모 · 답장</h3>
      {t.notes.length === 0 && <p className="muted">아직 없어요.</p>}
      {t.notes.map((n) => (
        <div key={n.id} className={`note ${n.public ? 'public' : 'internal'}`}>
          <small>{n.public ? '📨 공개 답장' : '🔒 내부 메모'} · {n.author} · {when(n.createdAt)}</small>
          <p>{n.body}</p>
        </div>
      ))}
      <form onSubmit={addNote}>
        <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={pub ? '유저에게 보낼 답장 (폰 메일로 가요)' : '관리자끼리 보는 메모'} />
        <div className="row">
          <label className="check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> 유저에게 공개 답장 (폰 메일)</label>
          <button type="submit" disabled={!note.trim()}>{pub ? '답장 보내기' : '메모 남기기'}</button>
        </div>
      </form>
    </div>
  );
}

// ---------- QA 체크리스트 ----------

const today = () => new Date().toISOString().slice(0, 10);
const QA_LABEL = { PASS: '✅ 통과', FAIL: '❌ 실패', SKIP: '➖ 건너뜀' };

export function QaChecklist({ onOpenTicket }) {
  const [release, setRelease] = useState('');
  const [releases, setReleases] = useState([]);
  const [results, setResults] = useState({});
  const [memos, setMemos] = useState({});
  const [error, setError] = useState('');
  const load = useCallback((rel) => {
    setError('');
    call('GET', `/admin/qa-checklist${rel ? `?release=${encodeURIComponent(rel)}` : ''}`).then((r) => {
      setReleases(r.releases);
      if (!rel) { setRelease(r.releases[0] || today()); return; }
      const map = Object.fromEntries((r.results || []).map((x) => [x.itemId, x]));
      setResults(map);
      setMemos(Object.fromEntries(Object.values(map).map((x) => [x.itemId, x.memo || ''])));
    }).catch((e) => setError(why(e)));
  }, []);
  useEffect(() => { load(release); }, [load, release]);
  const path = (item) => `/admin/qa-checklist/${encodeURIComponent(release)}/items/${encodeURIComponent(item)}`;
  const mark = (item, status) => {
    call('PUT', path(item), { status, memo: memos[item] || null }).then(() => load(release)).catch((e) => setError(why(e)));
  };
  const saveMemo = (item) => {
    const r = results[item];
    if (!r || (r.memo || '') === (memos[item] || '')) return;
    mark(item, r.status);
  };
  const ticket = (item, text) => {
    call('POST', `${path(item)}/ticket`, { title: `[QA ${release}] ${text}`.slice(0, 80), memo: memos[item] || null })
      .then(() => load(release)).catch((e) => setError(why(e)));
  };
  const items = CHECKLIST.sections.flatMap((s) => s.items);
  const done = items.filter((i) => results[i.id]);
  const failed = items.filter((i) => results[i.id]?.status === 'FAIL');
  return (
    <section>
      <div className="row">
        <label className="check">배포 버전
          <input list="qa-releases" value={release} onChange={(e) => setRelease(e.target.value.replace(/[^\w.:-]/g, ''))} maxLength={40} />
          <datalist id="qa-releases">{releases.map((r) => <option key={r} value={r} />)}</datalist>
        </label>
        <span className="muted">{done.length}/{items.length} 확인 · 실패 {failed.length}</span>
      </div>
      <p className="muted">항목은 <code>docs/qa/checklist.json</code> 에서 고쳐요. 실패한 항목은 [티켓 만들기] 한 번이면 QA 보드에 올라가요.</p>
      {error && <p className="error">{error}</p>}
      {release && CHECKLIST.sections.map((s) => (
        <div key={s.id} className="card inner">
          <h3>{s.title}</h3>
          <table>
            <tbody>
              {s.items.map((it) => {
                const r = results[it.id];
                return (
                  <tr key={it.id} className={r ? `qa-${r.status.toLowerCase()}` : ''}>
                    <td>{it.text}<br /><small className="muted">{it.id}{r ? ` · ${r.by} ${when(r.updatedAt)}` : ''}</small></td>
                    <td className="qa-buttons">
                      {Object.entries(QA_LABEL).map(([v, l]) => (
                        <button key={v} type="button" className={r?.status === v ? '' : 'ghost'} onClick={() => mark(it.id, v)}>{l}</button>
                      ))}
                    </td>
                    <td><input placeholder="메모" value={memos[it.id] || ''} maxLength={500}
                      onChange={(e) => setMemos((m) => ({ ...m, [it.id]: e.target.value }))} onBlur={() => saveMemo(it.id)} /></td>
                    <td>
                      {r?.ticketId
                        ? <button type="button" className="ghost" onClick={() => onOpenTicket(r.ticketId)}>티켓 {short(r.ticketId)} ({r.ticketStatus})</button>
                        : r?.status === 'FAIL' && <button type="button" onClick={() => ticket(it.id, it.text)}>티켓 만들기</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
