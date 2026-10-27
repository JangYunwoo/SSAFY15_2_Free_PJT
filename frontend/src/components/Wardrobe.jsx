import { useEffect, useMemo, useState } from 'react';
import CATALOG, { ITEMS, isFree, FACES, HAIR_STYLES, ITEM_ICON } from '../data/catalog.js';
import { CUSTOM_ITEMS, WEAR_SLOTS, BARE, CLINIC_PARTS, clinicItem } from '../data/customization.js';
import ItemIcon from './ItemIcon.jsx';
import { normalizeLook, SKIN_TONES } from '../game/character.js';
import { toast } from '../game/ui.js';
import Portrait from './Portrait.jsx';

// 👕 옷장 (폰 · 집 안 옷장): 오른쪽 판 + 왼쪽에 내 주민을 크게 (얼굴 · 머리 탭이면 얼굴로 줌)
//  얼굴 · 피부톤 · 머리 · 신발/바지 색은 무료로 바로 바뀜 (engine.changeBase)
//  옷은 가진 것만 입기/해제 (engine.changeLook) · 코디는 지금 입은 옷 조합을 저장해 두고 한 번에 입기
//  회원 옷 = 꾸미기 아이템(상의 · 하의 · 한벌옷 · 니트 · 아우터 · 모자 · 목/얼굴/등 소품, 겹쳐 입기) · 손님 옷 = 기본 상점 옷(상의 · 하의 · 모자 · 소품)

const TABS = [['face', '얼굴'], ['skin', '피부톤'], ['hair', '머리'], ['clothes', '옷']];
const CLOTHES = [['outfit', '코디'], ['all', '전체'], ['top', '상의'], ['bottom', '하의'], ['onepiece', '한벌옷'], ['knit', '니트'], ['outer', '아우터'], ['legwear', '스타킹·양말'], ['shoe', '신발'], ['etc', '소품']];
const CLOTH_CATS = ['top', 'bottom', 'onepiece', 'knit', 'outer', 'legwear', 'shoe'];
// 꾸미기 부위 → 옷장 칸 (스타킹 · 양말 = 스타킹·양말 · 신발 = 신발 · 모자 · 소품 · 가방 = 소품)
const catOf = (slot) => ({ stocking: 'legwear', socks: 'legwear', shoes: 'shoe' }[slot] || (CLOTH_CATS.includes(slot) ? slot : 'etc'));
const MEMBER_WEAR = WEAR_SLOTS.map(([slot]) => slot);
const SHOE_COLORS = ['#7a5a43', '#3b3b44', '#ffffff', '#ff8fa3', '#7bc8f6', '#ffd166', '#7fcb98', '#c3a6ff', '#e8413a', '#4a6fa5'];
const PANTS_COLORS = ['#4a6fa5', '#3b3b44', '#7a5a43', '#ffffff', '#ff8fa3', '#7bc8f6', '#ffd166', '#7fcb98', '#c3a6ff', '#ff9f43'];
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// 내가 가진 옷 목록 → [{ id, slot, cat, name, style, colors }]  (cat: top · bottom · etc)
function myClothes(player) {
  const inv = player.inventory || {};
  if (player.member) {
    return Object.values(CUSTOM_ITEMS)
      .filter((it) => MEMBER_WEAR.includes(it.slot) && inv[it.id] > 0)
      .map((it) => ({ ...it, cat: catOf(it.slot), custom: true }));
  }
  return Object.values(ITEMS)
    .filter((it) => ['top', 'bottom', 'hat', 'acc'].includes(it.kind) && !['tee', 'pants', 'none'].includes(it.id) && (isFree(it.id) || inv[it.id] > 0))
    .map((it) => ({ ...it, slot: it.kind, cat: it.kind === 'top' || it.kind === 'bottom' ? it.kind : 'etc' }));
}
// 벗으면 돌아가는 값 (손님 소품 acc 포함)
const UNWEAR = { ...BARE, acc: 'none' };

