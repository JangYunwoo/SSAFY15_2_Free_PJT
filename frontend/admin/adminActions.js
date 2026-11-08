import { useState } from 'react';
import { newKey } from '../src/api/v1.js';
import { why } from './adminFormat.js';
import { askConfirm } from './adminDialog.js';

// 관리자 동작 공통 (작업지시 6번 "이유 입력 제거"): 서술형 사유를 묻지 않는다.
//  - 감사 기록에는 작업 이름(label) · 관리자 · 대상 · 시각이 자동으로 남는다 (서버 AdminAuditLog)
//  - 위험한 작업(danger: 삭제 · 대량 변경 · 회수 등)은 최종 확인만 받는다 (이유는 쓰게 하지 않음)

/**
 * 화면 문구("… 하는 이유", "… — 사유 (기록용 …)")에서 작업 이름만 남겨 감사 기록 사유로 쓴다. 늘 2~500자.
 * 예) "돼산 설정을 바꾸는 이유" → "돼산 설정을 바꾸기"
 */
export function autoReason(label) {
  let t = String(label ?? '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*[—-]\s*사유.*$/, '').replace(/\s*사유.*$/, '').replace(/\s*\(?감사 기록\)?.*$/, '');
  t = t.replace(/(하는|하려는)\s*이유\s*[?:]?$/, '하기').replace(/(는|은)\s*이유\s*[?:]?$/, '기').replace(/\s*이유\s*[?:]?$/, '').trim();
  if (t.length < 2) t = `관리자 작업${t ? ` ${t}` : ''}`;
  return t.length > 500 ? t.slice(0, 500) : t;
}

/** 선택 메모 칸: 적었으면 그 메모(2~500자 다듬음), 비었거나 너무 짧으면 작업 이름 */
export function memoReason(raw, label) {
  const t = typeof raw === 'string' ? raw.trim() : '';
  return t.length >= 2 ? t.slice(0, 500) : autoReason(label);
}

/** 예전 "사유 묻기" 자리: 이제 묻지 않고 작업 이름을 돌려준다 (danger 면 확인만). 취소하면 null */
export async function askReason(label, { danger = false } = {}) {
  if (danger && !(await askConfirm(`${label} — 진행할까요?`, { title: label, danger: true, twice: true }))) return null;
  return autoReason(label);
}

// 버튼 하나 = (위험하면 확인) → API. 결과 글은 위에 한 줄로
export function useAction(onDone) {
  const [msg, setMsg] = useState('');
  const run = async (label, ask, fn, danger = false) => {
    const key = newKey(); // 이 버튼 한 번 = Idempotency-Key 하나 (9번 2-c)
    if ((ask || danger) && !(await askConfirm(ask || `${label} — 진행할까요?`, { title: label, danger, twice: danger }))) return;
    setMsg('');
    fn(autoReason(label), key).then((m) => { setMsg(m); onDone?.(); }).catch((e) => setMsg(why(e)));
  };
  return [msg, run];
}

