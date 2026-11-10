import rifle from '../../../../assets/battle-royale/textures/gun_rifle_default.json' with { type: 'json' };
import { ART_W, ART_H } from './drawnBlaster.js';

const reticle = new Array(ART_W * ART_H * 4).fill(0);
const center = ((ART_H / 2) * ART_W + ART_W / 2) * 4;
reticle.splice(center, 4, 220, 64, 40, 255);

export const SURVIVAL_RIFLE = { ...rifle, scope: { enabled: true, pixels: reticle } };
