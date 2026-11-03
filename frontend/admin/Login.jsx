import { useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { why } from './adminFormat.js';

// GitLab 로그인이 켜져 있으면 GitLab 버튼만 (허용된 팀원만 통과), 아니면(로컬 개발) 게임 계정 로그인
const LOGIN_ERRORS = {
  not_allowed: '관리자로 등록된 GitLab 계정이 아니에요.',
  bad_state: '로그인이 만료됐어요. 다시 눌러 주세요.',
  gitlab_failed: 'GitLab 에서 정보를 받지 못했어요. 잠시 뒤 다시 해 주세요.',
  gitlab_off: 'GitLab 로그인이 아직 설정되지 않았어요.',
};

export function Login({ onDone }) {
  const [gitlab, setGitlab] = useState(null);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => LOGIN_ERRORS[new URLSearchParams(location.search).get('error')] || '');
  useEffect(() => { call('GET', '/admin/auth/config').then((c) => setGitlab(!!c.gitlab)).catch(() => setGitlab(false)); }, []);
  const submit = (e) => {
    e.preventDefault();
    setError('');
    call('POST', '/auth/login', { loginId, password }).then(onDone).catch((err) => setError(why(err)));
  };
  if (gitlab === null) return <main className="center">확인 중…</main>;
  if (gitlab) {
    return (
      <main className="center">
        <div className="card login">
          <h1>동글서울 관리자</h1>
          <p className="muted">팀원 GitLab(lab.ssafy.com) 계정으로 로그인해요.</p>
          {error && <p className="error">{error}</p>}
          <a className="button" href="/api/v1/admin/auth/gitlab/start">GitLab 으로 로그인</a>
        </div>
      </main>
    );
  }
  return (
    <main className="center">
      <form className="card login" onSubmit={submit}>
        <h1>동글서울 관리자 로그인</h1>
        <label>아이디<input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" /></label>
        <label>비밀번호<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {error && <p className="error">{error}</p>}
        <button type="submit">로그인</button>
      </form>
    </main>
  );
}

export function Logout({ onDone }) {
  return <button type="button" className="ghost" onClick={() => call('POST', '/auth/logout').finally(onDone)}>로그아웃</button>;
}

