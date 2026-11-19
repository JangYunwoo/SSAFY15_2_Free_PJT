import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUi, toast } from '../game/ui.js';
import { prefs } from '../game/prefs.js';
import { riderShown, toggleRider } from '../game/riderVisibility.js';
import { BUBBLE_SIZES, bubbleSize, setBubbleSize } from '../game/bubbleSize.js';
import { CHAT_FONT_SIZES, chatFontSize, setChatFontSize } from '../game/chatFontSize.js';
import { fpBlocked, toggleFpBlock } from '../game/fpBlock.js';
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
import { authApi, checkPasswordChange } from '../api/authApi.js';
import Credits from './Credits.jsx';
import { finaleEnding } from '../game/finaleEnding.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';
import Portrait from './Portrait.jsx';
import AccountWithdrawal from './AccountWithdrawal.jsx';
import { storyProfile, profileRows, charCount, tidy } from '../game/storyReunion.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { LIMITS } from '../api/authApi.js';

// 📱 폰: P 키나 HUD 의 폰 버튼으로 열고 Esc·P 로 닫음
//  ui.phone = { app: null(홈 화면) | 'car' | 'settings' | 'friends' | 'mail' | 'notices' …, with?: 친구 앱에서 대화 중인 친구 }
//  다른 창을 여는 앱(퀘스트·택시·가방…)은 폰을 닫고 그 창을 엶 (engine.fromPhone)
//  outside: 섬 위에서만 되는 앱 (가게·집 안에서는 안내만)
const APPS = [
  { id: 'profile', labelKey: 'phoneAppProfile', icon: '👤', tone: 'purple', screen: true },
  { id: 'quest', labelKey: 'phoneAppQuest', icon: '📖', tone: 'blue', run: (e) => e.fromPhone(() => e.openQuestLog()) },
  { id: 'npcbook', labelKey: 'phoneAppNpcbook', icon: '🗒️', tone: 'teal', run: (e) => e.fromPhone(() => e.openNpcNotebook()) },
  { id: 'friends', labelKey: 'phoneAppFriends', icon: '👥', tone: 'sky', screen: true },
  { id: 'mail', labelKey: 'phoneAppMail', icon: '✉️', tone: 'pink', screen: true },
  { id: 'notices', labelKey: 'phoneAppNotices', icon: '📢', tone: 'sky', screen: true },
  { id: 'cab', labelKey: 'phoneAppCab', icon: '🚕', tone: 'yellow', outside: true, screen: true },
  { id: 'car', labelKey: 'phoneAppCar', icon: '🚗', tone: 'red', screen: true },
  { id: 'bag', labelKey: 'phoneAppBag', icon: '👜', tone: 'brown', run: (e) => e.fromPhone(() => e.openBag()) },
  { id: 'wardrobe', labelKey: 'phoneAppWardrobe', icon: '👕', tone: 'coral', run: (e) => e.fromPhone(() => e.openWardrobe()) },
  { id: 'camera', labelKey: 'phoneAppCamera', icon: '📷', tone: 'teal', run: (e) => e.openPhoto() },
  { id: 'home', labelKey: 'phoneAppHome', icon: '🏠', tone: 'green', run: (e) => e.fromPhone(() => e.openHome()) },
  { id: 'farm', labelKey: 'phoneAppFarm', icon: '🌱', tone: 'green', screen: true },
  { id: 'fishdex', labelKey: 'phoneAppFishdex', icon: '🐟', tone: 'sky', screen: true },
  { id: 'learning', labelKey: 'phoneAppLearning', icon: '💻', tone: 'blue', screen: true },
  { id: 'settings', labelKey: 'phoneAppSettings', icon: '⚙️', tone: 'gray', screen: true },
  { id: 'feedback', labelKey: 'phoneAppFeedback', icon: '🐞', tone: 'coral', screen: true },
  { id: 'credits', labelKey: 'phoneAppCredits', icon: '🎵', tone: 'sky', screen: true },
  // 6장을 끝낸 주민만: 피날레 다시 보기 (5막 본편 엔딩이 있으면 그것 · 1101 #22)
  { id: 'ending', labelKey: 'phoneAppEnding', icon: '🎬', tone: 'purple', finale: true,
    run: (e) => e.fromPhone(() => { void finaleEnding.replay().catch(() => toast(i18n.t('phoneEndingLoadFailed'))); }) },
];
const APP = Object.fromEntries(APPS.map((a) => [a.id, a]));

