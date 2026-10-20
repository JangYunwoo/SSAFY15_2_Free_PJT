// ============================================================
//  그림 한 장 → 거래소에 올릴 GLB (3D 변환이 붙기 전까지의 자리 모델)
//  템플릿 크기(bounds: 가로 x · 높이 y ·깊이 z) 안에 꼭 맞는 얇은 상자에 그림을 붙임
//  서버 검사(GlbValidator)에 맞춤: 내장 BIN 하나 · 노드 변환 없음 · 확장 없음 · 바닥이 y=0 · 가운데가 x=z=0
// ============================================================
const MARGIN = 0.98; // 경계에 딱 붙지 않게 조금 작게

// 상자의 면 6개: [법선, u 방향, v 방향] (v 는 위→아래로 그림이 바로 보이게)
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
];

const pad4 = (n) => (n + 3) & ~3;

// png: Uint8Array (PNG 파일), bounds: [x, y, z] → Uint8Array (GLB 파일)
export function cardGlb(png, bounds) {
  const half = bounds.map((b) => (b * MARGIN) / 2);
  const pos = [], nrm = [], uv = [], idx = [];
  for (const [n, u, v] of FACES) {
    const base = pos.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      // 면 가운데(n) + u·v 방향으로 반씩
      for (let a = 0; a < 3; a++) pos.push((n[a] + u[a] * su + v[a] * sv) * half[a]);
      nrm.push(...n);
      uv.push((su + 1) / 2, (sv + 1) / 2);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // 바닥을 y=0 으로 (템플릿 원점이 바닥 가운데)
  for (let i = 1; i < pos.length; i += 3) pos[i] += half[1];

  const P = new Float32Array(pos), N = new Float32Array(nrm), T = new Float32Array(uv), I = new Uint16Array(idx);
  const views = [P, N, T, I, png].map((a) => new Uint8Array(a.buffer ?? a, a.byteOffset ?? 0, a.byteLength));
  const offsets = [];
  let length = 0;
  for (const v of views) { offsets.push(length); length = pad4(length + v.byteLength); }
  const binLength = offsets[4] + png.byteLength; // 마지막(그림) 뒤 채움은 버퍼 길이에 넣지 않음

  const min = [0, 1, 2].map((a) => Math.min(...pos.filter((_, i) => i % 3 === a)));
  const max = [0, 1, 2].map((a) => Math.max(...pos.filter((_, i) => i % 3 === a)));
  const json = {
    asset: { version: '2.0', generator: 'seoul-island card' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9729 }],
    images: [{ bufferView: 4, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 24, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: views.map((v, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: v.byteLength })),
    buffers: [{ byteLength: binLength }],
  };
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += ' ';
  const head = new TextEncoder().encode(text);
  const bin = pad4(binLength);
  const out = new Uint8Array(12 + 8 + head.length + 8 + bin);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, head.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(head, 20);
  const b = 20 + head.length;
  dv.setUint32(b, bin, true); dv.setUint32(b + 4, 0x004e4942, true);
  views.forEach((v, i) => out.set(v, b + 8 + offsets[i]));
  return out;
}
