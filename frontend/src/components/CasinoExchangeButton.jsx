import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import CasinoExchange from './CasinoExchange.jsx';
import '../styles/casino-quick-exchange.css';

export default function CasinoExchangeButton({ engine, onExchanged, disabled = false, renderTrigger }) {
  const { t } = useI18n();
  const player = useUi(state => state.player);
  const [open, setOpen] = useState(false), [exchanging, setExchanging] = useState(false);
  const exchangeBusy = useRef(false);
  const dialog = useRef(null), trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [open]);
  const close = () => { if (exchangeBusy.current) return; dialog.current?.close(); setOpen(false); trigger.current?.focus(); };
  return <>{renderTrigger ? renderTrigger({ trigger, disabled, open: () => setOpen(true) }) : <button ref={trigger} type="button" className="casino-quick-exchange-trigger" disabled={disabled} onClick={() => setOpen(true)}>{t('casinoFriendsExchangeAction')}</button>}
    {open && createPortal(<dialog ref={dialog} className="casino-quick-exchange casino-enamel-ui" onKeyDown={event => { event.stopPropagation(); if(event.key === 'Escape'){event.preventDefault();close();} }} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header><h2>{t('casinoFriendsExchange')}</h2><button type="button" onClick={close} disabled={exchanging} aria-label={t('casinoFriendsCloseExchange')}>×</button></header>
      <p>{t('casinoFriendsExchangeHint')}</p>
      {player?.id ? <CasinoExchange engine={engine} player={player} onExchanged={onExchanged} onBusyChange={value => { exchangeBusy.current = value; setExchanging(value); }} /> : <p role="alert">{t('casinoFriendsPlayerMissing')}</p>}
    </dialog>, document.body)}
  </>;
}