export default function Phone({ engine, inside }) {
  const phone = useUi((s) => s.phone);
  const { t } = useI18n();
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
    <div id="phone" role="dialog" aria-label={t('phoneLabel')}>
      <div className="phone-screen">
        <i className="phone-notch" aria-hidden="true" />
        {phone.app ? <AppScreen engine={engine} app={phone.app} /> : <>
          <Home engine={engine} inside={inside} />
          <button type="button" className="phone-close" aria-label={t('phoneCloseKey')} onClick={() => engine.closePhone()}>✕</button>
        </>}
        <i className="phone-bar" aria-hidden="true" />
      </div>
    </div>
  );
}

function Home({ engine, inside }) {
  const { t } = useI18n();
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
    if (inside && app.outside) { sfx.miss(); toast(t('phoneOutsideOnly')); return; }
    if (app.screen) engine.phoneApp(app.id);
    else { sfx.click(); app.run(engine); }
  };
  return (
    <>
      <header className="phone-top">
        <div className="phone-clock">
          <b>{hud.time}<span>{hud.ampm === 'AM' ? t('phoneAm') : t('phonePm')}</span></b>
          <small>☀️ {hud.date || t('phoneDefaultDate')}</small>
          <small className="phone-where">{inside ? t('phoneIndoor') : `${hud.area} · ${hud.zone}`}</small>
        </div>
      </header>
      <nav className="phone-apps" aria-label={t('phoneAppsLabel')}>
        {apps.map((app) => (
          <button key={app.id} type="button" className={`phone-app tone-${app.tone}${inside && app.outside ? ' off' : ''}`} onClick={() => open(app)}>
            <span className="phone-icon" aria-hidden="true">{app.icon}{badge[app.id] && <em className="phone-badge">{badge[app.id] > 99 ? '99+' : badge[app.id]}</em>}</span>
            <b>{t(app.labelKey)}</b>
          </button>
        ))}
      </nav>
    </>
  );
}

