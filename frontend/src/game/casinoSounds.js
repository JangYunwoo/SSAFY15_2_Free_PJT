import { prefs } from './prefs.js';
import { SOUND_OFF } from './sfx.js';

const files = { dice: 'dice.wav', roulette: 'roulette.wav', card: 'card.wav' };

export function playCasinoSound(kind, enabled = true) {
  if (!enabled || prefs.get(SOUND_OFF) || !files[kind]) return () => {};
  let audio;
  try { audio = new Audio(`${(import.meta.env?.BASE_URL ?? "/")}assets/casino-sounds/${files[kind]}`); }
  catch { return () => {}; }
  let active = true;
  const stop = () => { if (!active) return; active = false; unsubscribe(); audio.pause(); audio.currentTime = 0; };
  const unsubscribe = prefs.subscribe(() => { if (prefs.get(SOUND_OFF)) stop(); });
  audio.addEventListener?.('ended', stop, { once: true });
  try { audio.play()?.catch(stop); } catch { stop(); }
  return stop;
}
