// ============================================================
//  🐞 최근 콘솔 오류 20줄 (버그 · 의견 보내기에 자동으로 붙음, docs/designs/admin-console.md §2)
//  console.error · 잡히지 않은 오류 · 처리 안 된 Promise 거절을 링버퍼에 담는다.
//  담을 때 바로 가린다: URL 쿼리 문자열 · token/key/secret/session/password 값 · 이메일 → ***
//  한 줄 500자까지. 서버도 같은 규칙으로 다시 자른다 (admin/feedback/FeedbackContext)
// ============================================================

export const RING_SIZE = 20;
export const LINE_MAX = 500;
const URL_QUERY = /(https?:\/\/[^\s?#"']+)\?[^\s#"']*/g;
const SECRET = /(\b[\w-]*(?:token|key|secret|session|password)[\w-]*"?\s*[=:]\s*"?)[^\s",;&}]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** 한 줄 가리기 · 자르기 */
export function maskLine(text) {
  const s = String(text ?? '').replace(URL_QUERY, '$1?***').replace(SECRET, '$1***').replace(EMAIL, '***');
  return s.length > LINE_MAX ? s.slice(0, LINE_MAX) : s;
}

const show = (a) => {
  if (a instanceof Error) return `${a.name}: ${a.message}${a.stack ? `\n${a.stack.split('\n').slice(1, 4).join('\n')}` : ''}`;
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a); } catch { return String(a); }
};

export function createRing(size = RING_SIZE) {
  const lines = [];
  return {
    push(...args) {
      const at = new Date().toISOString().slice(11, 19);
      lines.push(maskLine(`${at} ${args.map(show).join(' ')}`));
      if (lines.length > size) lines.splice(0, lines.length - size);
    },
    list: () => lines.slice(),
  };
}

const ring = createRing();
export const recentErrors = () => ring.list();

let installed = false;
/** console.error 를 감싸고 window 오류를 듣는다. 두 번 불러도 한 번만 */
export function installConsoleRing(win = globalThis, con = globalThis.console) {
  if (installed || !con) return;
  installed = true;
  const original = con.error.bind(con);
  con.error = (...args) => { try { ring.push(...args); } catch { /* 링버퍼가 게임을 막지 않게 */ } original(...args); };
  win.addEventListener?.('error', (e) => ring.push(e?.error || e?.message || 'error'));
  win.addEventListener?.('unhandledrejection', (e) => ring.push('unhandledrejection', e?.reason ?? ''));
}
