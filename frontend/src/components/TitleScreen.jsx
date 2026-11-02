import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sfx } from '../game/sfx.js';
import { authApi } from '../api/authApi.js';
import { ui, useUi, toast } from '../game/ui.js';
import Portrait from './Portrait.jsx';
import AuthScreen from './AuthScreen.jsx';
import Credits from './Credits.jsx';
import { authEntryTarget, authenticatedAccount, refreshAuthenticatedAccount } from '../game/authShortcut.js';
import { formatPlayTime } from '../game/playTime.js';

// 시작 화면: 제목 · 이어하기/새로 시작 → (처음이면) 냥시장의 동글서울 소개 → 주민 만들기
//  계정(MVP 2): 로그인·회원가입 화면, 로그인한 닉네임·로그아웃 (GET /api/v1/me 로 확인)
const INTRO = [
  { shot: 'home', text: '어서 와요! 나는 동글서울 냥시장이에요.\n서울을 꼭 닮은 이 섬에 새 주민이 온다고 해서 기다리고 있었어요.' },
  { shot: 'seoul', text: '경복궁, 남산, 롯데타워…\n서울 25개 구의 명소를 직접 걸어 다니며 구경할 수 있어요.' },
  { shot: 'river', text: '한강엔 다리가 여섯 개나 있어요.\n초록 순환열차와 수상택시를 타고 섬 끝까지 가 봐요.' },
  { shot: 'games', text: '노란 별 옆 주민에게 말을 걸면 미니게임을 할 수 있어요.' },
  { shot: 'friends', text: '동글서울의 주민들을 만나 이야기를 나눠 보세요.' },
  { shot: 'friends', text: '그럼 먼저… 어떤 주민인지 소개해 줄래요?' },
];
const TYPE_SPEED = 38; // 초당 글자 수

