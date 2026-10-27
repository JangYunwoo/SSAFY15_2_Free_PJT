// ============================================================
//  🌾 농장 상점 (농장섬 광장 서쪽) — 텃밭 넓히기 · 씨앗 사기 · 작물 팔기 (분양은 부동산 창)
//  다른 가게와 같은 흐름: 문 앞 E → 가게 안(Interior) → 주인에게 말 걸기 → 창(components/FarmShop.jsx, ui.shop.kind 'farmshop')
//  겉모습은 farmIslandScene.js(buildFarmShop), 서버는 /api/v1/me/farm-lots · /me/farms · /me/farm-shop
// ============================================================
import { Interior, SHOP_INFO, HOME_HALF } from './interior.js';
import { box } from './world.js';
import { npcLook } from './character.js';
import { FRONTS } from './shopFront.js';

const HX = HOME_HALF.x, HZ = HOME_HALF.z;

// 가게 목록 SHOP_INFO 에 한 줄 (공용 파일을 고치지 않고 여기서 등록 — engine.js 가 이 모듈을 불러옴)
SHOP_INFO.farmshop ||= {
  title: '농장 상점', floor: '#e6cfa6', wall: '#fff6e4', accent: '#6E9E3A', panel: 'farmshop', front: FRONTS.farmshop,
  keeper: { name: '상점 주인 도토리', tag: '#A0703F', look: npcLook({ type: 'squirrel', fur: '#c98a4b', shirt: '#6E9E3A', pants: '#8a5a32', accent: '#f6e2c4' }) },
  lines: ['어서 와요, 농장 상점이에요!\n씨앗도 팔고, 거둔 작물도 사 드려요.', '텃밭 넓히기도 여기서 해요.\n텃밭 분양은 부동산에서 받고, 밭은 옆 농장 빌딩에 있어요.'],
};

const PACKS = ['#9ad65a', '#e8413a', '#ff4d6a', '#ffd23f', '#7cc6f2', '#c3a6ff'];

export class FarmShopInterior extends Interior {
  constructor(options) { super('farmshop', options); }

  // Interior 생성자가 부름: 씨앗 선반 · 채소 상자 · 곡식 자루
  build_farmshop() {
    const S = this.scene;
    for (const sx of [-1, 1]) {
      const x = sx * (HX - 0.3);
      box(0.5, 2.2, 3.2, '#b17d46', x, 1.1, -0.6, S);
      for (let r = 0; r < 3; r++) {
        box(0.56, 0.06, 3.2, '#8a5a32', x, 0.6 + r * 0.6, -0.6, S);
        for (let k = 0; k < 6; k++) box(0.08, 0.32, 0.36, PACKS[(k + r + (sx > 0 ? 3 : 0)) % PACKS.length], x - sx * 0.2, 0.8 + r * 0.6, -1.9 + k * 0.52, S);
      }
      this.rect(x - 0.3, x + 0.3, -2.2, 1.0);
    }
    for (const [x, c] of [[-2.9, '#e8413a'], [-2.0, '#9ad65a'], [2.0, '#ff4d6a'], [2.9, '#ffd23f']]) {
      box(0.8, 0.5, 0.7, '#c98a5b', x, 0.25, HZ - 1.2, S);
      box(0.66, 0.18, 0.56, c, x, 0.56, HZ - 1.2, S);
    }
    this.rect(-3.35, -1.55, HZ - 1.6, HZ - 0.8); this.rect(1.55, 3.35, HZ - 1.6, HZ - 0.8);
    for (const x of [-3.9, 3.9]) { box(0.6, 0.8, 0.6, '#e6d3a8', x, 0.4, -HZ + 0.6, S); this.rect(x - 0.3, x + 0.3, -HZ + 0.3, -HZ + 0.9); }
  }
}
