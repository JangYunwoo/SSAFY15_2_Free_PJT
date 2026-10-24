// 랜드마크 실제 위치: 대표 지점 경위도 → geo() 로 섬 좌표 (seoulMap.js LANDMARKS 가 이 표로 자리를 잡음)
//  - 실제 장소: lon·lat (대표 지점) · 겹침·물가·지도 끝을 피하는 개별 보정은 dx·dz (칸) 에만
//  - 게임 전용(실제 장소 없음): 이름에 동네가 있으면 그 동네 경위도, 없으면 anchor 랜드마크 옆 (지금 상대 위치 유지)
//  - southOf: 그 랜드마크 남쪽 끝에서 gap 칸 띄워 바로 남쪽 (광화문광장 → 경복궁 정문 앞, 정문 출입구가 그 틈에)
//  - westOfBridge: 그 한강 다리 진입로 동쪽 가장자리에서 gap 칸 띄워 부지 서쪽 끝을 맞춤 (서울숲 → 성수대교 북단 동쪽)
//  footOnly: 출입구에 차도 연결로를 내지 않음 (걸어서 들어오는 길이 따로 있음 · 중랑 장미공원 = 장미터널)
//  door: 출입구를 다른 면으로 옮김 (배율 전 단위, seoulMap.js LANDMARKS 의 door 대신) — 옮긴 자리에서 가까운 길이 그쪽에 있을 때
//  size: [반폭, 반깊이] 부지 크기를 직접 (배율과 따로, 3D 모델은 scale 그대로) — 넓게 트인 광장처럼 모양만 바꿀 때
//  scale: 크기 배율 (부지·출입구·3D 모델·충돌체를 같이 키움) · 기본 BUILDING_SCALE(건물형)
//   이미 실제보다 크게 그린 넓은 부지(경복궁·남산·올림픽공원·어린이대공원·서울숲)는 1.0~1.2 · 노들섬(섬 자체)·협동 공사 현장(서버 yml 의 자재 자리 오프셋)은 1.0
//  사람·차 크기는 그대로
export const BUILDING_SCALE = 1.5;
export const LANDMARK_SITES = Object.freeze({
  // 강북 도심
  gyeongbok: { name: '경복궁 근정전', lon: 126.9770, lat: 37.5796, scale: 1.0, size: [11, 11], dz: -3.2 }, // 22×22칸 궁궐 (광화문 → 흥례문 → 영제교 → 근정문 → 근정전 · 경회루 · 향원정) · 남쪽 끝(광화문)은 그대로, 북쪽·동서로 넓힘 (모델은 칸 단위 그대로)
  bugak: { name: '북악 팔각정', lon: 126.9817, lat: 37.6010, dz: -1 },
  gwanghwamun: { name: '광화문광장', lon: 126.9769, lat: 37.5725, southOf: 'gyeongbok', gap: 1, fixed: true, size: [7.5, 6] }, // 실제처럼 궁 앞에 이어짐 · 앞(시청 쪽)을 비우고 넓게 트인 광장 (15×12칸)
  cheonggye: { name: '청계광장', lon: 126.9784, lat: 37.5694, scale: 1.0, size: [4, 3], footOnly: true, dx: 10.85, dz: 7.26 }, // 청계천이 시작되는 광장 · 광화문광장 바로 동쪽 (1칸 띄움 · 서쪽 출입구가 그 틈) · 스프링(소라탑) · 2단 폭포 → 청계천
  heunginjimun: { name: '흥인지문', lon: 127.0098, lat: 37.5711, dx: -3, dz: -3.5 },
  ddp: { name: 'DDP', lon: 127.0096, lat: 37.5664 },
  sungnyemun: { name: '숭례문', lon: 126.9752, lat: 37.5600, door: [0, -2], dz: 6.5 }, // 문루라 남북으로 통함 · 남쪽 문은 남산 부지와 틈이 좁아 연결로가 굽이침
  namsan: { name: 'N서울타워', lon: 126.9882, lat: 37.5512, scale: 1.0, dx: -6, dz: 6.5 }, // 광화문광장 앞을 비우려고 이태원 쪽(남서)으로
  museum: { name: '국립중앙박물관', lon: 126.9804, lat: 37.5240 },
  dongnimmun: { name: '독립문', lon: 126.9597, lat: 37.5726, dx: -1.5, dz: 4.5 },
  myeongdong: { name: '명동', lon: 126.9857, lat: 37.5636, dx: 9, dz: 12.5 }, // 2호선 철길 남쪽 (광화문광장 둘레를 넓게 비움) · 출입구 남쪽
  itaewon: { name: '이태원', lon: 126.9946, lat: 37.5345, dx: 1, dz: -1.5 },
  // 성동·광진
  seoulforest: { name: '서울숲', lon: 127.0374, lat: 37.5444, scale: 1.2, westOfBridge: '성수대교', gap: 1, dx: 0.5, dz: 0.5 },
  seongsu: { name: '성수동 카페거리', lon: 127.0560, lat: 37.5440, dx: 3 },
  childrenpark: { name: '어린이대공원', lon: 127.0817, lat: 37.5480, scale: 1.1 },
  // 강북 북부
  gyeongdong: { name: '경동시장', lon: 127.0390, lat: 37.5800, dx: -0.5, dz: 1 },
  rosepark: { name: '중랑 장미공원', lon: 127.0710, lat: 37.6055, scale: 1.0, size: [9, 9], door: [-2, 0], footOnly: true, dx: 26.5, dz: -0.7 }, // 18×18칸 대칭 정원 (roseGarden.js) · 화랑대 철도공원 남쪽 · 서쪽 장미 아치 입구는 장미터널 T자 가지로 이어짐 (차도 연결로 없음)
  korea_univ: { name: '고려대', lon: 127.0262, lat: 37.5896 },
  april19: { name: '4·19민주묘지', lon: 127.0003, lat: 37.6474 },
  changpowon: { name: '서울창포원', lon: 127.0475, lat: 37.6890, dx: -2.5, dz: 2.5 },
  hwarangdae: { name: '화랑대 철도공원', lon: 127.0855, lat: 37.6197, dz: -3, footOnly: true }, // 남쪽에 장미공원 자리를 내주려고 북쪽으로 · 장미공원 둘레 돌길에서 걸어서 (차도 연결로 없음)
  eunpyeong_hanok: { name: '은평한옥마을', lon: 126.9333, lat: 37.6390 },
  license: { name: '도봉운전면허시험장', lon: 127.0472, lat: 37.6675, dx: -10 },
  // 마포·서부
  karaoke: { name: '홍대 코인노래방', lon: 126.9237, lat: 37.5563, dz: 4 },
  worldcup: { name: '서울월드컵경기장', lon: 126.8972, lat: 37.5683, dz: 3, fixed: true }, // 1.5배 · 남쪽 출입구가 선로 예약대에 막히지 않는 가장 가까운 자리 (자리 고정)
  botanic: { name: '서울식물원', lon: 126.8345, lat: 37.5695, door: [-3.3, 0] }, // 출입구 서쪽 면 (동쪽 문은 마곡 카페 부지를 돌아 들어오는 연결로가 38칸)
  gimpo: { name: '김포공항 국내선', lon: 126.8027, lat: 37.5584, dx: -4 },
  mokdong: { name: '목동', lon: 126.8746, lat: 37.5263, dx: 2.5, dz: -2.5 },
  gocheok: { name: '고척스카이돔', lon: 126.8671, lat: 37.4982, dx: -3.5 },
  gasan: { name: '가산디지털단지', lon: 126.8826, lat: 37.4812, dx: 4.5, dz: -3.5 },
  assembly: { name: '국회의사당', lon: 126.9140, lat: 37.5318, door: [3.4, 1.6], dx: 4, dz: 1.5 }, // 출입구 동쪽 면 (남쪽 앞은 길까지 6칸)
  b63: { name: '63빌딩', lon: 126.9402, lat: 37.5199, dx: -2, dz: -0.5 },
  noryangjin: { name: '노량진수산시장', lon: 126.9369, lat: 37.5131, dx: -6.5, dz: 5, fixed: true }, // 동쪽에서 꺾여 들어오는 연결로가 부지 모서리를 스치지 않게 1칸 서쪽 (자리 고정)
  snu: { name: '서울대 정문', lon: 126.9512, lat: 37.4660 },
  // 강남·서초·송파·강동
  artscenter: { name: '예술의전당', lon: 127.0137, lat: 37.4787, dx: 2, dz: 2 },
  coex: { name: '코엑스', lon: 127.0590, lat: 37.5115, dx: 2.5 },
  bongeunsa: { name: '봉은사', lon: 127.0573, lat: 37.5150, dx: -5.5 },
  gangnamstn: { name: '강남역', lon: 127.0276, lat: 37.4979 },
  ballpark: { name: '잠실야구장', lon: 127.0719, lat: 37.5122, dx: 1.5, dz: 12.5, fixed: true }, // 코엑스 남동쪽 모서리 아래로 (잠실대교 남쪽 끝 연결로가 모서리 틈에서 굽이치지 않게 · 자리 고정)
  lotte: { name: '롯데월드', lon: 127.1025, lat: 37.5125, size: [6, 5.5], dx: 3.5, dz: -0.5 }, // 롯데월드타워·몰(동쪽) + 롯데월드 어드벤처 유리 돔(서쪽) · 12×11칸 · 남쪽 출입구는 석촌호수와 사이 길
  seokchon: { name: '석촌호수', lon: 127.1040, lat: 37.5095, scale: 1.0, size: [10, 8], dx: 2.5, dz: 12 }, // 롯데월드 남쪽 빈 땅을 꽉 채운 20×16칸 · 서호·동호 + 둘레 산책로 (seoulMap.paintSeokchon) · 북쪽 출입구는 롯데월드와 사이 길
  olympic: { name: '올림픽공원', lon: 127.1214, lat: 37.5207, scale: 1.1, door: [0, 5.1], dx: 2.5, dz: -0.5 }, // 잠실철교 남쪽 비탈 자리 · 출입구 남쪽 면 (서쪽 가장자리를 2호선이 지나감)
  amsa: { name: '암사동 유적', lon: 127.1302, lat: 37.5602, dz: 1 },
  // 한강 위
  nodeul: { name: '노들섬', lon: 126.9585, lat: 37.5176, scale: 1.0, size: [7, 3.2], dx: -5.2, dz: 8.1 }, // 넓힌 한강 가운데로 (한강대교 서쪽 · 동서로 긴 섬) · 남북 강둑에서 걸어 오는 나무 보행교 (seoulMap.nodeulFootbridge)
  sebitseom: { name: '세빛섬', lon: 126.9954, lat: 37.5115, scale: 1.0, size: [2, 1.5], door: [1.5, 5.5], dx: -6.5, dz: 13.75 }, // 반포한강공원 안 (출입구에서 강변도로까지 공원을 비운 길 · seoulMap.paintHanParks) · 반포대교 남단 바로 서쪽 강가 물 위 (기울어진 반포대교 상판에서 5칸 · 분수 물줄기 밖) · 섬 세 개(세빛·솔빛·가빛, floatingIslands.js)는 이 가운데(세빛섬) 기준 · 출입구는 세빛섬 보행 다리 끝 강둑
  // 게임 전용 · 이름에 동네가 있는 곳: 그 동네
  clinic: { name: '압구정 로데오 (압구정 성형외과)', lon: 127.0400, lat: 37.5270, dx: 4, dz: 5.5 },
  boutique: { name: '성수동 (성수 편집샵)', lon: 127.0560, lat: 37.5475, scale: 1.0, size: [5.5, 4.5], dx: -0.5, dz: -6 }, // 기본 1.5 는 은행보다 커 보여서 사람 키에 맞게 줄임 · 카페거리 바로 북쪽 (스타벅스 커브 DT 가 비운 자리 · 부지는 그 크기 그대로 앞마당으로 → 동부간선도로가 그대로 이어짐)
  salon: { name: '홍대 (홍대 헤어살롱)', lon: 126.9245, lat: 37.5530, dx: 6, dz: 3 },
  clawshop: { name: '홍대 (홍대 인형뽑기)', lon: 126.9215, lat: 37.5552, dx: -5, dz: -1.5 }, // 2호선 트램(합정→당산철교) 자리만큼 서쪽
  furniture: { name: '학동 가구거리 (논현 가구점)', lon: 127.0300, lat: 37.5160, scale: 1.0, size: [4, 3.5], dx: -2.5, dz: 4 }, // 건물만 1.0 으로 줄임 (은행보다 커 보여서) · 부지는 1.5배 그대로 둬서 강남 레이싱 코스 도로가 안 바뀜
  cafe_curve: { name: '화곡 (스타벅스 커브 DT)', lon: 126.8550, lat: 37.5350, dx: -1, dz: 7 }, // 성수동 건물들과 섞여 보여서 목동 서쪽 · 고척돔 북쪽의 빈 들판 가운데로
  cafe_timber: { name: '은평 (스타벅스 팀버 DT)', lon: 126.9333, lat: 37.6355, dx: 7.5, dz: 6 },
  cafe_garden: { name: '마곡 (스타벅스 가든 DT)', lon: 126.8345, lat: 37.5660, dz: 4.5 },
  // 게임 전용 · 이름에 동네가 없는 곳: 가까운 랜드마크 옆 (지금 상대 위치)
  coopsite: { name: '협동 공사 현장', anchor: 'gwanghwamun', scale: 1.0, dx: 116, dz: -37.5 }, // 강북 중랑구의 넓은 빈 땅 (중랑천 동쪽 · 도로·선로·물·다른 부지에서 12칸 넘게)
  myhome: { name: '내 집', anchor: 'heunginjimun', scale: 1.0 }, // 기본 1.5 는 은행보다 커 보여서 사람 키에 맞게 줄임
  bank: { name: '서울섬 은행', anchor: 'b63', dx: -9.5, dz: 8 },
  cardealer: { name: '부릉부릉 자동차 매장', anchor: 'license', dx: -3, dz: 10 },
});
