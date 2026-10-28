// 경동시장 진열품 크기 (모델 단위 · 배율 1.5 전): 진열 자리(gyeongdongWares) · 검사 몸통 · 모델(gyeongdongWareModels)이 같이 씀
//  모델은 이 크기 안에 들어가게 만든다 (검사 몸통 = 이 크기)
export const WARE_SIZE = Object.freeze({
  fruit: Object.freeze({ apple: { r: 0.05 }, pear: { r: 0.052 }, tangerine: { r: 0.04 }, persimmon: { r: 0.046 }, peach: { r: 0.048 } }),
  // 꽃송이: r = 송이를 감싸는 공 · lift = 줄기 끝에서 송이 가운데까지 (r 배)
  bloom: Object.freeze({ tulip: { r: 0.05, lift: 0.9 }, hyacinth: { r: 0.064, lift: 1 }, daisy: { r: 0.06, lift: 0.3 }, pompom: { r: 0.053, lift: 0.9 }, cosmos: { r: 0.064, lift: 0.3 } }),
  bouquet: { len: 0.42, r: 0.06 },
  cabbage: { r: 0.07, h: 0.24 }, radish: { r: 0.036, h: 0.2 }, onion: { r: 0.04, len: 0.6 }, pepper: { len: 0.062, r: 0.0095 }, pumpkin: { r: 0.1 },
  pollack: { len: 0.2, r: 0.03 }, anchovy: { len: 0.045, w: 0.012, h: 0.009 }, gim: { w: 0.2, h: 0.03, d: 0.2 }, squid: { w: 0.14, h: 0.01, d: 0.24 },
  garae: { len: 0.2, r: 0.019 }, kkul: { r: 0.021 }, injeolmi: { w: 0.045, h: 0.03 }, mujigae: { w: 0.07, h: 0.036, d: 0.06 }, pack: { w: 0.2, h: 0.07, d: 0.14 },
  broom: { len: 0.5, r: 0.07 }, ladle: { len: 0.3, r: 0.045 }, spoonset: { w: 0.16, h: 0.02, d: 0.06 }, mat: { r: 0.034, h: 0.72 },
});
