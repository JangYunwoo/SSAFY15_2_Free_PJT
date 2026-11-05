// 휘는 지평선과 절두체 컬링 맞추기
//  셰이더는 뷰 공간에서 y -= z² · uCurve 로 먼 곳을 가라앉힌다 (toon.js). three 의 절두체 컬링은 휘기 전 경계 구로 보므로
//  멀리 있는 메시가 화면 안(가라앉은 자리)에 그려질 텐데도 건너뛰었다 → 건물 · 기차 · 비행기가 사라지고 땅 그림(바닥)만 남음
//  (2026-11-05: 장미공원 너머 화랑대 기차 · 김포공항 비행기 · 관제탑이 멀리서 사라짐)
import * as THREE from 'three';

const _v = new THREE.Vector3(), _s = new THREE.Sphere();

// 경계 구(섬 좌표)를 휘기 전 자리와 가장 많이 가라앉은 자리를 다 덮게 늘림 (그림자 패스도 맞게 휘기 전 자리도 덮음)
export function bentSphere(sphere, camera, curve, out = new THREE.Sphere()) {
  _v.copy(sphere.center).applyMatrix4(camera.matrixWorldInverse);
  const z = Math.abs(_v.z) + sphere.radius, drop = z * z * curve;
  _v.y -= drop / 2;
  out.center.copy(_v.applyMatrix4(camera.matrixWorld));
  out.radius = sphere.radius + drop / 2;
  return out;
}

// 휘기 전 경계 구로는 절두체 밖이라 three 가 건너뛰지만, 휜 자리는 화면에 들어오는가
export function shownOnlyWhenBent(frustum, worldSphere, camera, curve) {
  if (!curve || frustum.intersectsSphere(worldSphere)) return false;
  return frustum.intersectsSphere(bentSphere(worldSphere, camera, curve, _s));
}

// 메시의 경계 구 (섬 좌표) · 없으면 null
export function worldBoundingSphere(object, out) {
  const s = object.isInstancedMesh
    ? (object.boundingSphere || (object.computeBoundingSphere(), object.boundingSphere))
    : (object.geometry?.boundingSphere || (object.geometry?.computeBoundingSphere(), object.geometry?.boundingSphere));
  return s ? out.copy(s).applyMatrix4(object.matrixWorld) : null;
}
