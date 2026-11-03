export function capturePasswordResetToken(win = window) {
  const url = new URL(win.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const token = fragment.get('resetToken') || url.searchParams.get('resetToken');
  const inQuery = url.searchParams.has('resetToken');
  const inFragment = fragment.has('resetToken');
  if (inQuery || inFragment) {
    url.searchParams.delete('resetToken');
    if (inFragment) {
      fragment.delete('resetToken');
      url.hash = fragment.toString();
    }
    win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash);
  }
  return token;
}
