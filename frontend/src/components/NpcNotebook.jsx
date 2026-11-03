import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { npcApi } from '../api/npcApi.js';
import { NOTEBOOK_KEY, cardChips, notebookCards, sortCards } from '../game/npcNotebook.js';
import Portrait from './Portrait.jsx';
import { useStoryGates, autoMoveLockedProps } from './useStoryGates.js';

// 🗒️ 주민 수첩 (설계 npc-life-companion 14-2 10단계): J 키나 폰의 [주민] 으로 열고 Esc · J 로 닫음 · ui.npcBook = { code? }
//  16명 카드 — 생김새 · 이름 · 지금 하는 일 · 있는 곳 · 친밀도 배지와 다음 단계까지 막대 · 경력 칩 · [길 안내] [자동이동] [지도] · 알게 된 것 ▾ · [편집] (내 화면만, 14-3)
//  2026-11-02 카드 정리 (가독성): 단계는 오른쪽 배지 · 막대 바탕 진하게 · 레벨/장/집은 칩 · 밑줄 링크 → 둥근 버튼 (길 안내만 주황)
//  있는 곳 · 길 안내는 지금 섬에서 그 주민이 서 있는 자리 (서버 계획표대로 걷는 주민, engine.npcNotebookLive)
const why = (e) => (e?.status === 401 ? '주민 등록을 하고 오면 수첩을 쓸 수 있어요.' : e?.message || '수첩을 펴지 못했어요');

export default function NpcNotebook({ engine }) {
  const book = useUi((s) => s.npcBook);
  const owner = useUi((s) => s.player?.id);
  if (!book || !engine) return null;
  return <Book key={owner || 'guest'} engine={engine} focus={book.code} />;
}

