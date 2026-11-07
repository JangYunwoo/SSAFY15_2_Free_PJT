export const FPS_ARENA = {
  size: 40,
  spawn: { x: 0, y: 0, z: 13, yaw: 0 },
  solids: [
    { id: 'ground', x: 0, y: -0.3, z: 0, width: 40, height: 0.6, depth: 40, color: '#d7c9af', kind: 'ground' },
    { id: 'north', x: 0, y: 2, z: -20, width: 40, height: 4, depth: 0.5, color: '#b7a790', kind: 'wall', boundary: true },
    { id: 'south', x: 0, y: 2, z: 20, width: 40, height: 4, depth: 0.5, color: '#b7a790', kind: 'wall', boundary: true },
    { id: 'west', x: -20, y: 2, z: 0, width: 0.5, height: 4, depth: 40, color: '#b7a790', kind: 'wall', boundary: true },
    { id: 'east', x: 20, y: 2, z: 0, width: 0.5, height: 4, depth: 40, color: '#b7a790', kind: 'wall', boundary: true },
    { id: 'cafe', x: -15, y: 2, z: -4, width: 7, height: 4, depth: 10, color: '#c79372', kind: 'cafe' },
    { id: 'cover-left', x: -4, y: 0.45, z: 2, width: 2.4, height: 0.9, depth: 1, color: '#8caa83', kind: 'cover' },
    { id: 'cover-right', x: 4, y: 0.65, z: -3, width: 2.4, height: 1.3, depth: 1, color: '#d09a7e', kind: 'cover' },
    { id: 'tunnel-roof', x: 8, y: 1.45, z: 5, width: 3, height: 0.3, depth: 4, color: '#849f9c', kind: 'cover' },
    { id: 'tunnel-left', x: 6.6, y: 0.65, z: 5, width: 0.2, height: 1.3, depth: 4, color: '#849f9c', kind: 'wall' },
    { id: 'tunnel-right', x: 9.4, y: 0.65, z: 5, width: 0.2, height: 1.3, depth: 4, color: '#849f9c', kind: 'wall' },
    { id: 'step', x: -8, y: 0.3, z: -8, width: 2, height: 0.6, depth: 2, color: '#d1af80', kind: 'step' },
    { id: 'platform', x: -8, y: 0.6, z: -11, width: 5, height: 1.2, depth: 4, color: '#c4a77d', kind: 'platform' },
  ],
  targets: [
    { id: 'center', x: 0, y: 1.1, z: -8, width: 0.9, height: 1.8, depth: 0.7, maxHp: 100, label: '연습 표적' },
    { id: 'left', x: -6, y: 1.1, z: -15, width: 0.9, height: 1.8, depth: 0.7, maxHp: 100, label: '연습 표적' },
    { id: 'right', x: 7, y: 1.1, z: -13, width: 0.9, height: 1.8, depth: 0.7, maxHp: 100, label: '연습 표적' },
  ],
};
