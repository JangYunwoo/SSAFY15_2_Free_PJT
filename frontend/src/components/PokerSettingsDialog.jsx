import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.js';

export default function PokerSettingsDialog({ room, busy, error, onClose, onSave }) {
  const { t } = useI18n(), initial = room.nextSettings || room;
  const [name, setName] = useState(initial.name), [rounds, setRounds] = useState(initial.rounds), [buyIn, setBuyIn] = useState(initial.buyIn);
  const [currency, setCurrency] = useState(initial.currency || 'COIN');
  const dialog = useRef(null);
  useEffect(() => { const element = dialog.current, previous = document.activeElement; element.showModal(); element.querySelector('input')?.focus(); return () => { element.close(); previous?.focus(); }; }, []);
  return createPortal(<dialog ref={dialog} className="poker-create-dialog" aria-labelledby="pokerSettingsTitle" onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <header><h2 id="pokerSettingsTitle">{t('pokerSettingsTitle')}</h2><button type="button" disabled={busy} onClick={onClose} aria-label={t('close')}>×</button></header>
    <form onSubmit={event => { event.preventDefault(); onSave({ name: name.trim(), rounds, buyIn, currency }); }}>
      <label>{t('casinoFriendsRoomName')}<input value={name} maxLength={30} required disabled={busy} onChange={event => setName(event.target.value)} /></label>
      <fieldset><legend>{t('pokerCurrency')}</legend><div>{['COIN','LOUNGE_CHIP'].map(value => <button key={value} type="button" disabled={busy} aria-pressed={currency === value} onClick={() => setCurrency(value)}>{t(value === 'COIN' ? 'currencyNyang' : 'casinoChipUnit')}</button>)}</div></fieldset>
      <fieldset><legend>{t('casinoFriendsRoundCount')}</legend><div>{[1, 3, 5].map(value => <button key={value} type="button" disabled={busy} aria-pressed={rounds === value} onClick={() => setRounds(value)}>{value}</button>)}</div></fieldset>
      <fieldset><legend>{t('casinoFriendsBuyIn')} ({t(currency === 'COIN' ? 'currencyNyang' : 'casinoChipUnit')})</legend><div>{[100, 200, 500, 1000].map(value => <button key={value} type="button" disabled={busy} aria-pressed={buyIn === value} onClick={() => setBuyIn(value)}>{value.toLocaleString()}</button>)}</div></fieldset>
      {(room.roundInSet > 0 && !room.setComplete || room.settlementPending) && <small>{t('pokerSettingsAfterSet')}</small>}{error && <p className="poker-error" role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={onClose}>{t('casinoFriendsCancel')}</button><button className="primary" disabled={busy || !name.trim()}>{t(room.roundInSet > 0 && !room.setComplete || room.settlementPending ? 'pokerSettingsSave' : 'pokerSettingsSaveNow')}</button></footer>
    </form>
  </dialog>, document.body);
}