function Book({ engine, focus }) {
  const [data, setData] = useState({ state: 'loading' });
  const [live, setLive] = useState(() => engine.npcNotebookLive());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.isComposing) return;
      if (document.getElementById('npcLook')) return; // 꾸미기 창이 위에 열려 있으면 그 창이 Esc 를 받음
      if (e.key === 'Escape' || e.code === NOTEBOOK_KEY) { e.preventDefault(); sfx.click(); engine.closeNpcNotebook(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  useEffect(() => {
    const load = () => npcApi.notebook()
      .then((r) => alive.current && setData({ state: 'ok', book: r }))
      .catch((e) => alive.current && setData((old) => (old.state === 'ok' ? old : { state: 'error', error: why(e) })));
    load();
    const slow = setInterval(load, 20000); // 계획표 칸 · 알게 된 것
    const fast = setInterval(() => alive.current && setLive(engine.npcNotebookLive()), 1500); // 걷는 주민의 지금 자리
    return () => { clearInterval(slow); clearInterval(fast); };
  }, [engine]);

  useEffect(() => {
    if (!focus || data.state !== 'ok') return;
    document.querySelector(`[data-npc-card="${focus}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focus, data.state]);

  let body;
  if (data.state === 'loading') body = <p className="bag-empty">수첩을 펴는 중…</p>;
  else if (data.state === 'error') body = <p className="bag-empty">{data.error}</p>;
  else {
    const cards = sortCards(notebookCards(data.book, live), data.book);
    const heard = cards.reduce((n, c) => n + c.known.length, 0), all = cards.reduce((n, c) => n + c.total, 0);
    body = <>
      <p className="npc-book-sum">주민 {cards.length}명 · 알게 된 것 {heard}/{all}</p>
      <SharedStories stories={data.book.sharedStories || []} onChange={(sharedStories) => setData((old) => ({ ...old, book: { ...old.book, sharedStories } }))} />
      <ul className="quest-list npc-book">{cards.map((c) => <Card key={c.code} card={c} engine={engine} />)}</ul>
    </>;
  }
  return (
    <div id="npcBook" className="panel" role="dialog" aria-label="주민 수첩">
      <div className="bag-head">
        <h2>🗒️ 주민 수첩</h2>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeNpcNotebook(); }}>닫기</button>
      </div>
      {body}
    </div>
  );
}

function SharedStories({ stories, onChange }) {
  const [busy, setBusy] = useState(false);
  const visible = stories.filter((x) => x.consent !== 'OFF');
  const remove = (id) => {
    setBusy(true);
    npcApi.deleteSharedStory(id).then(() => onChange(stories.filter((x) => x.id !== id))).finally(() => setBusy(false));
  };
  const off = () => {
    setBusy(true);
    npcApi.disableSharedStories().then(() => onChange(stories.map((x) => ({ ...x, consent: 'OFF' })))).finally(() => setBusy(false));
  };
  return <section className="npc-shared-stories" aria-label="주민이 남에게 말하는 내 이야기">
    <div className="npc-shared-head"><b>주민이 남에게 말하는 내 이야기</b>{visible.length > 0 && <button type="button" className="npc-act" disabled={busy} onClick={off}>모두 끄기</button>}</div>
    {visible.length === 0 ? <small>허락한 이야기가 없어요.</small> : <ul>
      {visible.map((x) => <li key={x.id}><span>{x.npcName} · {x.label}: {x.subject || '허락 확인 중'} {x.consent === 'PENDING' ? '(확인 중)' : x.consent === 'DENIED' ? '(공유 안 함)' : ''}</span>
        <button type="button" className="npc-act" disabled={busy} onClick={() => remove(x.id)}>지우기</button></li>)}
    </ul>}
  </section>;
}

function Card({ card, engine }) {
  const gates = useStoryGates();
  const [open, setOpen] = useState(false);
  const chips = cardChips(card.career, card.life, card.quest); // 레벨 · 어제 결과 · 장 · 집 · 인생 목표를 칩으로
  return (
    <li data-npc-card={card.code} className="npc-card">
      <div className="npc-card-top">
        {card.look && card.photo ? <Portrait look={card.look} size={44} />
          : <span className="npc-card-face" title={card.photo ? '' : '아는 사이가 되면 사진이 생겨요'} aria-hidden="true">{card.photo ? '🙂' : '❔'}</span>}
        <div className="npc-card-who">
          <b>{card.nick || card.name}{card.nick && <small className="npc-orig"> ({card.name})</small>}</b>
          <small>{card.sleeping ? '💤 ' : ''}{card.doing}{card.where ? ` · 📍 ${card.where}` : ''}</small>
        </div>
        <span className={`npc-bond-badge ${card.bondKey}`}>{card.bond.stage}</span>
      </div>
      <div className="npc-card-bond" title={card.bond.next || undefined}>
        <div className="quest-progress" aria-hidden="true"><i style={{ width: `${card.bond.pct}%` }} /></div>
        {card.bondTo && <small>{card.bondTo}</small>}
      </div>
      {chips.length > 0 && <div className="npc-card-chips">{chips.map((c) => <span key={c} className="npc-chip">{c}</span>)}</div>}
      {card.request && <small className="npc-card-note">{card.request}</small>}
      {card.secret && <small className="npc-card-note">🤫 비밀 이야기를 들려줄 사이예요 — “비밀 있어?” 하고 물어봐요</small>}
      <div className="npc-card-actions">
        {card.canGuide ? <>
          <button type="button" className="npc-act primary" onClick={() => engine.guideToNpc(card.code)}>길 안내</button>
          <button type="button" className="npc-act" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.guideToNpc(card.code, true)}>{gates.autoMove ? '' : '🔒 '}자동이동</button>
          <button type="button" className="npc-act" onClick={() => { sfx.click(); engine.showNpcOnMap(card.code); }}>지도</button>
        </> : <small className="npc-card-away">섬에서 아직 안 보여요</small>}
        <button type="button" className="npc-card-facts" aria-expanded={open} onClick={() => { sfx.click(); setOpen((o) => !o); }}>
          알게 된 것 {card.known.length}/{card.total} {open ? '▴' : '▾'}
        </button>
      </div>
      {open && <ul className="quest-checks npc-facts">
        {card.known.map((f) => <li key={f.id} className="got"><span><b>{f.label}</b> “{f.text}”</span></li>)}
        {card.unknown.length > 0 && <li><span>아직 모름: {card.unknown.join(' · ')}</span></li>}
        {card.total === 0 && <li><span>아직 들은 이야기가 없어요</span></li>}
      </ul>}
    </li>
  );
}
