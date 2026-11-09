import * as THREE from 'three';

export const SNOW_FLAKE_COUNT = 2000;
const NEAR_FLAKE_COUNT = 1200;
const NEAR_RADIUS = 18;
const RENDER_RADIUS = 80;
const TILE_SIZE = 16;
const SNOW_HEIGHT = 12;
const NEAR_SHARE = 0.9;
const NEAR_TRANSITION = 2;

function snowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d');
  const glow = context.createRadialGradient(16, 16, 2, 16, 16, 15);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.55, 'rgba(248,252,255,.9)');
  glow.addColorStop(1, 'rgba(248,252,255,0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, 32, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 같은 구역을 다시 방문해도 눈송이가 같은 수평 좌표에 있도록 한다.
function seeded(x, z, index, salt) {
  let value = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^
    Math.imul(index + 1, 0xc2b2ae3d) ^ Math.imul(salt, 0x27d4eb2f);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

export class SnowField {
  constructor(scene, { texture = snowTexture(), groundY = () => 0, curveUniform = null } = {}) {
    this.scene = scene;
    this.maxCount = SNOW_FLAKE_COUNT;
    this.count = SNOW_FLAKE_COUNT;
    this.intensity = 1;
    this.texture = texture;
    this.groundY = groundY;
    this.tileFlakes = Math.max(1, Math.ceil(this.maxCount * TILE_SIZE ** 2 / (Math.PI * NEAR_RADIUS ** 2)));
    const tilesAcross = Math.ceil(RENDER_RADIUS * 2 / TILE_SIZE) + 2;
    const capacity = this.tileFlakes * tilesAcross ** 2;
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 4);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.PointsMaterial({ map: texture, size: 5, sizeAttenuation: false,
      transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
      alphaTest: 0.03, vertexColors: true });
    if (curveUniform) {
      this.material.onBeforeCompile = (shader) => {
        shader.uniforms.uCurve = curveUniform;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uCurve;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            mvPosition.y -= mvPosition.z * mvPosition.z * uCurve;
            gl_Position = projectionMatrix * mvPosition;`);
      };
      this.material.customProgramCacheKey = () => 'seoulisland-snow-curve';
    }
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
    this.tiles = new Map();
    this.visibleCount = 0;
    this.elapsed = 0;
  }

  setEnabled(enabled) { this.points.visible = enabled; }

  setIntensity(intensity) {
    this.intensity = Number.isFinite(intensity) ? THREE.MathUtils.clamp(intensity, 0, 1) : 0;
  }

  tile(x, z) {
    const key = `${x},${z}`;
    const previous = this.tiles.get(key);
    if (previous) return previous;
    const flakes = new Float32Array(this.tileFlakes * 6);
    for (let i = 0; i < this.tileFlakes; i++) {
      const offset = i * 6;
      flakes[offset] = (x + seeded(x, z, i, 1)) * TILE_SIZE;
      flakes[offset + 1] = (z + seeded(x, z, i, 2)) * TILE_SIZE;
      flakes[offset + 2] = seeded(x, z, i, 3);
      flakes[offset + 3] = 1.4 + seeded(x, z, i, 4) * 1.1;
      flakes[offset + 4] = seeded(x, z, i, 5);
      flakes[offset + 5] = this.groundY(flakes[offset], flakes[offset + 1]);
    }
    const created = { flakes };
    this.tiles.set(key, created);
    return created;
  }

  update(dt, center) {
    if (!this.points.visible) return;
    this.elapsed += Math.max(0, dt);
    // 2000개는 80m 안의 전체 목표량이다. 가까운 곳에 대부분을 두되
    // 먼 곳에도 일부를 두고, 경계에서는 서서히 섞어 접근할 때 갑자기 사라지지 않게 한다.
    const nearTarget = Math.min(NEAR_FLAKE_COUNT, this.count * NEAR_SHARE);
    const farTarget = this.count - nearTarget;
    const nearDensity = nearTarget / this.maxCount;
    const farCandidateCount = this.maxCount * (RENDER_RADIUS ** 2 / NEAR_RADIUS ** 2 - 1);
    const farDensity = farTarget / farCandidateCount;
    const radiusSquared = RENDER_RADIUS ** 2;
    const minX = Math.floor((center.x - RENDER_RADIUS) / TILE_SIZE);
    const maxX = Math.floor((center.x + RENDER_RADIUS) / TILE_SIZE);
    const minZ = Math.floor((center.z - RENDER_RADIUS) / TILE_SIZE);
    const maxZ = Math.floor((center.z + RENDER_RADIUS) / TILE_SIZE);
    const active = new Set();
    let visible = 0;
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const key = `${x},${z}`;
      active.add(key);
      const { flakes } = this.tile(x, z);
      for (let i = 0; i < this.tileFlakes; i++) {
        const source = i * 6;
        const dx = flakes[source] - center.x;
        const dz = flakes[source + 1] - center.z;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared > radiusSquared) continue;
        const distance = Math.sqrt(distanceSquared);
        const mix = THREE.MathUtils.clamp(
          (distance - (NEAR_RADIUS - NEAR_TRANSITION)) / (NEAR_TRANSITION * 2), 0, 1);
        const density = THREE.MathUtils.lerp(nearDensity, farDensity, mix);
        const fadeWidth = Math.max(0.001, Math.min(0.03, density * 0.15));
        const alpha = THREE.MathUtils.clamp((density - flakes[source + 4]) / fadeWidth, 0, 1);
        if (alpha <= 0) continue;
        const position = visible * 3;
        this.positions[position] = flakes[source];
        this.positions[position + 1] = flakes[source + 5] - 0.05 +
          ((flakes[source + 2] * SNOW_HEIGHT - this.elapsed * flakes[source + 3]) % SNOW_HEIGHT + SNOW_HEIGHT) % SNOW_HEIGHT;
        this.positions[position + 2] = flakes[source + 1];
        const color = visible * 4;
        this.colors[color] = this.colors[color + 1] = this.colors[color + 2] = 1;
        this.colors[color + 3] = alpha * this.intensity;
        visible++;
      }
    }
    for (const key of this.tiles.keys()) if (!active.has(key)) this.tiles.delete(key);
    this.visibleCount = visible;
    this.geometry.setDrawRange(0, visible);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.points);
    this.tiles.clear();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
