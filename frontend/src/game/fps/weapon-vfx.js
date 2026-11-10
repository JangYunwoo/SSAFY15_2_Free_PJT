import * as THREE from 'three';

export function createMuzzleFlash() {
  const root = new THREE.Group();
  root.name = 'fps-muzzle-flash';
  const geometry = new THREE.PlaneGeometry(.11, .19);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vUv;
      void main() {
        float y = vUv.y;
        float x = abs(vUv.x - .5);
        float edge = .31 * pow(max(0.0, 1.0 - y), .7);
        edge *= .78 + .16 * sin(y * 24.0) + .06 * sin(y * 53.0);
        float flame = 1.0 - smoothstep(edge * .3, edge, x);
        float alpha = flame * smoothstep(0.0, .12, y) * (1.0 - smoothstep(.65, 1.0, y));
        vec3 color = mix(vec3(1.0, .26, .035), vec3(1.0, .94, .66), flame * (1.0 - y * .55));
        gl_FragColor = vec4(color, alpha * .72);
        #include <colorspace_fragment>
      }`,
  });
  for (let i = 0; i < 3; i++) {
    const petal = new THREE.Mesh(geometry, material);
    petal.rotation.y = i * Math.PI / 3;
    petal.scale.set(1 + i * .12, 1 - i * .13, 1);
    petal.position.y = .045;
    root.add(petal);
  }
  root.rotation.x = -Math.PI / 2;
  root.position.z = -.05;
  root.visible = false;
  return { root, dispose() { geometry.dispose(); material.dispose(); root.removeFromParent(); } };
}

export class WeaponSwingTrail {
  constructor(root, tip, { reducedMotion = false, weaponId } = {}) {
    this.root = root;
    this.tip = tip;
    this.reducedMotion = reducedMotion;
    this.width = weaponId === 'whip' ? .045 : .11;
    this.samples = [];
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(7 * 6 * 3), 3));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(7 * 6), 1));
    this.geometry.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(7 * 6), 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: true,
      uniforms: { color: { value: new THREE.Color('#e7dcc2') } },
      vertexShader: `attribute float alpha; attribute float edge; varying float vAlpha; varying float vEdge;
        void main() { vAlpha = alpha; vEdge = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 color; varying float vAlpha; varying float vEdge;
        void main() {
          float feather = smoothstep(0.0, .25, vEdge) * (1.0 - smoothstep(.75, 1.0, vEdge));
          gl_FragColor = vec4(color, .14 * vAlpha * feather);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'fps-melee-air-trail';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    root.add(this.mesh);
  }

  update(rifle, dt, active = true) {
    if (this.disposed || !active || !Number.isFinite(dt) || dt <= 0) return;
    if (this.reducedMotion || rifle.phase !== 'attacking') { this.clear(); return; }
    const progress = rifle.attackProgress || 0;
    this.samples = this.samples.filter(sample => (sample.age += dt) < .09);
    if (progress >= .16 && progress <= .7) {
      this.root.updateWorldMatrix(true, true);
      const end = this.root.worldToLocal(this.tip.getWorldPosition(new THREE.Vector3()));
      const inner = this.tip.localToWorld(new THREE.Vector3(0, 0, this.width));
      this.root.worldToLocal(inner);
      const previous = this.samples.at(-1);
      if (!previous || previous.end.distanceToSquared(end) > .000001) this.samples.push({ end, inner, age: 0 });
      if (this.samples.length > 8) this.samples.shift();
    }
    const positions = this.geometry.getAttribute('position'), alpha = this.geometry.getAttribute('alpha'), edge = this.geometry.getAttribute('edge');
    let index = 0;
    for (let i = 1; i < this.samples.length; i++) {
      const a = this.samples[i - 1], b = this.samples[i];
      for (const [sample, point] of [[a,a.end],[a,a.inner],[b,b.end],[a,a.inner],[b,b.inner],[b,b.end]]) {
        positions.setXYZ(index, point.x, point.y, point.z);
        const fade = Math.max(0, 1 - sample.age / .09);
        alpha.setX(index, fade); edge.setX(index++, point === sample.end ? 1 : 0);
      }
    }
    this.geometry.setDrawRange(0, index);
    positions.needsUpdate = alpha.needsUpdate = edge.needsUpdate = true;
    this.mesh.visible = index > 0;
  }

  clear() { this.samples.length = 0; this.mesh.visible = false; this.geometry.setDrawRange(0, 0); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clear(); this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose();
  }
}
