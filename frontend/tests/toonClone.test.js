import assert from 'node:assert/strict';
import { test } from 'node:test';
import { basic, charMat, toonMat, U } from '../src/game/toon.js';

// 셰이더 패치를 흉내 낸 빈 셰이더에 걸어 보고 지평선 휨(uCurve)이 들어갔는지
const curves = (m) => {
  const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <fog_fragment>\n#include <clipping_planes_fragment>\n#include <emissivemap_fragment>' };
  m.onBeforeCompile(sh);
  return sh.uniforms.uCurve === U.uCurve && /mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/.test(sh.vertexShader);
};

test('복사한 섬 재질도 지평선이 같이 휜다 (멀리서 떠 보이지 않게)', () => {
  for (const m of [basic({ color: '#ffffff', transparent: true, opacity: 0.3 }), toonMat('#8fd7f2'), charMat('#ffcc99')]) {
    const c = m.clone();
    assert.notEqual(c, m);
    assert.equal(c.constructor, m.constructor);
    assert.equal(c.customProgramCacheKey(), m.customProgramCacheKey());
    assert.ok(curves(c), `${m.type} 복사본에 휨 패치가 없음`);
    assert.ok(curves(c.clone()), '복사본의 복사본도');
  }
});

test('복사본은 원본과 별개 값을 가진다', () => {
  const m = basic({ color: '#ffffff', transparent: true, opacity: 0.3 }); m.defines = { NO_GRADE: '' };
  const c = m.clone(); c.opacity = 0.9;
  assert.equal(m.opacity, 0.3);
  assert.deepEqual(c.defines, { NO_GRADE: '' });
});
