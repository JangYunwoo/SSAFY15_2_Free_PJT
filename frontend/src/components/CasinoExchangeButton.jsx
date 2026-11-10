import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUi } from '../game/ui.js';
import CasinoExchange from './CasinoExchange.jsx';
import '../styles/casino-quick-exchange.css';

export default function CasinoExchangeButton({ engine, onExchanged, disabled = false }) {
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
  return <><button ref={trigger} type="button" className="casino-quick-exchange-trigger" disabled={disabled} onClick={() => setOpen(true)}>⇄ 칩 교환</button>
    {open && createPortal(<dialog ref={dialog} className="casino-quick-exchange casino-enamel-ui" onKeyDown={event => { event.stopPropagation(); if(event.key === 'Escape'){event.preventDefault();close();} }} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <header><h2>칩 교환</h2><button type="button" onClick={close} disabled={exchanging} aria-label="칩 교환 닫기">×</button></header>
      <p>예치한 테이블 칩은 교환 잔액에 포함되지 않아요. 게임과 차례는 계속 진행돼요.</p>
      {player?.id ? <CasinoExchange engine={engine} player={player} onExchanged={onExchanged} onBusyChange={value => { exchangeBusy.current = value; setExchanging(value); }} /> : <p role="alert">로그인한 주민 정보를 확인해 주세요.</p>}
    </dialog>, document.body)}
  </>;
}
