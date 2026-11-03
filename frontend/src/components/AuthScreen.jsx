import { useEffect, useRef, useState } from 'react';
import { authApi, checkSignup, isEmail, LIMITS } from '../api/authApi.js';
import { sfx } from '../game/sfx.js';
import { reloadIfStaleBuild } from '../chunkReload.js';

// 로그인·회원가입 (MVP 2, /api/v1/auth): 시작 화면에서 열림
//  회원가입이 되면 바로 로그인까지 하고 onDone(나, true), 로그인이 되면 onDone(나, false)
//  서버가 준 오류 문구(중복 아이디 등)는 그대로 보여 줌
//  비밀번호 찾기(find): 가입 이메일로 링크 메일 → 링크로 열리면 새 비밀번호(reset)
const COPY = {
  login: { title: '다시 왔군요!', lead: '아이디와 비밀번호로 로그인해요.', submit: '로그인', busy: '로그인하는 중…' },
  signup: { title: '동글서울 주민 등록', lead: '퀘스트·과일·냥은 계정에 저장돼요. 모습·위치는 이 브라우저에 저장돼요.', submit: '가입하고 이사 가기', busy: '등록하는 중…' },
  find: { title: '비밀번호 찾기', lead: '가입할 때 쓴 이메일로 비밀번호를 바꾸는 링크를 보내요.', submit: '메일 보내기', busy: '보내는 중…' },
  reset: { title: '새 비밀번호', lead: '앞으로 쓸 비밀번호를 정해 주세요.', submit: '비밀번호 바꾸기', busy: '바꾸는 중…' },
};
const CHECK = {
  login: (f) => (!f.loginId ? { field: 'loginId', message: '아이디를 입력해 주세요' } : !f.password ? { field: 'password', message: '비밀번호를 입력해 주세요' } : null),
  signup: checkSignup,
  find: (f) => (isEmail(f.email.trim()) ? null : { field: 'email', message: '이메일 주소를 확인해 주세요' }),
  reset: (f) => (f.password.length < LIMITS.password[0] || f.password.length > LIMITS.password[1]
    ? { field: 'password', message: `비밀번호는 ${LIMITS.password[0]}~${LIMITS.password[1]}자로 써 주세요` }
    : f.password !== f.password2 ? { field: 'password2', message: '비밀번호가 서로 달라요' } : null),
};

export default function AuthScreen({ mode, onMode, onBack, onDone, resetToken, onResetCompleted }) {
  const signup = mode === 'signup', copy = COPY[mode];
  const [f, setF] = useState({ loginId: '', email: '', password: '', password2: '' });
  const [err, setErr] = useState(null); // { field?, message }
  const [note, setNote] = useState(null); // 오류가 아닌 안내 (메일 보냄 · 비밀번호 바뀜)
  const [busy, setBusy] = useState(false);
  const firstRef = useRef(null);

  useEffect(() => { firstRef.current?.focus(); }, [mode]);
  useEffect(() => { void reloadIfStaleBuild(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { sfx.click(); onBack(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [busy, onBack]);

  const set = (k) => (e) => { const v = e.target.value; setF((s) => ({ ...s, [k]: v })); setErr(null); };
  const go = (m) => { sfx.click(); setErr(null); setNote(null); onMode(m); };
  const bad = (k) => err?.field === k;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const problem = CHECK[mode](f);
    if (problem) { sfx.miss(); setErr(problem); return; }
    setBusy(true); setErr(null); setNote(null);
    let joined = false;
    try {
      if (await reloadIfStaleBuild()) return;
      if (mode === 'find') {
        await authApi.requestPasswordReset(f.email.trim());
        sfx.gold(); setNote('가입한 이메일이면 링크를 보냈어요. 메일함(스팸함도)을 확인해 주세요.');
        return;
      }
      if (mode === 'reset') {
        await authApi.resetPassword({ token: resetToken, password: f.password });
        onResetCompleted?.();
        sfx.gold(); setF((s) => ({ ...s, password: '', password2: '' })); onMode('login');
        setNote('비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.');
        return;
      }
      if (signup) { await authApi.signup({ loginId: f.loginId, password: f.password, email: f.email.trim() }); joined = true; }
      await authApi.login({ loginId: f.loginId, password: f.password });
      const me = await authApi.me();
      sfx.gold();
      await onDone(me, signup);
    } catch (x) {
      sfx.miss();
      if (joined) { setErr({ message: `가입은 됐어요. 로그인하지 못했어요: ${x.message}` }); onMode('login'); }
      else setErr({ message: x.status === 401 ? '아이디나 비밀번호가 맞지 않아요' : x.message });
    } finally {
      setBusy(false);
    }
  };

  const field = (k, label, props) => (
    <label className="auth-field">
      <span>{label}</span>
      <input value={f[k]} onChange={set(k)} aria-invalid={bad(k)} disabled={busy} spellCheck={false} {...props} />
    </label>
  );

  return (
    <section id="authScreen" className="screen">
      <div className="panel auth-panel">
        <div className="auth-tabs" role="tablist" aria-label="로그인·회원가입">
          {[['login', '로그인'], ['signup', '회원가입']].map(([m, t]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`chip${mode === m ? ' on' : ''}`} disabled={busy}
              onClick={() => { if (mode !== m) go(m); }}>{t}</button>
          ))}
        </div>
        <h1 className="title">{copy.title}</h1>
        <p className="lead">{copy.lead}</p>
        <form className="auth-form" onSubmit={submit} noValidate>
          {(mode === 'login' || signup) && field('loginId', '아이디', { ref: firstRef, autoComplete: 'username', maxLength: LIMITS.loginId[1], placeholder: signup ? `영문·숫자 ${LIMITS.loginId[0]}~${LIMITS.loginId[1]}자` : '' })}
          {(signup || mode === 'find') && field('email', '이메일', { ref: mode === 'find' ? firstRef : undefined, type: 'email', autoComplete: 'email', maxLength: 254, placeholder: signup ? '비밀번호를 잊었을 때 써요' : '' })}
          {mode !== 'find' && field('password', mode === 'reset' ? '새 비밀번호' : '비밀번호', { ref: mode === 'reset' ? firstRef : undefined, type: 'password', autoComplete: mode === 'login' ? 'current-password' : 'new-password', maxLength: LIMITS.password[1], placeholder: mode === 'login' ? '' : `${LIMITS.password[0]}자 이상` })}
          {(signup || mode === 'reset') && field('password2', mode === 'reset' ? '새 비밀번호 확인' : '비밀번호 확인', { type: 'password', autoComplete: 'new-password', maxLength: LIMITS.password[1] })}
          {err && <p className="make-error" role="alert">{err.message}</p>}
          {note && <p className="auth-note" role="status">{note}</p>}
          <div className="auth-foot">
            <button type="button" className="btn" onClick={() => { sfx.click(); onBack(); }} disabled={busy}>처음으로</button>
            <span className="auth-foot-end">
              {mode === 'login' && <button type="button" className="link-btn auth-find-link" onClick={() => go('find')} disabled={busy}>비밀번호 찾기</button>}
              <button type="submit" className="btn green" disabled={busy}>{busy ? copy.busy : copy.submit}</button>
            </span>
          </div>
        </form>
      </div>
    </section>
  );
}
