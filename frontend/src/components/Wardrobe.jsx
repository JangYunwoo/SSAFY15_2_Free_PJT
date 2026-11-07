import { useEffect, useMemo, useState } from 'react';
import CATALOG, { ITEMS, isFree, FACES, HAIR_STYLES, ITEM_ICON } from '../data/catalog.js';
import { CUSTOM_ITEMS, WEAR_SLOTS, BARE, CLINIC_PARTS, SLOT_ICON, clinicItem } from '../data/customization.js';
import ItemIcon from './ItemIcon.jsx';
import { normalizeLook, baseHair, SKIN_TONES } from '../game/character.js';
import { toast } from '../game/ui.js';
import Portrait from './Portrait.jsx';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { englishContent, localizeItemName } from '../i18n/content.js';

// 👕 옷장 (폰 · 집 안 옷장): 오른쪽 판 + 왼쪽에 내 주민을 크게 (얼굴 · 머리 탭이면 얼굴로 줌)
//  얼굴 · 피부톤 · 기본 머리는 무료로 바로 바뀜 (engine.changeBase) · 산 헤어는 기본 머리와 한 칸에 · 가진 옷 카드는 상점 카드와 같은 모양
//  옷은 가진 것만 입기/해제 (engine.changeLook) · 코디는 지금 입은 옷 조합을 저장해 두고 한 번에 입기
//  회원 옷 = 꾸미기 아이템(상의 · 하의 · 한벌옷 · 니트 · 아우터 · 모자 · 목/얼굴/등 소품, 겹쳐 입기) · 손님 옷 = 기본 상점 옷(상의 · 하의 · 모자 · 소품)

const TABS = [['face', 'wardrobeTabFace'], ['skin', 'wardrobeTabSkin'], ['hair', 'wardrobeTabHair'], ['clothes', 'wardrobeTabClothes']];
const CLOTHES = [['outfit', 'wardrobeSubOutfit'], ['all', 'wardrobeSubAll'], ['top', 'wardrobeSubTop'], ['bottom', 'wardrobeSubBottom'], ['onepiece', 'wardrobeSubOnepiece'], ['swim', 'wardrobeSubSwim'], ['knit', 'wardrobeSubKnit'], ['outer', 'wardrobeSubOuter'], ['legwear', 'wardrobeSubLegwear'], ['shoe', 'wardrobeSubShoe'], ['etc', 'wardrobeSubEtc']];
// 부위 이름 번역 키 (CustomizationShop 과 같은 shopSlot*) · 아이템 · 얼굴 · 머리 모양 이름
const slotKey = (slot) => `shopSlot${slot[0].toUpperCase()}${slot.slice(1)}`;
const itemName = (it, language) => localizeItemName(it.name, it.id, language);
const optionName = (o, language) => englishContent(o.name, { language, code: o.id, fallback: 'Style' });
const CLOTH_CATS = ['top', 'bottom', 'onepiece', 'swim', 'knit', 'outer', 'legwear', 'shoe'];
// 꾸미기 부위 → 옷장 칸 (스타킹 · 양말 = 스타킹·양말 · 신발 = 신발 · 모자 · 소품 · 가방 = 소품)
const catOf = (slot) => ({ stocking: 'legwear', socks: 'legwear', shoes: 'shoe' }[slot] || (CLOTH_CATS.includes(slot) ? slot : 'etc'));
const MEMBER_WEAR = WEAR_SLOTS.map(([slot]) => slot);
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
// 머리 모양 칸 = 처음 주는 자기 성별 기본 머리(무료) + 미용실에서 산 헤어 (나머지는 공짜로 바꾸면 안 됨)

// 내가 가진 옷 목록 → [{ id, slot, cat, name, style, colors }]  (cat: top · bottom · etc)
function myClothes(player) {
  const inv = player.inventory || {};
  if (player.member) {
    return Object.values(CUSTOM_ITEMS)
      .filter((it) => MEMBER_WEAR.includes(it.slot) && inv[it.id] > 0)
      .map((it) => ({ ...it, cat: it.category === 'swim' ? 'swim' : catOf(it.slot), custom: true })); // 수영복은 한벌옷 부위지만 수영복 칸
  }
  return Object.values(ITEMS)
    .filter((it) => ['top', 'bottom', 'hat', 'acc'].includes(it.kind) && !['tee', 'pants', 'none'].includes(it.id) && (isFree(it.id) || inv[it.id] > 0))
    .map((it) => ({ ...it, slot: it.kind, cat: it.kind === 'top' || it.kind === 'bottom' ? it.kind : 'etc' }));
}
// 벗으면 돌아가는 값 (손님 소품 acc 포함)
const UNWEAR = { ...BARE, acc: 'none' };

