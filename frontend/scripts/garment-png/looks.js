// 미리보기 코디 (참고 사진 1 · 2번): 아이템 id · 머리
export const LOOKS = {
  gray: { hat: 'cap_newsboy_mustard', top: 'shirt_suspender_gray', bottom: 'skirt_check_gray', stocking: 'tights_gray', shoes: 'shoes_moccasin_camel', hairStyle: 'bubble', hair: '#5f5a58' },
  navy: { hat: 'boater_brown', faceAcc: 'glasses_round', top: 'shirt_suspender_navy', bottom: 'skirt_long_navy', shoes: 'shoes_black_mary', hairStyle: 'bob', hair: '#8a4b3a' },
  bomberKhaki: { hat: 'beanie_black', faceAcc: 'glasses_round', outer: 'bomber_khaki', top: 'knit_cable_red', bottom: 'shorts_cargo_brown', socks: 'socks_line_color', shoes: 'shoes_hightop_khaki', hairStyle: 'short', hair: '#8f9196' },
  bomberGreen: { hat: 'cap_green', faceDeco: 'bandage_both', outer: 'bomber_green', top: 'knit_cable_red', bottom: 'jeans_ripped_charcoal', shoes: 'shoes_low_gray', hairStyle: 'short', hair: '#8f9196' },
  // 브라운 무스탕 코디 (참고 사진: 모자 · 재킷 · 바지 · 양말 · 신발) · 아이템마다
  mustang: { hat: 'earflap_knit_brown', outer: 'mustang_brown', top: 'tee', bottom: 'pants_check_cropped_beige', socks: 'socks_rib_crew_white', shoes: 'shoes_penny_loafer_beige', hairStyle: 'short', hair: '#3a2a24' },
  mustangJacket: { outer: 'mustang_brown', hairStyle: 'bob', hair: '#3a2a24' },
  mustangPants: { bottom: 'pants_check_cropped_beige', socks: 'socks_rib_crew_white', shoes: 'shoes_penny_loafer_beige', hairStyle: 'short', hair: '#3a2a24' },
  mustangFeet: { view: 'feet', bottom: 'pants_check_cropped_beige', socks: 'socks_rib_crew_white', shoes: 'shoes_penny_loafer_beige' },
  mustangHat: { view: 'hat', hat: 'earflap_knit_brown', hairStyle: 'bob', hair: '#3a2a24' },
  mustangHatTwin: { view: 'hat', hat: 'earflap_knit_brown', hairStyle: 'twintail', hair: '#3a2a24' },
  // 침착 패치 캡: 머리 · 모자 크게 (짧은 머리 · 긴 머리 + 선글라스 · 양갈래)
  chimchak: { view: 'hat', hat: 'cap_chimchak_patch', hairStyle: 'short', hair: '#1f1d1f' },
  chimchakLong: { view: 'hat', hat: 'cap_chimchak_patch', faceAcc: 'sunglasses_brown', hairStyle: 'long', hair: '#1f1d1f' },
  chimchakTwin: { view: 'hat', hat: 'cap_chimchak_patch', hairStyle: 'twintail', hair: '#1f1d1f' },
  // 발표자 등장: 프로펠러 무지개 볼캡 + 빨간테 레트로 선글라스 (머리 · 모자 크게 · 짧은 머리 · 긴 머리)
  presenterCap: { view: 'hat', hat: 'cap_propeller_rainbow', faceAcc: 'sunglasses_red_oval', hairStyle: 'short', hair: '#1f1d1f' },
  presenterCapLong: { view: 'hat', hat: 'cap_propeller_rainbow', faceAcc: 'sunglasses_red_oval', hairStyle: 'long', hair: '#3a2a24' },
  // 동글 마커 수염: 얼굴을 크게 (앞 · 뒤 · 옆) · 참고 사진처럼 검은 단발
  'preview-acc-marker-mustache': { view: 'face', faceDeco: 'mustache_marker', hairStyle: 'bob', hair: '#1f1d1f' },
  // 곰돌이 귀 후드 · 라벤더 스트라이프 원피스 · 크리스탈 펜던트 · 테디베어 · 화이트 니삭스 (재사용) · 베이지 앵클부츠
  teddyHood: { hat: 'hood_bear_gray', onepiece: 'dress_stripe_lavender', neckAcc: 'necklace_crystal_pendant', socks: 'socks_white_knee', shoes: 'shoes_bootie_beige', handAcc: 'doll_teddy_beige', hairStyle: 'bob', hair: '#2e2433' },
  // 크롭 수영복 원피스 3벌 (앞 · 뒤 · 옆 · 꼬리)
  swimGingham: { onepiece: 'swim_gingham_tail_green', hairStyle: 'bob', hair: '#a8562e' },
  swimDot: { onepiece: 'swim_dot_bunny_tail_black', hairStyle: 'buns', hair: '#e88aa8' },
  swimSailor: { onepiece: 'swim_sailor_duck_tail_blue', hairStyle: 'twintail', hair: '#3ea89a' },
  // 파랑 물고기 모자: 머리 · 모자 크게 (갈색 머리 + 동그란 안경 · 양갈래)
  fishHood: { view: 'hat', hat: 'hood_fish_blue', faceAcc: 'glasses_round', hairStyle: 'short', hair: '#6b4226' },
  fishHoodTwin: { view: 'hat', hat: 'hood_fish_blue', hairStyle: 'twintail', hair: '#6b4226' },
  // 화이트 양 뿔 모자 · 브라운 곰 모자 (참고 사진: 금발 앞머리 · 갈색 재킷은 빼고 모자만)
  ramHood: { view: 'hat', hat: 'hood_ram_white', hairStyle: 'short', hair: '#e8cf86' },
  bearHood: { view: 'hat', hat: 'hood_bear_brown', hairStyle: 'short', hair: '#e8cf86' },
  ramHoodLong: { view: 'hat', hat: 'hood_ram_white', hairStyle: 'twintail', hair: '#e8cf86' },
  // 체리 티 코디: 전체 · 아이템마다 (검은 단발 · 백팩은 긴 머리로 헤어 겹침도)
  cherry: { top: 'tee_cherry_yellow', bottom: 'skirt_denim_mini', shoes: 'shoes_canvas_black', bag: 'backpack_charcoal', hairStyle: 'bob', hair: '#1f1d1f' },
  cherryTee: { top: 'tee_cherry_yellow', hairStyle: 'bob', hair: '#1f1d1f' },
  cherrySkirt: { bottom: 'skirt_denim_mini', hairStyle: 'bob', hair: '#1f1d1f' },
  cherryShoes: { view: 'feet', shoes: 'shoes_canvas_black', bottom: 'skirt_denim_mini', hairStyle: 'bob', hair: '#1f1d1f' },
  cherryBag: { bag: 'backpack_charcoal', top: 'tee_cherry_yellow', hairStyle: 'long', hair: '#1f1d1f' },
  // 흘려도 티 안나는 티 코디: 전체 · 아이템마다 (두건 · 선글라스는 얼굴 크게) · 어깨 기장 머리 (참고 사진처럼 옆 · 뒷머리가 두건 아래로)
  sauce: { hat: 'bandana_charcoal', faceAcc: 'sunglasses_orange_mirror', top: 'tee_heullyeodo_white', bottom: 'pants', hairStyle: 'long', hair: '#1f1d1f' },
  sauceTee: { top: 'tee_heullyeodo_white', hairStyle: 'short', hair: '#1f1d1f' },
  sauceBandana: { view: 'face', hat: 'bandana_charcoal', hairStyle: 'long', hair: '#1f1d1f' },
  sauceShades: { view: 'face', faceAcc: 'sunglasses_orange_mirror', hat: 'bandana_charcoal', hairStyle: 'short', hair: '#1f1d1f' },
  // 노란 우비 · 노란 장우산 (앞 · 뒤 · 옆 · 우산은 든 모습)
  raincoat: { outer: 'raincoat_yellow', top: 'tee', bottom: 'pants', hairStyle: 'bob', hair: '#3a2a24' },
  umbrella: { view: 'tall', outer: 'raincoat_yellow', handAcc: 'umbrella_yellow', hairStyle: 'bob', hair: '#3a2a24' },
};
