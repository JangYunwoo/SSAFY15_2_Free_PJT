import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pokerApi } from '../api/pokerApi.js';
import { useI18n } from '../i18n.js';

export function filterPokerRooms(rooms, chips, rounds) {
  return rooms.filter(room => (!chips || (room.buyIn || 100) === chips) && (!rounds || (room.rounds || 3) === rounds));
}

export default function PokerLobby({ rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, currency = 'COIN', setCurrency, busy, loading, error, perform }) {
  const { t } = useI18n();
  const [chipsFilter, setChipsFilter] = useState(0), [roundsFilter, setRoundsFilter] = useState(0), [creating, setCreating] = useState(false);
  const dialog = useRef(null), trigger = useRef(null);
  useEffect(() => {
    if (!creating) return;
    const element = dialog.current;
    element.showModal(); element.querySelector('input')?.focus();
    return () => element.close();
  }, [creating]);
  const close = () => { if (!busy) { dialog.current?.close(); setCreating(false); trigger.current?.focus(); } };
  const reset = () => { setChipsFilter(0); setRoundsFilter(0); };
  const visible = filterPokerRooms(rooms, chipsFilter, roundsFilter);
  return <div className="poker-friends-lobby">
    <section className="poker-lobby-list" aria-label={t('casinoFriendsRooms')}>
      <header><h3>{t('casinoFriendsRooms')}</h3><span>{visible.length}{t('casinoFriendsCount')}</span></header>
      <div className="poker-lobby-columns" aria-hidden="true"><span>{t('casinoFriendsRoomName')}</span><span>{t('casinoFriendsPlayers')}</span><span>{t('casinoFriendsBuyIn')}</span><span>{t('casinoFriendsRounds')}</span><span /></div>
      <div className="poker-lobby-rooms" aria-busy={loading}>
        {loading ? <p className="poker-lobby-empty" role="status">{t('pokerLoadingTables')}</p> : visible.length ? visible.map(item => {
          const full = item.count >= (item.capacity || 6), playing = item.canJoin === false || item.phase === 'playing';
          const status = full ? t('casinoFriendsFullStatus') : playing ? t('casinoFriendsSetPlaying') : t('casinoFriendsWaiting');
          return <article className="poker-lobby-room" key={item.id}>
            <div className="poker-lobby-room-name"><b title={item.name}>{item.name}</b><small className={full || playing ? 'unavailable' : ''}>{status}</small></div>
            <span className="poker-lobby-count">{item.count}<small> / {item.capacity || 6}</small><i aria-hidden="true"><em style={{ width: `${Math.min(100, item.count / (item.capacity || 6) * 100)}%` }} /></i></span>
            <span className="poker-lobby-chips">{(item.buyIn || 100).toLocaleString()}<small> {t(item.currency === 'LOUNGE_CHIP' ? 'casinoChipUnit' : 'currencyNyang')}</small></span>
            <span className="poker-lobby-rounds">{item.rounds || 3}<small> {t('casinoFriendsRounds')}</small></span>
            <button type="button" disabled={busy} aria-label={`${item.name} ${full || playing ? t('casinoFriendsSpectate') : t('casinoFriendsJoin')}`} onClick={() => perform(() => full || playing ? pokerApi.spectate(item.id) : pokerApi.join(item.id))}>{full || playing ? t('casinoFriendsSpectate') : t('casinoFriendsJoin')}</button>
          </article>;
        }) : <div className="poker-lobby-empty"><p>{rooms.length ? t('casinoFriendsNoMatch') : t('casinoFriendsNoRooms')}</p><small>{rooms.length ? t('casinoFriendsChangeFilters') : t('casinoFriendsInvite')}</small>{rooms.length > 0 && <button type="button" onClick={reset}>{t('casinoFriendsResetFilters')}</button>}</div>}
      </div>
      <footer><span>{t('casinoFriendsAutoRefresh')}</span><span>{t('casinoFriendsMaxPlayers')}</span></footer>
    </section>
    <aside className="poker-lobby-side">
      <div><button ref={trigger} type="button" className="poker-create-trigger" disabled={busy || loading} onClick={() => setCreating(true)}>{t('casinoFriendsCreateAction')}</button><p>{t('casinoFriendsStartTable')}</p></div>
      <section className="poker-room-filters" aria-label={t('casinoFriendsFilters')}><header><h3>{t('casinoFriendsFilters')}</h3><button type="button" onClick={reset}>{t('casinoFriendsReset')}</button></header>
        <fieldset><legend>{t('casinoFriendsBuyIn')}</legend><div className="poker-filter-chips">{[0, 100, 200, 500, 1000].map(value => <button key={value} type="button" aria-pressed={chipsFilter === value} onClick={() => setChipsFilter(value)}>{value ? value.toLocaleString() : t('casinoFriendsAll')}</button>)}</div></fieldset>
        <fieldset><legend>{t('casinoFriendsRoundCount')}</legend><div>{[0, 1, 3, 5].map(value => <button key={value} type="button" aria-pressed={roundsFilter === value} onClick={() => setRoundsFilter(value)}>{value || t('casinoFriendsAll')}</button>)}</div></fieldset>
        <small>{t('casinoFriendsFilterHint')}</small>
      </section>
    </aside>
    {creating && createPortal(<dialog ref={dialog} className="poker-create-dialog" aria-labelledby="pokerCreateTitle" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); close(); } }} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header><h2 id="pokerCreateTitle">{t('casinoFriendsCreate')}</h2><button type="button" disabled={busy} onClick={close} aria-label={t('casinoFriendsCloseCreate')}>×</button></header>
      <form onSubmit={event => { event.preventDefault(); perform(() => pokerApi.create(name, rounds, buyIn, currency)); }}>
        <label>{t('casinoFriendsRoomName')}<input placeholder={t('casinoFriendsNameHint')} maxLength={30} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <fieldset><legend>{t('pokerCurrency')}</legend><div>{['COIN','LOUNGE_CHIP'].map(value => <button key={value} type="button" disabled={busy} aria-pressed={currency === value} onClick={() => setCurrency(value)}>{t(value === 'COIN' ? 'currencyNyang' : 'casinoChipUnit')}</button>)}</div></fieldset>
        <fieldset><legend>{t('casinoFriendsBuyIn')}</legend><div>{[100, 200, 500, 1000].map(value => <button key={value} type="button" disabled={busy} aria-pressed={buyIn === value} onClick={() => setBuyIn(value)}>{value.toLocaleString()}</button>)}</div></fieldset>
        <fieldset><legend>{t('casinoFriendsRoundCount')}</legend><div>{[1, 3, 5].map(value => <button key={value} type="button" disabled={busy} aria-pressed={rounds === value} onClick={() => setRounds(value)}>{value} {t('casinoFriendsRounds')}</button>)}</div></fieldset>
        <small>{t('casinoFriendsDepositHint')}</small>
        {error && <p className="poker-error" role="alert">{error}</p>}
        <footer><button type="button" disabled={busy} onClick={close}>{t('casinoFriendsCancel')}</button><button className="primary" disabled={busy || loading}>{busy ? t('casinoFriendsCreating') : t('casinoFriendsCreateFor', { v0: buyIn.toLocaleString(), unit: t(currency === 'COIN' ? 'currencyNyang' : 'casinoChipUnit') })}</button></footer>
      </form>
    </dialog>, document.body)}
  </div>;
}
