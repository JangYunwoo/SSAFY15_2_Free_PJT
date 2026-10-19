import { useEffect, useState } from 'react';
import { npcLook } from '../game/character.js';
import { sfx } from '../game/sfx.js';
import { api } from '../api/client.js';
import { authApi } from '../api/authApi.js';
import { ui, useUi, toast } from '../game/ui.js';
import Portrait from './Portrait.jsx';
import AuthScreen from './AuthScreen.jsx';

// 시작 화면: 제목 · 이어하기/새로 시작 → (처음이면) 냥시장의 서울섬 소개 → 주민 만들기
//  계정(MVP 2): 로그인·회원가입 화면, 로그인한 닉네임·로그아웃 (GET /api/v1/me 로 확인)
const MAYOR = npcLook({ type: 'cat', fur: '#f0a040', accent: '#fff4e0', shirt: '#7bc8f6', pants: '#4a6fa5' });
const INTRO = [
  { shot: 'home', text: '어서 와요! 나는 서울섬 냥시장이에요.\n서울을 꼭 닮은 이 섬에 새 주민이 온다고 해서 기다리고 있었어요.' },
  { shot: 'seoul', text: '경복궁, 남산, 롯데타워…\n서울 25개 구의 명소를 직접 걸어 다니며 구경할 수 있어요.' },
  { shot: 'river', text: '한강엔 다리가 여섯 개나 있어요.\n초록 순환열차와 수상택시를 타고 섬 끝까지 가 봐요.' },
  { shot: 'games', text: '노란 별 옆 주민에게 말을 걸면 미니게임을 할 수 있어요.\n모은 벨로 옷도 사고, 내 집도 꾸밀 수 있답니다.' },
  { shot: 'friends', text: '이 섬엔 다른 주민들도 같이 살고 있어요.\n길에서 만나면 Enter로 인사해 봐요!' },
  { shot: 'friends', text: '그럼 먼저… 어떤 주민인지 소개해 줄래요?' },
];
const TYPE_SPEED = 38; // 초당 글자 수

export default function TitleScreen({ engine }) {
  const [view, setView] = useState('menu'); // menu | intro | login | signup
  const [saved] = useState(() => engine.saved());
  const [online, setOnline] = useState(null);
  const [account, setAccount] = useState(() => ui.get().account || null); // { nickname } · 로그인 안 했으면 null
  // 다른 곳에서 "이 화면을 열어 줘" (로그인 풀림 → 다시 로그인)
  const want = useUi((s) => s.titleView);
  useEffect(() => { if (want) { setView(want); ui.set({ titleView: null }); } }, [want]);

  // 로그인했는지 (세션 쿠키). 401·서버 없음이면 로그인 안 한 것으로 봄
  useEffect(() => {
    let alive = true;
    authApi.me().then((me) => alive && signedIn(me)).catch(() => alive && signedIn(null));
    return () => { alive = false; };
  }, []);
  const signedIn = (me) => {
    const a = me ? { id: me.player?.id ?? me.id, nickname: me.player?.nickname ?? me.nickname ?? '' } : null;
    setAccount(a); ui.set({ account: a });
  };
  const logout = async () => {
    sfx.click();
    try { await authApi.logout(); signedIn(null); toast('로그아웃했어요'); } catch (e) { toast(e.message); }
  };
  // 가입했으면 냥시장 소개 → 주민 만들기, 로그인했으면 이어하기(저장이 있으면) 또는 주민 만들기
  const afterAuth = (me, joined) => {
    signedIn(me);
    if (joined) { setView('intro'); return; }
    setView('menu');
    if (saved) engine.continueGame(); else engine.startNew();
  };

  // 지금 섬에 몇 명 있는지 (서버가 꺼져 있으면 안 보여 줌)
  useEffect(() => {
    let alive = true;
    const load = () => api.island().then((r) => alive && setOnline(r)).catch(() => alive && setOnline(null));
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const startIntro = () => { sfx.unlock(); sfx.open(); setView('intro'); };

  if (view === 'intro') return <Intro engine={engine} onBack={() => { engine.titleShot('home'); setView('menu'); }} />;
  if (view === 'login' || view === 'signup') return <AuthScreen mode={view} onMode={setView} onBack={() => setView('menu')} onDone={afterAuth} />;
  return <Menu engine={engine} saved={saved} online={online} account={account} onAuth={(m) => { sfx.unlock(); sfx.click(); setView(m); }} onLogout={logout}
    onNew={saved ? () => engine.startNew() : startIntro} />;
}

function Menu({ engine, saved, online, account, onAuth, onLogout, onNew }) {
  // Enter: 이어하기(저장이 있으면) 또는 시작하기
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      if (saved) engine.continueGame(); else onNew();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine, saved, onNew]);

  return (
    <section id="titleScreen" className="screen">
      <div className="title-logo">
        <p className="title-kicker">함께 사는 동글동글 주민 생활</p>
        <h1>두근두근<br /><span>서울섬</span></h1>
        <i className="title-heart" aria-hidden="true">♥</i>
      </div>
      <div className="title-menu">
        {saved && (
          <button type="button" className="title-card" onClick={() => engine.continueGame()}>
            <Portrait look={saved.look} size={58} />
            <span className="title-card-text">
              <small>이어하기</small>
              <b>{saved.name}</b>
              <em><i className="coin" /> {saved.coins.toLocaleString()} 벨</em>
            </span>
            <span className="title-card-go" aria-hidden="true">▶</span>
          </button>
        )}
        <button type="button" className={`btn big ${saved ? '' : 'green'} title-start`} onClick={onNew}>
          {saved ? '새 주민으로 시작하기' : '서울섬에 이사 가기'}
        </button>
        {saved && <p className="title-note">새 주민을 만들어도 {saved.name}은(는) 서버에 남아 있어요. 이름을 다시 입력하면 이어서 할 수 있어요</p>}
        <div className="title-account">
          {account ? (
            <span className="pill who">👤 <b>{account.nickname}</b> 님 <button type="button" className="link-btn" onClick={onLogout}>로그아웃</button></span>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => onAuth('login')}>로그인</button>
              <button type="button" className="btn" onClick={() => onAuth('signup')}>회원가입</button>
            </>
          )}
        </div>
        {online && (
          <p className="title-online pill">
            <span className="dot" />
            {online.online ? <>지금 주민 <b>{online.online}</b>명이 놀고 있어요</> : '아직 아무도 없어요. 첫 주민이 되어 보세요!'}
          </p>
        )}
      </div>
      <p className="title-foot">{saved ? 'Enter 이어하기' : 'Enter 시작'}</p>
    </section>
  );
}

function Intro({ engine, onBack }) {
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(0);
  const line = INTRO[i].text, done = shown >= line.length, last = i === INTRO.length - 1;

  useEffect(() => { engine.titleShot(INTRO[i].shot); setShown(0); }, [i, engine]);
  // 한 글자씩 (원래 서울섬 말풍선처럼)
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
        <div className="intro-speaker">
          <Portrait look={MAYOR} size={64} />
          <span>냥시장</span>
        </div>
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
