import { useEffect, useRef, useState } from 'react';
import { TYPES, SKIN_TONES, HAIR_COLORS, FUR_COLORS, CLOTH_COLORS, drawPortrait } from '../game/character.js';
import { sfx } from '../game/sfx.js';
import { api } from '../api/client.js';

// 주민 등록: 이름 · 종류 · 색 고르기 (고를 때마다 뒤쪽 3D 캐릭터가 바뀜)
function Chips({ list, value, onPick, label }) {
  return (
    <div className="chips">
      {list.map((v) => {
        const val = typeof v === 'string' ? v : v.id;
        return (
          <button key={val} type="button" className={`chip${value === val ? ' on' : ''}`} title={v.label || val}
            onClick={() => { sfx.click(); onPick(val); }}>
            {label ? label(v) : <i style={{ background: v }} />}
          </button>
        );
      })}
    </div>
  );
}

export default function MakeScreen({ engine }) {
  const [look, setLook] = useState(() => engine.look());
  const [name, setName] = useState(() => engine.name());
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(null);
  const faceRef = useRef(null);
  const human = look.type === 'human';

  useEffect(() => {
    const l = { ...look, hat: look.type === 'human' ? 'straw' : 'none' };
    engine.setLook(l);
    drawPortrait(l, faceRef.current);
  }, [look, engine]);

  // 지금 섬에 몇 명 있는지 (서버가 꺼져 있으면 안 보여 줌)
  useEffect(() => {
    let alive = true;
    const load = () => api.island().then((r) => alive && setOnline(r)).catch(() => alive && setOnline(null));
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const set = (key) => (v) => setLook((l) => ({ ...l, [key]: v }));
  const start = async () => {
    if (busy) return;
    setBusy(true);
    await engine.enterWorld(name.trim() || '주민', { ...look, hat: human ? 'straw' : 'none', top: 'tee', bottom: 'pants', acc: 'none' });
  };

  return (
    <section id="makeScreen" className="screen">
      <div className="panel make-panel">
        <h1 className="title">두근두근 서울섬</h1>
        <p className="lead">서울섬에 이사 온 걸 환영해요! 나를 소개해 주세요</p>
        <div className="make-body">
          <div className="make-preview">
            <canvas ref={faceRef} width={160} height={160} />
            <small>오른쪽에서 3D로 볼 수 있어요</small>
          </div>
          <div className="make-opts">
            <label className="opt"><span>이름</span>
              <input value={name} maxLength={8} placeholder="이름 입력" autoComplete="off"
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) start(); }} />
            </label>
            <div className="opt"><span>누구?</span><Chips list={TYPES} value={look.type} onPick={set('type')} label={(t) => t.label} /></div>
            {human && <div className="opt"><span>피부</span><Chips list={SKIN_TONES} value={look.skin} onPick={set('skin')} /></div>}
            {human && <div className="opt"><span>머리</span><Chips list={HAIR_COLORS} value={look.hair} onPick={set('hair')} /></div>}
            {!human && <div className="opt"><span>털색</span><Chips list={FUR_COLORS} value={look.fur} onPick={set('fur')} /></div>}
            <div className="opt"><span>윗옷</span><Chips list={CLOTH_COLORS} value={look.shirt} onPick={set('shirt')} /></div>
            <div className="opt"><span>바지</span><Chips list={CLOTH_COLORS} value={look.pants} onPick={set('pants')} /></div>
          </div>
        </div>
        <p className="make-note">같은 이름으로 다시 들어오면 그 주민의 모습·벨·기록으로 이어서 해요</p>
        {online && <p className="make-note make-online">👥 지금 서울섬에 {online.online ? `주민 ${online.online}명이 놀고 있어요` : '아무도 없어요. 첫 주민이 되어 보세요!'}</p>}
        <div className="btn-row">
          <button type="button" className="btn big green" onClick={start} disabled={busy}>{busy ? '이사 가는 중…' : '서울섬으로 출발!'}</button>
        </div>
      </div>
    </section>
  );
}
