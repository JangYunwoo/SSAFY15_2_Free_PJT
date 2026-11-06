import {BATTLE_UI_ICON_ART} from './battleUiIconCatalog.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const slots = new Set(['gun', 'loot', 'view']);
export const BATTLE_UI_ICON_NAMES = Object.freeze(Object.keys(BATTLE_UI_ICON_ART));

function iconArt(name) {
  if (typeof name !== 'string' || !Object.hasOwn(BATTLE_UI_ICON_ART, name)) throw new RangeError('Unknown battle UI icon');
  return BATTLE_UI_ICON_ART[name];
}

/** @returns {SVGSVGElement} */
export function battleUiIcon(name, label = null) {
  const {source, width, height, frame: [x, y, size]} = iconArt(name);
  if (label !== null && (typeof label !== 'string' || !label.trim())) throw new TypeError('An informative battle UI icon needs a nonempty label');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'battle-ui-icon');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('focusable', 'false');
  if (label === null) svg.setAttribute('aria-hidden', 'true');
  else { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); }
  const viewport = document.createElementNS(SVG_NS, 'svg');
  for (const [key, value] of Object.entries({x:0, y:0, width:size, height:size, viewBox:`${x} ${y} ${size} ${size}`, overflow:'hidden'})) viewport.setAttribute(key, String(value));
  const image = document.createElementNS(SVG_NS, 'image');
  for (const [key, value] of Object.entries({href:source, x:0, y:0, width, height})) image.setAttribute(key, String(value));
  viewport.append(image);
  svg.append(viewport);
  return svg;
}

export function paintBattleUiIcon(element, slot, name) {
  if (!slots.has(slot)) throw new RangeError('Unknown battle UI icon slot');
  const {source, width, height, frame: [x, y, size]} = iconArt(name);
  if (typeof element?.style?.setProperty !== 'function') throw new TypeError('Invalid battle UI icon target');
  const value = `url("${source}") ${100*x/(width-size)}% ${100*y/(height-size)}% / ${100*width/size}% ${100*height/size}% no-repeat`;
  element.style.setProperty(`--battle-${slot}-icon`, value);
}