export default function TitleScreen({ engine }) {
  // 비밀번호 재설정 메일의 링크(?resetToken=)로 들어오면 새 비밀번호 화면부터. 토큰은 주소창에서 바로 지운다
  const [resetToken] = useState(() => new URLSearchParams(location.search).get('resetToken'));
  const [view, setView] = useState(resetToken ? 'reset' : 'menu'); // menu | intro | login | signup | find | reset | credits
  useEffect(() => {
    if (resetToken) history.replaceState(history.state, '', location.pathname + location.hash);
  }, [resetToken]);
  const [gitlabEnabled, setGitlabEnabled] = useState(null);
  useUi((s) => s.player);
  const saved = engine.saved();
  const online = null;
  const rawAccount = useUi((s) => s.account);
  const account = authenticatedAccount(rawAccount); // 만료된 세션도 로그인 화면을 다시 보여 준다
  useEffect(() => {
    if (!account) return undefined;
    let alive = true, busy = false;
    const refresh = async () => {
      if (!alive || busy) return;
      busy = true;
      await refreshAuthenticatedAccount({
        api: authApi,
        current: ui.get().account,
        onChanged: (me) => (alive ? engine.adoptAccount(me) : undefined),
        onExpired: () => { if (alive) engine.endSession(); },
      });
      busy = false;
    };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => { alive = false; window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', visible); };
  }, [account?.id, engine]);
  // 다른 곳에서 "이 화면을 열어 줘" (로그인 풀림 → 다시 로그인)
  const want = useUi((s) => s.titleView);
  useEffect(() => {
    if (!want) return;
    if (want !== 'auth') { setView(want); ui.set({ titleView: null }); return; }
    const target = authEntryTarget();
    ui.set({ titleView: null });
    setView(target);
  }, [want]);
  useEffect(() => { authApi.gitlabConfig().then((v) => setGitlabEnabled(v.enabled === true)).catch(() => setGitlabEnabled(null)); }, []);

  const signedIn = (me) => engine.adoptAccount(me);
  const logout = async () => {
    sfx.click();
    try { await authApi.logout(); engine.endSession(); toast('로그아웃했어요'); } catch (e) { toast(e.message); }
  };
  const afterAuth = async (me, joined) => {
    await signedIn(me);
    if (joined) { setView('intro'); return; }
    setView('menu');
    if (engine.saved()) engine.continueGame(); else engine.startNew();
  };
  const startIntro = () => { sfx.unlock(); sfx.open(); setView('intro'); };

  if (view === 'intro') return <Intro engine={engine} onBack={() => { engine.titleShot('home'); setView('menu'); }} />;
  if (view === 'credits') return <CreditsView onBack={() => { sfx.click(); setView('menu'); }} />;
  if (['login', 'signup', 'find', 'reset'].includes(view)) return <AuthScreen mode={view} onMode={setView} onBack={() => setView('menu')} onDone={afterAuth} resetToken={resetToken} />;
  return <Menu engine={engine} saved={saved} online={online} account={account} gitlabEnabled={gitlabEnabled}
    onAuth={(mode) => { sfx.unlock(); sfx.click(); setView(mode); }} onLogout={logout} onCredits={() => { sfx.click(); setView('credits'); }}
    onNew={startIntro} />;
}

// 누적 플레이 시간 앞 작은 시계 (글자색을 따라감)
const ClockIcon = () => (
  <svg className="title-card-clock" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.3" />
    <path d="M8 4.6V8l2.4 1.6" />
  </svg>
);

function Menu({ engine, saved, online, account, gitlabEnabled, onAuth, onLogout, onNew, onCredits }) {
  // Enter: 이어하기(저장이 있으면) 또는 시작하기
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      if (!account) return;
      if (saved) engine.continueGame(); else onNew();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine, saved, account, onNew]);

  // 이어하기 카드의 누적 플레이 시간: 닉네임 · 냥이 잘릴 만큼 좁으면 시간부터 숨김 (화면 너비 · 글자가 바뀌면 다시 재봄)
  const playTime = formatPlayTime(saved?.playSeconds);
  const cardText = useRef(null);
  const [width, setWidth] = useState(() => innerWidth);
  const [timeFits, setTimeFits] = useState(true);
  useEffect(() => { const onResize = () => setWidth(innerWidth); addEventListener('resize', onResize); return () => removeEventListener('resize', onResize); }, []);
  useLayoutEffect(() => { setTimeFits(true); }, [saved?.name, saved?.coins, playTime, width]);
  useLayoutEffect(() => {
    const box = cardText.current;
    if (!timeFits || !playTime || !box) return;
    const name = box.querySelector('b'), coins = box.querySelector('em');
    if ((name && name.scrollWidth > name.clientWidth + 1) || (coins && coins.scrollWidth > box.clientWidth + 1)) setTimeFits(false);
  });

  return (
    <section id="titleScreen" className="screen">
      <div className="title-logo">
        <p className="title-kicker">함께 사는 동글동글 주민 생활</p>
        <h1>동글<br /><span>서울</span></h1>
        <i className="title-heart" aria-hidden="true">♥</i>
      </div>
      <div className="title-menu">
        {account && saved && (
          <button type="button" className="title-card" onClick={() => engine.continueGame()}>
            <Portrait look={saved.look} size={58} />
            <span className="title-card-text" ref={cardText}>
              <small>이어하기</small>
              <b>{saved.name}</b>
              <em><i className="coin" /> {saved.coins.toLocaleString()} 냥</em>
            </span>
            {playTime && timeFits && <span className="title-card-time" title="누적 플레이 시간"><ClockIcon />{playTime}</span>}
            <span className="title-card-go" aria-hidden="true">▶</span>
          </button>
        )}
        {/* 아직 주민을 안 만든 회원만 (이미 만들었으면 모습은 게임 안 옷장 · 미용실 · 성형외과에서 바꿈) */}
        {account && !saved && <button type="button" className="btn big green title-start" onClick={onNew}>회원 모습 고르기</button>}
        {!account && <p className="title-note">{gitlabEnabled === true
          ? '아이디·비밀번호 또는 GitLab 계정으로 로그인할 수 있어요.'
          : '아이디와 비밀번호로 로그인하거나 새로 가입할 수 있어요.'}</p>}
        <div className="title-account">
          {account ? (
            <span className="pill who">{saved?.look ? <Portrait look={saved.look} size={26} /> : '👤'} <b>{account.nicknamePending ? '닉네임 미설정' : account.nickname}</b>{account.nicknamePending ? '' : ' 님'} <button type="button" className="link-btn" onClick={onLogout}>로그아웃</button></span>
          ) : (
            <><button type="button" className="btn" onClick={() => onAuth('login')}>아이디 로그인</button>
              <button type="button" className="btn" onClick={() => onAuth('signup')}>회원가입</button>
              {gitlabEnabled === true && <button type="button" className="btn green" onClick={() => location.assign('/api/v1/auth/gitlab/start')}>GitLab로 로그인 · 가입</button>}</>
          )}
        </div>
        {online && (
          <p className="title-online pill">
            <span className="dot" />
            {online.online ? <>지금 주민 <b>{online.online}</b>명이 놀고 있어요</> : '아직 아무도 없어요. 첫 주민이 되어 보세요!'}
          </p>
        )}
        <button type="button" className="link-btn title-credits-link" onClick={onCredits}>🎵 크레딧</button>
      </div>
      <p className="title-foot">{account ? (saved ? 'Enter 이어하기' : 'Enter 시작') : '로그인이 필요해요'}</p>
    </section>
  );
}

