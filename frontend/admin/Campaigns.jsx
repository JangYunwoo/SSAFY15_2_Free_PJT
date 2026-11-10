import { useCallback, useEffect, useState } from 'react';
import { campaignBody } from './adminApi.js';
import { useOnceKey } from './useOnceKey.js';
import { askText, askConfirm } from './adminDialog.js';
import { autoReason } from './adminActions.js';

// ============================================================
//  보상 캠페인 (F-5, admin-console.md §3)
//  만들기(DRAFT) → [미리보기] "N명 · 총 X냥" → [실행] 확인 → 명단 고정 · 지급
//  실행은 미리보기가 준 확인 토큰(10분, 이 관리자 · 이 금액 · 이 인원)을 그대로 보낸다
//  멈춘 캠페인(RUNNING)은 [이어서 지급] — 토큰 없이, 같은 사람에게 두 번 안 줌 (두 관리자가 동시에 눌러도)
// ============================================================

const bell = (n) => `${Number(n ?? 0).toLocaleString('ko-KR')}냥`;
const STATUS = { DRAFT: '준비', RUNNING: '지급 중 (멈춤)', DONE: '끝', CANCELLED: '취소' };
const why = (e) => {
  if (e?.code === 'CONFIRM_TOKEN_INVALID') return '미리보기가 만료됐거나 내용이 바뀌었어요. [미리보기 · 실행] 을 다시 눌러 주세요.';
  return e?.message || '요청에 실패했어요';
};
const progressText = (r) => {
  const p = r?.progress || r || {};
  return `받음 ${p.paid ?? 0} · 건너뜀 ${p.skipped ?? 0} · 남음 ${p.pending ?? 0}${p.failed ? ` · 실패 ${p.failed}` : ''}`;
};
const AMOUNT_PRESETS = [1000, 5000, 10000, 50000];
const REASON_PRESETS = ['점검 보상', '이벤트 보상', '오류 복구'];

export default function Campaigns({ api }) {
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.campaigns().then((r) => setList(r.campaigns)).catch((e) => setMsg(why(e))); }, [api]);
  useEffect(load, [load]);

  const run = async (c) => {
    if (busy) return;
    setMsg('');
    try {
      if (c.status === 'RUNNING') {
        if (!(await askConfirm(`'${c.title}' 남은 ${c.pending}명에게 이어서 줄까요? (이미 받은 사람은 다시 안 받아요)`))) return;
        setBusy(true);
        const r = await api.runCampaign(c.id);
        setMsg(`이어서 줬어요: ${progressText(r)}${r.progress?.pending ? ' — [이어서 지급] 을 다시 눌러 주세요' : ''}`);
        return;
      }
      const p = await api.previewCampaign(c.id);
      const ok = await askConfirm(`'${c.title}' — ${p.count}명 · 총 ${bell(p.total)}\n(1인 ${bell(c.amount)}, 오늘 남은 예산 ${bell(p.budgetLeft)})\n\n지금 명단을 고정하고 지급할까요?`, { danger: true, twice: true, confirmText: '지급' });
      if (!ok) return;
      setBusy(true);
      const r = await api.runCampaign(c.id, p);
      setMsg(r.status === 'DONE'
        ? `지급 끝: ${progressText(r)} · 총 ${bell(r.paidTotal)}`
        : `지급이 멈췄어요: ${progressText(r)} — [이어서 지급] 을 눌러 남은 사람에게 주세요`);
    } catch (e) {
      setMsg(why(e));
    } finally {
      setBusy(false);
      load();
    }
  };
  const cancel = async (c) => {
    if (!(await askConfirm(`'${c.title}' 캠페인을 취소할까요?`, { title: '캠페인 취소', danger: true }))) return;
    const reason = autoReason(`'${c.title}' 캠페인 취소`);
    api.cancelCampaign(c.id, reason).then(() => { setMsg('취소했어요'); load(); }).catch((e) => setMsg(why(e)));
  };

  return (
    <section>
      <CampaignForm api={api} onDone={load} />
      {msg && <p className="muted">{msg}</p>}
      <h3>캠페인</h3>
      <table>
        <thead><tr><th>제목</th><th>1인</th><th>대상</th><th>상태</th><th>받음 · 건너뜀 · 남음</th><th>총액</th><th>만든 · 실행</th><th /></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}>
              <td>{c.title}<br /><small>{c.reason}</small></td>
              <td>{bell(c.amount)}</td>
              <td>{c.target === 'ACTIVE_SINCE' ? `최근 ${c.targetSpec?.days}일 접속` : '전체 회원'}</td>
              <td>{STATUS[c.status] || c.status}</td>
              <td>{c.recipients ? `${c.paid} · ${c.skipped} · ${c.pending}` : '-'}</td>
              <td>{bell(c.paidTotal)}</td>
              <td><small>{c.createdBy}{c.runBy ? ` · ${c.runBy}` : ''}</small></td>
              <td>
                {(c.status === 'DRAFT' || c.status === 'RUNNING') && (
                  <>
                    <button type="button" disabled={busy} onClick={() => run(c)}>{c.status === 'RUNNING' ? '이어서 지급' : '미리보기 · 실행'}</button>
                    <button type="button" className="ghost" onClick={() => cancel(c)}>취소</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length === 0 && <p className="muted">캠페인이 없어요.</p>}
    </section>
  );
}

