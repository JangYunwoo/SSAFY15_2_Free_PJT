import { useCallback, useEffect, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { adminApi, adminReason, doneText, featureSwitchBody, SWITCH_MAX_DAYS } from './adminApi.js';
import { useOnceKey } from './useOnceKey.js';
import { askText, askConfirm, tell } from './adminDialog.js';

// 기능 스위치 (9번 2-d): 게임 새 방 · AI 생성 · 마켓 · 카지노를 잠깐 막는다. 진행 중인 판은 그대로.
// 바꾸기 = 사유 + 화면이 본 version (다른 관리자가 먼저 바꿨으면 다시 불러옴) + 창 하나에 Idempotency-Key 하나.

const api = adminApi(call, newKey);
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

export default function FeatureSwitches() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => {
    api.featureSwitches().then((r) => { setList(r.switches); setError(''); }).catch((e) => setError(e?.message || '불러오지 못했어요.'));
  }, []);
  useEffect(load, [load]);

  const reset = async (sw) => {
    const raw = await askText(`${sw.code} 기본값(켜짐)으로 되돌리기 — 사유 (2자 이상)`, '');
    if (raw === null) return;
    const reason = adminReason(raw);
    if (!reason) { tell('사유를 2~500자로 써 주세요.'); return; }
    api.resetFeatureSwitch(sw.code, reason).then((r) => { setMsg(doneText(r, `${sw.code} 를 기본값으로 되돌렸어요.`)); load(); })
      .catch((e) => setError(e?.message || '되돌리지 못했어요.'));
  };

  const off = (list || []).filter((s) => !s.effective);
  return (
    <section>
      <h3>기능 스위치</h3>
      {off.length > 0 && <p className="error">꺼진 기능: {off.map((s) => s.code).join(' · ')}</p>}
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {!list ? <p>불러오는 중…</p> : (
        <table>
          <thead><tr><th>스위치</th><th>막는 것</th><th>지금</th><th>만료</th><th>유저 안내</th><th>사유 · 바꾼 사람</th><th /></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.code} className={s.effective ? undefined : 'warn'}>
                <td><code>{s.code}</code></td>
                <td>{s.description}</td>
                <td>{s.effective ? '켜짐' : <b className="error">꺼짐</b>}{s.enabled !== s.effective && <small> (만료됨 → 기본값)</small>}</td>
                <td>{s.expiresAt ? when(s.expiresAt) : s.version ? '무기한' : '-'}</td>
                <td><small>{s.message || (s.effective ? '' : s.defaultMessage)}</small></td>
                <td><small>{s.reason || ''}{s.updatedByName ? ` — ${s.updatedByName} ${when(s.updatedAt)}` : ''}</small></td>
                <td>
                  <button type="button" className={s.effective ? 'danger' : undefined} onClick={() => setEditing({ sw: s, enabled: !s.effective })}>{s.effective ? '끄기' : '켜기'}</button>
                  {s.version > 0 && <button type="button" className="ghost" onClick={() => reset(s)}>기본값</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <SwitchForm key={`${editing.sw.code}-${editing.enabled}`} sw={editing.sw} enabled={editing.enabled}
        onClose={() => setEditing(null)} onDone={(text) => { setEditing(null); setMsg(text); load(); }} onStale={() => { setEditing(null); load(); }} />}
      <p className="muted">주민(NPC) 대화는 &quot;주민&quot; 탭의 운영 모드에서 켜고 꺼요.</p>
    </section>
  );
}

function SwitchForm({ sw, enabled, onClose, onDone, onStale }) {
  const [expiresAt, setExpiresAt] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [onceKey, nextKey] = useOnceKey();
  const submit = async (e) => {
    e.preventDefault();
    const { body, error: bad } = featureSwitchBody(sw, { enabled, expiresAt, message, reason });
    if (bad) { setError(bad); return; }
    if (!(await askConfirm(`${sw.code} 를 ${enabled ? '켤까요' : '끌까요'}?`))) return;
    setBusy(true);
    api.setFeatureSwitch(sw.code, body, onceKey)
      .then(() => { nextKey(); onDone(`${sw.code} 를 ${enabled ? '켰어요' : '껐어요'}.`); })
      .catch((err) => {
        if (err?.code === 'VERSION_CONFLICT') { tell('다른 관리자가 먼저 바꿨어요. 새로 불러올게요.'); onStale(); return; }
        if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey();
        setError(err?.message || '바꾸지 못했어요.');
      })
      .finally(() => setBusy(false));
  };
  return (
    <form className="card warn" onSubmit={submit}>
      <h4>{sw.code} {enabled ? '켜기' : '끄기'}</h4>
      <label>만료 (비우면 무기한, 최대 {SWITCH_MAX_DAYS}일 — 지나면 기본값으로)<input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></label>
      {!enabled && <input placeholder={`유저 안내 (200자, 비우면: ${sw.defaultMessage})`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />}
      <input placeholder="사유 (기록용, 2자 이상)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      <div className="row">
        <button type="submit" disabled={busy}>{enabled ? '켜기' : '끄기'}</button>
        <button type="button" className="ghost" onClick={onClose}>닫기</button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
