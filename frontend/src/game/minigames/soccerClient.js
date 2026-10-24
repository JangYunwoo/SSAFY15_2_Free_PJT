import { SurvivalClient } from './survivalClient.js';
import { roomSocketUrl } from '../../net/RoomSocket.js';

export function soccerSocketUrl(room, env = import.meta.env, loc = location) {
  return roomSocketUrl('soccer', room, env, loc);
}
export class SoccerClient extends SurvivalClient {
  constructor(options) { super({ ...options, basePath: '/soccer', url: options.url || soccerSocketUrl }); }
  input(input) { this.send({ t: 'input', ...input, seq: this.inputSequence = (this.inputSequence || 0) + 1 }); }
}