// 크레딧: 배경음악 출처 (CC BY 4.0)
function CreditsView({ onBack }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onBack(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <section id="titleScreen" className="screen">
      <div className="title-credits" role="dialog" aria-labelledby="title-credits-head">
        <h2 id="title-credits-head">🎵 크레딧</h2>
        <h3>배경음악</h3>
        <Credits />
        <button type="button" className="btn" onClick={onBack}>돌아가기 <kbd>Esc</kbd></button>
      </div>
    </section>
  );
}

function Intro({ engine, onBack }) {
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(0);
  const line = INTRO[i].text, done = shown >= line.length, last = i === INTRO.length - 1;

  useEffect(() => { engine.titleShot(INTRO[i].shot); setShown(0); }, [i, engine]);
  // 한 글자씩 (원래 동글서울 말풍선처럼)
  useEffect(() => {
    if (done) return undefined;
    const t = setInterval(() => setShown((n) => { if (n % 3 === 0) sfx.talk(); return n + 1; }), 1000 / TYPE_SPEED);
    return () => clearInterval(t);
  }, [i, done]);

  const next = () => {
    if (!done) { setShown(line.length); return; }
    sfx.click();
    if (last) engine.startNew(); else setI(i + 1);
  };
  const prev = () => { sfx.click(); if (i === 0) onBack(); else setI(i - 1); };

  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat) return;
      if (['Enter', ' ', 'ArrowRight'].includes(e.key)) { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'Escape') { sfx.click(); engine.startNew(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  return (
    <section id="introScreen" className="screen">
      <button type="button" className="pill btn-pill intro-skip" onClick={() => { sfx.click(); engine.startNew(); }}>건너뛰기 <small>Esc</small></button>
      <div className="intro-box">
        <span className="intro-speaker">냥시장</span>
        <button type="button" className="intro-text" onClick={next}>
          {line.slice(0, shown)}
          {done && <i className="intro-more" aria-hidden="true">{last ? '' : '▼'}</i>}
        </button>
        <div className="intro-foot">
          <div className="intro-dots" aria-label={`${i + 1} / ${INTRO.length}`}>
            {INTRO.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'seen' : ''} />)}
          </div>
          <button type="button" className="btn" onClick={prev}>이전</button>
          <button type="button" className={`btn ${last ? 'green' : ''}`} onClick={next}>{last ? '주민 만들기 ▶' : '다음'}</button>
        </div>
      </div>
    </section>
  );
}
