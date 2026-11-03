import * as THREE from 'three';

// The pole holds the left edge; only the loose cloth bends in the wind.
export function createWavingFlagGeometry(width = 0.5, height = 0.33) {
  const geometry = new THREE.PlaneGeometry(width, height, 12, 6);
  const position = geometry.getAttribute('position');
  const rest = Float32Array.from(position.array);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.45);

  function update(t) {
    for (let i = 0; i < position.count; i++) {
      const offset = i * 3;
      const x = rest[offset];
      const y = rest[offset + 1];
      const u = (x + width / 2) / width;
      const v = (y + height / 2) / height;
      const loose = u * u;
      const wave = Math.sin(t * 3.3 - u * 8.5);
      const ripple = Math.sin(t * 5.0 - u * 17.0 + v * 2.0);
      position.setXYZ(
        i,
        x,
        y + loose * (0.014 * wave + 0.006 * ripple),
        loose * (0.095 * wave + 0.023 * ripple),
      );
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return { geometry, update };
}
