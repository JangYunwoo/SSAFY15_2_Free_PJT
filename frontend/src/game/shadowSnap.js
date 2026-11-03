// 해 그림자 상자를 그림자 지도 한 칸(texel) 단위로 맞춰 따라가게 (world.followSun)
//  해에서 본 좌표(그림자 카메라의 가로 · 세로 축)로 바꿔 한 칸 단위로 반올림 → 상자가 움직여도 그림자 지도 격자가 세상에 붙어 있음
//  세상 좌표로 1칸씩 끊어 따라가면 (그림자 지도 한 칸 ≈ 0.03칸이라 칸 수가 딱 떨어지지 않고 해가 비스듬해서)
//  상자가 옮겨 갈 때마다 격자가 반 칸쯤 밀려 모든 그림자 모서리가 한꺼번에 깜빡였음
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();

// Keep the light camera texel-aligned, but do not rebuild its map for every tiny player step.
export const SHADOW_SNAP_TEXELS = 32;

// p: 따라갈 자리 (내 캐릭터) · dir: 해 쪽 방향 (상자 가운데 → 해, 길이 상관없음) · texel: 그림자 지도 한 칸 크기 (세상 칸)
//  → out 에 맞춘 자리 (해 방향 · 가로 · 세로 모두 한 칸 단위)
export function snapShadowCenter(p, dir, texel, out = new THREE.Vector3()) {
  _z.copy(dir).normalize();                   // 그림자 카메라는 해에서 상자 가운데를 봄 (Object3D.lookAt · 위쪽 +y)
  _x.crossVectors(UP, _z);
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0); // 해가 바로 머리 위
  _x.normalize();
  _y.crossVectors(_z, _x);
  const u = p.dot(_x), v = p.dot(_y), w = p.dot(_z);
  const du = u - Math.round(u / texel) * texel;
  const dv = v - Math.round(v / texel) * texel;
  const dw = w - Math.round(w / texel) * texel;
  return out.set(
    p.x - du * _x.x - dv * _y.x - dw * _z.x,
    p.y - du * _x.y - dv * _y.y - dw * _z.y,
    p.z - du * _x.z - dv * _y.z - dw * _z.z,
  );
}
