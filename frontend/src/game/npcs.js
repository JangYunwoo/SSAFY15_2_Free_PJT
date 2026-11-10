import * as THREE from 'three';
import { Avatar, npcLook } from './character.js';
import { createAvatarLodProxy } from './avatarLodProxy.js';
import { PERSON } from './seoulMap.js';
import { PROP_ROAD_EDGE } from './props.js';
import { hostCode } from './npcResidents.js';
import { VILLAGER_LOD, VILLAGER_MID_ANIM_INTERVAL, villagerLodAt } from './villagerLod.js';

// ============================================================
//  동글서울 주민: 미니게임마다 놀이를 준비해 둔 주민이 입구 옆에 서 있어요
//  말을 걸면 몇 마디 하고 "할래?"라고 물어봐요 (main.js의 대화창 선택지)
//  tag: 이름표 색 (원래 동글서울 대화창처럼)
// ============================================================
const L = (type, fur, shirt, extra = {}) => npcLook({ type, fur, shirt, accent: extra.accent, pants: extra.pants || fur, hair: extra.hair, skin: extra.skin });
// 사람 주민 생김새 (설계 ai-npc-world S4 — 동물 놀이 주인 → 사람 AI 주민, sixNpcs.js 와 같은 방식: 기본 몸 + 꾸미기 아이템)
const H = (look, extra) => ({ ...npcLook({ ...look }), ...extra });
export const HOSTS = {
  fruit: { name: '오복순', tag: '#E08E1F', look: H({ shirt: '#e8a0a8', pants: '#5a4a3a', hair: '#3a2418', skin: '#e8b88f', hairStyle: 'curly', shoe: '#6a4a30' }, { gender: 'f', top: 'blouse_ribbon_brown', outer: 'padding_brown', bottom: 'wide_pants_brown', hat: 'bandana_charcoal', bag: 'bag_apple', shoes: 'shoes_moccasin_camel', eyes: 'smile', mouth: 'smile' }), lines: ['어머, 왔구나! 경동시장 복순 이모 과일 트럭이야.\n오늘은 하늘에서 과일이 우수수 떨어지는 날이란다.', '바구니로 받아 주면 냥으로 쳐 줄게. 돌멩이는 조심하고!'] }, // 오복순 (ESFJ, 설계 ai-npc-world S4)
  fish: { name: '마도윤', tag: '#2F7FB8', look: H({ shirt: '#8a8f96', pants: '#3e4a3a', hair: '#1a1410', skin: '#d9a57a', hairStyle: 'short', shoe: '#2b2b2b' }, { gender: 'm', top: 'hoodie_ivory_pocket', outer: 'bomber_khaki', bottom: 'bermuda_cargo_khaki', hat: 'cap_green', bag: 'bag_mackerel', shoes: 'shoes_hightop_khaki', eyes: 'cool', mouth: 'small', brows: 'thick' }), lines: ['흠, 노량진 앞 한강 낚시 명당이야.', '찌가 쏙 들어가면 그때 당겨.\n큰 놈 잡고 싶으면 수상택시 타고 바다로 나가 봐.'] }, // 마도윤 (ISTP) · 배 위 낚시가 등급 확률이 좋음 (던진 거리는 서버가 안 봄)
  chicken: { name: '고판석', tag: '#C9703E', look: H({ shirt: '#c0392b', pants: '#6a4a30', hair: '#8a8a8a', skin: '#c98d62', hairStyle: 'short', shoe: '#222222' }, { gender: 'm', top: 'shirt_gingham_blue', outer: 'shirt_flannel_check', bottom: 'wide_pants_brown', hat: 'boater_straw_red', shoes: 'boots_brown_long', faceDeco: 'mustache_marker', eyes: 'cool', mouth: 'small', brows: 'thick' }), lines: ['에헴, 큰일이다! 암사동 선사 마을 닭들이 또 탈출했어.', '닭 뒤로 돌아가서 닭장 쪽으로 살살 몰아. 순서대로!'] }, // 고판석 (ESTJ)
  bug: { name: '솜이', tag: '#3C8DC0', look: L('sheep', '#f3dfc8', '#8fd3ff', { accent: '#ffffff' }), lines: ['음냐… 노들섬 텃밭에 벌레가 자꾸 나와음매~', '무당벌레는 착한 벌레니까 때리면 안 돼음매.'] },
  runner: { name: '모카', tag: '#D9708B', look: L('bunny', '#ffffff', '#ff9eb5', { accent: '#ffd6e0' }), lines: ['여의도 한강공원 달리기 코스다깡총!', '공중에서 한 번 더 뛸 수 있어깡총.\n갈매기는 뛰지 말고 그냥 지나가!'] },
  soccer: { name: '골키', tag: '#3A6FC0', look: L('cat', '#a7b0c2', '#3a7bd5', { accent: '#ffffff', pants: '#ffffff' }), lines: ['월드컵경기장에서 3:3 축구 한 판 어때냥?', '공 가까이 가면 저절로 드리블한다냥. E는 패스, Space는 슛, Q는 태클!'] },
  duckboat: { name: '곰돌', tag: '#A86F1F', look: L('bear', '#9b6b43', '#ffd166', { accent: '#e6c8a0' }), lines: ['어흠! 헤엄은 못 쳐도 오리배는 탄다곰!', '페달을 열심히 밟아서 1등으로 들어오는 거다곰!'] },
  locks: { name: '서하늘', tag: '#E0628A', look: H({ shirt: '#f4ecdc', pants: '#d8c4a4', hair: '#6b3f24', skin: '#f6d8bf', hairStyle: 'bob', shoe: '#a0805a' }, { gender: 'f', top: 'shirt_white_over', knit: 'knit_white_over', bottom: 'skirt_long_navy', hat: 'beret_cream', bag: 'bag_clock', shoes: 'shoes_bootie_beige', eyes: 'dreamy', mouth: 'small' }), lines: ['남산서울타워 사랑의 자물쇠 울타리예요.', '카드랑 똑같은 자물쇠를 찾아 주세요.\n색 · 모양 · 고리가 다 같아야 해요.'] }, // 서하늘 (ISFP)
  catchball: { name: '강민', tag: '#4E8A35', look: H({ shirt: '#f0f0f0', pants: '#7a7f88', hair: '#141414', skin: '#f0c9a2', hairStyle: 'short', shoe: '#ffffff' }, { gender: 'm', top: 'tee_raglan_blue', outer: 'zipup_black_over', bottom: 'wide_jeans_light', hat: 'cap_chimchak_patch', shoes: 'shoes_low_gray', faceAcc: 'glasses_round', eyes: 'sleepy', mouth: 'small' }), lines: ['고척스카이돔 수비왕에 도전해 볼래? 흠, 근데 공 회전부터 봐야지.', '땅볼과 뜬공을 잡고 빛나는 베이스로 송구해. Space로 다이빙도 할 수 있어.'] }, // 강민 (INTP)
  feed: { name: '사육사 누리', tag: '#5E9E4E', look: npcLook({ shirt: '#9ed39a', pants: '#8a6b45', hair: '#3b2416', skin: '#f6cba6' }), lines: ['어린이대공원 먹이 판매대예요!\n동물 친구들이 배고프대요.', '코끼리는 바나나, 펭귄은 물고기, 기린은 풀, 사자는 고기!\n원숭이가 먹이를 훔쳐 가면 쫓아 주세요.'] },
  kart: { name: '부릉', tag: '#C9403F', look: L('dog', '#f0d2a8', '#e94b4b', { accent: '#9a6a43' }), lines: ['도봉운전면허시험장 레이싱 센터에 온 걸 환영한다멍! 카트부터 F1까지 달려 보라멍.', '실버 아케이드에선 아이템 상자를 먹어 봐라멍. 랭크전엔 아이템이 없다멍!'] },
  karaoke: { name: '레미', tag: '#9B5DE5', look: L('cat', '#ffffff', '#c3a6ff', { accent: '#ffd6e0' }), lines: ['홍대 코인노래방에 왔다냥! 한 곡 뽑고 가라냥~', '내려오는 노트에 맞춰 D F J K를 누르면 노래가 된다냥.'] },
  guide: { name: '안내원 별이', tag: '#E8A33B', look: npcLook({ shirt: '#ffd166', pants: '#4a6fa5', hair: '#6b4226', skin: '#ffdcbf' }), lines: ['광장 안내소예요! 오늘따라 길 묻는 여행자가 많네요.', '여행자가 찾는 곳이 안내소에서 어느 쪽인지 알려 주세요.\n모르겠으면 M으로 지도를 볼 수 있어요.'] },
  parade: { name: '라온', tag: '#2FA88A', look: H({ shirt: '#3fd0b0', pants: '#f2c94c', hair: '#e8728a', skin: '#c68a5e', hairStyle: 'ponytail', shoe: '#f2c94c' }, { gender: 'f', top: 'halter_ultramarine', bottom: 'skirt_pleat_pinkcheck', hat: 'tiara_gold', faceAcc: 'sunglasses_star', neckAcc: 'necklace_gold_chain', shoes: 'shoes_hightop_yellow', eyes: 'smile', mouth: 'smile' }), lines: ['꺄, 이태원 지구촌 축제 퍼레이드에 어서 와!', '내가 보여 주는 동작 잘 외웠다가 네 차례에 똑같이! 같이 흔들자!'] }, // 라온 (ESFP)
  flight: { name: '기장 하늘', tag: '#2F6FD8', look: npcLook({ shirt: '#ffffff', pants: '#2f3f6a', hair: '#3b2416', skin: '#f6cba6' }), lines: ['DS1017편 기장입니다. 김포에서 제주까지 함께 날아 볼까요?', '새 떼랑 먹구름을 피해서 무사히 도착하면\n"즐거운 여행되세요!"'] },
  fashion: { name: '찰칵', tag: '#E86A8E', look: L('cat', '#3b3b44', '#ff8fa3', { accent: '#ffffff' }), lines: ['성수동 카페거리 스트리트 스냅 촬영 중이다냥!', '위에 나온 옷차림을 한 사람을 찾아서 찰칵! 해 달라냥.'] },
  claw: { name: '도태훈', tag: '#3A6FC0', look: H({ shirt: '#ffffff', pants: '#1c1c22', hair: '#b8b8bc', skin: '#d8a882', hairStyle: 'short', shoe: '#1c1c22' }, { gender: 'm', top: 'shirt_suspender_gray', outer: 'suit_jacket_black', bottom: 'slacks_black', neckAcc: 'tie_black', shoes: 'shoes_brown_loafer', faceDeco: 'mustache_marker', eyes: 'calm', mouth: 'small', brows: 'thick' }), lines: ['홍대 인형뽑기 한 판 하시겠어요? 운이 아니라 확률이에요.', '인형 가운데를 노려야 잘 잡혀요.\n세 번 해서 안 되면 멈추는 게 첫 번째 규칙이고요.'] }, // 도태훈 (INTJ)
  homerun: { name: '홈런', tag: '#D9483B', look: L('bear', '#6b4a33', '#ff6b6b', { accent: '#d9b48a', pants: '#fff8ec' }), lines: ['잠실야구장 홈런 더비다곰! 공 10개 중에 몇 개나 넘길까곰?', '공이 홈 플레이트에 오는 순간 딱! 휘두르는 거다곰.'] },
  conductor: { name: '마에스트로 양', tag: '#6E5F96', look: L('sheep', '#ffffff', '#3a3150', { accent: '#ffffff', pants: '#3a3150' }), lines: ['예술의전당 오늘 밤 공연 지휘자가 감기에 걸렸음매…', '대신 지휘해 줄래음매? 내가 지휘하는 만큼만 음악이 나와음매.'] },
  kpop: { name: '연습생 유나', tag: '#FF6EC7', look: npcLook({ shirt: '#ff9ed8', pants: '#3a3150', hair: '#e8e2f0', skin: '#ffdcbf' }), lines: ['강남역 무대에서 K-팝 포즈 챌린지 중이에요!', '센터랑 똑같은 포즈를 빨리 잡을수록 PERFECT!\nS등급이면 데뷔 확정이에요.'] },
  factory: { name: '공장장 철이', tag: '#5B6470', look: L('bear', '#b0b8c4', '#ffd166', { accent: '#e6eaef', pants: '#4a6fa5' }), lines: ['가산디지털단지 로봇 공장이다곰. 일손이 모자라곰!', '벨트로 오는 부품을 같은 색 상자에 넣어 주곰.\n다섯 개마다 로봇이 하나 완성된다곰.'] },
  garden: { name: '한새봄', tag: '#5FAE5F', look: H({ shirt: '#f4ecdc', pants: '#8a8a5a', hair: '#4a2e1c', skin: '#f2c29b', hairStyle: 'ponytail', shoe: '#f2c94c' }, { gender: 'f', top: 'shirt_white', onepiece: 'dress_country_dirndl', hat: 'bandana_charcoal', handAcc: 'umbrella_yellow', shoes: 'shoes_hightop_yellow', cheek: 'freckles', eyes: 'smile', mouth: 'small' }), lines: ['에구, 왔어? 서울식물원 화분에 물 줄 시간이야.', '화분마다 필요한 물이 달라.\n초록 칸에서 멈추면 꽃이 핀단다!'] }, // 한새봄 (ISFJ)
  stairs: { name: '계단왕 두식', tag: '#C9A23B', look: L('squirrel', '#a8743f', '#ffd166', { accent: '#f6e2c4' }), lines: ['63빌딩 엘리베이터가 고장 났어요! 계단으로 올라가 볼래요?', '다음 계단이 반대쪽이면 방향 바꾸기! 63층까지 가면 전망대예요.'] },
};

