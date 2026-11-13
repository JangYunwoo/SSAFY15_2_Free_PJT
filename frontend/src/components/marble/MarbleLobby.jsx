import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { Avatar, npcLook } from '../../game/character.js';
import { renderOffWorld } from '../../game/toon.js';
import { estimateText, settingsError, won as formatMoney, currencyUnit, roomBalance, PLAYER_COLORS } from '../../game/marbleView.js';

// 방 설정: 정원 · 라운드 수 · 1인 베팅액. 선택지와 범위는 서버 config 그대로
function SettingsFields({ config, value, onChange, disabled, minCapacity = 0 }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const capacities = Array.from({ length: config.maxPlayers - config.minPlayers + 1 }, (_, i) => config.minPlayers + i);
  return <>
    <fieldset><legend>베팅 재화</legend><div>{[['COIN', '냥'], ['LOUNGE_CHIP', '카지노 칩']].map(([currency, label]) => <button type="button" key={currency} disabled={disabled} aria-pressed={(value.currency || 'COIN') === currency} onClick={() => set({ currency })}>{label}</button>)}</div></fieldset>
    <fieldset><legend>정원</legend><div>{capacities.map((n) => <button type="button" key={n} disabled={disabled || n < minCapacity} aria-pressed={value.capacity === n} onClick={() => set({ capacity: n })}>{n}명</button>)}</div></fieldset>
    <fieldset><legend>라운드 수 · {estimateText(value.rounds || 0, config.secondsPerRound)}</legend><div>{config.roundOptions.map((n) => <button type="button" key={n} disabled={disabled} aria-pressed={value.rounds === n} onClick={() => set({ rounds: n })}>{n}</button>)}
      <input type="number" aria-label="라운드 수 직접 입력" min={config.minRounds} max={config.maxRounds} disabled={disabled} value={value.rounds} onChange={(event) => set({ rounds: Number(event.target.value) })} /></div></fieldset>
    <fieldset><legend>1인 베팅 ({currencyUnit(value.currency)})</legend><div>{config.stakeOptions.map((n) => <button type="button" key={n} disabled={disabled} aria-pressed={value.stake === n} onClick={() => set({ stake: n })}>{n.toLocaleString('ko-KR')}</button>)}
      <input type="number" aria-label="1인 베팅 금액 직접 입력" min={config.minStake} max={config.maxStake} step={config.stakeStep} disabled={disabled} value={value.stake} onChange={(event) => set({ stake: Number(event.target.value) })} /></div></fieldset>
  </>;
}
const StakeNote = ({ stake, currency }) => <ul className="marble-stake-note"><li>1인 베팅 {formatMoney(stake, currency)}</li><li>예치한 재화로 부동산을 구매하고 통행료를 지불합니다.</li><li>종료 후 남은 자산을 정산합니다. 수수료는 없어요.</li></ul>;

export function filterMarbleRooms(rooms, stake, rounds) {
  return rooms.filter(room => (!stake || room.stake === stake) && (!rounds || room.rounds === rounds));
}

