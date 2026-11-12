// 차도를 내지 않는 구역 (섬 좌표 직사각형 [x0, x1, z0, z1]) — 실제 도로 원본(roads.json 의 바탕)에 있어도 이 안은 지움
//  roadSource.siteAt 이 랜드마크 부지처럼 다룸: 노선은 잘리고, 잇는 길·연결로도 지나가지 않음 → 끊긴 끝은 막다른 길 정리(fixDeadEnds)가 걷어냄
//  사람은 그대로 걸어 다님 (칸·충돌 판정은 바꾸지 않음)
export const ROAD_CUTS = Object.freeze([
  // 2026-10-29 지도 정리 (references/map-target.png): 이 안의 실제 도로 원본은 지우고 FIXED_ROADS 의 새 길로 (외곽 순환도로 · 경복궁 앞 동서 큰길 · 성북 남북 길)
  //  북서쪽 · 북쪽: 내부순환로 · 북악스카이웨이 · 도봉로 · 통일로 (강변북로 · 동부간선도로 · 도봉 고리는 밖이라 그대로)
  Object.freeze({ id: 'north-ring-2026', rect: Object.freeze([-70, 44, -140, -14]) }),
  //   성북 남북 길 동쪽 띠는 도봉 아래까지만 (더 북쪽은 동부간선도로 원본이 지나가 함께 잘리면 통째로 빠짐)
  Object.freeze({ id: 'north-ring-2026-e', rect: Object.freeze([44, 59, -100, -14]) }),
  // 서울역 앞: 율곡로 갈림목에서 광화문 쪽으로 비스듬히 가던 통일로 끝 (곧게 내린 의주로가 대신 · 남아 있으면 정리하며 의주로 끝이 그 위로 붙음)
  Object.freeze({ id: 'tongil-diagonal-early', rect: Object.freeze([-12.2, -6.8, -9.6, -2.2]) }),
  // 석촌호수 동쪽: 부지 옆을 바짝 지나던 하위 도로·송파대로 끝 (철길 안쪽으로 옮긴 석촌호수로가 대신 · 나란히 남으면 겹침 정리가 새 길을 깎음)
  Object.freeze({ id: 'seokchon-east-early', rect: Object.freeze([128, 131.6, 92.5, 108.5]) }),
  // 서울숲 서쪽 중랑천 둘레: 성수대교 북단에서 서울숲으로 들어가던 동부간선도로·잇는 길 (강변북로만 남김 · 하천 위쪽은 보행 다리)
  Object.freeze({ id: 'seoulforest', rect: Object.freeze([54, 67, 3, 18.5]) }),
  // 서울숲 동쪽 · 어린이대공원 서북쪽: 천호대로에서 내려와 어린이대공원 모서리를 돌던 하위 도로·연결로 (동부간선도로 끝 → 동일로는 곧게)
  Object.freeze({ id: 'childrenpark-nw', rect: Object.freeze([83.6, 92, 6.5, 15]) }),
  // 서울숲 남동쪽: 곧은 동일로(FIXED_ROADS)와 겹쳐 비스듬히 강변북로로 내려가던 옛 동일로
  Object.freeze({ id: 'seoulforest-se', rect: Object.freeze([70, 82, 15, 30]) }),
  // 숭례문 남쪽 · 남산 북쪽: 한강대로 끝에서 갈고리처럼 꺾여 숭례문 쪽으로 들어가던 짧은 길들 (남산을 돌아 내려가는 길로 바꿈)
  Object.freeze({ id: 'sungnyemun-hook', rect: Object.freeze([-2.4, 10, 6.5, 13.2]) }),
  // 옛 숭례문 부지: 부지를 지운 뒤에도 한강대로가 북쪽 2호선 철길까지 올라오지 않게 (시청 정류장 승강장 자리 · 남쪽 길 모양은 그대로)
  Object.freeze({ id: 'sungnyemun-site', rect: Object.freeze([-3.0, 2.0, 7.0, 11.0]) }),
  // 옛 광화문광장 자리 (광장을 경복궁 앞 큰길 바로 밑으로 올린 뒤 비운 잔디): 시청 앞에서 광장 쪽으로 올라오던 세종대로 토막이 다시 생기지 않게
  Object.freeze({ id: 'gwanghwamun-old-site', rect: Object.freeze([-7.0, 8.0, -7.0, 3.4]) }),
  // 강남역: 남부순환로 북쪽으로 ㄱ자로 튀어나왔던 강남대로 끝 · 경부고속도로로 꺾이던 잇는 길 (처음부터 잘라 트램 고가·승강장 높이가 같은 길로 정해지게)
  Object.freeze({ id: 'gangnamstn-north', rect: Object.freeze([48, 55, 100, 111]) }),
  // 옛 논현 가구점 · 성형외과 부지: 두 가게를 한 줄에 나란히 세운 뒤에도 길 모양은 그대로
  //  가구점 자리 → 올림픽대로 · 도산대로 · 경부고속도로 (강남 레이싱 코스)
  //  성형외과 자리 서쪽 ~ 가구점 문 앞 광장 → 테헤란로 끝에서 가구점 문 앞을 지나 서쪽 길로 가는 연결로가 생기지 않게 (동쪽 끝 x 47 은 트램 테헤란로 끝에 안 닿게)
  Object.freeze({ id: 'furniture-old-site', rect: Object.freeze([42, 50, 77, 84]) }),
  Object.freeze({ id: 'clinic-old-site', rect: Object.freeze([41, 47, 86, 95]) }),
  // 농부의마켓 정사각형 광장: 광장을 북쪽으로 넓히며 그 자리를 지나던 내부순환로 시작 구간 · 광장 북쪽에 남는 토막 · 광장 서쪽 입구 앞으로 들어오던 하위 도로 끝
  //  (서쪽으로 옮긴 내부순환로는 FIXED_ROADS 가 다시 놓음)
  //  2026-10-30 2차 지도 (references/map2-target.png): 광장을 16×16 으로 줄이며 남쪽 끝을 곧게 편 율곡로(z -20.3) 북쪽까지만
  Object.freeze({ id: 'gyeongdong-square', rect: Object.freeze([46.9, 60, -44, -21.6]) }),
  // 광장 남서 모서리 바로 바깥: 내부순환로 · 율곡로 갈림목에서 서쪽으로 가는 하위 도로가 모서리 울타리를 스치지 않게 (서쪽 길은 FIXED_ROADS 가 율곡로에서 갈라 놓음)
  Object.freeze({ id: 'gyeongdong-sw-corner', rect: Object.freeze([48.4, 52.4, -15.8, -13.85]) }),
]);

