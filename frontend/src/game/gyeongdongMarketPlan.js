export const GYEONGDONG_MARKET_PLAN = Object.freeze({
  bounds: Object.freeze({ x0: -7.5, x1: 7.5, z0: -2.55, z1: 2.55 }),
  entrance: Object.freeze([-7.35, 0]),
  fruitSeller: Object.freeze([-5.35, -1.05]),
  stalls: Object.freeze([
    { id: 'fruit', name: '청과', x: -5.3, z: -2.0, side: -1, awning: ['#ed8a3d', '#fff1d6'] },
    { id: 'vegetable', name: '채소', x: -2.8, z: -2.0, side: -1, awning: ['#4eaa66', '#f7fff4'] },
    { id: 'herb', name: '약재', x: -0.3, z: -2.0, side: -1, awning: ['#c94e46', '#fff5e8'] },
    { id: 'dry', name: '건어물', x: 2.2, z: -2.0, side: -1, awning: ['#5aa8d6', '#f5fbff'] },
    { id: 'ricecake', name: '떡', x: -4.0, z: 2.0, side: 1, awning: ['#d95b68', '#fff3ef'] },
    { id: 'flower', name: '꽃', x: -1.45, z: 2.0, side: 1, awning: ['#8a6bc7', '#fff8ef'] },
    { id: 'sundry', name: '잡화', x: 1.1, z: 2.0, side: 1, awning: ['#d4a137', '#fff7df'] },
  ]),
  pottery: Object.freeze({ x: 1.0, z: 0 }),
  food: Object.freeze({ x: 5.15, z: 1.45 }),
  features: Object.freeze({ merchants: 7, foodCarts: 2, tables: 3, tableSeats: 9, vendingMachines: 2, stringBulbs: 30, flagColors: 5 }),
  clearAisleHalfWidth: 0.72,
});
