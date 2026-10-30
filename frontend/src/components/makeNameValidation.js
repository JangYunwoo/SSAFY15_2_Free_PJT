export function canContinueFromName({ name, account, nicknameLocked, checkedName, checking }) {
  const candidate = name.trim();
  if (!candidate || candidate.length > 8 || checking) return false;
  return !account || nicknameLocked || checkedName === candidate;
}
