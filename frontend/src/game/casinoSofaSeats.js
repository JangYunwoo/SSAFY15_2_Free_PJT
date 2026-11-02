import { CASINO_DESIGN_LOUNGE, DECO_LOUNGE_SHIFT_X } from './casinoDesign.js';
import { PERSON_CLEAR, pickStandSpot } from './seatStand.js';

export function casinoSofaSeats(design) {
  if (!['deco', 'salon', 'palace'].includes(design)) return [];
  const shiftX = design === 'deco' ? DECO_LOUNGE_SHIFT_X : 0;
  return CASINO_DESIGN_LOUNGE.filter(collider => collider.shape !== 'circle').flatMap((sofa, sofaIndex) => {
    const centerX = (sofa.x0 + sofa.x1) / 2 + shiftX, centerZ = (sofa.z0 + sofa.z1) / 2;
    const turn = sofaIndex === 0 ? 0 : Math.PI, cosine = Math.cos(turn), sine = Math.sin(turn);
    const localZ = design === 'deco' ? -.09 : 0;
    const worldPoint = (x, z) => [centerX + x * cosine + z * sine, centerZ - x * sine + z * cosine];
    return [-1.72, 0, 1.72].map((localX, cushionIndex) => {
      const [x, z] = worldPoint(localX, localZ);
      const front = worldPoint(localX + (localX === 0 ? 1 : 0), localZ - 1.3);
      const id = `casino-sofa-${sofaIndex + 1}-${cushionIndex + 1}`;
      return { kind: 'casino-sofa', id, x: front[0], z: front[1], r: .9, label: '소파에 앉기',
        seat: { id, x, z, yaw: (turn + Math.PI) % (2 * Math.PI), seatTop: design === 'deco' ? .695 : .775,
          away: [-sine, -cosine], front } };
    });
  });
}

export function sofaSeatAvailable(seat, people = []) {
  return !people.some(([x, z]) => Math.hypot(x - seat.x, z - seat.z) < PERSON_CLEAR);
}

export function sofaStandSpot(seat, saved, canWalk, people = []) {
  const free = (x, z) => canWalk(x, z) && !people.some(([px, pz]) => Math.hypot(px - x, pz - z) < PERSON_CLEAR);
  const point = pickStandSpot({ seat: [seat.x, seat.z], away: seat.away, front: seat.front, saved }, free);
  return free(...point) ? point : null;
}