// 직접 놓는 차도 (섬 좌표 꺾은선): 잘라 낸 자리를 곧게 다시 잇는 길 · 끝은 정리 때 옮기지 않음 (roadSource snapNodes)
export const FIXED_ROADS = Object.freeze([
  // 한강대교 남단에서 곧게 남쪽으로 남부순환로까지 (관악구 · 비스듬히 가던 연결로 LATE_CLIPS hangang-br-s-diagonal 대신 · 2026-11-06)
  //  아래 끝은 남부순환로 (-20.8, 116) → (-7, 122.6) 위 x -12 자리
  Object.freeze({ name: '한강대로', points: Object.freeze([[-11.997, 94.178], [-11.997, 120.21]]) }),
  // 2026-10-29 지도 정리 (references/map-target.png · 목표 지도의 회색 길 가운데를 섬 좌표로 읽음 · ROAD_CUTS *-2026 자리)
  //  외곽 순환도로: 강변북로(난지 북쪽)에서 월드컵경기장 남쪽을 지나 북동쪽으로 크게 돌아 팔각정 북쪽 → 동쪽 성북 남북 길까지
  //   팔각정 북쪽은 목표보다 2칸 북쪽 (언덕 대지가 평평하게 · terrainHeight 비탈 한도)
  Object.freeze({ name: '외곽순환로', points: Object.freeze([[-64.9, -6.5], [-59.6, -10], [-56.9, -14], [-54.2, -18], [-50.2, -22], [-45.5, -26], [-41, -30], [-36.5, -32.6], [-33, -34.6], [-29.6, -39.5], [-26, -45], [-24, -47.4], [-20, -51], [-16, -54], [-12, -56.5], [-8, -59.6], [-4, -63.5], [0, -65.6], [6, -67.4], [12, -67.6], [16, -66.6], [20, -64.6], [24, -62.6], [28, -60.3], [32, -58.9], [36, -57], [40, -55.8], [44.8, -55.5]]) }),
  //  외곽 순환도로에서 갈라져 남동쪽으로 경복궁 서남쪽 갈림목까지
  Object.freeze({ name: '통일로', points: Object.freeze([[-33, -34.6], [-29.2, -30], [-26.2, -26], [-23, -22], [-20.5, -20.5]]) }),
  //  갈림목에서 남쪽으로 홍대 동쪽을 지나 마포대교 북단까지 (옛 의주로 · 마포대로 대신) · 홍대 미용실과 놀이터 사이 3칸 틈으로
  Object.freeze({ name: '마포대로', points: Object.freeze([[-20.5, -20.5], [-19.9, -18], [-20.6, -14], [-21.5, -10], [-22.7, -6], [-23.6, -2], [-24.4, 2], [-25.4, 6], [-27.4, 10], [-27.7, 14], [-28.5, 18], [-29.4, 22], [-29.8, 24.1]]) }),
  //  경복궁 앞(광화문광장 북쪽) 동서 큰길: 갈림목에서 곧게 동쪽으로 → 농부의마켓 남쪽 끝을 지나 중랑천 다리 → 동부간선도로 사거리 → 동쪽 바닷가에서 남쪽으로 휘어 천호대로에 합류
  //   2026-10-30 2차 지도 (references/map2-target.png): 농부의마켓 남쪽에서 남동쪽 서울숲으로 꺾이던 길(내부순환로 · 천호대로 토막, LATE_CLIPS yulgok-diagonal-2026)을 빼고 일직선
  Object.freeze({ name: '율곡로', points: Object.freeze([[-20.5, -20.5], [24, -20.3], [46.5, -20.3], [79.4, -20.3], [91.8, -20.3], [102, -20.3], [106.5, -18.6], [110.4, -14.4], [112.6, -8], [113.3, -1], [113.5, 5]]) }),
  //  성북 남북 길: 율곡로에서 곧게 북쪽으로 외곽 순환도로를 지나 도봉(운전면허시험장 동쪽 고리)까지
  Object.freeze({ name: '도봉로', points: Object.freeze([[46.5, -20.3], [46.2, -24], [45.6, -28], [45.6, -40], [46, -44], [45.6, -48], [44.7, -52], [44.8, -55.5], [44.7, -60], [44.9, -64], [45.3, -68], [45.8, -72], [46.6, -76], [47, -80], [47.4, -84], [47.8, -88], [49.6, -92], [51.1, -96], [52.6, -100], [54.1, -104], [55.6, -108], [57.6, -110], [60, -111.4], [64.051, -114.11]]) }), // 북쪽 끝은 동부간선도로 · 도봉 고리 갈림목
  //  도봉로 남쪽: 율곡로 사거리에서 곧게 내려와 청계천 다리 · 2호선 고가 밑을 지나 성수대교 북단까지 (2026-10-30 2차 지도)
  Object.freeze({ name: '왕십리로', points: Object.freeze([[46.5, -20.3], [46.5, -12], [46.6, -4], [47.6, 3], [49.6, 9.5], [51.6, 15], [53, 19]]) }),
  // 잠실역 사거리: 양재대로에서 잠실역 옆 · 롯데월드 남쪽(석촌호수 북쪽)을 지나 잠실대교 남단 길까지 (롯데·올림픽공원 출입구 연결로가 없어져 역 둘레에 차도가 없던 곳)
  Object.freeze({ name: '올림픽로', points: Object.freeze([[138, 79.5], [129.5, 84.5], [124, 86.6], [107.4, 86.5]]) }),
  // 잠실대교 남단: 다리 방향 그대로 내려와 롯데월드몰 쪽으로 꺾이지 않고 서쪽(남부순환로)으로 부드럽게 휨 (예전 다리 끝 연결로 대신)
  // 코엑스 동쪽: 탄천을 건넌 뒤 같은 방향으로 남부순환로까지 잇는다 (옛 끝 93.5,98.2는 철길 앞에서 끊김).
  Object.freeze({ name: '잠실로', keepCurve: true, points: Object.freeze([[109.978, 77.891], [110.6, 82], [109.6, 84.8], [107.4, 86.5], [103, 89.8], [97, 95], [93.5, 98.2], [92.878, 98.79], [92.272, 99.382], [91.661, 99.95], [91.025, 100.469], [90.342, 100.912], [89.591, 101.255], [88.75, 101.472], [87.8, 101.537]]) }),
  // 천호대로: 곧게 온 율곡로 끝(동쪽 바닷가)에서 천호대교 북단까지 (2026-10-30 2차 지도: 서울숲 동쪽 갈림목에서 동쪽으로 돌던 앞부분은 뺌)
  Object.freeze({ name: '천호대로', points: Object.freeze([[113.5, 5], [114.2, 11], [112.442, 18.038]]) }),
  // 양화대교 남단: 서부간선도로 끝을 다리 끝 옆구리가 아닌 서쪽에서 올림픽대로에 T자로
  Object.freeze({ name: '서부간선도로', points: Object.freeze([[-80.2, 63.9], [-81.4, 57.2]]) }),
  // 언주로: 코엑스 남서쪽에서 끊겼던 토막을 남부순환로까지 곧게 (한 줄로)
  Object.freeze({ name: '언주로', points: Object.freeze([[64.5, 103.6], [65, 109.1]]) }),
  // 광화문: 경복궁 남쪽 담을 따라 통일로에서 동쪽으로 가로지르는 길 (광장은 그 남쪽 · 흥인지문·DDP 북쪽을 지나 동쪽 하위 도로까지)
  // 석촌호수 동쪽: 부지 옆을 바짝 지나던 길을 철길 안쪽을 따라 바깥으로 (남쪽 송파대로 → 올림픽로 끝 · LATE_CLIPS seokchon-east)
  Object.freeze({ name: '석촌호수로', points: Object.freeze([[130.5, 112.63], [130.3, 108], [130.4, 104.5], [130.9, 99.6], [132.7, 96.1], [134.1, 92.4], [134.8, 89], [135.6, 85], [138, 79.5]]) }),
  // 가산 안양천 다리: 철길 밑 남부순환로 → 다리 → 고척돔 동쪽 안양천가 → 서부간선도로까지 한 곡선 (오각형·ㄹ자 대신 · LATE_CUTS·LATE_CLIPS gasan-pentagon · anyang-zigzag)
  //  다리 위에 갈림목이 없게 한 길로 (두 길이 다리 위에서 만나면 난간·끝기둥이 두 토막으로 겹침)
  Object.freeze({ name: '안양천로', points: Object.freeze([[-72.98, 119.07], [-78.5, 120], [-83.68, 121.29], [-87.2, 120.4], [-88.6, 117.5], [-88.4, 113], [-88.9, 109], [-90.6, 104.5], [-90.9, 100], [-87.3, 91.71]]) }),
  // 서울숲 동쪽 곧은 길: 천호대로(동부간선도로 끝)에서 숲 동쪽 가장자리를 따라 곧게 남쪽 강변북로까지 (끝은 강변북로에 이어 붙음 · 길 동쪽은 어린이대공원 · 성수동)
  Object.freeze({ name: '동일로', points: Object.freeze([[85.8, 1.9], [83, 6.5], [83, 24.6], [83, 32.6]]) }),
  // (2026-10-30 2차 지도: 어린이대공원과 성수동 사이 동일로 → 강변북로 아차산로는 뺌)
]);