export default function Wardrobe({ engine, player }) {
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
    if (!name) { toast('코디 이름을 적어 주세요'); return; }
    const r = await engine.saveOutfit(name);
    if (r.ok) { setNaming(null); setTab('clothes'); setSub('outfit'); setSaved((n) => n + 1); }
  };

  return (
    <div id="shopPanel" className="panel wardrobe" role="dialog" aria-label="옷장"
      onKeyDownCapture={(e) => { if (e.key === 'Escape' && e.target.tagName !== 'INPUT') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <nav className="wd-tabs" aria-label="옷장 종류">
        {TABS.map(([k, t]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}
      </nav>
      <fieldset className="wd-body" disabled={busy}>
        {tab === 'face' && <FaceTab engine={engine} look={look} player={player} />}
        {tab === 'skin' && <SkinTab engine={engine} look={look} />}
        {tab === 'hair' && <HairTab engine={engine} look={look} player={player} />}
        {tab === 'clothes' && <ClothesTab engine={engine} look={look} player={player} sub={sub} setSub={setSub} saved={saved} />}
      </fieldset>
      {naming !== null ? (
        <form className="wd-foot" onSubmit={saveOutfit}>
          <input autoFocus value={naming} maxLength={20} placeholder="코디 이름 (예: 주말 나들이)" aria-label="코디 이름" onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null); } }} />
          <button type="button" className="btn" onClick={() => setNaming(null)}>취소</button>
          <button type="submit" className="btn green" disabled={busy}>저장</button>
        </form>
      ) : (
        <div className="wd-foot">
          <button type="button" className="btn" disabled={busy} onClick={() => setNaming('')}>🔖 코디 저장</button>
          <button type="button" className="btn green" onClick={close}>✓ 완료</button>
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
const FACE_ROWS = CLINIC_PARTS.map(([slot, part, label]) => [part, label, slot]);
function FaceTab({ engine, look, player }) {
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
            <h3>{label}</h3>
            <div className="wd-grid faces">
              {part === 'nose' ? (() => {
                const on = noItem && look.nose === 'base';
                return (
                  <button type="button" className={`wd-card${on ? ' on' : ''}`} title="기본 코" onClick={() => !on && (player.member ? engine.changeLook({ noseItem: 'none' }, 'wear') : engine.changeBase({ nose: 'base' }))}>
                    <Portrait look={{ ...look, nose: 'base', hat: 'none' }} size={64} part={part} />
                    <small>기본 코</small>
                  </button>
                );
              })() : FACES[part].map((o) => {
                const on = look[part] === o.id && (!slot || noItem);
                return (
                  <button key={o.id} type="button" className={`wd-card${on ? ' on' : ''}`} title={o.name} onClick={() => !on && engine.changeBase({ [part]: o.id })}>
                    <Portrait look={{ ...look, [part]: o.id, hat: 'none' }} size={64} part={part} />
                    <small>{o.name}</small>
                  </button>
                );
              })}
              {guestPick && (
                <button type="button" className="wd-card on" title={guestPick.name}>
                  <Portrait look={{ ...look, hat: 'none' }} size={64} part={part} />
                  <small>{guestPick.name}</small>
                </button>
              )}
              {mine.map((it) => {
                const on = look[slot] === it.id;
                return (
                  <button key={it.id} type="button" className={`wd-card${on ? ' on' : ''}`} title={it.name} onClick={() => engine.changeLook({ [slot]: on ? 'none' : it.id }, 'wear')}>
                    <Portrait look={{ ...look, ...it.patch, hat: 'none' }} size={64} part={part} />
                    <small>{on ? '해제' : it.name}</small>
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
  const human = look.type === 'human';
  const key = human ? 'skin' : 'fur';
  return (
    <section className="wd-section">
      <h3>{human ? '피부톤' : '털색'}</h3>
      <Swatches label={human ? '피부톤' : '털색'} list={human ? SKIN_TONES : CATALOG.furColors} value={look[key]} onPick={(c) => engine.changeBase({ [key]: c })} />
      <p className="wd-hint">무료로 언제든 바꿀 수 있어요</p>
    </section>
  );
}

function HairTab({ engine, look, player }) {
  if (look.type !== 'human') return <p className="wd-hint">동물 주민은 털색을 '피부톤'에서 바꿀 수 있어요.</p>;
  const items = player.member ? Object.values(CUSTOM_ITEMS).filter((it) => it.slot === 'hairItem' && (player.inventory || {})[it.id] > 0) : [];
  return (
    <>
      <section className="wd-section">
        <h3>머리색</h3>
        <Swatches label="머리색" list={CATALOG.hairColors} value={look.hair} onPick={(c) => engine.changeBase({ hair: c })} />
      </section>
      <section className="wd-section">
        <h3>머리 모양</h3>
        <div className="wd-grid faces">
          {HAIR_STYLES.map((h) => {
            const on = look.hairStyle === h.id && (!look.hairItem || look.hairItem === 'none');
            return (
              <button key={h.id} type="button" className={`wd-card${on ? ' on' : ''}`} onClick={() => !on && engine.changeBase({ hairStyle: h.id })}>
                <Portrait look={{ ...look, hairStyle: h.id, hat: 'none' }} size={64} />
                <small>{h.name}</small>
              </button>
            );
          })}
          {items.map((it) => {
            const on = look.hairItem === it.id;
            return (
              <button key={it.id} type="button" className={`wd-card${on ? ' on' : ''}`} onClick={() => engine.changeLook({ hairItem: on ? 'none' : it.id }, 'wear')}>
                <Portrait look={{ ...look, ...it.patch, hat: 'none' }} size={64} />
                <small>{on ? '해제' : `${it.name} (산 것)`}</small>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}

function ClothesTab({ engine, look, player, sub, setSub, saved }) {
  const mine = useMemo(() => myClothes(player), [player]);
  const count = { all: mine.length, ...Object.fromEntries([...CLOTH_CATS, 'etc'].map((c) => [c, mine.filter((x) => x.cat === c).length])) };
  const shown = sub === 'all' ? mine : mine.filter((x) => x.cat === sub);
  return (
    <>
      <nav className="wd-sub" aria-label="옷 종류">
        {CLOTHES.map(([k, t]) => (
          <button key={k} type="button" className={`chip${sub === k ? ' on' : ''}`} onClick={() => setSub(k)}>
            {t}{count[k] !== undefined && <em>{count[k]}</em>}
          </button>
        ))}
      </nav>
      {sub === 'outfit' && <Outfits engine={engine} player={player} saved={saved} />}
      {sub === 'shoe' && (
        <section className="wd-section">
          <h3>신발 색</h3>
          <Swatches label="신발 색" list={SHOE_COLORS} value={look.shoe || '#7a5a43'} onPick={(c) => engine.changeBase({ shoe: c })} />
          <p className="wd-hint">신발 아이템을 안 신으면 이 색의 기본 신발을 신어요</p>
        </section>
      )}
      {sub === 'bottom' && (
        <section className="wd-section">
          <h3>바지 색</h3>
          <Swatches label="바지 색" list={PANTS_COLORS} value={look.pants} onPick={(c) => engine.changeBase({ pants: c })} />
        </section>
      )}
      {['all', ...CLOTH_CATS, 'etc'].includes(sub) && (
        shown.length ? (
          <div className="wd-grid items">
            {shown.map((it) => {
              const on = look[it.slot] === it.id;
              return (
                <div key={it.id} className={`wd-item${on ? ' on' : ''}`}>
                  <span className="wd-item-art" aria-hidden="true">{it.custom ? <ItemIcon id={it.id} fallback={ITEM_ICON[it.style] || '✨'} /> : ITEM_ICON[it.style] || '✨'}
                    {(it.colors || []).length > 0 && <i>{it.colors.slice(0, 3).map((c) => <b key={c} style={{ background: c }} />)}</i>}
                  </span>
                  <b>{it.name}</b>
                  <button type="button" className={`btn${on ? ' off' : ' green'}`} onClick={() => engine.changeLook({ [it.slot]: on ? UNWEAR[it.slot] : it.id }, 'wear')}>{on ? '해제' : '입기'}</button>
                </div>
              );
            })}
          </div>
        ) : !['bottom', 'shoe'].includes(sub) && <p className="wd-hint">아직 가진 옷이 없어요. 성수 편집샵에서 사 보세요!</p>
      )}
    </>
  );
}

function Outfits({ engine, player, saved }) {
  const [state, setState] = useState({ loading: true });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    engine.outfits().then((r) => alive && setState({ ok: true, ...r })).catch((e) => alive && setState({ error: e.message || '불러오지 못했어요' }));
    return () => { alive = false; };
  }, [engine, again, saved]);
  if (state.loading) return <p className="wd-hint">불러오는 중…</p>;
  if (state.error) return <p className="wd-hint">{state.error}</p>;
  if (!state.items.length) return <p className="wd-hint">저장한 코디가 없어요. 마음에 드는 옷을 입고 아래 '코디 저장'을 눌러 보세요.</p>;
  const label = (o) => {
    const f = o.outfit || {};
    return [...MEMBER_WEAR, 'acc'].map((s) => f[s]).filter((id) => id && !['none', 'tee', 'pants'].includes(id))
      .map((id) => (CUSTOM_ITEMS[id] || ITEMS[id])?.name).filter(Boolean).join(' · ') || '기본 옷';
  };
  return (
    <div className="wd-outfits">
      <p className="wd-hint">{state.items.length}/{state.limit}개</p>
      {state.items.map((o) => (
        <div key={o.id} className="wd-outfit">
          <span className="wd-outfit-dots" aria-hidden="true">{[o.outfit?.shoe, o.outfit?.pants].filter(Boolean).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
          <div><b>{o.name}</b><small>{label(o)}</small></div>
          <button type="button" className="btn green" onClick={() => engine.wearOutfit(o)}>입기</button>
          <button type="button" className="btn" aria-label={`${o.name} 지우기`} onClick={async () => { await engine.deleteOutfit(o.id); setAgain((n) => n + 1); }}>✕</button>
        </div>
      ))}
    </div>
  );
}