// 발 둘레(몸 반지름쯤) 다섯 점 중 가장 높은 땅 높이. 한 점만 보면 비탈 · 둔덕에서 발이 땅에 묻힌다
const FOOT_R = 0.22 * PERSON;
export function footGroundY(world, x, z) {
  const g = world.groundY;
  if (!g) return 0;
  return Math.max(g(x, z) || 0, g(x + FOOT_R, z) || 0, g(x - FOOT_R, z) || 0, g(x, z + FOOT_R) || 0, g(x, z - FOOT_R) || 0);
}

export class Villager {
  // solid: 제자리에 부딪힘 판정을 둠 (걸어 다니는 NPC 는 끔 — 자기 길찾기가 막히지 않게)
  //  y: 땅 대신 이 높이에 섬 (무대 위) · dance(av, dt, t, villager): 제자리 춤 (이태원 축제 삼바) · dress(av): 소품 붙이기
  constructor(world, def, x, z, face, { solid = true, y = null, dance = null, dress = null } = {}) {
    this.def = def; this.x = x; this.z = z;
    this.av = new Avatar(def.look, { height: 1.7 }); // 내 캐릭터와 같은 키
    // 언덕 위면 땅 높이에 · 발 둘레 다섯 점 중 가장 높은 땅 (비탈에서 발끝이 땅에 묻히지 않게)
    this.gy = (px, pz) => footGroundY(world, px, pz);
    this.y = y ?? this.gy(x, z); this.dance = dance;
    this.av.root.position.set(x, this.y, z);
    this.av.root.scale.setScalar(PERSON); // 내 캐릭터와 같은 비율
    this.av.root.rotation.y = face;
    this.face = face; this.ph = Math.random() * 6;
    world.scene.add(this.av.root);
    dress?.(this.av);
    this.lodParts = [...this.av.root.children];
    this.lodPartVisibility = this.lodParts.map((part) => part.visible);
    this.lodProxy = createAvatarLodProxy(def.look);
    this.lodProxy.position.copy(this.av.root.position);
    this.lodProxy.scale.copy(this.av.root.scale);
    world.scene.add(this.lodProxy);
    this.detailed = true; this.lod = VILLAGER_LOD.NEAR; this.shadows = true; this.animWait = 0;
    this.collider = solid ? { type: 'c', x, z, r: 0.45 * PERSON } : null;
    if (solid) world.addCollider(this.collider);
  }
  setDetailed(detailed) {
    if (detailed === this.detailed) return;
    this.detailed = detailed;
    this.lodProxy.visible = !detailed;
    this.lodParts.forEach((part, i) => { part.visible = detailed && this.lodPartVisibility[i]; });
  }
  // 가까울 때만 그림자 (원래 켜져 있던 부위만 다시 켬)
  setShadows(on) {
    if (on === this.shadows) return;
    this.shadows = on;
    this.av.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.lodCastShadow ??= o.castShadow;
      o.castShadow = on && o.userData.lodCastShadow;
    });
  }
  dispose() {
    this.av.dispose();
    this.lodProxy.removeFromParent();
  }
  update(dt, t, p, viewPos = p) {
    const focus = p || viewPos;
    const distance = focus ? Math.hypot(focus.x - this.av.root.position.x, focus.z - this.av.root.position.z) : Infinity;
    this.lod = villagerLodAt(distance, this.lod);
    this.setDetailed(this.lod !== VILLAGER_LOD.FAR);
    this.setShadows(this.lod === VILLAGER_LOD.NEAR);
    this.lodProxy.position.copy(this.av.root.position);
    this.lodProxy.scale.copy(this.av.root.scale);
    if (!this.detailed) { this.animWait = 0; return; }
    // 중간 거리는 애니메이션을 몰아서 띄엄띄엄 (쌓인 시간을 한 번에 넘김)
    if (this.lod === VILLAGER_LOD.MID) {
      this.animWait += dt;
      if (this.animWait < VILLAGER_MID_ANIM_INTERVAL) return;
      dt = this.animWait;
    }
    this.animWait = 0;
    if (this.dance) { this.dance(this.av, dt, t + this.ph, this); return; }
    const near = p && Math.hypot(p.x - this.x, p.z - this.z) < 6;
    const yaw = near ? Math.atan2(p.x - this.x, p.z - this.z) : this.face;
    const close = p && Math.hypot(p.x - this.x, p.z - this.z) < 3;
    this.av.animate(dt, t + this.ph, { yaw, wave: close && Math.sin(t * 0.9 + this.ph) > 0.55, fidget: true });
  }
}