// 다 만든 뒤 빼는 길 (섬 좌표 직사각형): 강변도로를 이은 뒤 이 안에만 있는 일반 길(강변도로·한강 다리·직접 놓는 길 빼고)을 뺌
//  처음부터 자르면 끊긴 다리 끝에 연결로가 새로 나며 정리 순서가 바뀌어 먼 곳 길까지 달라짐 → 마지막에
export const LATE_CUTS = Object.freeze([
  // 2026-10-29 지도 정리: 새 길을 이으며 저절로 생기던 길 — 서대문을 가로질러 외곽 순환도로와 마포대로를 잇는 길 · 홍대 남쪽 강변북로와 겹쳐 계단처럼 가던 양화대교 북쪽 끝 연결로
  Object.freeze({ id: 'seodaemun-link-2026', rect: Object.freeze([-60.5, -22, -10.5, -2]) }),
  Object.freeze({ id: 'hongdae-south-connector-2026', rect: Object.freeze([-61, -6, 14, 38]) }),
  // 잠실대교 북단 ~ 천호대교 북단: 강변북로와 나란히 두 갈래로 가던 하위 도로 (강변북로 하나로)
  Object.freeze({ id: 'jamsil-cheonho-n', rect: Object.freeze([101, 113, 17.5, 34]) }),
  // 잠실야구장 옆 2호선 밑: 남부순환로·영동대로 사이에 세모로 돌던 잇는 길 둘 (한 길로)
  Object.freeze({ id: 'ballpark-triangle', rect: Object.freeze([75.5, 84, 94.5, 102.3]) }),
  // 잠실대교 남쪽 끝 연결로 (잠실로로 바꿈) · 천호대교 북단 옆 짧은 잇는 길 (천호대로를 돌림)
  Object.freeze({ id: 'jamsil-s-connector', rect: Object.freeze([93, 112, 77.5, 99]) }),
  Object.freeze({ id: 'cheonho-n-link', rect: Object.freeze([107.5, 113, 15.5, 18.5]) }),
  // 성수대교 북쪽 끝 연결로: 강변북로 바로 북쪽에 나란히 두 겹으로 가던 길
  Object.freeze({ id: 'seongsu-n-connector', rect: Object.freeze([12.5, 54, 18, 22]) }),
  // 가양대교 북쪽 끝 연결로 (내부순환로를 강변북로에 삼거리로) · 양화대교 남단 지그재그 잇는 길 (서부간선도로 끝은 올림픽대로에 T자로 저절로 붙음)
  Object.freeze({ id: 'gayang-n-connector', rect: Object.freeze([-85, -61, -16, -4.5]) }),
  Object.freeze({ id: 'yanghwa-s-link', rect: Object.freeze([-78.5, -75, 59, 63]) }),
  // 성북구 갈림목 옆 비스듬한 잇는 길
  Object.freeze({ id: 'seongbuk-diagonal', rect: Object.freeze([48.5, 60.5, -53.6, -45.5]) }),
  // 강남 언주로·남부순환로 사거리: 북동쪽 모서리를 비스듬히 질러 세모를 만들던 잇는 길 (사거리만)
  // 가산 안양천 다리 동쪽 오각형의 남쪽 두 변 (시흥대로 토막 · 서부간선도로 끝을 잇던 하위 도로)
  Object.freeze({ id: 'gasan-pentagon-s', rect: Object.freeze([-79, -68.5, 118, 129.5]) }),
  // 홍대: 인형뽑기 옛 자리 남쪽에서 북쪽 내부순환로로 가던 잇는 길 (홍대 거리를 한 줄로 옮기며 뺌 · 양 끝은 양화로·내부순환로라 막다른 끝 없음)
  Object.freeze({ id: 'hongdae-west-link', rect: Object.freeze([-58.2, -48.8, -5.4, 8.3]) }),
  Object.freeze({ id: 'eonju-triangle', rect: Object.freeze([63, 72.5, 101, 106.5]) }),
  // 2026-10-30 2차 지도: 왕십리로에서 옛 내부순환로 끝(농부의마켓 남동쪽)으로 가던 잇는 길 (내부순환로를 빼서 막다른 길)
  Object.freeze({ id: 'yulgok-old-link-2026', rect: Object.freeze([46, 54, -14.5, -12.5]) }),
]);

