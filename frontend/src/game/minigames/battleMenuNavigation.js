import {battleUiIcon} from './battleUiIcons.js';

export function leaveBattleToWorld(game, navigate=url=>location.assign(url)) {
  if(game.ctx?.returnToWorld)return game.ctx.returnToWorld();
  navigate('/?returnFrom=battle');
}

export async function resumeBattleWorld(engine, url, history) {
  if(url.searchParams.get('returnFrom')!=='battle')return false;
  url.searchParams.delete('returnFrom');history.replaceState(null,'',url);
  if(!engine.saved())return false;
  await engine.continueGame();return true;
}

export function battleMenuNavigation(game, current, beforeNavigate=()=>true) {
  const nav=document.createElement('nav');nav.className='battle-menu-navigation';nav.setAttribute('aria-label','게임 화면');
  const destinations=[['play','플레이','play',()=>game.openMultiplayer()],['catalog','무기','workshop',()=>game.openWeaponCatalog()],['practice','연습','practice',()=>game.paintWorkshop('practice')],['history','경기 기록','history',()=>game.showHistory()]];
  for(const [id,label,icon,action] of destinations){
    const control=document.createElement('button');control.type='button';control.className='btn battle-ui-button battle-ui-choice';control.dataset.workshopFocus='nav-'+id;control.append(battleUiIcon(icon),document.createTextNode(label));control.onclick=()=>{if(beforeNavigate(id)!==false){game.catalogDispose?.();action();}};
    if(id===current)control.setAttribute('aria-current','page');nav.append(control);
  }
  return nav;
}
