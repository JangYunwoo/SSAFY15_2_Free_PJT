import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { NICK_MAX, cleanNick, lookName } from '../game/npcLooks.js';

// 🎨 내 화면에서만 주민 꾸미기 (설계 npc-life-companion 14-3): 대화창 🎨 · 주민 수첩 [꾸미기] 로 열림 · ui.npcLook = { code }
//  내 앞모습 캐릭터 그림(원본 그림) 중 하나 + 별명 → [저장] · [원래대로]. 다른 사람 화면에는 안 보임
//  손님은 별명만 (그린 캐릭터를 서버에 저장하지 못함) — 이번 탭에서만
export default function NpcLookPicker({ engine }) {
  const open = useUi((s) => s.npcLook);
  const owner = useUi((s) => s.player?.id);
  if (!open || !engine) return null;
  return <Picker key={`${owner || 'guest'}:${open.code}`} engine={engine} code={open.code} />;
}

function Picker({ engine, code }) {
  const [info] = useState(() => engine.npcLookOf(code));
  const [items, setItems] = useState(info.member ? null : []);
  const [pick, setPick] = useState(info.vehicleId);
  const [nick, setNick] = useState(info.nick);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (!info.member) return;
    engine.npcLookVehicles().then((list) => alive.current && setItems(list), () => alive.current && (setItems([]), setNote('내 캐릭터 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.')));
  }, [engine, info.member]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); engine.closeNpcLook(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  const checked = cleanNick(nick);
  const save = async () => {
    if (busy || checked.error) return;
    setBusy(true); setNote('');
    const r = await engine.saveNpcLook(code, { vehicleId: pick, nickname: nick });
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { sfx.coin?.(); engine.closeNpcLook(); } else { sfx.miss?.(); setNote(r.message); }
  };
  const reset = async () => {
    if (busy) return;
    setBusy(true); setNote('');
    const r = await engine.resetNpcLook(code);
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { sfx.click(); engine.closeNpcLook(); } else setNote(r.message);
  };

  // 지금 고른 캐릭터가 목록에 없으면(지웠거나 아직 못 받음) 원래 몸으로 보이게
  const known = !pick || !items || items.some((v) => v.id === pick);
  return (
    <div id="npcLook" className="panel" role="dialog" aria-label={`${info.name} 꾸미기`}>
      <div className="bag-head">
        <h2>🎨 {lookName(info.name, checked.nick)} 꾸미기</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeNpcLook(); }}>닫기</button>
      </div>
      <p className="npc-look-cap">내 화면에서만 바뀌어요. 다른 주민에게는 원래 모습 · 이름 그대로 보여요.</p>

      <h3>어떤 모습으로 바꿀까요?</h3>
      {!info.member ? <p className="npc-look-cap">로그인하면 내가 그린 캐릭터로 바꿀 수 있어요.</p>
        : items === null ? <p className="npc-look-cap">내 캐릭터를 불러오는 중…</p>
          : (
            <div className="npc-look-grid" role="radiogroup" aria-label="내가 그린 캐릭터">
              <button type="button" role="radio" aria-checked={!pick || !known} className={`npc-look-item${!pick || !known ? ' on' : ''}`} onClick={() => setPick(null)}>
                <span className="npc-look-thumb">🙂</span><small>원래 몸</small>
              </button>
              {items.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={pick === v.id} className={`npc-look-item${pick === v.id ? ' on' : ''}`} onClick={() => setPick(v.id)}>
                  <span className="npc-look-thumb">
                    {v.thumbUrl ? <img src={v.thumbUrl} alt="" loading="lazy" />
                      : <span className="drawn-swatches" aria-hidden="true">{(v.colors || []).slice(0, 4).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}
                  </span>
                  <small>{v.name?.trim() && !/차량|탈것/.test(v.name) ? v.name : '이름 없는 캐릭터'}</small>
                </button>
              ))}
            </div>
          )}
      {info.member && items?.length === 0 && <p className="npc-look-cap">아직 그린 캐릭터가 없어요 — G 키 → 앞모습으로 그려 보세요.</p>}

      <h3>별명</h3>
      <div className="chat-input pill">
        <input type="text" maxLength={NICK_MAX + 4} autoComplete="off" spellCheck={false} value={nick} placeholder={`${info.name} 대신 부를 이름 (${NICK_MAX}자까지)`}
          onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } }} />
      </div>
      <p className="npc-look-cap">{checked.error || (checked.nick ? `이름표에 ‘${lookName(info.name, checked.nick)}’ 로 보여요. 주민은 원래 이름으로 말해요.` : '비워 두면 원래 이름이에요.')}</p>
      {note && <p className="vc-notice error" role="status">{note}</p>}

      <div className="vc-row">
        <button type="button" className="btn green" disabled={busy || !!checked.error} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
        <button type="button" className="btn" disabled={busy || (!info.nick && !info.vehicleId)} onClick={reset}>원래대로</button>
      </div>
    </div>
  );
}
