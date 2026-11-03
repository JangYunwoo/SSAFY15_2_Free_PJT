export const BATTLE_PLAY_PATH = '/battle-play.html';

/** Leave the island page before battle so its WebGL resources are released. */
export function enterDedicatedBattle({ remember, flush, navigate = (path) => globalThis.location.assign(path) } = {}) {
  remember?.();
  flush?.();
  navigate(BATTLE_PLAY_PATH);
}
