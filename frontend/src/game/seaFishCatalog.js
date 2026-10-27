// 손님 체험과 수산시장 진열용. 회원의 어종·길이·판매가는 서버 fish_species가 원본이다.
export const SEA_FISH = [
  { code: 'MINNOW', name: '송사리', color: '#a9c9d7', size: [5, 9], difficulty: 0.12, weight: 40, shape: 'slender' },
  { code: 'ANCHOVY', name: '멸치', color: '#b6c9d6', size: [8, 15], difficulty: 0.18, weight: 25, shape: 'slender' },
  { code: 'JACK_MACKEREL', name: '전갱이', color: '#9baab0', size: [18, 30], difficulty: 0.32, weight: 16, shape: 'stream' },
  { code: 'MACKEREL', name: '고등어', color: '#4a7aa8', size: [25, 45], difficulty: 0.48, weight: 10, shape: 'stream' },
  { code: 'ROCKFISH', name: '우럭', color: '#746d62', size: [20, 40], difficulty: 0.64, weight: 6, shape: 'stout' },
  { code: 'SEA_BREAM', name: '참돔', color: '#d67768', size: [30, 60], difficulty: 0.78, weight: 3, shape: 'deep' },
];

export const seaFishByCode = (code) => SEA_FISH.find((fish) => fish.code === code);

// 중앙 경매 수조에는 등록된 어종을 순서대로 한 종류씩 보여준다.
export const marketDisplaySpeciesForTub = (index) => SEA_FISH[index % SEA_FISH.length];

export function pickGuestSeaFish(random = Math.random) {
  let roll = random() * SEA_FISH.reduce((sum, fish) => sum + fish.weight, 0);
  const fish = SEA_FISH.find((entry) => (roll -= entry.weight) < 0) || SEA_FISH.at(-1);
  const lengthCm = Math.floor(fish.size[0] + random() * (fish.size[1] - fish.size[0] + 1));
  return { ...fish, lengthCm };
}
