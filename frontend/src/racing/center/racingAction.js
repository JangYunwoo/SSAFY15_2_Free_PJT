/** Preserve values containing colons, such as look:asset:<UUID>. */
export function parseRacingAction(dataAct) {
  const separator = dataAct.indexOf(':');
  return separator < 0
    ? [dataAct, undefined]
    : [dataAct.slice(0, separator), dataAct.slice(separator + 1)];
}
