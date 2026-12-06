import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { GANGWON_CROWD_SPOTS, GANGWON_CASINO_WALK_ROUTES, stepCasinoWalker } from './gangwonCrowdLayout.js';

const COLORS = ['#ef78a5', '#66b9d3', '#e6b65d', '#9ac579', '#a995db', '#eb8d65', '#75c8aa'];
const HAIR = ['#31222b', '#81513c', '#2c343a', '#b77c55', '#493b65'];
const SKIN = ['#f4c9a7', '#dba27f', '#b87961', '#eac5a8'];
const SWIM_DRESSES = ['swim_gingham_tail_green', 'swim_dot_bunny_tail_black', 'swim_sailor_duck_tail_blue'];
const SWIM_TRUNKS = ['swim_trunks_stripe_navy', 'swim_trunks_palm_teal', 'swim_trunks_hibiscus_coral', 'swim_trunks_sideline_red'];
const look = (index, water) => ({ ...npcLook({
  shirt: COLORS[index % COLORS.length],
  pants: ['#26344e', '#f3e4d4', '#39475a'][index % 3],
  hair: HAIR[index % HAIR.length], skin: SKIN[index % SKIN.length],
  hairStyle: index % 3 ? 'short' : 'bob',
}), ...(water ? index % 2
  ? { gender: 'm', top: 'tee', bottom: SWIM_TRUNKS[index % SWIM_TRUNKS.length] }
  : { gender: 'f', onepiece: SWIM_DRESSES[index % SWIM_DRESSES.length] } : {}) });

class CasinoWalker extends Villager {
  constructor(world, def, route, index) {
    super(world, def, route[0].x, route[0].z, 0, { solid: false });
    this.world = world;
    this.route = route;
    this.target = 1;
    this.speed = 0.65 + index * 0.08;
    this.wait = index * 0.55;
  }

  update(dt, t, player, viewPos) {
    const next = stepCasinoWalker({ x: this.x, z: this.z, target: this.target, wait: this.wait },
      this.route, this.speed, dt, (x, z, radius) => this.world.canWalk(x, z, radius));
    this.target = next.target;
    this.wait = next.wait;
    if (next.moving) {
      this.x = next.x; this.z = next.z;
      this.y = this.gy(next.x, next.z);
      this.av.root.position.set(this.x, this.y, this.z);
      this.face = next.heading;
    }
    super.update(dt, t, player, viewPos);
    if (next.moving && this.detailed) this.av.animate(dt, t, { moving: true, yaw: next.heading });
  }
}

export function buildGangwonCrowd(world) {
  GANGWON_CROWD_SPOTS.forEach((place, index) => {
    const water = place.area === 'pool' || place.area.startsWith('spa');
    const dancer = place.area === 'club';
    const dance = dancer ? (avatar, dt, t, villager) => avatar.animate(dt, t, {
      yaw: villager.face, armsUp: Math.sin(t * 3) > 0.45, clap: Math.sin(t * 3) < -0.6 ? 1 : undefined,
    }) : null;
    world.villagers.push(new Villager(world, { name: '리조트 손님', look: look(index, water) },
      place.x, place.z, place.face, { solid: false, y: place.y, dance }));
  });
  GANGWON_CASINO_WALK_ROUTES.forEach((route, index) => {
    world.villagers.push(new CasinoWalker(world, { name: '카지노 손님', look: look(index + GANGWON_CROWD_SPOTS.length, false) }, route, index));
  });
}
