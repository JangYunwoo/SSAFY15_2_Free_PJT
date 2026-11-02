import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUi, toast } from '../game/ui.js';
import { prefs } from '../game/prefs.js';
import { riderShown, toggleRider } from '../game/riderVisibility.js';
import { OSM_ATTRIBUTION, OSM_LICENSE, OSM_COPYRIGHT_URL, ROAD_EXTRACT_DATE } from '../data/mapAttribution.js';
import { sfx, SOUND_OFF } from '../game/sfx.js';
import { FriendsApp } from './PhoneSocial.jsx';
import { MailApp } from './PhoneMail.jsx';
import { NoticesApp } from './PhoneNotices.jsx';
import { CabApp } from './PhoneCab.jsx';
import { FarmApp } from './PhoneFarm.jsx';
import { FishDexApp } from './PhoneFishDex.jsx';
import { FeedbackApp } from './PhoneFeedback.jsx';
import { LearningApp } from './PhoneLearning.jsx';
import { GameTitlesSection } from './PhoneTitles.jsx';
import { AI_NOTICE } from '../game/npcButtons.js';
import { authApi, checkPasswordChange } from '../api/authApi.js';
import { useStoryGates, garageLockedProps } from './useStoryGates.js';
import Credits from './Credits.jsx';
import { finaleEnding } from '../game/finaleEnding.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';
import Portrait from './Portrait.jsx';
import { storyProfile, profileRows, charCount, tidy } from '../game/storyReunion.js';

// 📱 폰: P 키나 HUD 의 폰 버튼으로 열고 Esc·P 로 닫음
//  ui.phone = { app: null(홈 화면) | 'car' | 'settings' | 'friends' | 'mail' | 'notices' …, with?: 친구 앱에서 대화 중인 친구 }
//  다른 창을 여는 앱(퀘스트·택시·가방…)은 폰을 닫고 그 창을 엶 (engine.fromPhone)
//  outside: 섬 위에서만 되는 앱 (가게·집 안에서는 안내만)
const APPS = [
  { id: 'profile', label: '마이페이지', icon: '👤', tone: 'purple', screen: true },
  { id: 'quest', label: '퀘스트', icon: '📖', tone: 'blue', run: (e) => e.fromPhone(() => e.openQuestLog()) },
  { id: 'npcbook', label: '주민', icon: '🗒️', tone: 'teal', run: (e) => e.fromPhone(() => e.openNpcNotebook()) },
  { id: 'friends', label: '친구', icon: '👥', tone: 'sky', screen: true },
  { id: 'mail', label: '메일', icon: '✉️', tone: 'pink', screen: true },
  { id: 'notices', label: '공지', icon: '📢', tone: 'sky', screen: true },
  { id: 'cab', label: '택시', icon: '🚕', tone: 'yellow', outside: true, screen: true },
  { id: 'car', label: '내 차', icon: '🚗', tone: 'red', screen: true },
  { id: 'bag', label: '가방', icon: '👜', tone: 'brown', run: (e) => e.fromPhone(() => e.openBag()) },
  { id: 'wardrobe', label: '옷장', icon: '👕', tone: 'coral', run: (e) => e.fromPhone(() => e.openWardrobe()) },
  { id: 'camera', label: '카메라', icon: '📷', tone: 'teal', run: (e) => e.openPhoto() },
  { id: 'home', label: '내 집', icon: '🏠', tone: 'green', run: (e) => e.fromPhone(() => e.openHome()) },
  { id: 'farm', label: '농장', icon: '🌱', tone: 'green', screen: true },
  { id: 'fishdex', label: '물고기 도감', icon: '🐟', tone: 'sky', screen: true },
  { id: 'learning', label: '학습', icon: '💻', tone: 'blue', screen: true },
  { id: 'settings', label: '설정', icon: '⚙️', tone: 'gray', screen: true },
  { id: 'feedback', label: '버그 · 의견', icon: '🐞', tone: 'coral', screen: true },
  { id: 'credits', label: '크레딧', icon: '🎵', tone: 'sky', screen: true },
  // 6장을 끝낸 주민만: 피날레 다시 보기 (5막 본편 엔딩이 있으면 그것 · 1101 #22)
  { id: 'ending', label: '엔딩', icon: '🎬', tone: 'purple', finale: true,
    run: (e) => e.fromPhone(() => { void finaleEnding.replay().catch(() => toast('엔딩을 불러오지 못했어요.')); }) },
];
const APP = Object.fromEntries(APPS.map((a) => [a.id, a]));