// 다 만든 뒤 길의 일부만 잘라 냄 (이름이 names 인 일반 길에서 rect 안 구간) · 잘린 끝이 직접 놓는 길 꼭짓점 1.5칸 안이면 그 점에 붙임
export const LATE_CLIPS = Object.freeze([
  // 한강대교 남단 · 관악구: 다리 끝에서 남서쪽으로 비스듬히 남부순환로까지 내려가던 연결로 (다리에서 곧게 내려가는 한강대로 FIXED_ROADS 가 대신 · 2026-11-06)
  Object.freeze({ id: 'hangang-br-s-diagonal', names: Object.freeze(['연결로 (한강대교 남쪽 끝)']), rect: Object.freeze([-27.5, -15.5, 90.5, 115.5]) }),
  // 2026-10-29 지도 정리: 새 성북 남북 길(직접 놓는 도봉로)과 겹쳐 남는 옛 도봉로 북쪽 토막 · 옛 내부순환로 성북 토막 (농부의마켓 서쪽에 직접 놓던 옛 내부순환로 · 하위 도로는 새 도봉로가 대신)
  Object.freeze({ id: 'dobong-old-2026', names: Object.freeze(['도봉로']), rect: Object.freeze([52, 66, -115, -100]) }),
  Object.freeze({ id: 'seongbuk-dup-2026', names: Object.freeze(['내부순환로']), rect: Object.freeze([44.5, 48.5, -50, -19]) }),
  //  남산 둘레: 한강대로 · 남산 남쪽 하위 도로 · 녹사평대로 윗부분 (남산 · 광화문 둘레에 차도 없음 · 시청역은 걸어서 · 새 마포대로가 가까이)
  //   (ROAD_CUTS 로 지우면 시청 · 홍대입구 역 출구가 부지 칸이 되어 도로를 못 찾음 → 다 만든 뒤 잘라 냄)
  Object.freeze({ id: 'namsan-2026', names: Object.freeze(['한강대로', '녹사평대로', '실제 하위 도로', '인공 연결로', '통일로', '마포대로', '신촌로']), rect: Object.freeze([-16, 34, -14, 33]) }),
  //   남산 남쪽 한강대로 · 녹사평대로 나머지 (강변북로까지 · 위가 잘려 막다른 토막이 됨)
  Object.freeze({ id: 'namsan-south-2026', names: Object.freeze(['한강대로', '녹사평대로']), rect: Object.freeze([-16, 34, 32, 47]) }),
  //   옛 내부순환로 남쪽 끝 (난지 북쪽 강변북로에서 서대문 쪽 · 새 외곽 순환도로가 대신)
  Object.freeze({ id: 'naebu-old-2026', names: Object.freeze(['내부순환로']), rect: Object.freeze([-63, -40, -14, -2]) }),
  //  홍대 뒤(북쪽): 양화로 · 신촌로 · 옛 마포대로 · 옛 통일로 끝 (홍대 남쪽 강변북로와 새 마포대로가 대신)
  Object.freeze({ id: 'hongdae-north-2026', names: Object.freeze(['양화로', '신촌로', '마포대로', '통일로', '실제 하위 도로', '인공 연결로']), rect: Object.freeze([-62, -16, -14, 29]) }),
  // 서울숲 동쪽: 천호대로·동일로 갈림목을 비스듬히 가로질러 숲 쪽으로 갈고리처럼 꺾이던 동부간선도로 끝
  Object.freeze({ id: 'forest-east-hook', names: Object.freeze(['동부간선도로']), rect: Object.freeze([78, 85.6, 1.95, 12]) }),
  // 2026-10-30 2차 지도: 농부의마켓 남쪽에서 서울숲 동쪽 갈림목으로 비스듬히 내려가던 내부순환로 · 천호대로 (곧게 편 율곡로가 대신)
  Object.freeze({ id: 'yulgok-diagonal-2026', names: Object.freeze(['내부순환로', '천호대로']), rect: Object.freeze([52, 86.5, -14.5, 2.6]) }),
  //  아차산로를 빼며 천호대교 북단 옆에 되접혀 남던 옛 천호대로 토막
  Object.freeze({ id: 'cheonho-n-fold-2026', names: Object.freeze(['천호대로']), rect: Object.freeze([104, 112.3, 15.5, 26]) }),
  // 어린이대공원 북동쪽: 공원 모서리를 스치던 옛 천호대로 (철길 바깥으로 돌린 천호대로가 대신)
  Object.freeze({ id: 'childrenpark-ne', names: Object.freeze(['천호대로']), rect: Object.freeze([85.9, 111, 1.0, 17]) }),
  // 양화대교 남단: 다리 끝 서쪽으로 둥글게 튀어나왔다 돌아오는 잇는 길 (서부간선도로 끝은 올림픽대로에 T자)
  Object.freeze({ id: 'yanghwa-s-bulge', names: Object.freeze(['실제 하위 도로', '서부간선도로']), rect: Object.freeze([-80, -74.5, 58.5, 64]) }),
  // 이태원 서쪽: 소월로 옆으로 나란히 올라가다 갈고리처럼 꺾여 붙던 녹사평대로 끝 (소월로 끝 삼거리에서 끝남)
  // 석촌호수 동쪽: 부지 옆을 바짝 지나던 옛 길 (철길 옆으로 옮긴 양재대로가 대신)
  Object.freeze({ id: 'seokchon-east', names: Object.freeze(['양재대로', '실제 하위 도로']), rect: Object.freeze([127.5, 138.5, 79, 108.5]) }),
  // 가산 안양천 다리 동쪽 오각형의 나머지 변 (다리에서 곧게 낸 남부순환로가 대신)
  Object.freeze({ id: 'gasan-pentagon', names: Object.freeze(['실제 하위 도로', '남부순환로', '서부간선도로']), rect: Object.freeze([-83.2, -73.3, 116.5, 130]) }),
  // 고척돔 동쪽 안양천가 지그재그 (곧게 편 안양천로가 대신)
  Object.freeze({ id: 'anyang-zigzag', names: Object.freeze(['실제 하위 도로']), rect: Object.freeze([-92, -84.2, 92.5, 121.6]) }),
  Object.freeze({ id: 'noksapyeong-hook', names: Object.freeze(['녹사평대로']), rect: Object.freeze([9.5, 13, 24.5, 30.3]) }),
  // 중랑장미공원 서쪽 중랑천: 동부간선도로에서 지천을 두 번 건너 고리처럼 돌던 화랑로·북부간선도로 다리와 그 사이 하위 도로 (동부간선도로 하나로)
  Object.freeze({ id: 'rosepark-stream-loop', names: Object.freeze(['화랑로', '북부간선도로', '실제 하위 도로']), rect: Object.freeze([78.5, 88.3, -66.5, -55.4]) }),
  // 성수대교 남단: 다리 끝에서 강가를 따라 서쪽으로 돌아 도산대로와 고리를 만들던 올림픽대로 토막 (도산대로 하나로 곧게 · 2026-11-01)
  //  riverside: 강변도로도 자름 (roadSource.lateClip)
  Object.freeze({ id: 'seongsu-s-loop', names: Object.freeze(['올림픽대로']), riverside: true, rect: Object.freeze([43.6, 54, 62, 70.2]) }),
  //  다리가 없어져 지천 앞에서 끊기는 북부간선도로 나머지 (내부순환로 갈림목까지)
  Object.freeze({ id: 'rosepark-bukbu-stub', names: Object.freeze(['북부간선도로']), rect: Object.freeze([57, 79, -56, -44]) }),
]);