function CampaignForm({ api, onDone }) {
  const [f, setF] = useState({ title: '', mailBody: '', amount: '', target: 'ALL_MEMBERS', days: '7', reason: '' });
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const { body, error } = campaignBody(f);
    if (error) { setMsg(error); return; }
    api.createCampaign(body, onceKey).then(() => { setMsg('만들었어요 (아직 안 줌). 아래에서 미리보기 · 실행'); setF((x) => ({ ...x, title: '', mailBody: '', amount: '', reason: '' })); nextKey(); onDone(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(why(err)); });
  };
  return (
    <form className="card inner" onSubmit={submit}>
      <h3>🎁 보상 캠페인 만들기</h3>
      <p className="muted">여러 명에게 같은 금액을 지급해요. 먼저 보상안을 만들고, 대상 수와 총액을 확인한 뒤 실행해요.</p>
      <div className="row">
        <label>1. 누구에게<select value={f.target} onChange={set('target')}><option value="ALL_MEMBERS">전체 회원</option><option value="ACTIVE_SINCE">최근 N일 접속한 회원</option></select></label>
        {f.target === 'ACTIVE_SINCE' && <label>최근 며칠<input type="number" min="1" max="90" value={f.days} onChange={set('days')} /></label>}
        <label>2. 한 사람당 얼마<input type="number" min="1" step="1" placeholder="1인 냥" value={f.amount} onChange={set('amount')} /></label>
      </div>
      <div className="preset-row">{AMOUNT_PRESETS.map((value) => <button type="button" className="ghost preset" key={value} onClick={() => setF((x) => ({ ...x, amount: String(value) }))}>{bell(value)}</button>)}</div>
      <label>3. 왜 지급하나요<input placeholder="메모 (선택)" value={f.reason} onChange={set('reason')} maxLength={500} /></label>
      <div className="preset-row">{REASON_PRESETS.map((value) => <button type="button" className="ghost preset" key={value} onClick={() => setF((x) => ({ ...x, reason: value, title: x.title || value }))}>{value}</button>)}</div>
      <input placeholder="유저에게 보일 메일 제목 (40자)" value={f.title} onChange={set('title')} maxLength={40} />
      <input placeholder="유저에게 보일 메일 내용 (200자, 선택)" value={f.mailBody} onChange={set('mailBody')} maxLength={200} />
      <div className="row">
        <button type="submit">보상안 만들고 대상 확인</button>
      </div>
      <p className="muted">정지 · 비활성 계정과 운영 계정은 빠져요. 명단은 [실행] 을 누르는 순간 고정되고, 오늘 서버 지급 예산을 넘으면 한 명도 안 줘요.</p>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}
