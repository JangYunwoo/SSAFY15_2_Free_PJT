import { useEffect, useRef, useState } from 'react';
import { TYPES, SKIN_TONES, HAIR_COLORS, FUR_COLORS, CLOTH_COLORS } from '../game/character.js';
import { FACES, HAIR_STYLES } from '../data/catalog.js';
import { sfx } from '../game/sfx.js';
import Portrait from './Portrait.jsx';

// 주민 만들기: 이름 → 종류 → 색 → 얼굴 → 옷 → 완성 (한 단계씩)
// 고를 때마다 오른쪽(좁은 화면은 위) 3D 캐릭터가 바로 바뀜 · 드래그로 돌려 볼 수 있음
const STEPS = [
  { id: 'name', label: '이름', title: '이름이 뭐예요?', desc: '섬 주민들이 부를 이름이에요. 8글자까지 쓸 수 있어요.' },
  { id: 'type', label: '종류', title: '어떤 주민인가요?', desc: '사람도, 동물 친구도 될 수 있어요.' },
  { id: 'color', label: '색', title: '색을 골라요', desc: '', zoom: 'face' },
  { id: 'face', label: '얼굴', title: '얼굴을 꾸며요', desc: '나중에 압구정 성형외과·홍대 미용실에서 바꿀 수 있어요.', zoom: 'face' },
  { id: 'outfit', label: '옷', title: '처음 입을 옷', desc: '다른 옷은 성수 편집샵에서 살 수 있어요.' },
  { id: 'done', label: '완성', title: '이 모습으로 할까요?', desc: '' },
];
const FACE_LABEL = { eyes: '눈', mouth: '입', brows: '눈썹', cheek: '볼' };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const idOf = (v) => (typeof v === 'string' ? v : v.id);

