import { useState } from 'react';
import { newKey } from '../src/api/v1.js';
import { adminReason } from './adminApi.js';
import { why } from './adminFormat.js';
import { askConfirm, askText, tell } from './adminDialog.js';

// 관리자 위험 동작 공통: 사유 묻기 · 확인 · 한 번만 보내기 (9번 2-c)

/** 사유 묻기 (2~500자). 취소하거나 짧으면 null → 보내지 않는다 */
export async function askReason(label) {
  const raw = await askText(`${label} — 사유 (기록용, 2자 이상)`, '', { minLength: 2 });
  if (raw === null) return null;
  const reason = adminReason(raw);
  if (!reason) tell('사유를 2~500자로 써 주세요.');
  return reason;
}

// 버튼 하나 = 사유 묻기 → 확인 → API. 결과 글은 위에 한 줄로
export function useAction(onDone) {
  const [msg, setMsg] = useState('');
  const run = async (label, ask, fn, danger = false) => {
    const key = newKey(); // 이 확인 창 한 번 = Idempotency-Key 하나 (9번 2-c)
    const raw = await askText(`${label} — 사유 (기록용, 2자 이상)`, '', { title: label, minLength: 2, danger });
    if (raw === null) return;
    const reason = adminReason(raw);
    if (!reason) { setMsg('사유를 2~500자로 써야 해요.'); return; }
    if (ask && !(await askConfirm(ask, { title: label, danger, twice: danger }))) return;
    setMsg('');
    fn(reason, key).then((m) => { setMsg(m); onDone?.(); }).catch((e) => setMsg(why(e)));
  };
  return [msg, run];
}

