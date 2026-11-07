import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sfx } from '../game/sfx.js';
import { authApi } from '../api/authApi.js';
import { ui, useUi, toast } from '../game/ui.js';
import Portrait from './Portrait.jsx';
import AuthScreen from './AuthScreen.jsx';
import Credits from './Credits.jsx';
import { authEntryTarget, authenticatedAccount, refreshAuthenticatedAccount } from '../game/authShortcut.js';
import { formatPlayTime } from '../game/playTime.js';
import { useI18n } from '../i18n.js';
import LanguageSelector from './LanguageSelector.jsx';

// 시작 화면: 제목 · 이어하기/새로 시작 → (처음이면) 냥시장의 동글서울 소개 → 주민 만들기
//  계정(MVP 2): 로그인·회원가입 화면, 로그인한 닉네임·로그아웃 (GET /api/v1/me 로 확인)
// 냥시장 소개 (문구는 번역 키 · Intro 가 t 로 읽음)
const INTRO = [
  { shot: 'home', text: 'titleIntro1' },
  { shot: 'seoul', text: 'titleIntro2' },
  { shot: 'river', text: 'titleIntro3' },
  { shot: 'games', text: 'titleIntro4' },
  { shot: 'friends', text: 'titleIntro5' },
  { shot: 'friends', text: 'titleIntro6' },
];
const TYPE_SPEED = 38; // 초당 글자 수

export default function TitleScreen({ engine }) {
  const { t } = useI18n();
  const [view, setView] = useState('menu'); // menu | intro | login | signup | credits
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
    try { await authApi.logout(); engine.endSession(); toast(t('titleLogoutDone')); } catch (e) { toast(e.message); }
  };
  const afterAuth = async (me, joined) => {
    await signedIn(me);
    if (joined) { setView('intro'); return; }
    setView('menu');
    if (engine.saved()) engine.continueGame(); else engine.startNew();
  };
  const startIntro = () => { sfx.unlock(); sfx.open(); setView('intro'); };

  let screen;
  if (view === 'intro') screen = <Intro engine={engine} onBack={() => { engine.titleShot('home'); setView('menu'); }} />;
  else if (view === 'credits') screen = <CreditsView onBack={() => { sfx.click(); setView('menu'); }} t={t} />;
  else if (['login', 'signup', 'find'].includes(view)) screen = <AuthScreen mode={view} onMode={setView} onBack={() => setView('menu')} onDone={afterAuth} />;
  else screen = <Menu engine={engine} saved={saved} online={online} account={account} gitlabEnabled={gitlabEnabled} t={t}
    onAuth={(mode) => { sfx.unlock(); sfx.click(); setView(mode); }} onLogout={logout} onCredits={() => { sfx.click(); setView('credits'); }}
    onNew={startIntro} />;
  // 로그인한 첫 화면에서는 언어 국기가 로그아웃 칩 옆(Menu)에 있음. 로그인 전 · 로그인 · 소개 · 크레딧 화면은 오른쪽 위에 띄움
  return <>{!(view === 'menu' && account) && <LanguageSelector mode="title" />}{screen}</>;
}

// 누적 플레이 시간 앞 작은 시계 (글자색을 따라감)
const ClockIcon = () => (
  <svg className="title-card-clock" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.3" />
    <path d="M8 4.6V8l2.4 1.6" />
  </svg>
);

function Menu({ engine, saved, online, account, gitlabEnabled, onAuth, onLogout, onNew, onCredits, t }) {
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
        <p className="title-kicker">{t('kicker')}</p>
        <h1>{t('titleLogoTop')}<br /><span>{t('titleLogoBottom')}</span></h1>
        <i className="title-heart" aria-hidden="true">♥</i>
      </div>
      <div className="title-menu">
        {account && saved && (
          <button type="button" className="title-card" onClick={() => engine.continueGame()}>
            <Portrait look={saved.look} size={58} />
            <span className="title-card-text" ref={cardText}>
              <small>{t('continue')}</small>
              <b>{saved.name}</b>
              <em><i className="coin" /> {saved.coins.toLocaleString()} {t('currency')}</em>
            </span>
            {playTime && timeFits && <span className="title-card-time" title={t('playTime')}><ClockIcon />{playTime}</span>}
            <span className="title-card-go" aria-hidden="true">▶</span>
          </button>
        )}
        {/* 아직 주민을 안 만든 회원만 (이미 만들었으면 모습은 게임 안 옷장 · 미용실 · 성형외과에서 바꿈) */}
        {account && !saved && <button type="button" className="btn big green title-start" onClick={onNew}>{t('choose')}</button>}
        {!account && <p className="title-note">{gitlabEnabled === true
          ? t('loginNoteGitlab')
          : t('loginNote')}</p>}
        <div className="title-account">
          {account ? (
            <div className="title-who">
              <span className="pill who"><button type="button" className="link-btn" onClick={onLogout}>{t('logout')}</button></span>
              <LanguageSelector mode="title" inline />
            </div>
          ) : (
            <><button type="button" className="btn" onClick={() => onAuth('login')}>{t('login')}</button>
              <button type="button" className="btn" onClick={() => onAuth('signup')}>{t('signup')}</button>
              {gitlabEnabled === true && <button type="button" className="btn green" onClick={() => location.assign('/api/v1/auth/gitlab/start')}>{t('gitlab')}</button>}</>
          )}
        </div>
        {online && (
          <p className="title-online pill">
            <span className="dot" />
            {online.online ? t('titleOnline', { count: online.online }) : t('titleOnlineEmpty')}
          </p>
        )}
        <button type="button" className="link-btn title-credits-link" onClick={onCredits}>🎵 {t('credits')}</button>
      </div>
      <p className="title-foot">{account ? (saved ? t('enterContinue') : t('enterStart')) : t('loginRequired')}</p>
    </section>
  );
}

// 크레딧: 배경음악 출처 (CC BY 4.0)
function CreditsView({ onBack, t }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onBack(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <section id="titleScreen" className="screen">
      <div className="title-credits" role="dialog" aria-labelledby="title-credits-head">
        <h2 id="title-credits-head">{t('titleCreditsHeading')}</h2>
        <h3>{t('titleCreditsBgm')}</h3>
        <Credits />
        <button type="button" className="btn" onClick={onBack}>{t('titleBack')} <kbd>Esc</kbd></button>
      </div>
    </section>
  );
}

function Intro({ engine, onBack }) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(0);
  const line = t(INTRO[i].text), done = shown >= line.length, last = i === INTRO.length - 1;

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
      <button type="button" className="pill btn-pill intro-skip" onClick={() => { sfx.click(); engine.startNew(); }}>{t('titleIntroSkip')} <small>Esc</small></button>
      <div className="intro-box">
        <span className="intro-speaker">{t('titleIntroSpeaker')}</span>
        <button type="button" className="intro-text" onClick={next}>
          {line.slice(0, shown)}
          {done && <i className="intro-more" aria-hidden="true">{last ? '' : '▼'}</i>}
        </button>
        <div className="intro-foot">
          <div className="intro-dots" aria-label={`${i + 1} / ${INTRO.length}`}>
            {INTRO.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'seen' : ''} />)}
          </div>
          <button type="button" className="btn" onClick={prev}>{t('titleIntroPrev')}</button>
          <button type="button" className={`btn ${last ? 'green' : ''}`} onClick={next}>{t(last ? 'titleIntroCreate' : 'titleIntroNext')}</button>
        </div>
      </div>
    </section>
  );
}
