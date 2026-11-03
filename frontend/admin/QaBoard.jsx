import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import CHECKLIST from '../../docs/qa/checklist.json' with { type: 'json' };
import { CATEGORY_LABEL, gitlabIssueText } from './gitlabIssue.js';
import { ticketDetailNeedsCloseConfirmation } from './qaBoardUx.js';
import { adminReason } from './adminApi.js';
import { useOnceKey } from './useOnceKey.js';
import { askText, askConfirm, tell } from './adminDialog.js';

// ============================================================
//  🐞 QA 보드 · ✅ QA 체크리스트 (docs/designs/server-scale-and-admin.md F-1, admin-console.md §2)
//  보드: 상태 칸 6개, 카드를 끌어 옮기거나 상세에서 바꾼다. 우선순위 · 담당 · 중복 묶기 · 내부 메모 / 공개 답장(폰 메일)
//  체크리스트: docs/qa/checklist.json 항목을 배포 버전마다 통과 · 실패 · 메모. 실패는 버튼 하나로 티켓
// ============================================================

export const STATUSES = [
  ['NEW', '새로 옴'], ['TRIAGED', '확인함'], ['IN_PROGRESS', '고치는 중'], ['RESOLVED', '해결'], ['WONTFIX', '안 고침'], ['DUPLICATE', '중복'],
];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';
const short = (id) => String(id).slice(0, 8);

/** 매일 01:00 서버가 qa-todo 브랜치에 커밋하는 docs/qa/qatodo.md 미리 보기 · 지금 다시 만들기 */
function QaTodo() {
  const [r, setR] = useState(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { call('GET', '/admin/qa-todo').then(setR).catch((e) => setMsg(why(e))); }, []);
  useEffect(load, [load]);
  const run = async () => {
    if (!(await askConfirm('오늘 qatodo.md 를 지금 기준으로 다시 만들까요?'))) return;
    call('POST', '/admin/qa-todo/run').then((x) => {
      setMsg(x.committed ? `${x.branch} 브랜치에 커밋했어요.` : x.error ? `만들었지만 커밋 실패: ${x.error}` : 'GitLab 이 꺼져 있어 서버에만 저장했어요.');
      load();
    }).catch((e) => setMsg(e?.code === 'ASSET_BUSY' ? '이미 만드는 중이에요. 끝나면 다시 눌러 주세요.' : why(e)));
  };
  if (!r) return <p className="muted">{msg || '불러오는 중…'}</p>;
  return (
    <div className="card">
      <p className="muted">매일 01:00 (KST) · {r.gitlabEnabled ? <><code>{r.branch}</code> 브랜치의 <code>{r.path}</code></> : 'GitLab 꺼짐 (QA_GITLAB_PROJECT · QA_GITLAB_TOKEN)'}
        {' '}<button type="button" className="ghost" onClick={run}>지금 다시 만들기</button></p>
      {msg && <p className="muted">{msg}</p>}
      <pre className="ticket-body">{r.markdown}</pre>
    </div>
  );
}

