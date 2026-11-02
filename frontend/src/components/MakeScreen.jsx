import { useEffect, useRef, useState } from 'react';
import { SKIN_TONES, CLOTH_COLORS, GENDERS, baseHair, defaultLook } from '../game/character.js';
import { sfx } from '../game/sfx.js';
import { ui } from '../game/ui.js';
import Portrait from './Portrait.jsx';
import { authApi } from '../api/authApi.js';
import { canContinueFromName } from './makeNameValidation.js';

// 주민 만들기: 이름 → 기본(성별·피부) → 옷 색 → 완성 (한 단계씩) · 주민은 사람만
// 처음 고를 수 있는 건 성별·피부색·윗옷 색·바지 색뿐. 얼굴은 콩알 눈, 머리는 남자 짧은 머리 · 여자 단발
// 다른 눈·입은 옷장(무료), 특별한 눈·코·입은 압구정 성형외과, 다른 머리는 홍대 미용실에서 바꿈
// 고를 때마다 오른쪽(좁은 화면은 위) 3D 캐릭터가 바로 바뀜 · 드래그로 돌려 볼 수 있음
const STEPS = [
  { id: 'name', label: '이름', title: '이름이 뭐예요?', desc: '섬 주민들이 부를 이름이에요. 8글자까지 쓸 수 있어요.' },
  { id: 'base', label: '나', title: '어떤 주민인가요?', desc: '눈·입은 옷장에서, 특별한 눈·코·입은 압구정 성형외과, 머리 모양·색은 홍대 미용실에서 바꿀 수 있어요.', zoom: 'face' },
  { id: 'outfit', label: '옷', title: '처음 입을 옷 색', desc: '다른 옷은 성수 옷가게에서 살 수 있어요.' },
  { id: 'done', label: '완성', title: '이 모습으로 할까요?', desc: '' },
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const idOf = (v) => (typeof v === 'string' ? v : v.id);

// 처음 모습: 고른 것(성별·피부·윗옷·바지) 말고는 모두 기본값
function baseLook({ gender, skin, shirt, pants } = {}) {
  const d = defaultLook(), g = gender === 'f' ? 'f' : 'm';
  return { ...d, gender: g, hairStyle: baseHair(g), skin: skin || d.skin, shirt: shirt || d.shirt, pants: pants || d.pants };
}
const randomLook = () => baseLook({ gender: pick(GENDERS).id, skin: pick(SKIN_TONES), shirt: pick(CLOTH_COLORS), pants: pick(CLOTH_COLORS) });

function Chips({ list, value, onPick, label, swatch }) {
  return (
    <div className="chips">
      {list.map((v) => {
        const val = idOf(v);
        return (
          <button key={val} type="button" className={`chip${value === val ? ' on' : ''}${swatch ? ' swatch' : ''}`} title={v.name || v.label || val}
            aria-label={v.name || v.label || val} aria-pressed={value === val} onClick={() => { sfx.click(); onPick(val); }}>
            {swatch ? <i style={{ background: v }} /> : (label ? label(v) : v.name)}
          </button>
        );
      })}
    </div>
  );
}

function Row({ label, children }) {
  return <div className="opt"><span>{label}</span>{children}</div>;
}

export default function MakeScreen({ engine }) {
  const account = ui.get().account;
  const nicknameLocked = !!account && !!engine.saved();
  const [look, setLook] = useState(() => baseLook(engine.look()));
  const [name, setName] = useState(() => account?.nicknamePending ? '' : (account?.nickname || (engine.saved() ? '' : engine.name())));
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState(0);
  const [nameError, setNameError] = useState('');
  const [checkedName, setCheckedName] = useState('');
  const [checking, setChecking] = useState(false);
  const checkId = useRef(0);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);
  const cur = STEPS[step];
  const nameCanContinue = canContinueFromName({ name, account, nicknameLocked, checkedName, checking });

  useEffect(() => { engine.setLook(look); }, [look, engine]);
  useEffect(() => { engine.setMakeView({ zoom: cur.zoom || 'body' }); }, [cur, engine]);
  useEffect(() => { if (cur.id === 'name') nameRef.current?.focus(); }, [cur]);

  const set = (key) => (v) => setLook((l) => ({ ...l, [key]: v }));
  const checkNickname = async () => {
    const candidate = name.trim();
    if (!candidate || candidate.length > 8) { setNameError('닉네임은 1~8글자로 입력해 주세요.'); return; }
    const requestId = ++checkId.current;
    setChecking(true); setNameError(''); setCheckedName('');
    try {
      const result = await authApi.checkNickname(candidate);
      if (requestId !== checkId.current) return;
      if (result.available) { setName(candidate); setCheckedName(candidate); }
      else { setNameError('이미 사용 중인 닉네임이에요. 다른 이름을 입력해 주세요.'); sfx.miss(); }
    } catch (error) {
      if (requestId === checkId.current) setNameError(error.message || '중복 확인을 마치지 못했어요. 다시 시도해 주세요.');
    } finally { if (requestId === checkId.current) setChecking(false); }
  };
  const go = (n) => {
    if (n < 0) { engine.toTitle(); return; }
    if (n > step && cur.id === 'name') {
      const nm = name.trim();
      if (!nm) { setNameError('이름을 입력해 주세요'); sfx.miss(); nameRef.current?.focus(); return; }
      if (!nameCanContinue) { if (!checking) setNameError('닉네임 중복 확인을 해 주세요.'); sfx.miss(); return; }
      setName(nm);
    }
    sfx.click();
    setNameError('');
    setStep(Math.min(n, STEPS.length - 1));
    setSeen((s) => Math.max(s, n));
  };
  const start = async () => {
    if (busy) return;
    setBusy(true);
    try { await engine.enterWorld(name.trim() || '주민', baseLook(look)); }
    catch (e) {
      if (e.code === 'ALREADY_CLAIMED') { setCheckedName(''); setStep(0); }
      setNameError(e.message); setBusy(false);
    }
  };
  const roll = () => { sfx.open(); setLook(randomLook()); };
  const setGender = (g) => setLook((l) => baseLook({ ...l, gender: g }));

  // Enter 다음 · Esc 이전 (이름 칸 안에서는 칸이 직접 처리)
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.repeat) return;
      if (e.key === 'Enter') { e.preventDefault(); if (cur.id === 'done') start(); else go(step + 1); }
      else if (e.key === 'Escape') go(step - 1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  return (
    <section id="makeScreen" className="screen">
      <div className="panel make-panel">
        <ol className="make-steps" aria-label="주민 만들기 단계">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button type="button" className={`${i === step ? 'on' : ''}${i < step ? ' done' : ''}`} disabled={i > seen || busy}
                aria-current={i === step ? 'step' : undefined} onClick={() => i !== step && go(i)}>
                <i>{i < step ? '✓' : i + 1}</i><span>{s.label}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="make-head">
          <h1 className="title">{cur.title}</h1>
          {cur.id !== 'name' && cur.id !== 'done' && (
            <button type="button" className="btn make-roll" onClick={roll} title="아무거나 골라 주기">🎲 아무거나</button>
          )}
        </div>
        {cur.desc && <p className="lead">{cur.desc}</p>}

        <div className="make-body" key={cur.id}>
          {cur.id === 'name' && (
            <div className="make-name">
              <input ref={nameRef} value={name} maxLength={8} placeholder="이름 입력" autoComplete="off" spellCheck={false} aria-label="이름"
                disabled={nicknameLocked}
                aria-invalid={!!nameError} onChange={(e) => { checkId.current++; setChecking(false); setCheckedName(''); setName(e.target.value); setNameError(''); }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
                  if (e.key === 'Enter') { e.preventDefault(); go(step + 1); } else if (e.key === 'Escape') go(step - 1);
                }} />
              <span className="make-count">{name.length}/8</span>
              {nameError ? <p className="make-error" role="alert">{nameError}</p>
                : checkedName && account && !nicknameLocked ? <p className="make-note" role="status">사용할 수 있는 닉네임이에요.</p>
                : <p className="make-note">{nicknameLocked ? '닉네임 변경은 휴대폰 마이페이지에서 10,000냥으로 할 수 있어요.'
                  : account ? '첫 주민 이름은 한 번 무료로 정할 수 있어요. 모습·위치는 계정에 저장돼요.' : '손님 체험 기록은 이 브라우저에 저장돼요.'}</p>}
            </div>
          )}

          {cur.id === 'base' && (
            <div className="make-opts">
              <Row label="성별"><Chips list={GENDERS} value={look.gender} onPick={setGender} /></Row>
              <Row label="피부"><Chips list={SKIN_TONES} value={look.skin} onPick={set('skin')} swatch /></Row>
            </div>
          )}

          {cur.id === 'outfit' && (
            <div className="make-opts">
              <Row label="윗옷"><Chips list={CLOTH_COLORS} value={look.shirt} onPick={set('shirt')} swatch /></Row>
              <Row label="바지"><Chips list={CLOTH_COLORS} value={look.pants} onPick={set('pants')} swatch /></Row>
            </div>
          )}

          {cur.id === 'done' && (
            <div className="make-summary">
              <Portrait look={look} size={96} />
              <div>
                <b>{name.trim()}</b>
                <span>광화문광장에서 시작해요</span>
                <p className="make-note">{account ? `지금 ${engine.saved()?.coins ?? 0}냥이에요. 농부의마켓 보리의 과일 퀘스트를 해 보세요!` : '처음 냥은 0개예요. 손님 체험의 냥은 이 브라우저에 저장돼요.'}</p>
              </div>
            </div>
          )}
        </div>

        <div className="make-foot">
          <button type="button" className="btn" onClick={() => go(step - 1)} disabled={busy}>{step === 0 ? '처음으로' : '이전'}</button>
          {cur.id === 'done'
            ? <button type="button" className="btn big green" onClick={start} disabled={busy}>{busy ? '이사 가는 중…' : '동글스울로 출발!'}</button>
            : <div className="make-foot-actions">
              {cur.id === 'name' && account && !nicknameLocked && <button type="button" className="btn" disabled={checking || !name.trim()} onClick={checkNickname}>{checking ? '확인 중…' : '중복 확인'}</button>}
              <button type="button" className="btn green" disabled={busy || (cur.id === 'name' && !nameCanContinue)} onClick={() => go(step + 1)}>다음 ▶</button>
            </div>}
        </div>
      </div>
      <p className="make-drag" aria-hidden="true">↔ 캐릭터를 드래그하면 돌려 볼 수 있어요</p>
    </section>
  );
}
