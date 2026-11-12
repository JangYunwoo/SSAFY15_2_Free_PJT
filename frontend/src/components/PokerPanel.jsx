import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import PokerTableView from './PokerTableView.jsx';
import { useI18n } from '../i18n.js';
import { casinoErrorText } from './casinoSafety.js';
import { newKey } from '../api/v1.js';
import '../styles/poker.css';

import { leaveCardroom } from './cardroom/motion.js';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';
import '../styles/poker-friends.css';
import '../styles/poker-lobby.css';

export default function PokerPanel({ engine, onBackToGames }) {
  const [rounds, setRounds] = useState(3), [buyIn, setBuyIn] = useState(200), [currency, setCurrency] = useState('COIN');
  const { t } = useI18n();
  const [room, setRoom] = useState(null), [rooms, setRooms] = useState([]);
  const [name, setName] = useState(''), [amount, setAmount] = useState('4');
  const [multiplier, setMultiplier] = useState(null);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const flight = useRef(false), pollFlight = useRef(false), active = useRef(true), current = useRef(null), generation = useRef(0), pollError = useRef(false);
  const accept = (value) => {
    if (!active.current) return;
    if (value && current.current?.id === value.id && value.revision < current.current.revision) return;
    current.current = value; setRoom(value);
  };
  useEffect(() => {
    active.current = true;
    const windowId = newKey();
    const refresh = async () => {
      if (flight.current || pollFlight.current) return;
      pollFlight.current = true; const owner = generation.current;
      try {
        const value = current.current ? await pokerApi.state(current.current.id, windowId) : await pokerApi.me(windowId);
        if (!active.current || owner !== generation.current) return;
        accept(value);
        if (!value) { const list = await pokerApi.rooms(); if (active.current && owner === generation.current) setRooms(list.items); }
        if (active.current && owner === generation.current && pollError.current) { pollError.current = false; setError(''); }
      } catch (e) {
        if (active.current && owner === generation.current) { pollError.current = true; setError(casinoErrorText(e, t)); if (e.status === 404 || e.code === 'POKER_INVALID_ACTION') accept(null); }
      } finally { pollFlight.current = false; if (active.current) setLoading(false); }
    };
    refresh(); const timer = setInterval(refresh, 750);
    return () => { active.current = false; clearInterval(timer); if (current.current) void pokerApi.closeWindow(current.current.id, windowId).catch(() => {}); };
  }, []);
  useEffect(() => { if (room?.actions) setAmount(String(Math.min(room.actions.min, room.actions.max))); }, [room?.revision, room?.id]);
  useEffect(() => { setMultiplier(null); }, [room?.id]);
  const selectedAmount = multiplier === null ? amount : String((room?.actions?.minimumBet ?? 0) * multiplier);
  const perform = async (work, leave = false) => {
    if (flight.current) return;
    flight.current = true; generation.current++; pollError.current = false; setBusy(true); setError('');
    try { const value = await work(); accept(leave ? null : value); return true; }
    catch (e) {
      if (active.current) setError(casinoErrorText(e, t));
      // A lost action response is reconciled from server state, never replayed as a new bet.
      if (current.current) { try { accept(await pokerApi.state(current.current.id)); } catch { /* next poll retries */ } }
      return false;
    } finally { flight.current = false; if (active.current) setBusy(false); }
  };
  const backToGames = () => room ? perform(() => leaveCardroom(async () => { await pokerApi.leave(room.id); accept(null); }, onBackToGames), true) : onBackToGames?.();
  return <PokerTableView {...{ room, rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, currency, setCurrency, amount: selectedAmount, setAmount: value => { setMultiplier(null); setAmount(value); }, multiplier, setMultiplier, busy, loading, error, perform, act: kind => perform(() => pokerApi.action(room.id, room.revision, kind, kind === 'raise' ? Number(selectedAmount) : undefined)), accept: value => { if(current.current?.id === value?.id) accept(value); }, engine, onBackToGames, backToGames }} />;
}
