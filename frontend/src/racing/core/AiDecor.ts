import * as THREE from 'three';
import { islandLook } from '../islandLook';

/**
 * AI 차 꾸밈 (레이싱 경험 6단계): 머리 위 이름표(번호 · 섬 주민 이름 · 차 색 띠)와 거리별 단순화(LOD).
 * - 이름표: 내 차와 AI 를 한눈에 구분 (내 차에는 없음). 가까우면(<6 m) 화면을 가리지 않게 숨기고, 멀면(>90 m) 숨김.
 * - 앉은 섬 주민(카트 · GT 운전석): 70 m 밖에서는 숨김 (멀리 있는 운전자는 그리지 않음).
 * 텍스처 · 재질은 이 꾸밈이 만들고 dispose 로 모두 정리한다.
 */
export interface AiDecorEntry {
  root: THREE.Object3D;
  tag: THREE.Sprite;
  avatar: THREE.Object3D | null;
}

const TAG_NEAR = 6;
const TAG_FAR = 90;
const DRIVER_FAR = 70;

export class AiDecor {
  readonly entries: AiDecorEntry[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly tmp = new THREE.Vector3();

  /** AI 차 하나: height = 차 지붕 높이(m), 이름표는 그 위. */
  add(root: THREE.Object3D, o: { name: string; number: number; color: number; height: number; avatar?: THREE.Object3D | null }): AiDecorEntry {
    const tex = tagTexture(o.number, o.name, o.color);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: true });
    this.owned.push(tex, mat);
    const tag = new THREE.Sprite(mat);
    tag.scale.set(2.6, 0.65, 1);
    tag.position.set(0, o.height + 0.75, 0);
    tag.renderOrder = 5;
    tag.name = 'ai-tag';
    root.add(tag);
    const e = { root, tag, avatar: o.avatar ?? null };
    this.entries.push(e);
    return e;
  }

  /** 카메라 거리로 이름표 · 운전자 보이기. */
  update(camera: THREE.Vector3): void {
    for (const e of this.entries) {
      const d = e.root.getWorldPosition(this.tmp).distanceTo(camera);
      e.tag.visible = d > TAG_NEAR && d < TAG_FAR;
      if (e.avatar) e.avatar.visible = d < DRIVER_FAR;
    }
  }

  dispose(): void {
    for (const e of this.entries) e.tag.removeFromParent();
    for (const d of this.owned) d.dispose();
    this.entries.length = 0;
    this.owned.length = 0;
  }
}

/** 이름표 그림: 왼쪽 차 색 띠 + 번호, 오른쪽 이름. */
function tagTexture(number: number, name: string, color: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  const isle = islandLook.on; // 섬 그림체: 크림 둥근 판 · 갈색 글씨 · 둥근 Jua
  g.fillStyle = isle ? 'rgba(255, 250, 234, 0.94)' : 'rgba(18, 20, 26, 0.72)';
  roundRect(g, 2, 6, 252, 52, isle ? 26 : 14);
  g.fill();
  g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  roundRect(g, 6, 10, 52, 44, isle ? 22 : 10);
  g.fill();
  g.font = isle ? '30px "Jua", "Gothic A1", sans-serif' : '900 30px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const light = ((color >> 16) & 255) * 0.3 + ((color >> 8) & 255) * 0.59 + (color & 255) * 0.11 > 150;
  g.fillStyle = light ? '#141518' : '#ffffff';
  g.fillText(String(number), 32, 33);
  g.font = '700 26px "Jua", "Gothic A1", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  g.textAlign = 'left';
  g.fillStyle = isle ? '#6b4f2e' : '#ffffff';
  g.fillText(name.length > 9 ? `${name.slice(0, 8)}…` : name, 68, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
