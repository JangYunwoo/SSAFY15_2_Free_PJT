import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { dicePose, DIE_NORMALS } from './motion.js';
import { dicePips } from './visualLayout.js';
import { useI18n } from '../../i18n.js';

function createDie(bodyGeometry, pipGeometry, ruby, ivory) {
  const die = new THREE.Group();
  const body = new THREE.Mesh(bodyGeometry, ruby);
  body.castShadow = true;
  body.receiveShadow = true;
  die.add(body);
  Object.entries(DIE_NORMALS).forEach(([value, coordinates]) => {
    const normal = new THREE.Vector3(...coordinates);
    const face = new THREE.Group();
    face.position.copy(normal).multiplyScalar(0.496);
    face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    dicePips(Number(value)).forEach(([x, y]) => {
      const pip = new THREE.Mesh(pipGeometry, ivory);
      pip.position.set((x - 50) * 0.0102, (50 - y) * 0.0102, 0);
      pip.scale.z = 0.22;
      face.add(pip);
    });
    die.add(face);
  });
  return die;
}

function contactTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const gradient = context.createRadialGradient(64, 64, 5, 64, 64, 63);
  gradient.addColorStop(0, 'rgba(0,0,0,0.6)');
  gradient.addColorStop(0.45, 'rgba(0,0,0,0.28)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function renderPose(resources, { dice, progress, roundId }) {
  resources.dice.forEach((die, index) => {
    const pose = dicePose(dice[index], index, progress, roundId);
    die.position.fromArray(pose.position);
    die.quaternion.fromArray(pose.quaternion);
    const shadow = resources.contacts[index];
    const height = Math.max(0, pose.position[1] - 0.5);
    shadow.position.set(pose.position[0], 0.009, pose.position[2]);
    shadow.scale.setScalar(1.5 + height * 0.35);
    shadow.material.opacity = 0.8 / (1 + height * 1.2);
  });
  resources.renderer.render(resources.scene, resources.camera);
}

export default function Dice3D({ dice, progress = 1, roundId = 'idle' }) {
  const { t } = useI18n();
  const host = useRef(null);
  const resources = useRef(null);
  const values = [0, 1, 2].map(index => {
    const value = Number(dice?.[index]);
    return Number.isInteger(value) && value >= 1 && value <= 6 ? value : index * 2 + 1;
  });
  const fraction = Number.isFinite(progress) ? THREE.MathUtils.clamp(progress, 0, 1) : 1;
  const current = useRef(null);
  current.current = { dice: values, progress: fraction, roundId };
  const [renderState, setRenderState] = useState('loading');

  useEffect(() => {
    const container = host.current;
    let renderer;
    let observer;
    let scene;
    let shadowTexture;
    const dispose = () => {
      observer?.disconnect();
      const geometries = new Set();
      const materials = new Set();
      scene?.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) {
          (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => materials.add(material));
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      shadowTexture?.dispose();
      scene?.traverse(object => object.shadow?.dispose());
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
      resources.current = null;
    };
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.35;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.setAttribute('aria-hidden', 'true');
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;position:absolute;inset:0;';
      container.appendChild(renderer.domElement);
      scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 40);
      camera.position.set(0, 7, 7);
      camera.lookAt(0, 0.3, 0);
      scene.add(new THREE.HemisphereLight(0xe6efff, 0x15352e, 2.1));
      const key = new THREE.DirectionalLight(0xffe8cd, 4.5);
      key.position.set(-3, 7, 4);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 20 });
      key.shadow.normalBias = 0.025;
      key.shadow.bias = -0.0001;
      key.shadow.radius = 4;
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x97c9ff, 3);
      rim.position.set(4, 4, -3);
      scene.add(rim);
      const front = new THREE.DirectionalLight(0xffd7b6, 1.2);
      front.position.set(1, 2, 6);
      scene.add(front);
      const stage = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 24),
        new THREE.ShadowMaterial({ opacity: 0.24 }),
      );
      stage.rotation.x = -Math.PI / 2;
      stage.receiveShadow = true;
      scene.add(stage);
      const bodyGeometry = new RoundedBoxGeometry(1, 1, 1, 5, 0.105);
      const pipGeometry = new THREE.SphereGeometry(0.076, 16, 10);
      const ruby = new THREE.MeshPhysicalMaterial({
        color: 0xa60b2c, roughness: 0.19, metalness: 0.12,
        clearcoat: 1, clearcoatRoughness: 0.1,
      });
      const ivory = new THREE.MeshStandardMaterial({ color: 0xfff2d4, roughness: 0.32, metalness: 0.04 });
      const diceMeshes = values.map(() => createDie(bodyGeometry, pipGeometry, ruby, ivory));
      diceMeshes.forEach(die => scene.add(die));
      shadowTexture = contactTexture();
      const contacts = diceMeshes.map(() => {
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, opacity: 0.7, depthWrite: false, color: 0x000000 }),
        );
        shadow.rotation.x = -Math.PI / 2;
        scene.add(shadow);
        return shadow;
      });
      resources.current = { renderer, scene, camera, dice: diceMeshes, contacts };
      const resize = () => {
        const width = Math.max(container.clientWidth, 1);
        const height = Math.max(container.clientHeight, 1);
        const aspect = width / height;
        const viewHeight = Math.max(4.7, 7 / aspect);
        camera.left = -viewHeight * aspect / 2;
        camera.right = viewHeight * aspect / 2;
        camera.top = viewHeight / 2;
        camera.bottom = -viewHeight / 2;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderPose(resources.current, current.current);
      };
      observer = new ResizeObserver(resize);
      observer.observe(container);
      resize();
      setRenderState('ready');
    } catch {
      dispose();
      setRenderState('fallback');
    }
    return dispose;
  }, []);

  useEffect(() => {
    if (resources.current) renderPose(resources.current, current.current);
  }, [values.join(','), fraction, roundId]);

  return <div
    ref={host}
    className="cl-dice3d"
    role="img"
    aria-label={fraction < 1 ? t('casinoLoungeDiceRolling') : t('casinoLoungeDiceResult', { values: values.join(', ') })}
    data-testid="sicbo-dice-scene"
    data-progress={fraction.toFixed(4)}
    data-scene-rendered={renderState === 'ready'}
    data-renderer={renderState}
    style={{ position: 'relative', width: '100%', height: 'clamp(180px, 24vw, 230px)', overflow: 'hidden', borderRadius: 20 }}
  >
    {renderState === 'fallback' && <div aria-hidden="true" style={{ display: 'flex', gap: 24, height: '100%', justifyContent: 'center', alignItems: 'center' }}>
      {(fraction < 1 ? [1, 3, 5] : values).map((value, index) => <div key={index} style={{ position: 'relative', width: 64, height: 64, borderRadius: 12, background: 'linear-gradient(135deg,#cf2549,#790922)', boxShadow: 'inset 0 1px 2px #ffb2b8, 0 12px 16px #0008' }}>
        {dicePips(value).map(([x, y]) => <span key={`${x}-${y}`} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: 9, height: 9, borderRadius: '50%', transform: 'translate(-50%,-50%)', background: '#fff0d1' }}/>) }
      </div>)}
    </div>}
  </div>;
}