function randomLook(look) {
  return {
    ...look,
    type: pick(TYPES).id, skin: pick(SKIN_TONES), hair: pick(HAIR_COLORS), fur: pick(FUR_COLORS),
    shirt: pick(CLOTH_COLORS), pants: pick(CLOTH_COLORS), hat: Math.random() < 0.5 ? 'straw' : 'none',
    eyes: pick(FACES.eyes).id, mouth: pick(FACES.mouth).id, brows: pick(FACES.brows).id, cheek: pick(FACES.cheek).id,
    hairStyle: pick(HAIR_STYLES).id,
  };
}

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
  const [look, setLook] = useState(() => engine.look());
  const [name, setName] = useState(() => (engine.saved() ? '' : engine.name()));
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState(0);
  const [nameError, setNameError] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);
  const human = look.type === 'human';
  const cur = STEPS[step];

  useEffect(() => { engine.setLook(look); }, [look, engine]);
  useEffect(() => { engine.setMakeView({ zoom: cur.zoom || 'body' }); }, [cur, engine]);
  useEffect(() => { if (cur.id === 'name') setTimeout(() => nameRef.current?.focus(), 50); }, [cur]);

  const set = (key) => (v) => setLook((l) => ({ ...l, [key]: v }));
  const go = (n) => {
    if (n < 0) { engine.toTitle(); return; }
    if (n > step && cur.id === 'name') {
      const nm = name.trim();
      if (!nm) { setNameError('이름을 입력해 주세요'); sfx.miss(); nameRef.current?.focus(); return; }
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
    await engine.enterWorld(name.trim() || '주민', { ...look, hat: look.hat === 'straw' ? 'straw' : 'none', top: 'tee', bottom: 'pants', acc: 'none' });
  };
  const roll = () => { sfx.open(); setLook((l) => randomLook(l)); };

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
        {(cur.desc || cur.id === 'color') && <p className="lead">{cur.id === 'color' ? (human ? '피부와 머리 색이에요. 머리 색은 나중에 미용실에서 바꿀 수 있어요.' : '털 색이에요. 나중에 미용실에서 바꿀 수 있어요.') : cur.desc}</p>}

        <div className="make-body" key={cur.id}>
          {cur.id === 'name' && (
            <div className="make-name">
              <input ref={nameRef} value={name} maxLength={8} placeholder="이름 입력" autoComplete="off" spellCheck={false} aria-label="이름"
                aria-invalid={!!nameError} onChange={(e) => { setName(e.target.value); setNameError(''); }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
                  if (e.key === 'Enter') { e.preventDefault(); go(step + 1); } else if (e.key === 'Escape') go(step - 1);
                }} />
              <span className="make-count">{name.length}/8</span>
              {nameError ? <p className="make-error" role="alert">{nameError}</p>
                : <p className="make-note">이미 있는 이름이면 그 주민의 모습·벨·기록으로 이어서 해요</p>}
            </div>
          )}

          {cur.id === 'type' && (
            <div className="type-grid">
              {TYPES.map((t) => (
                <button key={t.id} type="button" className={`type-card${look.type === t.id ? ' on' : ''}`} aria-pressed={look.type === t.id}
                  onClick={() => { sfx.click(); setLook((l) => ({ ...l, type: t.id, hat: t.id === 'human' ? 'straw' : 'none' })); }}>
                  <Portrait look={{ ...look, type: t.id, hat: 'none' }} size={54} />
                  <b>{t.label}</b>
                </button>
              ))}
            </div>
          )}

          {cur.id === 'color' && (
            <div className="make-opts">
              {human && <Row label="피부"><Chips list={SKIN_TONES} value={look.skin} onPick={set('skin')} swatch /></Row>}
              {human && <Row label="머리"><Chips list={HAIR_COLORS} value={look.hair} onPick={set('hair')} swatch /></Row>}
              {!human && <Row label="털"><Chips list={FUR_COLORS} value={look.fur} onPick={set('fur')} swatch /></Row>}
            </div>
          )}

          {cur.id === 'face' && (
            <div className="make-opts">
              {Object.entries(FACES).map(([part, opts]) => (
                <Row key={part} label={FACE_LABEL[part]}><Chips list={opts} value={look[part]} onPick={set(part)} /></Row>
              ))}
              {human && <Row label="머리"><Chips list={HAIR_STYLES} value={look.hairStyle} onPick={set('hairStyle')} /></Row>}
            </div>
          )}

          {cur.id === 'outfit' && (
            <div className="make-opts">
              <Row label="윗옷"><Chips list={CLOTH_COLORS} value={look.shirt} onPick={set('shirt')} swatch /></Row>
              <Row label="바지"><Chips list={CLOTH_COLORS} value={look.pants} onPick={set('pants')} swatch /></Row>
              <Row label="모자"><Chips list={[{ id: 'straw', name: '👒 밀짚모자' }, { id: 'none', name: '안 쓸래요' }]} value={look.hat === 'straw' ? 'straw' : 'none'} onPick={set('hat')} /></Row>
            </div>
          )}

          {cur.id === 'done' && (
            <div className="make-summary">
              <Portrait look={look} size={96} />
              <div>
                <b>{name.trim()}</b>
                <span>{TYPES.find((t) => t.id === look.type)?.label} 주민 · 광화문광장에서 시작해요</span>
                <p className="make-note">처음 벨은 0개예요. 미니게임으로 벨을 모아 보세요!</p>
              </div>
            </div>
          )}
        </div>

        <div className="make-foot">
          <button type="button" className="btn" onClick={() => go(step - 1)} disabled={busy}>{step === 0 ? '처음으로' : '이전'}</button>
          {cur.id === 'done'
            ? <button type="button" className="btn big green" onClick={start} disabled={busy}>{busy ? '이사 가는 중…' : '서울섬으로 출발!'}</button>
            : <button type="button" className="btn green" onClick={() => go(step + 1)}>다음 ▶</button>}
        </div>
      </div>
      <p className="make-drag" aria-hidden="true">↔ 캐릭터를 드래그하면 돌려 볼 수 있어요</p>
    </section>
  );
}
