// Browsing a menu blocks direct character input, but not an existing automatic route.
// Losing window focus also blocks only direct input: an automatic route keeps going while the player looks at another window.
const BROWSING = ['mapBig','bag','questLog','npcBook','phone','garage','propertyPanel','homeInvite','guestbook','npcLook','chatOpen','photo'];
export function navigationControls(state, {focused=true,dialog=false,subway=false,cab=false,tour=false,seaFishing=false} = {}) {
  const blocked = dialog || subway || cab || tour || seaFishing || state.tutorialDialogOpen || state.exitConfirm || state.authExpired || state.shop || state.casino;
  const browsing = BROWSING.some(key=>!!state[key]);
  return {manual:focused&&!blocked&&!browsing,automatic:!blocked};
}
export function stopAutoOnEscape(code, automatic, controls) {
  return code==='Escape' && !!automatic && controls.manual;
}
// Repeated close/cleanup notifications from React must not reset travel or input.
export function setTutorialInputBlock(open, {get,clearInput,set}) {
  const next=!!open;
  if(next===!!get().tutorialDialogOpen)return;
  if(next)clearInput();
  set({tutorialDialogOpen:next});
}
