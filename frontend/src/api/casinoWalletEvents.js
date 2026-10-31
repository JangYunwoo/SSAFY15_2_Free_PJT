const listeners = new Set();

export function onCasinoWalletChanged(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function observeCasinoWallet(request) {
  const value = await request;
  for (const listener of listeners) listener();
  return value;
}