// 가진 옷 카드: 상점 카드(item-card)와 같은 그림 (회원 = 3D 아이콘 · 손님 = 이모지 + 색 동그라미) · 누르면 입기/해제
function ItemCard({ it, on, onClick }) {
  const { language, t } = useI18n();
  return (
    <button type="button" className={`item-card${on ? ' sel' : ''}`} aria-pressed={on} title={on ? t('wardrobeTapRemove') : t('wardrobeTapWear')} onClick={onClick}>
      {it.custom ? <ItemIcon id={it.id} fallback={SLOT_ICON[it.slot]} /> : <>
        <span className="item-icon">{ITEM_ICON[it.style] || '✨'}</span>
        <span className="item-swatches">{(it.colors || []).slice(0, 3).map((c) => <i key={c} style={{ background: c }} />)}</span>
      </>}
      <b>{itemName(it, language)}</b>
      {on && <em>{t('shopItemWearing')}</em>}
    </button>
  );
}

export default function Wardrobe({ engine, player }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('clothes');
  const [sub, setSub] = useState('all');
  const [naming, setNaming] = useState(null); // 코디 이름 입력 중
  const [saved, setSaved] = useState(0);       // 코디를 저장하면 목록 다시
  const look = normalizeLook(player.look);
  const busy = !!player.customBusy;
  // 얼굴 · 머리 탭은 얼굴로 줌, 나머지는 온몸
  useEffect(() => { engine.wardrobeZoom(tab === 'face' || tab === 'hair' ? 'face' : 'body'); }, [tab, engine]);
  useEffect(() => () => engine.wardrobeZoom('body'), [engine]);

  const close = () => engine.closeShop();
  const saveOutfit = async (e) => {
    e?.preventDefault();
    const name = (naming || '').trim();
    if (!name) { toast(i18n.t('wardrobeNameRequired')); return; }
    const r = await engine.saveOutfit(name);
    if (r.ok) { setNaming(null); setTab('clothes'); setSub('outfit'); setSaved((n) => n + 1); }
  };

  return (
    <div id="shopPanel" className="panel wardrobe" role="dialog" aria-label={t('wardrobeAria')}
      onKeyDownCapture={(e) => { if (e.key === 'Escape' && e.target.tagName !== 'INPUT') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <nav className="wd-tabs" aria-label={t('wardrobeTabsAria')}>
        {TABS.map(([k, label]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(label)}</button>)}
      </nav>
      <fieldset className="wd-body" disabled={busy}>
        {tab === 'face' && <FaceTab engine={engine} look={look} player={player} />}
        {tab === 'skin' && <SkinTab engine={engine} look={look} />}
        {tab === 'hair' && <HairTab engine={engine} look={look} player={player} />}
        {tab === 'clothes' && <ClothesTab engine={engine} look={look} player={player} sub={sub} setSub={setSub} saved={saved} />}
      </fieldset>
      {naming !== null ? (
        <form className="wd-foot" onSubmit={saveOutfit}>
          <input autoFocus value={naming} maxLength={20} placeholder={t('wardrobeNamePlaceholder')} aria-label={t('wardrobeNameAria')} onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null); } }} />
          <button type="button" className="btn" onClick={() => setNaming(null)}>{t('shopCancel')}</button>
          <button type="submit" className="btn green" disabled={busy}>{t('wardrobeSave')}</button>
        </form>
      ) : (
        <div className="wd-foot">
          <button type="button" className="btn" disabled={busy} onClick={() => setNaming('')}>{t('wardrobeSaveOutfit')}</button>
          <button type="button" className="btn green" onClick={close}>{t('wardrobeDone')}</button>
        </div>
      )}
    </div>
  );
}

function Swatches({ list, value, onPick, label }) {
  return (
    <div className="wd-swatches" role="radiogroup" aria-label={label}>
      {list.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={same(value, c)} aria-label={c} className={same(value, c) ? 'on' : ''} style={{ background: c }} onClick={() => !same(value, c) && onPick(c)} />
      ))}
    </div>
  );
}

