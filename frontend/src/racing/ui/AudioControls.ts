import { getIslandVolume, onIslandVolume, setIslandMusicVolume } from '../../game/bgm.js';
import { getGameVolume, onGameVolume, setGameVolume } from '../audio/AudioSystem';

/**
 * Desktop race audio controls. The compact button stays out of the driving
 * view; the two independent sliders are only shown while it is open.
 */
export function mountAudioControls(root: HTMLElement): () => void {
  const shell = document.createElement('aside');
  shell.className = 'racing-audio-control';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'racing-audio-trigger';
  trigger.textContent = '🔊 소리';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', '소리 설정 열기');

  const panel = document.createElement('div');
  panel.className = 'racing-audio-panel';
  panel.setAttribute('aria-label', '레이싱 소리 설정');
  const engine = sliderRow('엔진음', getGameVolume(), (value) => setGameVolume(value));
  const music = sliderRow('배경 음악', getIslandVolume(), (value) => setIslandMusicVolume(value));
  panel.append(engine.row, music.row);
  shell.append(trigger, panel);
  root.append(shell);

  const setOpen = (open: boolean) => {
    shell.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
    trigger.setAttribute('aria-label', open ? '소리 설정 닫기' : '소리 설정 열기');
  };
  const toggle = () => setOpen(!shell.classList.contains('open'));
  trigger.addEventListener('click', toggle);

  const offEngine = onGameVolume((value) => setSlider(engine, value));
  const offMusic = onIslandVolume(() => setSlider(music, getIslandVolume()));
  return () => {
    offEngine();
    offMusic();
    trigger.removeEventListener('click', toggle);
    shell.remove();
  };
}

function sliderRow(label: string, initial: number, change: (value: number) => void): { row: HTMLDivElement; input: HTMLInputElement; output: HTMLOutputElement } {
  const row = document.createElement('div');
  row.className = 'racing-audio-row';
  const title = document.createElement('label');
  title.textContent = label;
  const output = document.createElement('output');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '100';
  input.step = '5';
  input.setAttribute('aria-label', label);
  input.value = String(Math.round(initial * 100));
  output.textContent = `${input.value}%`;
  input.addEventListener('input', () => change(Number(input.value) / 100));
  row.append(title, output, input);
  return { row, input, output };
}

function setSlider(slider: { input: HTMLInputElement; output: HTMLOutputElement }, value: number): void {
  const percent = String(Math.round(value * 100));
  slider.input.value = percent;
  slider.output.textContent = `${percent}%`;
}