function AppScreen({ engine, app }) {
  const { t } = useI18n();
  return (
    <section className={`phone-page tone-${APP[app].tone}`}>
      <header className="phone-page-head">
        <button type="button" className="phone-back" aria-label={t('phoneBackHome')} onClick={() => engine.phoneApp(null)}>‹</button>
        <h2><span aria-hidden="true">{APP[app].icon}</span> {t(APP[app].labelKey)}</h2>
        <button type="button" className="phone-back phone-x" aria-label={t('phoneCloseKey')} onClick={() => engine.closePhone()}>✕</button>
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
  const { t, formatNumber } = useI18n();
  const player = useUi((s) => s.player);
  const account = useUi((s) => s.account);
  const [nickname, setNickname] = useState(player?.nickname || '');
  const [pendingNickname, setPendingNickname] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const nicknameInput = useRef(null);
  const confirmButton = useRef(null);
  useEffect(() => { if (pendingNickname) confirmButton.current?.focus(); }, [pendingNickname]);
  if (!account || !player) return <p className="phone-empty">{t('phoneProfileLoginRequired')}</p>;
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
    if (result.ok) { sfx.gold(); setNickname(result.nickname); setMessage(t('phoneNicknameChanged')); }
    else { sfx.miss(); setMessage(result.message); }
  };
  return (
    <div className="phone-list phone-profile">
      <div className="phone-row profile-summary"><span>{player.look ? <Portrait look={player.look} size={34} /> : '👤'}</span><b>{player.nickname}</b><small><i className="coin" /> {t('phoneCoins', { amount: player.coins.toLocaleString() })}</small></div>
      <form className="phone-add" onSubmit={submit}>
        <input ref={nicknameInput} value={nickname} onChange={(e) => { setNickname(e.target.value); setPendingNickname(null); setMessage(''); }} maxLength={8}
          aria-label={t('phoneNewNickname')} placeholder={t('phoneNicknamePlaceholder')} disabled={busy} />
        <button type="submit" className="btn" disabled={!valid || busy || !!pendingNickname}>{t('phoneChange')}</button>
      </form>
      {pendingNickname ? <div className="phone-profile-confirm" role="group" aria-label={t('phoneNicknameConfirmLabel')}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } }}>
        <p>{t('phoneNicknameConfirmQuestion')}<br /><strong>{player.nickname} → {pendingNickname}</strong><br />{t('phoneCost')} <strong>{t('phoneCoins', { amount: formatNumber(10_000) })}</strong></p>
        <div className="phone-profile-confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={cancel}>{t('phoneCancel')}</button>
          <button ref={confirmButton} type="button" className="btn" disabled={busy} onClick={() => void confirmChange()}>{busy ? t('phoneChanging') : t('phoneConfirm')}</button>
        </div>
      </div> : <p className="phone-hint">{t('phoneNicknameHint')}</p>}
      {player.coins < 10_000 && <p className="phone-hint profile-error">{t('phoneNicknameShort', { amount: Math.max(0, 10_000 - player.coins).toLocaleString() })}</p>}
      {message && <p className="phone-hint" role="status">{message}</p>}
      <PasswordSection />
      <GameTitlesSection />
      <AccountWithdrawal engine={engine} />
    </div>
  );
}

// 비밀번호 재설정 (아이디 · 비밀번호로 로그인하는 계정. 관리자가 test1234 로 초기화한 뒤 여기서 바꾼다)
// 입력 확인 문구 (checkPasswordChange 와 같은 순서 · 고른 언어로)
function passwordProblem({ currentPassword, newPassword, newPassword2 }, t) {
  if (!currentPassword) return t('phonePasswordNeedCurrent');
  if (newPassword.length < LIMITS.password[0] || newPassword.length > LIMITS.password[1]) return t('phonePasswordLength', { min: LIMITS.password[0], max: LIMITS.password[1] });
  if (new TextEncoder().encode(newPassword).length > 72) return t('phonePasswordBytes');
  if (newPassword !== newPassword2) return t('phonePasswordMismatch');
  if (newPassword === currentPassword) return t('phonePasswordSame');
  return null;
}

