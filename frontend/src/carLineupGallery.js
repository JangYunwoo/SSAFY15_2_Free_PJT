import * as THREE from 'three';
import { CAR_LINEUP } from './game/carLineup.js';
import { makeChassisModel } from './game/vehicleChassis.js';

// 개발용: 매장 라인업 차를 한 화면에 늘어놓고 본다 (car-lineup.html · ?cat=game · ?view=side|front|top · ?n=40)
const q = new URLSearchParams(location.search), cat = q.get('cat'), view = q.get('view') ?? 'three', n = Number(q.get('n')) || 400;
const one = q.get('one'), az = (Number(q.get('a') ?? 35) * Math.PI) / 180;
const cars = one != null ? [CAR_LINEUP[Number(one)] ?? CAR_LINEUP.find((c) => c.key === one)] : CAR_LINEUP.filter((c) => !cat || c.category === cat).slice(0, n);
const COLORS = ['#4B83C4', '#DBB84D', '#65A477', '#D35D4A', '#E7E7E7', '#555F71', '#9a6ad6', '#f08ab0'];
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#dff0e6');
scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
const sun = new THREE.DirectionalLight('#fff6e0', 1.6); sun.position.set(3, 6, 4); scene.add(sun);
const cols = Math.ceil(Math.sqrt(cars.length * 1.6)), gap = 3.6, rows = Math.ceil(cars.length / cols);
cars.forEach((c, i) => {
  const m = makeChassisModel(c.bodyClass, COLORS[i % COLORS.length], { grade: c.grade, realModel: c.key, secondary: '#ffffff' });
  m.position.set((i % cols - (cols - 1) / 2) * gap, 0, (Math.floor(i / cols) - (rows - 1) / 2) * gap);
  if (view === 'side') m.rotation.y = Math.PI / 2;
  scene.add(m);
});
const span = Math.max(cols, rows) * gap;
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 500);
if (one != null) camera.position.set(Math.sin(az) * 7, 2.4, Math.cos(az) * 7);
else if (view === 'top') camera.position.set(0, span * 1.6, 0.01);
else if (view === 'side' || view === 'front') camera.position.set(0, span * 0.35, span * 1.5);
else camera.position.set(span * 0.6, span * 0.8, span * 1.1);
camera.lookAt(0, one != null ? 0.5 : 0, 0);
document.getElementById('bar').textContent = `${cars.length}대 · ${cars.map((c) => c.name).slice(0, 12).join(' · ')}${cars.length > 12 ? ' …' : ''}`;
renderer.setAnimationLoop(() => renderer.render(scene, camera));
window.lineupReady = true;
