import { i18n, useI18n } from '../i18n.js';
import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { pokerSeatView } from '../game/pokerSeatView.js';
import { BoardSlots, CardroomHand, ChipTransfer } from './cardroom/LiveCards.jsx';
import { cardroomSeats } from './cardroom/motion.js';
import CasinoExchangeButton from './CasinoExchangeButton.jsx';
import SpecularButton from './SpecularButton.jsx';
import { useUi } from '../game/ui.js';
import PokerRoomChat from './PokerRoomChat.jsx';
import PokerLobby from './PokerLobby.jsx';
import PokerWinner from './PokerWinner.jsx';
import PokerSettingsDialog from './PokerSettingsDialog.jsx';
import { POKER_RANK_EXAMPLES, pokerRankCardsText } from '../game/pokerRankExamples.js';

export default function PokerTableView({ room, rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, currency, setCurrency, amount, setAmount, multiplier, setMultiplier, busy, loading, error, perform, act, accept, engine, onBackToGames, backToGames }) {
  useI18n();
  const chipBalance = useUi(state => state.casinoChips);
  const chipText = chipBalance == null ? '—' : chipBalance.toLocaleString();
  const STREETS = { preflop: i18n.t('casinoFriendsPreflop'), flop: i18n.t('casinoFriendsFlop'), turn: i18n.t('casinoFriendsTurn'), river: i18n.t('casinoFriendsRiver') };
  const [help, setHelp] = useState(false), [settingsOpen, setSettingsOpen] = useState(false), helpButton = useRef(null), panel = useRef(null);
  useEffect(() => {
    const target = room ? panel.current?.querySelector('.poker-actions .primary:not(:disabled),.poker-next-actions .primary:not(:disabled)') || panel.current?.querySelector('.casino-quick-exchange-trigger') : panel.current?.querySelector('.poker-create-trigger');
    target?.focus();
  }, [room?.id]);
  const mine = room?.players.find(player => player.id === room.me), hand = room?.myHand, actions = room?.actions;
  const best = new Set(hand?.complete ? hand.cards : []), roundId = `${room?.id}:${room?.hand}`;
  const awards = new Map((room?.phase === 'showdown' ? room.awards : []).map(award => [award.id, award]));
  const target = Number(amount), validRaise = Number.isSafeInteger(target) && target <= actions?.max && (target >= actions?.min || target === actions?.max);
  const funded = room?.players.filter(player => !player.left && player.chips > 0).length || 0;
  const host = room?.host === room?.me, ownResult = room?.settlements?.find(row => row.id === room.me);
  const unitFor = value => i18n.t(value === 'LOUNGE_CHIP' ? 'casinoChipUnit' : 'currencyNyang');
  const unit = unitFor(room?.currency), handUnit = unitFor(room?.handCurrency || room?.currency);
  const pendingSettingsText = room?.nextSettings && i18n.t('pokerSettingsPending', { name: room.nextSettings.name, rounds: room.nextSettings.rounds, buyIn: room.nextSettings.buyIn.toLocaleString(), unit: unitFor(room.nextSettings.currency) });
  useEffect(() => { setSettingsOpen(false); }, [room?.id, host]);
  const closeHelp = () => { setHelp(false); helpButton.current?.focus(); };
  const onKeyDown = event => {
    if (help && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHelp(); }
    if (event.key === 'Tab') {
      const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled),input:not(:disabled),summary,[tabindex="0"]')].filter(el => el.getClientRects().length);
      const chatControls = [...document.querySelectorAll('#chatBox button:not(:disabled),#chatBox input:not(:disabled),#chatBox [tabindex="0"]')].filter(el => el.getClientRects().length);
      if (!event.shiftKey && document.activeElement === controls.at(-1) && chatControls.length) { event.preventDefault(); chatControls[0].focus(); return; }
      if (event.shiftKey && document.activeElement === controls[0] && chatControls.length) { event.preventDefault(); chatControls.at(-1).focus(); return; }
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    }
  };
  return <><div id="casinoScrim" aria-hidden="true" /><section ref={panel} className="poker-panel casino-enamel-ui cardroom-panel poker-friends" data-spectating={room?.spectating || undefined} role="dialog" aria-modal="false" aria-label={i18n.t('casinoFriendsAria')} onKeyDown={onKeyDown}>
    <header className="poker-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>{i18n.t('casinoFriendsTitle')}</h2></div><div className="poker-header-buttons"><CasinoExchangeButton engine={engine} renderTrigger={({ trigger, disabled, open }) => <SpecularButton buttonRef={trigger} disabled={disabled} onClick={open} className="poker-chip-wallet casino-quick-exchange-trigger" aria-label={`${i18n.t('casinoFriendsExchangeAction')} · ${i18n.t('casinoChips')} ${chipText}`} radius={4} lineColor="#f0d28e" baseColor="#77643d" textColor="#ead8ad" tintOpacity={0}><img src="/assets/casino-chip-red-45deg.png" alt="" /><span><small>{i18n.t('casinoChips')}</small><strong>{chipText}</strong></span></SpecularButton>} />{room && host && <button type="button" className="poker-settings-trigger" aria-label={i18n.t('pokerSettingsTitle')} disabled={busy} onClick={() => setSettingsOpen(true)}>⚙</button>}<button ref={helpButton} type="button" aria-expanded={help} onClick={() => setHelp(value => !value)}>{i18n.t('casinoFriendsHelp')}</button>{onBackToGames && <button type="button" disabled={busy} onClick={backToGames}>{i18n.t('casinoFriendsGames')}</button>}<button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label={i18n.t('casinoFriendsClose')}>×</button></div></header>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <PokerLobby {...{ rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, currency, setCurrency, busy, loading, error, perform }} /> : <>
      <div className="poker-table-heading"><b title={room.name}>{room.name}</b><span>{room.setComplete ? room.settlementPending ? i18n.t('casinoFriendsSaving') : i18n.t('pokerSettingsNextSet', { rounds: room.rounds, buyIn: (room.buyIn || 100).toLocaleString(), unit }) : <><strong>{room.roundInSet || 0} / {room.rounds || 3}</strong>{i18n.t('casinoFriendsRoundEntry')}{room.buyIn || 100}{unit}</>}</span><span>{i18n.t('casinoFriendsWallet')}{Number((room.currency === 'LOUNGE_CHIP' ? room.chipBalance : room.coinBalance) || 0).toLocaleString()}{unit}</span></div>
      {pendingSettingsText && <p className="poker-settings-pending" role="status" title={pendingSettingsText}>{pendingSettingsText}</p>}
      {settingsOpen && host && <PokerSettingsDialog room={room} busy={busy} error={error} onClose={() => setSettingsOpen(false)} onSave={settings => perform(() => pokerApi.settings(room.id, settings)).then(saved => { if (saved) setSettingsOpen(false); })} />}
      {room.setComplete && <details className="poker-set-summary"><summary>{i18n.t('casinoFriendsSetEnded')}{ownResult ? i18n.t('casinoFriendsNetAfter', { v0: Number(ownResult.payout - ownResult.buyIn).toLocaleString(), unit: unitFor(ownResult.currency || room.handCurrency || room.currency) }) : i18n.t('casinoFriendsSettlement')}{room.settlementPending ? i18n.t('casinoFriendsSettling') : ''}</summary><div>{room.settlements?.map(row => <p key={row.id}><b>{row.name}</b><span>{i18n.t('casinoFriendsNet')}{row.profit}{i18n.t('casinoFriendsFeeSuffix')}{row.fee}{i18n.t('casinoFriendsRefundSuffix')}{row.payout}{unitFor(row.currency || room.handCurrency || room.currency)}</span></p>)}</div></details>}
      <div className="poker-game-layout">
        <div className="cardroom-arena poker-friends-arena">
          <div className="poker-felt"><div className="poker-pot"><span className="cardroom-chip-amount">{(room.handCurrency || room.currency) === 'LOUNGE_CHIP' ? <img src="/assets/casino-chip-red-45deg.png" alt="" /> : <i className="coin poker-pot-coin" aria-hidden="true" />}<span><small>{i18n.t('casinoFriendsPot')}</small><strong>{Number(room.pot ?? 0).toLocaleString()}<small> {handUnit}</small></strong></span></span></div><BoardSlots simple cards={room.board} roundId={roundId} bestCards={best} /><span className="poker-street">{room.phase === 'waiting' ? i18n.t('casinoFriendsWaitingFriends') : room.phase === 'showdown' ? i18n.t('casinoFriendsShowdown') : STREETS[room.street]}</span><span className="poker-table-mark" aria-hidden="true">TEXAS HOLD’EM</span></div>
          {cardroomSeats(room.players, room.me).filter(({ position }) => room.spectating || position !== 0).map(({ player, position }) => {
            if (!player || player.left) return <div className="poker-empty-seat" data-seat={position} key={position}>{i18n.t('casinoFriendsEmptySeat')}</div>;
            const seat = pokerSeatView(player, room), award = awards.get(player.id);
            return <section key={player.id} data-seat={position} className={`poker-seat${player.id === room.turn ? ' acting' : ''}${award?.winner ? ' winner' : ''}${player.folded ? ' folded' : ''}`}>
              <div className="poker-seat-name"><b title={player.name}>{player.name}</b>{player.dealer && <span className="poker-dealer" title={i18n.t('casinoFriendsDealer')}>D</span>}</div><span className="poker-seat-stack">{player.chips.toLocaleString()}<small>{handUnit}</small></span>
              <CardroomHand simple className="poker-hole" cards={seat.showCards ? player.cards : []} count={player.inHand ? 2 : 0} roundId={roundId} label={i18n.t('casinoFriendsPlayerCards', { v0: player.name })} />
              <span className="poker-seat-action" title={player.showdownHand?.detail}>{award?.winner ? '♛ ' : ''}{player.showdownHand?.name || seat.label}{award?.winner && <span className="poker-seat-prize"> · +{award.prize.toLocaleString()}{handUnit}</span>}</span><ChipTransfer amount={player.bet} roundId={roundId} unit={handUnit} />
            </section>;
          })}
          <PokerWinner room={room} />
        </div>
        {room.spectating ? <section className="poker-spectator-dock" aria-label={i18n.t('casinoFriendsSpectating')}>
          <strong>{i18n.t('casinoFriendsSpectating')}</strong><p>{room.phase === 'playing' ? i18n.t('casinoFriendsSpectatorWait') : room.canTakeSeat ? i18n.t('casinoFriendsSpectatorHint') : i18n.t('casinoFriendsSpectatorUnavailable')}</p>
          <button className="primary" type="button" disabled={busy || !room.canTakeSeat} onClick={() => perform(() => pokerApi.join(room.id))}>{i18n.t('casinoFriendsJoinNext')}</button>
        </section> : <section className="poker-my-dock" aria-label={i18n.t('casinoFriendsOwnDock')}>
          <CardroomHand simple className="poker-my-cards" cards={mine?.cards || []} count={2} roundId={roundId} bestCards={best} label={i18n.t('casinoFriendsOwnCards')} />
          <div className="poker-my-info"><small>{i18n.t('casinoFriendsOwnChips')}</small><strong>{mine?.chips.toLocaleString()}<small>{handUnit}</small></strong><div className="poker-my-hand">{hand?.name || i18n.t('casinoFriendsWaitingCards')}{hand?.detail && <small>{hand.detail}</small>}</div>{awards.get(room.me)?.winner && <span className="poker-own-win">♛ +{awards.get(room.me).prize.toLocaleString()}{handUnit}</span>}</div>
          <div className="poker-my-controls">
            {room.phase === 'playing' ? <>
              <div className={`poker-turn${actions?.own ? ' own' : ''}`}><span>{actions?.own ? i18n.t('casinoFriendsMyTurn') : i18n.t('casinoFriendsPlayerTurn', { v0: room.players.find(player => player.id === room.turn)?.name || i18n.t('casinoFriendsPlayers') })}</span><span>{room.seconds}{i18n.t('casinoFriendsSeconds')}</span></div>
              <div className="poker-time-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, room.seconds / 30 * 100))}%` }} /></div>
              <div className="poker-actions"><button className="fold" disabled={busy || !actions?.own} onClick={() => act('fold')}>{i18n.t('casinoFriendsFold')}</button><button className="primary" disabled={busy || !actions?.own} onClick={() => act(actions.check ? 'check' : 'call')}>{actions?.check ? i18n.t('casinoFriendsCheck') : i18n.t('casinoFriendsCall', { v0: actions?.call || 0, unit: handUnit })}</button><button disabled={busy || !actions?.canRaise || !validRaise} onClick={() => act('raise')}>{i18n.t('casinoFriendsRaise')}</button><button disabled={busy || !actions?.allin} onClick={() => act('allin')}>{i18n.t('casinoFriendsAllIn')}</button></div>
              <div className="poker-raise-control"><label>{i18n.t('casinoFriendsTotalBet')}<input type="number" aria-label={i18n.t('casinoFriendsRaiseTotal')} value={amount} min={Math.min(actions?.min || 0, actions?.max || 0)} max={actions?.max} disabled={busy || !actions?.canRaise} onChange={event => setAmount(event.target.value)} /></label>{[1, 2, 5, 10].map(value => { const total = actions?.minimumBet * value; return <button type="button" key={value} aria-pressed={multiplier === value} disabled={busy || !actions?.canRaise || !Number.isSafeInteger(total) || total > actions.max || total < actions.min && total !== actions.max} onClick={() => setMultiplier(value)}>×{value}<small>{total?.toLocaleString()} {handUnit}</small></button>; })}<span>{actions?.min}–{actions?.max}{handUnit}</span></div>
            </> : <div className="poker-next-actions"><p>{room.settlementPending ? i18n.t('casinoFriendsSaving') : room.setComplete ? i18n.t('casinoFriendsPrepareSet') : mine?.chips === 0 ? i18n.t('casinoFriendsWaitSet') : host ? room.hand ? i18n.t('casinoFriendsHandEnded') : i18n.t('casinoFriendsReadyFriends') : i18n.t('casinoFriendsWaitHost')}</p>{host && <button className="primary" disabled={busy || room.settlementPending || !room.setComplete && funded < 2} onClick={() => act('start')}>{room.setComplete ? i18n.t('casinoFriendsNewSet', { v0: room.buyIn, unit }) : room.hand ? i18n.t('casinoFriendsNextHand') : i18n.t('casinoFriendsStart')}</button>}</div>}
          </div>
        </section>}
        <PokerRoomChat room={room} onState={accept} />
      </div>
      <footer className="poker-friends-footer"><span>{i18n.t('casinoFriendsFeeNote')}</span><button disabled={busy} onClick={() => perform(() => pokerApi.leave(room.id), true)}>{i18n.t('casinoFriendsLeave')}</button></footer>
    </>}
    {help && <aside className="poker-help-drawer"><header><h3>{i18n.t('casinoFriendsHowTo')}</h3><button autoFocus onClick={closeHelp} aria-label={i18n.t('casinoFriendsCloseHelp')}>×</button></header><div className="poker-help-body"><p>{i18n.t('casinoFriendsGoal')}</p><p>{i18n.t('casinoFriendsHelpCheck')}<br />{i18n.t('casinoFriendsHelpCall')}<br />{i18n.t('casinoFriendsHelpRaise')}<br />{i18n.t('casinoFriendsHelpFold')}<br />{i18n.t('casinoFriendsHelpAllIn')}</p><h4>{i18n.t('pokerRankingTitle')}</h4><ol className="poker-rank-list">{POKER_RANK_EXAMPLES.map(({ key, cards }) => <li key={key}><span className="poker-rank-name">{i18n.t(key)}</span><span className="poker-rank-cards" role="img" aria-label={i18n.t('pokerRankExampleAria', { cards: pokerRankCardsText(cards) })}>{cards.map((card, index) => <span key={index} className={`poker-rank-card${card.red ? ' red' : ''}${card.made ? '' : ' kicker'}`} aria-hidden="true">{card.rank}<small>{card.suit}</small></span>)}</span></li>)}</ol><p>{i18n.t('pokerRankKickerNote')}</p><p>{i18n.t('casinoFriendsSetRules', { unit })}</p><p>{i18n.t('casinoFriendsTimeoutRules')}</p></div></aside>}
  </section></>;
}
