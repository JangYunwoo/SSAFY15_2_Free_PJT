import { i18n } from '../i18n.js';

const MODES = {
  faithful: { low: 18, high: 72, levels: 12, saturation: 1.02, contrast: 1.02 },
  simple: { low: 26, high: 86, levels: 6, saturation: 0.92, contrast: 1.06 },
  bold: { low: 30, high: 92, levels: 8, saturation: 1.28, contrast: 1.14 },
};

export const TOP_IMAGE_STYLES = [
  { id: 'faithful', label: '원본 느낌' },
  { id: 'simple', label: '단순하게' },
  { id: 'bold', label: '또렷하게' },
];

const clamp = (value, min = 0, max = 255) => Math.max(min, Math.min(max, value));
const median = (values) => {
  const sorted = values.sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] || 0;
};

/** Robustly estimates a flat photo background from the outer edge. */
export function estimateEdgeBackground(data, width, height) {
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4 || width < 2 || height < 2) {
    throw new Error('INVALID_IMAGE_DATA');
  }
  const samples = [];
  const step = Math.max(1, Math.floor(Math.min(width, height) / 32));
  const add = (x, y) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] >= 32) samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < width; x += step) { add(x, 0); add(x, height - 1); }
  for (let y = step; y < height - 1; y += step) { add(0, y); add(width - 1, y); }
  if (!samples.length) return [255, 255, 255];
  return [0, 1, 2].map((channel) => median(samples.map((sample) => sample[channel])));
}

function tone(red, green, blue, settings) {
  const gray = red * .299 + green * .587 + blue * .114;
  const change = (value) => {
    const saturated = gray + (value - gray) * settings.saturation;
    const contrasted = 128 + (saturated - 128) * settings.contrast;
    const step = 255 / (settings.levels - 1);
    return Math.round(clamp(contrasted) / step) * step;
  };
  return [change(red), change(green), change(blue)];
}

/** Deterministic CPU style pass: soft background removal plus toon-safe colours. */
export function styleTopPixels(input, width, height, mode = 'faithful') {
  const settings = MODES[mode];
  if (!settings) throw new Error('UNKNOWN_STYLE');
  const background = estimateEdgeBackground(input, width, height);
  const output = new Uint8ClampedArray(input.length);
  let visible = 0;
  for (let i = 0; i < input.length; i += 4) {
    const red = input[i], green = input[i + 1], blue = input[i + 2], alpha = input[i + 3];
    const distance = Math.hypot(red - background[0], green - background[1], blue - background[2]);
    const keep = clamp((distance - settings.low) / (settings.high - settings.low), 0, 1);
    const nextAlpha = Math.round(alpha * keep);
    const next = tone(red, green, blue, settings);
    output[i] = next[0]; output[i + 1] = next[1]; output[i + 2] = next[2];
    output[i + 3] = nextAlpha < 8 ? 0 : nextAlpha;
    if (output[i + 3] >= 32) visible++;
  }
  const coverage = visible / (width * height);
  const enoughSubject = Math.min(1, coverage / .15);
  const overcrowdingPenalty = Math.max(0, coverage - .72) * 120;
  const confidence = clamp(Math.round(35 + enoughSubject * 56 - overcrowdingPenalty), 35, 96);
  return { data: output, background, coverage, confidence };
}

export function validateTopImage(file, width, height) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file?.type)) throw new Error(i18n.t('creatorPhotoType'));
  if (file.size > 10 * 1024 * 1024) throw new Error(i18n.t('creatorPhotoTooHeavy'));
  if (width < 128 || height < 128) throw new Error(i18n.t('creatorPhotoTooSmall'));
  if (width > 4096 || height > 4096 || width * height > 16_000_000) throw new Error(i18n.t('creatorPhotoTooBig'));
}

/** Draws a user-positioned crop and returns processed pixels for the studio canvas. */
export function renderTopImage(image, { mode = 'faithful', zoom = 1, x = 0, y = 0, size = 256 } = {}) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight) * clamp(zoom, 1, 2.5);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  const overflowX = Math.max(0, width - size), overflowY = Math.max(0, height - size);
  const left = (size - width) / 2 - clamp(x, -1, 1) * overflowX / 2;
  const top = (size - height) / 2 - clamp(y, -1, 1) * overflowY / 2;
  context.drawImage(image, left, top, width, height);
  const pixels = context.getImageData(0, 0, size, size);
  const styled = styleTopPixels(pixels.data, size, size, mode);
  return { imageData: new ImageData(styled.data, size, size), ...styled };
}
