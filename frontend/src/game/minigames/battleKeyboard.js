/** The active battle owns its keys before island shortcuts or browser focus navigation. */
export function handleBattleKeyDown(game,event,keys) {
  if(game.fpsFrame)return;
  const target=event.target;
  if(event.defaultPrevented||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName)||target?.isContentEditable||target?.closest?.('dialog'))return;
  if(event.code==='Escape') {
    event.preventDefault();keys.clear();if(!event.repeat)game.handleEscape();return;
  }
  if(event.code==='Tab') {
    if(game.firstPerson&&!game.localMenu){event.preventDefault();keys.clear();game.pauseFirstPerson();}return;
  }
  if(target?.closest?.('button,a,summary')||game.localMenu||!game.firstPerson)return;
  if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code))event.preventDefault();
  // A held key cannot restart movement or trigger toggles after a menu/focus transition.
  if(event.repeat||keys.has(event.code))return;
  keys.add(event.code);game.keyDown(event.code);
}
