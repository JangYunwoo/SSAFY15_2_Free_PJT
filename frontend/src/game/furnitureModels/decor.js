// 논현 가구 모형 [창문 · 러그]: 가구 그림 PNG(textures/furniture/<png>.png · scripts/furniture-png/decor.js)를 판에 그대로 붙임
//  그림 1024px 한 장 = SPAN m (그림 안 가장 긴 쪽 880px = 가구 크기) · 빛 · 색 보정 없이 그림 색 그대로 (논현 홈데코 무늬와 같은 재질)
//  창문: 벽걸이(mount 'wall') — 뒤(-z)가 벽 · 판은 벽 바로 앞 · 창턱 아래 끝이 바닥에서 1 m · 좁은 창턱만 입체
//  러그: 러그 층(mount 'rug') — 바닥 바로 위에 눕힌 판 · 가구는 그 위에 · 걸어서 지나감 · 겹쳐 깔면 나중 것이 위 (Interior.rebuildFurniture)
import { THREE, box } from './kit.js';
import { basic } from '../toon.js';
import { furnitureImage } from '../../data/catalog.js';

const textures = new Map(), loading = new Set();
function artMat(item) {
  const url = furnitureImage(item);
  if (!textures.has(url)) {
    let done;
    const wait = new Promise((ok) => (done = ok));
    const tex = new THREE.TextureLoader().load(url, done, undefined, done);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    textures.set(url, tex); loading.add(wait); wait.then(() => loading.delete(wait));
  }
  const m = basic({ map: textures.get(url), alphaTest: 0.5, side: THREE.DoubleSide });
  m.defines = { NO_GRADE: '' };
  return m;
}
/** 지금 불러오는 그림이 다 올 때까지 (한 번만 찍는 미리보기용 — 게임은 매 프레임 다시 그려 따로 기다리지 않음) */
export const decorArtReady = () => Promise.all([...loading]);

const flat = (color) => { const m = basic({ color }); m.defines = { NO_GRADE: '' }; return m; };

// 창문 그림: 1024px = 2 m · 창턱 아래 끝 y 912px → 판 가운데 높이 1 + (912 - 512) / 512
const WINDOW = { span: 2, center: 1 + 400 / 512, sillTop: 1 + 60 / 512 };

function rug(g, item) {
  const span = Math.max(...item.size) * 1024 / 880;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(span, span), artMat(item));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.006;
  m.renderOrder = -1; // 반투명 그림(그림자 등)보다 먼저
  g.add(m);
}

// 창문: 벽 바로 앞 그림 판 + 창턱 (창틀 색 = colors[0] · 폭은 그림 창턱과 같게 — 깅엄 창 1.3 m · 레이스 카페 0.95 m · 화이트 프레임 0.75 m)
const SILL_W = { lace_cafe_window: 0.95, white_frame_window: 0.75 };
function windowModel(g, item) {
  const back = -item.size[1] / 2;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(WINDOW.span, WINDOW.span), artMat(item));
  m.position.set(0, WINDOW.center, back + 0.02); g.add(m);
  // 창턱: 그림의 창턱 앞으로 조금 나온 판 (위에서 보면 두께가 보이게)
  box(SILL_W[item.style] || 1.3, 0.05, 0.14, flat(item.colors[0]), 0, WINDOW.sillTop - 0.025, back + 0.09, g);
}

export const DECOR_MODELS = {
  sage_gingham_window: windowModel,
  red_gingham_window: windowModel,
  lace_cafe_window: windowModel,
  white_frame_window: windowModel,
  cream_crochet_rug: rug,
  white_lace_rug: rug,
  autumn_leaf_rug: rug,
  cream_plain_rug: rug,
  smile_green_round_rug: rug,
  beige_doily_rug: rug,
  olive_knit_round_rug: rug,
};