export function QaBoard({ focus, onFocused }) {
  const [f, setF] = useState({ category: '', priority: '', assignee: '' });
  const [data, setData] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [selected, setSelected] = useState(null);
  const selectedCard = useRef(null);
  const [error, setError] = useState('');
  const [todoOpen, setTodoOpen] = useState(false);
  const load = useCallback(() => {
    const q = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) q.set(k, v); });
    call('GET', `/admin/tickets?${q}`).then(setData).catch((e) => setError(why(e)));
  }, [f]);
  useEffect(load, [load]);
  useEffect(() => { call('GET', '/admin/tickets/assignees').then((r) => setAdmins(r.admins)).catch(() => {}); }, []);
  useEffect(() => { if (focus) { setSelected(focus); onFocused?.(); } }, [focus, onFocused]);
  const openTicket = (id, element) => {
    selectedCard.current = element || selectedCard.current;
    setSelected(id);
  };
  const closeTicket = () => {
    setSelected(null);
    requestAnimationFrame(() => selectedCard.current?.focus());
  };

  const move = async (id, status) => {
    const body = { status };
    if (status === 'DUPLICATE') {
      const raw = await askText('어느 티켓의 중복인가요? 원본 티켓 번호(앞 8자리 이상)', '');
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
        <button type="button" className="ghost" onClick={() => setTodoOpen((v) => !v)}>📋 qatodo.md</button>
      </div>
      {todoOpen && <QaTodo />}
      {error && <p className="error">{error}</p>}
      {!data ? <p className="muted">불러오는 중…</p> : (
        <div className="board">
          {columns.map(([s, label, list]) => (
            <div key={s} className="board-col" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const t = data.tickets.find((x) => x.id === id); if (t && t.status !== s) move(id, s); }}>
              <h3>{label} <small>{data.counts[s] ?? 0}</small></h3>
              {list.map((t) => (
                <button key={t.id} type="button" draggable className={`ticket-card${selected === t.id ? ' on' : ''}`}
                  aria-haspopup="dialog" aria-expanded={selected === t.id}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)} onClick={(e) => openTicket(t.id, e.currentTarget)}>
                  <span className="ticket-meta">{t.priority && <b className={`prio ${t.priority}`}>{t.priority}</b>} {CATEGORY_LABEL[t.category]} <code>{short(t.id)}</code></span>
                  <b>{t.title}</b>
                  <small>{t.good ? '👍 ' : ''}{t.reporterBetaTester ? '🧪' : ''}{t.reporter} · {when(t.createdAt)}{t.hasScreenshot ? ' · 📷' : ''}{t.notes ? ` · 💬${t.notes}` : ''}{t.assignee ? ` · 👤${t.assignee}` : ''}</small>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {selected && <TicketDetail id={selected} admins={admins} onChanged={load} onClose={closeTicket} onOpen={(id) => openTicket(id)} />}
    </section>
  );
}

const AUTOFIX_TEMPLATE = ['고칠 것: ', '기대 동작: ', '건드리지 말 것: ', ''].join('\n');

// 🤖 자동 작업에 맡기기: 관리자가 "어떻게 고칠지" 를 쓰고 확인 → GitLab 이슈에 지시 댓글 + auto-fix 라벨 (큐)
//  → scripts/qa-autofix.sh 가 가져가 고치고 MR (사람이 보고 머지 → 이슈 닫힘 → 신고자 메일)
//  신고 본문은 테스터 글이라 일꾼은 설명으로만 읽는다. 따르는 건 여기 쓴 지시뿐
function AutoFix({ id, t, onDone, onDraftChange }) {
  const sent = t.notes.some((n) => n.body.startsWith('🤖 자동 작업 맡김'));
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(AUTOFIX_TEMPLATE);
  const [reasonText, setReasonText] = useState('');
  const reason = adminReason(reasonText);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = open && text !== AUTOFIX_TEMPLATE;
  useEffect(() => {
    onDraftChange(dirty);
    return () => onDraftChange(false);
  }, [dirty, onDraftChange]);
  const submit = async (e) => {
    e.preventDefault();
    if (!reason) return;
    if (!(await askConfirm('이 지시대로 자동 작업에 맡길까요? 켜 둔 팀원 PC 가 고쳐서 MR 을 만들고, 사람이 보고 머지해요.'))) return;
    setBusy(true); setError('');
    call('POST', `/admin/tickets/${id}/auto-fix`, { instruction: text.trim(), reason })
      .then((r) => { setOpen(false); if (r?.changed === false) tell('이미 자동 작업에 맡긴 티켓이에요.'); onDone(r); })
      .catch((err) => setError(why(err))).finally(() => setBusy(false));
  };
  if (!open) {
    return (
      <p>
        <button type="button" onClick={() => setOpen(true)}>🤖 {sent ? '자동 작업 다시 맡기기' : '자동 작업 맡기기'}</button>
        {sent && <small className="muted"> 맡김 — 진행은 GitLab 이슈 #{t.gitlabIssue.iid} 라벨 · 댓글에서</small>}
      </p>
    );
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>🤖 자동 작업 지시</h3>
      <p className="muted">어떻게 고칠지 써 주세요. 일꾼은 이 지시만 따르고, 신고 내용은 참고 설명으로만 봐요.</p>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <input placeholder="맡기는 사유 (감사 기록, 2자 이상)" value={reasonText} onChange={(e) => setReasonText(e.target.value)} maxLength={500} />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="submit" disabled={busy || text.trim().length < 10 || !reason}>확인 · 맡기기</button>
        <button type="button" className="ghost" onClick={() => setOpen(false)}>취소</button>
      </div>
    </form>
  );
}

function TicketDetail({ id, admins, onChanged, onClose, onOpen }) {
  const panel = useRef(null);
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [pub, setPub] = useState(false);
  const [onceKey, nextKey] = useOnceKey(); // 메모 한 번 = Idempotency-Key 하나 (9번 2-c)
  const [autoFixDirty, setAutoFixDirty] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setT(null); setError(''); setNote(''); setPub(false); setAutoFixDirty(false);
    call('GET', `/admin/tickets/${id}`).then(setT).catch((e) => setError(why(e)));
  }, [id]);
  useEffect(() => {
    const dialog = panel.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const requestClose = async () => {
    if (ticketDetailNeedsCloseConfirmation(note, autoFixDirty) && !(await askConfirm('작성 중인 내용이 있어요. 저장하지 않고 닫을까요?'))) return;
    onClose();
  };
  const cancel = (e) => { e.preventDefault(); requestClose(); };
  const openRelatedTicket = async (nextId) => {
    if (ticketDetailNeedsCloseConfirmation(note, autoFixDirty) && !(await askConfirm('작성 중인 내용이 있어요. 저장하지 않고 다른 티켓을 열까요?'))) return;
    onOpen(nextId);
  };
  const patch = (body) => {
    setError('');
    call('PATCH', `/admin/tickets/${id}`, body).then((r) => { setT(r); onChanged(); }).catch((e) => setError(why(e)));
  };
  const dup = async () => {
    const raw = await askText('원본 티켓 id (전체 또는 앞 8자리 — 보드 카드의 번호)', '');
    if (!raw) return;
    const v = raw.trim().toLowerCase();
    if (v.length === 36) { patch({ duplicateOf: v }); return; }
    call('GET', '/admin/tickets').then((r) => {
      const target = r.tickets.find((x) => x.id.startsWith(v) && x.id !== id);
      if (target) patch({ duplicateOf: target.id }); else setError('그 번호의 티켓을 못 찾았어요.');
    }).catch((e) => setError(why(e)));
  };
  const addNote = async (e) => {
    e.preventDefault();
    if (!note.trim()) return;
    if (pub && !(await askConfirm('유저에게 폰 메일로 답장이 가요. 보낼까요?'))) return;
    call('POST', `/admin/tickets/${id}/notes`, { isPublic: pub, body: note.trim() }, onceKey)
      .then((r) => { setT(r); setNote(''); setPub(false); nextKey(); onChanged(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setError(why(err)); });
  };
  const copy = () => {
    navigator.clipboard?.writeText(gitlabIssueText(t)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })
      .catch(() => askText('복사해서 쓰세요', gitlabIssueText(t), { rows: 6 }));
  };
  if (error && !t) return <dialog ref={panel} className="card ticket-detail" aria-label="티켓 상세" onCancel={cancel}><p className="error">{error}</p><button type="button" className="ghost ticket-detail-close" onClick={requestClose}>닫기</button></dialog>;
  if (!t) return <dialog ref={panel} className="card ticket-detail" aria-label="티켓 상세 불러오는 중" onCancel={cancel}><div className="row ticket-detail-head"><h2>티켓 상세</h2><button type="button" className="ghost ticket-detail-close" onClick={requestClose} aria-label="티켓 상세 닫기">✕</button></div><p className="muted" role="status">불러오는 중…</p></dialog>;
  const c = t.context || {};
  return (
    <dialog ref={panel} className="card ticket-detail" aria-labelledby="ticket-detail-title" onCancel={cancel}>
      <div className="row ticket-detail-head">
        <h2 id="ticket-detail-title">{CATEGORY_LABEL[t.category]} {t.title}</h2>
        <button type="button" className="ghost" onClick={copy}>{copied ? '복사했어요' : 'GitLab 이슈 내용 복사'}</button>
        <button type="button" className="ghost ticket-detail-close" onClick={requestClose} aria-label="티켓 상세 닫기">✕</button>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="muted"><code>{t.id}</code> · {t.reporter}{t.reporterBetaTester ? ' 🧪베타' : ''} (문의 {t.reporterTickets}건) · {when(t.createdAt)}
        {t.rewardCoins != null && <> · 🎁 보상 {t.rewardCoins}코인</>}</p>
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
        <label className="check" title="재현 정보가 좋고 도움이 많이 된 신고. 베타 테스터면 추가 보상 (받아들인 티켓만)">
          <input type="checkbox" checked={!!t.good} disabled={!['TRIAGED', 'IN_PROGRESS', 'RESOLVED'].includes(t.status)}
            onChange={(e) => patch({ good: e.target.checked })} /> 👍 좋은 신고
        </label>
      </div>
      {t.gitlabIssue && <p>GitLab: {t.gitlabIssue.url
        ? <a href={t.gitlabIssue.url} target="_blank" rel="noreferrer">#{t.gitlabIssue.iid}</a> : `#${t.gitlabIssue.iid}`} <small className="muted">(이슈가 닫히면 자동으로 해결)</small></p>}
      {t.gitlabError && <p className="error">GitLab 이슈 실패: {t.gitlabError}</p>}
      {t.gitlabIssue && ['TRIAGED', 'IN_PROGRESS'].includes(t.status) && <AutoFix key={id} id={id} t={t} onDraftChange={setAutoFixDirty} onDone={(r) => { setT(r); onChanged(); }} />}
      {t.duplicateOf && <p>원본: <button type="button" className="ghost" onClick={() => openRelatedTicket(t.duplicateOf)}><code>{short(t.duplicateOf)}</code></button></p>}
      {t.duplicates.length > 0 && <p>이 티켓의 중복: {t.duplicates.map((d) => <button key={d.id} type="button" className="ghost" onClick={() => openRelatedTicket(d.id)}>{d.title}</button>)}</p>}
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
    </dialog>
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
  const mustLeft = items.filter((i) => i.must && results[i.id]?.status !== 'PASS');
  return (
    <section>
      <div className="row">
        <label className="check">배포 버전
          <input list="qa-releases" value={release} onChange={(e) => setRelease(e.target.value.replace(/[^\w.:-]/g, ''))} maxLength={40} />
          <datalist id="qa-releases">{releases.map((r) => <option key={r} value={r} />)}</datalist>
        </label>
        <span className="muted">{done.length}/{items.length} 확인 · 실패 {failed.length} · 필수 남음 {mustLeft.length}</span>
      </div>
      <p className="muted">[필수] 항목이 하나라도 통과가 아니면 배포하지 마세요. 항목은 <code>docs/qa/checklist.json</code> 에서 고쳐요. 실패한 항목은 [티켓 만들기] 한 번이면 QA 보드에 올라가요.</p>
      {error && <p className="error">{error}</p>}
      {release && CHECKLIST.sections.map((s) => (
        <div key={s.id} className="card inner">
          <h3>{s.title} <small className="muted">{s.items.filter((i) => results[i.id]).length}/{s.items.length}</small></h3>
          <table>
            <tbody>
              {s.items.map((it) => {
                const r = results[it.id];
                return (
                  <tr key={it.id} className={r ? `qa-${r.status.toLowerCase()}` : ''}>
                    <td>{it.must && <strong>[필수] </strong>}{it.text}{it.how && <><br /><small>확인 방법: {it.how}</small></>}<br /><small className="muted">{it.id}{r ? ` · ${r.by} ${when(r.updatedAt)}` : ''}</small></td>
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
