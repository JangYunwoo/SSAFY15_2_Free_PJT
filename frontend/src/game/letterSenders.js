// 💌 새 퀘스트 1차: 편지 보낸 사람 얼굴 (서버 LetterCatalog.face → 주민 생김새)
//  목록 슬롯의 동그란 프로필(Portrait)에 쓴다 · 모르는 얼굴이면 null (화면이 💌 로 대신)
import { EXAMINER_DEF } from './licenseExaminer.js';
import { SHOP_INFO } from './interior.js';
import { FARMER } from './farm.js';
import { npcLook } from './character.js';

// 건어물상 파도 (경동시장 · gyeongdongMarket.js 와 같은 생김새)
const PADO_LOOK = npcLook({ type: 'cat', fur: '#d8e0e6', shirt: '#5b9fc4', accent: '#ffffff' });
// 냥시장 (광화문광장 고양이 · world.js 와 같은 생김새)
const MAYOR_LOOK = npcLook({ type: 'cat', fur: '#f0a040', accent: '#fff4e0', shirt: '#7bc8f6', pants: '#4a6fa5' });

// 광화문 복덕방 몽실 사장 (llmNpc.js MONGSIL 과 같은 생김새 · 그 파일은 무거워서 가져오지 않고 같은 값으로 만듦)
const MONGSIL_LOOK = { ...npcLook({ type: 'sheep', fur: '#ffffff', shirt: '#c9a27a', pants: '#6b5a4e', shoe: '#5a4636', accent: '#ffffff' }), faceAcc: 'glasses_round', eyes: 'smile' };

const FACES = {
  pado: () => PADO_LOOK,
  farmer: () => FARMER.look,
  mayor: () => MAYOR_LOOK,
  examiner: () => EXAMINER_DEF.look,
  cardealer: () => SHOP_INFO.cardealer?.keeper?.look,
  bank: () => SHOP_INFO.bank?.keeper?.look,
  boutique: () => SHOP_INFO.boutique?.keeper?.look, // 세련
  salon: () => SHOP_INFO.salon?.keeper?.look, // 미미
  mongsil: () => MONGSIL_LOOK,
  // 남산 카페 · 크림슨 카지노 · 순환열차 · 잠실 야구장 코치는 얼굴이 아직 없어 💌 로 보임
};

export function senderLook(face) {
  return FACES[face]?.() || null;
}