// (x, z) 에서 r 안에 시멘트 차도 칸이 있는지
function nearRoad(m, x, z, r) {
  if (!m.roadClass) return false;
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
    const [tx, tz] = m.t(x + dx, z + dz);
    if (m.inb(tx, tz) && m.roadClass[m.i(tx, tz)]) return true;
  }
  return false;
}

export function buildVillagers(world) {
  for (const it of world.interactables) {
    if (it.kind !== 'minigame') continue;
    const def = HOSTS[hostCode(it)];
    if (!def) continue;
    // 입구 옆 걸을 수 있는 자리 (돌아오는 자리·입구 바로 앞은 피함) · 차도 위·바로 옆은 먼저 피함 (차가 걸리지 않게)
    // 자리를 정해 둔 주인 (hostAt: 이태원 축제 무대 위 삼바) · 말 걸기는 입구(it) 자리 그대로
    if (it.hostAt) {
      const { x, z, y, face, dance, dress } = it.hostAt;
      const v = new Villager(world, def, x, z, face, { y, dance, dress });
      world.villagers.push(v);
      v.game = it.game; it.villager = v; it.hostSpot = { x, z };
      it.interactionAlsoAtHost = true;
      it.host = def; it.title = it.label; it.label = `${def.name}에게 말 걸기 · ${it.title}`;
      continue;
    }
    let spot = null;
    // 그린 차도 경계에서 몸 반지름만큼 더 → 0.5칸(길가 소품과 같은 PROP_ROAD_EDGE) → 판정 칸만 → 아무 데나 순서로 자리를 찾음
    const roadOk = (x, z, edge) => edge === null || (!nearRoad(world.map, x, z, 0.6) && (!world.roadEdge || world.roadEdge(x, z) >= edge));
    for (const edge of [PROP_ROAD_EDGE + 0.3, PROP_ROAD_EDGE, -Infinity, null]) {
      for (const rad of [1.7, 2.2, 2.7, 1.3, 3.2]) {
        for (let i = 0; i < 12 && !spot; i++) {
          const a = (i / 12) * Math.PI * 2 + 0.3, x = it.x + Math.cos(a) * rad, z = it.z + Math.sin(a) * rad;
          if (!(world.canWalkUnder ? world.canWalkUnder(x, z, 0.55) : world.canWalk(x, z, 0.55))) continue;
          if (it.ret && Math.hypot(x - it.ret[0], z - it.ret[1]) < 1.1) continue;
          if (!roadOk(x, z, edge)) continue;
          spot = [x, z];
        }
        if (spot) break;
      }
      if (spot) break;
    }
    if (!spot) { console.warn('주민 자리를 못 찾음', it.game); continue; }
    const face = Math.atan2(it.x - spot[0], it.z - spot[1]);
    const v = new Villager(world, def, spot[0], spot[1], face);
    world.villagers.push(v);
    // 주민으로 올릴 때(8단계, llmNpc.js adoptHostResident) 이 자리 · 그림을 걸어 다니는 주민으로 바꾼다. 생활 지점 host.<code> = 이 자리
    v.game = it.game; it.villager = v; it.hostSpot = { x: spot[0], z: spot[1] };
    it.interactionAlsoAtHost = true;
    it.host = def;
    it.title = it.label;
    it.label = `${def.name}에게 말 걸기 · ${it.title}`;
  }
}
