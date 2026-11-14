import { FruitGame } from './fruit.js';
import { FishingGame } from './fishing.js';
import { ChickenGame } from './chicken.js';
import { BugGame } from './bugs.js';
import { SoccerGame } from './soccer.js';
import { SoccerMultiplayerGame } from './soccerMultiplayer.js';
import { DuckBoatGame } from './duckboat.js';
import { DuckBoatMultiGame } from './duckboatMulti.js';
import { LockGame } from './locks.js';
import { FieldingGame as CatchBallGame } from './fielding.js';
import { FeedGame } from './feed.js';
import { KaraokeGame } from './karaoke.js';
import { GuideGame } from './guide.js';
import { ParadeGame } from './parade.js';
import { FlightGame } from './flight.js';
import { FashionGame } from './fashion.js';
import { ClawGame } from './claw.js';
import { HomerunGame } from './homerun.js';
import { ConductorGame } from './conductor.js';
import { KpopGame } from './kpop.js';
import { FactoryGame } from './factory.js';
import { GardenGame } from './garden.js';
import { StairsGame } from './stairs.js';
import { StairsRelayGame } from './stairsRelay.js';
import { SurvivalGame } from './survival.js';
import { SurvivalCoopGame } from './survivalCoop.js';
import { BattleRoyaleGame } from './battleRoyale.js';

// 새 미니게임은 여기에 등록하고, world.js에 입구(interactable kind:'minigame', game:id)를 추가하면 됩니다.
export const GAMES = { fruit: FruitGame, fish: FishingGame, chicken: ChickenGame, bug: BugGame, soccer: SoccerGame, duckboat: DuckBoatGame, locks: LockGame, catchball: CatchBallGame, feed: FeedGame, karaoke: KaraokeGame, guide: GuideGame, parade: ParadeGame, flight: FlightGame, fashion: FashionGame, claw: ClawGame, homerun: HomerunGame, conductor: ConductorGame, kpop: KpopGame, factory: FactoryGame, garden: GardenGame, stairs: StairsGame };
GAMES.survival = SurvivalGame;
GAMES.survivalcoop = SurvivalCoopGame;
GAMES.soccermulti = SoccerMultiplayerGame;
GAMES.battleroyale = BattleRoyaleGame;
GAMES.duckboatmulti = DuckBoatMultiGame;
GAMES.stairsrelay = StairsRelayGame; // 63빌딩 계단 팀 이어달리기 (혼자 하기 설명 화면의 '팀 이어달리기' 버튼)
