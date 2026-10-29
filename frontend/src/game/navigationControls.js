// Browsing a menu blocks direct character input, but not an existing automatic route.
const BROWSING = ['ranking','mapBig','bag','questLog','npcBook','phone','garage','propertyPanel','homeInvite','guestbook','npcLook','chatOpen','photo'];
export function navigationControls(state, {focused=true,dialog=false,subway=false,cab=false,tour=false,seaFishing=false} = {}) {
  const blocked = !focused || dialog || subway || cab || tour || seaFishing || state.tutorialDialogOpen || state.exitConfirm || state.authExpired || state.shop || state.casino;
  const browsing = BROWSING.some(key=>!!state[key]);
  return {manual:!blocked&&!browsing,automatic:!blocked};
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
