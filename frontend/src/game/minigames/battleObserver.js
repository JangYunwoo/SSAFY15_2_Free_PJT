export function battleObserverSubject(room,me,fallbackLook={}){
  const subject=room?.players?.find(player=>player.id===room.observer)||me;
  const look=subject?.look||(subject?.id===me?.id?fallbackLook:{});
  return {subject,look,key:`${subject?.id||''}:${JSON.stringify(look)}`};
}