export default function Phone({ engine, inside }) {
  const phone = useUi((s) => s.phone);
  useEffect(() => {
    if (!phone || !engine) return undefined;
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.isComposing) return;
      if (e.key === 'Escape' && phone.app) { e.preventDefault(); engine.phoneApp(phone.with ? phone.app : null); return; } // 대화 → 친구 목록 → 홈 화면
      if (e.key === 'Escape' || e.code === 'KeyP') { e.preventDefault(); sfx.click(); engine.closePhone(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine, phone]);
  if (!phone || !engine) return null;
  return (
    <div id="phone" role="dialog" aria-label="폰">
      <div className="phone-screen">
        <i className="phone-notch" aria-hidden="true" />
        {phone.app ? <AppScreen engine={engine} app={phone.app} /> : <>
          <Home engine={engine} inside={inside} />
          <button type="button" className="phone-close" aria-label="폰 닫기 (P)" onClick={() => engine.closePhone()}>✕</button>
        </>}
        <i className="phone-bar" aria-hidden="true" />
      </div>
    </div>
  );
}

function Home({ engine, inside }) {
  const hud = useUi((s) => s.hud);
  const quest = useUi((s) => s.quest);
  const story = useUi((s) => s.storyQuest);
  const ready = [quest, story].some((q) => q?.status === 'READY_TO_CLAIM');
  const social = useUi((s) => s.social);
  const badge = { quest: ready ? '!' : null, friends: (social?.requests || 0) + (social?.unread || 0) || null, mail: social?.mail || null, notices: social?.notices || null };
  const finale = useSyncExternalStore(finaleEnding.subscribe, finaleEnding.get, finaleEnding.get);
  const storyDone = useSyncExternalStore((fn) => mainStory.subscribe(fn), () => mainStory.get()?.status === 'COMPLETED', () => false);
  // 6장을 끝낸 주민만 한 번 물어본다 (본편 완료 여부 → 엔딩 앱 표시)
  useEffect(() => {
    if (storyDone && !finale.loaded) void storyApi.finale().then((v) => finaleEnding.sync(v)).catch(() => {});
  }, [storyDone, finale.loaded]);
  const apps = APPS.filter((app) => !app.finale || storyDone || finale.completed); // 6장을 끝내면 피날레 다시 보기
  const open = (app) => {
    if (inside && app.outside) { sfx.miss(); toast('밖으로 나가면 쓸 수 있어요'); return; }
    if (app.screen) engine.phoneApp(app.id);
    else { sfx.click(); app.run(engine); }
  };
  return (
    <>
      <header className="phone-top">
        <div className="phone-clock">
          <b>{hud.time}<span>{hud.ampm === 'AM' ? '오전' : '오후'}</span></b>
          <small>☀️ {hud.date || '동글스울'}</small>
          <small className="phone-where">{inside ? '실내' : `${hud.area} · ${hud.zone}`}</small>
        </div>
      </header>
      <nav className="phone-apps" aria-label="앱">
        {apps.map((app) => (
          <button key={app.id} type="button" className={`phone-app tone-${app.tone}${inside && app.outside ? ' off' : ''}`} onClick={() => open(app)}>
            <span className="phone-icon" aria-hidden="true">{app.icon}{badge[app.id] && <em className="phone-badge">{badge[app.id] > 99 ? '99+' : badge[app.id]}</em>}</span>
            <b>{app.label}</b>
          </button>
        ))}
      </nav>
    </>
  );
}

function AppScreen({ engine, app }) {
  return (
    <section className={`phone-page tone-${APP[app].tone}`}>
      <header className="phone-page-head">
        <button type="button" className="phone-back" aria-label="홈 화면으로" onClick={() => engine.phoneApp(null)}>‹</button>
        <h2><span aria-hidden="true">{APP[app].icon}</span> {APP[app].label}</h2>
        <button type="button" className="phone-back phone-x" aria-label="폰 닫기 (P)" onClick={() => engine.closePhone()}>✕</button>
      </header>
      <div className="phone-page-body">
        {app === 'car' && <CarApp engine={engine} />}
        {app === 'settings' && <SettingsApp engine={engine} />}
        {app === 'friends' && <FriendsApp engine={engine} />}
        {app === 'mail' && <MailApp engine={engine} />}
        {app === 'notices' && <NoticesApp engine={engine} />}
        {app === 'cab' && <CabApp engine={engine} />}
        {app === 'farm' && <FarmApp engine={engine} />}
        {app === 'fishdex' && <FishDexApp engine={engine} />}
        {app === 'feedback' && <FeedbackApp engine={engine} />}
        {app === 'learning' && <LearningApp engine={engine} />}
        {app === 'profile' && <ProfileApp engine={engine} />}
        {app === 'credits' && <CreditsApp />}
      </div>
    </section>
  );
}

function ProfileApp({ engine }) {
  const player = useUi((s) => s.player);
  const account = useUi((s) => s.account);
  const [nickname, setNickname] = useState(player?.nickname || '');
  const [pendingNickname, setPendingNickname] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const nicknameInput = useRef(null);
  const confirmButton = useRef(null);
  useEffect(() => { if (pendingNickname) confirmButton.current?.focus(); }, [pendingNickname]);
  if (!account || !player) return <p className="phone-empty">GitLab로 로그인해 주세요.</p>;
  const next = nickname.trim();
  const valid = next.length >= 1 && next.length <= 8 && next !== player.nickname && player.coins >= 10_000;
  const submit = (event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setPendingNickname(next);
    setMessage('');
    sfx.click();
  };
  const cancel = () => {
    setPendingNickname(null);
    nicknameInput.current?.focus();
  };
  const confirmChange = async () => {
    if (!pendingNickname || busy || !valid || pendingNickname !== next) return;
    setBusy(true); setMessage('');
    const result = await engine.renameNickname(pendingNickname);
    setBusy(false);
    setPendingNickname(null);
    if (result.ok) { sfx.gold(); setNickname(result.nickname); setMessage('닉네임을 바꿨어요.'); }
    else { sfx.miss(); setMessage(result.message); }
  };
  return (
    <div className="phone-list phone-profile">
      <div className="phone-row profile-summary"><span>{player.look ? <Portrait look={player.look} size={34} /> : '👤'}</span><b>{player.nickname}</b><small><i className="coin" /> {player.coins.toLocaleString()}냥</small></div>
      <form className="phone-add" onSubmit={submit}>
        <input ref={nicknameInput} value={nickname} onChange={(e) => { setNickname(e.target.value); setPendingNickname(null); setMessage(''); }} maxLength={8}
          aria-label="새 닉네임" placeholder="닉네임 1~8글자" disabled={busy} />
        <button type="submit" className="btn" disabled={!valid || busy || !!pendingNickname}>변경</button>
      </form>
      {pendingNickname ? <div className="phone-profile-confirm" role="group" aria-label="닉네임 변경 확인"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } }}>
        <p>닉네임을 변경할까요?<br /><strong>{player.nickname} → {pendingNickname}</strong><br />비용 <strong>10,000냥</strong></p>
        <div className="phone-profile-confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={cancel}>취소</button>
          <button ref={confirmButton} type="button" className="btn" disabled={busy} onClick={() => void confirmChange()}>{busy ? '변경 중…' : '확인'}</button>
        </div>
      </div> : <p className="phone-hint">변경 비용 10,000냥 · 다른 주민과 같은 닉네임은 쓸 수 없어요.</p>}
      {player.coins < 10_000 && <p className="phone-hint profile-error">냥이 {Math.max(0, 10_000 - player.coins).toLocaleString()} 부족해요.</p>}
      {message && <p className="phone-hint" role="status">{message}</p>}
      <PasswordSection />
      <GameTitlesSection />
    </div>
  );
}

