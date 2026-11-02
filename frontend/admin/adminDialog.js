// 관리자 확인 창 (브라우저 prompt · confirm · alert 대신). 화면 어디서나 await 로 부른다.
//   const reason = await askText('냥 회수 — 사유');            // 취소 = null
//   if (!(await askConfirm('정말 지울까요?', { danger: true, twice: true }))) return;
//   tell('다른 관리자가 먼저 바꿨어요.');
// 창은 AdminApp 의 <DialogHost /> 하나가 그린다. 한 번에 하나씩, 열린 창이 있으면 줄을 선다.

let host = null;
const waiting = [];

/** DialogHost 가 붙을 때 부른다. 줄 선 요청이 있으면 바로 보여 준다 */
export function attachDialogHost(show) {
  host = show;
  if (waiting.length) host(waiting.shift());
  return () => { if (host === show) host = null; };
}

/** 창 하나가 닫혔다 → 다음 줄 */
export function nextDialog() {
  if (host && waiting.length) host(waiting.shift());
}

function open(req) {
  return new Promise((resolve) => {
    const item = { ...req, resolve };
    if (host && !open.busy) host(item);
    else waiting.push(item);
  });
}
open.busy = false;
export const setDialogBusy = (b) => { open.busy = b; };

/** 글 받기 (prompt 대신). 취소하면 null. opts: { title, placeholder, minLength, maxLength, danger, confirmText } */
export function askText(message, initial = '', opts = {}) {
  return open({ kind: 'text', message, initial: initial ?? '', ...opts });
}

/** 예/아니요 (confirm 대신). opts.twice = 위험한 작업: '확인했어요' 를 체크해야 버튼이 눌린다 */
export function askConfirm(message, opts = {}) {
  return open({ kind: 'confirm', message, ...opts }).then((v) => v === true);
}

/** 알림 (alert 대신) */
export function tell(message) {
  return open({ kind: 'tell', message }).then(() => undefined);
}
