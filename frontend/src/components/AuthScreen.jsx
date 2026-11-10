import { useEffect, useRef, useState } from 'react';
import { authApi, checkPasswordReset, checkSignup, LIMITS } from '../api/authApi.js';
import { sfx } from '../game/sfx.js';
import { reloadIfStaleBuild } from '../chunkReload.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// 로그인·회원가입 (MVP 2, /api/v1/auth): 시작 화면에서 열림
//  회원가입이 되면 바로 로그인까지 하고 onDone(나, true), 로그인이 되면 onDone(나, false)
//  서버가 준 오류 문구(중복 아이디 등)는 그대로 보여 줌
const COPY_KEYS = {
  login: { title: 'authLoginTitle', lead: 'authLoginLead', submit: 'authLoginSubmit', busy: 'authLoginBusy' },
  signup: { title: 'authSignupTitle', lead: 'authSignupLead', submit: 'authSignupSubmit', busy: 'authSignupBusy' },
  find: { title: 'authFindTitle', lead: 'authFindLead', submit: 'authFindSubmit', busy: 'authFindBusy' },
};
const CHECK = {
  login: (f) => (!f.loginId ? { field: 'loginId', code: 'validationLoginIdRequired' } : !f.password ? { field: 'password', code: 'validationPasswordRequired' } : null),
  signup: checkSignup,
  find: checkPasswordReset,
};

export default function AuthScreen({ mode, onMode, onBack, onDone }) {
  const { t } = useI18n();
  const signup = mode === 'signup', copy = COPY_KEYS[mode];
  const [f, setF] = useState({ loginId: '', nickname: '', email: '', password: '', password2: '' });
  const [err, setErr] = useState(null); // { field?, message }
  const [note, setNote] = useState(null);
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
    if (problem) { sfx.miss(); setErr({ ...problem, message: t(problem.code, problem.values) }); return; }
    setBusy(true); setErr(null); setNote(null);
    let joined = false;
    try {
      if (await reloadIfStaleBuild()) return;
      if (mode === 'find') {
        const { temporaryPassword } = await authApi.requestPasswordReset({ nickname: f.nickname.trim(), email: f.email.trim() });
        sfx.gold(); setF((s) => ({ ...s, password: '', password2: '' })); onMode('login');
        setNote(t('authTemporaryPassword', { password: temporaryPassword }));
        return;
      }
      if (signup) { await authApi.signup({ loginId: f.loginId, password: f.password, email: f.email.trim() }); joined = true; }
      await authApi.login({ loginId: f.loginId, password: f.password });
      const me = await authApi.me();
      sfx.gold();
      await onDone(me, signup);
    } catch (x) {
      sfx.miss();
      if (joined) { setErr({ message: t('authSignupLoginFailed') }); onMode('login'); }
      else setErr({ message: mode !== 'find' && x.status === 401 ? t('errorInvalidCredentials') : localizedErrorMessage(x, t) });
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
        <div className="auth-tabs" role="tablist" aria-label={t('authTabsLabel')}>
          {[['login', t('authLoginSubmit')], ['signup', t('signup')]].map(([m, label]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`chip${mode === m ? ' on' : ''}`} disabled={busy}
              onClick={() => { if (mode !== m) go(m); }}>{label}</button>
          ))}
        </div>
        <h1 className="title">{t(copy.title)}</h1>
        <p className="lead">{t(copy.lead)}</p>
        <form className="auth-form" onSubmit={submit} noValidate>
          {(mode === 'login' || signup) && field('loginId', t('authLoginId'), { ref: firstRef, autoComplete: 'username', maxLength: LIMITS.loginId[1], placeholder: signup ? t('authLoginIdPlaceholder', { min: LIMITS.loginId[0], max: LIMITS.loginId[1] }) : '' })}
          {mode === 'find' && field('nickname', t('authNickname'), { ref: firstRef, autoComplete: 'nickname', maxLength: LIMITS.nickname[1], placeholder: t('authNicknamePlaceholder') })}
          {(signup || mode === 'find') && field('email', t('authEmail'), { type: 'email', autoComplete: 'email', maxLength: 254, placeholder: signup ? t('authEmailPlaceholder') : '' })}
          {mode !== 'find' && field('password', t('authPassword'), { type: 'password', autoComplete: mode === 'login' ? 'current-password' : 'new-password', maxLength: LIMITS.password[1], placeholder: mode === 'login' ? '' : t('authPasswordPlaceholder', { min: LIMITS.password[0] }) })}
          {signup && field('password2', t('authPasswordConfirm'), { type: 'password', autoComplete: 'new-password', maxLength: LIMITS.password[1] })}
          {err && <p className="make-error" role="alert">{err.message}</p>}
          {note && <p className="auth-note" role="status">{note}</p>}
          <div className="auth-foot">
            <button type="button" className="btn" onClick={() => { sfx.click(); onBack(); }} disabled={busy}>{t('authBackHome')}</button>
            <span className="auth-foot-end">
              {mode === 'login' && <button type="button" className="link-btn auth-find-link" onClick={() => go('find')} disabled={busy}>{t('authFindPassword')}</button>}
              <button type="submit" className="btn green" disabled={busy}>{t(busy ? copy.busy : copy.submit)}</button>
            </span>
          </div>
        </form>
      </div>
    </section>
  );
}