// 얼굴: 기본 눈썹 · 눈 · 입 · 볼은 무료 · 성형외과에서 산 눈썹 · 눈 · 코 · 입 · 볼은 같은 칸에 이어서 (누르면 장착/해제) · 카드 그림은 그 부위만
//  손님은 성형외과 모양을 아이템 없이 바로 끼므로 지금 낀 모양만 한 칸 보임
const FACE_ROWS = CLINIC_PARTS.map(([slot, part]) => [part, slotKey(slot), slot]);
function FaceTab({ engine, look, player }) {
  const { language, t } = useI18n();
  const inv = player.inventory || {};
  const bought = (slot) => (player.member && slot ? Object.values(CUSTOM_ITEMS).filter((it) => it.slot === slot && inv[it.id] > 0) : []);
  return (
    <>
      {FACE_ROWS.map(([part, label, slot]) => {
        const mine = bought(slot);
        const noItem = !look[slot] || look[slot] === 'none';
        const guestPick = !player.member && slot && clinicItem(part, look[part]);
        return (
          <section key={part} className="wd-section">
            <h3>{t(label)}</h3>
            <div className="wd-grid faces">
              {part === 'nose' ? (() => {
                const on = noItem && look.nose === 'base';
                return (
                  <button type="button" className={`wd-card${on ? ' on' : ''}`} title={t('shopItemResetNose')} onClick={() => !on && (player.member ? engine.changeLook({ noseItem: 'none' }, 'wear') : engine.changeBase({ nose: 'base' }))}>
                    <Portrait look={{ ...look, nose: 'base', hat: 'none' }} size={64} part={part} />
                    <small>{t('shopItemResetNose')}</small>
                  </button>
                );
              })() : FACES[part].map((o) => {
                const on = look[part] === o.id && (!slot || noItem);
                return (
                  <button key={o.id} type="button" className={`wd-card${on ? ' on' : ''}`} title={optionName(o, language)} onClick={() => !on && engine.changeBase({ [part]: o.id })}>
                    <Portrait look={{ ...look, [part]: o.id, hat: 'none' }} size={64} part={part} />
                    <small>{optionName(o, language)}</small>
                  </button>
                );
              })}
              {guestPick && (
                <button type="button" className="wd-card on" title={itemName(guestPick, language)}>
                  <Portrait look={{ ...look, hat: 'none' }} size={64} part={part} />
                  <small>{itemName(guestPick, language)}</small>
                </button>
              )}
              {mine.map((it) => {
                const on = look[slot] === it.id;
                return (
                  <button key={it.id} type="button" className={`wd-card${on ? ' on' : ''}`} title={itemName(it, language)} onClick={() => engine.changeLook({ [slot]: on ? 'none' : it.id }, 'wear')}>
                    <Portrait look={{ ...look, ...it.patch, hat: 'none' }} size={64} part={part} />
                    <small>{on ? t('wardrobeRemove') : itemName(it, language)}</small>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

function SkinTab({ engine, look }) {
  const { t } = useI18n();
  const human = look.type === 'human';
  const key = human ? 'skin' : 'fur';
  return (
    <section className="wd-section">
      <h3>{human ? t('wardrobeSkin') : t('wardrobeFur')}</h3>
      <Swatches label={human ? t('wardrobeSkin') : t('wardrobeFur')} list={human ? SKIN_TONES : CATALOG.furColors} value={look[key]} onPick={(c) => engine.changeBase({ [key]: c })} />
      <p className="wd-hint">{t('wardrobeFreeHint')}</p>
    </section>
  );
}

function HairTab({ engine, look, player }) {
  const { language, t } = useI18n();
  if (look.type !== 'human') return <p className="wd-hint">{t('wardrobeAnimalHair')}</p>;
  const free = HAIR_STYLES.filter((h) => h.id === baseHair(look.gender));
  const items = player.member ? Object.values(CUSTOM_ITEMS).filter((it) => it.slot === 'hairItem' && it.patch?.hairStyle !== baseHair(look.gender) && (player.inventory || {})[it.id] > 0) : [];
  return (
    <>
      <section className="wd-section">
        <h3>{t('wardrobeHairColor')}</h3>
        <Swatches label={t('wardrobeHairColor')} list={CATALOG.hairColors} value={look.hair} onPick={(c) => engine.changeBase({ hair: c })} />
      </section>
      <section className="wd-section">
        <h3>{t('wardrobeHairStyle')}</h3>
        <div className="wd-grid faces">
          {free.map((h) => {
            const on = look.hairStyle === h.id && (!look.hairItem || look.hairItem === 'none');
            return (
              <button key={h.id} type="button" className={`wd-card${on ? ' on' : ''}`} onClick={() => !on && engine.changeBase({ hairStyle: h.id })}>
                <Portrait look={{ ...look, hairStyle: h.id, hat: 'none' }} size={64} />
                <small>{optionName(h, language)}</small>
              </button>
            );
          })}
          {items.map((it) => {
            const on = look.hairItem === it.id;
            return (
              <button key={it.id} type="button" className={`wd-card${on ? ' on' : ''}`} onClick={() => !on && engine.changeLook({ hairItem: it.id }, 'wear')}>
                <Portrait look={{ ...look, ...it.patch, hat: 'none' }} size={64} />
                <small>{itemName(it, language)}</small>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}

function ClothesTab({ engine, look, player, sub, setSub, saved }) {
  const { t } = useI18n();
  const mine = useMemo(() => myClothes(player), [player]);
  const count = { all: mine.length, ...Object.fromEntries([...CLOTH_CATS, 'etc'].map((c) => [c, mine.filter((x) => x.cat === c).length])) };
  const shown = sub === 'all' ? mine : mine.filter((x) => x.cat === sub);
  return (
    <>
      <nav className="wd-sub" aria-label={t('wardrobeClothesAria')}>
        {CLOTHES.map(([k, label]) => (
          <button key={k} type="button" className={`chip${sub === k ? ' on' : ''}`} onClick={() => setSub(k)}>
            {t(label)}{count[k] !== undefined && <em>{count[k]}</em>}
          </button>
        ))}
      </nav>
      {sub === 'outfit' && <Outfits engine={engine} player={player} saved={saved} />}
      {['all', ...CLOTH_CATS, 'etc'].includes(sub) && (
        shown.length ? (
          <div className="wd-grid items">
            {shown.map((it) => {
              const on = look[it.slot] === it.id;
              return <ItemCard key={it.id} it={it} on={on} onClick={() => engine.changeLook({ [it.slot]: on ? UNWEAR[it.slot] : it.id }, 'wear')} />;
            })}
          </div>
        ) : <p className="wd-hint">{t('wardrobeNoClothes')}</p>
      )}
    </>
  );
}

function Outfits({ engine, player, saved }) {
  const { language, t } = useI18n();
  const [state, setState] = useState({ loading: true });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    engine.outfits().then((r) => alive && setState({ ok: true, ...r })).catch((e) => alive && setState({ error: localizedErrorMessage(e, i18n.t, 'wardrobeLoadFailed') }));
    return () => { alive = false; };
  }, [engine, again, saved]);
  if (state.loading) return <p className="wd-hint">{t('wardrobeLoading')}</p>;
  if (state.error) return <p className="wd-hint">{state.error}</p>;
  if (!state.items.length) return <p className="wd-hint">{t('wardrobeNoOutfits')}</p>;
  const label = (o) => {
    const f = o.outfit || {};
    return [...MEMBER_WEAR, 'acc'].map((s) => f[s]).filter((id) => id && !['none', 'tee', 'pants'].includes(id))
      .map((id) => CUSTOM_ITEMS[id] || ITEMS[id]).filter(Boolean).map((it) => itemName(it, language)).join(' · ') || t('wardrobeBasicClothes');
  };
  return (
    <div className="wd-outfits">
      <p className="wd-hint">{t('wardrobeOutfitCount', { count: state.items.length, limit: state.limit })}</p>
      {state.items.map((o) => (
        <div key={o.id} className="wd-outfit">
          <span className="wd-outfit-dots" aria-hidden="true">{[o.outfit?.shoe, o.outfit?.pants].filter(Boolean).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
          <div><b>{o.name}</b><small>{label(o)}</small></div>
          <button type="button" className="btn green" onClick={() => engine.wearOutfit(o)}>{t('wardrobeWear')}</button>
          <button type="button" className="btn" aria-label={t('wardrobeDeleteAria', { name: o.name })} onClick={async () => { await engine.deleteOutfit(o.id); setAgain((n) => n + 1); }}>✕</button>
        </div>
      ))}
    </div>
  );
}
