import test from 'node:test';
import assert from 'node:assert/strict';
import { cardGlb } from '../src/game/designGlb.js';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]); // 길이가 4의 배수가 아닌 그림

function parse(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  const b = 20 + jsonLength;
  return { dv, json, jsonLength, binLength: dv.getUint32(b, true), binType: dv.getUint32(b + 4, true), bin: glb.subarray(b + 8) };
}

test('card GLB is a single-buffer glTF 2.0 that fits the template bounds with the floor at y=0', () => {
  for (const bounds of [[2, 2, 4], [1, 1.5, 1], [1, 1, 0.2]]) {
    const glb = cardGlb(PNG, bounds);
    const { dv, json, jsonLength, binLength, binType, bin } = parse(glb);
    assert.equal(dv.getUint32(0, true), 0x46546c67); assert.equal(dv.getUint32(4, true), 2);
    assert.equal(dv.getUint32(8, true), glb.byteLength);
    assert.equal(dv.getUint32(16, true), 0x4e4f534a); assert.equal(jsonLength % 4, 0);
    assert.equal(binType, 0x004e4942); assert.equal(binLength % 4, 0); assert.equal(bin.byteLength, binLength);
    assert.equal(json.asset.version, '2.0');
    assert.equal(json.buffers.length, 1);
    assert.ok(json.buffers[0].byteLength <= binLength && binLength - json.buffers[0].byteLength <= 3);
    // 서버가 막는 것: 외부 uri · 확장 · 노드 변환
    const text = JSON.stringify(json);
    assert.ok(!text.includes('"uri"') && !text.includes('extensions'));
    for (const n of json.nodes) for (const k of ['matrix', 'translation', 'rotation', 'scale']) assert.ok(!(k in n));
    // POSITION 이 템플릿 경계 안 (x·z 는 가운데 기준, y 는 바닥 0 부터)
    const acc = json.accessors[0], view = json.bufferViews[acc.bufferView];
    const pos = new Float32Array(bin.slice(view.byteOffset, view.byteOffset + view.byteLength).buffer);
    for (let i = 0; i < pos.length; i += 3) {
      assert.ok(Math.abs(pos[i]) <= bounds[0] / 2 && Math.abs(pos[i + 2]) <= bounds[2] / 2);
      assert.ok(pos[i + 1] >= 0 && pos[i + 1] <= bounds[1]);
    }
    assert.equal(Math.min(...pos.filter((_, i) => i % 3 === 1)), 0);
    // 그림은 내장 bufferView 로 그대로
    const img = json.bufferViews[json.images[0].bufferView];
    assert.deepEqual([...bin.slice(img.byteOffset, img.byteOffset + img.byteLength)], [...PNG]);
    assert.equal(json.images[0].mimeType, 'image/png');
    // 모든 bufferView 는 4바이트 정렬 · 버퍼 안
    for (const v of json.bufferViews) assert.ok(v.byteOffset % 4 === 0 && v.byteOffset + v.byteLength <= json.buffers[0].byteLength);
  }
});
