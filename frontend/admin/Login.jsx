import { useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { why } from './adminFormat.js';
import { useI18n } from '../src/i18n.js';

// GitLab 로그인이 켜져 있으면 GitLab 버튼만 (허용된 팀원만 통과), 아니면(로컬 개발) 게임 계정 로그인
const LOGIN_ERRORS = { not_allowed: 'adminLoginErrorNotAllowed', bad_state: 'adminLoginErrorBadState', gitlab_failed: 'adminLoginErrorGitlabFailed', gitlab_off: 'adminLoginErrorGitlabOff' };

export function Login({ onDone }) {
  const { t } = useI18n();
  const [gitlab, setGitlab] = useState(null);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => { const key = LOGIN_ERRORS[new URLSearchParams(location.search).get('error')]; return key ? { key } : ''; });
  useEffect(() => { call('GET', '/admin/auth/config').then((c) => setGitlab(!!c.gitlab)).catch(() => setGitlab(false)); }, []);
  const submit = (e) => {
    e.preventDefault();
    setError('');
    call('POST', '/auth/login', { loginId, password }).then(onDone).catch((err) => setError(why(err)));
  };
  const errorText = error?.key ? t(error.key) : error;
  if (gitlab === null) return <main className="center">{t('adminChecking')}</main>;
  if (gitlab) {
    return (
      <main className="center">
        <div className="card login">
          <h1>{t('adminTitle')}</h1>
          <p className="muted">{t('adminLoginGitlabNote')}</p>
          {errorText && <p className="error">{errorText}</p>}
          <a className="button" href="/api/v1/admin/auth/gitlab/start">{t('adminLoginGitlab')}</a>
        </div>
      </main>
    );
  }
  return (
    <main className="center">
      <form className="card login" onSubmit={submit}>
        <h1>{t('adminLoginTitle')}</h1>
        <label>{t('adminLoginId')}<input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" /></label>
        <label>{t('adminLoginPassword')}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {errorText && <p className="error">{errorText}</p>}
        <button type="submit">{t('adminLoginSubmit')}</button>
      </form>
    </main>
  );
}

export function Logout({ onDone }) {
  const { t } = useI18n();
  return <button type="button" className="ghost" onClick={() => call('POST', '/auth/logout').finally(onDone)}>{t('adminLogout')}</button>;
}

