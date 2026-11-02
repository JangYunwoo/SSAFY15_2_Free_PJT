import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import FeatureSwitches from './FeatureSwitches.jsx';
import { FLAG_LABEL, fishingAdminApi } from './fishingAdmin.js';
import { adminReason } from './adminApi.js';

// 기능 스위치: 무언가를 잠깐 끄거나 켜는 것은 모두 여기 (서비스 스위치 · 낚시 기능 · 주민 대화 모드). 모두 사유 필수 · 감사 로그.
const why = (e) => e?.message || '요청에 실패했어요';

export default function Switches() {
  return (
    <section>
      <h2>기능 스위치</h2>
      <p className="muted">문제가 생겼을 때 기능을 잠깐 끄는 곳이에요. 진행 중인 판은 그대로 두고 새로 시작하는 것만 막아요.</p>
      <FeatureSwitches />
      <FishingFlags />
      <NpcMode />
    </section>
  );
}

/** 낚시 기능 켜기 · 끄기 (7번 9장) */
function FishingFlags() {
  const api = useMemo(() => fishingAdminApi(call, newKey), []);
  const [flags, setFlags] = useState(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { api.overview().then((d) => setFlags(d.flags || {})).catch((e) => setMsg(why(e))); }, [api]);
  useEffect(load, [load]);
  const flip = (code, on) => {
    const r = adminReason(reason);
    if (!r) { setMsg('사유를 2자 이상 적어 주세요'); return; }
    api.setFlag(code, on, r).then(() => { setMsg(`${FLAG_LABEL[code] || code} ${on ? '켬' : '끔'}`); load(); }).catch((e) => setMsg(why(e)));
  };
  return (
    <div className="card inner">
      <h3>낚시</h3>
      <label>사유 <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="바꾸는 이유 (감사 로그)" /></label>
      {msg && <p className="muted" role="status">{msg}</p>}
      {!flags ? <p className="muted">불러오는 중…</p> : (
        <ul className="plain">
          {Object.entries(flags).map(([code, on]) => (
            <li key={code}><label><input type="checkbox" checked={!!on} onChange={(e) => flip(code, e.target.checked)} /> {FLAG_LABEL[code] || code}</label></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const CONTROL_LABEL = { auto: '🤖 AI 대화 (자동)', notes: '📒 정해 둔 대답만 (AI 끔)', off: '⛔ 대화 끔 (고정 대사)' };

/** 주민(NPC) 대화 모드 */
function NpcMode() {
  const [status, setStatus] = useState(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { call('GET', '/admin/npc/ops?hours=1').then((d) => setStatus(d.status)).catch((e) => setMsg(why(e))); }, []);
  useEffect(load, [load]);
  const set = (mode) => {
    const r = adminReason(reason);
    if (!r) { setMsg('사유를 2자 이상 적어 주세요'); return; }
    setBusy(true);
    call('POST', '/admin/npc/control', { mode, reason: r }).then(() => { setMsg(`${CONTROL_LABEL[mode]} 로 바꿨어요.`); load(); })
      .catch((e) => setMsg(why(e))).finally(() => setBusy(false));
  };
  return (
    <div className="card inner">
      <h3>주민 (NPC) 대화</h3>
      {status && <p>지금: <b>{CONTROL_LABEL[status.control] || status.control}</b></p>}
      <label>사유 <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="바꾸는 이유 (감사 로그)" /></label>
      <div className="row">
        {['auto', 'notes', 'off'].map((m) => (
          <button key={m} type="button" className={m === 'off' ? 'danger' : 'ghost'} disabled={busy || !status || status.control === m} onClick={() => set(m)}>{CONTROL_LABEL[m]}</button>
        ))}
      </div>
      <p className="muted">정해 둔 대답만: GPU · 모델 문제가 있을 때 · 대화 끔: 대사가 위험할 때. 서버를 다시 켜면 AI 대화로 돌아가요 — 오래 끄려면 NPC_ENABLED=false.</p>
      {msg && <p className="muted" role="status">{msg}</p>}
    </div>
  );
}