export function MarbleLobby({ rooms, config, busy, loading, error, onCreate, onJoin }) {
  const [name, setName] = useState(''), [settings, setSettings] = useState(null);
  const [stakeFilter, setStakeFilter] = useState(0), [roundsFilter, setRoundsFilter] = useState(0), [creating, setCreating] = useState(false);
  const dialog = useRef(null), trigger = useRef(null);
  useEffect(() => { if (config && !settings) setSettings({ capacity: config.maxPlayers, rounds: config.defaultRounds, stake: config.defaultStake, currency: 'COIN' }); }, [config]);
  useEffect(() => {
    if (!creating) return;
    const element = dialog.current;
    element.showModal(); element.querySelector('input')?.focus();
    return () => element.close();
  }, [creating]);
  const close = () => { if (!busy) { dialog.current?.close(); setCreating(false); trigger.current?.focus(); } };
  const reset = () => { setStakeFilter(0); setRoundsFilter(0); };
  const visible = filterMarbleRooms(rooms, stakeFilter, roundsFilter);
  const problem = settings ? settingsError(config, settings) : '';
  return <div className="poker-friends-lobby marble-lobby">
    <section className="poker-lobby-list" aria-label="열린 방">
      <header><h3>열린 방</h3><span>{visible.length}개</span></header>
      <div className="poker-lobby-columns" aria-hidden="true"><span>방 이름</span><span>인원</span><span>1인 베팅</span><span>라운드</span><span /></div>
      <div className="poker-lobby-rooms" aria-busy={loading}>
        {loading ? <p className="poker-lobby-empty" role="status">방을 불러오는 중…</p> : visible.length ? visible.map(item => {
          const full = item.count >= item.capacity, unavailable = item.playing || full;
          const status = item.playing ? '진행 중' : full ? '가득 참' : '대기 중';
          return <article className="poker-lobby-room" key={item.id}>
            <div className="poker-lobby-room-name"><b title={item.name}>{item.name}</b><small className={unavailable ? 'unavailable' : ''}>{status}</small></div>
            <span className="poker-lobby-count">{item.count}<small> / {item.capacity}</small><i aria-hidden="true"><em style={{ width: `${Math.min(100, item.count / item.capacity * 100)}%` }} /></i></span>
            <span className="poker-lobby-chips">{item.stake.toLocaleString('ko-KR')}<small> {currencyUnit(item.currency)}</small></span>
            <span className="poker-lobby-rounds">{item.rounds}<small> 라운드</small></span>
            <button type="button" disabled={busy || unavailable} aria-label={`${item.name} ${unavailable ? status : '참가'}`} onClick={() => onJoin(item.id)}>{unavailable ? status : '참가'}</button>
          </article>;
        }) : <div className="poker-lobby-empty"><p>{rooms.length ? '조건에 맞는 방이 없어요.' : '아직 열린 방이 없어요.'}</p><small>{rooms.length ? '필터를 바꿔 다른 방을 찾아보세요.' : '방을 만들고 친구들을 초대해 보세요.'}</small>{rooms.length > 0 && <button type="button" onClick={reset}>필터 초기화</button>}</div>}
      </div>
      <footer><span>방 목록은 자동으로 갱신돼요</span><span>최대 {config?.maxPlayers || 4}명</span></footer>
    </section>
    <aside className="poker-lobby-side">
      <div><button ref={trigger} type="button" className="poker-create-trigger" disabled={busy || loading || !settings} onClick={() => setCreating(true)}>방 만들기</button><p>친구들과 새 게임을 시작해 보세요</p></div>
      <section className="poker-room-filters" aria-label="방 필터"><header><h3>방 필터</h3><button type="button" onClick={reset}>초기화</button></header>
        <fieldset><legend>1인 베팅</legend><div className="poker-filter-chips">{[0, ...(config?.stakeOptions || [])].map(value => <button key={value} type="button" aria-pressed={stakeFilter === value} onClick={() => setStakeFilter(value)}>{value ? value.toLocaleString('ko-KR') : '전체'}</button>)}</div></fieldset>
        <fieldset><legend>라운드 수</legend><div>{[0, ...(config?.roundOptions || [])].map(value => <button key={value} type="button" aria-pressed={roundsFilter === value} onClick={() => setRoundsFilter(value)}>{value || '전체'}</button>)}</div></fieldset>
        <small>필터는 방 목록에만 적용돼요</small>
      </section>
    </aside>
    {creating && settings && createPortal(<dialog ref={dialog} className="poker-create-dialog marble-create-dialog" aria-labelledby="marbleCreateTitle" onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const controls = event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled)');
        const first = controls[0], last = controls[controls.length - 1];
        if (!first) event.preventDefault();
        else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header><h2 id="marbleCreateTitle">방 만들기</h2><button type="button" disabled={busy} onClick={close} aria-label="방 만들기 닫기">×</button></header>
      <form onSubmit={event => { event.preventDefault(); if (!busy && !loading && !problem) onCreate({ name, ...settings }); }}>
        <label>방 이름<input placeholder="방 이름" maxLength={30} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <SettingsFields config={config} value={settings} onChange={setSettings} disabled={busy} />
        <small>대기실 입장 시에는 잔액이 줄지 않아요. 게임 시작 시 1인 {formatMoney(settings.stake, settings.currency)}을 맡겨요. 정산 수수료는 없어요.</small>
        {(problem || error) && <p className="marble-warning" role="alert">{problem || error}</p>}
        <footer><button type="button" disabled={busy} onClick={close}>취소</button><button className="primary" disabled={busy || loading || !!problem}>{busy ? '만드는 중…' : '방 만들기'}</button></footer>
      </form>
    </dialog>, document.body)}
  </div>;
}

// 좌석에 선 주민들 (한 캔버스에 정원만큼 자리)
function SeatAvatars({ seats, capacity }) {
  const host = useRef(null);
  const key = seats.map((seat) => seat.id).join(',');
  useEffect(() => {
    const el = host.current; if (!el) return undefined;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    const w = el.clientWidth || 640, h = 150; renderer.setSize(w, h, false); renderer.domElement.style.cssText = 'display:block;width:100%;height:150px'; el.append(renderer.domElement);
    const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#fff7e8', '#bf785b', 1.9)); scene.add(new THREE.AmbientLight('#ffffff', 0.75));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(3, 5, 4); scene.add(sun);
    // 세로 1.9(발밑 -0.1 ~ 머리 위 1.8)에 맞추고, 가로는 좌석 카드 칸과 같은 간격으로 세운다
    const width = 1.9 * w / h, camera = new THREE.OrthographicCamera(-width / 2, width / 2, 1.8, -0.1, 0.1, 20);
    camera.position.set(0, 0, 6); camera.lookAt(0, 0, 0);
    const avatars = seats.map((seat, n) => { const a = new Avatar(seat.look || npcLook({ shirt: PLAYER_COLORS[n] }), { height: 1.5 }); a.root.position.x = (n - (capacity - 1) / 2) * (width / capacity); scene.add(a.root); return a; });
    let frame, alive = true, until = performance.now() + 4000; // 옷 텍스처가 늦게 붙는 동안만 다시 그림
    const draw = () => { if (!alive) return; renderOffWorld(renderer, scene, camera); if (performance.now() < until) frame = requestAnimationFrame(draw); };
    draw();
    return () => { alive = false; cancelAnimationFrame(frame); avatars.forEach((a) => a.dispose()); renderer.dispose(); renderer.domElement.remove(); };
  }, [key, capacity]);
  return <div className="marble-seat-avatars" ref={host} aria-hidden="true" />;
}