// 다 만든 뒤 갈림목 하나를 다른 갈림목으로 합침 (from 에 닿는 모든 길 끝·꼭짓점을 to 로 · 없으면 안 옮김) · drop 꼭짓점은 지움 · 길이가 없어진 길은 뺌
export const LATE_MERGES = Object.freeze([
  // 양화대교 북단: 양화로 첫 꼭짓점이 강변북로와 16° 로 붙어 나가 쐐기 정리가 3칸 옆에서 두 번 갈라지게 만들던 곳
  //  → 꼭짓점을 빼서 양화로가 다리 끝에서 곧장 북동쪽으로 · 다리 끝 한 점에서 네 갈래 (다리 · 강변북로 북·동 · 양화로)
  // 석촌호수 남동쪽 철길 밑: 정리하며 2칸 동쪽으로 밀린 석촌호수로·하위 도로 갈림목을 송파대로 자리로 (ㄹ자 꺾임 없이)
  Object.freeze({ id: 'seokchon-se-node', from: Object.freeze([132.925, 112.632]), to: Object.freeze([130.5, 112.63]), drop: Object.freeze([Object.freeze([130.5, 112.5])]) }),
  // 가산 안양천 다리 동쪽: 철길 앞에서 끊긴 남부순환로 끝을 다리에서 온 길 끝에 이음 (한 길로)
  Object.freeze({ id: 'gasan-join', from: Object.freeze([-73.216, 119.113]), to: Object.freeze([-78.182, 119.946]) }),
  // 이태원 서쪽: 잘라 낸 녹사평대로 끝이 소월로 끝으로 되접히던 꼭짓점
  Object.freeze({ id: 'noksapyeong-end', drop: Object.freeze([Object.freeze([9.903, 30.819])]) }),
  Object.freeze({ id: 'yanghwa-n-cross', drop: Object.freeze([Object.freeze([-58.054, 14.857])]) }),
  // 성수대교 남단 고리(LATE_CLIPS seongsu-s-loop)를 자른 뒤 도산대로 갈림목에 0.7칸 남는 올림픽대로 토막
  Object.freeze({ id: 'seongsu-s-loop-stub', drop: Object.freeze([Object.freeze([43.483, 69.81])]) }),
]);

export const inRoadCut = (x, z) => ROAD_CUTS.some(({ rect: [x0, x1, z0, z1] }) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 옮긴 지천을 차도가 건너는 자리 (섬 좌표 꺾은선): 실제 하위 도로처럼 잇는 길이 이 위로만 지천을 짧은 다리로 건넘
//  실제 다리 자리는 경위도 원본(shared/seoul-roads-minor.src.json)에 있지만, 지천을 옮긴 곳은 그 자리가 물 밖이 되어 따로 둠
export const STREAM_ROAD_CROSSINGS = Object.freeze([
  // 샛강을 남쪽으로 옮김 (seoulMap STREAMS): 여의대로 자리 — 마포대교 남단에서 여의도를 지나 은행·노량진수산시장 사이로 남쪽 동네
  Object.freeze([[-45.6, 74], [-45.6, 90]]),
]);
