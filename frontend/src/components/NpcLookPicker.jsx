import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { NICK_MAX, cleanNick, lookName } from '../game/npcLooks.js';
import { useI18n } from '../i18n.js';
import { shownMessage } from './creatorText.js';

// 이름 없는 캐릭터로 볼 기본 이름 ("차량" · "탈것")
const DEFAULT_NAME = /\uCC28\uB7C9|\uD0C8\uAC83/;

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
  const { t } = useI18n();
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
    engine.npcLookVehicles().then((list) => alive.current && setItems(list), () => alive.current && (setItems([]), setNote(t('npcLookLoadFailed'))));
  }, [engine, info.member]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); engine.closeNpcLook(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  const checked = cleanNick(nick);
  // cleanNick 안내(한국어)와 같은 글을 번역 키로: 길이 초과 · 못 쓰는 글자
  const nickError = checked.error && ([...String(nick ?? '').trim()].length > NICK_MAX ? t('npcLookNickTooLong', { max: NICK_MAX }) : t('npcLookNickBadChar'));
  const save = async () => {
    if (busy || checked.error) return;
    setBusy(true); setNote('');
    const r = await engine.saveNpcLook(code, { vehicleId: pick, nickname: nick });
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { sfx.coin?.(); engine.closeNpcLook(); } else { sfx.miss?.(); setNote(shownMessage(r.message, null, 'npcLookSaveFailed')); }
  };
  const reset = async () => {
    if (busy) return;
    setBusy(true); setNote('');
    const r = await engine.resetNpcLook(code);
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) { sfx.click(); engine.closeNpcLook(); } else setNote(shownMessage(r.message, null, 'npcLookSaveFailed'));
  };

  // 지금 고른 캐릭터가 목록에 없으면(지웠거나 아직 못 받음) 원래 몸으로 보이게
  const known = !pick || !items || items.some((v) => v.id === pick);
  return (
    <div id="npcLook" className="panel" role="dialog" aria-label={t('npcLookAria', { name: info.name })}>
      <div className="bag-head">
        <h2>{t('npcLookTitle', { name: lookName(info.name, checked.nick) })}</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeNpcLook(); }}>{t('close')}</button>
      </div>
      <p className="npc-look-cap">{t('npcLookOnlyMine')}</p>

      <h3>{t('npcLookWhich')}</h3>
      {!info.member ? <p className="npc-look-cap">{t('npcLookLogin')}</p>
        : items === null ? <p className="npc-look-cap">{t('npcLookLoading')}</p>
          : (
            <div className="npc-look-grid" role="radiogroup" aria-label={t('npcLookGridAria')}>
              <button type="button" role="radio" aria-checked={!pick || !known} className={`npc-look-item${!pick || !known ? ' on' : ''}`} onClick={() => setPick(null)}>
                <span className="npc-look-thumb">🙂</span><small>{t('npcLookOriginal')}</small>
              </button>
              {items.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={pick === v.id} className={`npc-look-item${pick === v.id ? ' on' : ''}`} onClick={() => setPick(v.id)}>
                  <span className="npc-look-thumb">
                    {v.thumbUrl ? <img src={v.thumbUrl} alt="" loading="lazy" />
                      : <span className="drawn-swatches" aria-hidden="true">{(v.colors || []).slice(0, 4).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}
                  </span>
                  <small>{v.name?.trim() && !DEFAULT_NAME.test(v.name) ? v.name : t('npcLookUnnamed')}</small>
                </button>
              ))}
            </div>
          )}
      {info.member && items?.length === 0 && <p className="npc-look-cap">{t('npcLookNone')}</p>}

      <h3>{t('npcLookNick')}</h3>
      <div className="chat-input pill">
        <input type="text" maxLength={NICK_MAX + 4} autoComplete="off" spellCheck={false} value={nick} placeholder={t('npcLookNickPlaceholder', { name: info.name, max: NICK_MAX })}
          onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } }} />
      </div>
      <p className="npc-look-cap">{nickError || (checked.nick ? t('npcLookNickShown', { label: lookName(info.name, checked.nick) }) : t('npcLookNickEmpty'))}</p>
      {note && <p className="vc-notice error" role="status">{note}</p>}

      <div className="vc-row">
        <button type="button" className="btn green" disabled={busy || !!checked.error} onClick={save}>{busy ? t('npcLookSaving') : t('npcLookSave')}</button>
        <button type="button" className="btn" disabled={busy || (!info.nick && !info.vehicleId)} onClick={reset}>{t('npcLookReset')}</button>
      </div>
    </div>
  );
}