export function MarbleWaiting({ room, busy, act, onLeave }) {
  const mine = room.seats.find((seat) => seat.id === room.you), host = room.host === room.you;
  const [draft, setDraft] = useState(null);
  useEffect(() => { setDraft(null); }, [room.settingsVersion]);
  const applied = { capacity: room.capacity, rounds: room.rounds, stake: room.stake, currency: room.currency || 'COIN' }, settings = draft || applied;
  const problem = settingsError(room.config, settings), changed = !!draft && JSON.stringify(draft) !== JSON.stringify(applied);
  const won = (n) => formatMoney(n, room.currency);
  const balance = roomBalance(room), short = balance != null && balance < room.stake;
  const others = room.seats.filter((seat) => !seat.host), allReady = others.length > 0 && others.every((seat) => seat.ready);
  const v = room.settingsVersion;
  return <div className="marble-waiting">
    <div className="poker-table-heading"><b title={room.name}>{room.name}</b><span>{room.rounds}라운드 · {estimateText(room.rounds, room.config.secondsPerRound)} · 1인 베팅 {won(room.stake)}</span><span>{room.seats.length} / {room.capacity}명</span></div>
    <SeatAvatars seats={room.seats} capacity={room.capacity} />
    <ol className="marble-seats" style={{ '--seats': room.capacity }}>{Array.from({ length: room.capacity }, (_, n) => {
      const seat = room.seats[n];
      if (!seat) return <li key={n} className="marble-seat empty">빈자리</li>;
      return <li key={seat.id} className={`marble-seat${seat.ready || seat.host ? ' ready' : ''}`} style={{ '--seat': PLAYER_COLORS[n] }}>
        <b title={seat.name}><i aria-hidden="true">{n + 1}</i>{seat.name}{seat.id === room.you ? ' (나)' : ''}</b>
        <span>{seat.host && <em>방장</em>}{!seat.present ? '자리 비움' : seat.host ? '시작 대기' : seat.ready ? '준비 완료' : '준비 중'}</span></li>;
    })}</ol>
    <div className="marble-waiting-body">
      <section className="marble-settings"><h3>방 설정{host ? '' : ' (방장만 변경)'}</h3>
        <SettingsFields config={room.config} value={settings} onChange={setDraft} disabled={busy || !host} minCapacity={room.seats.length} />
        {host && changed && <><p className="marble-warning">{problem || '설정을 바꾸면 모두의 준비가 풀려요.'}</p>
          <button type="button" disabled={busy || !!problem} onClick={() => act({ kind: 'settings', ...draft })}>설정 적용</button></>}
      </section>
      <section className="marble-start"><StakeNote stake={room.stake} currency={room.currency} />
        {short && <p className="marble-warning" role="alert">{currencyUnit(room.currency)}이 부족해요. 보유 {won(balance)} · 필요 {won(room.stake)}</p>}
        {room.phase === 'finished' && <p>다시 하려면 다시 준비해 주세요. 새 경기를 시작할 때 베팅액을 새로 맡겨요.</p>}
        {host ? <><button type="button" className="primary" disabled={busy || changed || short || room.seats.length < room.config.minPlayers || !allReady} onClick={() => act({ kind: 'start', settingsVersion: v })}>{won(room.stake)} 맡기고 시작</button>
          <p>{room.seats.length < room.config.minPlayers ? '두 명 이상 모이면 시작할 수 있어요.' : allReady ? '모두 준비됐어요.' : '모두 준비하면 시작할 수 있어요.'}</p></>
          : <><button type="button" className="primary" disabled={busy || (short && !mine?.ready)} aria-pressed={!!mine?.ready} onClick={() => act({ kind: 'ready', settingsVersion: v, on: !mine?.ready })}>{mine?.ready ? '준비 취소' : '준비'}</button>
            <p>{mine?.ready ? '방장이 시작할 때까지 기다려 주세요.' : '준비하면 방장이 시작할 수 있어요.'}</p></>}
      </section>
    </div>
    <footer className="poker-friends-footer"><span>방장이 나가면 먼저 들어온 사람이 방장이 돼요</span><button disabled={busy} onClick={onLeave}>방 나가기</button></footer>
  </div>;
}