// 비밀번호 재설정 (아이디 · 비밀번호로 로그인하는 계정. 관리자가 test1234 로 초기화한 뒤 여기서 바꾼다)
function PasswordSection() {
  const empty = { currentPassword: '', newPassword: '', newPassword2: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const edit = (key) => (e) => { setForm({ ...form, [key]: e.target.value }); setMessage(''); };
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const problem = checkPasswordChange(form);
    if (problem) { sfx.miss(); setMessage(problem); return; }
    setBusy(true); setMessage('');
    try {
      await authApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      sfx.gold(); setForm(empty); setMessage('비밀번호를 바꿨어요. 다음 로그인부터 새 비밀번호를 써 주세요.');
    } catch (error) {
      sfx.miss(); setMessage(error?.message || '비밀번호를 바꾸지 못했어요.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="phone-password" onSubmit={submit} aria-label="비밀번호 재설정">
      <b>🔑 비밀번호 재설정</b>
      <input type="password" autoComplete="current-password" value={form.currentPassword} onChange={edit('currentPassword')}
        aria-label="지금 비밀번호" placeholder="지금 비밀번호" maxLength={64} disabled={busy} />
      <input type="password" autoComplete="new-password" value={form.newPassword} onChange={edit('newPassword')}
        aria-label="새 비밀번호" placeholder="새 비밀번호 (8자 이상)" maxLength={64} disabled={busy} />
      <input type="password" autoComplete="new-password" value={form.newPassword2} onChange={edit('newPassword2')}
        aria-label="새 비밀번호 확인" placeholder="새 비밀번호 확인" maxLength={64} disabled={busy} />
      <button type="submit" className="btn" disabled={busy}>{busy ? '바꾸는 중…' : '비밀번호 변경'}</button>
      {message && <p className="phone-hint" role="status">{message}</p>}
    </form>
  );
}

function CarApp({ engine }) {
  const inside = useUi((s) => s.mode === 'interior');
  const driving = useUi((s) => s.driving);
  const gates = useStoryGates();
  return (
    <div className="phone-list">
      <button type="button" className="phone-row" disabled={inside || driving} onClick={() => engine.fromPhone(() => engine.callCar())}>
        <span>🚗</span><b>내 차 부르기</b><small>{driving ? '이미 타고 있어요' : inside ? '밖에서 부를 수 있어요' : 'V · 내 옆에 세워 줘요'}</small>
      </button>
      <button type="button" className="phone-row" {...garageLockedProps(gates.garage)} onClick={() => engine.fromPhone(() => engine.openGarage('mine', true))}>
        <span>🅿️</span><b>{gates.garage ? '' : '🔒 '}내 차고</b><small>{gates.garage ? '만든 차 중에서 골라 타요' : "3단계 '첫 자동차'에서 열려요"}</small>
      </button>
      <p className="phone-hint">🎨 차를 직접 그려서 만드는 건 자동차 매장에서 할 수 있어요</p>
    </div>
  );
}

// 내 이야기: 주민들이 기억하는 고향 친구 프로필 (main-story-v2.md 5-2 · 서버 player_profiles.story). 보고 · 고치고 · 지우기
function StoryProfileSection() {
  const account = useUi((s) => s.account);
  const player = useUi((s) => s.player);
  return account && player ? <StoryProfileList owner={player.id} /> : null;
}

export function StoryProfileList({ owner, store = storyProfile }) {
  const profile = useSyncExternalStore((fn) => store.subscribe(fn), store.get, store.get);
  const [editing, setEditing] = useState(null); // { field, value }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { if (owner) void store.load(owner).catch(() => setMessage('내 이야기를 불러오지 못했어요.')); }, [owner, store]);
  const rows = profileRows(profile);
  const run = async (work, done) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await work(); setEditing(null); setMessage(done); }
    catch (error) { sfx.miss(); setMessage(error?.message || '저장하지 못했어요.'); }
    finally { setBusy(false); }
  };
  const save = (event, row) => {
    event.preventDefault();
    const value = row.options ? editing.value : tidy(editing.value);
    if (!value) return;
    void run(() => store.update(row.field, value), `${row.label}을(를) 고쳤어요.`);
  };
  return (
    <section className="phone-story-profile" aria-label="내 이야기">
      <h3 className="phone-sub">내 이야기</h3>
      <p className="phone-hint">주민들이 기억하는 나에 대한 이야기예요. 지운 칸은 다음 대화부터 바로 빠져요.</p>
      {rows.length === 0 && <p className="phone-hint">아직 주민에게 들려준 이야기가 없어요.</p>}
      <ul className="phone-story-list">
        {rows.map((row) => <li key={row.field}>
          {editing?.field === row.field
            ? <form onSubmit={(event) => save(event, row)} aria-label={`${row.label} 고치기`}>
              <b>{row.label}</b>
              {row.options
                ? <select value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label={row.label} disabled={busy}>
                  {row.options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
                : <input value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label={`${row.label} (${row.max}자까지)`} maxLength={row.max * 2} disabled={busy} />}
              {!row.options && <small>{charCount(tidy(editing.value))}/{row.max}</small>}
              <span className="phone-story-actions">
                <button type="submit" className="btn green" disabled={busy || (!row.options && (!tidy(editing.value) || charCount(tidy(editing.value)) > row.max))}>저장</button>
                <button type="button" className="btn" disabled={busy} onClick={() => setEditing(null)}>취소</button>
              </span>
            </form>
            : <>
              <b>{row.label}</b><span>{row.text}</span>
              <span className="phone-story-actions">
                <button type="button" className="btn" disabled={busy} aria-label={`${row.label} 고치기`} onClick={() => { setMessage(''); setEditing({ field: row.field, value: row.options ? row.value : row.text }); }}>고치기</button>
                <button type="button" className="btn" disabled={busy} aria-label={`${row.label} 지우기`} onClick={() => void run(() => store.remove(row.field), `${row.label}을(를) 지웠어요.`)}>지우기</button>
              </span>
            </>}
        </li>)}
      </ul>
      {message && <p className="phone-hint" role="status">{message}</p>}
    </section>
  );
}

const KEYS = [['WASD', '이동'], ['Shift', '달리기 · 자동차 터보 · 배 가속'], ['Space', '점프'], ['E', '말 걸기 · 타기'], ['클릭', '그곳으로 걷기'], ['드래그', '시점 돌리기'], ['휠', '확대 · 축소 (끝까지 당기면 1인칭)'], ['F', '1인칭 · 3인칭'],
  ['P', '폰'], ['Q', '퀘스트'], ['J', '주민 수첩'], ['T', '택시'], ['V', '내 차 부르기'], ['G', '차 만들기'], ['I', '가방'], ['M', '지도'], ['Shift+M', '배경음악 켜기 · 끄기'], ['R', '시점 처음대로'], ['Enter', '채팅'], ['Esc', '나가기']];

function CreditsApp() {
  return (
    <div className="phone-list">
      <h3 className="phone-sub">배경음악</h3>
      <Credits />
    </div>
  );
}

function SettingsApp({ engine }) {
  const [soundOff, setSoundOff] = useState(() => !!prefs.get(SOUND_OFF));
  const firstPerson = useUi((s) => s.firstPerson);
  const music = useUi((s) => s.music);
  useUi((s) => s.riderShown); // 차에 탄 사람 보이기 스위치
  const rider = riderShown();
  const toggleSound = () => {
    const off = !soundOff;
    prefs.set(SOUND_OFF, off || undefined);
    setSoundOff(off);
    if (!off) sfx.click();
  };
  return (
    <div className="phone-list">
      <button type="button" className="phone-row" role="switch" aria-checked={!soundOff} onClick={toggleSound}>
        <span>{soundOff ? '🔇' : '🔊'}</span><b>효과음</b><em className={`phone-switch${soundOff ? '' : ' on'}`} aria-hidden="true"><i /></em>
      </button>
      <button type="button" className="phone-row" role="switch" aria-checked={music.on} onClick={() => engine.musicToggle()}>
        <span>{music.on ? '🎵' : '🔇'}</span><b>배경음악</b><em className={`phone-switch${music.on ? ' on' : ''}`} aria-hidden="true"><i /></em><small>장소마다 다른 곡 · 이 브라우저에 저장</small>
      </button>
      <label className="phone-row phone-volume">
        <span aria-hidden="true">🔉</span><b>배경음악 음량</b><output>{Math.round(music.volume * 100)}%</output>
        <input type="range" min="0" max="100" step="5" value={Math.round(music.volume * 100)} disabled={!music.on}
          aria-label="배경음악 음량" onChange={(e) => engine.setMusicVolume(e.currentTarget.valueAsNumber / 100)} />
      </label>
      <button type="button" className="phone-row" role="switch" aria-checked={!!firstPerson} onClick={() => engine.toggleFirstPerson()}>
        <span>👁️</span><b>1인칭 시점</b><em className={`phone-switch${firstPerson ? ' on' : ''}`} aria-hidden="true"><i /></em><small>F · 휠 끝까지 당기기</small>
      </button>
      <button type="button" className="phone-row" role="switch" aria-checked={rider} onClick={toggleRider}>
        <span>{rider ? '🙂' : '🙈'}</span><b>차에 탄 내 캐릭터 보이기</b><em className={`phone-switch${rider ? ' on' : ''}`} aria-hidden="true"><i /></em><small>끄면 운전 · 동승 중 차만 보여요</small>
      </button>
      <button type="button" className="phone-row" onClick={() => engine.resetView()}>
        <span>🎥</span><b>시점 처음대로</b><small>R</small>
      </button>
      <StoryProfileSection />
      <h3 className="phone-sub">단축키</h3>
      <dl className="phone-keys">
        {KEYS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <h3 className="phone-sub">섬 주민 대화</h3>
      {/* 캐릭터 밖 AI 고지 (설계 npc-life-companion 7-2 · 14-2 11단계) — 최종 문구는 17장 6번에서 정함, 지금은 초안 */}
      <p className="phone-credit">🤖 {AI_NOTICE}<br /><small>이상한 대사는 대화창의 🚩 신고로 알려 주세요.</small></p>
      <h3 className="phone-sub">지도 데이터</h3>
      <p className="phone-credit">
        도로망: <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{OSM_ATTRIBUTION}</a> · {OSM_LICENSE}
        <br /><small>BBBike 서울 추출본 {ROAD_EXTRACT_DATE} 을 동글스울 모양에 맞게 고쳐 씀</small>
      </p>
      <h3 className="phone-sub">레이싱 차 모델</h3>
      {/* 투어링 · GT3 · F1 차체 (Sketchfab CC BY 4.0, 원래 제목 · 주소는 public/racing/CREDITS.md) */}
      <p className="phone-credit">
        투어링 · GT3: ddiaz-design · kaleemullah550 · supercarmodels<br />F1: Qvist_designs
        <br /><small>Sketchfab · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · 로고 · 엠블럼을 빼고 단순화 · 색칠 자리를 나눠 씀</small>
      </p>
    </div>
  );
}