function PasswordSection() {
  const { t } = useI18n();
  const empty = { currentPassword: '', newPassword: '', newPassword2: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const edit = (key) => (e) => { setForm({ ...form, [key]: e.target.value }); setMessage(''); };
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const problem = checkPasswordChange(form);
    if (problem) { sfx.miss(); setMessage(passwordProblem(form, t) || problem); return; }
    setBusy(true); setMessage('');
    try {
      await authApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      sfx.gold(); setForm(empty); setMessage(t('phonePasswordChanged'));
    } catch (error) {
      sfx.miss(); setMessage(localizedErrorMessage(error, t, 'phonePasswordFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="phone-password" onSubmit={submit} aria-label={t('phonePasswordReset')}>
      <b>🔑 {t('phonePasswordReset')}</b>
      <input type="password" autoComplete="current-password" value={form.currentPassword} onChange={edit('currentPassword')}
        aria-label={t('phonePasswordCurrent')} placeholder={t('phonePasswordCurrent')} maxLength={64} disabled={busy} />
      <input type="password" autoComplete="new-password" value={form.newPassword} onChange={edit('newPassword')}
        aria-label={t('phonePasswordNew')} placeholder={t('phonePasswordNewPlaceholder')} maxLength={64} disabled={busy} />
      <input type="password" autoComplete="new-password" value={form.newPassword2} onChange={edit('newPassword2')}
        aria-label={t('phonePasswordConfirm')} placeholder={t('phonePasswordConfirm')} maxLength={64} disabled={busy} />
      <button type="submit" className="btn" disabled={busy}>{busy ? t('phonePasswordChanging') : t('phonePasswordChange')}</button>
      {message && <p className="phone-hint" role="status">{message}</p>}
    </form>
  );
}

function CarApp({ engine }) {
  const { t } = useI18n();
  const inside = useUi((s) => s.mode === 'interior');
  const driving = useUi((s) => s.driving);
  return (
    <div className="phone-list">
      <button type="button" className="phone-row" disabled={inside || driving} onClick={() => engine.fromPhone(() => engine.callCar())}>
        <span>🚗</span><b>{t('phoneCarCall')}</b><small>{driving ? t('phoneCarAlreadyDriving') : inside ? t('phoneCarOutsideOnly') : t('phoneCarCallHint')}</small>
      </button>
      <button type="button" className="phone-row" onClick={() => engine.fromPhone(() => engine.openGarage('mine', true))}>
        <span>🅿️</span><b>{t('phoneCarGarage')}</b><small>{t('phoneCarGarageHint')}</small>
      </button>
      <p className="phone-hint">{t('phoneCarDesignHint')}</p>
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
  const { t } = useI18n();
  const profile = useSyncExternalStore((fn) => store.subscribe(fn), store.get, store.get);
  const [editing, setEditing] = useState(null); // { field, value }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { if (owner) void store.load(owner).catch(() => setMessage(t('phoneStoryLoadFailed'))); }, [owner, store]);
  const rows = profileRows(profile);
  const run = async (work, done) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await work(); setEditing(null); setMessage(done); }
    catch (error) { sfx.miss(); setMessage(localizedErrorMessage(error, t, 'phoneSaveFailed')); }
    finally { setBusy(false); }
  };
  const save = (event, row) => {
    event.preventDefault();
    const value = row.options ? editing.value : tidy(editing.value);
    if (!value) return;
    void run(() => store.update(row.field, value), t('phoneStoryEdited', { label: row.label }));
  };
  return (
    <section className="phone-story-profile" aria-label={t('phoneStoryTitle')}>
      <h3 className="phone-sub">{t('phoneStoryTitle')}</h3>
      <p className="phone-hint">{t('phoneStoryHint')}</p>
      {rows.length === 0 && <p className="phone-hint">{t('phoneStoryEmpty')}</p>}
      <ul className="phone-story-list">
        {rows.map((row) => <li key={row.field}>
          {editing?.field === row.field
            ? <form onSubmit={(event) => save(event, row)} aria-label={t('phoneStoryEditLabel', { label: row.label })}>
              <b>{row.label}</b>
              {row.options
                ? <select value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label={row.label} disabled={busy}>
                  {row.options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
                : <input value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} aria-label={t('phoneStoryInputLabel', { label: row.label, max: row.max })} maxLength={row.max * 2} disabled={busy} />}
              {!row.options && <small>{charCount(tidy(editing.value))}/{row.max}</small>}
              <span className="phone-story-actions">
                <button type="submit" className="btn green" disabled={busy || (!row.options && (!tidy(editing.value) || charCount(tidy(editing.value)) > row.max))}>{t('phoneSave')}</button>
                <button type="button" className="btn" disabled={busy} onClick={() => setEditing(null)}>{t('phoneCancel')}</button>
              </span>
            </form>
            : <>
              <b>{row.label}</b><span>{row.text}</span>
              <span className="phone-story-actions">
                <button type="button" className="btn" disabled={busy} aria-label={t('phoneStoryEditLabel', { label: row.label })} onClick={() => { setMessage(''); setEditing({ field: row.field, value: row.options ? row.value : row.text }); }}>{t('phoneEdit')}</button>
                <button type="button" className="btn" disabled={busy} aria-label={t('phoneStoryDeleteLabel', { label: row.label })} onClick={() => void run(() => store.remove(row.field), t('phoneStoryRemoved', { label: row.label }))}>{t('phoneDelete')}</button>
              </span>
            </>}
        </li>)}
      </ul>
      {message && <p className="phone-hint" role="status">{message}</p>}
    </section>
  );
}

// [키 (phoneKey… 이면 번역 키), 설명 번역 키]
const KEYS = [['WASD', 'phoneKeyMove'], ['Shift', 'phoneKeyBoost'], ['Space', 'phoneKeyJump'], ['E', 'phoneKeyTalk'], ['phoneKeyClick', 'phoneKeyClickDesc'], ['phoneKeyDrag', 'phoneKeyDragDesc'], ['phoneKeyWheel', 'phoneKeyWheelDesc'], ['F', 'phoneKeyView'],
  ['P', 'phoneKeyPhone'], ['Q', 'phoneKeyQuest'], ['J', 'phoneKeyNotebook'], ['T', 'phoneKeyTaxi'], ['V', 'phoneKeyCar'], ['G', 'phoneKeyBuildCar'], ['I', 'phoneKeyBag'], ['M', 'phoneKeyMap'], ['Shift+M', 'phoneKeyMusic'], ['R', 'phoneKeyResetView'], ['Enter', 'phoneKeyChat'], ['Esc', 'phoneKeyExit']];

function CreditsApp() {
  const { t } = useI18n();
  return (
    <div className="phone-list">
      <h3 className="phone-sub">{t('phoneCreditsMusic')}</h3>
      <Credits />
    </div>
  );
}

function SettingsApp({ engine }) {
  const { t } = useI18n();
  const [soundOff, setSoundOff] = useState(() => !!prefs.get(SOUND_OFF));
  const firstPerson = useUi((s) => s.firstPerson);
  const music = useUi((s) => s.music);
  useUi((s) => s.riderShown); // 차에 탄 사람 보이기 스위치
  const rider = riderShown();
  const [bubble, setBubble] = useState(bubbleSize);
  const [chatFont, setChatFont] = useState(chatFontSize);
  useUi((s) => s.fpBlocked); // 1인칭 막기 스위치
  const noFp = fpBlocked();
  const toggleSound = () => {
    const off = !soundOff;
    prefs.set(SOUND_OFF, off || undefined);
    setSoundOff(off);
    if (!off) sfx.click();
  };
  return (
    <div className="phone-list">
      <button type="button" className="phone-row" role="switch" aria-checked={!soundOff} onClick={toggleSound}>
        <span>{soundOff ? '🔇' : '🔊'}</span><b>{t('phoneSoundEffects')}</b><em className={`phone-switch${soundOff ? '' : ' on'}`} aria-hidden="true"><i /></em>
      </button>
      <button type="button" className="phone-row" role="switch" aria-checked={music.on} onClick={() => engine.musicToggle()}>
        <span>{music.on ? '🎵' : '🔇'}</span><b>{t('phoneMusic')}</b><em className={`phone-switch${music.on ? ' on' : ''}`} aria-hidden="true"><i /></em><small>{t('phoneMusicHint')}</small>
      </button>
      <label className="phone-row phone-volume">
        <span aria-hidden="true">🔉</span><b>{t('phoneMusicVolume')}</b><output>{Math.round(music.volume * 100)}%</output>
        <input type="range" min="0" max="100" step="5" value={Math.round(music.volume * 100)} disabled={!music.on}
          aria-label={t('phoneMusicVolume')} onChange={(e) => engine.setMusicVolume(e.currentTarget.valueAsNumber / 100)} />
      </label>
      <button type="button" className="phone-row" role="switch" aria-checked={!!firstPerson && !noFp} disabled={noFp} onClick={() => engine.toggleFirstPerson()}>
        <span>👁️</span><b>{t('phoneFirstPerson')}</b><em className={`phone-switch${firstPerson && !noFp ? ' on' : ''}`} aria-hidden="true"><i /></em><small>{t('phoneFirstPersonHint')}</small>
      </button>
      <button type="button" className="phone-row" role="switch" aria-checked={noFp} onClick={() => { toggleFpBlock(); sfx.click(); }}>
        <span>🚫</span><b>{t('phoneNoFirstPerson')}</b><em className={`phone-switch${noFp ? ' on' : ''}`} aria-hidden="true"><i /></em><small>{t('phoneNoFirstPersonHint')}</small>
      </button>
      <button type="button" className="phone-row" role="switch" aria-checked={rider} onClick={toggleRider}>
        <span>{rider ? '🙂' : '🙈'}</span><b>{t('phoneShowRider')}</b><em className={`phone-switch${rider ? ' on' : ''}`} aria-hidden="true"><i /></em><small>{t('phoneShowRiderHint')}</small>
      </button>
      <div className="phone-row phone-volume" role="group" aria-label={t('phoneBubbleSize')}>
        <span aria-hidden="true">💬</span><b>{t('phoneBubbleSize')}</b><small>{t('phoneBubbleSizeHint')}</small>
        <div className="phone-choice">
          {BUBBLE_SIZES.map(({ id }) => (
            <button key={id} type="button" aria-pressed={bubble === id} onClick={() => { setBubble(setBubbleSize(id)); sfx.click(); }}>{t(`phoneBubbleSize_${id}`)}</button>
          ))}
        </div>
      </div>
      <div className="phone-row phone-volume" role="group" aria-label={t('phoneChatFontSize')}>
        <span aria-hidden="true">🔠</span><b>{t('phoneChatFontSize')}</b><small>{t('phoneChatFontSizeHint')}</small>
        <div className="phone-choice">
          {CHAT_FONT_SIZES.map(({ id }) => (
            <button key={id} type="button" aria-pressed={chatFont === id} onClick={() => { setChatFont(setChatFontSize(id)); sfx.click(); }}>{t(`phoneBubbleSize_${id}`)}</button>
          ))}
        </div>
      </div>
      <button type="button" className="phone-row" onClick={() => engine.resetView()}>
        <span>🎥</span><b>{t('phoneResetView')}</b><small>R</small>
      </button>
      <StoryProfileSection />
      <h3 className="phone-sub">{t('phoneShortcuts')}</h3>
      <dl className="phone-keys">
        {KEYS.map(([k, v]) => <div key={k}><dt>{k.startsWith('phoneKey') ? t(k) : k}</dt><dd>{t(v)}</dd></div>)}
      </dl>
      <h3 className="phone-sub">{t('phoneNpcChat')}</h3>
      <p className="phone-credit"><small>{t('phoneNpcChatReport')}</small></p>
      <h3 className="phone-sub">{t('phoneMapData')}</h3>
      <p className="phone-credit">
        {t('phoneRoadNetwork')}: <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{OSM_ATTRIBUTION}</a> · {OSM_LICENSE}
        <br /><small>{t('phoneMapExtract', { date: ROAD_EXTRACT_DATE })}</small>
      </p>
      <h3 className="phone-sub">{t('phoneRacingModels')}</h3>
      {/* 투어링 · GT3 · F1 차체 (Sketchfab CC BY 4.0, 원래 제목 · 주소는 public/racing/CREDITS.md) */}
      <p className="phone-credit">
        {t('phoneRacingTouring')}: ddiaz-design · kaleemullah550 · supercarmodels<br />F1: Qvist_designs
        <br /><small>Sketchfab · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · {t('phoneRacingModelNote')}</small>
      </p>
    </div>
  );
}
