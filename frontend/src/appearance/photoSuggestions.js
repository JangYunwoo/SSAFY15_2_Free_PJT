const FACE = [
  { label: '부드러운 인상', patch: { eyes: 'lash', nose: 'button', mouth: 'smirk' }, itemIds: ['eyes_lash', 'nose_button', 'mouth_smirk'] },
  { label: '밝은 인상', patch: { eyes: 'sparkle', nose: 'tall', mouth: 'teeth' }, itemIds: ['eyes_sparkle', 'nose_tall', 'mouth_teeth'] },
  { label: '또렷한 인상', patch: { eyes: 'cool', nose: 'heart', mouth: 'kiss' }, itemIds: ['eyes_cool', 'nose_heart', 'mouth_kiss'] },
];
const HAIR = ['short', 'bob', 'long', 'ponytail', 'buns', 'curly', 'buzz'];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function rgb(hex) { const value = Number.parseInt(hex.slice(1), 16); return [value >> 16, (value >> 8) & 255, value & 255]; }
function nearest(colour, palette) {
  return palette.map((hex) => ({ hex, distance: Math.hypot(...rgb(hex).map((channel, i) => channel - colour[i])) }))
    .sort((a, b) => a.distance - b.distance).map((entry) => entry.hex);
}

export function analyzeAppearancePixels(data, width, height, target, palette = []) {
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4 || width < 16 || height < 16) throw new Error('INVALID_IMAGE_DATA');
  let red = 0, green = 0, blue = 0, count = 0, topRed = 0, topGreen = 0, topBlue = 0, topDark = 0, totalTop = 0, contrast = 0;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 4; if (data[i + 3] < 32) continue;
    const lum = data[i] * .299 + data[i + 1] * .587 + data[i + 2] * .114;
    red += data[i]; green += data[i + 1]; blue += data[i + 2]; contrast += Math.abs(lum - 128); count++;
    if (y < height * .45) { totalTop++; topRed += data[i]; topGreen += data[i + 1]; topBlue += data[i + 2]; if (lum < 105) topDark++; }
  }
  if (!count) throw new Error('사진에서 색을 찾지 못했어요.');
  const average = target === 'hair' && totalTop
    ? [topRed / totalTop, topGreen / totalTop, topBlue / totalTop]
    : [red / count, green / count, blue / count];
  const darkness = totalTop ? topDark / totalTop : 0;
  const seed = Math.round((average[0] * 3 + average[1] * 5 + average[2] * 7 + contrast / count * 11 + darkness * 97)) % 7;
  const confidence = clamp(Math.round(52 + Math.min(.34, Math.abs(darkness - .5)) * 80 + Math.min(20, contrast / count) / 2), 52, 88);
  if (target === 'face') return [0, 1, 2].map((offset) => ({ ...FACE[(seed + offset) % FACE.length], confidence: confidence - offset * 5 }));
  if (!palette.length) throw new Error('추천에 사용할 색상표가 없어요.');
  const colours = nearest(average, palette);
  if (target === 'fur') return colours.slice(0, 3).map((colour, index) => ({ label: index ? '다른 털색' : '가까운 털색', patch: { fur: colour }, color: colour, confidence: confidence - index * 6 }));
  return [0, 1, 2].map((offset) => {
    const style = HAIR[(seed + offset * 2) % HAIR.length], colour = colours[offset] || colours[0];
    return { label: ['가장 가까운 느낌', '단정한 변형', '개성 있는 변형'][offset], patch: { hairStyle: style, hair: colour }, color: colour, confidence: confidence - offset * 5 };
  });
}
