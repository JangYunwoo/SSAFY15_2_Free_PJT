import { applySeat, driverNetworkPose, registerSeatAvatar } from './seatEdit.js';
import { createFishingPointerInput } from './fishingPointer.js';
import { attachMinimapHover } from './minimapHover.js';
import {ConstructionSoloSession,needsLegacyConstructionWorkshop} from './constructionSoloSession.js';
// ============================================================
//  동글서울 게임 엔진 (three.js)
//  React(<GameView>)가 캔버스를 만들고 createEngine()을 부름.
//  화면에 보여 줄 값(HUD·대화·택시·결과 등)은 ui.set()으로 React에 넘기고,
//  React의 버튼은 여기서 돌려주는 함수(interact, rideCab, …)를 부름.
// ============================================================
import * as THREE from 'three';
import { Avatar, defaultLook } from './character.js';
import { World } from './world.js';
import { preloadGroundBake } from './groundKinds.js';
import { preloadRosePathBake } from './roseGarden.js';
import { bootMeasure, startBootProgress } from './bootProgress.js';
import { DayNight } from './daynight.js';
import { precompileOtherSunShadow } from './worldShadow.js';
import { SnowField } from './snowField.js';
import { snowWeatherAt } from './snowWeather.js';
import { buildSubway, STATIONS, LINE2 } from './subway.js';
import { buildPiers, WaterTaxi, makeTaxiBoat } from './watertaxi.js';
import { OwnBoat } from './ownBoat.js';
import { FOLLOW_GAP, canFollow, followInsideStep, followPlace, followStep, followStopReason, followWalk, pickNearest, screenOf } from './adminFollow.js';
import { canAdminMapTeleport, adminMapDestination } from './adminMapTeleport.js';
import { SurvivalSoloGame } from './minigames/survivalSolo.js';
import { GAMES } from './minigames/index.js';
import { enterDedicatedBattle } from './battleEntryRoute.js';
import {renderMinigameScene} from './minigameRendering.js';
import { handleBattleKeyDown } from './minigames/battleKeyboard.js';
import { createFishingSpaceInput, createFishingTurnInput } from './fishingKeyboard.js';
import { sfx } from './sfx.js';
import { sampleWorldResolution } from './worldResolution.js';
import { getBgm, bgmTrackFor, bgmPlaceFor } from './bgm.js';
import { Tour, VIEW as TOUR_VIEW } from './tour.js';
import { U, WORLD_CURVE, basic, distanceCullExemptMaterial } from './toon.js';
import { WORLD_RENDER_DISTANCE, beyondDistance, isWorldSkyObject, usesWorldHorizon } from './worldHorizon.js';
import { shownOnlyWhenBent, worldBoundingSphere } from './bentCulling.js';
import { FP_CURVE, FP_LOOK, fpEye, fpBodyYaw, fpLook, wheelView } from './firstPerson.js';
import { ui, toast, mailPopup, questCompleted } from './ui.js';
import { AgentConversationClient } from './agentConversation.js';
import { CompanionDemo, loadDemoFeatures } from './companionDemo.js';
import { CompanionGames } from './companionGames.js';
import { companionCard } from './companionGameView.js';
import { companionGameReturnSpot } from './companionGameReturn.js';
import { CompanionBoat } from './companionBoat.js';
import { CreatedCarPicker } from './createdCars.js';
import { CompanionCar } from './companionCar.js';
import { CompanionShopVisit } from './companionShop.js';
import { ModelCache as CreatedCarModels, usableModel, RemoteCar } from './remoteCars.js';
import { createNpcSayQueue, npcReadMs } from './npcSayQueue.js';
import { randomId } from '../lib/secureCrypto.js';
import { focusGame, isTextEntry, leaveDialogOnMove, reclaimHudInput } from './inputFocus.js';
import { openAuthShortcut } from './authShortcut.js';
import { logoutFromWorld } from './logoutFromWorld.js';
import { authApi } from '../api/authApi.js';
import { Save } from './save.js';
import { buildRailway } from './railway.js';
import { buildResidences } from './residenceBuildings.js';
import { PlacedHomes } from './placedHomes.js';
import { HOME_RULES, HOME_SPOT_REASONS, homeLevel, homeRect, moveHomePlacementFocus } from './homeSites.js';
import { decorOf, decorPatch, preloadDecor } from './homeDecor.js';
import { ResidenceInterior } from './residenceInterior.js';
import { RESIDENCE_BY_CODE, residenceType, residenceUnits, elevatorFloors } from '../data/residences.js';
import { Interior, SHOP_INFO, freeArea } from './interior.js';
import { NoryangjinInterior } from './noryangjinInterior.js';
import { CasinoInterior } from './casinoInterior.js';
import { MakeStage, STAGE_FLOOR_Y } from './stage.js';
import { signTexture, FONT } from './textures.js';
import { toonMat } from './toon.js';
import { ITEMS, itemsOf } from '../data/catalog.js';
import { market, onReviewed, edgeColor } from './market.js';
import { IslandNet } from './net.js';
import { wrapTs } from './netWire.js';
import { applyDemoNpcs, isDemoNpc } from './demoTrio.js';
import { RideAlong, friendCarNear, conversationRideIds, dropSpot, rideCamYaw, passengerSeat, SEAT_Y } from './rideAlong.js';
import { bodyTop, hipOf, seatScale, sizeOf } from './driverSeat.js';
import { PERSON_CLEAR, pickStandSpot, seatAway, slideStep } from './seatStand.js';
import { applyLie, lieTransform } from './lieSeat.js';
import { SWIM_SPEED, SWIM_EYE, swimStep, swimTransform, applySwim, swimExit } from './swim.js';
import { inClubZone } from './gangwonClub.js';
import { POOL_MESSAGE } from './gangwonPool.js';
import { CoopSites } from './coop.js';
import { CoopWorkshop } from './coopWorkshop.js';
import { FarmField } from './farm.js';
import { FarmTowerInterior } from './farmTowerInterior.js';
import { FarmShopInterior } from './farmShop.js';
import { MulticampusInterior } from './multicampusInterior.js';
import { towerElevatorFloors } from './farmTowerLayout.js';
import { farmApi } from '../api/farmApi.js';
import { onFarmIsland, FARM_SHOP_DOOR, FARM_TOWER_DOOR } from './farmIsland.js';
import { planIslandRoute, arrivalPier, islandRouteNote, shouldPlanIslandRoute, seaDeparturePier } from './islandRoute.js';
import { Others } from './others.js';
import { EMOTES, emoteNow } from './emotes.js';
import { modePlace, RACING_PLACE } from './islandPresence.js';
import { npcTalkLabel } from './npcTalkLabel.js';
import { PlaceLabels } from './placeLabels.js';
import { mapPlaces, searchMapPlaces } from './mapSearch.js';
import { ownedPropertyMapPlaces, mapPlacesWithOwnedHomes, drawOwnedPropertyMapMarkers } from './ownedPropertyMap.js';
import {navigationControls,stopAutoOnEscape,setTutorialInputBlock} from './navigationControls.js';
import { createNavigator, nearestWalkable, routeProgress, walkingStep, pickMapPlace, routeTo, routeSearch, clearSegment } from './navigation.js';
import { createGuideCost } from './guideCost.js';
import { nearDecorProp } from './collision.js';
import { guideArrowLook, guideArriveRadius, insideGuideCircle, trimPathToCircle } from './guideStyle.js';
import { buildDriveRoute, createCarNavigator, driveSeconds, routeOn, CAR_NAV, CAR_GUIDE_ARROWS } from './carNavigation.js';
import { createTapTracker, mapTapAction, mapToWorld, isSeaPick } from './mapPick.js';
import { call, onSessionExpired, expireSession, invalidateSession, sessionVersion, newKey } from '../api/v1.js';
import { casinoSlotApi } from '../api/casinoSlotApi.js';
import { createCasinoSlotSession, slotPendingStorage } from './casinoSlotSession.js';
import { gaEvent } from '../lib/ga.js';
import { rouletteApi } from '../api/rouletteApi.js';
import { rouletteWheelApi } from '../api/rouletteWheelApi.js';
import { createRouletteWheelSession } from './rouletteWheelSession.js';
import { interactionProximity } from './interactionZone.js';
import { fishingWaterAt, nearestSeaFishingShore, seaFishingSpot, PIER_NO_FISHING_MESSAGE } from './seaFishingShore.js';
import { boatFishingDeck, boatFishingSpot, remoteBoatPose } from './boatFishing.js';
import { FishShowcase } from './fishShowcase.js';
import { WorldSeaFishing, fishingTurnInput, fishingGiftCard } from './worldSeaFishing.js';
import { pickGuestSeaFish } from './seaFishCatalog.js';
import { fishingApi } from '../api/fishingApi.js';
import { cabPlaces, cabPlacesForProperties } from './cabDestinations.js';
import { FruitQuest } from './quest.js';
import { StoryQuests } from './storyQuest.js';
import { buildLlmNpcs, adoptHostResident, NpcTalk, LLM_NPCS, BORI, EMOTION_ICON, npcRow, npcHint, statusStale, NPC_PLACES, NPC_GAMES, NPC_WALK_SPEED, npcRequestChip, ACCEPT_CHIP, requestHint, requestToast, hasOffer, pressOffer } from './llmNpc.js';
import { npcOnboarding } from './npcOnboarding.js';
import { placeDiscovery } from './placeDiscovery.js';
import { mainStory } from './mainStory.js';
import { createLicenseTestRun, LICENSE_KIOSK } from './licenseTestRun.js';
import { activityStatusChanged, localGameStatus } from './visibleGameActivity.js';
import { createAgentExamView } from './agentExamView.js';
import { LICENSE_RENTAL_COLOR } from './licenseTest.js';
import { createLicenseRental } from './licenseRental.js';
import { playedGames, minigameName } from './cameraGames.js';
import { gameApi } from '../api/gameApi.js';
import { retryJob as retryGenerationJob } from '../api/generationApi.js';
import { HOST_CHOICES, HOST_KEYS, MEMBER_HOST_CHOICES, MEMBER_HOST_KEYS, ASK_LABEL, choiceKey } from './npcResidents.js';
import { NpcLife, lifeSpot } from './npcLife.js';
import { NOTEBOOK_KEY } from './npcNotebook.js';
import { MEET_NEAR, NpcMutter } from './npcMutter.js';
import { Tutorial } from './tutorial.js';
import { NpcMic, NpcSpeaker, micSupported, npcVoiceInRange, voiceOn, setVoiceOn, VOICE_WAIT_MS } from './npcVoice.js';
import { adoptVoices, speakingVoice } from './npcVoiceProfile.js';
import { npcApi } from '../api/npcApi.js';
import { npcRequestQuests, npcRequestQuestCode, REQUEST_MARK_REFRESH_MS } from './requestMarks.js';
import { DEFAULT_QUEST_LOG_TAB } from './questLogTabs.js';
import { gameProgressApi } from '../api/gameProgressApi.js';
import { gameSeasonApi } from '../api/gameSeasonApi.js';
import { progressLines, seasonLine, soccerMatchSeasonLine, xpGameId } from './gameProgress.js';
import { createProgressWatch } from './progressWatch.js';
import { NpcPlay, PLAYABLE } from './npcPlay.js';
import { Car, DEFAULT_TEMPLATE } from './car.js';
import { equipMyVehicle, equipDrawnCar, setMyVehicleAppearance, showTemplateWheels, DEFAULT_BODY_COLOR } from './myVehicle.js';
import { chassisOf, equipChassis } from './vehicleChassis.js';
import { preloadRealCars } from './realCars.js';
import { chassisFor, mountBody } from '../vehicle/drawing3d/chassis.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';
import { applyVehicleModel } from '../api/vehicleModelApi.js';
import { activeDrawnVehicle, clearDrawnSelection, getDrawnVehicle, selectDrawnVehicle, updateDrawnVehicle } from '../api/drawnVehicleApi.js';
import { LookBook, lookName, bodyKey, lookError } from './npcLooks.js';
import { NpcBodies, characterBody } from './npcLookBody.js';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { STARTER as STARTER_MODEL } from './vehicleModels.js';
import { CUSTOM_ITEMS, wearingSwim } from '../data/customization.js';
import { SwimChanger, POOL_AREA_R, AUTO_SWIM_TOAST, RESTORED_TOAST } from './swimChange.js';
import { prefs } from './prefs.js';
import { riderShown } from './riderVisibility.js';
import { fpBlocked } from './fpBlock.js';
import { startKeepAlive } from './sessionKeepAlive.js';
import { marketApi, MarketSession } from '../api/marketApi.js';
import { activeVehicle, chooseVehicle, findWorld } from '../api/vehicleApi.js';
import { canCallCar, NO_CAR_MESSAGE } from '../vehicle/ownership.js';
import { saveJob } from '../api/generationApi.js';
import { MarketAppearance } from './marketAppearance.js';
import { canTradeHere, MARKET_SHOPS } from './marketShop.js';
import { ACTOR, PERSON, HX, HZ, NX, NZ, WORLD_SCALE, LANDMARKS, T as TILE, onGangwonIsland } from './seoulMap.js';
import { nearestLand, landChecker } from './guideLand.js';
import { boatLegFor, boardMessage, boatGuideHud, boatGuideTarget, seaSpotPier, boatGoalName, SEA_SPOT_NAME } from './boatGuide.js';
import { buildBoatRoute, createBoatRouteGuide, BOAT_ROUTE_Y } from './boatRoute.js';
import { boatAutoTarget, createBoatAutoPilot, roomyBoatRoute, roomyWater } from './boatAutoSail.js';
import { buildPropertyBuildings } from './propertyBuildings.js';
import { Housing, isDecoratableHome } from './housing.js';
import { aquariumApi } from '../api/boatAquariumApi.js';
import { renameActiveHome } from './renameHome.js';
import { FurnitureTryRoom } from './furnitureTryRoom.js';
import { DecorTryRoom } from './decorTryRoom.js';
import { Lottery, unclaimedText } from './lottery.js';
import { Loans } from './loans.js';
import { walletApi } from '../api/walletApi.js';
import { socialApi } from '../api/socialApi.js';
import { mailApi } from '../api/mailApi.js';
import { cityHallFundCard } from '../data/cityHallFunds.js';
import { noticeApi } from '../api/noticeApi.js';
import { tutorialApi } from '../api/tutorialApi.js';
import { letterApi } from '../api/letterApi.js';
import { attendanceApi } from '../api/attendanceApi.js';
import { createAttendance } from './attendance.js';
import { createLetterQuest, mongsilIntroLines, runLetterAction, QUEST_INTRO_KEY, QUEST_SEEN_KEY } from './letterQuest.js';
import { currentLetterGoal, minimapEdgeArrow } from './minimapMarkers.js';
import { TutorialDirector, tutorialScript } from './firstTutorial.js';
import { i18n } from '../i18n.js';
import { enteringText, headingText, islandNameAt, irisCoverRadius } from './doorTransition.js';
import { advanceDialogChars, shouldPlayDialogTick } from './dialogTyping.js';
import { mergeNotices, noticeText, NOTICE_MS } from './gameNotices.js';
import { trackDriveStarted } from '../api/analyticsApi.js';
import { JUA_TEXT, FALLBACK_TEXT } from '../data/gameGlyphs.js';
import { WALK_SPEED, TRAVEL_WALK_SPEED, automaticWalkSpeed, isShiftHeld, movementSteps, walkSpeed } from './movementSpeed.js';
import { COFFEE_PRICE, drinkCoffee, coffeeSpeed, coffeeSecondsLeft } from './coffeeBuff.js';
import { walkSlopeFactor } from './terrainHeight.js';
import { upscaleMinimap } from './minimapUpscale.js';
import { layoutMinimapLabels, nudgeOffRoads } from './minimapLabels.js';
import { npcMapDots, stationaryMapDots, npcMapPlaces, npcPlaceId } from './mapNpcs.js';
import { friendMapPlaces, refreshFriendTarget, friendBlink } from './friendMap.js';
import { stickKeys } from './joystick.js';
import { vehicleCamYaw } from './vehicleCamera.js';
import { PeopleToasts } from './peopleToasts.js';
import { guardMainContext } from './webglGuard.js';
import { miniQuitAction } from './miniQuit.js';

// 걸어서 못 건너는 섬 (id = 그 섬 선착장 id) · 섬 ↔ 본토 길 안내는 선착장 · 수상택시를 거친다 (islandRoute.js)
const NODEUL_SITE = LANDMARKS.find((l) => l.id === 'nodeul');
const GUIDE_ISLANDS = [
  { id: 'farm', contains: onFarmIsland },
  { id: 'gangwon', contains: onGangwonIsland },
  ...(NODEUL_SITE ? [{ id: 'nodeul', contains: (x, z) => ((x - NODEUL_SITE.x) / NODEUL_SITE.hw) ** 2 + ((z - NODEUL_SITE.z) / NODEUL_SITE.hd) ** 2 <= 1 }] : []),
];

export { WALK_SPEED } from './movementSpeed.js';
const CAB_MIN_FARE = 5;
const VIEW_CONE = (70 * Math.PI) / 180; // 작은 지도 내 표식 뒤 보는 방향 부채꼴 폭
const MM_FPS = 20;        // 작은 지도 다시 그리기 (초당)
const SHADOW_EVERY = 4;   // 섬의 해 그림자 갱신 간격 (프레임)
const SHADOW_TRAIN_R = 45; // 지하철 차량이 그림자 상자 가운데에서 이 안이면 매 프레임 갱신 (상자 반 변 30 + 차량 길이)
const MARKET_LOGIN = '창작 거래소는 로그인한 주민만 둘러보고 사고팔 수 있어요';
const CAR_DESIGN = 'car.design'; // 그려서 가진 차(거래소 디자인 버전 id)로 탈 때 · 서버 프로필 설정에 둠
const GUEST_NOTE = ' (손님 기록은 저장되지 않아요. 로그인하면 서버에 저장돼요)';
const cabFare = (d) => Math.max(CAB_MIN_FARE, Math.ceil(d / TRAVEL_WALK_SPEED));
const coarsePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // 터치 화면
// 지도 위 다섯 꼭지 별 경로 (미니게임 표시): 바깥 반지름 R · 안쪽 r · 꼭지 하나가 위로
function starPath(ctx, x, y, R, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r : R; ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  ctx.closePath();
}

export async function createEngine({ canvas, minimap: mm, floaters, tags }) {
  const boot = startBootProgress(); // 처음 로딩 화면 진행률 (LoadingScreen.jsx)
  try { return await bootEngine({ canvas, minimap: mm, floaters, tags }, boot); } finally { boot.stop(); }
}

async function bootEngine({ canvas, minimap: mm, floaters, tags }, boot) {
  const save = new Save();
  const swimChanger = new SwimChanger(save); // 🏊 수영장 자동 갈아입기 (swimChange.js · enterWater · checkSwimRestore)
  let swimCheckAt = 0;
  const S = save.data; // 미니게임이 ctx.save로 그대로 씀
  const tutorial = new Tutorial({
    touch: coarsePointer,
    member: () => save.member && save.authenticated,
  }); // 첫 산책 안내 · 처음 보는 기능 사용법

  // ---------- 렌더러 ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const unguardContext = guardMainContext(canvas); // WebGL 연결이 끊기면 하얀 화면에 멈추지 않고 다시 불러옴 (webglGuard.js)
  // 고해상도(2배) 화면에서 2배로 그리면 픽셀이 4배 + 안티앨리어싱 → GPU가 버거움. 1.5배면 충분히 선명함
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true; // 월드: 내 주변(SHADOW_R)만 해 그림자 · 미니게임 무대도 그림자
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 월드에 고정된 구름 하늘층(반지름 650)이 맵 반대편에서도 잘리지 않도록 한다.
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 1100);

  const realCars = preloadRealCars(); // 실제 차 모델 차체(스포츠카): 글꼴 기다리는 동안 같이 받음 · 차를 만들기 전에 끝냄
  // 땅 그림 바닥 종류 (배포 빌드가 구워 둔 52KB · groundKinds.js): 글꼴 기다리는 동안 같이 받음 · 못 받으면 섬 짓기가 그 자리에서 계산
  const groundBake = import('virtual:ground-bake').then((mod) => preloadGroundBake(mod.default)).catch(() => false);
  // 장미공원 돌길 픽셀 종류 (배포 빌드가 구워 둔 27KB · roseGarden.rosePathKinds): 같이 받음 · 못 받으면 그 자리에서 계산
  const roseBake = import('virtual:rose-path-bake').then((mod) => preloadRosePathBake(mod.default)).catch(() => false);
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  // 글꼴은 글자 범위별 조각(public/fonts/game-fonts.css): 캔버스(간판 · 이름판)에 그릴 게임 글자가 든 조각을 먼저 받음
  await Promise.all([document.fonts.load('20px Jua', JUA_TEXT), FALLBACK_TEXT && document.fonts.load('20px "Gothic A1"', FALLBACK_TEXT)]).catch(() => {});
  boot.done('fonts'); boot.step('world');
  await new Promise((r) => setTimeout(r, 50));
  await groundBake;
  await roseBake;
  const worldAt = performance.now();
  const world = new World();
  bootMeasure('new-world', worldAt);
  const distanceCullExemptMeshes = new WeakSet();
  {
    const exemptMaterials = new Map();
    const materialForExempt = (material) => {
      if (!material) return material;
      if (!exemptMaterials.has(material)) exemptMaterials.set(material, distanceCullExemptMaterial(material));
      return exemptMaterials.get(material);
    };
    for (const root of world.distanceCullExempt || []) root.traverse((object) => {
      if (!object.isMesh && !object.isLine && !object.isPoints) return;
      distanceCullExemptMeshes.add(object);
      object.material = Array.isArray(object.material)
        ? object.material.map(materialForExempt) : materialForExempt(object.material);
    });
  }
  // 나무 위치를 뽑은 뒤 필지를 예약한다. 시드는 유지하고 필지 안 장식만 finishTrees에서 비운다.
  const propertyBuildings = buildPropertyBuildings(world);
  const residences = buildResidences(world); // 송파 주거 단지 (src/data/residences.js) · 세대 상태는 부동산 목록과 같이 갱신
  // 배치형 단독주택: 주민이 사서 빈 땅에 지은 집 (서버 GET /home-sites · 섬 알림 {t:'home'}) — 손님에게도 보임
  const placedHomes = new PlacedHomes(world);
  let homeSitesAt = 0, homeSitesPending = false;
  let homePlacing = null; // 집 자리 정하는 중 { propertyId, style, roof, wall, moving, turn, x, z, rot, err, checkT, saving }
  const refreshHomeSites = async () => {
    if (homeSitesPending) return;
    homeSitesPending = true; homeSitesAt = performance.now() + 60000;
    try { const r = await housing.homeSites(); placedHomes.setAll(r?.items || []); placedHomes.renameMine(S.name); }
    catch (error) { console.warn('섬에 선 집 목록을 불러오지 못했습니다.', error); homeSitesAt = performance.now() + 15000; }
    finally { homeSitesPending = false; }
  };
  const dayNight = new DayNight(world);
  const snow = new SnowField(world.scene, { groundY: (x, z) => world.groundY(x, z), curveUniform: U.uCurve });
  distanceCullExemptMeshes.add(snow.points);
  let snowIntensity = 0;
  buildSubway(world); // 역·선로는 교통 계획(map.transport) 그대로 · 계획이 깨지면 SeoulMap 이 오류를 던짐
  world.railway = buildRailway(world);
  buildPiers(world);
  const taxi = new WaterTaxi(world);
  const ownBoat = new OwnBoat({ world }); // 내가 그린 보트 (운전은 taxi 그대로 · 모습만 그린 몸통)
  const stage = new MakeStage(); // 주민 만들기 무대 (섬과 따로)
  const quest = new FruitQuest(world); // MVP 2 과일 심부름 (농부의마켓 청과상)
  const story = new StoryQuests(world); // 12/12 안내원 이야기 퀘스트 (명소 찾아가기 체인)
  // 로컬 LLM NPC: 광화문광장 김싸피 (대답은 서버가 이 PC 의 Ollama 로 만듦). 따라가기는 섬 주민 id 로 자리를 찾음 (내 id 면 내 캐릭터)
  const npcWhereIs = (id) => (id === net.me || id === '__main_story_player__' ? player?.position : others.list.get(id)?.av.root.position) || null;
  const serverNow = () => Date.now() + (net.offset ?? 0); // 섬 시계와 같은 서버 시각 (연결 전엔 내 시계)
  const npcDriving = new Set(); // 내가 owner 인 동행 주민 code (S6) — 이 화면이 걸리고 npc.pose 를 보냄
  let npcPoseAt = 0;
  const npcPoseSent = new Map(); // code → { key, at } (그대로인 자세는 1초에 한 번)
  // 동행 주민 자세 보내기 (S6): 내 자세처럼 0.1초마다 · 보낸 시각 ts. 그대로면 1초에 한 번만 (끝 알림을 놓친 화면이 오래 기다리지 않게)
  function pumpNpcPoses(now = performance.now()) {
    if (!npcDriving.size || now - npcPoseAt < 92 || !net.online) return;
    npcPoseAt = now;
    for (const code of npcDriving) {
      const npc = llmNpcs.get(code)?.npc;
      if (!npc) continue;
      const m = npc.walker.puppetPose(code, npc.av.root.rotation.y, wrapTs(now));
      const key = `${m.x}:${m.z}:${m.yaw}:${m.a}:${m.on}`, last = npcPoseSent.get(code);
      if (last?.key === key && now - last.at < 1000) continue;
      npcPoseSent.set(code, { key, at: now });
      net.send(m);
    }
  }
  // 하루 생활 (설계 5-4): 서버 계획표 → 지금 자리 (모든 화면이 같은 자리 · 같은 행동). 혼잣말 · 지나가며 인사는 이 화면에서만 (5-6)
  const npcMember = () => save.member && save.authenticated;
  const npcMutter = new NpcMutter({
    load: () => npcApi.lines(), say: (code, text) => { const n = llmNpcs.get(code)?.npc; if (n) others.npcSay(code, text, () => ({ x: n.x, y: 0, z: n.z })); },
    // 주민끼리 대화 (4번 작업 6단계): 6인방(목소리 프로필이 있는 주민)만 브라우저 목소리로 읽음 · 목소리 끔 · 대화창 열림이면 말풍선만
    speak: (code, text) => {
      const def = llmNpcs.get(code)?.def;
      if (def?.voice) speakNearbyNpc(def, text);
    },
    bonds: () => (npcMember() ? npcApi.bonds() : null), name: () => (npcMember() ? S.name || '' : ''), // 친구 이상이면 지나가며 내 이름을 부름 (설계 9장)
    // 6인방이 먼저 말 걸기 (설계 npc-play-friends 1): 회원 · 대화창 닫힘 · 놀이 밖일 때 서버가 기억 · 호감에 맞춰 고른 말을 말풍선 + 목소리로
    greet: (code) => {
      const def = llmNpcs.get(code)?.def;
      if (!def?.voice || !npcMember() || dialog || mode !== 'world') return null;
      return npcApi.greet(code).then((r) => {
        if (r?.speech) speakNearbyNpc(def, r.speech, r.voice);
        return r;
      });
    },
  });
  const spotCache = new Map();
  const npcLife = new NpcLife({
    load: (day) => npcApi.plan(day), spot: (id) => lifeSpot(world, id, spotCache, npcLife.spots), canWalk: (x, z) => world.canWalkUnder(x, z), route: routeTo, routeSearch, // 긴 길은 한 프레임에 몇 ms 씩 (계획표를 받은 직후 1.5초 멈춤 방지)
    speed: NPC_WALK_SPEED, now: serverNow, ready: () => !world.placing,
    onHolds: (holds) => { for (const [code, until] of Object.entries(holds)) llmNpcs.get(code)?.npc.walker.hold((until - serverNow()) / 1000); }, // 늦게 들어온 화면: 지금 대화로 멈춰 있는 주민
    // 늦게 들어온 화면: 지금 누군가와 같이 다니는 주민 (S6) → 원격 주민으로, 마지막 자세에 세움 (내가 모는 중이면 그대로)
    onCompanions: (cs) => {
      for (const [code, c] of Object.entries(cs)) {
        const w = llmNpcs.get(code)?.npc.walker;
        if (!w || npcDriving.has(code) || c.from === net.me) continue;
        w.startRemote();
        if (Number.isFinite(c.x)) w.remotePose({ x: c.x, z: c.z, yaw: c.yaw, on: c.on ?? null });
      }
    },
    onLines: (v) => npcMutter.setVersion(v),
    onPeople: (people) => { adoptVoices(LLM_NPCS, people); adoptResidents(people); for (const [c, p] of Object.entries(people || {})) if (p?.mbti) npcMbti.set(c, p.mbti); }, // 8단계: 주민 목록에 있는 미니 놀이 주인 → 걸어 다니는 주민 · 6단계: 6인방 목소리 프로필
  });
  const npcMbti = new Map(); // 주민 code → MBTI (서버 people, 대화창 이름표 칩)
  const llmNpcs = buildLlmNpcs(world, { whereIs: npcWhereIs, life: (code) => npcLife.pose(code) });
  const npcTalks = Object.fromEntries(LLM_NPCS.map((def) => [def.code, new NpcTalk(def, { member: npcMember, onBond: (code, stage) => npcMutter.setBond(code, stage) })]));
  // 보리는 시장 청과상과 농장섬 농부가 같은 사람이다. 고정 NPC 두 몸은 유지하고 대화 회로만 하나를 공유한다.
  npcTalks.bori = new NpcTalk(BORI, { member: npcMember, onBond: (code, stage) => npcMutter.setBond(code, stage) });
  // 주민 늘리기 (설계 8단계): 서버 주민 목록(계획표의 people, people/{code}.json)에 있는 미니 놀이 주인은 걸어 다니는 주민이 되고
  //  입구 말 걸기 창에 [이야기하기] 가 붙는다 — 주민 목록은 서버 데이터라 주민을 늘려도 여기는 그대로
  function adoptResidents(people) {
    for (const [code, person] of Object.entries(people || {})) {
      if (llmNpcs.has(code)) continue;
      const r = adoptHostResident(world, code, person, { whereIs: npcWhereIs, life: (c) => npcLife.pose(c) });
      if (!r) continue;
      llmNpcs.set(code, r);
      npcTalks[code] = new NpcTalk(r.def, { member: npcMember, onBond: (c, stage) => npcMutter.setBond(c, stage) });
      applyNpcLook(code);
    }
  }
  // 🎨 내 화면에서만 주민 꾸미기 (설계 14-3): 몸(내 앞모습 캐릭터 탈것) · 별명. 섬에 알리지 않음 — 이 화면의 주민(같이 다니는 분신 포함)만 바뀜
  //  별명은 화면 글자만 (말 걸기 안내 · 대화창 제목 · 수첩). 주민 대사 · 노트 · 목소리 · LLM 은 원래 이름
  const npcLookBook = new LookBook({ api: npcApi, member: npcMember });
  const npcBodies = new NpcBodies({ load: (id) => getDrawnVehicle(id) });
  const npcNick = (code) => npcLookBook.nick(code);
  const npcShown = (code, name) => npcNick(code) || name; // 짧은 이름 (대화창 제목 · 안내 문장)
  function applyNpcLook(code) {
    const r = llmNpcs.get(code);
    if (!r) return;
    const full = lookName(r.def.name, npcNick(code));
    r.it.label = `${full}에게 말 걸기`;
    const post = r.npc.post;
    if (post) post.label = `${full}에게 말 걸기 · ${post.title}`;
    void applyNpcBody(r, npcLookBook.get(code));
  }
  // 몸 바꾸기: 새 몸을 다 받은 뒤 바꾸고 옛 몸 자원을 놓음 (빨리 여러 번 바꿔도 마지막 것만)
  async function applyNpcBody(r, look) {
    const key = bodyKey(look);
    if (r.bodyWant === key) return;
    r.bodyWant = key;
    if (!key) { swapNpcBody(r, null, null); return; }
    let model;
    try { model = await npcBodies.acquire(key, look.vehicleId); }
    catch (e) { console.warn('주민 꾸미기 몸을 못 불러옴', e?.code || e); if (r.bodyWant === key) { r.bodyWant = null; swapNpcBody(r, null, null); } return; }
    if (r.bodyWant !== key) { npcBodies.release(key); return; }
    swapNpcBody(r, key, characterBody(model));
  }
  function swapNpcBody(r, key, group) {
    r.npc.setLookBody(group);
    const old = r.bodyHeld;
    r.bodyHeld = key;
    if (old) npcBodies.release(old);
  }
  async function refreshNpcLooks() {
    try { for (const code of await npcLookBook.refresh()) applyNpcLook(code); }
    catch (e) { console.warn('주민 꾸미기를 못 불러옴', e?.code || e); }
  }
  function clearNpcLooks() { for (const code of npcLookBook.clear()) applyNpcLook(code); }
  // 말로 대화 (🎤 녹음 → 글 → 대답 → 목소리). 마이크는 🎤 를 누를 때만 열림
  const npcMic = new NpcMic({ onTimeout: () => api.npcMic() }), npcSpeaker = new NpcSpeaker(), meetSpeaker = new NpcSpeaker();
  let nearbyVoiceSource = null;
  const questCoins = (balance) => save.setCoins(balance); // 퀘스트 보상 뒤 서버가 알려 준 냥 잔액
  boot.done('world'); boot.step('assets');
  await realCars;
  boot.done('assets');
  const car = new Car(world); // MVP 3 내 차 (V 로 부르기 · E 타기/내리기)
  const localCarFrame = { x: 0, z: 0, h: 0, y: 0, body: null, tpl: null }; // 동승자 렌더에 매 프레임 재사용
  // 🚦 운전면허 장내기능시험 (licenseTestRun.js): 출발선에 내 차를 세워 태우는 것만 여기서
  const licenseRun = createLicenseTestRun({ world, car, mainStory, ui, toast, sfx,
    member: () => save.member && save.authenticated, playerPos: () => player.position,
    navigateTo: (place) => mode === 'world' && startNavigationTo(place).ok,
    placeCar(x, z, h) {
      if (mode !== 'world' || dialog || tour || trainRide || seaFishing.active || taxi.riding || ride.riding || !car.fits(x, z, h)) return false;
      stopNavigation();
      // 1101 #11: 시험은 시험장 노란 연습차를 빌려서 본다 (내 차가 아님 · 끝나면 내 차로 되돌림)
      useLicenseRentalCar();
      if (car.driving) { car.place(x, z, h); car.enter(); } else { car.call(x, z, h, world.groundY(x, z)); enterCar(); }
      cam.yaw = h + Math.PI; return true;
    },
    returnCar() { returnLicenseRentalCar(); },
    rejoinIsland: () => net.moveLater(0) }); // 합격 신고에 서버가 위치를 모른다고 답함 (배포 전환 직후) → 섬 소켓을 새 서버로
  const agentExamView = createAgentExamView({ world, ui, playerPos: () => player.position, playerExamActive: () => licenseRun.active() });
  // 1103: 반납 때 시작한 내 차 끼우기(equipMyCar)가 [다시 도전]으로 다시 빌린 뒤에 끝나도 노란 차 그대로 (licenseRental.js keep)
  const licenseRentalCar = createLicenseRental({
    wear: () => equipChassis(car, { bodyClass: 'KEI', grade: 'COMMON', color: LICENSE_RENTAL_COLOR, physics: { ...DEFAULT_TEMPLATE.physics } }),
    restore: () => { void equipMyCar().catch(() => useLocalChassis()); },
    announce: (on) => net.rentalChanged(on), // 다른 주민 화면에도 노란 연습차
  });
  function useLicenseRentalCar() {
    if (licenseRentalCar.use()) toast('🚕 시험장 노란 연습차를 빌렸어요. 시험이 끝나면 반납돼요');
  }
  function returnLicenseRentalCar() { licenseRentalCar.giveBack(); }
  const housing = new Housing(); // MVP 5 회원 집 (분양·입장·가구 배치는 서버 기준)
  let propertyRefresh = 0;
  let ownedMapHomes=[];
  const updateOwnedMapHomes=(parcels,mine=[])=>{ownedMapHomes=ownedPropertyMapPlaces(parcels,mine);ui.set({ownedMapHomes});};
  const propertySession = () => ({ owner: save.playerId, epoch: sessionVersion() });
  const isCurrentPropertySession = ({ owner, epoch }) => save.authenticated && save.playerId === owner && sessionVersion() === epoch;
  const changedPropertySession = () => ({ ok: false, code: 'SESSION_CHANGED', message: '로그인 상태가 바뀌었어요. 다시 열어 주세요.' });
  let refreshResidenceLabels = () => {}; // 복도 세대 문 안내 다시 쓰기 (interior 선언 뒤에 연결)
  const updateResidences = (parcels, mine) => { residences.update(parcels, mine); placedHomes.setMine(mine); refreshResidenceLabels(); };
  const clearPropertyBuildings = () => { propertyRefresh++; cancelHomePlacement(); propertyBuildings.update([]); updateResidences([], []); updateOwnedMapHomes([]); };
  const refreshPropertyBuildings = async () => {
    const request = ++propertyRefresh, session = propertySession();
    if (!save.member || !save.authenticated) { propertyBuildings.update([]); updateResidences([], []); updateOwnedMapHomes([]); return null; }
    try {
      const homes = await housing.load();
      if (request !== propertyRefresh || !isCurrentPropertySession(session)) return null;
      propertyBuildings.update(homes.parcels); updateResidences(homes.parcels, homes.mine); updateOwnedMapHomes(homes.parcels, homes.mine);
      return homes;
    } catch (error) {
      console.warn('부동산 건물 상태를 갱신하지 못했습니다.', error);
      return null;
    }
  };
  const updatePropertyBuildings = (result, session) => {
    if (!isCurrentPropertySession(session)) return;
    if (result?.fresh?.parcels) { propertyRefresh++; propertyBuildings.update(result.fresh.parcels); updateResidences(result.fresh.parcels, result.fresh.mine || []); updateOwnedMapHomes(result.fresh.parcels, result.fresh.mine || []); }
    else if (result?.ok) void refreshPropertyBuildings();
  };
  let homePollAt=0,homePollPending=false,homePollFailed=false;
  // 오리배 선착장 현수막: 가까이 온 회원에게만 10초마다 같이 하기 대기 인원 (가장 사람 많은 대기 방)
  let duckPollAt = 0, duckPollPending = false;
  function pollDuckDock() {
    const sign = world.duckSign, now = performance.now();
    if (!sign || duckPollPending || now < duckPollAt) return;
    duckPollAt = now + 10000;
    if (!save.authenticated || Math.hypot(player.position.x - sign.x, player.position.z - sign.z) > 45) return;
    duckPollPending = true;
    call('GET', '/duckboat/rooms').then((r) => world.setDuckboatWaiting(Math.max(0, ...(r?.items || []).map((i) => i.count)))).catch(() => {}).finally(() => { duckPollPending = false; });
  }
  function pollHome() {
    const space=housing.space, room=interior, now=performance.now();
    if (!space || !room || homePollPending || now<homePollAt || room.editMode || room.placementSaving || room.saving || leaving) return;
    homePollAt=now+3000; homePollPending=true;
    housing.api.placements(space.spaceId).then(r => {
      if (housing.space!==space || interior!==room) return;
      homePollFailed=false;
      if (r.layoutVersion!==space.layoutVersion) { room.setLayout(r.items || []); space.layoutVersion=r.layoutVersion; }
    }).catch(e => {
      if (housing.space!==space || interior!==room) return;
      if (e.status===404) { toast('초대가 끝났거나 더 이상 이용할 수 없는 공간이에요. 섬으로 돌아가요'); leaveShop(); }
      else if (!homePollFailed) { homePollFailed=true; toast('집 정보를 갱신하지 못했어요. 연결되면 다시 확인할게요'); }
    }).finally(() => { homePollPending=false; });
  }
  // 부동산 변경 결과: 서버가 알려 준 잔액을 반영하고 알림
  const homeResult = (r, okMessage, session) => {
    if (!isCurrentPropertySession(session)) return changedPropertySession();
    updatePropertyBuildings(r, session);
    const balance = r.fresh?.coinBalance ?? r.coinBalance;
    if (Number.isFinite(balance)) save.setCoins(balance);
    if (r.ok) { if (okMessage) { sfx.coin(); toast(okMessage); } }
    else { sfx.miss(); toast(r.message); }
    return r;
  };
  const lottery = new Lottery(); // 동글서울 은행 로또 (회원 · 회차와 당첨은 서버 기준)
  const loans = new Loans(); // 동글서울 은행 대출 (회원 · 이자·기한·압류는 서버 기준)
  const treesAt = performance.now();
  world.finishTrees();
  bootMeasure('finish-trees', treesAt);
  boot.step('save');
  const resumed = await save.resume();
  boot.done('save');
  void refreshPropertyBuildings();
  void refreshHomeSites();
  market.refresh(save.member && save.authenticated ? { key: `p${S.playerId}` } : null);
  // 해 본 미니게임 (지도 별 흐리게 · 메인 스토리 미니게임 추천)
  const loadPlayedGames = () => playedGames.load(save.member && save.authenticated ? save.playerId : null, () => gameApi.played());
  void loadPlayedGames();

  const games = {};
  let mini = null, miniEntry = null, leavingMini = false; // leavingMini: 나가기를 눌러 섬으로 돌아가는 중 (여러 번 눌러도 한 번만)
  const getGame = (id) => {
    const key = id === 'survival' && save.member && save.authenticated ? 'survival-verified' : id;
    const Game = key === 'survival-verified' ? SurvivalSoloGame : GAMES[id];
    if (!games[key]) { games[key] = new Game({ onEnd: showResult, onFloat: floatText, onStart: (gameId, inputMode) => save.startGame(gameId, inputMode), ctx: { save: S, persist: () => save.persist(), companion: () => miniEntry?.companion || null, followingCompanion: () => { const c = companion.current(); return c ? { ...c, look: companionLook(c) } : null; }, followingStairs: () => agentConversation?.startFollowingStairs(), world, renderer, returnToWorld: quitMini, soccerMultiplayer: () => api.openSoccerMultiplayer(), duckboatMultiplayer: () => api.openDuckboatMultiplayer(), stairsRelay: () => api.openStairsRelay(), survivalMultiplayer: () => api.openSurvivalCoop() } }); games[key].resize(innerWidth / innerHeight); }
    return games[key];
  };
  const openBattlePage = () => enterDedicatedBattle({
    remember: () => rememberPos(0, true),
    flush: () => save.flush(true),
  });

  let mode = 'make';
  let avatar = null, player = null;
  let seated = null, hipH = 0; // 벤치에 앉은 자리 { x, z, yaw, seatH, front, away, saved } · 서 있을 때 엉덩이 높이 (앉을 때 몸을 내릴 만큼)
  let swimming = false; // 수영장 · 온탕 물 안에서 헤엄치는 중 (seated.swim 이 있을 때 WASD)
  let standSlide = null; // 일어서며 자리 → 선 곳으로 미끄러지는 중 { x0, z0, x1, z1, t, px, pz } (seatStand.slideStep)
  let vy = 0, airborne = false, yaw = 0;
  const keys = new Set();
  let gameMinutes = 7 * 60;
  let dialog = null, subway = null, cab = null, tour = null;
  // 🎬 신규 가입자 첫 튜토리얼 (firstTutorial.js): { dir, phase: 'cutscene'|'talk', step, replay, back, confirm, it, clock } · 지도 별 강조 시각
  let firstTut = null, mapStarPulse = 0;
  let nearest = null, stepT = 0, hint = true, nearKind = null;
  let follow = null, followBoatMesh = null; // 따라가기 (adminFollow.js) · 건물 · 남의 집까지 (주민을 눌러 시작하는 입력은 없앰)
  let stick = null; // 모바일 조이스틱 { x: 오른쪽, y: 앞 } (길이 0~1) · 손을 떼면 null
  let casinoSlot = null, casinoSlotOwner = null, casinoSlotSound = null;
  function closeSlotSession() {
    casinoSlot?.close();
    casinoSlotSound?.stop();
    casinoSlotSound = null;
  }
  function currentSlotSession() {
    const identity = `${save.playerId}:${sessionVersion()}`;
    if (casinoSlot && casinoSlotOwner === identity) return casinoSlot;
    closeSlotSession();
    casinoSlotOwner = identity;
    const session = createCasinoSlotSession({ client: casinoSlotApi, newKey,
      owner: () => `${save.playerId}:${sessionVersion()}`, pending: slotPendingStorage(save.playerId),
      onState(state) {
        if (casinoSlot !== session || ui.get().casino?.kind !== 'slot') return;
        ui.set({ casino: state });
        if (state.phase === 'ERROR') { casinoSlotSound?.stop(); casinoSlotSound = null; }
      },
      onReveal(result) {
        if (casinoSlot !== session || ui.get().casino?.kind !== 'slot') return;
        casinoSlotSound?.stop(); casinoSlotSound = null;
        result.payout > 0 ? sfx.gold() : sfx.miss();
        toast(`${result.payout.toLocaleString()}칩 지급 · 순이익 ${result.payout - result.wager > 0 ? '+' : ''}${(result.payout - result.wager).toLocaleString()}칩`);
      },
    });
    casinoSlot = session;
    return session;
  }
  const seaFishing = new WorldSeaFishing(world.scene, floaters, async (fish, hook) => {
    const owner = save.playerId, castToken = seaFishing.castToken;
    const caught = save.member ? await fishingApi.claim(fish.castId, hook, fish.challenge) : fish; // hook: "!" 연타 결과 (서버가 다시 검증)
    const dex = (S.dex ||= {});
    dex[caught.name] = Math.max(dex[caught.name] || 0, caught.lengthCm);
    save.persist();
    // 실제로 양손에 물고기를 든 시점에만 다른 주민에게 전송한다.
    seaFishing.showcaseClaim = save.member && caught.id && save.playerId === owner && seaFishing.castToken === castToken
      ? { id: caught.id, owner, castToken } : null;
    // 🐟 100마리째: 고등어 크로스백 선물 카드 (낚시 연출이 끝나 화면이 비면 뜸) · 옷장 다시 읽기
    if (caught.giftItem) { sfx.gold(); questCompleted(fishingGiftCard(caught.giftItem)); save.loadCustomization({ autoInit: false }).catch(() => {}); }
    return caught;
  }, (spot) => {
    if (save.member && !save.authenticated) throw new Error('다시 로그인하면 생선을 보관할 수 있어요');
    return save.member ? fishingApi.cast(spot ? { x: spot.x, z: spot.z, water: spot.water || 'sea' } : null) : pickGuestSeaFish();
  }, world.map, () => world.piers);
  seaFishing.onCancel = fish => save.member && fish?.castId ? fishingApi.cancelCast(fish.castId) : null;
  // 실시간 입질: 처음 당기기 기록 · 신호를 놓쳤을 때 확인 (회원만 — 손님 체험은 화면 안에서 끝남)
  seaFishing.onHook = fish => (save.member && fish?.liveBite ? fishingApi.hook(fish.castId) : null);
  seaFishing.onPoll = fish => (save.member && fish?.liveBite ? fishingApi.signal(fish.castId) : null);
  seaFishing.onShowcase = caught => {
    const claim = seaFishing.showcaseClaim;
    seaFishing.showcaseClaim = null;
    if (claim?.id === caught.id && save.playerId === claim.owner && seaFishing.castToken === claim.castToken) {
      void fishingApi.showcase(caught.id, true).catch(() => {});
    }
  };
  const fishShowcase = new FishShowcase(world.scene);
  let fishShowRequest = 0;
  let seaFishingView = null;
  let sentFishingPhase = 'off', sentFishingAt = 0;
  let roulettePoll = null, rouletteToken = 0, rouletteRequest = 0, roulettePollBusy = false, rouletteUnrevealedSpin = null;
  let floorRoulette = null, floorRouletteRoom = null, floorRouletteStop = Promise.resolve();
  function stopFloorRoulette() {
    if (floorRoulette) floorRouletteStop = floorRoulette.stop();
    floorRoulette = null;
    floorRouletteRoom?.standRoulette();
    floorRouletteRoom = null;
  }
  async function startFloorRoulette(room) {
    stopFloorRoulette();
    await floorRouletteStop;
    if (mode !== 'interior' || interior !== room) return;
    if (!save.member || !save.authenticated) return;
    floorRouletteRoom = room;
    floorRoulette = createRouletteWheelSession({ client: rouletteWheelApi,
      onState(snapshot) {
        if (floorRouletteRoom !== room) return;
        room.setRouletteState(snapshot);
        const panel = ui.get().casino;
        if (panel?.floor || !panel && snapshot.mySeatNo != null) ui.set({ casino: { ...snapshot, kind: 'roulette', floor: true,
          busy: panel?.busy ?? false, error: null } });
      },
      onError(error) {
        const panel = ui.get().casino;
        if (floorRouletteRoom === room && panel?.floor)
          ui.set({ casino: { ...panel, error: error.message || '룰렛 연결을 다시 확인하고 있어요.' } });
      },
    });
    floorRoulette.start();
  }
  function stopRoulette() {
    const current = ui.get().casino;
    if (current?.kind === 'roulette' && Number.isFinite(current.coinBalance)) save.setCoins(current.coinBalance);
    rouletteUnrevealedSpin = null;
    clearInterval(roulettePoll);
    roulettePoll = null;
    rouletteToken++;
    rouletteRequest++;
    if (current?.kind === 'roulette' && current.roomId) void rouletteApi.leave().catch(() => {});
  }
  function showRoulette(data, token) {
    if (token !== rouletteToken || ui.get().casino?.kind !== 'roulette') return;
    if (!data) {
      rouletteUnrevealedSpin = null;
      ui.set({ casino: { kind: 'roulette', lobby: true, rooms: ui.get().casino.rooms || [], busy: false } });
      return;
    }
    const spinKey = data.phase === 'COMPLETE' ? `${data.roundId}:${data.spunAt}` : null;
    if (spinKey && ui.get().casino?.phase === 'BETTING') rouletteUnrevealedSpin = spinKey;
    if (!spinKey) rouletteUnrevealedSpin = null;
    if (Number.isFinite(data.coinBalance) && (!spinKey || rouletteUnrevealedSpin !== spinKey)) save.setCoins(data.coinBalance);
    ui.set({ casino: { ...data, kind: 'roulette', busy: false } });
  }
  async function showRouletteLobby(token, request = rouletteRequest) {
    const list = await rouletteApi.rooms();
    if (token !== rouletteToken || request !== rouletteRequest || ui.get().casino?.kind !== 'roulette') return;
    rouletteUnrevealedSpin = null;
    ui.set({ casino: { kind: 'roulette', lobby: true, rooms: list.items || [],
      warningCount: list.warningCount, blockedUntil: list.blockedUntil, busy: false } });
  }
  function pollRoulette(token) {
    clearInterval(roulettePoll);
    roulettePoll = setInterval(async () => {
      if (token !== rouletteToken || ui.get().casino?.kind !== 'roulette' || ui.get().casino?.busy || roulettePollBusy) return;
      roulettePollBusy = true;
      const request = rouletteRequest;
      try {
        const current = await rouletteApi.state();
        if (request !== rouletteRequest || ui.get().casino?.busy) return;
        if (current) showRoulette(current, token);
        else await showRouletteLobby(token, request);
      } catch (error) {
        if (token === rouletteToken && ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, error: error.message || '룰렛 상태를 확인하지 못했어요.' } });
      } finally { roulettePollBusy = false; }
    }, 1000);
  }
  let navigation = null, navigationDots = null, navigationTick = 0;
  let walkAfterCar = null; // 차로 못 가는 목적지: 도로 끝에서 내리면 걸어서 이어 갈 곳 (1101 #14)
  // 수상택시 위 길 안내 (boatGuide.js): { pier, final, told } · boatPending: 선착장까지 걷는 안내 뒤 배로 갈 섬 선착장 { pier, final, at }
  let boatGuide = null, boatPending = null;
  let makeLook = { ...S.look };
  let interior = null, shopDoor = null; // 가게 안 장면 · 들어온 문
  let workshop = null;
  let constructionSolo=null;
  refreshResidenceLabels = () => interior?.refreshLabels?.();
  let residence = null; // 들어와 있는 주거 건물 { b, floor, unit } (로비·복도·세대 안 · 나오면 null)
  let farmTower = null; // 들어와 있는 농장 빌딩 { floor, floors } (나오면 null)
  const marketAppearance = new MarketAppearance(() => ({ car, avatar, interior, owner: save.member && save.authenticated ? save.playerId : null }));
  let motion = { moving: false, run: false, air: false }; // 다른 주민에게 보낼 내 동작
  let letterTickAt = performance.now(); // 편지 시계가 마지막으로 잰 실제 시각
  // 💌 새 퀘스트 1차: 주민 편지 시계 (프레임마다 tick · 몽실 인트로 뒤 start) — 프레임 루프보다 먼저 만든다
  const letterQuest = createLetterQuest({

    api: letterApi,

    // 끝낸 편지: 예전 퀘스트 완료 팝업(코인 날아가는 연출) + 보상 냥 · 잔액은 서버가 알려 준 값으로
    onDone: (letter) => { sfx.gold(); questCompleted({ icon: '💌', kicker: 'LETTER', heading: '부탁 완료!', title: letter.task || letter.title, coins: letter.reward || 0 }); },
    onCoins: (balance) => save.setCoins(balance),

  });
  // 📅 14일 연속 출석: 편지 시계와 같이 시작 (오늘 받을 게 있으면 달력이 열림) · 받으면 받은 것 팝업(AttendanceBang) · 옷이 생기면 옷장 다시 읽기
  const attendance = createAttendance({
    api: attendanceApi,
    onClaimed: () => sfx.gold(),
    onCoins: (balance) => save.setCoins(balance),
    onItems: () => { save.loadCustomization({ autoInit: false }).catch(() => {}); },
  });


  let myEmote = null, clockLocked = false; // myEmote: 내 감정 표현 { id, at } (emotes.js · 몸 동작은 서 있을 때만)
  let coffeeUntil = 0, coffeeShown = 0; // 남산 카페 커피 각성 (coffeeBuff.js): 끝나는 때 · 배지에 보인 남은 초
  let devDoze = false; // 개발 서버 전용: F8 로 내 캐릭터를 자리 비움 졸기로 (내 화면에서만 · 서버에 안 보냄)
  // 시작 화면: 섬 위를 천천히 도는 카메라 (소개 장면마다 다른 곳으로 날아감)
  //  a: 카메라가 서는 방향 (0 = 남쪽에서 북쪽을 봄, π = 북쪽에서 남쪽을 봄) · 그 둘레로 살짝 흔들림
  const shot = { x: 0, z: 0, r: 22, h: 13, ly: 1, a: 0 };
  const tcam = { x: 0, z: 0, r: 40, h: 26, ly: 1, a: 0 };
  // 주민 만들기: 몸 전체 / 얼굴 가까이 · 드래그로 돌려 보기
  const makeView = { zoom: 'body', spin: 0, dragging: false };
  const mk = { d: 5.2, h: 2.4, ly: 0.9, off: 1.6 };
  let makePop = 0;

  // ---------- 멀티플레이: 모두가 같은 동글서울 하나에 ----------
  const others = new Others(world, tags, { where });
  const placeLabels = new PlaceLabels(world, tags);
  let sharedVehicle = null; // 다른 주민에게 보여 줄 내 AI 차 id (그린 차·기본 차면 null) · 서버가 다시 확인함
  // 입장 · 퇴장 알림: 3초 안에 여럿이면 "○○님 외 N명" (S1, 설계 A-4). 미니게임 중엔 띄우지 않음 (1104: 퍼레이드 동작 칸을 가림)
  const peopleToasts = new PeopleToasts((text) => { if (mode !== 'mini') toast(text); });
  const net = new IslandNet({
    // ride: 끊기기 전에 동승 · 운전 중 동승자가 있었음 → 새 서버가 "서버가 바뀌어 동승이 끝남" 수를 셈 (14번 T8 지표만)
    hello: () => ({ playerId: save.online ? S.playerId : null, name: S.name, look: S.look, ...myPose(), vehicle: sharedVehicle, rental: licenseRentalCar.active || undefined, ride: rideHint(), riderHidden: !riderShown() }),
    pose: () => (mode === 'make' ? null : myPose()),
    on: {
      welcome: (m, moved) => {
        others.welcome(m, S.name);
        // 🚗 동승: 서버가 가진 내 동승 상태로 맞춤 (끊긴 동안 확인 대기였으면 같은 차 · 같은 좌석으로 다시, 없으면 그때 내림 — 14번 T3)
        if (m.ride) others.seats(m.ride);
        rideChanged(ride.restore(m.ride, m.you, (id) => others.list.get(id)?.name || '친구', { moved }));
        void refreshHomeSites(); // 끊긴 동안 지어지거나 팔린 집
        world.railway?.resync(); // 트램을 기다리거나 타고 있었으면 (새) 서버에 다시 알림
        coop.resume(); // 새로고침 · 재접속: 참여 중인 공사가 있으면 다시 보여 줌
        refreshSocial();
        void refreshNotices(); // 📢 섬에 없던 동안 온 게임 공지 → 들어오자마자 플레이 화면에
        void checkLottoWins(); // 🎉 추첨 때 없었어도 안 받은 로또 당첨금이 있으면 들어오자마자 축하 알림
        // "환영해요" 알림 다음에 보여 줌
        setTimeout(() => {
          const n = others.list.size;
          if (net.online) toast(n ? `동글서울에 주민 ${n}명이 같이 있어요! Enter로 인사해 보세요` : '지금은 혼자예요. 친구가 들어오면 여기서 같이 놀 수 있어요');
        }, 2800);
      },
      // quiet: 배포 전환 뒤 다시 붙음 · 자리 비움 정리 → 목록만 바꾸고 알림 없음 (잠깐 끊김은 서버가 아예 안 보냄)
      join: (p, quiet) => { const known = others.list.has(p.id); others.add(p); if (!quiet && !known) peopleToasts.join(p.name); },
      leave: (id, quiet) => { const r = others.list.get(id); others.remove(id); if (r && !quiet) peopleToasts.leave(r.name); },
      away: (id, on) => others.away(id, on), // 💤
      riderVisibility: (id, hidden) => others.riderVisibility(id, hidden),
      state: (ps) => others.state(ps),
      tram: (tr) => world.railway?.serverState(tr),
      tramBoard: (k) => world.railway?.serverBoard(k),
      tramAlight: (k) => world.railway?.serverAlight(k),
      rc: (m) => others.rideCar(m), // 🚗 같은 차 빠른 길: 내가 탄 차 운전자의 차 자세 (실시간 동기화 S2)
      poseFix: (m) => { // 서버가 내 move 를 버림 (이동 판정 enforce, 14번 T4): 서버가 아는 자리로 되돌림
        if (![m.x, m.z].every(Number.isFinite)) return;
        if (car.driving && m.car && [m.car.x, m.car.z, m.car.h].every(Number.isFinite)) car.place(m.car.x, m.car.z, m.car.h);
        player.position.set(m.x, world.groundY(m.x, m.z), m.z);
      },
      roster: (ps) => others.roster(ps),
      look: (id, look) => others.look(id, look),
      // 닉네임 변경: 이름표 · 친구 찾기 이름 · 내 이름(다른 탭 · 기기에서 바꿨어도 폰 마이페이지까지)
      name: (id, name, member) => {
        others.rename(id, name, member);
        if (id === net.me && member && S.name !== member) { S.name = member; save.publish(); }
      },
      vehicle: (id, v) => others.vehicle(id, v),
      drawn: (id, dv) => others.drawn(id, dv),
      status: (id, s) => others.status(id, s), // 머리 위 상태 (운전면허 진행)
      rental: (id, on) => others.rental(id, on), // 🚕 면허시험 노란 연습차
      // 다른 주민 차 색만 바뀜 (모델은 그대로). 내 차는 저장 응답으로 이미 바꿨으므로 여기서는 다른 주민만
      vehicleAppearance: (m) => others.appearance(m),
      denied: () => { sharedVehicle = null; }, // 서버가 내 차로 인정하지 않음 → 다른 주민에겐 기본 차로 보임
      // nb: 시연 3인을 뺀 AI 주민의 말 — 말풍선 없이 채팅 기록에만 (서버가 표시, 2026-11-20)
      chat: (id, text, m) => { if (m?.nb) return; others.chat(id, text); if (id !== net.me) sfx.talk(); },
      agentChat: (m) => agentConversation.observe(m),
      emote: (id, e) => others.emote(id, e),
      demoNpc: (m) => applyDemoNpcs(others, m, (x, z) => world.groundY(x, z)), // 시연 NPC 종빈 · 현민
      demoRide: (m) => ride.demoOffer(m), // 시연 NPC 가 내 차에 타도 되는지 물음 (동승 카드)
      fishShowcase: message => others.fishShowcase(message),
      fishBite: message => seaFishing.liveSignal(message), // 실시간 입질 (가짜 · 진짜) — 내 찌에만 옴
      fishing: (id, phase, fish) => others.fishing(id, phase, fish),
      // 서버가 정시 추첨을 마치면 섬 모두에게 알림 → 은행 창이 열려 있으면 새로 불러옴
      // LLM NPC: 대사(say)는 섬 모두에게 → 근처 주민에게 말풍선 (말을 건 본인은 대화창으로 봄)
      //  동행(같이 가기 · 따라가기 · 차, 10-4)도 섬 모두에게 (실시간 동기화 S6): from(owner) 화면만 주민을 걸리고 npc.pose 를 보내고,
      //  다른 화면(일행 포함)은 그 자세로 그림 (원격 주민) → 모든 화면에서 같은 자리. 손 흔들기 · 돌아가기는 누른 사람에게만
      npc: (m) => {
        // 플레이어가 주민에게 한 말 (S5, 서버가 일반 채팅과 같은 검열을 거침) → 말한 주민 머리 위 말풍선. 말한 본인은 대화창으로 봄
        if (m.ask) { if (m.from && m.from !== net.me) { others.chat(m.from, m.ask); sfx.talk(); } return; }
        // 주민 생각 (설계 ai-npc-world S7): AI 가 계획표 한 줄을 바꿈 → 그 날 계획표를 다시 받는다
        if (m.plan != null) { npcLife.refresh(m.plan); return; }
        const n = llmNpcs.get(m.code);
        if (!n) return;
        const w = n.npc.walker;
        // 동행 주민 자세 (S6, owner 화면이 보냄 · 0.1초마다) → 원격 주민 보간
        if (m.pose) { if (!npcDriving.has(m.code)) w.remotePose(m.pose); return; }
        // 동행 세션 끝 (10-4 · S6 모두에게): 서버가 준 마지막 자리 · 시각에서 계획표 자리로 따라잡기 + button.leave 한마디 (owner 가 [그래, 가 봐] 를 눌렀으면 대화창으로 이미 봄)
        if (m.companion === 'end') {
          npcDriving.delete(m.code); npcPoseSent.delete(m.code); companion.fromNpc(m.code, null, false);
          const ago = Number.isFinite(m.at) ? (serverNow() - m.at) / 1000 : 0;
          if (w.end(m.seq, { x: m.x, z: m.z, ago }) && m.say && m.from !== net.me) others.npcSay(m.code, m.say, () => ({ x: n.npc.x, y: 0, z: n.npc.z }));
          return;
        }
        if (m.companion === 'start') {
          if (m.from === net.me) { npcDriving.add(m.code); n.npc.command(m); if (m.act === 'follow') companion.fromNpc(m.code, npcShown(m.code, n.def.name), true); } // 내가 owner → 내 화면이 몬다
          else w.startRemote();
        } else if (m.act) n.npc.command(m);
        // 대화 멈춤 (5-5): 누가 말을 걸면 모든 화면에서 멈춤 (hold = 끝 시각 서버 ms, 0 이면 풀림 → 계획표 자리로 따라잡기). 같이 다니는 화면은 무시
        if (m.hold !== undefined) n.npc.walker.hold(m.hold ? (m.hold - serverNow()) / 1000 : 0, { by: m.by || null, wake: !!m.wake });
        if (m.say && (m.from !== net.me || m.promise)) others.npcSay(m.code, `${m.by ? `(${m.by}에게) ` : ''}${m.say}`, () => ({ x: n.npc.x, y: 0, z: n.npc.z }));
        // 약속 시각 (설계 14-2 9단계, 알림은 내가 owner 일 때만): 주민이 내 옆에 나타나 먼저 말 걸고 같이 감
        if (m.promise && m.say && m.from === net.me) { sfx.talk(); toast(`🤙 ${npcShown(m.code, n.def.name)}: ${m.say}`); }
      },
      // 배치형 단독주택: 누가 짓거나 옮김(put) · 팔림(del)
      home: (m) => {
        if (m.op === 'put' && m.home) placedHomes.put(m.home);
        else if (m.op === 'del' && m.propertyId) { placedHomes.remove(m.propertyId); if (homePlacing?.propertyId === m.propertyId) cancelHomePlacement(); }
      },
      lotto: (m) => {
        if (!Array.isArray(m.numbers)) return;
        // 당첨 번호는 게임 공지({ t:notice })로 따로 와서 플레이 화면에 뜸 (소리도 거기서)
        ui.set({ lottoDrawn: m.roundNo });
        // 당첨금은 바로 들어오지 않고 은행에서 받음 → 당첨됐으면 축하 알림
        void checkLottoWins();
      },
      // 📢 게임 공지 (로또 추첨 · 상점 새 물건): 지금 섬에 있으면 바로 플레이 화면에
      notice: (m) => {
        if (!m.notice) return;
        queueNotices([m.notice]);
        // 폰 공지 앱 배지: 새 공지 하나 = 안 읽은 공지 하나 (모두에게 한꺼번에 가므로 서버에 다시 묻지 않음)
        const s = ui.get().social;
        if (s) ui.set({ social: { ...s, notices: (s.notices || 0) + 1 } });
      },
      casinoJackpot: (m) => {
        if (!Number.isFinite(m.payout) || typeof m.name !== 'string') return;
        const id = performance.now();
        ui.set({ casinoAnnouncement: { id, name: m.name, payout: m.payout } });
        setTimeout(() => {
          if (ui.get().casinoAnnouncement?.id === id) ui.set({ casinoAnnouncement: null });
        }, 6000);
        if (save.member && save.authenticated) walletApi.wallet().then((w) => save.setCoins(w?.coinBalance)).catch(() => {});
      },
      // 📱 친구 신청 · 메시지: 열려 있는 폰 화면은 ui.socialEvent 를 보고 새로 불러옴
      //  오른쪽 위 메일 팝업으로 알림 (같이 오는 메일은 같은 상대에게 한 번만 오므로 팝업은 이 소식이 띄움)
      friend: (m) => {
        const who = m.from?.nickname || '주민';
        const pop = { request: ['FRIEND_REQUEST', '친구 신청', `${who}님이 친구가 되고 싶어 해요. 친구 앱에서 수락할 수 있어요.`],
          accept: ['FRIEND_ACCEPTED', '친구가 됐어요', `${who}님이 친구 신청을 받아 줬어요. 이제 메시지를 주고받을 수 있어요.`],
          flower: ['FLOWER_GIFT', '꽃다발이 왔어요', `${who}님이 꽃다발을 보냈어요. 가방에 넣어 두었어요.`],
          bestFriend: ['BEST_FRIEND', '베스트프렌드가 됐어요', `${who}님과 베스트프렌드가 됐어요! 💗`] }[m.kind];
        if (pop && !firstTut) { sfx.gold(); mailPopup({ kind: pop[0], title: pop[1], body: pop[2], app: 'friends' }); }
        if (m.kind === 'flower') void refreshBouquets();
        socialEvent({ ...m, type: 'friend' });
        refreshSocial();
      },
      dm: (m) => {
        if (!m.from?.playerId || !m.msg) return;
        const watching = ui.get().phone?.with?.playerId === m.from.playerId;
        if (!watching) {
          sfx.open(); toast(`💬 ${m.from.nickname}: ${m.msg.text}`);
          ui.merge('social', { unread: (ui.get().social?.unread || 0) + 1 });
        }
        socialEvent({ ...m, type: 'dm' });
      },
      // ✉️ 새 메일 (친구 신청 · 판매 · 로또 · 압류 · 부동산 수익 · 검수 · 방명록): 오른쪽 위에 제목 · 내용 짧게 팝업 (MailPopups)
      //  방명록은 받을 때 섬에 없었으면 다음에 섬에 들어올 때 서버가 보냄 → 그때 팝업
      mail: (m) => {
        if (!m.mail) return;
        // 친구 신청 · 수락 · 꽃다발 · 베프는 friend 소식이 이미 팝업을 띄웠으니 한 번만
        // 로또 당첨 메일은 checkLottoWins 축하 알림이 대신 알림
        const lottoWin = m.mail.kind === 'LOTTERY_RESULT' && m.mail.data?.prize > 0;
        if (!firstTut && !lottoWin && !m.mail.kind?.startsWith('FRIEND_') && !['FLOWER_GIFT', 'BEST_FRIEND', 'NPC_LETTER'].includes(m.mail.kind)) { sfx.gold(); mailPopup(m.mail); } // 주민 편지는 오른쪽 ❗ 가 번쩍여 알림 (QuestBang)
        ui.merge('social', { mail: (ui.get().social?.mail || 0) + 1 });
        socialEvent({ ...m, type: 'mail' });
        // 판매 · 당첨금 · 압류 정산은 냥이 바뀜 → 잔액 다시
        const coinMail = ['MARKET_SOLD', 'VEHICLE_SOLD', 'LOAN_FORECLOSED'].includes(m.mail.kind)
          || (m.mail.kind === 'ADMIN_NOTICE' && m.mail.data?.type === 'COIN');
        if (coinMail && save.member && save.authenticated)
          walletApi.wallet().then((w) => save.setCoins(w?.coinBalance)).catch(() => {});
      },
      // 🏗️ 협동 건설 퀘스트 (공사 현장)
      coop: (m) => coop.receive(m),
      // 🚗 친구 차 같이 타기: 탔으면 친구 차를 따라가고, 내렸으면 차 옆 걸을 수 있는 자리에 섬
      ride: (m) => {
        const got = ride.receive(m, net.me, (id) => others.list.get(id)?.name || '친구');
        if (m.t === 'ride') others.seats(m); // 다른 동승자 좌석 자리
        rideChanged(got, m);
      },
      // lost(잠깐 끊김이 3초 넘음): 동승은 지우지 않고 확인 대기 → 다시 붙은 welcome.ride 로 결정. 그 밖(강퇴 · 자리 비움 정리)은 내림
      reset: (why) => {
        if (why === 'lost') ride.suspend();
        else { const lent = !!ride.lent; if (ride.riding) getOffRide(); ride.clear(); if (lent) dropLentCar(); }
        others.clear();
      },
      duplicate: () => expireSession('duplicate'),
    },
  });
  // 로그인한 채 오래 켜 둬도 풀리지 않게 (게임 화면에 있는 동안 · 로그인 만료 안내 중엔 쉼)
  const stopKeepAlive = startKeepAlive({ active: () => save.member && save.authenticated && mode !== 'title' && !ui.get().authExpired, ping: () => authApi.keepAlive() });
  let lastRiderHidden = !riderShown();
  const offRiderVisibility = prefs.subscribe(() => {
    const hidden = !riderShown();
    if (hidden === lastRiderHidden) return;
    lastRiderHidden = hidden;
    net.send({ t: 'rider.visibility', hidden });
  });
  if (world.railway) { world.railway.send = (m) => net.send(m); world.railway.online = () => net.online; } // 트램은 서버가 움직임 (못 붙었으면 이 화면 혼자)
  // 🚗 친구 차 같이 타기 (동승). 시연: "같이 타자" 라고 한 동행 AI 주민이 타러 오면 묻지 않고 태움
  // 시연(나현, 2026-11-20): 나현의 동승은 자동으로 받지 않는다 → 운전자 화면에 기존 동승 요청 카드(수락 · 거절)가 뜬다
  const ride = new RideAlong({ net, autoAccept: (m) => companionRiding() && m.from === companion.current()?.publicId && !agentConversation.state?.demoCompanion,
    // 시연 NPC 종빈 · 현민 동승 카드의 수락 · 거절 → 서버 (DemoTrio)
    demoAnswer: (r, ok) => void call('POST', `/demo-trio/${encodeURIComponent(r.code)}/ride`, { ok }).catch(() => {}) });
  function rideHint() { return ride.riding || ride.hasRiders || undefined; }
  let rideCar = null; // 동승 중 마지막으로 본 친구 차 자리 { x, z, h } (내릴 자리 계산)
  // got: rideAlong.receive · restore · tick 의 결과. m: 받은 메시지 (ride.car 의 자리 · 카드)
  function rideChanged(got, m) {
    if (got === 'handed') { // 🔑 내 차를 넘겨줌: 그 차는 이제 넘겨받은 사람 화면이 몰고, 나는 내 좌석에 탄다 (14번 T2)
      if (car.root.visible) car.dismiss();
      ui.set({ driving: false, speed: 0 });
      got = 'on';
    }
    if (got === 'on') { airborne = false; vy = 0; stopNavigation(); setFirstPerson(false); }
    if (got === 'off') getOffRide();
    if (got === 'car') takeRideCar(m);
    if (got === 'own') dropLentCar();
  }
  // 🔑 ride.car: 넘겨받은 친구 차(ride.lent) · 돌려받은 내 차를 서버가 정한 자리에. park 면 세워 두고 옆에 내림, 아니면 이어서 운전
  function takeRideCar(m) {
    const x = Number(m?.x), z = Number(m?.z), h = Number(m?.h) || 0;
    if (mode !== 'world' || !Number.isFinite(x) || !Number.isFinite(z)) return;
    rideCar = null;
    if (ride.lent) wearLentCar(m.v);
    if (car.driving) car.leave();
    car.root.position.y = world.levelY ? world.levelY(x, z, player.position.y - SEAT_Y) : world.groundY(x, z);
    car.place(x, z, h);
    if (m.park) {
      const [px, pz] = dropSpot({ x, z, h }, (a, b) => world.canWalk(a, b, 0.35));
      player.position.set(px, world.groundY(px, pz), pz);
      ui.set({ driving: false, speed: 0 });
      net.forcePose();
      return;
    }
    enterCar();
    cam.yaw = h + Math.PI;
    net.forcePose();
  }
  // 넘겨받은 차 겉모습: 서버가 보낸 주인 카드의 차종 · 등급 · 색 (모델 GLB 는 안 받음 — 다른 주민 화면은 주인 카드 그대로)
  function wearLentCar(v) {
    const c = chassisOf(v?.tpl);
    unmountDrawn();
    equipChassis(car, { bodyClass: c.bodyClass, grade: c.grade, realModel: c.realModel ?? null,
      color: typeof v?.app?.p === 'string' ? v.app.p : DEFAULT_BODY_COLOR, physics: v?.tpl?.physics });
  }
  // 🔑 ride.own · 끊긴 뒤: 빌린 차를 내려놓고 내 차(서버에 고른 차 · 그린 탈것)로 되돌림. 서 있던 자리 그대로
  function dropLentCar() {
    if (car.driving) { car.leave(); stopNavigation(); }
    car.dismiss();
    ui.set({ driving: false, speed: 0 });
    void equipMyCar().catch(() => useLocalChassis());
    net.forcePose();
  }
  function getOffRide() {
    if (!rideCar) return;
    const [x, z] = dropSpot(rideCar, (px, pz) => world.canWalk(px, pz, 0.35));
    player.position.set(x, world.groundY(x, z), z);
    rideCar = null;
  }
  const coop = new CoopSites({ world, net, save, onSession:syncWorkshop });
  constructionSolo=new ConstructionSoloSession({api:gameApi,progressApi:gameProgressApi,save,getLobby:()=>coop.session,
    leaveLobby:()=>coop.leave(),onEnter:run=>{keys.clear();stopNavigation();setMode('constructionSolo');ui.set({constructionSolo:{ticketId:run.ticketId,profile:run.profile,look:structuredClone(S.look)}});},
    onExit:()=>{keys.clear();setMode('world');snapCamera();canvas.focus({preventScroll:true});save.refreshCoins().catch(()=>{});}});
  coop.onPose=(m)=>workshop?.pose(m);
  async function enterConstructionSolo(){
    try{return await constructionSolo.startFromSite();}catch(e){toast(e.message);return false;}
  }
  let constructionEntrySite=null;
  function chooseConstruction(){
    if(coop.session){syncWorkshop(coop.session);return;}
    constructionEntrySite=nearest?.siteId;
    keys.clear();stopNavigation();setMode('constructionEntry');
  }
  function syncWorkshop(session) {
    if(session?.labGame){
      const me=session.players?.find(p=>p.playerId===save.playerId);
      if(me?.left==='NONE'&&['PLAYING','FINISHED'].includes(session.status)&&session.lab&&['world','constructionTeam'].includes(mode)){
        if(mode!=='constructionTeam'){workshop?.dispose();workshop=null;keys.clear();coop.release();coop.inside=true;setMode('constructionTeam');}
        ui.set({constructionTeam:{sessionId:session.sessionId,myId:save.playerId,look:structuredClone(S.look),session}});
      }
      return;
    }
    if(mode==='constructionTeam'){coop.inside=false;keys.clear();setMode('world');ui.set({constructionTeam:null});snapCamera();}

    if(needsLegacyConstructionWorkshop(session) && ['world','construction'].includes(mode)) {
      const me=session.players?.find(p=>p.playerId===save.playerId);
      if(!me || me.left!=='NONE')return;
      if(workshop?.session.sessionId===session.sessionId){workshop.sync(session);return;}
      workshop?.dispose();keys.clear();coop.release();
      workshop=new CoopWorkshop({session,myId:save.playerId,look:S.look,
        peerLook:id=>[...others.list.values()].find(p=>p.vk===`player:${id}`)?.look,send:m=>net.send(m)});
      coop.inside=true;setMode('construction');canvas.focus({preventScroll:true});
    } else if(!needsLegacyConstructionWorkshop(session) && workshop) {
      workshop.dispose();workshop=null;coop.inside=false;keys.clear();
      if(mode==='construction'){setMode('world');snapCamera();}
    }
  }
  function interactWorkshop() {
    if(!workshop)return;
    if(workshop.atExit){ui.set({coopExitPrompt:true});return;}
    const it=workshop.nearest;if(!it)return;
    coop.interact({...it,px:workshop.player.position.x,pz:workshop.player.position.z});
  }
  // 🌱 농장섬 밭 · 농부 보리 (내 텃밭 작물 모형 · 칸 앞 E)
  const farm = new FarmField({ world, save, hooks: {
    talk: (d) => { sfx.click(); openDialog(d); },
    openFarmApp: () => api.openPhone('farm'),
    openRealty: () => api.openRealty(),
    openFarmShop: () => openShopPanel('farmshop'), // 농부 보리: 텃밭이 없으면 그 자리에서 분양 창
    pickSeed: (pick) => openShopPanel('farmseed', { pick }), // 씨앗이 여러 종류일 때 심을 씨앗 고르기 (components/FarmShop.jsx)
    enterTower: (door) => { sfx.open(); hideHint(); shopDoor = door; enterFarmFloor(1); },
    changed: () => { if (interior?.farmTower) interior.syncMine(farm.data?.farms); },
    arrived: () => { void loadTowerFloors(); }, // 섬에 들어오면 빌딩 높이(층 수)를 맞춤
    claimed: () => { if (interior?.farmTower) enterFarmFloor(interior.farmTower.floor, { stay: true }); else void loadTowerFloors(); },
  } });
  const CHAT_HIDDEN = 'chatHidden';
  // 🎵 장소별 배경음악 (bgm.js)
  //  플레이어는 페이지에 하나 (getBgm · 엔진을 다시 만들어도 같은 것 → 예전 엔진의 곡이 뒤에 남아 겹치지 않게)
  const bgm = getBgm({ publish: (music) => ui.set({ music }) });
  function toggleMusic() {
    const resting = bgm.resting;
    bgm.toggle();
    toast(resting ? '🎵 배경음악을 다시 틀었어요' : bgm.settings.on ? '🎵 배경음악을 켰어요' : '배경음악을 껐어요 (Shift+M 으로 다시 켜기)');
  }
  function syncBgm() {
    const p = player?.position, out = mode === 'world' && p;
    const at = { mode, interiorKind: interior?.kind, driving: car.driving, riding: ride.riding, taxi: taxi.riding, seaFishing: seaFishing.active, area: out ? world.areaName(p.x, p.z) : null, inClub: !!out && inClubZone(p.x, p.z), tutorial: mode === 'world' && !!firstTut }; // 첫 튜토리얼 동안 Plain Loafer
    bgm.play(bgmTrackFor(at), bgmPlaceFor({ ...at, interiorPlace: mode === 'interior' ? interiorPlace() : null, placeName: out ? world.placeName(p.x, p.z) : null }));
  }
  // 섬 위: 운전 · 수상택시 · 구역이 바뀌는 걸 실제 시간 0.2초마다 확인 (프레임이 느려 dt 가 잘려도 늦지 않게)
  let bgmAt = 0;
  function tickBgm() { const now = performance.now(); if (now - bgmAt < 200) return; bgmAt = now; syncBgm(); }
  // 📱 폰 앱 배지 (안 읽은 메시지 · 받은 친구 신청 · 안 읽은 메일) — 회원만, 서버가 정본
  let socialSeq = 0;
  function socialEvent(e) { ui.set({ socialEvent: { ...e, seq: ++socialSeq } }); }
  // 🌸 꽃 주기 (폰 친구 목록에서만) · 내 꽃다발 수 (가방 /me/inventory)
  let bouquetSeq = 0;
  async function refreshBouquets() {
    if (!save.member || !save.authenticated) { ui.set({ bouquets: 0 }); return; }
    const seq = ++bouquetSeq, owner = save.playerId;
    try {
      const r = await walletApi.inventory();
      if (seq !== bouquetSeq || owner !== save.playerId) return;
      ui.set({ bouquets: (r.items || []).find((it) => it.itemCode === 'FLOWER_BOUQUET')?.quantity || 0 });
    } catch { /* 다음에 다시 */ }
  }
  let flowerBusy = false;
  async function giveFlower(playerId, nickname) {
    if (!save.member || !save.authenticated) { toast('꽃 주기는 회원만 할 수 있어요'); return; }
    if (!playerId) { toast('친구 목록을 불러오는 중이에요. 잠시 뒤 다시 해 주세요'); void refreshSocial(); return; }
    if (!(ui.get().bouquets > 0)) { sfx.miss(); toast('💐 꽃다발이 없어요. 농부의마켓 꽃 부스에서 살 수 있어요'); return; }
    if (flowerBusy) return;
    flowerBusy = true;
    try {
      const r = await socialApi.flower(playerId);
      ui.set({ bouquets: r.bouquets });
      const b = r.bond || {};
      sfx.gold();
      // 오른쪽 위 팝업 (베스트프렌드가 된 건 서버 소식 { t:friend, kind:bestFriend } 이 따로 팝업)
      mailPopup({ kind: 'FLOWER_GIFT', title: `${nickname}님에게 꽃다발을 줬어요`, app: 'friends',
        body: b.becameBest ? '친한 친구 점수를 다 모았어요!' : b.gained ? `친한 친구 ${Math.min(b.points, b.target)}/${b.target}` : '친한 친구 점수는 하루에 한 번만 올라요' });
      socialEvent({ type: 'friend', kind: 'flower-sent' });
      void refreshSocial();
    } catch (e) { sfx.miss(); toast(e.message || '꽃다발을 주지 못했어요'); }
    finally { flowerBusy = false; }
  }
  // 📢 게임 공지 대기열: 맨 앞부터 기존 알림(toast) 모양으로 하나씩 띄움 (입장 · 퇴장 알림과 같은 줄)
  //  띄운 공지는 본 것 → 회원은 서버에 '여기까지 봄' 이 남아 다음에 들어오면 그 뒤 공지만 뜸 (손님은 지금 화면에서만)
  const shownNotices = new Set();
  let noticeT = 0;
  function queueNotices(items) { ui.set({ notices: mergeNotices(ui.get().notices, items, shownNotices) }); pumpNotices(); }
  function pumpNotices() {
    if (noticeT) return;
    const [n, ...rest] = ui.get().notices;
    if (!n) return;
    const { mode, photo } = ui.get();
    // 플레이 화면이 보일 때만 (미니게임 · 사진 모드 중이면 나올 때까지 기다림)
    if ((mode !== 'world' && mode !== 'interior') || photo) { noticeT = setTimeout(() => { noticeT = 0; pumpNotices(); }, 1000); return; }
    shownNotices.add(n.id);
    ui.set({ notices: rest });
    sfx.gold(); toast(n.local ? n.title : noticeText(n), NOTICE_MS);
    if (!n.local && save.member && save.authenticated) noticeApi.seen(n.id).catch(() => { /* 다음에 들어오면 다시 뜸 */ });
    noticeT = setTimeout(() => { noticeT = 0; pumpNotices(); }, NOTICE_MS);
  }
  // 🎉 안 받은 로또 당첨금: 공지 줄에 축하 알림 한 번 (같은 당첨은 이번 접속에서 다시 띄우지 않음 · 은행에서 받으면 끝)
  let lottoCheer = '';
  async function checkLottoWins() {
    if (!save.member || !save.authenticated) return;
    const owner = save.playerId;
    try {
      const r = await lottery.load();
      if (owner !== save.playerId) return;
      const text = unclaimedText(r.unclaimed), key = `${owner}:${(r.unclaimed?.tickets || []).map((t) => t.roundNo).join(',')}`;
      if (!text || key === lottoCheer) return;
      lottoCheer = key;
      ui.set({ notices: [...ui.get().notices, { id: `lotto-win:${key}`, local: true, title: text }] });
      pumpNotices();
    } catch { /* 다음에 들어올 때 다시 */ }
  }
  async function refreshNotices() {
    if (!save.member || !save.authenticated) return;
    const owner = save.playerId;
    try {
      const r = await noticeApi.pending();
      if (owner === save.playerId) queueNotices(r.items);
    } catch { /* 다음에 들어올 때 다시 */ }
  }
  async function refreshSocial() {
    if (!save.member || !save.authenticated) { ride.setFriends([]); others.setFriends([]); others.setBestFriends([]); ui.set({ social: null, bouquets: 0 }); return; }
    const owner = save.playerId;
    try {
      const [r, m, n] = await Promise.all([socialApi.friends(), mailApi.unread(), noticeApi.unread().catch(() => ({ unread: 0 }))]);
      if (owner !== save.playerId) return;
      const friends = r.friends.map((f) => f.nickname);
      ride.setFriends(friends); // 같이 타기 프롬프트는 친구 차에만
      others.setFriends(friends); // 지도에서는 같은 섬에 있는 친구를 별도 표식으로 강조
      others.setBestFriends(r.friends.filter((f) => f.bestFriend).map((f) => f.nickname)); // 이름표 옆 💗 (서로에게만)
      void refreshBouquets();
      ui.set({ social: { unread: r.friends.reduce((n, f) => n + (f.unread || 0), 0), requests: r.incoming.length, mail: m.unread || 0, notices: n.unread || 0 } });
    } catch { /* 배지는 다음에 다시 */ }
  }
  function myPlace() {
    const full = modePlace(mode, miniEntry?.game);
    if (full) return full;
    if (mode === 'interior') return interiorPlace();
    if (trainRide && world.railway?.boarded !== false) return 'train'; // 승강장에서 기다리는 동안은 섬에 보임
    if (taxi.riding || follow?.boat) return 'boat'; // 관리자 따라가기: 따라가는 사람이 배면 나도 배
    if (firstTut) return `shop:tutorial:${String(save.playerId || 'me').replace(/-/g, '').slice(0, 32)}`; // 첫 튜토리얼: 나만 있는 방 (서로 안 보임)
    if (tour) return 'tour';
    return 'world';
  }
  // 건물 안 장소: 회원 집·부동산 방문 space:<id> · 가게 shop:<kind> · 층이 있는 건물은 층까지 (농장 빌딩 shop:farmtower:<층> · 주거 건물 shop:residence:<건물>-<층>)
  function interiorPlace() {
    if (housing.active) return `space:${housing.space.spaceId}`;
    const kind = interior?.kind || shopDoor?.shop || 'home';
    if (interior?.farmTower) return `shop:${kind}:${interior.farmTower.floor}`;
    if (interior?.residence) return `shop:${kind}:${interior.residence.code}-${interior.residence.floor}`;
    return `shop:${kind}`;
  }
  // 물고기 자랑을 하는 자리: 섬 'world' · 집 안 'home' (회원 집 · 혼자 쓰는 집 · 가구 놓기 · 미리보기 중은 빼고) · 그 밖은 null
  function fishShowAt() {
    if (mode === 'world') return 'world';
    if (mode !== 'interior' || interior?.kind !== 'home' || !interior.avatar || tryRoom || decorRoom) return null;
    return interior.editMode || interior.placing || interior.fitting ? null : 'home';
  }
  let fishShownAt = null; // 자랑을 시작한 자리 (바뀌면 물고기를 내림)
  // 같이 들어가는 방: 방 안 자리를 보내고 같은 방(같은 장소 문자열) 주민을 방 안에 그림
  //  손님 집(home)은 사람마다 다른 방이라 혼자 (회원 집 방문은 space: 로 같이)
  function sharedRoom() {
    if (mode !== 'interior' || !interior?.player) return null;
    if (!housing.active && interior.kind === 'home') return null;
    return interiorPlace();
  }
  // 벤치·의자에 앉기 (가까이 가서 E): 플레이어에게 가까운 빈 자리 · 벤치 앞 (테이블 의자는 테이블 중심) 을 봄 · 움직이거나 E로 일어남
  //  saved: 앉기 전 서 있던 자리 (일어서면 먼저 그리로) · away: 바깥 방향 (테이블 반대쪽 · 벤치 앞)
  function sitOnBench(it) {
    if (car.driving || taxi.riding || ride.riding) return;
    const p = player.position, d = (q) => Math.hypot(q[0] - p.x, q[1] - p.z);
    const i = it.seats.reduce((a, q, n) => (d(q) < d(it.seats[a]) ? n : a), 0), [sx, sz] = it.seats[i];
    if (!seated) hipH = avatar.hipHeight();
    const saved = seated?.saved ?? (standSlide ? [standSlide.x1, standSlide.z1] : [p.x, p.z]);
    standSlide = null;
    if (navigation?.automatic) { navigation.automatic = false; if (ui.get().navigation) ui.set({ navigation: { ...ui.get().navigation, automatic: false } }); }
    const front = it.fronts?.[i] ?? null; // fronts: 자리마다 일어서는 곳 (앞이 막힌 벤치) → 바깥 방향도 그쪽
    seated = { x: sx, z: sz, yaw: it.ry, seatH: it.seatH, front, away: seatAway([sx, sz], it.ry, it.table, front), saved, lie: !!it.lie, water: !!it.water, swim: it.inside ? { inside: it.inside, surfaceY: it.surfaceY } : null }; // lie: 선베드 (하늘 보고 눕기) · water: 수영장 · 온탕에 담금 · swim: 물 안을 헤엄쳐 다님 (swim.js)
    sfx.click();
  }
  // 수영장 · 온탕 들어가기 (물가에서 E): 수영복 (category 'swim') 을 입었으면 물속 자리에 몸을 담금 (벤치 앉기와 같음 · WASD 로 헤엄 · E 로 나옴)
  //  안 입었으면 가진 수영복으로 자동으로 갈아입고 들어감 (swimChange.js · 회원) · 수영장 둘레를 나가면 원래 옷으로
  async function enterWater(it) {
    if (!it.water) { sfx.click(); toast(it.message || POOL_MESSAGE); return; }
    if (!wearingSwim(S.look)) {
      if (swimChanger.busy) return;
      if (!(await swimChanger.change())) { sfx.click(); toast(it.message || POOL_MESSAGE); return; } // message: 한강공원 물놀이장은 상점 위치 안내가 다름 (hanParkScene.hanPool)
      swimLookChanged(); toast(AUTO_SWIM_TOAST);
      if (seated || mode !== 'world' || Math.hypot(player.position.x - it.x, player.position.z - it.z) > it.r + 1) return; // 갈아입는 사이 자리를 떴으면 들어가지 않음
    }
    sitOnBench({ ...it.water, water: true });
  }
  // 자동으로 갈아입힌 수영복: 물 밖에서 수영장 · 온탕 둘레(POOL_AREA_R)를 벗어나거나 섬 밖 화면(건물 · 미니게임)이면 원래 옷으로 (1초마다 봄)
  function checkSwimRestore(now) {
    if (now < swimCheckAt) return;
    swimCheckAt = now + 1000;
    if (!swimChanger.state) return;
    const onIsland = mode === 'world', p = onIsland ? player.position : null;
    const nearPool = !!p && world.interactables.some((i) => i.kind === 'pool' && Math.hypot(p.x - i.x, p.z - i.z) < POOL_AREA_R);
    if (!swimChanger.shouldRestore({ inWater: onIsland && !!seated?.water, nearPool, onIsland })) return;
    void swimChanger.restore().then((ok) => { if (ok) { swimLookChanged(); toast(RESTORED_TOAST); } });
  }
  // 옷장에서 입을 때와 같이: 집 안 거울 · 섬 위 내 주민을 다시 그리고 다른 주민에게도 알림
  function swimLookChanged() { interior?.setLook(S.look); if (mode === 'world') rebuildPlayer(); net.lookChanged(S.look); }
  // 다른 주민이 (x, z) 가까이 서 있나 (일어설 자리 고르기)
  function personNear(x, z) {
    for (const r of others.list.values()) {
      const q = r.av.root.position;
      if (r.av.root.visible && Math.hypot(q.x - x, q.z - z) < PERSON_CLEAR) return true;
    }
    return false;
  }
  // 일어나기: 앉기 전 자리 → 바깥 → 왼쪽 → 오른쪽 중 처음으로 빈 곳으로 짧게 미끄러져 섬 (seatStand.js)
  function standUp() {
    if (!seated) return;
    // 일어설 자리: 몸이 겨우 들어가는 틈(가구 · 기둥 사이)이 아니라 둘레가 조금 트인 곳 — 먼저 넉넉하게(0.55) 찾고, 없으면 몸 크기(0.3)로
    const roomy = (x, z) => world.canWalk(x, z, 0.55) && !personNear(x, z), fits = (x, z) => world.canWalk(x, z) && !personNear(x, z);
    let free = roomy;
    // 물에서 나오기: 헤엄쳐 온 자리에서 가장 가까운 물 밖 (들어온 물가로 되돌아가지 않음)
    if (seated.swim) {
      let out = swimExit(seated.x, seated.z, roomy);
      if (!out && (out = swimExit(seated.x, seated.z, fits))) free = fits;
      if (out) { seated.saved = out; seated.front = null; }
    }
    let [x1, z1] = pickStandSpot({ seat: [seated.x, seated.z], away: seated.away, saved: seated.saved, front: seated.front }, free);
    // 후보가 다 막혔으면 (가구 · 테이블에 둘러싸인 자리) 둘레를 넓혀 가며 가장 가까운 빈 곳 — 막힌 자리에 서서 갇히지 않게
    if (!free(x1, z1)) {
      search: for (const test of [roomy, fits]) for (let r = 0.5; r <= 3; r += 0.25) for (let k = 0; k < 16; k++) {
        const a = Math.atan2(seated.away[0], seated.away[1]) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const x = seated.x + Math.sin(a) * r, z = seated.z + Math.cos(a) * r;
        if (test(x, z)) { x1 = x; z1 = z; free = test; break search; }
      }
    }
    // 미끄러짐은 지금 몸이 있는 곳에서 출발 (선베드에 누우면 몸이 자리에서 비켜나 있어 자리에서 출발하면 '옮겨졌다'고 보고 그만둠)
    const p = player.position;
    applyLie(player, null);
    standSlide = { x0: p.x, z0: p.z, x1, z1, t: 0, px: p.x, pz: p.z };
    if (Math.hypot(x1 - seated.x, z1 - seated.z) > 0.05) yaw = Math.atan2(x1 - seated.x, z1 - seated.z);
    seated = null;
  }
  function myPose() {
    if (sharedRoom()) {
      const p = interior.player.position;
      const parked=car.root.visible && car.parked ? {x:car.pos.x,z:car.pos.z,h:car.heading,d:false} : null;
      const a = interior.rouletteSeat || interior.sofaSeat || interior.homeSeat ? 'bench' : interior.studySeat ? 'study' : follow?.walkingInside ? 'walk' : keys.size && !ui.get().shop && !ui.get().casino && !ui.get().chatOpen ? 'walk' : 'idle';
      return { x:p.x,y:p.y,z:p.z,yaw:interior.yaw,a,pl:myPlace(),car:parked };
    }
    const p = player.position;
    const networkPosition = driverNetworkPose(car, p);
    const a = seaFishing.active ? 'fish' : taxi.riding || car.driving || ride.riding || follow?.boat ? 'sit' : seated ? (swimming ? 'walk' : 'bench') : motion.air ? 'air' : motion.moving ? (motion.run ? 'run' : 'walk') : 'idle';
    const c = car.root.visible && (car.parked || car.driving) ? { x: car.pos.x, z: car.pos.z, h: car.heading, d: car.driving } : null;
    if (seated?.swim) return { x: seated.x, y: world.groundY(seated.x, seated.z), z: seated.z, yaw, a, pl: myPlace(), car: c }; // 물 안: 몸은 엎드려 비켜 놓았으니 몸 가운데 (다른 화면이 물 안 'walk' 를 헤엄으로 그림)
    if (seated?.lie) return { x: seated.x, y: world.groundY(seated.x, seated.z), z: seated.z, yaw, a, pl: myPlace(), car: c }; // 선베드: 몸은 발끝 기준으로 눕혔으니 자리 가운데를 보냄 (다른 화면이 선베드를 찾음)
    return { x: networkPosition.x, y: networkPosition.y, z: networkPosition.z, yaw, a, pl: myPlace(), car: c };
  }
  // 주민 목록에 보여 줄 "어디 있는지"
  function where(place, x, z) {
    if (place==='mini:construction') return '🏗️ 서울아레나 건설 중';
    if (place === RACING_PLACE) return '🏎️ 레이싱 센터에서 달리는 중';
    if (place?.startsWith('space:')) { // 집 안: 집주인 이름 (배치형 단독주택 · 아파트 · 오피스텔 세대) · 모르면 '주민의 집'
      const id = place.slice(6), owner = placedHomes.list().find((h) => h.spaceId === id)?.ownerName || residences.ownerOfSpace(id);
      return `🏡 ${owner || '주민'}의 집`;
    }
    if (place === 'train') return '🚃 순환열차 타는 중';
    if (place === 'boat') return '🚤 수상택시 타는 중';
    if (place === 'tour') return '🔭 남산타워 전망대 구경 중';
    if (place?.startsWith('shop:')) {
      const [k, sub] = place.slice(5).split(':');
      if (k === 'home') return '🏠 집에서 쉬는 중';
      if (k === 'tutorial') return '🎬 첫 튜토리얼 보는 중';
      if (k === 'farmtower') return `🌱 농장 빌딩 ${sub || 1}층`;
      if (k === 'residence') { const b = RESIDENCE_BY_CODE.get(sub?.replace(/-\d+$/, '')); return `🏢 ${b?.name || '주거 건물'} 안`; }
      return `🛍️ ${SHOP_INFO[k]?.title || (k === 'farmshop' ? '농장 상점' : '가게')} 안`;
    }
    if (place?.startsWith('mini:')) return `🎮 ${GAMES[place.slice(5)]?.meta?.title || '미니게임'} 하는 중`;
    return `📍 ${zoneAt(x, z)}`;
  }
  function syncOthers(dt, t, show) {
    const p = player.position;
    if (show) placeLabels.measureHud(); // DOM 읽기를 이름표 쓰기보다 먼저
    let localCar = null;
    if (car.driving) {
      localCarFrame.x = car.pos.x; localCarFrame.z = car.pos.z; localCarFrame.h = car.heading;
      localCarFrame.y = car.root.position.y; localCarFrame.body = car.body; localCarFrame.tpl = car.tpl;
      localCar = localCarFrame;
    }
    const activityStatus = localGameStatus({ place: myPlace(), casino: ui.get().casino, licenseActive: licenseRun.active() });
    activityStatusChanged(net, activityStatus);
    others.update(dt, t, camera, { show, me: { x: p.x, y: p.y, z: p.z, place: myPlace(), anim: seaFishing.active ? 'fish' : 'idle', status: activityStatus }, meVisible: player.visible && !ride.riding && cam.fpT < 0.5, localCar, localRiderHidden: !!localCar && !riderShown(), fps });
    placeLabels.update(camera, { show, me: p, others });
    if (mode === 'world') {
      const talking = dialog?.talk?.def.code;
      // NPC 대화 중 표시 (S5): 대화 멈춤(hold) 의 by = 말 건 주민 → "💬 철수와 이야기 중", 멈춤이 풀리면 지움
      for (const [code, { npc }] of llmNpcs) {
        const by = npc.walker.held ? npc.walker.holdBy : null;
        const name = by && (by === net.me ? others.me.name : others.list.get(by)?.name);
        others.npcTalk(code, by ? npcTalkLabel(name) : null, () => ({ x: npc.x, y: 0, z: npc.z }));
      }
      npcMutter.update(dt, p, [...llmNpcs.values()].map(({ def, npc }) => ({ code: def.code, x: npc.x, z: npc.z, pose: npc.walker.mode === 'life' ? npc.walker.pose : null, busy: talking === def.code || npc.walker.held || npc.walker.companion })));
      refreshRequestMarks();
    }
  }
  // 수첩으로 📖 받은 퀘스트 칸의 주민 부탁을 채움 (ui.npcRequests): 받은 부탁 · 했음 → 끝내면 빠짐
  let requestMarkAt = 0, requestMarkLoading = false, requestMarkAgain = false;
  function refreshRequestMarks(force = false) {
    const member = save.member && save.authenticated;
    if (!member) {
      if (ui.get().npcRequests?.length) ui.set({ npcRequests: [] });
      return;
    }
    const now = performance.now();
    if (requestMarkLoading) { if (force) requestMarkAgain = true; return; }
    if (!force && now - requestMarkAt < REQUEST_MARK_REFRESH_MS) return;
    requestMarkLoading = true; requestMarkAt = now;
    npcApi.notebook().then((n) => {
      if (!(save.member && save.authenticated)) return;
      ui.set({ npcRequests: npcRequestQuests(n?.residents) });
    }).catch(() => {}).finally(() => {
      requestMarkLoading = false;
      if (requestMarkAgain) { requestMarkAgain = false; refreshRequestMarks(true); }
    });
  }
  // 발표 시연 (companionDemo.js): 지금 같이 다니는 주민 한 명. 서버 스위치가 꺼져 있으면 아무 연출도 하지 않는다.
  const companion = new CompanionDemo();
  const refreshDemoFeatures = () => loadDemoFeatures(call).then(f => companion.setEnabled(f.companion));
  void refreshDemoFeatures();
  // 시연 2단계: 게임에 같이 들어와 한 판 (가상 참가자 · 장면 안 주민 모습 · 결과 한 줄)
  const companionLook = (c) => c?.look || (c?.kind === 'agent' ? others.list.get(c.publicId)?.look : llmNpcs.get(c?.code)?.npc?.av?.look) || null;
  const companionGames = new CompanionGames({
    companion, card: companionCard(), toast: (text) => toast(text),
  });
  companion.onDisable(() => companionGames.stop(false));
  // 시연 3단계: 내 화면에서만 동행 주민 몸을 숨김 (연출이 같은 주민을 따로 그리는 동안)
  function hideCompanion(c, on) {
    if (c?.kind === 'agent') others.hideLocally(c.publicId, on);
    else if (c?.kind === 'npc') { const n = llmNpcs.get(c.code)?.npc; if (n) n.demoHidden = on; }
  }
  // 시연 3단계: 수상택시 · 내 보트를 타면 동행 주민이 다른 배로 뒤따라옴 (companionBoat.js). 배 낚시면 그 배에서 같이 낚시. 내리면 정리
  let companionBoatSim = null;
  function companionAfloat(dt, t, b) {
    const c = companion.current(), sim = companionBoatSim;
    if (sim && (!b || !c || c.version !== sim.version)) {
      sim.boat.dispose(); hideCompanion(sim.who, false); companionBoatSim = null;
      if (companion.same(sim.version)) { companion.activity('walk', 'world'); toast(`${sim.who.name} 님도 배에서 내려 다시 따라와요`); }
    }
    if (!b || !c) return;
    if (!companionBoatSim) {
      const boat = new CompanionBoat({ scene: world.scene, makeBoat: makeTaxiBoat, makeAvatar: () => new Avatar(companionLook(c), { height: 1.7 }),
        nav: (x, z) => world.boatNav(x, z), scale: ACTOR });
      if (!boat.boat) return;
      companionBoatSim = { boat, who: c, version: c.version };
      hideCompanion(c, true); companion.activity('boat', 'world');
      toast(`${c.name} 님은 다른 배를 타고 따라와요`);
    }
    companionBoatSim.boat.update(dt, t, { x: b.x, z: b.z, heading: b.heading, speed: b.speed }, seaFishing.active);
  }
  companion.onDisable(() => companionAfloat(0, 0, null));
  // 시연 4단계: 주민이 탈 차 = 거래소에 공개된 사람들이 만든 차 중 무작위 (createdCars.js). 주민마다 한 번 골라 계속 씀
  const createdCarModels = new CreatedCarModels();
  const createdCars = new CreatedCarPicker({
    list: () => call('GET', '/market/vehicle-listings?size=60').then((r) => r?.items ?? []),
    detail: (id) => call('GET', `/market/vehicle-listings/${encodeURIComponent(id)}`),
    build: async (d) => d.drawnPreview ? (await loadSavedModel(d.drawnPreview, { symmetric: true })).model
      : d.previewUrl ? createdCarModels.get(`listing:${d.id}`, d.previewUrl) : null,
    valid: (m) => usableModel(m),
  });
  const agentCars = new Map(); // AI 주민 publicId → 고른 차 (null = 후보 없음)
  let carPicking = false;
  async function createdCarFor(key) {
    if (agentCars.has(key)) return agentCars.get(key);
    const busy = new Set([...agentCars.values()].filter(Boolean).map((c) => c.listingId));
    const car = await createdCars.pick(busy);
    agentCars.set(key, car);
    return car;
  }
  // 지금 동행 주민의 차: 미리 골라 둠 (운전을 시작하면 바로 그 차로 따라옴). 동행이 바뀌면 새 주민 차
  async function companionCar() {
    const c = companion.current();
    if (!c || c.car || carPicking) return c?.car ?? null;
    carPicking = true;
    try {
      const car = await createdCarFor(c.kind === 'agent' ? c.publicId : c.id);
      if (car) companion.patch({ car }, c.version); // 늦게 왔으면(다른 동행) 붙이지 않음
      return car;
    } finally { carPicking = false; }
  }
  companion.subscribe((c) => { if (c && !c.car) void companionCar(); });
  // 섬의 AI 주민들: 기본 차로 다니면 내 화면에서 사람들이 만든 차로 (10초마다 한 번, 한 번에 둘까지 새로 고름)
  async function createdCarsForAgents() {
    if (!companion.enabled || mode !== 'world' || !net.online || !save.member || carPicking) return;
    carPicking = true;
    try {
      let fresh = 0;
      for (const a of await nearbyAgents()) {
        if (!others.list.has(a.publicId) || !others.usesDefaultCar(a.publicId)) continue;
        if (!agentCars.has(a.publicId) && fresh++ >= 2) continue;
        const car = await createdCarFor(a.publicId);
        if (car && companion.enabled) others.useCreatedCar(a.publicId, car);
      }
    } catch (e) { console.warn('제작 차 고르기 실패', e?.code || e); } finally { carPicking = false; }
  }
  companion.onDisable(() => { for (const id of agentCars.keys()) others.useCreatedCar(id, null); agentCars.clear(); });
  // 시연 5단계: 동행 AI 주민이 "같이 타자" 로 내 차에 타는 중인가 (기존 동승 계획이 열려 있거나 이미 내 차에 앉음)
  function companionRiding() {
    const c = companion.current(), it = agentConversation.state?.interaction;
    if (c?.kind !== 'agent') return false;
    if (others.list.get(c.publicId)?.on === net.me) return true;
    return !!it && it.targetId === c.id && String(it.mode).startsWith('ride_') && ['PROPOSED', 'ACCEPTED', 'MEETING', 'ACTIVE', 'CANCEL_REQUESTED', 'CLEANUP_REQUIRED'].includes(it.state);
  }
  // 시연 5단계: "같이 타자" 없이 운전하면 동행 주민이 자기 제작 차로 뒤따라옴 (companionCar.js). 내리면 정리 → 다시 걸어서 따라옴
  //  AI 주민은 따로 차를 타지 않는다: 내가 운전을 시작하고 3초 뒤 서버가 내 차에 태운다 (AgentConversation.autoRideWhenDriving, 안 보이게 앉음)
  let companionCarSim = null;
  function companionDrive(dt, t, me) {
    const c = companion.current(), sim = companionCarSim;
    const want = !!(me && c?.car && c.kind !== 'agent' && !companionRiding());
    if (sim && (!want || c.version !== sim.version)) {
      sim.car.dispose(); hideCompanion(sim.who, false); companionCarSim = null;
      if (companion.same(sim.version) && !companionRiding()) { companion.activity('walk', 'world'); toast(`${sim.who.name} 님도 차에서 내려 다시 따라와요`); }
    }
    if (!want) { if (me && c && c.kind !== 'agent' && !c.car) void companionCar(); return; }
    if (!companionCarSim) {
      const sim2 = new CompanionCar({ car: c.car, makeCar: () => new RemoteCar(world.scene, createdCarModels),
        makeAvatar: () => new Avatar(companionLook(c), { height: 1.7 }),
        groundY: (x, z) => (world.levelY ? world.levelY(x, z, player.position.y) : world.groundY(x, z)) });
      if (!sim2.ok) return;
      companionCarSim = { car: sim2, who: c, version: c.version };
      hideCompanion(c, true); companion.activity('car', 'world');
      toast(`${c.name} 님이 ${c.car.name ? `'${c.car.name}'` : '만든 차'}${c.car.creator ? `(${c.car.creator} 님 작품)` : ''}를 타고 따라와요`);
    }
    companionCarSim.car.update(dt, t, me);
    if (companionCarSim.car.avatar) companionCarSim.car.avatar.root.scale.setScalar(ACTOR);
  }
  companion.onDisable(() => companionDrive(0, 0, null));
  // 시연 6단계: 옷가게(성수 옷가게)에 같이 들어가 둘러보고 옷 한 벌을 사서 입음 (companionShop.js, 가상 구매 · 내 냥 그대로)
  let companionShopVisit = null;
  function companionShopTick(dt, t) {
    const c = companion.current(), v = companionShopVisit;
    const inShop = mode === 'interior' && interior && shopDoor?.shop === 'boutique';
    if (v && (!inShop || !c || c.version !== v.version || interior !== v.room)) {
      v.visit.dispose(); companionShopVisit = null;
      // 산 옷은 이 동행 동안 유지 (늦게 끝난 방문이 다른 동행에 붙지 않게 version 확인)
      if (v.visit.result && companion.same(v.version)) companion.patch({ look: v.visit.result.look }, v.version);
      if (companion.same(v.version)) { companion.activity('walk', 'world'); toast(`${v.who.name} 님이 같이 나와서 다시 따라와요`); }
    }
    if (!inShop || !c) return;
    if (!companionShopVisit) {
      const room = interior;
      companionShopVisit = { room, who: c, version: c.version, visit: new CompanionShopVisit({
        room: { scene: room.scene, player: room.player, halfX: room.halfX, halfZ: room.halfZ, ox: room.ox },
        name: c.name, look: companionLook(c) || defaultLook(), makeAvatar: (l) => new Avatar(l, { height: 1.7 }), say: (text) => toast(text) }) };
      companion.activity('shop', 'interior');
    }
    const visit = companionShopVisit.visit;
    if (visit.avatar) visit.avatar.root.visible = !interior.fitting; // 피팅룸 탈의실에서는 숨김 (다른 주민처럼)
    visit.update(dt, t);
  }
  companion.onDisable(() => { companionShopVisit?.visit.dispose(); companionShopVisit = null; });
  // 산 옷: 섬에서도 그 옷으로 (내 화면). 서버가 다른 모습을 보내면 다음 확인 때 다시 입힘. 동행이 끝나면 원래 모습으로
  let lookOverride = null;
  function companionLookTick() {
    const c = companion.current();
    const want = c?.kind === 'agent' && c.look ? { id: c.publicId, look: c.look } : null;
    if (lookOverride && (!want || want.id !== lookOverride.id)) {
      const r = others.list.get(lookOverride.id);
      if (r && r.look === lookOverride.look && lookOverride.before) others.look(lookOverride.id, lookOverride.before);
      lookOverride = null;
    }
    if (!want) return;
    const r = others.list.get(want.id);
    if (!r || r.look === want.look) return;
    lookOverride = { id: want.id, look: want.look, before: lookOverride?.before ?? r.look };
    try { others.look(want.id, want.look); } catch (e) { console.warn('산 옷을 입히지 못했어요', e); }
  }
  companion.onDisable(() => companionLookTick());
  const companionActivity = () => mode === 'racing' ? 'racing' : mode === 'constructionTeam' ? 'coopbuild' : String(mode).startsWith('construction') ? 'construction' : ui.get().casino ? 'casino' : null;
  const demoTimers = [
    setInterval(() => void refreshDemoFeatures(), 60000),
    setInterval(() => void createdCarsForAgents(), 10000),
    setInterval(() => companionLookTick(), 1000),
    // 레이싱 센터 · 건설 · 카지노: 장면을 엔진이 그리지 않으므로 1초마다 카드만 진행 (들어가고 나오는 것도 여기서 봄)
    setInterval(() => {
      const kind = companion.enabled ? companionActivity() : null, active = companionGames.active;
      if (kind && (!active || active.id !== kind)) companionGames.enterOther(kind);
      else if (!kind && active && !active.mini) companionGames.stop();
      else if (kind) companionGames.tick(1, 0, 'play');
    }, 1000),
    // 게임 · 건설 화면에서는 채팅(대화 확인)이 접혀 있다 → 그동안도 대화 · 동행이 살아 있다고 알린다 (나오면 같은 주민이 따라옴)
    setInterval(() => { if (companion.enabled && agentConversation.state?.sessionId && !['world','interior'].includes(mode) && net.online) void agentConversation.keepalive(); }, 2000),
  ];
  const agentConversation = new AgentConversationClient({
    notify: message => toast(message),
    notice: ({ name, text }) => net.localChat({ name, text }),
    call: (method, path, body, timeout) => call(method, path, body, undefined, timeout ?? 5000),
    emit: state => {
      const previous = ui.get().agentConversation;
      ui.set({ agentConversation: state });
      companion.fromAgentConversation(state);
      // 시연용 고정 동행은 AI 대화창을 열지 않는다. 일반 에이전트 대화는 기존처럼 바로 연다.
      if (state && !previous && !state.silent) openChat();
    },
    id: randomId, account: () => ui.get().account?.id ?? ui.get().player?.id,
  });
  async function openAgentConversation(targetId, name = null) {
    if (!['world','interior'].includes(mode) || !net.online) return;
    keys.clear(); stick = null; stopFollow();
    if (seaFishing.active) seaFishing.cancelInput();
    // 시연: 같이 다니는 주민을 다시 더블클릭 → 동행을 끝내고 주민은 그 자리에 멈춤 (채팅은 열지 않음)
    const talking = agentConversation.state;
    if (talking?.sessionId && !talking.pending && talking.playerId === targetId) { await agentConversation.dismiss(); return; }
    // Every double-click opens the chat with "○○에게 할 말", even after the chat was closed with X.
    openChat();
    await agentConversation.open(targetId, name);
  }
  // 더블클릭 동행: 아무 주민이나 말 없이 따라온다. 같은 주민을 다시 더블클릭하면 그 자리에 멈추고 원래 하던 일로 돌아간다.
  const companionName = (name) => `${name || '주민'} 님`;
  async function startScriptedFollow(targetId, name = null) {
    const current=agentConversation.state;
    if(current?.silent && current.playerId===targetId) {
      // 다시 더블클릭: 동행 끝. 나현(고정 낚시 주민)은 서버가 끝인사로 처리해 바로 원래 낚시 자리로, 다른 주민은 그 자리에 멈춤
      await agentConversation.dismiss();
      // 시연(나현): 알림 없이 손 흔들어 인사하고(서버 감정표현) 걸어서 낚시 자리로 돌아간다
      if(!current.demoCompanion) toast(`${companionName(current.name)}과 동행을 마쳤어요.`);
      return;
    }
    keys.clear(); stick=null; stopFollow();
    if(seaFishing.active) seaFishing.cancelInput();
    const started=await agentConversation.startScriptedFollow(targetId);
    // 시연(나현): 안내 없이 손 흔들어 인사하고 따라온다 (인사는 서버가 감정표현으로 모든 화면에 보냄)
    if(started && !started.demoCompanion) toast(`${companionName(started.name || name)}이 함께 갈게요.`);
  }
  function bringScriptedCompanionIntoCar() {
    if(!agentConversation.state?.silent) return;
    const name=agentConversation.state.name;
    // Island transport state reaches the server on the next socket pose; wait one short turn before validating its seat.
    // 시연(나현): 나현이 차 옆으로 와서 타도 되는지 묻는다 (동승 요청 카드). 아직 타지 않았으니 "타고 있어요" 안내는 없다
    const asks=!!agentConversation.state.demoCompanion;
    setTimeout(()=>void agentConversation.startScriptedRide().then(result=>{
      if(result && !asks) toast(`${companionName(name)}이 차에 타고 있어요.`);
    }).catch(()=>{}),350);
  }
  const nearbyAgents = async () => (await call('GET','/agent-conversations/nearby')).items;
  let agentSelectionEpoch = 0;
  async function agentAtPointer(e) {
    if (e.button !== 0 || !['world','interior'].includes(mode) || ui.get().dialog || ui.get().shop || ui.get().casino) return;
    const selectionEpoch = ++agentSelectionEpoch;
    try {
      const candidates = await nearbyAgents(), rc = canvas.getBoundingClientRect(), points = [];
      if (selectionEpoch !== agentSelectionEpoch) return;
      camera.updateMatrixWorld();
      for (const target of candidates) {
        const r = others.list.get(target.publicId);
        if (!r?.av.root.visible) continue;
        for (const h of [0.5,1.2,2]) {
          const p = screenOf(r.av.root.position,h*PERSON,camera,U.uCurve.value,rc.width,rc.height);
          if(p) points.push({id:target.playerId,sx:p.sx+rc.left,sy:p.sy+rc.top});
        }
      }
      // 시연 NPC 종빈 · 현민 (관리자 화면에서만 고를 수 있음 · 서버가 권한을 다시 확인)
      if (ui.get().account?.role === 'ADMIN') for (const r of others.list.values()) {
        if (!isDemoNpc(r.id) || !r.av.root.visible) continue;
        for (const h of [0.5,1.2,2]) {
          const p = screenOf(r.av.root.position,h*PERSON,camera,U.uCurve.value,rc.width,rc.height);
          if(p) points.push({id:r.id,sx:p.sx+rc.left,sy:p.sy+rc.top});
        }
      }
      const targetId=pickNearest(points,e.clientX,e.clientY);
      // 시연 NPC: 더블클릭 = 인사하고 따라오기 ↔ 인사하고 돌아가기 (안내 없음, 서버가 감정표현을 모두에게)
      if(isDemoNpc(targetId)) { await call('POST',`/demo-trio/${encodeURIComponent(targetId)}/toggle`); return; }
      if(targetId) {
        const target=candidates.find(c=>c.playerId===targetId);
        // 더블클릭 = 말 없는 동행 (모든 유저 · 모든 주민). 서버에서 동행이 꺼져 있으면 예전 AI 대화로 돌아간다.
        try { await startScriptedFollow(targetId,target?.name ?? null); }
        catch(error) {
          if(['SCRIPTED_COMPANION_FORBIDDEN','FOLLOW_DISABLED'].includes(error?.code)) await openAgentConversation(targetId,target?.name ?? null);
          else throw error;
        }
      }
    } catch(error) { toast(error.message); }
  }
  canvas.addEventListener('dblclick',agentAtPointer);
  function openChat() {
    if (!net.online) { toast(net.kicked ? '연결이 끊겼어요. 새로고침하면 다시 들어갈 수 있어요' : '서버와 연결되어 있을 때만 채팅할 수 있어요'); return; }
    keys.clear(); hideHint();
    if (seaFishing.active) seaFishing.cancelInput();
    if (ui.get().chatHidden) {
      prefs.set(CHAT_HIDDEN, undefined);
      ui.set({ chatHidden: false });
    }
    ui.set({ chatOpen: true });
  }

  // ---------- 화면 전환 ----------
  const fade = document.getElementById('fade');
  const fadeText = fade?.querySelector('.fade-text');
  // fn 이 Promise 를 돌려주면(셰이더 미리 준비 등) 끝날 때까지 화면을 가려 둠
  //  iris: 건물 출입 — 하늘색 판이 캐릭터 쪽으로 동그랗게 닫혔다가(0.45초) 덮인 동안 text("○○에 들어가는 중…") · 다 되면 새 장면의 캐릭터 자리에서 열림
  //  그 밖(처음 화면 · 지하철 · 택시 · 미니게임 · 층 이동)은 예전처럼 서서히 덮임 · 움직임 줄이기 설정이면 건물 출입도 서서히
  const reduceMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function transition(fn, { iris = false, text = '' } = {}) {
    if (iris && fade && !reduceMotion()) { void irisTransition(fn, text); return; }
    if (fadeText) fadeText.textContent = text;
    fade?.classList.add('on');
    setTimeout(() => {
      fadeText?.classList.toggle('on', !!text);
      Promise.resolve().then(fn).catch((e) => console.error(e))
        .finally(() => setTimeout(() => { fadeText?.classList.remove('on'); fade?.classList.remove('on'); }, 60));
    }, 380);
  }
  // 원 가운데: 섬에서는 화면에 비친 캐릭터 (몸 가운데쯤) · 가게 안 · 화면 밖이면 아래 가운데
  const irisVec = new THREE.Vector3();
  function irisPoint() {
    if (mode === 'world') {
      irisVec.copy(player.position); irisVec.y += 0.9; irisVec.project(camera);
      if (irisVec.z > -1 && irisVec.z < 1 && Math.abs(irisVec.x) < 1.1 && Math.abs(irisVec.y) < 1.1) return [(irisVec.x + 1) / 2 * innerWidth, (1 - irisVec.y) / 2 * innerHeight];
    }
    return [innerWidth / 2, innerHeight * 0.62];
  }
  const setIris = (k, v) => fade.style.setProperty(k, v);
  function irisTween(from, to, ms, ease) {
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => { const k = Math.min(1, (now - t0) / ms); setIris('--r', `${(from + (to - from) * ease(k)).toFixed(1)}px`); if (k < 1) requestAnimationFrame(step); else done(); };
      requestAnimationFrame(step);
    });
  }
  let irisRun = 0;
  async function irisTransition(fn, text) {
    const run = ++irisRun;
    let [x, y] = irisPoint(), R = irisCoverRadius(x, y, innerWidth, innerHeight);
    setIris('--x', `${x}px`); setIris('--y', `${y}px`); setIris('--r', `${R}px`);
    fade.classList.add('iris');
    await irisTween(R, 0, 450, (k) => k * k * k);                       // 닫힘
    if (fadeText) { fadeText.textContent = text; fadeText.classList.toggle('on', !!text); }
    const shown = performance.now();
    try { await fn(); } catch (e) { console.error(e); }
    if (text) await new Promise((r) => setTimeout(r, Math.max(0, 320 - (performance.now() - shown)))); // 글자가 번쩍하고 사라지지 않게 잠깐은 보여 줌
    fadeText?.classList.remove('on');
    await new Promise((r) => setTimeout(r, 120));
    [x, y] = irisPoint(); R = irisCoverRadius(x, y, innerWidth, innerHeight);
    setIris('--x', `${x}px`); setIris('--y', `${y}px`);
    await irisTween(0, R, 450, (k) => 1 - (1 - k) ** 3);               // 열림
    if (run === irisRun) { fade.classList.remove('iris'); fade.style.removeProperty('--r'); }
  }
  const doorEnter = (place) => ({ iris: true, text: enteringText(i18n.t, place) });
  // 장면의 셰이더를 미리 컴파일: 처음 들어간 장면을 첫 프레임에 한꺼번에 컴파일하느라 멈칫하지 않게
  //  (빛·그림자 구성이 섬과 달라 가게 안은 프로그램을 새로 만듦) · 실패해도 그냥 진행 (첫 프레임에 컴파일됨)
  function warmUp(scene, cam) {
    return renderer.compileAsync(scene, cam).catch(() => {});
  }
  // 섬의 지오메트리 · 텍스처 · 그림자 셰이더를 불러오는 화면 동안 GPU 로 미리 올림
  //  compileAsync 는 화면 셰이더만 만들어서, 큰 랜드마크(합본 하나가 30MB) · 거리로 꺼 둔 먼 구역 · 해 그림자 셰이더는
  //  처음 보이는 프레임에 올리고 컴파일하느라 수십~수백 ms 멈칫함 → 숨긴 것 · 카메라 밖까지 1×1 칸에 그림자와 같이 한 번 그림
  //  섬에 들어갈 때(화면이 어두운 동안) 한 번 더: 그 사이 늦게 붙은 GLB(카지노 · 건물)만 그림 (이미 올린 덩어리는 잠깐 숨김 · 빛은 그대로)
  const preloaded = new WeakSet();
  // 아직 GPU 에 안 올린 지오메트리가 든 섬 장면 덩어리 (장면의 자식 하나 = 덩어리 하나)
  const freshIslandParts = () => world.scene.children.filter((kid) => {
    let fresh = false;
    kid.traverse((o) => { if (o.geometry && !preloaded.has(o.geometry)) fresh = true; });
    return fresh;
  });
  // parts 만 보이게(숨긴 것 · 카메라 밖까지) 해서 1×1 칸에 해 그림자와 같이 한 번 그림 · 나머지 덩어리는 잠깐 숨김 · 빛은 그대로
  function preloadParts(parts) {
    if (!parts.length) return;
    const only = new Set(parts), hidden = [], culled = [], skipped = [], vp = renderer.getViewport(new THREE.Vector4()), auto = renderer.shadowMap.autoUpdate;
    for (const kid of world.scene.children) {
      if (!only.has(kid)) { if (kid.visible && !kid.isLight) { skipped.push(kid); kid.visible = false; } continue; }
      kid.traverse((o) => {
        if (o.geometry) preloaded.add(o.geometry);
        if (!o.visible) { hidden.push(o); o.visible = true; }
        if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      });
    }
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.setViewport(0, 0, 1, 1);
    try { renderer.render(world.scene, camera); }
    finally {
      renderer.setViewport(vp);
      renderer.shadowMap.autoUpdate = auto;
      for (const o of skipped) o.visible = true;
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      shadowKey = NaN; // 그림자 지도를 엉뚱한 것까지 그렸으니 다음 프레임에 다시
    }
  }
  // 남은 덩어리를 한꺼번에 (섬에 들어가는 어두운 화면 동안 · 타이틀에서 덜 올린 것 + 늦게 붙은 GLB)
  function preloadIsland() { preloadParts(freshIslandParts()); }
  // 로딩 화면 동안 덩어리를 몇 개씩 나눠 올림: 한 번에 budget ms 쯤만 그리고 화면을 한 프레임 그린 뒤 이어서
  //  예전엔 로딩이 끝난 직후 한꺼번에 그려(섬 장면 덩어리 1,300여 개 · 정점 1,600만) 타이틀이 3초 넘게 멈췄음
  //  묶음 크기는 직전 묶음이 걸린 시간으로 맞춤 · onProgress(0~1) 로 로딩 막대를 채움
  async function preloadIslandSlowly(onProgress, budget = 60) {
    const began = performance.now();
    // 다음 화면 한 프레임 뒤 · 탭이 숨어 있으면 프레임이 안 오므로 기다리지 않고 남은 걸 한꺼번에 (예전처럼)
    const nextFrame = () => new Promise((r) => { const t = setTimeout(r, 100); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
    const parts = freshIslandParts(), total = parts.length;
    let size = 8;
    while (parts.length) {
      const t0 = performance.now();
      preloadParts(parts.splice(0, document.hidden ? parts.length : size).filter((kid) => kid.parent === world.scene));
      const took = performance.now() - t0;
      size = Math.max(1, Math.min(200, Math.round(size * Math.min(2, budget / Math.max(1, took)))));
      onProgress?.(1 - parts.length / total);
      await nextFrame();
    }
    bootMeasure('preload', began);
  }

  // 반대쪽(해 그림자 켬/끔) 셰이더를 섬 장면 덩어리 몇 개씩 미리 컴파일 (타이틀 · 섬에서 해가 뜨고 질 때 셰이더를 통째로 새로 만들며 멈추지 않게)
  //  한꺼번에 하면 프로그램 100여 개를 만들고(0.25초) GPU 가 번역하는 동안 다음 프레임이 기다려 0.8초 멈춤
  //  → 한 프레임에 새 프로그램 3개 · 6ms 까지만 · 다 준비될 때까지 기다린 뒤 다음 묶음
  async function precompileOtherSunShadowSlowly(budget = 6, perStep = 3) {
    const began = performance.now(), kids = [...world.scene.children];
    const nextFrame = () => new Promise((r) => { const t = setTimeout(r, 100); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
    while (kids.length) {
      const t0 = performance.now(), made = renderer.info.programs?.length ?? 0, waits = [];
      while (kids.length && performance.now() - t0 < budget && (renderer.info.programs?.length ?? 0) - made < perStep) {
        const kid = kids.shift();
        if (kid.parent === world.scene && !kid.isLight) waits.push(precompileOtherSunShadow(renderer, kid, world.scene, world.sun, camera));
      }
      await Promise.all(waits);
      await nextFrame();
    }
    bootMeasure('other-sun-shadow', began);
  }

  function rebuildPlayer(look = S.look) {
    if (seaFishing.active) endSeaFishing();
    const pos = player ? player.position.clone() : world.spawn.clone();
    const ry = player ? player.rotation.y : 0;
    if (avatar) avatar.dispose();
    avatar = new Avatar(mode === 'make' ? makeLook : look, { height: 1.7 });
    registerSeatAvatar(avatar);
    player = avatar.root;
    player.position.copy(pos); player.rotation.y = ry;
    if (mode !== 'make') player.scale.setScalar(PERSON); // 섬 위 몸 크기 (updateWorld 가 탈것에 맞춰 바꿈)
    (mode === 'make' ? stage.scene : world.scene).add(player);
    if (mode === 'make') makePop = 1;
    if (mode !== 'make') marketAppearance.render();
  }

  // 옷을 바꾸거나 미리 입어 볼 때: 집 안 거울 모습과 섬 위 내 주민을 같이 바꿈 (폰 옷장은 섬 위에서도 열림)
  function showLook(look = S.look) {
    interior?.setLook(look);
    if (mode === 'world') rebuildPlayer(look);
  }

  function setMode(m) {
    if (ui.get().casino?.kind === 'slot') closeSlotSession();
    if (m !== 'interior' || interior !== floorRouletteRoom) stopFloorRoulette();
    if (m !== 'world' && seaFishing.active) endSeaFishing();
    if (ui.get().casino?.kind === 'roulette') stopRoulette();
    if (m !== 'world') { stopNavigation(); cancelMapPick(); cancelHomePlacement(); }
    const prev = mode;
    mode = m; leavingMini = false;
    if (m !== 'world') stopNearbyNpcVoice();
    if (m !== 'world' && save.member) { swimCheckAt = 0; checkSwimRestore(performance.now()); } // 건물 · 미니게임으로 가면 자동으로 갈아입힌 수영복은 원래 옷으로
    if (m === 'world' && prev !== 'world') void progressWatch?.settle(); // 판 뒤 경험치 · 레벨 · 칭호 · 시즌 순위 변화 (3번 작업 6단계)
    if (m !== 'racing' && racing) closeRacing();
    closeDialog();
    if (cab) closeCab(); // 폰 택시 앱에서 고르던 중이었으면 정리
    if(m!=='constructionTeam')ui.set({constructionTeam:null});
    if(m!=='constructionSolo'){constructionSolo?.invalidate();ui.set({constructionSolo:null});}
    ui.set({ mode: m, exitConfirm: false, coopExitPrompt:false, prompt:null, result: null, countdown: null, bag: null, aquarium: null, questLog: null, npcBook: null, propertyPanel: null, phone: null, photo: null, casino: null, homeInvite: null, guestbook: null });
    const flat = m === 'mini' || m === 'interior' || m === 'make' || m === 'construction' || m === 'constructionSolo' || m === 'constructionTeam'; // 섬 밖 장면은 지평선이 안 휨
    U.uCurve.value = flat ? 0 : WORLD_CURVE;
    if (flat) { U.stOn.value = 0; U.uDusk.value = 0; }
    U.stR.value = m === 'interior' ? 1 : PERSON; // 가림 뚫기 크기: 건물 안 주민은 섬보다 커서
    // 건물 안에서 옮겨 갈 땐(로비 → 복도) 현재 시점을 이어받는다.
    //  건물에서 나오면 섬 위는 들어가기 전 시점으로 (ui.firstPerson = 지금 보고 있는 곳의 1인칭)
    //  건물 안 카메라는 캐릭터 뒤에서 시작 · 섬 카메라 각도·거리는 들어가기 전 그대로
    if (m === 'interior') {
      const fp = prev === 'interior' ? !!ui.get().firstPerson : interior?.kind !== 'casino';
      interior?.view?.start({ fp });
      ui.set({ firstPerson: !!interior?.view && fp, roomView: interior?.view ? { overview: false } : null }); // roomView: 모바일 시점 버튼
      showViewTip();
    } else if (m === 'world' && prev !== 'interior' && !!ui.get().firstPerson !== cam.fp) setFirstPerson(!!ui.get().firstPerson);
    else if (m === 'world') ui.set({ firstPerson: cam.fp });
    if (m !== 'interior') ui.set({ shop: null, placing: null, place: null, home: null, propertyActive: null, propertyEditing: false, marketCamera: null, roomView: null });
    if (m !== 'world' && car.driving) { car.leave(); car.dismiss(); }
    if (m !== 'world') {
      ride.setDriving(false);
      if (ride.riding) { ride.leave(); getOffRide(); ride.clear(); }
    } // 섬을 떠나면 같이 타기 끝 (서버도 장소로 끝냄)
    if (m === 'make' || m === 'title') { quest.stop(); story.stop(); tutorial.stop(); net.close(); ui.set({ chatOpen: false, mapBig: false }); }
    else if (S.name) net.open();
    if (m === 'make') { rebuildPlayer(); player.position.set(0, STAGE_FLOOR_Y, 0); makeView.spin = 0; } // 광장 판 위에 세움 (땅 높이면 발목이 판에 묻힘)
    if (m === 'title' && player) player.visible = false;
    if (m === 'world') {
      if (prev === 'make') player.position.copy(world.spawn); // 새 주민은 광화문광장에서 시작
      if (prev === 'make' || prev === 'interior' || prev === 'title') rebuildPlayer();
      player.visible = true;
      if (prev === 'title' || prev === 'make') preloadIsland(); // 늦게 붙은 GLB 를 들어가는 어두운 화면 동안 미리 올림
    }
    if (m === 'mini') { ui.set({ mini: { title: '', hint: '', hearts: 0, maxHearts: 0, timer: 100, score: 0, combo: '', showTimer: false } }); mini.setPlayer(S.look); mini.start(); companionGames.enterMini(mini); }
    if (prev === 'mini' && m !== 'mini') companionGames.stop();
    if (m !== 'mini') { const o = document.getElementById('miniOverlay'); if (o) o.innerHTML = ''; }
    if (prev === 'mini' && m !== 'mini') mini?.leave?.();
    syncBgm();
  }

  // ---------- 레이싱 센터 (레이싱 리그 1단계) ----------
  //  섬 렌더 · 섬 HUD 를 멈추고 전체 화면 레이싱 (src/racing, lazy chunk). 센터가 렌더러를 따로 만들고 나올 때 전부 정리 → 섬 복원
  let racing = null; // 들어가 있는 동안 RacingCenter (불러오는 중엔 true)
  let racingTrailer = null; // 입장 트레일러 (#13) 재생 중
  // 섬에는 메인 스토리 · 콘텐츠 등급으로 잠긴 콘텐츠가 없다 (2026-11-05): 차고 · 낚시 · 농사 · 배달 · 미니게임 · 부동산 · 카지노 · 레이싱 모두 처음부터
  //  companion: 섬 주민과 같이 달리기 (NPC 7단계) — 메뉴 없이 바로 그 주민과 한 판, 끝나면 섬으로
  function enterRacing(entry, companion) {
    if (racing) return;
    keys.clear(); closeDialog(); hideHint();
    miniEntry = entry; racing = true;
    transition(async () => {
      try {
        const { openRacingCenter } = await import('../racing/center/RacingCenter.ts');
        if (racing !== true) return;
        setMode('racing');
        canvas.style.visibility = 'hidden'; // 섬 캔버스는 그리지 않음 (frame 이 racing 모드는 건너뜀)
        const open = () => {
          if (racing !== true) return; // 트레일러 동안 로그아웃 · 타이틀 등으로 닫힘
          racing = openRacingCenter(document.body, { member: () => save.member && save.authenticated, look: () => S.look, nickname: () => S.name, companion, scriptedRace: () => agentConversation?.startScriptedRace(), onExit: () => { racing = null; canvas.style.visibility = ''; backToIsland(); } });
        };
        // 들어갈 때마다 우리 섬 F1 레이서 트레일러 약 3초 (#13, 레이스 설정 '입장 영상' 으로 끔 · 건너뛰기 가능) → 끝나면 센터
        let trailer = null;
        try { trailer = (await import('../racing/center/RacingTrailer.ts')).racingTrailer(document.body, { look: () => S.look }); } catch (e) { console.warn('racing trailer skipped', e); }
        if (trailer) { racingTrailer = trailer; void trailer.done.then(() => { racingTrailer = null; open(); }); } else open();
      } catch (e) {
        racing = null;
        throw e;
      }
    });
  }
  // 로그아웃 · 타이틀 등으로 레이싱 센터 밖 모드가 되면 센터도 정리
  function closeRacing() {
    racingTrailer?.close();
    if (racing && racing !== true) racing.close();
    racing = null;
    canvas.style.visibility = '';
  }

  function backToIsland() {
    transition(() => {
      const r = miniEntry?.ret || [world.spawn.x, world.spawn.z];
      player.position.set(r[0], world.groundY(r[0], r[1]), r[1]);
      const active = companion.current();
      const code = miniEntry?.companionNpc || (active?.kind === 'npc' ? active.code : null);
      const npc = code ? llmNpcs.get(code)?.npc : null;
      const spot = npc && companionGameReturnSpot(player.position, guideSnap);
      if (spot && npc.walker.summon(net.me, spot, { snap: guideSnap })) {
        npcDriving.add(code);
        companion.fromNpc(code, npcShown(code, llmNpcs.get(code)?.def?.name), true);
      }
      net.warp('interior'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
      setMode('world'); snapCamera();
    });
  }

  // ---------- 키보드 ----------
  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  function hideHint() { if (hint) { hint = false; ui.set({ hint: false }); } }
  let worldFocused = true;
  const movementAccess = () => navigationControls(ui.get(), {focused:worldFocused,dialog,subway,cab,tour,seaFishing:seaFishing.active});
  const fishingSpaceInput = createFishingSpaceInput({
    context: () => ({ active: mode === 'world' && seaFishing.active, phase: seaFishing.phase,
      blocked: !!(ui.get().agentConversation || ui.get().authExpired || ui.get().exitConfirm || ui.get().tutorialDialogOpen || firstTut?.phase === 'cutscene' || firstTut?.confirm) }),
    press: () => seaFishing.press('keyboard'), release: () => seaFishing.release('keyboard'),
  });
  const fishingDirectionInput = createFishingTurnInput({
    context: () => ({ active: mode === 'world' && seaFishing.active,
      blocked: !!(ui.get().chatOpen || ui.get().authExpired || ui.get().exitConfirm || ui.get().tutorialDialogOpen || firstTut?.phase === 'cutscene' || firstTut?.confirm) }),
    keys,
  });
  function onKeyDown(e) {
    // 네이티브 확인창이 포커스와 Esc 취소를 관리한다. 누르고 있는 Esc는 무시한다.
    if (mode === 'constructionSolo' || mode === 'constructionTeam') return;
    if (mode === 'racing') return; // 레이싱 센터가 키를 받음
    if (ui.get().exitConfirm) { if (e.code === 'Escape' && e.repeat) e.preventDefault(); return; }
    if (ui.get().tutorialDialogOpen) { e.preventDefault(); return; }
    if (e.defaultPrevented || (e.code === 'Escape' && e.repeat)) return;
    const islandMenu = e.code==='Escape' && e.target.closest?.('details.hud-menu[open]');
    if(islandMenu){e.preventDefault();islandMenu.open=false;canvas.focus({preventScroll:true});return;}
    if (mode === 'mini' && mini?.meta.id === 'battleroyale') { handleBattleKeyDown(mini, e, keys); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    let hudInput = false;
    if (mode === 'world' || mode === 'interior') {
      if (isTextEntry(e.target)) return;
      if (leaveDialogOnMove(e, dialog) && navigationControls(ui.get(), { focused: worldFocused, subway, cab, tour, seaFishing: seaFishing.active }).manual) {
        e.preventDefault(); closeDialog(); hudInput = true;
      }
      hudInput = reclaimHudInput(e, canvas, movementAccess()) || hudInput;
    }
    // 🎵 Shift+M 배경음악 켜기 · 끄기 (M 은 지도 · 음악 버튼에 포커스가 있어도 됨)
    if (e.code === 'KeyM' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) toggleMusic(); return; }
    if (mode === 'world' && firstTut?.phase === 'cutscene' && !firstTut.confirm
      && ['KeyE', 'Enter'].includes(e.code) && !/^(BUTTON|SUMMARY)$/.test(e.target.tagName)) {
      e.preventDefault();
      if (!e.repeat) advanceFirstTutorial();
      return;
    }
    // The on-screen E prompt is a button too; keep its keyboard shortcut usable
    // after it has received focus from a mouse or touch interaction.
    if (e.code === 'Space' && e.target.id === 'prompt' && (mode === 'interior' || dialog || firstTut?.phase === 'cutscene')) {
      e.preventDefault(); return; // 포커스가 남아 있어도 버튼의 기본 클릭으로 상호작용하지 않는다.
    }
    hudInput = homePanelKey(e) || hudInput; // 가구 배치 판의 카드 · 탭에 포커스가 남아도 WASD · R · Delete 는 방으로
    if (/^(BUTTON|SUMMARY)$/.test(e.target.tagName) && e.code !== 'Escape' && !hudInput
      && !(e.target.id === 'prompt' && e.code === 'KeyE')
      && !(mode==='construction' && (MOVE_KEYS.includes(e.code)||e.code==='KeyE'))) return;
    // 🎬 첫 튜토리얼: Esc = 건너뛰기 확인, E/Enter = 컷신 대화 진행
    if (mode === 'world' && firstTut && !dialog) {
      const s = ui.get(), panel = s.mapBig || s.phone || s.bag || s.questLog || s.shop;
      if (e.code === 'Escape' && !e.repeat && (firstTut.phase === 'cutscene' || firstTut.confirm || !panel)) { e.preventDefault(); if (firstTut.confirm) api.firstTutorialCancelSkip(); else api.firstTutorialSkip(); return; }
      if (firstTut.phase === 'cutscene' || firstTut.confirm) { e.preventDefault(); return; }
    }
    if ((mode === 'world' || mode === 'interior') && ui.get().casino) {
      if (e.code === 'Escape' && (!ui.get().casino.busy || ui.get().casino.kind === 'roulette')) api.closeCasino();
      e.preventDefault();
      return;
    }
    if (mode === 'world' && ui.get().mapBig) {
      if (e.code === 'Escape' && !e.repeat && ui.get().mapPick) { e.preventDefault(); cancelMapPick(); }
      else if (['KeyM', 'Escape'].includes(e.code) && !e.repeat) { e.preventDefault(); toggleMap(); }
      return;
    }
    if (ui.get().phone) return; // 폰 창이 Esc·P 를 받음 (섬에서 걷지 않게)
    if (ui.get().homeInvite) return; // 집 초대 창이 Esc 를 받음
    if (ui.get().guestbook) return; // 방명록 창이 Esc 를 받음
    if (ui.get().npcLook) return; // 주민 꾸미기 창이 Esc 를 받음 (설계 14-3)
    if (ui.get().photo) {
      // 사진 모드: 걷기·시점은 그대로, Space 찰칵 · Esc·P 그만
      if (['Escape', 'KeyP'].includes(e.code) && !e.repeat) { e.preventDefault(); api.closePhoto(); return; }
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) api.snapPhoto(); return; }
    }
    if (mode === 'world' && seaFishing.active) {
      if (ui.get().chatOpen) return;
      if (e.code === 'Enter' && !e.repeat) { e.preventDefault(); openChat(); return; }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'KeyA' || e.code === 'KeyD') { keys.add(e.code); e.preventDefault(); }
      if (e.code === 'Space' && !e.repeat) seaFishing.press('keyboard');
      else if ((e.code === 'KeyE' || e.code === 'Escape') && !e.repeat) endSeaFishing(); // E = 낚시 그만하기 (Space · 클릭 = 던지기 · 당기기)
      return;
    }
    if(mode==='world' && MOVE_KEYS.includes(e.code) && !movementAccess().manual)return;
    keys.add(e.code);
    if(mode==='construction') {
      if(ui.get().coopExitPrompt)return;
      if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
      if(e.code==='KeyE'&&!e.repeat)interactWorkshop();
      if(e.code==='Space'&&!e.repeat)coop.strike();
      if(e.code==='Escape'&&!e.repeat){keys.clear();coop.release();ui.set({coopExitPrompt:true});}
      return;
    }
    if (MOVE_KEYS.includes(e.code)) {
      // 자동 이동 중에 이동 키를 누르면 직접 조작으로 바꾸고 길 안내는 계속 (차 · 걷기 모두)
      if (navigation?.automatic) manualTakeover();
      else if (boatGuide?.automatic) boatAutoManual(); // 배 자동 운항도 차처럼: 직접 운전으로 바꾸고 뱃길 안내는 계속
      hideHint();
    }
    if (stopAutoOnEscape(e.code, navigation?.automatic || boatGuide?.automatic, movementAccess())) { stopNavigation(); return; }
    if (mode === 'interior') {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (ui.get().authExpired) { if (e.code === 'Escape' && ui.get().authExpired !== 'duplicate') ui.set({ authExpired: false }); return; } // 중복 접속은 닫고 계속 플레이할 수 없음
      if (ui.get().elevator) { elevatorKey(e); return; } // 엘리베이터 버튼판: 숫자키·↑↓·Enter·Esc
      if (ui.get().propertyPanel) { if (e.code === 'Escape') ui.set({ propertyPanel: null }); return; }
      // 폰 [내 차고]는 건물 안에서도 열림: 섬과 같이 Esc 로 닫고, 열린 동안 E·Space 가 뒤의 방으로 새지 않게
      if (ui.get().garage) { if (e.code === 'Escape' && !e.repeat) api.closeGarage(); return; }
      if (ui.get().bag || ui.get().questLog || ui.get().npcBook) return; // 가방·퀘스트 수첩·주민 수첩 창이 Esc·I·Q·J 를 받음
      if (ui.get().shop) { if (!tryRoomKey(e) && !homeEditKey(e) && e.code === 'Escape') closeShop(); return; }
      if (interior?.placementSaving) return;
      if (e.code === 'KeyI' && !e.repeat && !dialog && !interior?.placing) { api.openBag(); return; }
      if (e.code === 'KeyQ' && !e.repeat && !dialog && !interior?.placing) { api.openQuestLog(); return; }
      if (e.code === NOTEBOOK_KEY && !e.repeat && !dialog && !interior?.placing) { api.openNpcNotebook(); return; }
      if (e.code === 'KeyP' && !e.repeat && !dialog && !interior?.placing && !ui.get().propertyEditing) { api.openPhone(); return; }
      if (interior?.placing) {
        if (e.code === 'KeyR' && !e.repeat) { interior.rotatePlacing(); sfx.click(); }
        else if (e.code === 'KeyT' && !e.repeat && interior.placing.it.tabletop) shelfToast(interior.shelfPlacing());
        else if (['KeyE', 'Enter'].includes(e.code) && !e.repeat) placeHere();
        else if (e.code === 'Escape') { interior.cancelPlacing(); ui.set({ placing: null }); }
        return;
      }
      if (ui.get().propertyEditing) { if (e.code === 'Escape') api.finishHomeEdit(); return; }
      // 대화 선택지 (주거 세대 문 앞 [분양 안내 보기 / 그만 볼게요] 등): 섬에서와 같은 키
      if (dialog?.choice && dialog.shown >= dialog.lines[dialog.i].length && dialog.i === dialog.lines.length - 1) {
        if (choiceKeyDown(e)) return;
      }
      if (e.code === 'KeyF' && !e.repeat && !dialog) { toggleFirstPerson(); return; }
      if (e.code === 'KeyC' && !e.repeat && !dialog) { toggleRoomView(); return; }
      if (e.code === 'KeyR' && !e.repeat && !dialog && insideNearest?.kind === 'farmPlot' && farm.switchSeed(insideNearest)) return; // 빈 칸: 씨앗 바꾸기
      if (e.code === 'Enter' && !e.repeat && !dialog) { e.preventDefault(); openChat(); return; }
      if ((e.code === 'KeyE' || e.code === 'Enter') && !e.repeat) { if (dialog) interact(); else interactInside(); }
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        if (dialog) closeDialog();
        else api.requestExit();
      }
      return;
    }
    if (mode === 'world' && tour) {
      if (['Escape', 'KeyE', 'Enter'].includes(e.code) && !e.repeat) { e.preventDefault(); tour.skip(); }
    } else if (mode === 'world' && ui.get().authExpired) {
      if (e.code === 'Escape' && ui.get().authExpired !== 'duplicate') ui.set({ authExpired: false }); // 로그인 풀림 안내: Esc = 나중에
    } else if (mode === 'world' && ui.get().shop) {
      if (e.code === 'Escape') closeShop();
    } else if (mode === 'world' && ui.get().garage) {
      if (e.code === 'Escape' && !e.repeat) api.closeGarage();
    } else if (mode === 'world' && ui.get().propertyPanel) {
      if (e.code === 'Escape' && !e.repeat) ui.set({ propertyPanel: null });
    } else if (mode === 'world' && cab) {
      if (e.code === 'Escape') closeCab();
    } else if (mode === 'world' && (ui.get().bag || ui.get().questLog || ui.get().npcBook)) {
      // 가방·퀘스트 수첩 창이 Esc·I·Q 를 받음 (섬 밖으로 나가지 않게)
    } else if (mode === 'world' && subway) {
      const m = /^(Digit|Numpad)([1-9])$/.exec(e.code);
      if (m) { const s = ui.get().subway?.stops.find((x) => x.key === +m[2]); if (s) rideTo(s.id); }
      if (e.code === 'Escape') closeSubway();
    } else if (mode === 'world' && trainRide) {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'Enter' && !e.repeat) { e.preventDefault(); openChat(); return; } // 기차 안에서도 Enter 로 채팅
      if (e.code === 'Escape' && world.railway?.cancelWait()) { trainRide = null; ui.set({ ride: null }); toast('열차 기다리기를 그만뒀어요'); }
    } else if (mode === 'world') {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (dialog?.choice && dialog.shown >= dialog.lines[dialog.i].length && dialog.i === dialog.lines.length - 1) {
        if (choiceKeyDown(e)) return;
      }
      if (homePlacing && !dialog) {
        if (e.code === 'KeyR' && !e.repeat) { rotateHomePlacement(); return; }
        if ((e.code === 'KeyE' || e.code === 'Enter') && !e.repeat) { e.preventDefault(); void confirmHomePlacement(); return; }
        if (e.code === 'Escape' && !e.repeat && !ui.get().mapBig) { e.preventDefault(); cancelHomePlacement(true); return; }
        if (!MOVE_KEYS.includes(e.code) && e.code !== 'KeyM') return;
      }
      if (follow && e.code === 'Escape' && !e.repeat) { e.preventDefault(); stopFollow('따라가기를 멈췄어요'); return; }
      if (ride.req) { // 운전 중 같이 타기 요청: Y 수락 · N 거절
        if (e.code === 'KeyY' && !e.repeat) { ride.answer(true); return; }
        if (e.code === 'KeyN' && !e.repeat) { ride.answer(false); return; }
      }
      if (e.code === 'Space' && !e.repeat && !dialog && !seated && !taxi.riding && !car.driving && !ride.riding) jump();
      if (e.code === 'Enter' && !e.repeat && !dialog) { e.preventDefault(); openChat(); }
      else if ((e.code === 'KeyE' || e.code === 'Enter') && !e.repeat) interact();
      if (e.code === 'KeyR' && !e.repeat && !dialog && ride.riding && mode === 'world') { ride.swap(); return; } // 🔑 동승 중 R: 운전 바꿔 달라고 하기 · 넘겨준 주인은 돌려받기 (14번 T2)
      if (e.code === 'KeyR' && !e.repeat && !dialog) { resetView(); toast('시점을 처음대로 돌렸어요'); }
      if (e.code === 'KeyF' && !e.repeat && !dialog) toggleFirstPerson();
      if (e.code === 'KeyM' && !e.repeat) toggleMap();
      if (e.code === 'KeyT' && !e.repeat && !dialog) openCab();
      if (e.code === 'KeyI' && !e.repeat && !dialog) api.openBag();
      if (e.code === 'KeyQ' && !e.repeat && !dialog) api.openQuestLog();
      if (e.code === NOTEBOOK_KEY && !e.repeat && !dialog) api.openNpcNotebook();
      if (e.code === 'KeyV' && !e.repeat && !dialog) callCar();
      if (e.code === 'KeyG' && !e.repeat && !dialog) openGarage();
      if (e.code === 'KeyP' && !e.repeat && !dialog) api.openPhone();
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        if (dialog) closeDialog();
        else if (ui.get().mapBig) toggleMap();
        else if (taxi.riding) toast('선착장에서 E를 눌러 내린 다음 나갈 수 있어요');
        else if (ride.riding) toast('E를 눌러 친구 차에서 내린 다음 나갈 수 있어요');
        else api.requestExit();
      }
    } else if (mode === 'mini') {
      if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      const resultOpen = !!ui.get().result;
      if (e.code === 'Enter' && resultOpen) exitMini();
      else if (e.code === 'Escape' && !resultOpen && !e.repeat) { if (!mini.handleEscape?.()) quitMini(); }
      else if (!e.repeat && !resultOpen && mini.state !== 'choose') mini.keyDown(e.code, e);
    }
  }
  const onKeyUp = (e) => { keys.delete(e.code); if (ui.get().authExpired) return; if (mode === 'world' && seaFishing.active && !ui.get().chatOpen && !isTextEntry(e.target) && e.code === 'Space') seaFishing.release('keyboard'); if (mode === 'mini') mini.keyUp(e.code); if (e.code === 'KeyE') coop.release(true); };
  const onBlur = () => { worldFocused=false; keys.clear(); stick=null; cancelCanvasDrag(); coop.release(); if (seaFishing.active) seaFishing.cancelInput(); if (mode === 'mini') mini?.cancelInput?.(); };
  const onFocus = () => { worldFocused=true; };
  const onWheel = (e) => {
    if (ui.get().authExpired) return;
    if (e.target !== canvas) return;
    if (mode === 'world') {
      if (seaFishing.showcase) return; // 획득 장면 중에는 휠로 카메라를 바꿀 수 없다.
      if (homePlacing?.preparing) return;
      const on = fpOn(); // 탈것에선 1인칭을 켜 둔 채라도 휠은 3인칭 확대·축소
      const v = wheelView({ fp: on, dist: cam.dist, push: cam.push }, e.deltaY, { min: 7 * PERSON, max: 28, step: 0.01 * PERSON, noFp: fpBlocked() });
      cam.dist = v.dist; cam.push = v.push;
      if (v.fp !== on) setFirstPerson(v.fp);
    }
    else if (mode === 'construction' && workshop) workshop.zoom=Math.max(.65,Math.min(1.45,workshop.zoom+e.deltaY*.001));
    else if (mode === 'interior' && interior?.view && interior.view.wheel(e.deltaY)) ui.set({ firstPerson: interior.view.fp });
  };
  const onPointerMoveWin = (e) => { if (ui.get().authExpired) return; if (mode === 'mini') mini.pointer(e, innerWidth, innerHeight); };
  const onPointerUpWin = (e) => { if (ui.get().authExpired) return; if (mode === 'mini') mini.pointerUp(e, innerWidth, innerHeight); };
  // 개발 서버 전용 F8 졸기 미리 보기: 다시 F8 · 아무 키나 누르면 깸 (onKeyDown 은 tests/input-focus 가 소스만 떼어 돌려서 밖에 둠)
  const onDozeKey = (e) => { if (e.code !== 'F8') { devDoze = false; return; } e.preventDefault(); if (!e.repeat) devDoze = !devDoze; };
  if (import.meta.env.DEV) addEventListener('keydown', onDozeKey);
  // capture: 창을 조작한 뒤에도 연출 스킵·다음 캐스팅까지 받는다. 텍스트 입력은 예외다.
  addEventListener('keydown', fishingDirectionInput.down, true);
  addEventListener('keyup', fishingDirectionInput.up, true);
  addEventListener('blur', fishingDirectionInput.reset);
  addEventListener('keydown', fishingSpaceInput.down, true);
  addEventListener('keyup', fishingSpaceInput.up, true);
  addEventListener('blur', fishingSpaceInput.reset);
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);
  addEventListener('focus', onFocus);
  addEventListener('wheel', onWheel, { passive: true });
  addEventListener('pointermove', onPointerMoveWin);
  addEventListener('pointerup', onPointerUpWin);

  // ---------- 대화 (원래 동글서울 말풍선) ----------
  // NPC 가 내 차에 같이 탐: 그 명소까지 길 안내를 켜고 알림 (차에 타 있으면 길 안내는 내린 뒤에)
  function rideWithMe(place, who) {
    const spot = world.interactables.find((i) => i.at === place);
    if (!spot) return;
    const name = (spot.name || '목적지').replace(/ \(.+\)$/, '');
    toast(`${who}가 내 차에 탔어요! ${name}까지 운전해 주세요 (V 로 바로 타기)`);
    startNavigationTo({ x: spot.x, z: spot.z, name, id: place }); // 차에 타 있으면 차 길로 안내
  }

  const END_LINGER_MS = 1200; // NPC 가 대화를 맺은 뒤 대화창을 닫기까지

  // 대사를 한 글자씩: revealTo 가 있으면 거기까지만(목소리를 기다리는 중 · 목소리에 맞춰), rate 는 초당 글자 수. quiet 면 타자 소리 없이
  function typeDialog(dt) {
    const line = dialog.lines[dialog.i];
    const limit = Math.min(line.length, dialog.revealTo ?? line.length);
    if (dialog.shown >= limit) return;
    const before = dialog.shown;
    dialog.shown = advanceDialogChars(before, dt, limit, dialog.rate || undefined);
    if (Math.floor(dialog.shown) !== Math.floor(before)) { if (!dialog.quiet && shouldPlayDialogTick(before, dialog.shown)) sfx.talk(); pushDialog(); }
  }

  function pushDialog() {
    if (!dialog) { ui.set({ dialog: null }); return; }
    const line = dialog.lines[dialog.i];
    const last = dialog.i === dialog.lines.length - 1 && dialog.shown >= line.length;
    const advanceHint = dialog.shown < line.length || dialog.i < dialog.lines.length - 1
      ? (coarsePointer() ? '화면을 눌러 계속' : '클릭 또는 E로 계속') : null;
    ui.set({ dialog: { name: dialog.name, sub: dialog.sub || '', look: dialog.lookCode || null, tag: dialog.tag, text: line.slice(0, Math.floor(dialog.shown)), advanceHint, ask: !!dialog.choice && last, pick: dialog.pick, choices: dialog.choices || dialog.choice?.choices, keys: dialog.keys || null, npc: npcButtons(dialog, last),
      talk: !!dialog.talk && (last || dialog.thinking), thinking: !!dialog.thinking, heard: dialog.heard || '',
      listening: !!dialog.listening, mic: !!dialog.talk && micSupported() && save.member && save.authenticated, voice: voiceOn(),
      npcMode: dialog.talk?.mode || null, mbti: dialog.talk ? npcMbti.get(dialog.lookCode) || null : null, // 이름표 MBTI 칩 (설계 ai-npc-world D2)
      // 주민 제안 고르기 두 버튼이 떠 있으면 입력칸을 흐리게 (1025 #8)
      offer: !!dialog.talk && last && !dialog.thinking && dialog.talk.mode === 'talk' && hasOffer(dialog.buttons),
      // [🚩 신고] (설계 14-2 11단계): 서버가 준 주민 대답에만 · 한 대답에 한 번
      // 단계 안내 버튼은 김싸피가 현재 대사를 끝까지 말한 뒤에만 답변으로 보여 준다.
      onboarding: last && dialog.lookCode === 'rangi' ? dialog.onboarding || null : null, // 김싸피 창에만 (다른 주민 창에 붙으면 고르기 버튼을 덮음)
      progress: dialog.choice ? dialog.progress || null : null,
      bonus: null,
      report: !!dialog.talk && last && !dialog.thinking && !!dialog.lastReply && !dialog.lastReply.reported && save.member && save.authenticated } });
  }
  // LLM NPC 대화창 버튼 (설계 10-1): row 늘 있는 줄 · suggest 대답에서 나온 제안 · list 펼친 목록(▸) · hint 줄 아래 한 줄. 생각하는 중엔 안 보임
  //  버튼 자리는 늘 4개 (설계 14-2 9단계): 서버가 미리 준 상태로 회색(풀리는 시각 · 주민다운 이유) · 시간 때문이면 [🤙 약속 잡기 ▸]
  //  쉬는 모드(GPU 꺼짐)도 숨기지 않고 회색 + 이유 한 줄. 제안 버튼은 대화 모드만 (D9)
  function npcButtons(d, last) {
    if (!d.talk || d.thinking || !last) return null;
    const now = serverNow();
    const status = d.talk.status;
    if (d.talk.stale || statusStale(status, now)) { d.talk.stale = false; d.talk.refresh(() => { if (dialog === d) pushDialog(); }); }
    const placeName = (id) => (world.interactables.find((i) => i.at === id)?.name || id).replace(/ \(.+\)$/, '');
    const places = NPC_PLACES.filter((id) => world.interactables.some((i) => i.at === id));
    const list = d.expand === 'places' ? places.map((id) => ({ action: 'pick_place', place: id, label: placeName(id) }))
      : d.expand === 'promises' ? places.map((id) => ({ action: 'promise', place: id, label: placeName(id) }))
        : d.expand === 'games' ? NPC_GAMES.map((g) => ({ action: 'play', game: g.id, label: g.name }))
          : d.expand?.place ? [{ action: 'go_walk', place: d.expand.place, label: '🚶 걸어서 같이 가기' }, { action: 'go_ride', place: d.expand.place, label: '🚗 내 차 타고 가기' }]
            : null;
    // [🙋 부탁 있어?] 단추 · 받은 부탁 한 줄 (설계 14-2 11단계, 회원만)
    const member = save.member && save.authenticated;
    return { row: npcRow(status, now), suggest: d.talk.mode === 'talk' ? d.buttons || [] : [], list, open: d.expand?.place ? 'places' : d.expand || null, hint: npcHint(status, now),
      request: member ? (d.accept ? ACCEPT_CHIP : npcRequestChip(status?.request)) : null, ask: member ? requestHint(status?.request) : '' };
  }
  // 남산 카페 주문 창구 (namsanCafe.js · coffeeBuff.js): 아메리카노 한 잔을 사서 바로 마심 → 1분 동안 바깥 걷기 · 달리기 2배
  function openCafe(it) {
    openDialog({ name: it.name, tag: '#b98d5e', lines: [`오늘의 커피는 아메리카노예요.
한 잔 ${COFFEE_PRICE}냥 · 마시면 1분 동안 발걸음이 가벼워져요.`],
      choices: [`한 잔 주세요 (${COFFEE_PRICE}냥)`, '다음에'], onChoose: (c) => { if (c === 'yes') void buyCoffee(); } });
  }
  async function buyCoffee() {
    const r = await save.buyCoffee();
    if (!r.ok) { sfx.miss(); toast(r.message || '커피를 사지 못했어요'); return; }
    const more = performance.now() < coffeeUntil;
    coffeeUntil = drinkCoffee(coffeeUntil, performance.now());
    sfx.coin();
    toast(more ? '☕ 한 잔 더! 각성 시간이 1분 늘었어요' : '☕ 커피를 마셨어요! 1분 동안 발걸음이 가벼워져요');
  }
  // 각성 남은 초가 바뀔 때만 화면에 (매 프레임 ui.set 하지 않음) · 끝나면 한 번 알림
  function tickCoffee() {
    if (!coffeeUntil) return;
    const secs = coffeeSecondsLeft(coffeeUntil, performance.now());
    if (secs === coffeeShown) return;
    coffeeShown = secs; ui.set({ coffee: secs });
    if (!secs) { coffeeUntil = 0; toast('☕ 커피 각성이 끝났어요'); }
  }
  function openDialog(it) {
    stopNearbyNpcVoice();
    focusGame(canvas);
    dialog = { name: it.name || it.host?.name, tag: it.tag || it.host?.tag || '#C9A77A', lines: it.lines || it.host.lines, i: 0, shown: 0, choice: it.kind === 'minigame' || it.choices ? it : null, pick: 0, after: it.after, talk: npcTalks[it.llm] || null };
    // 내 화면 주민 별명 (설계 14-3): 제목은 별명 + 작은 원래 이름 (말 걸기 창 · 주민이 된 미니 놀이 주인의 입구 창)
    if (it.sub) dialog.sub = it.sub; // 이름 옆 작은 설명 (시험관 박문기: 전 무도 심판 · 현 운전면허 시험관)
    const lookCode = it.llm || (it.kind === 'minigame' && it.resident) || null;
    if (lookCode && npcNick(lookCode) && dialog.name === llmNpcs.get(lookCode)?.def.name) { dialog.sub = dialog.name; dialog.name = npcNick(lookCode); }
    dialog.lookCode = it.llm || null;
    if (mode === 'world' && dialog.talk && Number.isFinite(it.x) && Number.isFinite(it.z)) dialog.voiceSource = it;
    dialog.baseName = dialog.name;
    if (it.kind === 'minigame' && it.resident && llmNpcs.has(it.resident)) { // 주민이 된 미니 놀이 주인 (8단계) · 회원이면 [🙋 부탁 있어?] 도 (1103)
      const member = save.member && save.authenticated;
      dialog.choices = member ? MEMBER_HOST_CHOICES : HOST_CHOICES; dialog.keys = member ? MEMBER_HOST_KEYS : HOST_KEYS;
    }
    const opened = dialog;
    // 게임 입구: 내 기록 · 숙련 레벨 · 경험치 · 다음 칭호 조건 (회원, 메인스토리.MD 게임별 경험치)
    if (it.kind === 'minigame' && save.member && save.authenticated) loadGameProgress(opened, it.game);
    dialog.talk?.begin(() => { if (dialog === opened) pushDialog(); });
    // 회색 버튼의 남은 시간 (약 N분) · 풀리는 시각이 지나면 다시 묻기 (설계 14-2 9단계)
    if (dialog.talk) dialog.tick = setInterval(() => { if (dialog === opened && !opened.thinking) pushDialog(); else if (dialog !== opened) clearInterval(opened.tick); }, 15000);
    // 공용 주민에게 말을 걸면 모든 화면에서 멈춤 (5-5, 회원만 — 서버가 섬에 알림). 붙잡을 몫을 다 썼으면 주민은 하던 일을 하며 들음
    if (it.llm && save.member && save.authenticated) npcApi.hold(it.llm).catch(() => {});
    pushDialog();
  }
  function closeDialog() {
    const wasOpen = !!dialog;
    const code = dialog?.talk && save.member ? dialog.talk.def.code : null;
    if (dialog?.tick) clearInterval(dialog.tick);
    dialog = null; ui.set({ dialog: null }); npcMic.cancel(); npcSpeaker.stop();
    if (code) refreshRequestMarks(true); // 주민과 대화 · 부탁 뒤 머리 위 표시를 바로 다시
    if (wasOpen) { keys.clear(); focusGame(canvas); }
    if (code) npcApi.leave(code).catch(() => {}); // 대화 자리를 다음 사람에게
  }
  function npcVoiceOf(def) {
    const list = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : null;
    return speakingVoice(def, gameMinutes, list);
  }
  function speakNearbyNpc(def, text, file) {
    const source = llmNpcs.get(def.code)?.npc;
    if (mode !== 'world' || dialog || !voiceOn() || !npcVoiceInRange(player.position, source, MEET_NEAR)) return;
    stopNearbyNpcVoice();
    nearbyVoiceSource = source;
    if (file) void meetSpeaker.sayFile(file, text, npcVoiceOf(def));
    else void meetSpeaker.browserSay(text, npcVoiceOf(def));
  }
  function stopNearbyNpcVoice() {
    if (!nearbyVoiceSource) return;
    nearbyVoiceSource = null;
    meetSpeaker.stop();
  }
  function islandClock() {
    return `${String(Math.floor(gameMinutes / 60)).padStart(2, '0')}:${String(Math.floor(gameMinutes % 60)).padStart(2, '0')}`;
  }
  // 주민 대답(말 · 버튼 공통)을 대화창에: 감정 · 한 글자씩(목소리에 맞춰) · 제안 버튼 · 마무리(end)면 다 보여 준 뒤 창 닫기
  // 같이 놀기 (NPC 7단계, 설계 12장): 수락 대사를 잠깐 보여 준 뒤 대화창을 닫고 레이싱 센터에서 그 주민과 한 판 (지금 자리로 돌아옴)
  const PLAY_ENTER_MS = 2200;
  function playWithNpc(d, game) {
    if (!PLAYABLE.includes(game)) return;
    const def = d.talk.def;
    const play = new NpcPlay({ code: def.code, game, send: npcApi.play, say: (text) => { if (racing && racing !== true) racing.say(text); } });
    setTimeout(() => {
      if (dialog === d) closeDialog();
      if (mode !== 'world' || racing) { void play.on({ kind: 'quit' }); return; }
      const onEvent = (e) => play.on(e).then((r) => { if (e?.kind === 'finish') recapWhenBack(def, play); return r; });
      if (game === 'battle') {
        // 배틀 연습 경기 (npc-play-friends 3): 첫 봇이 그 주민 · 결승 전에 섬으로 나오면 그만둠
        miniEntry = { ret: [player.position.x, player.position.z], companion: { name: npcShown(def.code, def.name), onEvent } };
        mini = getGame('battleroyale');
        transition(() => setMode('mini'));
        quitWhenBack(play);
        return;
      }
      enterRacing({ game: 'racing', ret: [player.position.x, player.position.z], companionNpc: def.code }, { name: npcShown(def.code, def.name), color: def.tag, onEvent });
    }, PLAY_ENTER_MS);
  }
  // 같이 배틀하다 결승 전에 섬으로 돌아오면 그만둠으로 알림 (세션을 닫음, 친밀도 · 오늘 한 일 없음)
  function quitWhenBack(play) {
    let left = false;
    const tick = setInterval(() => {
      if (play.done) { clearInterval(tick); return; }
      if (mode === 'mini') { left = true; return; }
      if (left && mode === 'world') { clearInterval(tick); void play.on({ kind: 'quit' }); }
    }, 1000);
  }
  // 같이 놀고 섬으로 돌아오면 주민 소감 한 번 더 (설계 npc-play-friends 2): 말풍선 + 알림 + 목소리. 2분 안에 안 돌아오면 버림
  function recapWhenBack(def, play) {
    const until = Date.now() + 120_000;
    const tick = setInterval(() => {
      if (Date.now() > until || !play.recap) { clearInterval(tick); return; }
      if (mode !== 'world' || racing) return;
      clearInterval(tick);
      const text = play.recap, n = llmNpcs.get(def.code)?.npc;
      setTimeout(() => {
        if (n) others.npcSay(def.code, text, () => ({ x: n.x, y: 0, z: n.z }));
        toast(`🎮 ${npcShown(def.code, def.name)}: ${text}`);
        if (def.voice) speakNearbyNpc(def, text);
      }, 1500);
    }, 500);
  }
  // 대화창 하나(d)에 쌓인 다음 말들 — 다른 주민 창으로 바뀌면 그 창의 줄은 버려짐 (늦은 대답이 새 창을 덮지 않게)
  const npcSayQueue = createNpcSayQueue();
  async function npcSayOne(d, words) {
    d.buttons = null; d.expand = null; d.accept = false;
    d.thinking = true; d.heard = words; d.lines = ['…']; d.i = 0; d.shown = 1;
    d.revealTo = undefined; d.rate = undefined; d.quiet = false; npcSpeaker.stop(); pushDialog();
    const r = await d.talk.say(words, islandClock());
    if (r?.request) { toast(r.request); d.talk.stale = true; } // 다른 주민의 부탁(말 전하기)을 함 (11단계)
    if (dialog !== d) { npcSayQueue.drop(d); return; }
    showNpcReply(d, r);
    const next = npcSayQueue.next(d);
    if (next) { d.sayPending = true; setTimeout(() => { d.sayPending = false; if (dialog === d) void npcSayOne(d, next); else npcSayQueue.drop(d); }, npcReadMs(r?.speech)); }
  }
  function showNpcReply(d, r) {
    d.thinking = false;
    // 신고할 수 있는 대답: 서버가 준 주민 대사만 (고정 대사 · 손님 안내는 빼고)
    d.lastReply = r?.npcCode && r.speech ? { speech: r.speech, mode: r.mode || d.talk?.mode || 'talk', note: r.note || null, reported: false } : null;
    d.name = `${d.baseName} ${EMOTION_ICON[r?.emotion] || ''}`.trim();
    d.lines = [r?.speech || '…']; d.i = 0; d.shown = 0;
    d.buttons = r?.buttons?.length ? r.buttons : null;
    d.voicePlaying = !!(r?.speech && voiceOn() && (!d.voiceSource || npcVoiceInRange(player.position, d.voiceSource, MEET_NEAR)));
    if (d.voicePlaying) {
      // 글자를 목소리와 같이: 첫 문장 목소리가 나올 때까지 붙잡았다가, 문장마다 그 목소리 길이만큼에 걸쳐 드러낸다 (타자 소리 없이)
      d.revealTo = 0; d.quiet = true; pushDialog();
      setTimeout(() => { if (dialog === d && d.revealTo === 0) d.revealTo = undefined; }, VOICE_WAIT_MS); // 목소리가 늦으면 글자 먼저
      const reveal = (to, seconds) => {
        if (dialog !== d || d.revealTo === undefined) return;
        d.rate = Math.max(8, (to - Math.floor(d.shown)) / Math.max(0.3, seconds));
        d.revealTo = to;
      };
      // 쉬는 모드 노트 대답은 미리 만든 목소리 파일 (없으면 브라우저 목소리), 대화 모드는 서버 목소리를 문장마다
      // 서버 목소리가 없을 때 읽는 브라우저 목소리: 6인방은 프로필(섬 시각별 변화), 나머지는 숫자 pitch 그대로
      const fallbackVoice = npcVoiceOf(d.talk.def);
      const spoken = r.voice ? npcSpeaker.sayFile(r.voice, r.speech, fallbackVoice, { reveal })
        : npcSpeaker.say(d.talk.def.code, r.speechId, r.speech, fallbackVoice, { reveal });
      if (r.end) spoken.then(() => setTimeout(() => { if (dialog === d && !d.thinking) closeDialog(); }, END_LINGER_MS));
    } else {
      pushDialog();
      // 마무리 인사: 글자가 다 나오고 잠깐 뒤 대화창을 닫는다 (목소리를 켰으면 목소리가 끝난 뒤)
      if (r?.end) setTimeout(() => { if (dialog === d && !d.thinking) closeDialog(); }, ((r.speech || '').length / 40) * 1000 + END_LINGER_MS + 1000);
    }
  }
  // 이번 시즌 (입구마다 다시 받지 않게 1분 보관)
  let seasonCache = null;
  function currentSeason() {
    if (seasonCache && Date.now() - seasonCache.at < 60_000) return seasonCache.value;
    const value = gameSeasonApi.current().catch((e) => { seasonCache = null; throw e; });
    seasonCache = { at: Date.now(), value };
    return value;
  }
  // var: setMode(함수 선언)가 초기화 중 먼저 불려도 TDZ 오류 없이 건너뛰게
  var progressWatch = createProgressWatch({
    progress: (id) => gameProgressApi.one(id),
    season: () => { seasonCache = null; return currentSeason(); },
    notify: (s) => { if (s.levelUp || s.newTitle) sfx.coin(); toast(s.lines.join(' · ')); },
  });
  function loadGameProgress(d, game) {
    const id = xpGameId(game);
    if (!id) return;
    Promise.all([gameProgressApi.one(id), currentSeason().catch(() => null)]).then(([p, s]) => {
      progressWatch.arm(id, p, s?.mine?.[id] || null);
      if (dialog === d) { d.progress = { ...progressLines(p), season: [seasonLine(s, id), id === 'soccer' ? soccerMatchSeasonLine(s) : null].filter(Boolean).join(' · ') || null }; pushDialog(); }
    }).catch(() => { if (dialog === d) { d.progress = { head: '기록을 불러오지 못했어요', xp: '', next: '' }; pushDialog(); } });
  }
  // 대화 선택지 키: ← → 로 고르기 · 숫자로 바로 · Esc = 다음에. 미니 놀이 주인이 주민이면 [할래! · 이야기하기 · 다음에] (8단계)
  function choiceKeyDown(e) {
    const keys = dialog.keys || ['yes', 'no'];
    if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
      const back = ['ArrowLeft', 'KeyA', 'ArrowUp'].includes(e.code);
      dialog.pick = (dialog.pick + (back ? keys.length - 1 : 1)) % keys.length; pushDialog(); return true;
    }
    if (e.code === 'Escape') { choose('no'); return true; }
    const m = /^Digit([1-9])$/.exec(e.code);
    if (m && +m[1] <= keys.length) { choose(keys[+m[1] - 1]); return true; }
    return false;
  }
  function choose(c) {
    const it = dialog?.choice;
    closeDialog();
    // 고정 위치 보리처럼 걸어 다니는 llmNpcs 몸이 없는 주민도 기존 상호작용의 [이야기하기]에서 같은 LLM 대화를 연다.
    // 입구 [🙋 부탁 있어?] (1103): 그 주민 대화창을 열고 바로 부탁을 묻는다 (부탁 · 말 전하기 · 끝내기 모두 걸어 다니는 주민과 같은 길)
    if (c === 'ask' && it?.resident && llmNpcs.has(it.resident)) {
      openDialog(llmNpcs.get(it.resident).it);
      void api.npcButton({ action: 'request', label: ASK_LABEL });
      return;
    }
    if (c === 'talk' && it?.resident) {
      const r = llmNpcs.get(it.resident);
      if (r) { sfx.click(); openDialog(r.it); return; }
      if (it.resident === BORI.code) { sfx.click(); openDialog({ ...BORI, ...(it.hostSpot || { x: it.x, z: it.z }), llm: BORI.code }); return; }
    }
    if (it?.onChoose) { sfx.click(); it.onChoose(c); return; }
    if (c === 'yes' && it?.game === 'racing') { sfx.open(); enterRacing(it); } // 레이싱 센터는 전체 화면 (주인 부릉이 입구 창을 받음)
    else if (c === 'yes' && it) { sfx.open(); enterMinigame(it); }
    else { sfx.click(); toast('다음에 또 놀자!'); }
  }

  function interact() {
    if (homePlacing) return;
    if (dialog) {
      const line = dialog.lines[dialog.i];
      if (dialog.shown < line.length) { dialog.shown = line.length; pushDialog(); return; }
      if (dialog.choice && dialog.i === dialog.lines.length - 1) { choose(choiceKey(dialog.keys, dialog.pick)); return; }
      if (dialog.talk && dialog.i === dialog.lines.length - 1) return; // LLM NPC: 마지막 줄에서 입력칸을 기다림 (Esc 로 닫기)
      dialog.i++; dialog.shown = 0;
      if (dialog.i >= dialog.lines.length) { const after = dialog.after; closeDialog(); after?.(); } else pushDialog();
      sfx.click();
      return;
    }
    if (mode === 'construction') { interactWorkshop(); return; }
    if (mode === 'interior') { interactInside(); return; }
    if (seaFishing.active) { endSeaFishing(); return; }
    if (!nearest) return;
    if (nearest.kind === 'firstTutorial') { talkFirstTutorial(); return; }
    if (nearest.kind === 'shop') { sfx.open(); enterShop(nearest); return; }
    if (nearest.kind === 'residence') { sfx.open(); enterResidence(nearest); return; }
    if (nearest.kind === 'placedHome') { enterPlacedHome(nearest); return; }
    if (nearest.kind === 'homeMailbox') { openMailbox(nearest); return; }
    if (nearest.kind === 'property') {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('매물 상세는 로그인한 주민만 볼 수 있어요'); return; }
      if (!nearest.parcelId) { sfx.miss(); toast('매물 정보를 불러오는 중이에요. 잠시 뒤 다시 봐 주세요'); void refreshPropertyBuildings(); return; }
      openShopPanel('realty', { parcelId: nearest.parcelId });
      return;
    }
    if (nearest.kind?.startsWith('farm')) { farm.interact(nearest); return; }
    if (nearest.kind === 'coop') { chooseConstruction(); return; }
    if (nearest.kind?.startsWith('coop')) { coop.interact(nearest); return; }
    if (nearest.kind === 'licenseTest') { void licenseRun.begin(); return; }
    if (nearest.kind === 'cafe') { sfx.click(); openCafe(nearest); return; }
    if (nearest.kind === 'dialog') {
      sfx.click();
      openDialog(nearest);
    }
    if (nearest.kind === 'marketFarmShop') { sfx.open(); openShopPanel('farmshop'); return; }
    if (nearest.kind === 'fish-buyer') { openFishBuyer(nearest); return; } // 🐟 카지노섬 생선 판매 카트 (gangwonFishCart.js)
    if (nearest.kind === 'marketBooth') {
      if (!save.member || !save.authenticated) { openDialog({ ...nearest, lines: [...(nearest.lines || []), '사고팔기는 로그인한 회원만 할 수 있어요.'] }); return; }
      openShopPanel('booth', { booth: nearest.booth, merchant: nearest.name }); return;
    }
    if (nearest.kind === 'casino') { api.openCasino(); return; }
    if (nearest.kind === 'quest') {
      sfx.click();
      // 3단계 보리에게 가는 길: 지하철이 아니어도 보리와 이야기하면 통과 (1101 #6)
      openDialog(nearest.npcCode ? story.talk(nearest) : quest.talk()); return;
    }
    if (nearest.kind === 'fruit') { quest.pick(nearest); return; }
    if (nearest.kind === 'subway') { sfx.open(); openSubway(nearest.station); }
    if (nearest.kind === 'watertaxi') {
      const pier = world.piers.find((p) => p.id === nearest.pier);
      // 내 보트가 있으면 선착장 메뉴 (수상택시 · 내 보트 타기 · 회수). 없으면 예전처럼 바로 수상택시
      //  내 보트 상태를 아직 못 불러왔으면(!ownBoat.state) 메뉴를 연다 — 메뉴가 열리며 다시 불러오고, 수상택시도 거기서 탈 수 있음
      if (save.member && save.authenticated && (ownBoat.hasBoats() || !ownBoat.state) && !walkGuide.current?.automatic) {
        sfx.click(); keys.clear(); ui.set({ boatDock: { pierId: pier.id, pierName: pier.name } }); return;
      }
      // 자동 이동으로 선착장까지 걸어오다 E 로 먼저 탔으면 배도 자동 운항
      boardTaxi(pier, !!walkGuide.current?.automatic);
    }
    if (nearest.kind === 'car') {
      enterCar();
      return;
    }
    if (nearest.kind === 'askRide') { sfx.click(); ride.ask(nearest); return; }
    if (nearest.kind === 'leaveRide') { canvas.focus({ preventScroll: true }); ride.leave(); return; }
    if (nearest.kind === 'bench') { sitOnBench(nearest); return; }
    if (nearest.kind === 'leaveBench') { standUp(); return; }
    if (nearest.kind === 'leaveCar') {
      leaveCar();
      return;
    }
    if (nearest.kind === 'leaveTaxi') { if (taxi.own) leaveTaxiAt(nearest.pier); else { leaveTaxiAt(nearest.pier); toast(`${nearest.pier.name} 선착장에 내렸어요`); } }
    if (nearest.kind === 'tour') startTour();
    if (nearest.kind === 'cityhallFund') { void openCityHallDesk(); return; }
    if (nearest.kind === 'pool') { enterWater(nearest); return; } // 강원 아일랜드 수영장 · 온탕: 수영복을 입었으면 물에 담금
    if (nearest.kind === 'swim-cart') { openShopPanel('swimshop', { title: nearest.title }); return; } // 👙 수영장 옆 수영복 상점 (손수레 노점 · gangwonSwimCart.js)
    if (nearest.kind === 'seaFishing') { startSeaFishing(nearest.spot); return; }
    if (nearest.kind === 'minigame') {
      if (nearest.host) { sfx.click(); openDialog(nearest); return; }
      if (nearest.game === 'racing') { sfx.open(); enterRacing(nearest); return; }
      sfx.open(); enterMinigame(nearest);
    }
  }

  // ---------- 가게 안 · 내 집 ----------
  function enterShop(door) {
    keys.clear(); closeDialog(); hideHint();
    transition(async () => {
      shopDoor = door;
      const options = { look: S.look, owner: S.name, house: S.house, onLayout: async (l) => {
        const r = await save.saveHouse(l);
        if (!r.ok) toast(r.message);
        if (r.code === 'LAYOUT_CHANGED') { ui.set({ placing: null }); return { ...r, house: S.house }; }
        return r;
      } };
      const room = door.shop === 'casino' ? new CasinoInterior({ ...options, rouletteFloor: true }) : door.shop === 'noryangjin' ? new NoryangjinInterior(options) : door.shop === 'farmshop' ? new FarmShopInterior(options) : door.shop === 'multicampus' ? new MulticampusInterior(options) : new Interior(door.shop, options);
      room.resize(innerWidth / innerHeight);
      if (room.kind === 'casino') await room.prepareEntry(warmUp);
      else await warmUp(room.scene, room.camera);
      interior = room;
      setMode('interior');
      if (room.kind === 'casino') startFloorRoulette(room);
      marketAppearance.render();
      ui.set({ place: SHOP_INFO[door.shop].title, propertyActive: null, propertyEditing: false, marketCamera: interior.marketMode?.() ?? null });
      setTimeout(() => toast(door.shop === 'home' ? `${S.name}의 집이에요. 옷장에서 옷을 갈아입고, 🛋 가구 배치로 꾸며 보세요` : `${SHOP_INFO[door.shop].title}에 들어왔어요`), 400);
      if (door.shop === 'noryangjin') void guideFishSale(room);
    }, doorEnter(SHOP_INFO[door.shop]?.title));
  }
  // 수산시장에 생선을 들고 들어오면 정면 매입 코너 매입상 쪽으로 안내
  async function guideFishSale(room) {
    if (!save.member || !save.authenticated) return;
    const { items = [] } = await fishingApi.inventory().catch(() => ({}));
    const holding = items.length > 0;
    if (!holding || interior !== room) return;
    room.guideToBuyer?.();
    setTimeout(() => { if (interior === room) toast('정면 매입 코너의 매입상에게 E를 눌러 팔 수 있어요'); }, 1800);
  }
  let leaving = false;
  async function leaveShop(onExit, destination = 'world') {
    if (interior?.saving) { toast('가구를 저장하는 중이에요. 잠시 기다려 주세요.'); return; }
    if (leaving) return;
    if (homeDraftChanged() && !(await commitHomeEdit()).ok) return; // 확정하지 않은 가구 배치는 나가기 전에 저장 (못 놓는 자리면 그 이유를 알리고 머묾)
    leaving = true;
    closeTryRoom();
    interior?.cancelPlacing();
    // 회원 집: 서버가 기억한 들어가기 전 섬 위치로 (못 받으면 문 앞)
    let back = null;
    if (housing.active) {
      try { back = await housing.exit(); }
      catch { leaving = false; toast('나가는 기록을 저장하지 못했어요. 연결을 확인한 뒤 다시 나가 주세요'); return; }
      ui.set({ home: null });
    }
    // 섬으로 나오면 원형 전환 + 돌아가는 섬 이름 ("동글서울로 가는 중…") · 처음 화면으로 가면 예전처럼 서서히
    const ok = back && Number.isFinite(back.x) && world.canWalk(back.x, back.z, 0.4);
    const x = ok ? back.x : shopDoor.ret[0], z = ok ? back.z : shopDoor.ret[1];
    const toIsland = destination === 'world';
    transition(() => {
      if (interior?.kind === 'casino') stopFloorRoulette();
      if (interior?.kind === 'noryangjin') interior.dispose();
      interior = null;
      player.position.set(x, ok ? world.groundY(x, z) : 0, z); yaw = ok ? back.ry || 0 : shopDoor.retYaw || 0; player.rotation.y = yaw;
      if (destination === 'world') { setMode('world'); snapCamera(); }
      leaving = false;
      onExit?.();
    }, { iris: toIsland, text: toIsland ? headingText(i18n.t, islandNameAt(x, z, { farm: onFarmIsland, gangwon: onGangwonIsland })) : '' });
  }
  // 섬에 '내 집' 건물이 없어서 폰으로 집에 갈 때는 지금 선 자리가 문 (나오면 여기로)
  const hereDoor = () => ({ kind: 'shop', shop: 'home', ret: [player.position.x, player.position.z], retYaw: yaw });
  // 회원 집 들어가기: 지금 섬 위치를 돌아올 자리로 서버에 남기고 서버 배치로 방을 꾸밈
  async function enterHome(spaceId, exitLabel = null) { // exitLabel: 주거 세대면 "n층 복도로 나가기"
    if (!save.member || !save.authenticated) return false;
    // Begin before the door transition so the runner can reach the same trusted entrance and join inside.
    if(agentConversation.state?.silent) await agentConversation.startScriptedHome(spaceId).catch(()=>{});
    const p = player.position, [bx, bz] = [p.x, p.z], by = yaw || 0;
    let r;
    try { r = await housing.enter(spaceId, { x: +bx.toFixed(2), z: +bz.toFixed(2), ry: +by.toFixed(2) }); }
    catch (e) { if (e.code !== 'SESSION_CHANGED') toast(e.message || '집에 들어가지 못했어요'); return false; }
    shopDoor ||= hereDoor();
    keys.clear(); closeDialog();
    transition(async () => {
      await preloadDecor(decorOf(r)); // 무늬 벽지 · 바닥 · 문 · 계단 그림 (없으면 바로)
      const room = homeInterior(r, exitLabel);
      room.resize(innerWidth / innerHeight);
      await warmUp(room.scene, room.camera);
      interior = room;
      setMode('interior');
      marketAppearance.render();
      ui.set({ place: r.name, home: homeUi(r, room), propertyActive: r.propertyId, propertyEditing: false });
      setTimeout(() => toast(r.canEdit === false ? `${r.name}에 놀러 왔어요. 공간을 둘러보세요` : `${r.name}이에요. 가구를 배치해 나만의 공간으로 꾸며 보세요`), 400);
    }, doorEnter(r.name));
    return true;
  }
  // 회원 집 방 (r: 들어가기 · 배치 응답) — homeLevel 만큼 넓은 방 · 4단계부터 2층
  function homeInterior(r, exitLabel = null) {
    const room = new Interior('home', { look: S.look, owner: S.name, house: r.items || [], propertyId: r.propertyId,
      canEdit:r.canEdit !== false,exteriorStyle:r.exteriorStyle,propertyName:r.name, homeLevel: r.homeLevel || 1, wallpaper: r.wallpaper, floorColor: r.floor, decor: decorOf(r),
      onLayout: (items) => housing.saveChecked(items) });
    room.homeInfo = { ...r, exitLabel };
    if (exitLabel) for (const sp of room.spots) if (sp.kind === 'exit') sp.label = exitLabel;
    loadAquarium(room);
    return room;
  }
  // 집 수족관 물고기 (서버는 어느 집에 어떤 물고기가 있는지만 · 헤엄은 interior 가 그림). 실패하면 빈 수족관으로 둠
  function loadAquarium(room) {
    const spaceId = room.homeInfo?.spaceId;
    if (!spaceId || !save.member) return;
    aquariumApi.view(spaceId).then((a) => room.setAquariumFish(a?.fish || [])).catch(() => {});
  }
  const homeUi = (r, room) => ({ name: r.name, allowance: r.furnitureAllowance || {}, canEdit: r.canEdit !== false, floors: room.floors, floor: room.floor });
  // 계단 E · 꾸미기 중 층 버튼: 다른 층으로 (잠깐 어두워졌다가)
  function goHomeFloor(floor) {
    const room = interior;
    if (!room?.floors || room.floors < 2 || floor === room.floor || room.saving) return;
    if (room.placing) { room.cancelPlacing(); ui.set({ placing: null }); }
    keys.clear(); sfx.step();
    transition(() => {
      if (interior !== room || !room.goFloor(floor)) return;
      const home = ui.get().home;
      if (home) ui.set({ home: { ...home, floor: room.floor } });
      toast(room.floor ? '2층이에요' : '1층이에요');
    });
  }
  // 집을 넓혔을 때 · 벽지 · 바닥 · 문 · 계단을 바꿨을 때 그 집 안에 있으면: 가구 · 층은 그대로 두고 넓어진 방 · 새 모습으로 다시 지음 (patch: homeDecor.decorPatch)
  function rebuildHomeRoom(propertyId, level, patch = {}) {
    const old = interior;
    if (!old || old.kind !== 'home' || !housing.active || String(old.propertyId) !== String(propertyId) || !old.homeInfo) return;
    transition(async () => {
      if (interior !== old) return;
      old.cancelPlacing(); old.setEditMode(false);
      const info = { ...old.homeInfo, homeLevel: level, ...patch, items: old.layout };
      await preloadDecor(decorOf(info));
      if (interior !== old) return;
      const room = homeInterior(info, old.homeInfo.exitLabel);
      room.resize(innerWidth / innerHeight);
      await warmUp(room.scene, room.camera);
      if (interior !== old) return;
      interior = room;
      ui.set({ home: homeUi(room.homeInfo, room), propertyEditing: false, placing: null, shop: null });
    });
  }
  // ---------- 배치형 단독주택 (placedHomes.js · 규칙 homeSites.js) ----------
  //  문 앞 E: 내 집 → 들어가기 · 남의 집 → 구경하기 (로그인한 누구나 · 가구는 주인만) — 나오면 이 문 앞
  function enterPlacedHome(door) {
    if (!save.member || !save.authenticated) {
      sfx.miss();
      openDialog({ name: `${door.ownerName}님의 집`, tag: '#d98aa0', lines: [`${door.ownerName}님의 집이에요.`, '로그인한 주민은 누구나 놀러 가서 집을 구경할 수 있어요.'] });
      return;
    }
    const spaceId = placedHomes.spaceOf(door.propertyId);
    if (spaceId) { sfx.open(); shopDoor = door; void enterHome(spaceId); return; }
    toast('집 정보를 불러오는 중이에요. 잠시 뒤 다시 와 주세요'); void refreshPropertyBuildings(); void refreshHomeSites();
  }
  //  앞마당 우체통 E: 남의 집 → 방명록 쓰기 · 내 집 → 받은 방명록 (GuestbookPanel)
  function openMailbox(post) {
    if (!save.member || !save.authenticated) { sfx.miss(); toast('방명록은 로그인한 주민만 쓸 수 있어요'); return; }
    sfx.open(); keys.clear();
    ui.set({ guestbook: { propertyId: post.propertyId, ownerName: post.ownerName, mine: !!post.mine }, bag: null, questLog: null, npcBook: null, phone: null });
  }
  // 자유 시점으로 반투명 집을 옮기고 R로 돌린다. 서버에서 배치 조건을 다시 확인한다.
  function pushHomePlacing() {
    const hp = homePlacing;
    if (!hp) { ui.set({ placing: null }); return; }
    const reason = hp.err === 'PLAYER' ? '캐릭터가 서 있는 자리에는 지을 수 없어요' : hp.err ? HOME_SPOT_REASONS[hp.err] || '여기에는 지을 수 없어요' : null;
    ui.set({ placing: { kind: 'home', name: hp.moving ? '집 옮기기' : '내 집 짓기', ok: !hp.preparing && !hp.err, reason, fee: hp.moving ? HOME_RULES.moveFee : 0, saving: hp.saving, preparing: hp.preparing } });
  }
  function startHomePlacement(propertyId, look, moving = false, returnView = null) {
    if (!save.member || !save.authenticated) { toast('로그인한 주민만 집을 지을 수 있어요'); return false; }
    if (mode !== 'world') { toast('섬 위에서 집 자리를 정할 수 있어요'); return false; }
    if (car.driving || taxi.riding || ride.riding || trainRide || subway || seaFishing.active || tour || seated || airborne || standSlide || ride.asking) {
      toast('섬 바닥에 선 뒤 집 자리를 정해 주세요'); return false;
    }
    keys.clear(); closeDialog(); if (cab) closeCab();
    ui.set({ shop: null, phone: null, bag: null, questLog: null, npcBook: null });
    cancelHomePlacement();
    stopNavigation(); stick = null;
    if (moving) placedHomes.lift(propertyId); // 옛 자리는 장애물이 아님 (걸어서 지나가며 겹치게도 옮김)
    const p = player.position;
    homePlacing = { propertyId, style: look.style, roof: look.roof, wall: look.wall, level: look.level || 1, moving, turn: 0, x: NaN, z: NaN, rot: 0, err: undefined, checkT: 0, saving: false,
      focus: { x: p.x + Math.sin(yaw) * 5, z: p.z + Math.cos(yaw) * 5 },
      baseRotation: Math.round((yaw + Math.PI) / (Math.PI / 2)),
      view: { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, push: cam.push }, returnView, preparing: true };
    cancelCanvasDrag();
    cam.pitch = 0.85; cam.dist = Math.max(cam.dist, CAM_DIST);
    updateHomePlacement(0);
    toast(coarsePointer() ? '조이스틱으로 시점을 옮겨 빈 땅을 골라요' : 'WASD 또는 방향키로 시점 이동 · 드래그로 회전 · R 집 돌리기 · E 짓기 · Esc 그만');
    return true;
  }
  function cancelHomePlacement(say = false) {
    if (!homePlacing) return;
    const id = homePlacing.propertyId;
    const { returnView } = homePlacing;
    if (ui.get().mapBig) toggleMap();
    Object.assign(cam, homePlacing.view);
    homePlacing = null; placedHomes.hideGhost(); pushHomePlacing();
    keys.clear(); stick = null; snapCamera();
    // 들어 올린 집을 내려놓음: 그 자리에 서 있었으면 갇히지 않게 문 앞으로
    const c = placedHomes.land(), door = c && placedHomes.doorOf(id), p = player.position;
    if (door && p.x > c.x0 - 0.4 && p.x < c.x1 + 0.4 && p.z > c.z0 - 0.4 && p.z < c.z1 + 0.4) {
      const [x, z] = door.ret;
      p.set(x, world.groundY(x, z), z); yaw = door.retYaw || 0; player.rotation.y = yaw; snapCamera();
    }
    if (say && returnView) {
      const { room, door, shop } = returnView;
      if (room) {
        transition(() => {
          interior = room; shopDoor = door;
          setMode('interior');
          ui.set({ place: SHOP_INFO.realty.title, shop });
        });
      } else ui.set({ shop });
    } else if (say) toast('집 자리 정하기를 그만뒀어요');
  }
  function rotateHomePlacement() {
    if (!homePlacing || homePlacing.preparing || homePlacing.saving) return;
    homePlacing.turn = (homePlacing.turn + 1) % 4; homePlacing.checkT = 0; sfx.click();
  }
  function updateHomePlacement(dt) {
    const hp = homePlacing;
    if (!hp || hp.saving) return;
    const g = HOME_RULES.grid;
    const x = Math.round(hp.focus.x / g) * g, z = Math.round(hp.focus.z / g) * g;
    const rot = ((hp.baseRotation + hp.turn) % 4 + 4) % 4;
    hp.checkT -= dt;
    if (x !== hp.x || z !== hp.z || rot !== hp.rot || hp.checkT <= 0) {
      hp.x = x; hp.z = z; hp.rot = rot; hp.checkT = 0.5;
      const area = homeRect(x, z, rot, 0.4), p = player.position;
      const overlapsPlayer = p.x >= area.x0 && p.x <= area.x1 && p.z >= area.z0 && p.z <= area.z1;
      const err = overlapsPlayer ? 'PLAYER' : placedHomes.placementError(x, z, rot, hp.moving ? hp.propertyId : null);
      if (err !== hp.err) { hp.err = err; pushHomePlacing(); }
    }
    placedHomes.showGhost(x, z, rot, hp, !hp.err);
  }
  async function confirmHomePlacement() {
    const hp = homePlacing;
    if (!hp || hp.preparing || hp.saving) return;
    if (hp.err) { sfx.miss(); toast(ui.get().placing.reason); return; }
    hp.saving = true; pushHomePlacing();
    const session = propertySession(), spot = { x: hp.x, z: hp.z, rot: hp.rot, style: hp.style, roof: hp.roof, wall: hp.wall };
    const r = await housing.placeHome(hp.propertyId, spot);
    if (homePlacing === hp) hp.saving = false;
    if (r.ok && isCurrentPropertySession(session)) {
      placedHomes.put({ propertyId: hp.propertyId, ownerName: S.name, ...spot, level: hp.level, style: r.placement?.style ?? spot.style, revision: r.placement?.revision ?? 1 });
      if (homePlacing === hp) cancelHomePlacement();
    } else {
      if (r.code === 'HOME_SPOT_TAKEN') void refreshHomeSites();
      if (homePlacing === hp) { hp.checkT = 0; pushHomePlacing(); }
    }
    return homeResult(r, r.fee > 0 ? `집을 옮겼어요 (-${r.fee.toLocaleString()}냥) · 문 앞에서 E로 들어가요` : '집을 지었어요! 문 앞에서 E로 들어가요', session);
  }
  // ---------- 주거 건물 (src/data/residences.js) ----------
  //  주택: 문 → 집 안 · 아파트·오피스텔: 문 → 1층 로비 → 엘리베이터 → 층 복도 → 세대 문 → 세대 안
  //  나올 때: 세대 → 복도 → 엘리베이터 1층 → 로비 발판 → 건물 출입구 앞 (shopDoor.ret, leaveShop)
  //  아직 서버 연동 전: 소유와 상관없이 둘러보기 (세대 안은 기존 집 내부, 꾸미기 없음)
  function enterRoom(room, place, msg) {
    keys.clear(); closeDialog(); closeElevator();
    transition(async () => {
      room.resize(innerWidth / innerHeight);
      await warmUp(room.scene, room.camera);
      interior = room;
      setMode('interior');
      ui.set({ place, propertyActive: null, propertyEditing: false, home: null });
      if (msg) setTimeout(() => toast(msg), 400);
    }, doorEnter(place));
  }
  function enterResidence(door) {
    const b = RESIDENCE_BY_CODE.get(door.code);
    if (!b) return;
    hideHint(); shopDoor = door; residence = { b, floor: 1, unit: null };
    if (residenceType(b).floors === 1) enterResidenceUnit(residenceUnits(b)[0]);
    else enterResidenceFloor(1);
  }
  function enterResidenceFloor(floor) {
    const b = residence.b, from = residence.unit; // 세대에서 나오면 그 세대 문 앞, 엘리베이터로 오면 엘리베이터 앞
    residence.floor = floor; residence.unit = null;
    const room = new ResidenceInterior({ look: S.look, building: b, floor, stateOf: residences.state });
    const door = from && room.spots.find((s) => s.kind === 'unitDoor' && s.unit.parcelCode === from.parcelCode);
    if (door) { room.player.position.set(door.x, 0, door.z + 1.2); room.yaw = 0; } // 문 바로 앞이 아니라 한 걸음 떨어져서 (바로 다시 들어가지 않게)
    else if (floor > 1 || interior?.residence) { const el = room.spots.find((s) => s.kind === 'elevator'); room.player.position.set(el.x - 0.6, 0, el.z); room.yaw = -Math.PI / 2; }
    enterRoom(room, `${b.name} ${room.floorLabel}`, floor === 1 ? `${b.name} 로비예요. 엘리베이터에서 층을 골라요` : `${floor}층이에요. 세대 문 앞에서 E로 들어가요`);
  }
  //  세대 문: 내 집 → 서버 입장(enterHome, 가구 저장) · 남의 집 → 구경하기 (로그인한 누구나 · 가구는 주인만) · 빈 세대 → 분양 안내
  function enterResidenceUnit(unit) {
    const st = residences.state(unit.parcelCode), member = save.member && save.authenticated;
    if (member && (st?.status === 'MINE' || st?.status === 'SOLD') && st.spaceId) {
      residence.unit = unit; residence.floor = unit.floor;
      void enterHome(st.spaceId, residenceType(residence.b).floors > 1 ? `${unit.floor}층 복도로 나가기` : null).then((ok) => { if (!ok && residence) residence.unit = null; });
      return;
    }
    if (st?.status === 'SOLD') {
      sfx.miss();
      openDialog({ name: unit.name, tag: '#7aa0b8', lines: [`${st.ownerName}님의 집이에요.`, member ? '집 정보를 불러오는 중이에요. 잠시 뒤 다시 와 주세요.' : '로그인한 주민은 누구나 놀러 가서 집을 구경할 수 있어요.'] });
      if (member) void refreshPropertyBuildings();
      return;
    }
    if (member && !st) { sfx.miss(); toast('세대 정보를 불러오는 중이에요. 잠시 뒤 다시 와 주세요'); void refreshPropertyBuildings(); return; }
    const price = st?.status === 'AVAILABLE' ? `분양 중 · ${st.price.toLocaleString()}냥` : '분양 준비 중';
    const forSale = member && st?.status === 'AVAILABLE';
    openDialog({ name: unit.name, tag: '#7aa0b8', lines: [`${price}\n사면 빈 집으로 입주해요.`],
      ...(forSale ? { choices: ['분양 안내 보기', '그만 볼게요'], onChoose: (c) => { if (c === 'yes') openShopPanel('realty', { parcelId: st.parcelId, details: true }); } } : {}) });
  }
  // 세대에서 그 층 복도로: 내 집이면 서버에 나가기를 남긴 뒤
  async function leaveUnitToCorridor() {
    if (interior?.saving) { toast('가구를 저장하는 중이에요. 잠시 기다려 주세요.'); return; }
    if (housing.active) {
      try { await housing.exit(); } catch { toast('나가는 기록을 저장하지 못했어요. 연결을 확인한 뒤 다시 나가 주세요'); return; }
      ui.set({ home: null });
    }
    sfx.open(); enterResidenceFloor(residence.unit.floor);
  }
  // ---------- 농장 빌딩 (farmTowerInterior.js) ----------
  //  문 → 1층 → 엘리베이터 → 층 (층마다 텃밭 4개) · 나올 때: 1층 발판 → 출입구 앞 (shopDoor.ret, leaveShop)
  //  층 수 · 텃밭 주인은 서버 /me/farm-lots (로그인 전 · 서버 꺼짐: 빈 텃밭만 보이는 1 ~ 2층)
  let towerFloorSeq = 0;
  async function loadTowerFloors() {
    if (!save.member || !save.authenticated) return null;
    try { const r = await farmApi.floor(1); world.farmTower?.setFloors(r.floors); return r; } catch { return null; }
  }
  async function enterFarmFloor(floor, { stay = false } = {}) {
    const seq = ++towerFloorSeq;
    let r = null;
    if (save.member && save.authenticated) {
      try { r = await farmApi.floor(floor); } catch (e) { if (e?.status !== 401) toast(e?.message || '농장 빌딩을 불러오지 못했어요'); }
    }
    if (seq !== towerFloorSeq) return;
    const floors = r?.floors || Math.max(floor, farmTower?.floors || 1);
    world.farmTower?.setFloors(floors);
    if (stay && interior?.farmTower) { // 분양받은 뒤 같은 층: 방은 그대로, 텃밭만 다시
      interior.farmTower.floors = floors; farmTower = { floor, floors };
      interior.setLots(r?.lots); interior.syncMine(farm.data?.farms);
      return;
    }
    const fromElevator = !!interior?.farmTower;
    farmTower = { floor, floors };
    const room = new FarmTowerInterior({ look: S.look, floor, floors, now: () => farm.now, hints: () => farm.promptHints });
    room.setLots(r?.lots); room.syncMine(farm.data?.farms);
    if (fromElevator || floor > 1) room.standAtElevator();
    const mine = r?.lots?.filter((l) => l.mine).length || 0;
    const msg = !save.member || !save.authenticated ? '농장 빌딩이에요. 로그인하면 텃밭을 분양받을 수 있어요'
      : mine ? `${floor}층 내 텃밭이에요. 칸 앞에서 E로 심기 · 물주기 · 거두기`
      : farm.myLots.length ? `${floor}층이에요. 내 텃밭은 ${[...new Set(farm.myLots.map((n) => Math.floor((n - 1) / (r?.lotsPerFloor || 16)) + 1))].join(' · ')}층에 있어요`
      : `${floor}층이에요. 광장 옆 농장 상점에서 텃밭을 분양받을 수 있어요`;
    enterRoom(room, `농장 빌딩 ${floor}층`, msg);
    farm.refresh(true);
  }
  function openElevator() {
    if (farmTower) {
      sfx.open(); keys.clear();
      const floors = towerElevatorFloors(farmTower.floors, farm.myLots);
      ui.set({ elevator: { name: '농장 빌딩', current: farmTower.floor, sel: farmTower.floor === 1 ? Math.min(2, floors[0].floor) : 1, floors } });
      return;
    }
    if (!residence) return;
    const floors = elevatorFloors(residence.b);
    sfx.open(); keys.clear();
    const sel = residence.floor === 1 ? Math.min(2, floors[0].floor) : 1;
    ui.set({ elevator: { name: residence.b.name, current: residence.floor, sel, floors } });
  }
  function closeElevator() { if (ui.get().elevator) ui.set({ elevator: null }); }
  function pickFloor(floor) {
    const el = ui.get().elevator;
    if (!el || (!residence && !farmTower)) return;
    closeElevator();
    const here = farmTower ? farmTower.floor : residence.floor;
    if (floor === here || !el.floors.some((f) => f.floor === floor)) return;
    sfx.click();
    if (farmTower) enterFarmFloor(floor); else enterResidenceFloor(floor);
  }
  function elevatorKey(e) {
    const el = ui.get().elevator;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat && !e.code.startsWith('Arrow')) return;
    const m = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) { pickFloor(+m[2]); return; }
    const top = el.floors[0].floor;
    if (e.code === 'ArrowUp' || e.code === 'ArrowRight') ui.set({ elevator: { ...el, sel: Math.min(top, el.sel + 1) } });
    else if (e.code === 'ArrowDown' || e.code === 'ArrowLeft') ui.set({ elevator: { ...el, sel: Math.max(1, el.sel - 1) } });
    else if (e.code === 'Enter' || e.code === 'KeyE') pickFloor(el.sel);
    else if (e.code === 'Escape') { sfx.click(); closeElevator(); }
  }
  function openShopPanel(kind, options = {}) {
    const marketKind = Object.keys(MARKET_SHOPS).find((key) => MARKET_SHOPS[key].shop === kind);
    if (marketKind && !canTradeHere(mode, interior?.kind, marketKind)) return;
    sfx.open(); keys.clear(); ui.set({ shop: { kind, ...options } });
    if (marketKind && save.authenticated) market.refresh(api.me(), (key) => canTradeHere(mode, interior?.kind, key));
  }
  // 🐟 생선 팔기: 노량진 수산시장 매입상(실내) · 카지노섬 생선 판매 카트(바깥) 모두 같은 판매 창 (FishMarket.jsx · 서버 FishingMarketService)
  function openFishBuyer(spot) {
    sfx.click();
    if (!save.member || !save.authenticated) { toast('로그인한 주민의 생선만 판매할 수 있어요'); return; }
    openShopPanel('fishmarket', spot?.title ? { title: spot.title } : {});
  }
  function closeShop() { closeTryRoom(); closeDecorRoom(true); ui.set({ shop: null }); showLook(); marketAppearance.render(); }

  // 🏠 가구점 '내 집에 놓아 보기' (옷가게 피팅룸처럼): 가게 대신 내 집을 본뜬 방을 위에서 보여 줌 — 저장하지 않음 (furnitureTryRoom.js)
  //  회원 집(부동산 공간)이 있으면 고른 집의 배치 · 크기 · 벽지 · 바닥을 서버에서 받고, 없으면 예전 내 집 배치
  let tryRoom = null, tryRoomHomes = [], tryRoomLoading = 0;
  const syncTryRoom = (extra = {}) => ui.set({ tryRoom: tryRoom ? { ...tryRoom.summary(), homes: tryRoomHomes, ...extra } : null });
  async function openTryRoom(spaceId = null) {
    if (mode !== 'interior' || interior?.kind !== 'furniture') return { ok: false, message: '가구점 안에서만 놓아 볼 수 있어요' };
    const ticket = ++tryRoomLoading;
    ui.set({ tryRoom: { loading: true, homes: tryRoomHomes } });
    let home, picked = spaceId;
    try {
      const mine = save.member && save.authenticated ? await housing.api.mine() : { items: [] };
      tryRoomHomes = (mine.items || []).filter(isDecoratableHome).map((m) => ({ spaceId: m.spaceId, name: m.name })); // 홈데코와 같은 집만 (텃밭 · 짓는 중 · 파는 중 빼고)
      const pick = tryRoomHomes.find((h) => h.spaceId === spaceId) || tryRoomHomes[0];
      picked = pick?.spaceId || null;
      if (pick) {
        const r = await housing.api.placements(pick.spaceId);
        home = { spaceId: pick.spaceId, name: r.name || pick.name, layoutVersion: r.layoutVersion, items: r.items || [], allowance: r.furnitureAllowance || {},
          homeLevel: r.homeLevel, wallpaper: r.wallpaper, floor: r.floor, exteriorStyle: r.exteriorStyle,
          wallpaperPattern: r.wallpaperPattern, floorPattern: r.floorPattern, door: r.door, stairs: r.stairs, window: r.window };
      } else {
        home = { spaceId: null, name: '내 집', items: S.house || [], homeLevel: 1,
          allowance: Object.fromEntries(itemsOf('furniture').map((it) => [it.id, save.owned(it.id)])) };
      }
      if (ticket !== tryRoomLoading || mode !== 'interior' || !ui.get().shop) return { ok: false };
      tryRoom?.dispose(); tryRoom = null;
      tryRoom = new FurnitureTryRoom(S.look, home);
    } catch (error) { // 못 불러오거나 방을 못 지으면: 오류 + 다른 집 고르기 (계속 '불러오는 중' 으로 멈추지 않게)
      if (ticket === tryRoomLoading) {
        tryRoom?.dispose(); tryRoom = null;
        ui.set({ tryRoom: { error: error?.message || '내 집 정보를 불러오지 못했어요', homes: tryRoomHomes, spaceId: picked } });
      }
      return { ok: false };
    }
    tryRoom.resize(innerWidth / innerHeight);
    const panel = document.getElementById('shopPanel')?.getBoundingClientRect();
    tryRoom.aim(panel && panel.width < innerWidth * 0.8 ? panel.right / innerWidth : 0); // 왼쪽 판에 가리지 않게 (판이 화면을 거의 덮는 폰은 그대로)
    keys.clear();
    syncTryRoom();
    return { ok: true };
  }
  function closeTryRoom() {
    tryRoomLoading++;
    if (!tryRoom && !ui.get().tryRoom) return;
    tryRoom?.dispose(); tryRoom = null;
    ui.set({ tryRoom: null });
  }
  // 🎨 논현 홈데코 '내 방 미리보기' (가구점 놓아 보기처럼): 가게 대신 고른 집을 본뜬 방 — 고른 벽지 · 바닥 · 문 · 계단을 칠해 봄 · 저장하지 않음 (decorTryRoom.js)
  //  view: { spaceId, look, part } (HomeDecorShop 이 고를 때마다) · null 이면 닫음 (외관 탭) · 집 배치는 가게 판이 열린 동안 한 번만 불러옴
  let decorRoom = null, decorRoomWant = null;
  const decorHomes = new Map(); // spaceId → 배치 응답 (Promise)
  async function showDecorRoom(view) {
    decorRoomWant = view;
    if (!view) { closeDecorRoom(); return { ok: true }; }
    if (mode !== 'interior' || interior?.kind !== 'homedecor') return { ok: false };
    if (decorRoom?.home.spaceId === view.spaceId) { decorRoom.show(view.look, view.part); return { ok: true }; }
    if (!decorHomes.has(view.spaceId)) decorHomes.set(view.spaceId, housing.api.placements(view.spaceId).then((r) => ({ spaceId: view.spaceId,
      name: r.name, items: r.items || [], homeLevel: r.homeLevel, exteriorStyle: r.exteriorStyle })));
    let home;
    try { home = await decorHomes.get(view.spaceId); }
    catch (error) { decorHomes.delete(view.spaceId); return { ok: false, message: error?.message || '내 집을 불러오지 못했어요' }; }
    const want = decorRoomWant;
    if (!want || want.spaceId !== home.spaceId || mode !== 'interior' || interior?.kind !== 'homedecor' || !ui.get().shop) return { ok: false };
    if (decorRoom?.home.spaceId === want.spaceId) { decorRoom.show(want.look, want.part); return { ok: true }; } // 먼저 온 쪽이 이미 지음
    decorRoom?.dispose();
    decorRoom = new DecorTryRoom(S.look, home, want.look, want.part);
    decorRoom.resize(innerWidth / innerHeight);
    decorRoom.aim(shopInset());
    return { ok: true };
  }
  function closeDecorRoom(forget = false) {
    decorRoomWant = null;
    if (forget) decorHomes.clear();
    decorRoom?.dispose(); decorRoom = null;
  }
  // 상점 판이 가린 화면 몫: 넓은 화면은 왼쪽 · 폰(판이 아래로 내려감)은 아래
  function shopInset() {
    const r = document.getElementById('shopPanel')?.getBoundingClientRect();
    if (!r) return { left: 0, bottom: 0 };
    if (r.width < innerWidth * 0.8) return { left: r.right / innerWidth, bottom: 0 };
    return { left: 0, bottom: Math.max(0, innerHeight - r.top) / innerHeight };
  }
  // 놓아 보기 키: R 돌리기 · T 선반 단 · E/Enter 놓기 · Esc 놓는 중 그만 · Delete 방에서 빼기 (WASD 는 keys 로 update 가 받음)
  function tryRoomKey(e) {
    if (!tryRoom?.placing || e.repeat) return false;
    if (e.code === 'KeyR') { tryRoom.rotate(); sfx.click(); }
    else if (e.code === 'KeyT' && tryRoom.placing.it.tabletop) shelfToast(tryRoom.shelf());
    else if (['KeyE', 'Enter'].includes(e.code)) {
      e.preventDefault();
      void tryRoom.confirm().then((err) => { if (err) { sfx.miss(); toast(err); } else sfx.step(); syncTryRoom(); });
      return true;
    } else if (e.code === 'Escape') tryRoom.cancel();
    else if (e.code === 'Delete' || e.code === 'Backspace') tryRoom.discard();
    else return false;
    syncTryRoom();
    return true;
  }
  // 회원 집 가구 배치 판이 열린 동안 놓는 가구 키: R 돌리기 · T 선반 단 · E/Enter 그 자리에 놓기 · Esc 그만 · Delete 방에서 빼기
  function homeEditKey(e) {
    if (ui.get().shop?.kind !== 'homeEdit' || !interior?.draft || !interior.placing || e.repeat || interior.placementSaving) return false;
    if (e.code === 'KeyR') { interior.rotatePlacing(); sfx.click(); }
    else if (e.code === 'KeyT' && interior.placing.it.tabletop) shelfToast(interior.shelfPlacing());
    else if (['KeyE', 'Enter'].includes(e.code)) { e.preventDefault(); void placeHere(); }
    else if (e.code === 'Escape') { interior.cancelPlacing(); ui.set({ placing: null }); }
    else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); removeHomePlacing(); }
    else return false;
    return true;
  }
  // 판(#shopPanel)의 단추에 포커스가 남은 채 누른 방 키 (WASD · 방향키 · R · T · Delete): 단추 대신 게임 화면으로 돌려 받음
  //  E · Enter · Space 는 단추 누르기로 남겨 둠
  function homePanelKey(e) {
    if (ui.get().shop?.kind !== 'homeEdit' || !interior?.draft || e.ctrlKey || e.altKey || e.metaKey) return false;
    if (!/^(BUTTON|SUMMARY)$/.test(e.target?.tagName) || !e.target.closest?.('#shopPanel')) return false;
    if (!MOVE_KEYS.includes(e.code) && !['KeyR', 'KeyT', 'Delete', 'Backspace'].includes(e.code)) return false;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    return true;
  }
  // 같은 방 다른 주민이 앉은 좌석 높이: (x, z) 에서 0.5 안에 있는 가장 가까운 내 집 좌석 (없으면 null → 기본 높이)
  function nearestSeatH(x, z) {
    let best = null, bd = 0.5;
    for (const s of interior?.kind === 'home' && interior.furn ? interior.seatSpots() : []) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s.seatH; } }
    return best;
  }
  let insideNearest = null;
  function interactInside() {
    if (dialog) return;
    if (interior.placing) { placeHere(); return; }
    const n = insideNearest;
    if (!n) return;
    if (n.kind === 'exit' && residence?.unit && residenceType(residence.b).floors > 1) void leaveUnitToCorridor(); // 세대 → 그 층 복도
    else if (n.kind === 'exit') { sfx.open(); leaveShop(residence || farmTower ? () => { residence = null; farmTower = null; } : undefined); }
    else if (n.kind === 'study') {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인하면 학습을 시작할 수 있어요.'); return; }
      sfx.click(); keys.clear(); interior.sitStudy?.(n);
      ui.set({ phone: { app: 'learning', onsite: true }, bag: null, questLog: null, npcBook: null });
    }
    else if (n.kind === 'leaveStudy') { // 같은 방 다른 주민이 선 자리는 피해서 일어섬
      sfx.click();
      interior.standStudy?.([...others.list.values()].filter((r) => r.av.root.visible).map((r) => [r.av.root.position.x, r.av.root.position.z]));
    }
    else if (n.kind === 'casino-sofa') {
      sfx.click(); keys.clear();
      interior.sitSofa?.(n, [...others.list.values()].filter((r) => r.av.root.visible).map((r) => [r.av.root.position.x, r.av.root.position.z]));
    }
    else if (n.kind === 'leaveCasinoSofa') {
      sfx.click(); keys.clear();
      interior.standSofa?.([...others.list.values()].filter((r) => r.av.root.visible).map((r) => [r.av.root.position.x, r.av.root.position.z]));
    }
    else if (n.kind === 'farmPlot') { farm.interact(n); }
    else if (n.kind === 'elevator') openElevator();
    else if (n.kind === 'unitDoor') { sfx.open(); enterResidenceUnit(n.unit); }
    else if (n.kind === 'slot') { sfx.open(); api.openCasino(); }
    else if (n.kind === 'casino-lounge') { sfx.open(); api.openCasinoLounge(); }
    else if (n.kind === 'roulette') { sfx.open(); api.openRoulette(); }
    else if (n.kind === 'roulette-seat') { sfx.open(); void api.sitRoulette(n.seatNo); }
    else if (n.kind === 'poker') { sfx.open(); api.openPoker(); }
    else if (n.kind === 'blackjack') { sfx.open(); api.openBlackjack(); }
    else if (n.kind === 'casino-cashier') {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인하면 칩을 환전할 수 있어요.'); return; }
      openShopPanel('casinochips');
    }
    else if (n.kind === 'dialog') { sfx.click(); openDialog(n); }
    else if (n.kind === 'fish-buyer') openFishBuyer(n);
    else if (n.kind === 'keeper') {
      sfx.click();
      openDialog({
        ...n,
        after: async () => {
          if (interior.info.panel === 'cardealer') openGarage('draw', 'showroom');
          else openShopPanel(interior.info.panel);
        },
      });
    }
    else if (n.kind === 'closet') {
      if (!interior.canEdit) { toast('다른 사람 집 옷장은 열 수 없어요'); return; }
      openShopPanel('wardrobe');
    }
    else if (n.kind === 'aquarium') { // 집 수족관: 주인은 넣기 · 꺼내기, 방문자는 구경
      sfx.click(); keys.clear();
      const spaceId = interior.homeInfo?.spaceId;
      if (!spaceId) { toast('이 집에서는 수족관을 열 수 없어요'); return; }
      ui.set({ aquarium: { spaceId, canEdit: !!interior.canEdit } });
    }
    else if (n.kind === 'stairs') goHomeFloor(n.to);
    else if (n.kind === 'seat') { sfx.click(); keys.clear(); interior.sitSeat(n.seat); } // 내 집 소파 · 의자 · 벤치
    else if (n.kind === 'leaveSeat') { // 같은 방 다른 주민이 선 자리는 피해서 일어섬
      sfx.click();
      interior.standSeat([...others.list.values()].filter((r) => r.av.root.visible).map((r) => [r.av.root.position.x, r.av.root.position.z]));
    }
    else if (n.kind === 'furn') { sfx.click(); interior.pickUp(n.f); ui.set({ placing: { name: n.f.it.name, from: true, tabletop: !!n.f.it.tabletop } }); }
  }
  async function placeHere() {
    if (await interior.confirmPlacing()) { sfx.step(); ui.set({ placing: null }); toast('가구를 놓았어요'); }
    else {
      if (!interior.placing) ui.set({ placing: null });
      if (interior.lastPlacementError) toast(interior.lastPlacementError);
    }
  }
  function startPlacing(itemId) {
    if (!interior || interior.kind !== 'home') return;
    if (housing.active && !housing.canEdit) { toast('친구 집은 구경만 할 수 있어요'); return; }
    if (interior.saving) { toast('저장 중이에요. 잠시 기다려 주세요.'); return; }
    const it = ITEMS[itemId];
    const have = housing.active ? housing.allowance(itemId) : save.owned(itemId);
    if (have - interior.placedCount(itemId) <= 0) { toast(housing.active ? '이 집에서 놓을 수 있는 개수를 다 놓았어요' : '놓을 수 있는 가구가 없어요. 가구점에서 사 오세요'); return; }
    ui.set({ shop: null });
    if (!interior.startPlacing(itemId)) { toast('이 가구를 놓을 빈자리가 없어요'); return; }
    ui.set({ placing: { name: it.name, tabletop: !!it.tabletop } });
  }
  // T: 선반장처럼 단이 여럿인 받침 위 소품을 다음 단으로 (r = interior.shelfPlacing · tryRoom.shelf)
  function shelfToast(r) {
    if (r) { sfx.click(); toast(`${r.shelves}단 중 ${r.shelf + 1}단에 올려요`); }
    else { sfx.miss(); toast('단이 여럿인 선반장 위에서만 단을 바꿀 수 있어요'); }
  }
  // ---------- 회원 집 가구 배치 (가구점 놓아 보기처럼) ----------
  //  가구를 고르면 판을 닫지 않고 방에 바로 띄움 · 바닥 클릭 / WASD 로 옮김 · E 없이 다른 가구를 고르면 지금 가구는 그 자리에 놓임
  //  놓을 때마다 저장하지 않고 (interior.draft) 배치 확정 · 배치 완료 · 나가기 때 한 번에 저장
  const plainLayout = (items) => items.map(({ itemId, x, z, rot, floor, shelf }) => ({ itemId, x, z, rot: rot || 0, ...(floor ? { floor } : {}), ...(shelf ? { shelf } : {}) }));
  const homeDraftChanged = (room = interior) => !!room?.draft && (!!room.placing || JSON.stringify(plainLayout(room.layout)) !== JSON.stringify(room.draftBase || []));
  // 놓는 중인 가구를 지금 자리에 놓음 (E 와 같음) → 못 놓는 자리면 그 이유 · 놓는 중이 없으면 null
  async function settleHomePlacing(room = interior) {
    if (!room?.placing) return null;
    if (await room.confirmPlacing()) { if (interior === room) ui.set({ placing: null }); return null; }
    return room.lastPlacementError || '여기에는 놓을 수 없어요';
  }
  function startHomeDraft(room) {
    if (!room || room.draft || !housing.active) return;
    room.draft = true; room.draftBase = plainLayout(room.layout);
  }
  async function placeHomeItem(itemId) {
    const room = interior;
    if (!room?.draft || room.placementSaving) return { ok: false };
    const err = await settleHomePlacing(room);
    if (err) { sfx.miss(); toast(err); return { ok: false, message: err }; }
    if (interior !== room) return { ok: false };
    const it = ITEMS[itemId];
    if (!it || housing.allowance(itemId) - room.placedCount(itemId) <= 0) { sfx.miss(); toast('이 집에서 놓을 수 있는 개수를 다 놓았어요'); return { ok: false }; }
    if (!room.startPlacing(itemId)) { sfx.miss(); toast('이 가구를 놓을 빈자리가 없어요'); return { ok: false }; }
    sfx.click();
    ui.set({ placing: { name: it.name, itemId, tabletop: !!it.tabletop } });
    canvas.focus({ preventScroll: true }); // 카드 단추에 포커스가 남으면 R · Delete 가 방으로 오지 않음
    return { ok: true };
  }
  // 꾸미기 화면 클릭: 놓인 가구 → 지금 가구는 그 자리에 두고 그 가구를 집음 · 바닥 → 놓는 중인 가구를 그리로
  //  (탁자 위 소품을 놓는 중이면 탁자를 집지 않고 소품을 그 위로 옮김)
  async function homeEditClick(nx, ny) {
    const room = interior;
    if (room.placementSaving) return;
    const hit = room.placing?.it.tabletop ? null : room.pickFurnitureAt(nx, ny, true);
    if (hit) {
      const err = await settleHomePlacing(room);
      if (err) { sfx.miss(); toast(err); return; }
      if (interior !== room || !room.layout.includes(hit.h)) return;
      sfx.click(); room.pickUp(hit);
      ui.set({ placing: { name: hit.it.name, itemId: hit.it.id, from: true, tabletop: !!hit.it.tabletop } });
      return;
    }
    if (room.movePlacingTo(nx, ny)) sfx.click();
  }
  // 집어 든 (또는 새로 띄운) 가구를 방에서 뺌 = 회수 (가구점 놓아 보기의 Delete 처럼 · 배치 확정 때 저장)
  function removeHomePlacing() {
    const room = interior;
    if (!room?.draft || !room.placing || room.placementSaving) return false;
    const name = room.placing.it.name;
    room.discardPlacing();
    ui.set({ placing: null });
    sfx.click(); toast(`${name}을(를) 뺐어요. 배치 확정을 누르면 저장돼요.`);
    return true;
  }
  function resetHomeDraft() {
    const room = interior;
    if (!room?.draft || room.placementSaving) return;
    room.setLayout(room.draftBase || []);
    ui.set({ placing: null });
  }
  function endHomeEdit(room) {
    room.cancelPlacing(); room.draft = false; room.draftBase = null; room.aimEdit(0); room.setEditMode(false);
    keys.clear(); ui.set({ propertyEditing: false, placing: null, shop: null });
    canvas.focus({ preventScroll: true });
  }
  // 배치 확정: 놓는 중인 가구까지 지금 자리에 놓고 집 배치를 한 번에 서버에 저장 (finish: 꾸미기를 마침)
  async function commitHomeEdit({ finish = true } = {}) {
    const room = interior;
    if (!room?.draft) return { ok: true };
    if (room.placementSaving) return { ok: false, message: '저장 중이에요. 잠시 기다려 주세요.' };
    const err = await settleHomePlacing(room);
    if (err) { sfx.miss(); toast(err); return { ok: false, message: err }; }
    if (homeDraftChanged(room)) {
      room.placementSaving = true;
      let r;
      try { r = await housing.saveChecked(room.layout); }
      catch (error) { r = { ok: false, message: error?.message }; }
      finally { room.placementSaving = false; }
      if (!r?.ok) {
        if (r?.items) room.draftBase = plainLayout(r.items); // 놓아 둔 배치는 그대로 (고쳐서 다시 확정) · 처음으로 = 지금 서버 배치
        sfx.miss(); toast(r?.message || '배치를 저장하지 못했어요');
        if (interior === room) ui.set({ placing: null });
        return { ok: false, message: r?.message };
      }
      room.draftBase = plainLayout(room.layout);
      sfx.coin(); toast('가구 배치를 확정했어요!');
    }
    if (finish && interior === room) endHomeEdit(room);
    return { ok: true };
  }

  // ---------- 지하철 2호선 ----------
  function travelMinutes(a, b) {
    const order = STATIONS.map((s) => s.id), N = order.length, i = order.indexOf(a.id), j = order.indexOf(b.id);
    return 10 + Math.min((i - j + N) % N, (j - i + N) % N) * 10;
  }
  function openSubway(from) {
    keys.clear();
    const here = STATIONS.find((s) => s.id === from);
    let n = 0;
    const stops = world.stations.map((s) => {
      const cur = s.id === from, [left, top] = s.menu; // 역 이동 창 그림 자리 (src/data/tramStops.js)
      return { id: s.id, name: s.name, near: s.near, left, top, here: cur, key: cur ? null : ++n, minutes: cur ? 0 : travelMinutes(here, s), secs: cur || !world.railway ? 0 : world.railway.rideSeconds(here.id, s.id) };
    });
    subway = { from };
    ui.set({ subway: { here: here.name, stops } });
  }
  function closeSubway() { subway = null; ui.set({ subway: null }); }
  // 초록 순환열차: 실제로 선로를 따라 타고 감 (원래 동글서울 열차처럼)
  let trainRide = null;
  // 💌 순환열차 편지가 열려 있을 때만 서버에 내린 역을 알림 (끝나면 보상 팝업)
  const reportSubwayRide = (from, to) => {
    if (from && to && letterQuest.get().letters.some((l) => l.code === 'SUBWAY_RIDE' && !l.done)) void letterQuest.subwayRide(from.id, to.id);
  };
  function rideTo(id) {
    if (!subway) return;
    const from = world.stations.find((s) => s.id === subway.from), to = world.stations.find((s) => s.id === id);
    closeSubway(); sfx.click();
    if (world.railway) {
      keys.clear(); airborne = false; vy = 0;
      trainRide = { from, to };
      world.railway.startRide(from.id, to.id, player.position);
      ui.set({ ride: { to: to.name, wait: Math.ceil(world.railway.nextArrival(from.id)) } });
      toast(`승강장에서 열차를 기다려요. 열차가 서면 저절로 타고 ${to.name}역에서 내려요`);
      return;
    }
    transition(() => {
      ui.set({ travel: { kind: 'subway', title: `${from.name} → ${to.name}`, sub: `이번 역은 ${to.name}, ${to.name}역입니다` } });
      player.position.set(to.exit[0], world.groundY(to.exit[0], to.exit[1]), to.exit[1]);
      net.warp('subway'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
      yaw = 0; player.rotation.y = 0;
      gameMinutes = (gameMinutes + travelMinutes(from, to)) % (24 * 60);
      snapCamera();
      let beeps = 0; const tick = setInterval(() => { sfx.tick(); if (++beeps >= 3) clearInterval(tick); }, 420);
      setTimeout(() => transition(() => { ui.set({ travel: null }); sfx.open(); toast(`${to.name}역에 도착했어요!`); reportSubwayRide(from, to); }), 1700);
    });
  }

  // ---------- 택시 ----------
  function renderCab() {
    const norm = (s) => s.replace(/\s/g, '').toLowerCase();
    const q = norm(cab.query), p = player.position;
    cab.list = cab.all
      .filter((d) => !q || norm(d.name).includes(q) || d.cat.includes(q))
      .map((d) => { const dist = d.unplaced?Infinity:Math.hypot(d.x - p.x, d.z - p.z),fare=d.free?0:cabFare(dist); return { ...d, dist, fare, secs: Math.round(dist / (WALK_SPEED * ACTOR)), near: !d.unplaced&&dist < 6, poor: fare > S.coins }; })
      .sort((a, b) => Number(!!b.free)-Number(!!a.free) || a.dist - b.dist);
    cab.sel = Math.min(cab.sel, Math.max(0, cab.list.length - 1));
    ui.set({ cab: { query: cab.query, list: cab.list, sel: cab.sel, propertyError:cab.propertyError } });
  }
  function enterCar() {
    hipOf(avatar, true);
    seated = null; standSlide = null;
    car.enter(); airborne = false; vy = 0;
    ride.setDriving(true);
    const seat = car.update(0, 0, new Set());
    player.position.set(seat.x, seat.y, seat.z); yaw = seat.heading;
    ui.set({ driving: true, speed: 0 });
    canvas.focus({ preventScroll: true }); sfx.open();
    if (myVehicleAssetId) trackDriveStarted(myVehicleAssetId);
    tutorial.near('car');
    // 차량 승하차 단위 테스트는 대화 모듈을 만들지 않으므로, 실제 섬 엔진에서만 동행 탑승을 연결한다.
    if(typeof agentConversation !== 'undefined') bringScriptedCompanionIntoCar();
    toast('W 가속 · S 브레이크 · A/D 핸들 · Shift 부스터 · V / E 내리기');
    // 걷기 안내 중에 차에 타면 같은 목적지로 차 길을 다시 찾는다 (1101 #14)
    const walking = walkGuide.current?.place;
    if (walking && navigation && !navigation.automatic) {
      walkGuide.stop(); navigation = null; ui.set({ navigation: null });
      if (startCarNavigation(walking).ok) toast(`차에 탔어요. ${walking.name}까지 차 길로 다시 안내해요`);
    }
  }
  function leaveCar() {
    const s = car.exitSpot();
    if (!s) { toast('여기서는 내릴 자리가 없어요. 조금 넓은 곳에서 내려 주세요'); return; }
    const floorY = car.levelAt()(s[0], s[1]);
    car.leave(); car.dismiss();
    ride.setDriving(false);
    player.position.set(s[0], floorY, s[1]);
    airborne = false; vy = 0;
    ui.set({ driving: false, speed: 0, prompt: null });
    net.forcePose();
    canvas.focus({ preventScroll: true }); sfx.open();
    // 차로 못 가는 목적지: 도로 끝에서 내리면 걸어서 이어 안내 (1101 #14)
    if (walkAfterCar) { const place = walkAfterCar; walkAfterCar = null; if (startNavigationTo(place).ok) { toast(`내려서 ${place.name}까지 걸어서 안내해요`); return; } }
    toast('차에서 내렸어요. V 로 제자리에서 다시 탈 수 있어요');
  }
  // 🚗 V · 폰 내 차: 현재 위치에서 바로 승하차
  function callCar() {
    if (mode !== 'world' || dialog || tour || trainRide || seaFishing.active) return;
    if (taxi.riding) { toast('수상택시에서 내린 다음 내 차를 탈 수 있어요'); return; }
    if (car.driving) { leaveCar(); return; }
    if (ride.riding) { toast('친구 차에서 내린 다음 내 차를 탈 수 있어요'); return; }
    // 기본 차는 없다: 매장에서 산 차(서버 차) · 저장한 그린 탈것 · 면허 시험 연습차만 부를 수 있다
    if (!canCallCar({ ownCarId, drawnRide: !!drawnRide, licenseRental: licenseRentalCar.active })) { sfx.miss(); toast(NO_CAR_MESSAGE); return; }
    if (car.call(player.position.x, player.position.z, yaw, player.position.y)) enterCar();
    else { sfx.miss(); toast('여기는 차를 탈 공간이 없어요. 넓은 길에서 타 주세요'); }
  }
  // 서버에 저장해 둔 내 차(그려서 만든 GLB)를 끼운다. 못 가져오면 기본 차로 탄다
  let drawnBase = null;
  let myWorldId = null, myAssetId = null; // 지금 서버에서 고른 내 차 (그린 판 차를 탈 때는 안 씀)
  let myVehicleAssetId = null; // 지금 실제로 끼운 AI 차 (기본 차·그린 판 차면 null) · 베타 분석용
  // 서버가 인정한 내 차 (매장에서 산 차 · F1 보상). 모양을 못 받아도 차는 내 것. 예전 무료 기본 차는 서버가 빼고 준다
  let ownCarId = null;
  let myVehicleDetail = null; // 그 차의 서버 상세 (카트 레이스 외형 snapshot 재료)

  // 🎨 그린 탈것 (그림 → 3D 실루엣): 몸통을 공통 섀시(chassisFor · mountBody)에 얹어 내 차로 쓴다
  //  고른 동안(drawnRide)은 서버 차를 다시 끼워도(equipMyCar) 마지막에 다시 얹는다. 서버 차를 고르면 내려놓음
  //  성능은 physics(차종 프리셋)로만 바뀌고 겉모습과 무관. 저장한 탈것을 소환하면(서버 선택) 다른 주민에게도 이 몸통으로 보인다
  //  (서버가 소환 선택을 보고 알림) · 저장 안 한 탈것은 서버에 몸통이 없어 다른 주민에게 기본 차로 보인다
  let drawnRide = null; // { model, physics, modelCode, savedId, base: { body, tpl, wheels } }
  let localModel = null; // 서버 차가 없을 때(손님 · 아직 안 고름) 이번 판 기본 차에 입힌 모델 { modelCode, physics, bodyClass, grade }
  function mountDrawn() {
    const { model, physics } = drawnRide;
    drawnRide.base ??= { body: car.body, tpl: car.tpl, wheels: car.wheels.map((w) => w.visible) };
    const tpl = chassisFor(model, physics ? { physics } : undefined);
    car.setTemplate(tpl); car.setBody(mountBody(model, tpl));
    showTemplateWheels(car.wheels, tpl.attachment.hideWheels ? 'none' : 'template');   // 앞모습 캐릭터는 바퀴 없이
  }
  function unmountDrawn() {
    const b = drawnRide?.base;
    if (!b) return;
    car.setTemplate(b.tpl); car.setBody(b.body);
    car.wheels.forEach((w, i) => { w.visible = b.wheels[i] ?? true; });
    drawnRide.base = null;
  }
  // 시스템 기본 차(서버 차 없음 · 손님): 이번 판 모델의 차종 차체 + 성능 (없으면 OPEN 기본).
  //  거래소 그림 작품을 입혔으면(drawnBase) 그 겉모습은 그대로 두고 성능만. 차체를 바꿨으면 true
  function useLocalChassis() {
    if (licenseRentalCar.keep()) return true; // 시험 중: 노란 연습차 그대로
    const physics = { ...(localModel?.physics ?? DEFAULT_TEMPLATE.physics) };
    if (drawnBase) { car.setTemplate({ ...car.tpl, physics }); return false; }
    equipChassis(car, { bodyClass: localModel?.bodyClass, grade: localModel?.grade, realModel: localModel?.realModel, color: DEFAULT_BODY_COLOR, physics });
    return true;
  }
  function clearLocalModel() {
    if (!localModel) return;
    localModel = null;
    if (!drawnRide && !myVehicleAssetId) useLocalChassis();
  }
  function dropDrawn() {
    if (!drawnRide) return;
    unmountDrawn();
    if (drawnRide.model) { drawnRide.model.kept = false; disposeModel(drawnRide.model); }
    drawnRide = null;
  }
  // 내 차 다시 끼우기: 끝났을 때 아직 면허 시험 연습차를 빌린 중이면 노란 연습차로 되돌림 (늦게 끝난 끼우기가 덮어쓰지 않게)
  async function equipMyCar(announce = false) {
    try { return await equipMyCarNow(announce); }
    finally { licenseRentalCar.keep(); }
  }
  async function equipMyCarNow(announce) {
    const owner = save.member && save.authenticated ? save.playerId : null, epoch = sessionVersion();
    const fresh = await market.refresh(owner ? { key: `p${owner}` } : null);
    if (epoch !== sessionVersion() || owner !== (save.member && save.authenticated ? save.playerId : null)) return { applied: false };
    marketAppearance.detach();
    unmountDrawn();
    if (drawnBase) { car.setBody(drawnBase.body); car.wheels.forEach((w, i) => { w.visible = drawnBase.wheels[i] ?? true; }); drawnBase = null; }
    let drawn = prefs.get(CAR_DESIGN);
    if (fresh === true) {
      if (drawn && !market.usable(market.byVersion(drawn))) { prefs.set(CAR_DESIGN, undefined); drawn = null; }
      if (S.look.print && !market.usable(market.byVersion(S.look.print))) {
        await save.wearPrint(undefined, S.look.shirt); rebuildPlayer(); interior?.setLook(S.look); net.lookChanged(S.look);
      }
    }
    if (fresh !== true) drawn = null;
    let r = null;
    if (drawn) {
      if (owner) ownCarId = await findWorld().then((w) => (w ? activeVehicle(w.id) : null)).then((d) => d?.vehicleAssetId ?? null).catch(() => ownCarId);
      try { const base = { body: car.body, wheels: car.wheels.map((w) => w.visible) }; await equipDrawnCar(car, marketApi.previewUrl(drawn), () => epoch === sessionVersion() && owner === save.playerId && prefs.get(CAR_DESIGN) === drawn); drawnBase = base; r = { applied: true, drawn }; }
      catch { /* 그림을 못 받으면 서버에 저장해 둔 차로 */ }
    }
    if (epoch !== sessionVersion() || owner !== (save.member && save.authenticated ? save.playerId : null)) return { applied: false };
    if (!r) {
      r = await equipMyVehicle(car);
      // 서버에 고른 차가 없으면 시스템 기본 차 (이전 계정 차 겉모습 · 성능이 남지 않게)
      if (!r.applied && (r.reason === 'no-world' || r.reason === 'not-chosen') && epoch === sessionVersion()) useLocalChassis();
      if (r.world) myWorldId = r.world.id;
      myAssetId = r.detail?.vehicleAssetId ?? null;
      // 서버가 답했을 때만 (차 있음 · 안 고름) 바꾼다. 네트워크 오류면 이전 값 그대로
      if (r.detail || r.reason === 'not-chosen' || r.reason === 'no-world') ownCarId = owner ? myAssetId : null;
    }
    sharedVehicle = r.drawn ? null : myAssetId;
    net.vehicleChanged(sharedVehicle);
    myVehicleAssetId = r.applied && !r.drawn ? myAssetId : null;
    myVehicleDetail = r.applied && !r.drawn ? r.detail ?? null : null;
    try { await marketAppearance.refresh(save.member && save.authenticated ? save.playerId : null); }
    catch (e) { toast(e.message || '거래소 작품을 복원하지 못했어요. 다시 연결해 주세요.'); }
    // 저장해 둔 그린 탈것을 소환 중이었으면(서버 선택) 다시 들어올 때 되살린다. 못 불러오면 서버 차 · 기본 차 그대로
    if (!drawnRide && owner) {
      try {
        const saved = await activeDrawnVehicle();
        if (saved && epoch === sessionVersion() && owner === (save.member && save.authenticated ? save.playerId : null) && !drawnRide) {
          const { model, recovered } = await loadSavedModel(saved, { symmetric: true });
          if (epoch !== sessionVersion() || drawnRide) { disposeModel(model); }
          else {
            model.kept = true;
            drawnRide = { model, physics: saved.model.physics, modelCode: saved.model.modelCode, savedId: saved.id, base: null };
            if (recovered) toast(recovered === 'fallback' ? '저장된 그린 탈것을 읽지 못해 기본 실루엣으로 불러왔어요' : '그린 탈것을 원본 그림으로 다시 만들었어요');
          }
        }
      } catch { /* 그린 탈것을 못 불러와도 서버 차 · 기본 차로 탄다 */ }
    }
    if (drawnRide) {
      mountDrawn();
      sharedVehicle = null; net.vehicleChanged(null); myVehicleAssetId = null; myVehicleDetail = null;
      return { applied: true, drawnVehicle: true, world: r.world };
    }
    if (r.applied && announce) toast('내 차로 바꿨어요! V 로 바로 타 보세요');
    return r;
  }

  // 그린 탈것을 내 차로 → 차고를 닫고 제자리에서 바로 탄다. 이전 그린 탈것의 GPU 자원은 놓음
  // perf = { modelCode, physics } (상점 목록의 보유 모델). 없으면 기본 성능
  // savedId: 서버에 저장한 그린 탈것이면 소환 선택을 서버에도 남겨 다음 입장 때 되살린다 (회원)
  function rideDrawnVehicle(model, perf = null, savedId = null) {
    const physics = perf?.physics ?? null;
    if (mode !== 'world') { toast('섬 밖에서는 탈 수 없어요. 밖으로 나가서 다시 해 주세요'); return false; }
    if (car.driving || ride.riding) { toast('차에서 내린 다음 바꿀 수 있어요'); return false; }
    if (drawnRide && drawnRide.model !== model) {
      unmountDrawn();
      drawnRide.model.kept = false; disposeModel(drawnRide.model);
    }
    unmountDrawn();
    model.kept = true; // 차고 화면이 닫혀도 몸통 자원을 놓지 않게 (이제 섬의 차가 주인)
    drawnRide = { model, physics, modelCode: perf?.modelCode ?? STARTER_MODEL, savedId, base: null };
    if (save.member && save.authenticated) {
      (savedId ? selectDrawnVehicle(savedId) : clearDrawnSelection()).catch(() => toast('소환한 탈것을 서버에 기억하지 못했어요. 다음 입장 때는 다시 골라 주세요'));
    }
    mountDrawn();
    sharedVehicle = null; net.vehicleChanged(null); myVehicleAssetId = null; myVehicleDetail = null;
    ui.set({ garage: null }); canvas.focus({ preventScroll: true });
    callCar();
    return true;
  }

  // 내 차고. G 키 · 폰 · 자동차 매장 모두 같은 관리 화면을 쓴다.
  // showroom 은 매장 입장 직후 그림판으로 바로 들어가고, 안내는 필요할 때 다시 연다.
  //  from: true(예전 폰 호출) = 'phone'
  function openGarage(tab = 'mine', from = null) {
    if (mode !== 'world' && mode !== 'interior') return;
    if (car.driving || ride.riding) { toast('차에서 내린 다음 열 수 있어요'); return; }
    keys.clear();
    const dealer = from === 'dealer' || from === 'showroom';
    const showroom = from === 'showroom';
    if ((dealer || showroom) && ui.get().shop) closeShop();
    const phone = from === true || from === 'phone';
    ui.set({ garage: phone ? { tab: 'mine', phone: true } : { tab: tab || 'mine', dealer, showroom, directDraw: showroom }, bag: null, questLog: null, npcBook: null });
  }
  // 🚕 택시는 폰 택시 앱 안에서 고름 (T 키도 폰을 열고 택시 앱으로)
  function openCab() { api.openPhone('cab'); }
  // 택시 목적지 목록 준비 → 못 부르는 상황이면 안내하고 false
  function startCab() {
    if (cab) return true;
    if (mode === 'interior') { toast('밖으로 나가면 택시를 부를 수 있어요'); return false; }
    if (subway || tour || mode !== 'world') return false;
    if (taxi.riding) { toast('수상택시에서 내린 다음 택시를 부를 수 있어요'); return false; }
    if (car.driving || ride.riding) { toast('차에서 내린 다음 택시를 부를 수 있어요'); return false; }
    cab = { all: cabPlaces(world).filter(d=>!d.parcelCode), list: [], sel: 0, query: '' };
    if(save.member&&save.authenticated) {
      const opened=cab,session=propertySession();
      housing.load().then(fresh=>{if(cab===opened&&isCurrentPropertySession(session)){
        cab.all=cabPlacesForProperties(world,fresh);renderCab();}})
        .catch(()=>{if(cab===opened){cab.propertyError='내 부동산을 불러오지 못했어요. 택시 앱을 다시 열어 주세요.';renderCab();}});
    }
    renderCab();
    return true;
  }
  // 폰 앱을 떠날 때 그 앱이 쓰던 상태 정리 (택시 목록)
  function leavePhoneApp(next) {
    const app = ui.get().phone?.app;
    if (app === next) return;
    if (app === 'cab') closeCab();
  }
  // 폰 앱에 들어갈 때 준비 (못 들어가면 false)
  function enterPhoneApp(app) {
    if (app === 'cab') return startCab();
    return true;
  }
  function closeCab() { cab = null; ui.set({ cab: null }); }
  async function rideCab(i) {
    const d = cab?.list[i];
    if (!d) return;
    if (d.unplaced) { toast('아직 위치가 등록되지 않은 부동산이에요'); return; }
    if (d.near) { toast('바로 근처예요. 걸어가 봐요!'); return; }
    if (d.fare > S.coins) { sfx.miss(); toast(`냥이 ${d.fare - S.coins}개 모자라요`); return; }
    closeCab(); ui.set({ phone: null }); canvas.focus({ preventScroll: true });
    const paid = await save.rideTaxi(d.name, d.fare, d.parcelId, { x: d.x, z: d.z }, d.placeCode);
    if (!paid.ok) { sfx.miss(); if (paid.message) toast(paid.message); return; }
    sfx.coin();
    const fare = paid.fare ?? d.fare; // 회원은 서버가 정한 요금
    let spot = [d.x, d.z];
    for (let r = 0; r <= 4; r += 0.5) {
      const n = Math.max(1, Math.round(r * 6)); let ok = false;
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, x = d.x + Math.cos(a) * r, z = d.z + Math.sin(a) * r; if (world.canWalk(x, z, 0.4)) { spot = [x, z]; ok = true; break; } }
      if (ok) break;
    }
    transition(() => {
      ui.set({ travel: { kind: 'cab', title: `🚕 ${d.name}(으)로 가는 중…`, sub: d.free?'내 부동산으로 무료 이동해요':`요금 ${fare}냥을 냈어요` } });
      player.position.set(spot[0], world.groundY(spot[0], spot[1]), spot[1]); airborne = false; vy = 0;
      net.warp('taxi'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
      gameMinutes = (gameMinutes + Math.max(10, Math.round(d.dist / TRAVEL_WALK_SPEED / 30) * 10)) % (24 * 60);
      snapCamera();
      setTimeout(() => transition(() => { ui.set({ travel: null }); sfx.open(); toast(`🚕 ${d.name}에 도착했어요! (${d.free?'무료':`-${fare}냥`})`); }), 1500);
    });
  }

  // ---------- 결과 · 랭킹 ----------
  async function showResult({ id, title, score, coins, rows, settlement }) {
    save.persist(); // 낚시 도감 등
    const owner = save.owner;
    const r = settlement ? { ...settlement, best: score, isBest: false } : await save.submit(id, score, coins);
    if (!settlement && save.member && save.authenticated && owner === save.owner && !r.taste) playedGames.mark(id);
    if (settlement && owner === save.owner) { save.setCoins(settlement.coinBalance); void save.refreshCoins(); }
    if (owner !== save.owner) return;
    coins = r.grantedCoins ?? coins;
    if (r.message) toast(r.message);
    const ranking = settlement || r.taste ? null : await save.ranking(id);
    setTimeout(() => {
      if (owner !== save.owner || mode !== 'mini') return;
      rows = companionGames.resultRows(id, score, rows); // 같이 한 주민 결과 한 줄 (보상 · 기록과 별개)
      ui.set({ result: { id, title, rows, score, coins, best: r.best, isBest: r.isBest && score > 0, myRank: r.myRank ?? ranking?.me?.rank ?? null, ranking: ranking?.list ?? null, online: !!ranking, settlement, taste: !!r.taste, tasteMessage: null } });
      if (coins > 0) sfx.coin();
    }, 700);
  }
  function floatText(pos, text, cls, cam2) {
    const v = pos.clone().project(cam2);
    const el = document.createElement('div');
    el.className = `floater ${cls || ''}`;
    el.textContent = text;
    el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    floaters?.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }
  function retry() {
    sfx.click(); ui.set({ result: null });
    mini.start();
  }
  function exitMini() { sfx.click(); backToIsland(); }
  // ✕ 나가기 · Esc: 하는 중이면 보상 없이 그만두고, 이미 끝난 판(결과 창을 기다리는 중 포함)이면 그냥 섬으로
  function quitMini() {
    const action = miniQuitAction({ mode, state: mini?.state, leaving: leavingMini });
    if (!action) return;
    leavingMini = true; sfx.click();
    if (action === 'abandon') { mini.quit(); toast('게임을 그만뒀어요. 이번 판 보상은 없어요'); }
    backToIsland();
  }

  // ---------- 카메라 (원래 동글서울: 뒤 위에서 내려다봄) ----------
  const CAM_DIST = 14 * PERSON;
  //  fp: 1인칭을 켰는지 · look: 1인칭 위아래 · fpT: 3인칭(0)↔1인칭(1) 넘어가는 정도 · push: 휠을 끝까지 당긴 뒤 더 굴린 양
  const cam = { yaw: 0, pitch: 0.55, dist: CAM_DIST, target: new THREE.Vector3(), fp: false, look: FP_LOOK.start, fpT: 0, push: 0 };
  function startSeaFishing(spot) {
    if (!spot || !player || !avatar) return;
    stopNavigation(); keys.clear(); stick = null;
    canvas.focus({ preventScroll: true });
    seaFishingView = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, fp: cam.fp };
    setFirstPerson(false);
    cam.yaw = Math.atan2(-spot.dx, -spot.dz) - 0.45;
    cam.pitch = 0.48;
    cam.dist = 9 * PERSON;
    yaw = Math.atan2(spot.dx, spot.dz);
    seaFishing.start(player, avatar, spot);
    sfx.open();
  }
  function endSeaFishing() {
    if (!seaFishing.active) return;
    fishingSpaceInput.reset(); fishingPointerInput.reset();
    seaFishing.stop(); keys.clear();
    if (seaFishingView) {
      setFirstPerson(seaFishingView.fp);
      Object.assign(cam, { yaw: seaFishingView.yaw, pitch: seaFishingView.pitch, dist: seaFishingView.dist });
      seaFishingView = null;
    }
  }
  // 1인칭은 걸을 때만 (탈것·옷장에선 3인칭으로 비켜 줌)
  const fpOn = () => cam.fp && !homePlacing && !car.driving && !ride.riding && !taxi.riding && !trainRide && !tour && ui.get().shop?.kind !== 'wardrobe';
  const _fpPos = new THREE.Vector3(), _fpLook = new THREE.Vector3(), _fpSwim = new THREE.Vector3();
  function placeCamera(dt = Infinity) {
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    camera.position.set(cam.target.x + Math.sin(cam.yaw) * cp * cam.dist, cam.target.y + sp * cam.dist, cam.target.z + Math.cos(cam.yaw) * cp * cam.dist);
    if (mode === 'world') camera.position.y = Math.max(camera.position.y, world.groundY(camera.position.x, camera.position.z) + 0.6); // 언덕 뒤에서 땅을 뚫지 않게
    _fpLook.set(cam.target.x, cam.target.y + 0.4 * PERSON, cam.target.z);
    const want = fpOn() ? 1 : 0;
    cam.fpT += (want - cam.fpT) * (1 - Math.exp(-dt * 9));
    if (Math.abs(want - cam.fpT) < 0.01) cam.fpT = want;
    if (cam.fpT > 0) {
      const k = cam.fpT * cam.fpT * (3 - 2 * cam.fpT), e = fpEye(player.position, cam.yaw, cam.look, PERSON);
      const sw = avatar.swimW || 0;
      if (sw > 0.001 && seated?.swim) { // 헤엄: 몸이 엎드리고 헤엄치는 쪽으로 돌아 머리가 이리저리 감 → 눈은 헤엄치는 자리 가운데 물 위에 고정 (몸은 1인칭이면 숨김 · 보는 방향은 그대로)
        const p = _fpSwim.set(seated.x, seated.swim.surfaceY + SWIM_EYE * PERSON, seated.z), dx = (p.x - e.x) * sw, dy = (p.y - e.y) * sw, dz = (p.z - e.z) * sw;
        e.x += dx; e.y += dy; e.z += dz; e.lx += dx; e.ly += dy; e.lz += dz;
      }
      camera.position.lerp(_fpPos.set(e.x, e.y, e.z), k);
      _fpLook.lerp(_fpPos.set(e.lx, e.ly, e.lz), k);
    }
    camera.lookAt(_fpLook);
    const near = cam.fpT > 0.5 ? 0.03 : 0.1; // 눈앞 담장·나무가 잘리지 않게
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    if (mode === 'world' && !tour) U.uCurve.value = WORLD_CURVE * (1 - (1 - FP_CURVE) * cam.fpT);
  }
  function setFirstPerson(on) {
    on = on && !fpBlocked(); // 1인칭 막기 (휠 · F · 버튼 · 낚시 끝나고 되돌리기 모두 여기를 지남)
    cam.fp = on; cam.push = 0;
    if (on) { cam.look = FP_LOOK.start; cam.dist = 7 * PERSON; }
    ui.set({ firstPerson: on });
  }
  function toggleFirstPerson() {
    if (fpBlocked() && (mode === 'world' || (mode === 'interior' && interior?.view))) { toast(i18n.t('fpBlockedToast')); return; }
    if (mode === 'interior' && interior?.view) {
      interior.view.setFirstPerson(!interior.view.fp); ui.set({ firstPerson: interior.view.fp, roomView: { overview: false }, marketCamera: interior.marketMode?.() ?? null });
      toast(interior.view.fp ? (coarsePointer() ? '1인칭 시점 · 👁️ 버튼으로 돌아가요' : '1인칭 시점 · F 나 휠로 돌아가요') : '3인칭 시점');
      return;
    }
    if (mode !== 'world') return;
    if (!cam.fp && (car.driving || ride.riding || taxi.riding || trainRide)) { toast('걸을 때만 1인칭으로 볼 수 있어요'); return; }
    setFirstPerson(!cam.fp);
    toast(cam.fp ? '1인칭 시점 · F 나 휠로 돌아가요' : '3인칭 시점');
  }
  // 1인칭 막기를 켜면 (폰 설정 · 로그인으로 불러온 설정) 보고 있던 1인칭을 바로 3인칭으로
  const offFpBlock = prefs.subscribe(() => {
    if (!fpBlocked()) return;
    if (cam.fp) setFirstPerson(false);
    if (interior?.view?.fp) { interior.view.setFirstPerson(false); if (mode === 'interior') ui.set({ firstPerson: false }); }
  });
  // 건물 안 시점 조작 안내: PC 에서 처음 들어갈 때 한 번만, 들어왔다는 안내(0.4초 뒤 · 2.6초)가 끝난 다음에
  //  휴대폰은 조이스틱 위 👁️ · 🏠 버튼이 보여서 따로 안내하지 않음
  let viewTipShown = false;
  function showViewTip() {
    if (viewTipShown || !interior?.view || coarsePointer()) return;
    viewTipShown = true;
    setTimeout(() => { if (mode === 'interior') toast('드래그로 돌리고 휠로 당겨요 · F 1인칭 · C 방 전체 보기'); }, 3000);
  }
  // 건물 안 C: 방 전체 보기 ↔ 따라가기
  function toggleRoomView() {
    const v = interior?.view;
    if (mode !== 'interior' || !v) return;
    v.overview = !v.overview;
    ui.set({ roomView: { overview: v.overview }, marketCamera: interior.marketMode?.() ?? null }); // 노량진 시점 버튼도 같이
    const touch = coarsePointer();
    toast(v.overview ? `방 전체 보기 · ${touch ? '🏠 버튼' : 'C'}로 따라가기` : (touch ? '따라가기 시점 · 화면을 끌어 돌려요' : '따라가기 시점 · 드래그로 돌리고 휠로 당겨요'));
  }
  function snapCamera() { cam.target.set(player.position.x, player.position.y + PERSON, player.position.z); placeCamera(); }
  // 👕 섬 위에서 옷장을 열면 내 주민을 정면에서 크게 (얼굴 탭이면 얼굴로) — 집 안 거울 시점과 같은 계산
  //  옷장 창이 덮지 않는 빈 곳 가운데에 온몸(또는 머리)이 빈 곳의 65% 크기로. 드래그하면 주민 둘레를 돎
  const wardrobeCam = { on: false, pos: new THREE.Vector3(), look: new THREE.Vector3() };
  const _wPos = new THREE.Vector3(), _wLook = new THREE.Vector3();
  function placeWardrobeCamera(dt, zoom) {
    const p = player.position, a = freeArea(), face = zoom === 'face', asp = camera.aspect;
    const size = (face ? 1.2 : 2.1) * PERSON, focusY = (face ? 1.45 : 0.95) * PERSON, fill = 0.65;
    const half = Math.max(size / (fill * a.h), size / (fill * a.w * asp)) / 2; // 화면 절반 높이
    const d = half / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), side = -a.x * half * asp; // 화면 오른쪽 = (cy, 0, -sy)
    _wLook.set(p.x + cy * side, p.y + focusY - a.y * half, p.z - sy * side);
    _wPos.set(_wLook.x + sy * d, _wLook.y + d * 0.12, _wLook.z + cy * d);
    if (!wardrobeCam.on) { wardrobeCam.on = true; wardrobeCam.pos.copy(camera.position); wardrobeCam.look.set(cam.target.x, cam.target.y + 0.4 * PERSON, cam.target.z); }
    const k = 1 - Math.exp(-dt * 6);
    wardrobeCam.pos.lerp(_wPos, k); wardrobeCam.look.lerp(_wLook, k);
    camera.position.copy(wardrobeCam.pos); camera.lookAt(wardrobeCam.look);
  }
  function resetView() { cam.yaw = 0; cam.pitch = 0.55; cam.dist = CAM_DIST; setFirstPerson(false); }

  // ---------- 마지막 위치 ----------
  // 섬 위를 걷는 동안 2초마다 기억 (열차·수상택시·투어·점프 중에는 안 함) · 창을 닫을 때도 한 번
  let posT = 0;
  function rememberPos(dt, now = false) {
    posT -= dt;
    if ((!now && posT > 0) || mode !== 'world' || !player || !S.name || trainRide || taxi.riding || tour || airborne) return;
    posT = 2;
    const p = driverNetworkPose(car, player.position), last = save.lastPosition();
    if (last && Math.abs(last.x - p.x) < 0.05 && Math.abs(last.z - p.z) < 0.05) return;
    save.savePosition(p.x, p.z, yaw);
  }
  addEventListener('pagehide', () => { closeSlotSession(); stopFloorRoulette(); rememberPos(0, true); save.flush(true); }); // 아직 못 보낸 저장도 서버로
  // 이어하기: 마지막 위치에서 시작. 저장된 자리가 섬 밖·물·건물 안이면 광화문광장
  function placeAtLastPos() {
    const p = save.lastPosition();
    const ok = !!p && world.canWalk(p.x, p.z, 0.4);
    const x = ok ? p.x : world.spawn.x, z = ok ? p.z : world.spawn.z;
    player.position.set(x, world.groundY(x, z), z);
    yaw = ok ? p.ry || 0 : 0; player.rotation.y = yaw;
  }

  // 거울 보며 고르는 가게 (성형외과 · 미용실 = 얼굴 / 옷가게 · 피팅룸 · 옷장 = 온몸) → 이때 화면을 끌면 내 캐릭터가 돎
  const mirrorView = () => {
    const shop = ui.get().shop?.kind;
    return shop === 'clinic' || shop === 'salon' ? 'face' : shop === 'wardrobe' ? (ui.get().shop?.zoom === 'face' ? 'face' : 'body') : shop === 'boutique' ? 'body' : null;
  };
  const fishingPointerInput = createFishingPointerInput({
    canvas,
    context: () => ({ active: mode === 'world' && seaFishing.active,
      blocked: !!(ui.get().authExpired || ui.get().exitConfirm || ui.get().chatOpen || firstTutorialBlocksPointer()) }),
    press: () => seaFishing.press('pointer'), release: () => seaFishing.release('pointer'), cancel: () => seaFishing.cancelInput(),
  });
  addEventListener('pointerup', fishingPointerInput.up, true);
  addEventListener('pointercancel', fishingPointerInput.cancel, true);
  addEventListener('blur', fishingPointerInput.cancel);
  canvas.addEventListener('lostpointercapture', fishingPointerInput.cancel);
  const drag = { on: false, x: 0, y: 0, sx: 0, sy: 0, t: 0, spin: false, mt: 0, pointerId: null };
  function cancelCanvasDrag(stopMirror = true) {
    const pointerId = drag.pointerId, wasSpin = drag.spin;
    drag.on = false; drag.spin = false; drag.pointerId = null;
    canvas.classList.remove('grabbing'); makeView.dragging = false;
    if (pointerId != null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    if (stopMirror && wasSpin) interior?.releaseMirror(true);
  }
  const offCasinoPointer = ui.subscribe(() => {
    if (ui.get().casino && (drag.on || drag.pointerId != null)) cancelCanvasDrag();
  });
  const firstTutorialBlocksPointer = () => firstTut?.phase === 'cutscene' || !!firstTut?.confirm;
  const onDown = (e) => {
    if (ui.get().authExpired || ui.get().exitConfirm || ui.get().casino || firstTutorialBlocksPointer()) return;
    if (mode === 'world' && homePlacing?.preparing) return;
    if (mode === 'world' && seaFishing.active && ui.get().chatOpen) { api.closeChat(); return; }
    canvas.focus({ preventScroll: true });
    if (mode === 'interior' && decorRoom) { // 홈데코 내 방 미리보기: 끌면 방 안을 빙 돌아봄
      Object.assign(drag, { on: true, x: e.clientX, y: e.clientY, spin: false, pointerId: e.pointerId });
      try { canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
      canvas.classList.add('grabbing');
      return;
    }
    if (mode === 'interior' && tryRoom) { // 놓아 보기: 바닥 클릭 = 놓는 중인 가구를 그리로 · 놓인 가구 클릭 = 집어 듦
      if (e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      if (tryRoom.click((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2)) { sfx.click(); syncTryRoom(); }
      return;
    }
    if (mode === 'world' && seaFishing.active) { fishingPointerInput.down(e); return; }
    if (mode === 'mini' && e.button === 2 && mini.secondaryDown) { mini.secondaryDown(e); return; }
    if (mode === 'mini' && e.button === 0) { mini.pointerDown(e, innerWidth, innerHeight); return; }
    if (mode === 'make') { Object.assign(drag, { on: true, x: e.clientX, y: e.clientY }); makeView.dragging = true; canvas.classList.add('grabbing'); return; }
    if (mode === 'interior' && interior?.editMode && e.button === 0 && !ui.get().propertyPanel) {
      const rect = canvas.getBoundingClientRect(), nx = (e.clientX - rect.left) / rect.width * 2 - 1, ny = 1 - (e.clientY - rect.top) / rect.height * 2;
      if (interior.draft) { void homeEditClick(nx, ny); return; } // 회원 집: E 없이 바닥 클릭으로 옮기고 다른 가구를 집음
      if (interior.placing) { if (interior.movePlacingTo(nx, ny)) sfx.click(); return; } // 놓는 중: 바닥 클릭 = 그 자리로 옮김
      const selected = interior.pickFurnitureAt(nx, ny);
      if (selected) { sfx.click(); interior.pickUp(selected); ui.set({ placing: { name: selected.it.name, from: true, tabletop: !!selected.it.tabletop } }); }
      return;
    }
    // 거울 보는 중: 상점 판 밖(게임 화면)을 마우스로 끌거나 손가락으로 쓸면 캐릭터를 좌우로 돌림 (판 안 목록 스크롤 · 버튼은 판이 받음)
    const spin = mode === 'interior' && !!interior && !!mirrorView() && e.isPrimary !== false;
    if (!spin && mode !== 'world' && !(mode === 'interior' && interior?.view)) return;
    Object.assign(drag, { on: true, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), spin, mt: performance.now(), pointerId: e.pointerId });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
    canvas.classList.add('grabbing');
    hideHint();
  };
  const onMove = (e) => {
    if (ui.get().authExpired) { cancelCanvasDrag(); return; }
    if (ui.get().casino) { cancelCanvasDrag(); return; }
    if (!drag.on || firstTutorialBlocksPointer()) return;
    if (mode === 'make') { makeView.spin += (e.clientX - drag.x) * 0.012; drag.x = e.clientX; return; }
    if (drag.spin) {
      const now = performance.now();
      interior?.spinMirror(e.clientX - drag.x, (now - drag.mt) / 1000);
      drag.x = e.clientX; drag.y = e.clientY; drag.mt = now;
      return;
    }
    if (mode === 'interior' && decorRoom) decorRoom.drag(e.clientX - drag.x, e.clientY - drag.y);
    else if (mode === 'interior') interior?.view?.drag(e.clientX - drag.x, e.clientY - drag.y);
    else {
      cam.yaw -= (e.clientX - drag.x) * 0.006;
      if (fpOn()) cam.look = fpLook(cam.look, e.clientY - drag.y);
      else cam.pitch = THREE.MathUtils.clamp(cam.pitch + (e.clientY - drag.y) * 0.004, 0.25, 1.15);
    }
    drag.x = e.clientX; drag.y = e.clientY;
  };
  const onUp = (e) => {
    if (ui.get().authExpired) { cancelCanvasDrag(); return; }
    if (firstTutorialBlocksPointer()) { cancelCanvasDrag(); return; }
    if (mode === 'world' && seaFishing.active) { fishingPointerInput.up(e); return; }
    if (!drag.on) return;
    const wasSpin = drag.spin;
    cancelCanvasDrag(false);
    // 멈췄다 뗐으면(마지막으로 움직인 지 0.1초 넘게) 그 자리에서 멈춤 · 휙 밀고 뗐으면 조금 더 돌다 멈춤
    if (wasSpin) { interior?.releaseMirror(performance.now() - drag.mt > 100); return; }
    if (mode === 'world' && e.type === 'pointerup' && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 && performance.now() - drag.t < 500) {
      // 다른 주민을 눌러 따라가기는 없앴다 (시연: 더블클릭은 AI 주민 동행만)
      if (dialog) interact();
    }
  };
  const onCtx = (e) => e.preventDefault();
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('lostpointercapture', cancelCanvasDrag);
  canvas.addEventListener('contextmenu', onCtx);

  // ---------- 따라가기 (adminFollow.js) ----------
  //  follow: { id, name, boat, walk, hopping, hopUntil, walkingInside } · 다른 주민 뒤를 따라감
  //  주민을 눌러 따라가기 시작하는 입력은 없앴다 (시연: 더블클릭은 AI 주민 동행만). 따라가기 진행 · 멈춤 처리는 그대로 둔다.
  //  걸을 때는 길로 (벽 · 물 안 지남) · 그 사람이 건물 · 남의 집에 들어가면 따라 들어가고 나오면 따라 나옴
  //  WASD · Esc · 그 사람이 섬을 떠나거나 미니게임 · 혼자 쓰는 방으로 가면 멈춤
  function stopFollow(msg) {
    if (!follow) return;
    follow = null;
    if (followBoatMesh) followBoatMesh.visible = false;
    if (msg) toast(msg);
  }
  const followStopMsg = (f, why) => why === 'gone' ? `${f.name}님이 섬을 떠나 따라가기를 멈췄어요` : `${f.name}님이 따라갈 수 없는 곳(미니게임 · 혼자 쓰는 방)으로 가서 따라가기를 멈췄어요`;
  // 따라 걷는 길: 나와 그 사람 둘레만 격자로 (섬 전체를 펼치지 않게) · 걷기 · 길찾기와 같은 판정
  const followRoute = (from, to) => {
    const m = 16;
    return routeTo(navigationCanWalk, from, to, { minX: Math.min(from.x, to.x) - m, minZ: Math.min(from.z, to.z) - m,
      width: Math.abs(from.x - to.x) + 2 * m, height: Math.abs(from.z - to.z) + 2 * m, heightAt: walkSurfaceY });
  };
  // 이번 프레임 따라가기 (섬): 내 자리 · 동작을 정함. 멈췄거나 기다리는 중이면 null
  function updateFollow(dt) {
    if (!follow) return null;
    if (mode !== 'world' || car.driving || ride.riding || taxi.riding || seaFishing.active || seated || tour || !canFollow(ui.get().account?.role)) { stopFollow(); return null; }
    if (MOVE_KEYS.some((k) => keys.has(k)) || stick) { stopFollow('따라가기를 멈췄어요'); return null; }
    if (follow.hopping) { if (performance.now() < follow.hopUntil) return null; follow.hopping = false; } // 건물로 들어가는 중
    const r = others.list.get(follow.id), why = followStopReason(r);
    if (why) { stopFollow(followStopMsg(follow, why)); return null; }
    const where = followPlace(r.place);
    if (where.kind === 'wait' || r.far) return null; // 지하철 · 위치가 끊김: 다시 보이면 이어서
    if (where.kind !== 'island') { followInto(where); return null; } // 건물 · 가게 · 남의 집: 나도 들어감
    const q = r.av.root.position, c = r.carNow;
    const driving = !!(c?.d && !r.on);
    const target = { x: q.x, y: q.y, z: q.z, yaw: driving ? c.h : r.av.root.rotation.y, anim: r.anim, place: r.place, driving };
    let s = followStep(player.position, target, dt);
    if (!s.boat && !driving) { // 걸어서: 벽 · 물을 지나지 않고 걸을 수 있는 길로 (뒷자리가 막혔으면 그 사람 가까이까지)
      const back = { x: q.x - Math.sin(target.yaw) * FOLLOW_GAP, z: q.z - Math.cos(target.yaw) * FOLLOW_GAP };
      const open = navigationCanWalk(back.x, back.z);
      const w = followWalk(player.position, open ? back : { x: q.x, z: q.z }, follow.walk,
        { canWalk: navigationCanWalk, route: followRoute, dt, run: r.anim === 'run', near: open ? 0.15 : FOLLOW_GAP });
      s = { ...s, x: w.x, z: w.z, moving: w.moving, run: w.run, yaw: w.moving && w.yaw != null ? w.yaw : target.yaw };
    }
    follow.boat = s.boat;
    player.position.set(s.x, s.boat ? s.y : (world.walkY ? world.walkY(s.x, s.z, s.y) : world.groundY(s.x, s.z)), s.z);
    player.scale.setScalar(s.boat ? ACTOR : PERSON);
    player.visible = true; airborne = false; vy = 0; // 따라가는 동안은 내 점프 · 물리 없이 그 사람 높이로
    if (s.boat) {
      if (!followBoatMesh) { followBoatMesh = makeTaxiBoat(); world.scene.add(followBoatMesh); }
      followBoatMesh.visible = true;
      const bp = remoteBoatPose(s, r.anim === 'fish', r.boatSail); // 다른 주민 화면과 같은 배 자리 (others.js)
      followBoatMesh.position.set(bp.x, bp.y, bp.z);
      followBoatMesh.rotation.set(0, bp.heading, 0);
    } else if (followBoatMesh) followBoatMesh.visible = false;
    return s;
  }
  // 그 사람이 들어간 곳으로 나도 들어감 (섬에서). 들어가는 동안(hopping)은 다시 부르지 않음
  function followInto(where) {
    const f = follow;
    f.hopping = true; f.hopUntil = performance.now() + 8000; f.walk = {};
    if (followBoatMesh) followBoatMesh.visible = false;
    const fail = () => { if (follow === f) stopFollow(`${f.name}님을 따라 들어가지 못해 따라가기를 멈췄어요`); };
    if (where.kind === 'shop') {
      const door = world.interactables.find((it) => it.kind === 'shop' && it.shop === where.shop);
      if (!door) { fail(); return; }
      sfx.open(); enterShop(door); return;
    }
    if (where.kind === 'farmtower') {
      const door = world.interactables.find((it) => it.kind === 'farmTower');
      if (!door) { fail(); return; }
      sfx.open(); hideHint(); shopDoor = door; void enterFarmFloor(where.floor); return;
    }
    if (where.kind === 'residence') {
      const door = world.interactables.find((it) => it.kind === 'residence' && it.code === where.code), b = RESIDENCE_BY_CODE.get(where.code);
      if (!door || !b) { fail(); return; }
      sfx.open(); hideHint(); shopDoor = door; residence = { b, floor: where.floor, unit: null }; enterResidenceFloor(where.floor); return;
    }
    if (where.kind === 'space') { // 회원 집 (남의 집도: 로그인한 주민은 누구나 구경 가능)
      if (!save.member || !save.authenticated) { stopFollow(`${f.name}님이 집에 들어갔어요. 로그인하면 집까지 따라갈 수 있어요`); return; }
      sfx.open(); shopDoor = hereDoor();
      void enterHome(where.spaceId).then((ok) => { if (!ok) fail(); });
      return;
    }
    fail();
  }
  // 이번 프레임 따라가기 (건물 안): 같은 방이면 그 사람 쪽으로 걷고, 다른 층 · 다른 곳으로 가면 따라감
  function updateFollowInside(dt) {
    const f = follow;
    if (!f) return;
    f.walkingInside = false;
    if (MOVE_KEYS.some((k) => keys.has(k)) || stick) { stopFollow('따라가기를 멈췄어요'); return; }
    const r = others.list.get(f.id), why = followStopReason(r);
    if (why) { stopFollow(followStopMsg(f, why)); return; }
    if (r.place === myPlace()) { // 같은 방
      f.hopping = false;
      if (!interior?.player || interior.homeSeat || interior.placing) return;
      const p = interior.player.position, s = followInsideStep(p, r.av.root.position, dt, (x, z) => interior.canWalk(x, z));
      p.x = s.x; p.z = s.z;
      if (s.moving) { interior.yaw = s.yaw; interior.player.rotation.y = s.yaw; f.walkingInside = true; }
      return;
    }
    if (f.hopping) { if (performance.now() < f.hopUntil) return; f.hopping = false; }
    const where = followPlace(r.place);
    if (where.kind === 'wait' || r.far) return;
    f.hopping = true; f.hopUntil = performance.now() + 8000; f.walk = {};
    void followOut(where).catch(() => { if (follow === f) stopFollow(`${f.name}님을 따라가지 못해 따라가기를 멈췄어요`); });
  }
  // 건물 안에서 그 사람이 간 곳으로: 같은 건물 다른 층 · 세대는 바로, 그 밖은 섬으로 나간 뒤 섬에서 이어서
  async function followOut(where) {
    if (where.kind === 'farmtower' && interior?.farmTower) { sfx.open(); await enterFarmFloor(where.floor); return; }
    if (where.kind === 'residence' && residence?.b.code === where.code) {
      if (housing.active) { await housing.exit(); ui.set({ home: null }); }
      residence.unit = null;
      sfx.open(); enterResidenceFloor(where.floor); return;
    }
    if (where.kind === 'space' && residence && !housing.active) { // 주거 건물 복도 → 세대 (남의 집도)
      if (!save.member || !save.authenticated) { stopFollow(`${follow?.name}님이 집에 들어갔어요. 로그인하면 집까지 따라갈 수 있어요`); return; }
      sfx.open();
      if (!(await enterHome(where.spaceId)) && follow) stopFollow(`${follow.name}님을 따라 들어가지 못해 따라가기를 멈췄어요`);
      return;
    }
    sfx.open();
    await leaveShop(residence || farmTower ? () => { residence = null; farmTower = null; } : undefined);
  }

  function jump() { if (airborne) return; airborne = true; vy = 8.2 * PERSON; sfx.jump(); }

  let zoneT = 0;
  function updateTrain(dt, t) {
    const r = world.railway.updateRide(dt);
    player.scale.setScalar(PERSON + (ACTOR - PERSON) * (r.inside || 0)); // 승강장에선 평소 크기 · 열차에 드나들며 지붕 아래 크기(ACTOR)로 바뀜
    player.position.set(r.x, r.y || 0, r.z);
    if (r.yaw !== undefined) yaw = r.yaw;
    if (r.wait !== undefined && ui.get().ride?.wait !== Math.ceil(r.wait)) ui.set({ ride: { to: trainRide.to.name, wait: Math.ceil(r.wait) } });
    if (r.event === 'boarding') { toast('열차가 들어왔어요. 탑승!'); ui.set({ ride: { to: trainRide.to.name } }); }
    if (r.event === 'stop') { const st = world.stations.find((q) => q.id === r.stop); if (st) toast(`이번 역은 ${st.name}역입니다`); }
    if (r.event === 'arrived') {
      sfx.open(); toast(`${trainRide.to.name}역 도착! 띵동~`);
      reportSubwayRide(trainRide.from, trainRide.to);
    }
    // 달리는 동안 카메라는 열차 뒤에서 따라감
    if (r.heading) {
      const want = Math.atan2(-r.heading[0], -r.heading[1]);
      let dy = want - cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      cam.yaw += dy * (1 - Math.exp(-1.6 * dt));
      cam.pitch += (0.8 - cam.pitch) * (1 - Math.exp(-1.6 * dt));
      cam.dist += (16 - cam.dist) * (1 - Math.exp(-1.6 * dt));
    } else if (r.phase === 'alight') cam.pitch += (0.55 - cam.pitch) * (1 - Math.exp(-3 * dt));
    if (r.done) { trainRide = null; ui.set({ ride: null }); cam.dist = CAM_DIST; }
    motion = { moving: !!r.walking, run: false, air: false };
    avatar.animate(dt, t, { moving: r.walking, yaw });
    world.update(dt, t, player.position, camera);
    cam.target.lerp(_camGoal.set(player.position.x, player.position.y + PERSON, player.position.z), 1 - Math.exp(-dt * 6));
    placeCamera(dt);
    player.visible = cam.fpT < 0.5; avatar.setFirstPerson(false); // 걷다 1인칭으로 숨긴 머리를 되돌림
    ui.set({ prompt: null });
    updateZone(dt);
    updateNavigation(dt);
    tickMinimap(dt);
    tickClock(dt);
  }

  function updateWorld(dt, t) {
    if (ui.get().exitConfirm) return;
    player.scale.setScalar(taxi.riding ? ACTOR : PERSON); // 수상택시 안에선 지붕 아래로 들어가게 차 크기로 (열차는 updateTrain 이 정함)
    if (trainRide) { updateTrain(dt, t); return; }
    const mv = _mv.set(0, 0, 0);
    const access = movementAccess();
    let autoStep = false;
    if (!taxi.riding && companionBoatSim) companionAfloat(dt, t, null);
    if (!car.driving && companionCarSim) companionDrive(dt, t, null);
    if (taxi.riding) {
      const still = dialog || ui.get().tutorialDialogOpen || seaFishing.active; // 배낚시 중에는 배를 조종하지 않음 (A/D 는 낚싯대 방향)
      if (boatGuide?.automatic && (stick || (!still && keys.has('Space')))) boatAutoManual();
      if (boatGuide?.automatic) { if (still) { taxi.goal = null; boatPilot.reset(); } else boatAutoSteer(dt); }
      if (still) taxi.goal = null;
      const b = taxi.update(dt, t, still ? new Set() : stickKeys(keys, stick));
      companionAfloat(dt, t, b);
      cam.yaw = vehicleCamYaw(cam.yaw, b.heading, b.speed, dt, drag.on);
      yaw = b.heading;
      if (seaFishing.active) {
        // 배낚시: 선실 안이 아니라 앞갑판(뱃머리 쪽, 지붕 없는 곳)에 서서 낚는다 — 남도 내 모습이 보이게
        const deck = boatFishingDeck(b);
        player.position.set(deck.x, deck.y, deck.z);
        player.visible = true;
      } else {
        player.position.set(b.x - Math.sin(b.heading) * 0.55, b.y, b.z - Math.cos(b.heading) * 0.55);
        player.visible = b.sink < 0.6;
      }
    } else if (ride.riding) {
      // 친구 차 조수석: 친구 차를 그대로 따라감 (조작 없음 · E 내리기). 서버도 내 자리를 친구 차 자리로 정함
      const c = others.carOf(ride.driver);
      if (c) {
        cam.yaw = rideCamYaw(cam.yaw, c, rideCar && { x: rideCar.x, z: rideCar.z }, dt, drag.on); // 차 뒤로 천천히 따라 돎 (마우스로 돌리는 동안은 그대로)
        rideCar = { x: c.x, z: c.z, h: c.h }; yaw = c.h;
        // 조수석: 친구 차 가운데에서 오른쪽 · 좌석 높이. 차와 같은 높이 기준 (others.js carFor · 고가도로 위에서 다리 밑으로 튀지 않게)
        const [px, pz] = passengerSeat(c, ride.seat || 1, others.list.get(ride.driver)?.car?.drawn ? 1 : 3), floorY = world.levelY ? world.levelY(c.x, c.z, player.position.y - SEAT_Y) : world.groundY(c.x, c.z);
        player.position.set(px, floorY + SEAT_Y, pz);
      }
      player.visible = riderShown(); // 폰 설정 · 속도계에서 숨길 수 있음 (riderVisibility.js)
    } else if (car.driving) {
      const busy = !access.manual;
      if (carNav.current?.automatic && access.manual && stick) { carNav.current.automatic = false; toast('직접 운전으로 바꿨어요. 길 안내는 계속돼요'); } // 폰: 조이스틱을 잡으면 직접 운전
      const fly = carNav.current?.automatic && carNav.current.straight && access.automatic; // F1 자동 운전: 일직선 · 모든 오브젝트 무시 (car.flyTo)
      const drive = !fly && carNav.current?.automatic && access.automatic ? autoDriveKeys(dt) : null; // 차 자동 이동: 키만 대신 누름 (성능 · 충돌은 손 운전과 같음)
      const c = fly ? car.flyTo(dt, t, carNav.current.place) : car.update(dt, t, drive ?? (busy ? new Set() : stickKeys(keys, stick)), { spaceBrake: licenseRun.active() });
      companionDrive(dt, t, { x: car.pos.x, z: car.pos.z, h: car.heading, speed: car.v });
      if (c.done) { const name = carNav.current.place.name; stopNavigation(); sfx.gold(); toast(`${name}에 도착했어요!`); }
      yaw = c.heading;
      player.visible = riderShown(); // 1인칭으로 걷다 탔으면 다시 보이게 · 사람 숨기기면 차만 (riderVisibility.js)
      player.position.set(c.x, c.y, c.z);
      // 카메라는 차 뒤로 천천히 따라감 (마우스로 돌리는 동안은 그대로)
      cam.yaw = vehicleCamYaw(cam.yaw, c.heading, c.speed, dt, drag.on);
      ui.set({ speed: Math.round(Math.abs(c.speed) * 9) });
    }
    const fm = !taxi.riding && !ride.riding && !car.driving ? updateFollow(dt) : null; // 따라가기 (누구나)
    if (fm) { yaw = fm.yaw; mv.set(0, 0, 0); }
    else if (!taxi.riding && !ride.riding && !car.driving && (access.manual || (navigation?.automatic && access.automatic))) {
      let f = 0, r = 0;
      if (access.manual && (keys.has('KeyW') || keys.has('ArrowUp'))) f += 1;
      if (access.manual && (keys.has('KeyS') || keys.has('ArrowDown'))) f -= 1;
      if (access.manual && (keys.has('KeyA') || keys.has('ArrowLeft'))) r -= 1;
      if (access.manual && (keys.has('KeyD') || keys.has('ArrowRight'))) r += 1;
      if (access.manual && !f && !r && stick) { f = stick.y; r = stick.x; }
      const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
      mv.set(-sy * f + cy * r, 0, -cy * f - sy * r);
      if (homePlacing) {
        if (!homePlacing.preparing && !homePlacing.saving) moveHomePlacementFocus(homePlacing.focus, mv.x, mv.z, 24 * dt,
          { minX: -HX, maxX: NX - HX, minZ: -HZ, maxZ: NZ - HZ });
        mv.set(0, 0, 0);
      }
      if (!mv.lengthSq() && navigation?.automatic) {
        const step = walkingStep(navigation.path, player.position, navigation.index, automaticWalkSpeed(save.playerId) * coffeeSpeed(coffeeUntil, performance.now()) * ACTOR * dt);
        navigation.index = step.index;
        mv.set(step.x, 0, step.z); autoStep = true;
      }
    }
    rideChanged(ride.tick()); // 끊긴 뒤 확인 대기가 끝나도록 못 붙으면 화면만 내림
    swimming = false;
    if (seated?.swim && mv.lengthSq() && !autoStep) { // 물 안: WASD 로 헤엄 (물 밖으로는 못 나감 · 가장자리에서는 미끄러짐)
      mv.normalize().multiplyScalar(walkSpeed(keys, ui.get().account?.role, save.playerId) * SWIM_SPEED * ACTOR * dt * (stick ? Math.max(0.35, Math.min(1, Math.hypot(stick.x, stick.y))) : 1));
      [seated.x, seated.z] = swimStep(seated.swim.inside, seated.x, seated.z, mv.x, mv.z);
      seated.yaw = Math.atan2(mv.x, mv.z); swimming = true; mv.set(0, 0, 0);
    } else if (seated) { if (mv.lengthSq() && !autoStep) standUp(); else mv.set(0, 0, 0); } // 벤치: 걸으려 하면 일어남
    if (standSlide) { // 일어서는 중: 짧게 미끄러져 선 곳으로 (그 사이 다른 곳으로 옮겨졌거나 차 · 실내면 그만둠)
      const p = player.position;
      if (mode !== 'world' || car.driving || Math.hypot(p.x - standSlide.px, p.z - standSlide.pz) > 0.05) standSlide = null;
      else {
        const s = slideStep(standSlide, dt);
        p.x = standSlide.px = s.x; p.z = standSlide.pz = s.z;
        if (s.done) standSlide = null; else mv.set(0, 0, 0);
      }
    }
    const moving = fm ? fm.moving : mv.lengthSq() > 0;
    const accountRole = ui.get().account?.role;
    const running = fm ? fm.run : moving && !autoStep && isShiftHeld(keys);
    if (moving && !fm) {
      if (!autoStep) mv.normalize().multiplyScalar(walkSpeed(keys, accountRole, save.playerId) * coffeeSpeed(coffeeUntil, performance.now()) * ACTOR * dt * (stick ? Math.max(0.35, Math.min(1, Math.hypot(stick.x, stick.y))) : 1)); // 조이스틱은 조금 밀면 천천히
      const p = player.position, ox = p.x, oz = p.z;
      { const l = mv.length(), ax = p.x + (mv.x / l) * 0.4, az = p.z + (mv.z / l) * 0.4; const ly = (x, z) => (world.levelY ? world.levelY(x, z, p.y) : world.groundY(x, z)); mv.multiplyScalar(walkSlopeFactor((ly(ax, az) - ly(p.x, p.z)) / 0.4)); } // 언덕: 오르막은 느리게 · 내리막은 조금 빠르게
      const steps = movementSteps(mv.length()), dx = mv.x / steps, dz = mv.z / steps;
      const stepOk = (nx, nz) => world.canWalk(nx, nz) && (!world.walkStepOk || world.walkStepOk(p.x, p.z, nx, nz, p.y)); // 고가 승강장: 가장자리·계단 옆면
      for (let i = 0; i < steps; i++) {
        if (stepOk(p.x + dx, p.z)) p.x += dx;
        if (stepOk(p.x, p.z + dz)) p.z += dz;
      }
      if (autoStep && navigation) {
        navigation.stuckT = Math.hypot(p.x - ox, p.z - oz) < mv.length() * 0.25 ? navigation.stuckT + dt : 0;
        if (navigation.stuckT > 1.5) { stopNavigation(); toast('이동 경로가 막혀 자동 이동을 멈췄어요. 목적지를 다시 선택해 주세요'); }
      }
      yaw = Math.atan2(mv.x, mv.z);
      stepT -= dt;
      if (stepT <= 0 && !airborne) { sfx.step(); stepT = (running ? 0.14 : 0.32) / coffeeSpeed(coffeeUntil, performance.now()); } // 커피 각성: 발소리도 빠르게
    }
    if (!taxi.riding && !car.driving) {
      const gy = world.walkY ? world.walkY(player.position.x, player.position.z, player.position.y) : world.groundY(player.position.x, player.position.z); // 고가 승강장·계단 위면 그 높이
      if (airborne) {
        const previousY = player.position.y;
        vy -= 26 * PERSON * dt; player.position.y += vy * dt;
        const ceiling = world.walkCeiling?.(player.position.x, player.position.z) ?? Infinity;
        if (vy > 0 && player.position.y > ceiling) { player.position.y = Math.max(previousY, ceiling); vy = 0; }
        if (player.position.y <= gy) { player.position.y = gy; vy = 0; airborne = false; sfx.step(); }
      } else player.position.y = gy;
      player.visible = true;
    }
    const dressing = ui.get().shop?.kind === 'wardrobe';
    if (fm?.boat) player.position.y = fm.y; // 따라가며 배: 땅 높이가 아니라 그 사람 배 높이
    else if (fm && others.list.get(follow?.id)?.anim === 'air') player.position.y = Math.max(player.position.y, others.list.get(follow.id).av.root.position.y);
    if (dressing) yaw = cam.yaw; // 옷장: 카메라 쪽으로 돌아섬
    else if (seaFishing.active) {
      cam.yaw += seaFishing.turn(fishingTurnInput(keys), dt) || 0;
      yaw = Math.atan2(seaFishing.spot.dx, seaFishing.spot.dz);
    }
    else if (fpOn()) yaw = fpBodyYaw(cam.yaw); // 1인칭: 몸은 늘 보는 쪽 (옆걸음도 앞을 본 채)
    motion = { moving, run: running, air: airborne && !taxi.riding };
    if (seated) yaw = seated.yaw;
    const work = !moving && !car.driving && coop.session?.status === 'PLAYING' && coop.session.slots?.some(s => s.by === save.playerId);
    if (moving || airborne) devDoze = false;
    // 감정 표현 몸 동작: 서 있을 때만 · 걷기 · 점프 · 앉기 · 차 · 낚시 · 공사 일을 하면 바로 그침 (말풍선은 그대로)
    const em = !work && !moving && !airborne && !devDoze && !seated && !car.driving && !ride.riding && !taxi.riding && !seaFishing.active ? emoteNow(myEmote, performance.now()) : null;
    if (!em) myEmote = null;
    avatar.animate(dt, t, { moving, run: running, fast: coffeeSpeed(coffeeUntil, performance.now()), air: airborne && !taxi.riding, yaw: work ? coop.workYaw(player.position) : yaw, work, wave: em?.id === 'wave', fidget: !devDoze && !em });
    const fishNight = dayNight.sample(gameMinutes / 60).night;
    if (seaFishing.active) seaFishing.setNight(fishNight); // 밤엔 찌 케미가 형광
    others.night = fishNight; // 다른 주민 찌도 같이
    seaFishing.update(dt, t);
    const inCar = mode === 'world' && (car.driving || ride.riding);
    const swimW = avatar.swimPose(dt, t, swimming); // 헤엄: 자유형 팔 · 물장구
    const sw = avatar.seatPose(dt, (!!seated && !seated.lie && !swimming) || inCar); // 누울 땐 다리를 굽히지 않음 · 헤엄칠 땐 다리를 폄
    if (!seated?.lie) applyLie(player, null);
    if (seated?.lie) applyLie(player, lieTransform({ ...seated, groundY: world.groundY(seated.x, seated.z) }, sizeOf(avatar).top, player.scale.x)); // 선베드: 하늘 보고 반듯이
    else if (seated) {
      player.position.set(seated.x, world.groundY(seated.x, seated.z) + (seated.seatH + 0.03 - hipH) * sw, seated.z); // 엉덩이가 앉는 판 위
      if (seated.swim && swimW > 0.001) applySwim(player, swimTransform({ ...seated, surfaceY: seated.swim.surfaceY, seatY: player.position.y }, sizeOf(avatar).top, player.scale.x, swimW)); // 헤엄: 앞으로 엎드려 수면 바로 아래
    }
    else if (inCar) {
      // 차 지붕에 맞춰 캐릭터를 줄여 앉힘 (얼굴이 창 · 지붕 위로). 좌석 높이에서 줄인 엉덩이 높이만큼 내림
      const body = car.driving ? car.body : others.list.get(ride.driver)?.car?.body;
      const root = car.driving ? car.root : others.list.get(ride.driver)?.car?.root;
      const { top, hip } = sizeOf(avatar);
      const k = seatScale({ headTop: top, hip, carTop: bodyTop(body), seatY: root ? player.position.y - root.position.y : SEAT_Y, base: PERSON });
      const scale = PERSON + (k - PERSON) * sw;
      player.scale.setScalar(scale);
      player.position.y -= hip * scale * sw;
      if (car.driving) applySeat(avatar, car, body?.userData?.driverSeat, { hip, height: top });
    }
    if (import.meta.env.DEV) { // F8 졸기 미리 보기: 다른 사람 화면의 자리 비움과 같은 계산 (others.js)
      player.position.y -= avatar.dozePose(dt, t, devDoze, seated || inCar || seaFishing.active ? 'seat' : 'ground') * player.scale.x;
      others.me.away = devDoze;
    }
    player.position.y += avatar.emotePose(dt, t, em) * player.scale.x; // 감정 표현 (폴짝 뛰는 만큼 · 다음 프레임에 땅 높이로 돌아옴)
    fishShowcase.update(avatar, dt, t, player.visible, airborne || inCar || !!seated || seaFishing.active || taxi.riding);
    const homeFocus = homePlacing?.focus;
    world.update(dt, t, player.position, camera, homeFocus || player.position);
    pollDuckDock();
    coop.update(dt, player.position);
    farm.update(dt, player.position);
    placedHomes.update(dt, player.position.x, player.position.z);
    updateHomePlacement(dt);
    if (performance.now() > homeSitesAt) void refreshHomeSites();
    if (save.member) checkSwimRestore(performance.now()); // 자동으로 갈아입힌 수영복 → 수영장을 나가면 원래 옷

    if (homeFocus) cam.target.set(homeFocus.x, world.groundY(homeFocus.x, homeFocus.z) + PERSON, homeFocus.z);
    else cam.target.lerp(_camGoal.set(player.position.x, player.position.y + PERSON, player.position.z), 1 - Math.exp(-dt * 6));
    if (dressing) { cam.fpT = 0; placeWardrobeCamera(dt, ui.get().shop.zoom); }
    else { wardrobeCam.on = false; placeCamera(dt); }
    const fishShow = seaFishing.showcaseView(); // 낚은 물고기 보여 주기: 카메라가 물고기 둘레를 반 바퀴 (Space 건너뛰기)
    if (fishShow && !dressing) { camera.position.set(fishShow.pos.x, fishShow.pos.y, fishShow.pos.z); camera.lookAt(fishShow.look.x, fishShow.look.y, fishShow.look.z); }
    avatar.hideHeadNear(camera.position, cam.fpT >= 0.5); // 1인칭: 머리만 숨기고 몸·손은 보임 (이름표는 syncOthers 에서 숨김)
    if (seated?.swim && cam.fpT >= 0.5) player.visible = false; // 1인칭으로 물(수영장 · 온탕)에 들어가 있으면 내 몸 전체를 숨김 (엎드린 몸통 · 팔다리가 눈앞을 가림 · 다음 프레임 위에서 다시 켬)

    nearest = null;
    let best = Infinity;
    if (seaFishing.active) {
      nearest = { x: player.position.x, z: player.position.z, label: '낚시 그만하기', kind: 'leaveSeaFishing' };
    } else if (seated) {
      nearest = { x: player.position.x, z: player.position.z, label: seated.water ? '물에서 나오기' : '일어나기', kind: 'leaveBench' };
    } else if (ride.riding) {
      nearest = { x: player.position.x, z: player.position.z, label: `${ride.driverName}님 차에서 내리기`, kind: 'leaveRide' };
    } else if (taxi.riding) {
      const p = taxi.nearPier();
      if (p) nearest = { x: p.boatAt[0], z: p.boatAt[1], label: `내리기 (${p.name} 선착장)`, kind: 'leaveTaxi', pier: p };
      else {
        const boatSpot = boatFishingSpot({ riding: true, v: taxi.v, heading: taxi.heading, nearPier: false,
          water: fishingWaterAt(world.map, taxi.pos.x, taxi.pos.z) });
        // 낚시할 수 있을 때만 E (배가 움직이는 중 · 하천 · 다리 밑에선 안내 버튼을 띄우지 않음 · 2026-11-06)
        if (boatSpot && !boatSpot.blocked) nearest = { x: player.position.x, z: player.position.z, r: 1, spot: boatSpot, label: '🎣 배낚시 하기', kind: 'seaFishing' };
      }
    } else if (car.driving) {
      nearest = { x: player.position.x, z: player.position.z, label: '차에서 내리기', kind: 'leaveCar' };
    } else for (const it of world.interactables) {
      if (it.hidden || (firstTut && it.kind !== 'firstTutorial')) continue; // 첫 튜토리얼 조작 중엔 김싸피에게 말 걸기만
      const d = interactionProximity(it, player.position);
      if (d < best) { best = d; nearest = it; }
    }
    const fishingSpot = !nearest && !firstTut && !seated && !ride.riding && !taxi.riding && !car.driving
      ? seaFishingSpot(world.map, player.position.x, player.position.z, world.piers) : null;
    // 낚시할 수 있을 때만 E (선착장 근처에선 '낚시 금지' 버튼을 띄우지 않음 · 2026-11-06)
    if (fishingSpot && !fishingSpot.blocked) {
      nearest = { x: player.position.x, z: player.position.z, r: 1, spot: fishingSpot,
        label: fishingSpot.water === 'han' ? '한강 낚시하기' : '바다 낚시하기', kind: 'seaFishing' };
    }
    // 운전 중인 친구 차 옆(4m): 타기 요청이 다른 상호작용보다 먼저
    if (!firstTut && !seaFishing.active && !taxi.riding && !car.driving && !ride.riding && !ride.asking && mode === 'world') {
      const fc = friendCarNear(others.rideCandidates(), player.position, ride.friends, conversationRideIds(ui.get().agentConversation));
      if (fc) nearest = { x: fc.x, z: fc.z, label: `🚗 ${fc.name}님 차에 타기`, kind: 'askRide', id: fc.id, name: fc.name };
    }
    ui.set({ prompt: nearest && !homePlacing && !dialog && !subway && !cab ? nearest.label : null, driving: car.driving });
    if ((nearest?.kind ?? null) !== nearKind) { nearKind = nearest?.kind ?? null; tutorial.near(nearKind); } // 농장 · 내 차 · 바다낚시 앞에 처음 서면 사용법
    if (tutorial.active) tutorial.tick(player.position);

    if (nearbyVoiceSource && !npcVoiceInRange(player.position, nearbyVoiceSource, MEET_NEAR)) stopNearbyNpcVoice();
    if (dialog?.voicePlaying && dialog.voiceSource && !npcVoiceInRange(player.position, dialog.voiceSource, MEET_NEAR)) {
      dialog.voicePlaying = false;
      dialog.revealTo = undefined;
      npcSpeaker.stop();
    }
    if (dialog) typeDialog(dt);
    licenseRun.tick(dt);
    agentExamView.tick(dt, mode === 'world');

    updateZone(dt);
    updateNavigation(dt);
    tickMinimap(dt);
    tickClock(dt);
  }
  // 지금 있는 곳 이름 (가까운 명소 → 없으면 구 이름)
  function updateZone(dt) {
    zoneT += dt;
    if (zoneT < 0.2) return;
    zoneT = 0;
    const p = player.position;
    ui.merge('hud', { zone: zoneAt(p.x, p.z), area: world.areaName(p.x, p.z) });
  }
  function zoneAt(x, z) {
    let zone = world.placeName(x, z), bd = 9;
    for (const l of world.landmarkPins) { const d = Math.hypot(l.x - x, l.z - z); if (d < bd) { bd = d; zone = l.name; } }
    return zone;
  }

  // ---------- 남산서울타워 전망대 (tour.js) ----------
  //  보는 동안만 안개를 멀리 · 지평선 휨을 줄이고 · 나무/가로등 숨김 반경을 넓힘 (한강 · 강남 · 롯데까지 보이게)
  function startTour() {
    const n = LANDMARKS.find((l) => l.id === 'namsan');
    if (!n) return;
    sfx.open(); keys.clear();
    ui.set({ touring: true, prompt: null });
    tour = new Tour(camera, { x: n.x, z: n.z, y: world.groundY?.(n.x, n.z) || 0 }, { pos: camera.position.clone(), look: new THREE.Vector3(cam.target.x, cam.target.y + 0.4 * PERSON, cam.target.z) });
    U.uCurve.value = WORLD_CURVE * TOUR_VIEW.curve;
    world.viewFog = TOUR_VIEW.fog; world.viewRange = TOUR_VIEW.range;
  }
  async function endTour() {
    tour.dispose(); tour = null;
    U.uCurve.value = WORLD_CURVE;
    world.viewFog = 1; world.viewRange = 1;
    ui.set({ touring: false });
    snapCamera();
    // 💌 냥시장 편지 '서울 야경 보기': 전망대에서 '내려온 뒤' 서버에 알림 → 저녁 6~9시 · 남산타워 입구면 완료 팝업 + 100냥 (onDone)
    //  손님 도장은 이번 판 메모리에만
    if (save.member && letterQuest.get().letters.some((l) => l.code === 'NIGHT_VIEW' && !l.done)) {
      const r = await letterQuest.nightView();
      if (!r?.seen) toast(r?.reason === 'NOT_EVENING' ? '냥시장이 말한 야경은 섬 시계로 저녁 6시~9시에 봐야 해요. 그때 다시 올라와 볼까요?' : '반짝반짝 동글서울 야경이에요 🌃');
    } else if (save.member) toast(dayNight.sample(gameMinutes / 60).night > 0.5 ? '반짝반짝 동글서울 야경이에요 🌃' : '해가 진 뒤에 다시 오르면 반짝이는 야경을 볼 수 있어요!');
    else if (dayNight.sample(gameMinutes / 60).night > 0.5) {
      const got = await save.stamp('nightView', 50);
      if (got) { sfx.gold(); toast(`🌃 동글서울 야경 도장을 받았어요! +${got}냥`); }
      else toast('반짝반짝 동글서울 야경이에요 🌃');
    } else toast('해가 진 뒤에 다시 오르면 반짝이는 야경을 볼 수 있어요! (야경 도장 +50냥)');
  }

  // ---------- 시계: 실제 7초 = 게임 10분 ----------
  // 서버에 연결되면 모두 같은 섬 시계 (실제 7초 = 게임 10분)
  function tickClock(dt) {
    const shared = clockLocked ? null : net.islandMinutes();
    gameMinutes = shared ?? (gameMinutes + dt * (10 / 7)) % (24 * 60);
    const m10 = Math.floor(gameMinutes / 10) * 10, hh = Math.floor(m10 / 60), mi = m10 % 60;
    const time = `${((hh + 11) % 12) + 1}:${String(mi).padStart(2, '0')}`, ampm = hh < 12 ? 'AM' : 'PM';
    ui.merge('hud', { time, ampm });
    ui.set({ miniTime: `${time} ${ampm}` });
    const h = gameMinutes / 60;
    ui.set({ dusk: h >= 16.8 || h < 8 });
  }
  {
    // 날짜 카드 · 폰 날짜 (언어를 바꾸면 그 언어로 다시 씀)
    const refreshDate = () => {
      const d = new Date();
      const weekday = i18n.t(['hudWeekdaySun', 'hudWeekdayMon', 'hudWeekdayTue', 'hudWeekdayWed', 'hudWeekdayThu', 'hudWeekdayFri', 'hudWeekdaySat'][d.getDay()]);
      const when = { month: d.getMonth() + 1, day: d.getDate(), weekday };
      ui.merge('hud', { date: i18n.t('hudDateFull', when), dateShort: i18n.t('hudDate', when) });
    };
    refreshDate();
    i18n.subscribe(refreshDate);
  }

  // ---------- 미니맵 (동그란 작은 지도 / M: 큰 지도) ----------
  const navigationCanWalk = (x, z) => world.canWalkUnder(x, z, 0.3); // 보행·길찾기에 같은 판정 사용 (철도 아래도 통과)
  // 길 안내 화살표 경로: 선로 · 벽 옆 · 장식물 옆을 비싸게 + 지그재그 펴기 (guideCost.js · navigation.js smoothWalkingRoute)
  const guideCost = createGuideCost({
    canWalk: (x, z, rad) => world.canWalkUnder(x, z, rad),
    isRail: (x, z) => {
      const m = world.map, [tx, tz] = m.t(x, z);
      if (!m.inb(tx, tz)) return false;
      const k = m.i(tx, tz);
      return !!(world.railStrip?.[k] || m.transport?.railReserve?.[k]);
    },
    nearDecor: (x, z) => nearDecorProp(world.cgrid, x, z, 0.5),
  });
  // 밟는 높이 (플레이어 걸음과 같은 층 판정): 길 안내가 한강공원 바닥에서 난간 너머 다리 상판으로 곧장 오르지 않고 비탈 · 계단으로 감
  const walkSurfaceY = (x, z, y) => (world.walkY ? world.walkY(x, z, y) : world.levelY ? world.levelY(x, z, y) : world.groundY(x, z));
  const guideRouteTo = (canWalk, from, to) => routeTo(canWalk, from, to, { cost: guideCost, smooth: true, heightAt: walkSurfaceY });
  let navigationDotsOwner = null;
  // 길 안내 화살표 · 도착 원 재질: 빛 · 노을 보정 · 안개 영향 없이 (밤 · 노을에도 보이게)
  const guideGlowMaterial = ({ color, opacity, side }) => {
    const m = basic({ color, transparent: true, opacity, depthWrite: false, fog: false, ...(side ? { side } : {}) });
    m.toneMapped = false; m.defines = { NO_GRADE: '' };
    return m;
  };
  // 도착 원 (goal: { x, z, r }) · 도착 반짝 (원이 퍼지며 사라짐)
  const guideMarks = (() => {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 72).rotateX(-Math.PI / 2), guideGlowMaterial({ color: '#ffd21f', opacity: 0.95 }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), guideGlowMaterial({ color: '#ffd21f', opacity: 0.16 }));
    ring.renderOrder = fill.renderOrder = 2;
    group.add(ring, fill); group.visible = false; world.scene.add(group);
    const burst = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 48).rotateX(-Math.PI / 2), guideGlowMaterial({ color: '#ffffff', opacity: 0 }));
    burst.renderOrder = 3; burst.visible = false; world.scene.add(burst);
    return { ring: { group, ring, fill }, burst, burstT: 0, goal: null };
  })();
  function guideArrivedFx(x, z, r) {
    guideMarks.burst.position.set(x, world.groundY(x, z) + 0.2, z);
    guideMarks.burst.userData.r = Math.max(1.5, r); guideMarks.burstT = 0.8; guideMarks.burst.visible = true;
    sfx.gold();
  }
  function animateGuideMarks(dt) {
    const t = performance.now() / 1000, look = guideArrowLook(t);
    if (navigationDots) {
      navigationDots.material.color.setHSL(look.hue, 1, look.lightness);
      navigationDots.material.opacity = look.opacity;
    }
    const goal = guideMarks.goal, ring = guideMarks.ring;
    ring.group.visible = !!goal;
    if (ring.group.visible) {
      if (ring.group.userData.key !== `${goal.x},${goal.z},${goal.r}`) {
        ring.group.userData.key = `${goal.x},${goal.z},${goal.r}`;
        ring.ring.scale.setScalar(goal.r); ring.fill.scale.setScalar(goal.r);
        ring.group.position.set(goal.x, world.groundY(goal.x, goal.z) + 0.15, goal.z);
      }
      ring.ring.material.opacity = 0.7 + 0.25 * Math.sin(t * 4);
    }
    if (guideMarks.burstT > 0) {
      guideMarks.burstT -= dt;
      const k = 1 - Math.max(0, guideMarks.burstT) / 0.8, b = guideMarks.burst;
      b.scale.setScalar(b.userData.r * (0.6 + 0.9 * k));
      b.material.color.setHSL((t * 2) % 1, 1, 0.65); b.material.opacity = 0.9 * (1 - k);
      if (guideMarks.burstT <= 0) b.visible = false;
    }
  }
  function clearNavigationDots() {
    guideMarks.goal = null; guideMarks.ring.group.visible = false;
    if (!navigationDots) return;
    world.scene.remove(navigationDots);
    navigationDots.material.dispose(); navigationDots = null; // 꺾쇠 모양(NAVIGATION_CHEVRON)은 같이 쓰므로 남김
    navigationDotsOwner = null;
  }
  function stopNavigation() {
    if (boatGuide?.automatic) taxi.goal = null; // 자동 운항이 준 목적지는 같이 지움 (배가 혼자 가지 않게)
    walkGuide.stop(); carNav.stop(); boatRoute.stop(); navigation = null; boatGuide = null; ui.set({ navigation: null });
  }
  const NAVIGATION_CHEVRON = (() => { // -z 쪽을 가리키는 납작한 꺾쇠 (폭 0.56칸)
    const shape = new THREE.Shape([[-0.28, -0.12], [0, 0.16], [0.28, -0.12], [0.28, 0.04], [0, 0.32], [-0.28, 0.04]].map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  })();
  // goal: { x, z, r } 도착 원 (그 원 테두리까지만 화살표 · 원은 guideMarks 가 그림) · 없으면 원 없이 끝까지
  function drawNavigationDots(path, y = null, owner = 'navigation', goal = null, { scale = 1, spacing: gap = 0.85 } = {}) { // y: 정해진 높이 (배 물길은 물 위) · 차 안내는 크고 넓게
    clearNavigationDots();
    if (goal) path = trimPathToCircle(path, goal, goal.r);
    guideMarks.goal = goal;
    if (path.length < 2) return;
    let length = 0;
    for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    const spacing = Math.max(gap, length / 1600), points = [];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing));
      for (let j = 0; j < n; j++) points.push({ x: a.x + (b.x - a.x) * j / n, z: a.z + (b.z - a.z) * j / n });
    }
    points.push(path[path.length - 1]);
    // 높이가 붙은 걷는 길(guideRouteTo): 화살표도 그 층 위 (고가 상판을 건너는 길이 밑 공원 땅에 그려지지 않게)
    if (y === null && Number.isFinite(path[0].y)) { let h = path[0].y; for (const p of points) p.y = h = walkSurfaceY(p.x, p.z, h); }
    // 모든 길 안내 공통: 무지개색이 돌며 깜빡이는 빛나는 화살표 (색 · 밝기는 animateGuideMarks 가 매 프레임)
    navigationDots = new THREE.InstancedMesh(NAVIGATION_CHEVRON, guideGlowMaterial({ color: '#ff7a1a', opacity: 0.98 }), points.length);
    navigationDots.renderOrder = 2;
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(scale, 1, scale), at = new THREE.Vector3();
    points.forEach((p, i) => {
      const q = points[Math.min(points.length - 1, i + 1)], o = points[Math.max(0, i - 1)];
      const dx = q.x - o.x, dz = q.z - o.z;
      turn.setFromAxisAngle(up, Math.atan2(-dx, -dz));
      matrix.compose(at.set(p.x, y ?? (p.y ?? world.groundY(p.x, p.z)) + 0.12, p.z), turn, one);
      navigationDots.setMatrixAt(i, matrix);
    });
    navigationDots.frustumCulled = false; navigationDotsOwner = owner; world.scene.add(navigationDots);
  }
  const CAR_NAVIGATION_FAIL = {
    start: '여기서는 차로 출발할 길을 찾지 못했어요. 도로 쪽으로 조금 옮긴 다음 다시 해 주세요',
    goal: '그 근처에는 차로 갈 수 있는 길이 없어요. 도로 가까운 곳을 골라 주세요',
    noRoute: '차로 갈 수 있는 경로를 찾지 못했어요. 다른 곳을 선택해 주세요',
  };
  // 차를 타고 있을 때 길 안내 · 자동 이동 (차도를 따라가는 차 길) · 실패하면 이전 안내는 그대로 둠
  function startCarNavigation({ x, z, name, id, r }, automatic = false) {
    const place = { x, z, name: name || '선택한 위치', id, ...(Number.isFinite(r) ? { r } : {}) };
    const result = carNav.start(car.pos, place, { straight: automatic && car.tpl.realModel === 'f1' }); // F1 자동 운전은 차도 대신 일직선
    if (!result.ok) { toast(CAR_NAVIGATION_FAIL[result.reason] ?? CAR_NAVIGATION_FAIL.noRoute); return result; }
    walkGuide.stop(); walkAfterCar = null;
    navigation = result.navigation;
    if (navigation.partial) toast(`${place.name}까지는 차로 못 가요. 가까운 도로까지 차로 안내하고, 거기서 내려서 걸어가요`);
    navigation.automatic = automatic;
    navigationTick = 0;
    cancelMapPick();
    if (ui.get().mapBig) toggleMap();
    keys.clear();
    canvas.focus({ preventScroll: true });
    updateCarNavigation(0.2);
    return result;
  }
  // 자동 이동 키: 도착하면 멈추고 안내 끝 · 오래 막히면 자동 이동만 끄고 안내는 계속
  function autoDriveKeys(dt) {
    const step = carNav.current.driver.step(car, dt);
    if (step.done) {
      if (Math.abs(car.v) < 0.3) { const name = carNav.current.place.name, goal = carGoal(carNav.current); stopNavigation(); guideArrivedFx(goal.x, goal.z, goal.r); toast(`${name}에 도착했어요!`); }
      return step.keys;
    }
    if (step.stuck) { carNav.current.automatic = false; toast('길이 막혀 자동 이동을 멈췄어요. 직접 운전하거나 목적지를 다시 골라 주세요'); return new Set(); }
    return step.keys;
  }
  function updateCarNavigation(dt) {
    const nav = carNav.current;
    if (!nav) return;
    // 차에서 내리면 같은 목적지로 걷기 안내를 이어 감 (자동 이동은 끔)
    if (!car.driving) {
      const place = nav.place;
      carNav.stop(); navigation = null; ui.set({ navigation: null });
      if (!taxi.riding && !trainRide && !ride.riding && startNavigationTo(place).ok) toast('차에서 내렸어요. 걸어서 가는 길로 이어서 안내해요');
      return;
    }
    navigationTick += dt; nav.rerouteT += dt;
    if (navigationTick < 0.2) return;
    navigationTick = 0;
    let on = routeOn(nav, car.pos, nav.driver.index);
    const goal = carGoal(nav);
    if (!nav.automatic && insideGuideCircle(goal, goal.r, car.pos)) {
      const place = nav.place; stopNavigation(); guideArrivedFx(goal.x, goal.z, goal.r);
      if (nav.partial) { walkAfterCar = place; toast(`차로는 여기까지예요. V 로 내리면 ${place.name}까지 걸어서 안내해요`); }
      else toast(`${place.name}에 도착했어요!`);
      return;
    }
    if (on.dist > CAR_NAV.offRoute && nav.rerouteT >= CAR_NAV.rerouteEvery) {
      if (!carNav.reroute(car.pos)) { stopNavigation(); toast('지금 자리에서 이어지는 차 길을 찾지 못해 안내를 마쳤어요'); return; }
      on = routeOn(nav, car.pos);
    }
    const pts = nav.points, next = pts[Math.min(pts.length - 1, on.index + 4)];
    const dx = next.x - car.pos.x, dz = next.z - car.pos.z;
    ui.set({ navigation: { mode: 'car', name: nav.place.name, automatic: nav.automatic, steps: Math.ceil(on.remain), secs: driveSeconds(on.remain, car.tpl.physics),
      angle: Math.round((Math.atan2(dx, -dz) + cam.yaw) * 180 / Math.PI) } });
  }
  const NAVIGATION_FAIL = {
    invalid: '목적지를 알 수 없어요. 지도를 다시 눌러 주세요',
    unwalkable: '그 근처에는 걸어갈 수 있는 길이 없어요. 도로나 공원 쪽을 골라 주세요',
    noRoute: '걸어서 갈 수 있는 경로를 찾지 못했어요. 다른 곳을 선택해 주세요',
    storyLocked: '레미 찾기 중에는 지도에 강조된 레미 위치로만 갈 수 있어요',
  };
  // 검색 장소와 지도에서 고른 자리가 함께 쓰는 길 안내 시작 · 실패하면 이전 안내는 그대로 둠
  //  섬 ↔ 본토처럼 물 건너 목적지면 (islandRoute.js) 지금 땅의 선착장까지 먼저 안내하고, 배를 타면 도착 선착장 → 목적지로 이어 간다
  // 자동 이동 → 직접 조작: 바닥 길 안내는 그대로 두고 자동으로 가는 것만 멈춤 (1102: 걷기도 차처럼)
  function manualTakeover() {
    if (!navigation?.automatic) return;
    navigation.automatic = false;
    if (ui.get().navigation) ui.set({ navigation: { ...ui.get().navigation, automatic: false } });
    toast(navigation.mode === 'car' ? '직접 운전으로 바꿨어요. 길 안내는 계속돼요' : '직접 걷기로 바꿨어요. 길 안내는 계속돼요');
  }
  // sea: 바다 한가운데 목적지 (지도에서 고른 물 위) — 지금 땅의 선착장까지 걸어가 수상택시로 그 자리까지 간다
  function startNavigationTo({ x, z, name, id, r, sea = false }, automatic = false) {
    if (homePlacing) { toast('집 자리 정하기를 마친 뒤 길 안내를 시작해 주세요'); return { ok: false, reason: 'mode' }; }
    if (mode !== 'world' || !player) return { ok: false, reason: 'mode' };
    if (taxi.riding) return startBoatGuideTo({ x, z, name: name || (sea ? SEA_SPOT_NAME : '선택한 위치'), id }, automatic, sea); // 배 위: 목적지 쪽 선착장(바다면 그 자리)까지 물길 안내 (자동이동이면 자동 운항)
    if (trainRide || ride.riding) { toast('내린 다음 길 안내를 시작해 주세요'); return { ok: false, reason: 'riding' }; }
    const from = car.driving ? car.pos : player.position;
    const auto = automatic;
    if (sea) {
      const spot = { x, z, name: name || SEA_SPOT_NAME };
      const depart = seaDeparturePier({ from: { x: from.x, z: from.z }, to: spot, piers: world.piers || [], islands: GUIDE_ISLANDS });
      if (!depart) { toast('배를 탈 선착장을 찾지 못했어요'); return { ok: false, reason: 'noPier' }; }
      const result = startDirectNavigation({ x: depart.x, z: depart.z, name: `${depart.name} 선착장 (수상택시)` }, automatic);
      if (!result.ok) return result;
      boatPending = { sea: spot, from: depart.id, final: null, walkTo: { x: depart.x, z: depart.z }, at: performance.now() };
      toast(auto ? `먼저 ${depart.name} 선착장까지 가서 수상택시를 타고 ${spot.name}까지 자동으로 가요`
        : `먼저 ${depart.name} 선착장까지 안내해요 · 수상택시를 타면 ${spot.name}까지 이어서 안내해요`, 4200);
      return result;
    }
    const place = { x, z, name: name || '선택한 위치', id, ...(Number.isFinite(r) ? { r } : {}) };
    const f1Straight = !shouldPlanIslandRoute({ driving: car.driving, f1: car.tpl?.realModel === 'f1', automatic });
    const plan = f1Straight ? null : planIslandRoute({ from: { x: from.x, z: from.z }, to: place, piers: world.piers || [], islands: GUIDE_ISLANDS }); // F1 자동 운전은 선착장 없이 바다 위로 일직선
    if (!plan) {
      // 선착장까지 가던 배 안내 사슬을 잇는 중(차에서 내림 · 도로 끝에서 걷기)이면 배 안내 예약은 그대로
      const keep = boatPending?.walkTo && Math.hypot(boatPending.walkTo.x - x, boatPending.walkTo.z - z) < 1;
      const result = startDirectNavigation(place, automatic);
      if (result.ok && !keep) boatPending = null;
      return result;
    }
    const { depart, arrive } = plan;
    const result = startDirectNavigation({ x: depart.x, z: depart.z, name: `${depart.name} 선착장 (수상택시)` }, automatic);
    if (!result.ok) return result;
    boatPending = { pier: arrive.id, from: depart.id, final: Math.hypot(arrive.x - x, arrive.z - z) > 3 ? place : null, walkTo: { x: depart.x, z: depart.z }, at: performance.now() };
    result.via = plan;
    toast(`${place.name} · ${islandRouteNote(plan, auto)}`, 4200);
    return result;
  }
  function startDirectNavigation({ x, z, name, id, r }, automatic = false) {
    if (car.driving) {
      return startCarNavigation({ x, z, name, id, r }, automatic);
    }
    const result = walkGuide.start(player.position, { x, z, name: name || '선택한 위치', id, r });
    if (!result.ok) { toast(NAVIGATION_FAIL[result.reason]); return result; }
    navigation = result.navigation;
    Object.assign(navigation, { automatic, index: 1, stuckT: 0 });
    navigationTick = 0;
    cancelMapPick();
    if (ui.get().mapBig) toggleMap();
    keys.clear();
    canvas.focus({ preventScroll: true });
    updateNavigation(0.2);
    return result;
  }
  // 첫 산책 안내 말 걸기 단계: 가장 가까운 이웃(말 걸 수 있는 주민 · 퀘스트 주는 주민)까지 길 안내
  function findNeighbor() {
    if (mode !== 'world' || !player) return;
    let best = null, bestD = Infinity;
    for (const it of world.interactables) {
      if (it.hidden || !(it.kind === 'quest' || it.label?.endsWith('말 걸기'))) continue;
      const d = Math.hypot(it.x - player.position.x, it.z - player.position.z);
      if (d < bestD) { bestD = d; best = it; }
    }
    if (!best) { toast('근처에 말 걸 이웃이 없어요. 조금 걸어 다녀 보세요'); return; }
    const name = best.giver || best.name || '이웃';
    if (startNavigationTo({ x: best.x, z: best.z, name }).ok) toast(`${name}에게 길을 안내해요`);
  }
  // 🏛️ 정착 지원금 (서울 정착 1,000냥 · 생활 정착 520냥): 메일함이 아니라 서울시청 민원실(현관 앞)에서 E 키로 받는다
  //  받을 게 하나면 바로 받고, 여러 개 쌓였으면 민원실 창(CityHallDesk)에 종류별 슬롯을 띄워 [받기] 로 하나씩 (서버 GET /me/mail/city-hall · POST …/claim?mailId=)
  let cityHallBusy = false;
  async function openCityHallDesk() {
    if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인하면 시청 민원실에서 지원금을 받을 수 있어요'); return; }
    if (cityHallBusy) return;
    cityHallBusy = true;
    let items;
    try { items = (await mailApi.cityHall()).items || []; }
    catch (e) { sfx.miss(); toast(e?.message || '민원실 창구를 열지 못했어요. 잠시 뒤 다시 해 주세요'); return; }
    finally { cityHallBusy = false; }
    if (!items.length) { sfx.miss(); toast('민원실: 지금은 받아 갈 지원금이 없어요'); return; }
    if (items.length === 1) { await claimCityHallFund(items[0].id); return; }
    hideHint(); openShopPanel('cityhall', { items });
  }
  // 지원금 하나 받기 → 서버 결과 (실패하면 null) · 지갑 · 스토리 · 메일 배지 갱신
  async function claimCityHallFund(mailId) {
    if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인하면 시청 민원실에서 지원금을 받을 수 있어요'); return null; }
    if (cityHallBusy) return null;
    cityHallBusy = true;
    try {
      const r = await mailApi.claimAtCityHall(mailId);
      sfx.gold(); save.setCoins(r.coinBalance);
      questCompleted(cityHallFundCard(r.code, r.coins)); // 퀘스트 완료와 같은 보상 팝업 · 동전이 냥 칸으로 날아감 (남색 토스트는 띄우지 않음)
      refreshSocial();
      return r;
    } catch (e) {
      sfx.miss();
      toast(e?.code === 'CITY_HALL_NOTHING' ? '민원실: 지금은 받아 갈 지원금이 없어요' : e?.message || '지원금을 받지 못했어요. 잠시 뒤 다시 해 주세요');
      return null;
    } finally { cityHallBusy = false; }
  }
  function guideCityHallFund() {
    const desk = world.interactables.find((it) => it.kind === 'cityhallFund');
    if (mode !== 'world' || !player || !desk) { toast('광화문광장 옆 서울시청 민원실에서 정착 지원금을 받아 주세요'); return; }
    const result = startNavigationTo({ x: desk.x, z: desk.z, name: '서울시청 민원실' });
    if (result.ok) toast(result.via ? `서울시청 민원실까지 · ${islandRouteNote(result.via)}` : '서울시청 민원실까지 길을 안내해요 · 현관 앞에서 E 키로 지원금을 받으세요', result.via ? 4200 : 3600);
  }
  // 4/4 농사 세부 순서 (서버 farmingStep): 지원금 메일 → 부동산 텃밭 → 농장 상점 씨앗 → 농장 빌딩 심기 · 물 · 수확 → 판매
  //  목적지는 늘 농장섬 안 상점 · 빌딩 문 앞 — 농장섬 밖이면 startNavigationTo 가 강동 선착장 → 수상택시 → 농장섬 선착장 → 목적지로 잇는다
  function guideFarmStep(kind) {
    if (kind === 'farm_fund') { guideCityHallFund(); return; }
    // 텃밭 분양: 농장섬 안이면 농장 상점에서도 받으니 상점으로, 밖이면 동글서울 부동산으로
    if (kind === 'farm_land' && !(mode === 'world' && player && onFarmIsland(player.position.x, player.position.z))) { api.openRealty(); return; }
    if (mode !== 'world' || !player) return;
    const { place, tip } = farmStepTarget(kind);
    const result = startNavigationTo(place);
    if (result.ok) toast(result.via ? `${place.name}까지 · ${islandRouteNote(result.via)}` : `${place.name}까지 길을 안내해요 · ${tip}`, result.via ? 4200 : undefined);
  }
  const farmStepTarget = (kind) => {
    const shop = kind === 'farm_seeds' || kind === 'farm_land';
    const door = shop ? FARM_SHOP_DOOR : { x: FARM_TOWER_DOOR.x, z: FARM_TOWER_DOOR.retZ };
    return { place: { x: door.x, z: door.z, name: shop ? '농장 상점' : '농장 빌딩' },
      tip: kind === 'farm_land' ? '주인에게 말을 걸어 텃밭을 분양받으세요'
        : shop ? '주인에게 말을 걸어 씨앗을 사세요'
        : kind === 'farm_plant' ? '엘리베이터로 내 텃밭 층에 가서 씨앗을 심고 물을 주세요'
          : '엘리베이터로 내 텃밭 층에 가서 다 자란 작물을 수확하세요' };
  };
  function enterMinigame(it) {
    if (it.game === 'battleroyale') { if (!battleWithCompanion()) openBattlePage(); return; }
    miniEntry = it; mini = getGame(it.game);
    transition(() => setMode('mini'));
  }
  // 시연: 동행 주민이 있으면 배틀은 섬 안 연습 경기로 (첫 봇 = 그 주민 · 이름 그대로, 기존 "주민과 같이 배틀" 경로). 끝나면 섬으로 돌아와 같은 주민이 따라옴
  function battleWithCompanion() {
    const c = companion.current();
    if (!c || mode !== 'world') return false;
    miniEntry = { ret: [player.position.x, player.position.z], game: 'battleroyale', companion: { name: c.name, onEvent: () => Promise.resolve(null) } };
    mini = getGame('battleroyale');
    transition(() => setMode('mini'));
    return true;
  }
  // 길 안내 종류 → 목적지 (지금 자리 기준 · 바로 알 수 있는 것만). 편지 [길 안내] 단추가 쓴다
  function mainStoryJobTarget(kind) {
    let target = null;
    if (kind === 'delivery') {
      target = world.interactables.find((it) => it.kind === 'quest' && (it.questCode === 'FRUIT_DELIVERY_001' || it.questCodes?.includes('FRUIT_DELIVERY_001')));
    } else if (kind === 'subway') {
      const station = world.stations.find((s) => s.id === 'cityhall');
      target = station ? { x: station.exit[0], z: station.exit[1] } : null;
    } else if (kind?.startsWith('game:')) { // 그 게임 입구 (입구가 지도에만 있으면 아래에서 지도를 연다)
      target = world.interactables.find((it) => it.kind === 'minigame' && it.game === kind.slice(5));
    } else if (kind === 'duckboat') {
      target = world.interactables.find((it) => it.kind === 'minigame' && it.game === 'duckboat');
    } else if (kind === 'namsan') { // 💌 냥시장 편지 (서울 야경 보기): 남산타워 입구 = 서버 야경 체크포인트 자리
      const n = LANDMARKS.find((l) => l.id === 'namsan');
      target = n?.door ? { x: n.x + n.door[0], z: n.z + n.door[1] } : null;
    } else if (kind === 'cafe') { // 💌 남산 카페 편지 (커피 한 잔): 카페 출입구
      const c = LANDMARKS.find((l) => l.id === 'namsan_cafe');
      target = c?.door ? { x: c.x + c.door[0], z: c.z + c.door[1] } : null;
    } else if (kind === 'boutique' || kind === 'salon') { // 💌 세련(옷가게) · 미미(미용실) 편지
      target = world.interactables.find((it) => it.kind === 'shop' && it.shop === kind);
    } else if (kind === 'fishing_spot') {
      target = nearestSeaFishingShore(world.map, player.position.x, player.position.z, navigationCanWalk, 400, world.piers);
    } else if (kind === 'fishing') {
      target = world.interactables.find((it) => it.shop === 'noryangjin' || it.label?.includes('노량진수산시장'));
    } else if (kind === 'market_booth') {
      target = world.interactables.find((it) => it.kind === 'marketBooth' && it.booth === 'vegetable')
        || world.interactables.find((it) => it.kind === 'marketBooth' && ['fruit', 'vegetable'].includes(it.booth));
    } else if (kind === 'farming') {
      // 섬 안 목적지 그대로 (섬 밖이면 startNavigationTo 가 강동 선착장 → 수상택시로 잇는다) · 농부가 없으면 농장섬 선착장
      target = world.interactables.find((it) => it.kind === 'farmNpc') || world.interactables.find((it) => it.kind === 'watertaxi' && it.pier === 'farm');
    } else if (kind === 'casino') {
      target = world.interactables.find((it) => it.shop === 'casino') || world.interactables.find((it) => it.kind === 'watertaxi' && it.pier === 'gangwon');
    } else if (kind === 'car_dealer') {
      target = world.interactables.find((it) => it.kind === 'shop' && it.shop === 'cardealer');
    } else if (kind === 'furniture_shop') {
      target = world.interactables.find((it) => it.kind === 'shop' && it.shop === 'furniture');
    } else if (kind === 'realtor') {
      const mongsil = llmNpcs.get('mongsil')?.npc;
      target = mongsil ? { x: mongsil.x, z: mongsil.z } : null;
    } else if (kind === 'realty') {
      const door = world.shopDoors?.realty;
      target = door ? { x: door.x, z: door.z } : null;
    } else if (kind === 'bank') {
      target = world.interactables.find((it) => it.kind === 'shop' && it.shop === 'bank');
    }
    return target || null;
  }
  // 작은 지도 빨간 '!' : 지금 편지(❗ 와 같은 고르기)의 [길 안내] 목적지 · 낚시터처럼 찾는 데 드는 건 잠깐씩만 다시 찾음
  let letterGoalCache = null;
  function letterMapGoal() {
    if (!letterQuest.started || !player) return null;
    const letter = currentLetterGoal(letterQuest.get().letters, prefs.get(QUEST_SEEN_KEY));
    if (!letter) return null;
    const now = performance.now(), p = player.position, c = letterGoalCache;
    if (c && c.code === letter.code && c.action === letter.action && now - c.at < (letter.action === 'fishing_spot' ? 4000 : 1500)
      && (letter.action !== 'fishing_spot' || Math.hypot(p.x - c.px, p.z - c.pz) < 12)) return c.goal;
    const t = letter.action === 'license' ? LICENSE_KIOSK : mainStoryJobTarget(letter.action);
    const goal = t && Number.isFinite(t.x) && Number.isFinite(t.z) ? { x: t.x, z: t.z } : null;
    letterGoalCache = { code: letter.code, action: letter.action, at: now, px: p.x, pz: p.z, goal };
    return goal;
  }
  async function guideMainStoryJob(kind) {
    if (kind?.startsWith('farm_')) { guideFarmStep(kind); return; }
    if (kind === 'garage_draw') { openGarage('draw'); toast('타고 싶은 차를 그려 「만들기」 → 냥을 내고 저장하면 첫 차가 돼요'); return; } // 1101 #11: 공짜 차 없음
    if (mode !== 'world' || !player) return;
    if (kind === 'farming') await walletApi.wallet().then((w) => save.setCoins(w?.coinBalance)).catch(() => {});
    const target = mainStoryJobTarget(kind);
    if (!target) { toggleMap(); toast('지도에서 목적지를 확인해 주세요'); return; }
    const name = kind === 'delivery' ? '농부의마켓 청과상 보리' : kind?.startsWith('game:') ? minigameName(target)
      : kind === 'fishing' ? '노량진수산시장' : kind === 'fishing_spot' ? '가까운 바닷가 낚시터' : kind === 'casino' ? (target.shop === 'casino' ? '크림슨 카지노' : '강원 아일랜드 선착장')
        : kind === 'farming' ? (target.kind === 'farmNpc' ? target.label?.replace(/에게 말 걸기$/, '') || '농장섬 농부' : '농장섬 선착장') : '목적지';
    const destinationName = kind === 'market_booth' ? '농부의마켓 작물 매입 부스' : kind === 'duckboat' ? '한강 오리배 선착장' : kind === 'car_dealer' ? '부릉부릉 자동차 매장' : kind === 'furniture_shop' ? '논현 가구점'
      : kind === 'realtor' ? '광화문 복덕방 몽실 사장' : kind === 'realty' ? '성북 동글서울 부동산' : kind === 'bank' ? '동글서울 은행' : kind === 'namsan' ? '남산서울타워'
        : kind === 'cafe' ? '남산 숲속 카페' : kind === 'boutique' ? '성수 옷가게' : kind === 'salon' ? '홍대 미용실'
        : kind === 'subway' ? '시청역 2호선 입구' : name;
    const guided = startNavigationTo({ x: target.x, z: target.z, name: destinationName });
    if (guided.ok && guided.via) { toast(`${destinationName}까지 · ${islandRouteNote(guided.via)}`, 4200); return; } // 물 건너: 선착장 → 수상택시 → 섬 선착장 → 목적지
    if (guided.ok) {
      const extra = kind === 'fishing' ? '시장 안 매입상에게 잡은 생선을 판매하세요.'
        : kind === 'fishing_spot' ? '물가에서 E 키로 낚시를 시작하고, Space·마우스를 꾹 눌렀다 떼어 던지세요.'
        : kind === 'farming' ? '농부에게 말을 걸어 농사를 시작하세요.'
          : kind === 'casino' ? '네온 불빛의 카지노에 들어가 보세요.' : kind === 'namsan' ? '섬 시계로 저녁 6시~9시에 타워 입구에 오면 야경이 기록돼요' : '';
      const dealerExtra = kind === 'car_dealer' ? '매장에 들어가 부릉 사장에게 말을 걸면 그림판이 열려요.'
        : kind === 'furniture_shop' ? '목수 곰돌이에게 가구를 산 뒤 내 집에서 배치하세요.' : '';
      toast(`${destinationName}까지 길을 안내해요${extra || dealerExtra ? ` · ${extra || dealerExtra}` : ''}`);
    }
  }
  // 지도 장소로 길 안내 · 자동 이동
  function startPlaceNavigation(id, automatic) {
    const place = currentMapPlaces().find((p) => p.id === id);
    if (!place) return { ok: false, reason: 'invalid' };
    return startNavigationTo(automatic ? place : { x: place.x, z: place.z, name: place.name, id: place.id }, automatic);
  }
  function startNavigation(id) { return startPlaceNavigation(id, false); }
  function startAutoWalk(id) { return startPlaceNavigation(id, true); }
  // 배 위 안내: 도착 선착장까지 방향 · 남은 거리 → 그 선착장에서 내리면 최종 목적지까지 걷기 안내로 이어 감
  function updateBoatGuide(dt) {
    const leg = boatGuide;
    if (!taxi.riding) {
      boatGuide = null; boatRoute.stop(); ui.set({ navigation: null });
      const here = Math.hypot(player.position.x - leg.pier.x, player.position.z - leg.pier.z) < 8;
      if (here && leg.final && startNavigationTo(leg.final).ok) toast(`${leg.pier.name} 선착장에 도착했어요. ${leg.final.name}까지 걸어서 이어서 안내해요`);
      return;
    }
    navigationTick += dt;
    if (navigationTick < 0.2) return;
    navigationTick = 0;
    const progress = leg.told ? null : boatRoute.tick(taxi.pos, 0.2);
    const hud = boatGuideHud(taxi.pos, leg.pier, cam.yaw, Math.max(Math.abs(taxi.v), 6 * WORLD_SCALE), progress);
    if (hud.arrived && !leg.told) {
      leg.told = true; boatRoute.stop(); sfx.gold();
      // 자동 운항이면 배 대는 곳(바다면 고른 자리)까지 천천히 붙여 세움 (sailTo 는 다 오면 저절로 멈춤) → 다 대면 boatAutoDocked
      if (leg.automatic) { leg.docking = 0; const at = boatGuideTarget(leg.pier); taxi.sailTo(at.x, at.z); }
      else if (leg.pier.sea) { stopNavigation(); toast(`${leg.pier.name}에 도착했어요`); return; }
      else toast(`${leg.pier.name} 선착장이에요. E를 눌러 내려요`);
    }
    if (leg.docking !== undefined && leg.automatic) {
      leg.docking += 0.2;
      if (!taxi.goal || leg.docking > BOAT_DOCK_SECONDS) { boatAutoDocked(leg); return; }
    }
    ui.set({ navigation: { ...hud, automatic: !!leg.automatic } });
  }
  const BOAT_DOCK_SECONDS = 8; // 배 대기가 이보다 오래 걸리면(물가에 걸림) 그 자리에서 마침
  // 자동 운항으로 다 왔을 때: 바다면 그 자리에 멈추고 · 선착장이면 내려서 최종 목적지까지 자동으로 걸어감
  function boatAutoDocked(leg) {
    leg.automatic = false; leg.docking = undefined; taxi.goal = null;
    if (leg.pier.sea) { stopNavigation(); toast(`${leg.pier.name}에 도착했어요. 직접 운전하거나 지도에서 다음 곳을 골라요`); return; }
    const pier = taxi.nearPier();
    if (pier?.id !== leg.pier.id) { navigationTick = 1; toast(`${leg.pier.name} 선착장이에요. E를 눌러 내려요`); return; }
    stopNavigation(); leaveTaxiAt(pier);
    if (leg.final && startNavigationTo(leg.final, true).ok) toast(`${pier.name} 선착장에 내렸어요. ${leg.final.name}까지 자동으로 이어서 가요`);
    else toast(`${pier.name} 선착장에 내렸어요`);
  }
  // 수상택시 내리기: 섬(땅) 쪽을 보고 내림 · 카메라는 뒤에서 · 강원 아일랜드는 내리자마자 분수쇼 시작
  function leaveTaxiAt(pier) {
    if (taxi.own) { void leaveOwnBoatAt(pier); return; }
    leaveTaxiNow(pier);
  }
  // 내 보트에서 내리기: 서버가 선착장 근처인지 확인한 뒤에만 내림 (아니면 배에 그대로) · 보트는 그 선착장에 대 둠
  let ownBoatLeaving = false;
  async function leaveOwnBoatAt(pier) {
    if (ownBoatLeaving) return;
    ownBoatLeaving = true;
    try {
      const r = await ownBoat.disembark();
      if (!r.ok) { toast(r.message); return; }
      if (!taxi.riding) return;
      leaveTaxiNow(pier);
      taxi.setHull(null);
      void ownBoat.syncMoored();
      toast(`${pier.name} 선착장에 내 보트를 댔어요`);
    } finally { ownBoatLeaving = false; }
  }
  function leaveTaxiNow(pier) {
    const [x, z] = taxi.leave(pier);
    const face = Math.atan2(-pier.dir[0], -pier.dir[1]);
    player.position.set(x, world.groundY(x, z), z); player.rotation.set(0, face, 0); cam.yaw = face + Math.PI;
    net.warp('taxi'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
    if (pier.id === 'gangwon') world.gangwonShow?.restart();
    sfx.open();
  }
  // 수상택시 타기 · 물 건너(바다 한가운데) 가던 길이면 배 위에서도 도착 선착장(그 자리)까지 이어서 안내
  //  auto: 자동 이동으로 온 길이면 배도 자동 운항 → 다 오면 내려서 목적지까지 자동으로 걸어감
  function boardTaxi(pier, auto = false, own = null) {
    sfx.open(); taxi.board(pier, { own }); airborne = false; vy = 0;
    const pending = boatPending && performance.now() - boatPending.at < 15 * 60 * 1000 ? boatPending : null;
    boatPending = null;
    const leg = pending?.sea ? { pier: seaSpotPier(pending.sea), final: null }
      : boatLegFor({ piers: world.piers, from: pier, place: walkGuide.current?.place || null, ...(pending ? { hint: pending.pier, final: pending.final } : {}) });
    if (!leg) {
      toast(coarsePointer() ? '수상택시 출발! 조이스틱 위/아래 가속·브레이크/후진, 좌/우 조향 · ⚡ 가속 · 선착장 앞에서 내리기' : '수상택시 출발! W/S 가속·브레이크/후진 · A/D 조향 · Shift 가속 · Space 제동 · 선착장 앞에서 E 내리기');
      return;
    }
    stopNavigation(); startBoatGuide(leg);
    if (auto && boatRoute.path) {
      keys.clear(); stick = null;
      leg.automatic = true; boatPilot.reset();
      toast(`수상택시를 탔어요. ${boatGoalName(leg.pier)}까지 자동으로 가요. 운전 키를 누르면 직접 운전해요`);
    } else toast(auto && !boatRoute.path ? '물길을 찾지 못해 방향만 안내해요' : boardMessage(pier, leg.pier));
  }
  function updateNavigation(dt) {
    animateGuideMarks(dt);
    if (boatGuide) { updateBoatGuide(dt); return; }
    if (carNav.current) { updateCarNavigation(dt); return; }
    const navigation = walkGuide.current;
    if (!navigation) return;
    if (seated || standSlide) return;
    // 걷다가 내 차를 타면 같은 목적지로 차 길 안내를 이어 감 (자동 이동이었으면 자동 운전으로)
    if (car.driving) {
      const { place, automatic } = navigation;
      walkGuide.stop(); navigation.automatic = false;
      if (startCarNavigation(place, automatic).ok) toast('차에 탔어요. 차로 가는 길로 이어서 안내해요');
      else { stopNavigation(); }
      return;
    }
    if (taxi.riding || trainRide || car.driving) { stopNavigation(); toast('탑승하여 도보 안내를 종료했어요'); return; }
    navigationTick += dt; navigation.rerouteT += dt;
    if (navigationTick < 0.2) return;
    navigationTick = 0;
    const pos = player.position;
    let progress = routeProgress(navigation.path, pos);
    // 도착 = 바닥의 큰 원 안 (원 그림과 같은 반경) · 벽 너머로 원에 걸친 것은 도착이 아님
    const goal = walkGoal(navigation);
    if (insideGuideCircle(goal, goal.r, pos) && (clearSegment(navigationCanWalk, pos, goal) || progress.remaining <= goal.r * 1.3)) {
      const name = navigation.place.name, automatic = navigation.automatic;
      const pending = boatPending?.walkTo && Math.hypot(boatPending.walkTo.x - navigation.place.x, boatPending.walkTo.z - navigation.place.z) < 1 ? boatPending : null;
      const boatNext = pending && (pending.sea ? seaSpotPier(pending.sea) : world.piers?.find((p) => p.id === pending.pier));
      stopNavigation(); guideArrivedFx(goal.x, goal.z, goal.r);
      // 자동 이동으로 선착장까지 왔으면 수상택시도 저절로 타고 이어서 자동 운항 (섬 ↔ 섬 · 바다 한가운데)
      const departPier = boatNext && automatic && world.piers?.find((p) => p.id === pending.from);
      if (departPier) { boardTaxi(departPier, true); return; }
      toast(boatNext ? `${name}에 도착했어요! E로 수상택시를 타면 ${boatGoalName(boatNext)}까지 이어서 안내해요` : `${name}에 도착했어요!`, boatNext ? 4200 : undefined); return;
    }
    if (progress.offRoute > 3 && navigation.rerouteT >= 1) {
      navigation.rerouteT = 0;
      const path = walkGuide.reroute(pos);
      if (!path) { stopNavigation(); toast('현재 위치에서 이어지는 길을 찾지 못해 안내를 종료했어요'); return; }
      navigation.index = 1; progress = routeProgress(path, pos);
    }
    const dx = progress.next.x - pos.x, dz = progress.next.z - pos.z;
    ui.set({ navigation: { name: navigation.place.name, automatic: navigation.automatic, steps: Math.ceil(progress.remaining), secs: Math.max(1, Math.ceil(progress.remaining / (WALK_SPEED * ACTOR))),
      angle: Math.round((Math.atan2(dx, -dz) + cam.yaw) * 180 / Math.PI) } });
  }
  // 걷기 안내 도착 원: 걸어갈 수 있게 맞춘 목적지 둘레 (체크포인트는 그 반경)
  const walkGoal = (nav) => ({ x: nav.target.x, z: nav.target.z, r: guideArriveRadius('walk', nav.place.r) });
  const walkGuide = createNavigator({ canWalk: navigationCanWalk, route: guideRouteTo, draw: (path) => drawNavigationDots(path, null, 'navigation', walkGuide.current ? walkGoal(walkGuide.current) : null), clear: clearNavigationDots });
  // 배 위 물길 (boatRoute.js): 배 → 도착 선착장까지 물 위 반짝이는 꺾쇠 · 물가에서 여유 있게 (자동 운항이 걸리지 않게)
  const boatRoute = createBoatRouteGuide({ route: (from, to) => world.boatNav ? roomyBoatRoute(buildBoatRoute, world.boatNav, from, to) : null, draw: (path) => drawNavigationDots(path, BOAT_ROUTE_Y), clear: clearNavigationDots });
  // 배 자동 운항 (boatAutoSail.js): 물길 위 조금 앞의 점을 배 목적지로 · 손 운전과 같은 조종 · 충돌
  const boatPilot = createBoatAutoPilot();
  let boatRoomyNav = null, boatPilotPath = null;
  const boatRoomy = (x, z) => !!world.boatNav && (boatRoomyNav ||= roomyWater(world.boatNav))(x, z);
  function boatAutoSteer(dt) {
    if (boatGuide.docking !== undefined) return; // 다 와서 배 대는 중: sailTo 가 준 목적지 그대로
    const path = boatRoute.path;
    const target = path && boatAutoTarget(boatRoomy, path, taxi.pos);
    if (!target) { boatAutoStop('물길을 찾지 못해 자동 운항을 멈췄어요. 직접 운전해 주세요'); return; }
    if (path !== boatPilotPath) { boatPilotPath = path; boatPilot.reset(); } // 물길을 다시 찾으면 막힘 감시도 새로
    const { stuck } = boatPilot.tick(routeProgress(path, taxi.pos).remaining, dt);
    if (stuck) { boatAutoStop('물길이 막혀 자동 운항을 멈췄어요. 직접 운전하거나 목적지를 다시 골라 주세요'); return; }
    taxi.goal = target;
  }
  // 자동 운항만 끄고 뱃길 안내는 계속
  function boatAutoStop(message) {
    if (!boatGuide?.automatic) return;
    boatGuide.automatic = false; boatGuide.docking = undefined; taxi.goal = null;
    if (message) toast(message);
    navigationTick = 1; // 안내 표시를 바로 '직접 운전' 으로
  }
  const boatAutoManual = () => boatAutoStop('직접 운전으로 바꿨어요. 길 안내는 계속돼요');
  function startBoatGuide(leg) {
    boatGuide = leg; navigationTick = 1;
    boatRoute.start({ x: taxi.pos.x, z: taxi.pos.z }, boatGuideTarget(leg.pier));
  }
  function startBoatGuideTo(place, automatic = false, sea = false) {
    // 바다 한가운데면 그 자리 · 섬 안 목적지면 그 섬 선착장 · 본토면 목적지에서 가장 가까운 본토 선착장 (섬 선착장에 잘못 내리지 않게)
    const hint = sea ? null : arrivalPier(world.piers || [], GUIDE_ISLANDS, place)?.id || null;
    const leg = sea ? { pier: seaSpotPier(place), final: null } : boatLegFor({ piers: world.piers, place, hint });
    if (!leg) { toast('갈 선착장을 찾지 못했어요'); return { ok: false, reason: 'noPier' }; }
    stopNavigation(); boatPending = null;
    startBoatGuide(leg);
    cancelMapPick();
    if (ui.get().mapBig) toggleMap();
    canvas.focus({ preventScroll: true });
    keys.clear(); stick = null; taxi.goal = null;
    // 자동이동: 물길을 따라 알아서 운항 (자동 이동 잠금을 따른다 · 물길을 못 찾으면 안내만)
    if (automatic && boatRoute.path) {
      leg.automatic = true; boatPilot.reset();
      toast(`${boatGoalName(leg.pier)}까지 자동으로 가요. 운전 키를 누르면 직접 운전해요`);
    } else toast(automatic && !boatRoute.path ? '물길을 찾지 못해 방향만 안내해요' : boardMessage({ x: taxi.pos.x, z: taxi.pos.z }, leg.pier));
    return { ok: true, navigation: leg };
  }
  // 차 안내 도착 원: 차 길이 끝나는 도로 위 자리 둘레 (걷기보다 넓게)
  const carGoal = (nav) => { const end = nav.points.at(-1); return { x: end.x, z: end.z, r: guideArriveRadius('car', nav.place.r) }; };
  const carNav = createCarNavigator({ route: (from, to, opts) => buildDriveRoute(world.map, from, to, { canDrive: world.canDrive ? (x, z, r) => world.canDrive(x, z, r) : null, ...opts }), draw: (points) => drawNavigationDots(points, null, 'navigation', carNav.current ? carGoal(carNav.current) : null, CAR_GUIDE_ARROWS), clear: clearNavigationDots }); // 차 길 안내 (차도를 따라감 · 큰 화살표)
  const mctx = mm.getContext('2d');
  const mmv = { small: 2.2 * WORLD_SCALE, big: 1, // 작은 지도는 넓히기 전과 같은 넓이를 보여 줌
    cx: 0, cz: 0, freeCenter: false, target: null, pick: null }; // pick: 큰 지도에서 고른 목적지 후보
  const searchablePlaces = mapPlaces(world);
  // 지도의 주민 (걸어 다니니 부를 때마다 지금 자리) + 제자리에 서 있는 주민 (미니 놀이 주인 · 퀘스트 주민 · 농부 등)
  const mapNpcDots = () => [...npcMapDots(llmNpcs, npcNick), ...stationaryMapDots(world.interactables, { skip: new Set(llmNpcs.keys()), nickOf: npcNick })];
  const currentMapPlaces=()=>[...mapPlacesWithOwnedHomes(searchablePlaces,ownedMapHomes),...npcMapPlaces(mapNpcDots()),...friendMapPlaces(others.dots())];
  let mapFocus = null; // 지도에서 보기 (퀘스트 수첩): { x, z, label } · 큰 지도를 닫으면 사라짐
  // 미니맵 원본을 8배 선명하게 키운 그림 (원본이 바뀌면 다시 만듦)
  const MM_HI = 8;
  const MAP_ROAD_MIN = 1.2; // 지도에서 차도 선의 가장 얇은 두께 (CSS px)
  let mmHi = null, mmHiVersion = -1;
  function minimapHi() {
    if (mmHiVersion !== world.minimapVersion) { mmHi = upscaleMinimap(world.minimap, Math.log2(MM_HI)); mmHiVersion = world.minimapVersion; }
    return mmHi;
  }
  function sizeMinimap() {
    const img = world.minimap, big = ui.get().mapBig;
    const even = (v) => Math.round(v / 2) * 2; // 짝수 px: 가운데 정렬해도 0.5px 에 걸쳐 번지지 않게
    const scale = Number.parseFloat(getComputedStyle(mm.closest('#hud')).getPropertyValue('--hud-scale')) || 1;
    const w = even(big ? Math.max(120, Math.min(innerWidth / scale - 40, (innerHeight / scale - 190) * (img.width / img.height), 900)) : (innerWidth < 760 ? 108 : 160));
    const h = big ? even(w * img.height / img.width) : w;
    const dpr = Math.min(devicePixelRatio || 1, 2) * scale;
    mm.width = Math.round(w * dpr); mm.height = Math.round(h * dpr);
    mm.style.width = `${Math.round(w)}px`; mm.style.height = `${Math.round(h)}px`;
  }
  function toggleMap() {
    const big = !ui.get().mapBig;
    mapHover.clear();
    if(big) void refreshPropertyBuildings();
    keys.clear(); mmv.target = null; mmv.freeCenter = false; mmTap.cancel(); cancelMapPick();
    ui.set({ mapBig: big, mapSelection: null });
    if (big) { mmv.cx = player?.position.x || 0; mmv.cz = player?.position.z || 0; } else mapFocus = null;
    sizeMinimap();
  }
  function mmView() {
    const img = world.minimap, big = ui.get().mapBig;
    const zoom = big ? mmv.big : mmv.small, k = (mm.width / img.width) * zoom;
    let cx = big ? mmv.cx : player.position.x, cz = big ? mmv.cz : player.position.z;
    if (big && !mmv.freeCenter) {
      const hw = mm.width / 2 / k, hh = mm.height / 2 / k;
      cx = hw >= img.width / 2 ? img.width / 2 - HX : THREE.MathUtils.clamp(cx, -HX + hw, img.width - HX - hw);
      cz = hh >= img.height / 2 ? img.height / 2 - HZ : THREE.MathUtils.clamp(cz, -HZ + hh, img.height - HZ - hh);
      mmv.cx = cx; mmv.cz = cz;
    }
    return { k, cx, cz, zoom, big };
  }
  const mmWheel = (e) => {
    e.preventDefault(); e.stopPropagation();
    const v = mmView(), r = mm.getBoundingClientRect();
    const sx = (e.clientX - r.left) * (mm.width / r.width), sy = (e.clientY - r.top) * (mm.height / r.height);
    const wx = v.cx + (sx - mm.width / 2) / v.k, wz = v.cz + (sy - mm.height / 2) / v.k;
    const next = THREE.MathUtils.clamp(v.zoom * (e.deltaY < 0 ? 1.25 : 0.8), 1, 10 * WORLD_SCALE);
    if (v.big) { mmv.big = next; const k2 = (mm.width / world.minimap.width) * next; mmv.cx = wx - (sx - mm.width / 2) / k2; mmv.cz = wz - (sy - mm.height / 2) / k2; }
    else mmv.small = next;
  };
  // 작은 지도 + / − 단추: 휠과 같은 배율 · 같은 한계
  function zoomMinimap(dir) {
    if (ui.get().mapBig) return;
    mmv.small = THREE.MathUtils.clamp(mmv.small * (dir > 0 ? 1.25 : 0.8), 1, 10 * WORLD_SCALE);
    mmT = 0; // 다음 프레임에 바로 다시 그림
  }
  const mmTap = createTapTracker();
  function cancelMapPick() {
    if (!mmv.pick && !ui.get().mapPick) return;
    mmv.pick = null; ui.set({ mapPick: null });
  }
  // 큰 지도에서 누른 자리 → 걸을 수 있는 가까운 곳으로 맞춘 목적지 후보 (확인 전에는 안내하지 않음)
  //  둘레에 땅이 없는 바다 한가운데면 그 자리 그대로 · 수상택시로 가는 목적지 (mapPick.js isSeaPick)
  function pickMapPoint(clientX, clientY) {
    if (net.adminTeleportRequest) return;
    const at = mapToWorld(mmView(), mm, mm.getBoundingClientRect(), clientX, clientY);
    if (ui.get().account?.role === 'ADMIN') {
      const spot = adminTeleportAllowed() ? adminMapDestination(at, navigationCanWalk, adminBoatDestination) : null;
      mmv.target = null; mapFocus = null; keys.clear(); stick = null;
      mmv.pick = { clicked: at, spot, adminTeleport: true };
      ui.set({ mapSelection: null, mapPick: { adminTeleport: true, ...spot,
        error: !adminTeleportAllowed() ? i18n.t('adminMapTeleportBusy') : !spot ? i18n.t('adminMapTeleportNoLand') : null } });
      return;
    }
    const rect = mm.getBoundingClientRect();
    const place = pickMapPlace(currentMapPlaces(), at, 18 * mm.width / rect.width / mmView().k);
    if (place) { api.focusMapPlace(place.id); return; }
    const walk = nearestWalkable(navigationCanWalk, at.x, at.z);
    const spot = isSeaPick(world.boatNav, at, walk) ? { x: at.x, z: at.z, snapped: false, sea: true } : walk;
    mmv.target = null; mapFocus = null;
    mmv.pick = { clicked: at, spot };
    ui.set({ mapSelection: null, mapPick: spot ? { x: spot.x, z: spot.z, name: spot.sea ? SEA_SPOT_NAME : '선택한 위치', snapped: spot.snapped, sea: !!spot.sea }
      : { error: '그 근처에는 걸어갈 수 있는 길이 없어요. 도로나 공원 쪽을 눌러 주세요' } });
  }
  function confirmMapPick(automatic = false) {
    if (mmv.pick?.adminTeleport) return false;
    const spot = mmv.pick?.spot;
    if (!spot) return false;
    const result = startNavigationTo({ x: spot.x, z: spot.z, name: spot.sea ? SEA_SPOT_NAME : '선택한 위치', sea: !!spot.sea }, automatic);
    // 길이 이어지지 않으면 후보를 남겨 둔 채 이유를 보여 줌
    if (!result.ok && mmv.pick?.spot === spot) ui.set({ mapPick: { ...ui.get().mapPick, error: NAVIGATION_FAIL[result.reason] || '지금은 길 안내를 시작할 수 없어요' } });
    return result.ok;
  }
  const mmDown = (e) => { if (mmTap.down(e)) { try { mm.setPointerCapture(e.pointerId); } catch { /* 무시 */ } } };
  function adminTeleportAllowed() {
    return canAdminMapTeleport({ role: ui.get().account?.role, mode,
      blocked: !!(homePlacing || car.driving || ride.riding || taxi.riding || trainRide || subway || seaFishing.active || seated || standSlide || tour || cab || dialog || ride.asking) });
  }
  function adminBoatDestination(x, z) {
    const open = (px,pz) => !!world.boatNav?.(px,pz) && world.map.tile[world.map.i(...world.map.t(px,pz))] !== TILE.BRIDGE;
    return roomyWater(open,1.4)(x,z) && !taxi.underLow(x,z) && !(world.bridgePiers || []).some(p => Math.hypot(p.x-x,p.z-z)<p.r+1.5);
  }
  async function confirmAdminMapTeleport() {
    const pick = mmv.pick;
    if (!pick?.adminTeleport || !pick.spot || !adminTeleportAllowed() || net.adminTeleportRequest) return false;
    const spot = adminMapDestination(pick.spot, navigationCanWalk, adminBoatDestination);
    if (!spot || spot.snapped || !!spot.sea !== !!pick.spot.sea) {
      ui.set({ mapPick: { ...ui.get().mapPick, error: i18n.t('adminMapTeleportNoLand') } });
      return false;
    }
    const session = save.playerId, actor = player;
    const y = spot.sea ? -0.42 : world.walkY ? world.walkY(spot.x, spot.z, world.groundY(spot.x, spot.z)) : world.groundY(spot.x, spot.z);
    keys.clear(); stick = null; stopFollow(); stopNavigation();
    ui.set({ mapPick: { ...ui.get().mapPick, busy: true, error: null } });
    const result = await net.adminTeleport({ x: spot.x, y, z: spot.z, sea: !!spot.sea });
    if (session !== save.playerId || actor !== player || mode !== 'world') return false;
    if (!result.ok || ![result.x, result.y, result.z].every(Number.isFinite) || !!result.sea !== !!spot.sea) {
      if (mmv.pick === pick) ui.set({ mapPick: { ...ui.get().mapPick, busy: false, error: i18n.t('adminMapTeleportFailed') } });
      return false;
    }
    player.position.set(result.x, result.y, result.z); airborne = false; vy = 0;
    if (result.sea) {
      taxi.setHull(null); const b = taxi.boardAt(result.x,result.z);
      player.position.set(b.x, b.y, b.z - 0.55); player.scale.setScalar(ACTOR); yaw = b.heading;
    }
    keys.clear(); stick = null; nearest = null;
    cancelMapPick();
    if (ui.get().mapBig) toggleMap();
    snapCamera(); net.forget(); net.forcePose();
    canvas.focus({ preventScroll: true }); sfx.open(); toast(i18n.t('adminMapTeleportDone'));
    return true;
  }
  const mmMove = (e) => {
    const d = mmTap.move(e); if (!d) return;
    if (ui.get().mapBig) { const v = mmView(), r = mm.getBoundingClientRect(); mmv.cx -= d.dx * (mm.width / r.width) / v.k; mmv.cz -= d.dy * (mm.height / r.height) / v.k; }
  };
  const mmUp = (e) => {
    const release = mmTap.up(e), action = mapTapAction(ui.get().mapBig, release);
    if (action === 'open') toggleMap();
    else if (action === 'pick' && mode === 'world') pickMapPoint(release.x, release.y);
  };
  const mmCancel = () => mmTap.cancel();
  mm.addEventListener('wheel', mmWheel, { passive: false });
  mm.addEventListener('pointerdown', mmDown);
  mm.addEventListener('pointermove', mmMove);
  mm.addEventListener('pointerup', mmUp);
  mm.addEventListener('pointercancel', mmCancel);
  const mapHover = attachMinimapHover(mm);
  // 지도 색(CSS 변수)은 낮·밤에만 바뀜: 매 프레임 getComputedStyle 로 스타일 계산을 부르지 않고 가끔만 읽음
  // 매 프레임 새로 만들지 않고 다시 씀 (달릴 때 GC 로 끊기지 않게)
  const _camGoal = new THREE.Vector3(), _mv = new THREE.Vector3();
  // 작은 지도는 1/MM_FPS 초마다만 다시 그림 (큰 지도는 끌고 확대하니 매 프레임)
  let mmT = 0;
  function tickMinimap(dt) {
    mmT -= dt;
    if (mmT > 0 && !ui.get().mapBig) return;
    mmT = 1 / MM_FPS;
    drawMinimap();
  }
  let mmCss = null, mmCssT = 0;
  function minimapColors() {
    const now = performance.now();
    if (!mmCss || now - mmCssT > 3000) { // getComputedStyle 은 스타일 계산을 강제하므로 드물게
      const css = getComputedStyle(document.body);
      mmCss = { sea: css.getPropertyValue('--mm-sea') || '#36b2e0' };
      mmCssT = now;
    }
    return mmCss;
  }
  function drawMinimap() {
    const W = mm.width, H = mm.height, img = world.minimap, dpr = W / parseFloat(mm.style.width || W);
    const { k, cx, cz, zoom, big } = mmView();
    const sx = (x) => W / 2 + (x - cx) * k, sy = (z) => H / 2 + (z - cz) * k;
    const showNames = big || zoom >= 5 * WORLD_SCALE;
    const hoverMarkers = [];
    const hover = (name, kind, x, y, radius = 7 * dpr) => {
      if (x >= 0 && y >= 0 && x <= W && y <= H) hoverMarkers.push({ name, kind, x, y, radius });
    };
    const css = minimapColors();
    mctx.fillStyle = css.sea; mctx.fillRect(0, 0, W, H);
    // 선명한 그림을 2배 넘게 늘려야 할 만큼 확대하면 흐리게 섞지 않고 또렷하게
    mctx.imageSmoothingEnabled = k / MM_HI < 2; mctx.imageSmoothingQuality = 'high';
    // 큰 원본(수천 px) 전체를 매 프레임 줄여 그리지 않고, 지도 칸에 보이는 부분만 잘라 그림
    const hi = minimapHi(), dx = sx(-HX), dy = sy(-HZ), dw = img.width * k, dh = img.height * k;
    const x0 = Math.max(0, dx), y0 = Math.max(0, dy), x1 = Math.min(W, dx + dw), y1 = Math.min(H, dy + dh);
    if (x1 > x0 && y1 > y0) {
      const fx = hi.width / dw, fy = hi.height / dh;
      mctx.drawImage(hi, (x0 - dx) * fx, (y0 - dy) * fy, (x1 - x0) * fx, (y1 - y0) * fy, x0, y0, x1 - x0, y1 - y0);
    }
    mctx.imageSmoothingEnabled = true;
    // 시멘트 차도: roads.json 곡선 중심선을 선으로 (아주 작게 보일 때도 MAP_ROAD_MIN px 는 보이게)
    if (world.mapRoads) {
      mctx.save(); mctx.setTransform(k, 0, 0, k, W / 2 - cx * k, H / 2 - cz * k); mctx.lineJoin = 'round';
      for (const r of world.mapRoads) { mctx.strokeStyle = r.color; mctx.lineCap = r.cap; mctx.lineWidth = Math.max(r.width, (MAP_ROAD_MIN * dpr) / k); mctx.stroke(r.path); }
      mctx.restore();
    }
    const navigation = walkGuide.current ?? carNav.current; // 걷기 · 차 길 안내 둘 다 path 를 가짐
    if (navigation) {
      mctx.strokeStyle = '#007f96'; mctx.lineWidth = (big ? 4 : 3) * dpr; mctx.lineJoin = 'round';
      mctx.beginPath();
      navigation.path.forEach((p, i) => i ? mctx.lineTo(sx(p.x), sy(p.z)) : mctx.moveTo(sx(p.x), sy(p.z)));
      mctx.stroke();
    }
    // 지도보다 완만하게 확대해 전체 보기의 가독성과 최대 배율의 적당한 크기를 함께 유지한다.
    const labelScale = Math.pow(zoom, 0.25), labelUnit = labelScale * dpr;
    const font = (px) => `${px * labelUnit}px ${FONT}`; // 주민 이름 · 지명: Jua 에 없는 글자는 Gowun Dodum
    const mapLabels = [];
    const label = (txt, x, y, col, options = {}) => mapLabels.push({ txt, x, y, col, size: 12, stroke: 'rgba(255,250,234,0.95)', ...options });
    mctx.textAlign = 'center';
    for (const l of world.landmarkPins) {
      if(ownedMapHomes.some(home=>home.placed&&(l.id===`property-${home.parcelCode}`||(home.buildingCode&&l.id===`residence-${home.buildingCode}`)))) continue;
      if (!showNames && !l.mapPriority && !l.major) continue; // 작은 지도는 기존 주요 구조물 표식을 유지
      const x = sx(l.x), y = sy(l.z);
      if (x < -40 || y < -20 || x > W + 40 || y > H + 20) continue;
      hover(l.name || l.mapLabel, '구조물', x, y);
      const strong = !!l.mapPriority; // 지도에서 꼭 보여야 하는 곳은 점도 조금 크게 · 테두리
      mctx.fillStyle = '#ff8fa3'; mctx.beginPath(); mctx.arc(x, y, (strong ? 4 : 2.6) * dpr, 0, 7); mctx.fill();
      if (strong) { mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr; mctx.stroke(); }
      if (showNames) label(l.mapLabel || l.name, x, y - 6 * labelUnit, '#6b4f2e', strong ? { priority: l.mapPriority } : {});
    }
    // 초록 순환열차 선로
    const rail = world.railway;
    if (rail) {
      mctx.strokeStyle = '#3cb44a'; mctx.lineWidth = (big ? 3 : 2.5) * dpr; mctx.lineJoin = 'round';
      mctx.beginPath();
      for (let i = 0; i <= rail.n; i += 2) { const s = rail.s[i % rail.n]; i ? mctx.lineTo(sx(s.x), sy(s.z)) : mctx.moveTo(sx(s.x), sy(s.z)); }
      mctx.stroke();
    }
    // 미니게임 노란 별: 해금 전 등급(C/B/A)은 회색 별 · 이미 해 본 게임은 흐리게
    mctx.save(); mctx.textBaseline = 'middle'; mctx.lineJoin = 'round';
    for (const it of world.interactables) {
      if (it.kind !== 'minigame') continue;
      const x = sx(it.x), y = sy(it.z);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      hover(it.label || it.game, '미니게임', x, y);
      const r = (big ? 7 : 5) * dpr * (mapStarPulse ? 1.35 + Math.sin(mapStarPulse * 5) * 0.2 : 1); // 첫 튜토리얼 지도 장면: 별이 통통
      mctx.globalAlpha = playedGames.has(it.game) ? 0.45 : 1;
      mctx.fillStyle = '#ffd166'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr;
      starPath(mctx, x, y, r * 1.35, r * 0.6); mctx.fill(); mctx.stroke();
      mctx.strokeStyle = '#d99a1e'; mctx.lineWidth = 0.8 * dpr; mctx.stroke();
    }
    mctx.restore();
    // 선착장: 파란 동그라미 + 흰 닻
    for (const p of world.piers) {
      const x = sx(p.x), y = sy(p.z), r = (showNames ? 6.5 : 5) * dpr;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      hover(`${p.name} 선착장`, '선착장', x, y);
      mctx.fillStyle = '#2f7fd8'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr;
      mctx.beginPath(); mctx.arc(x, y, r, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
      mctx.save(); mctx.strokeStyle = '#fff'; mctx.lineWidth = Math.max(1, r * 0.17); mctx.lineCap = 'round';
      mctx.beginPath(); mctx.arc(x, y - r * 0.5, r * 0.16, 0, Math.PI * 2); // 고리
      mctx.moveTo(x, y - r * 0.34); mctx.lineTo(x, y + r * 0.58); // 자루
      mctx.moveTo(x - r * 0.3, y - r * 0.14); mctx.lineTo(x + r * 0.3, y - r * 0.14); // 가로대
      mctx.moveTo(x - r * 0.52, y + r * 0.12); mctx.arc(x, y + r * 0.12, r * 0.52, Math.PI, 0, true); // 아래 갈고리
      mctx.stroke(); mctx.restore();
      if (showNames) label(`${p.name} 선착장`, x, y + 16 * labelUnit, '#23607A');
    }
    for (const s of world.stations) {
      const x = sx(s.x), y = sy(s.z);
      hover(`${s.name}역`, '역', x, y);
      mctx.fillStyle = LINE2; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr;
      mctx.beginPath(); mctx.arc(x, y, (showNames ? 5 : 3.5) * dpr, 0, 7); mctx.fill(); mctx.stroke();
      if (showNames) label(`${s.name}역`, x, y + 16 * labelUnit, '#2f7a3a');
    }
    if (big) {
      for (const g of world.guLabels) label(g.name, sx(g.x), sy(g.z) + 16 * labelUnit, '#ffffff', { size: 14, stroke: 'rgba(107,79,46,0.85)', priority: 2, offRoad: true });
    }
    const npcDots = mapNpcDots();
    if (mmv.target?.npc) { // 고른 주민이 걸어가면 빨간 표시도 따라감
      const d = npcDots.find((n) => n.code === mmv.target.npc);
      if (d) { mmv.target.x = d.x; mmv.target.z = d.z; }
    }
    const boatPier = boatGuide && { x: boatGuide.pier.boatAt?.[0] ?? boatGuide.pier.x, z: boatGuide.pier.boatAt?.[1] ?? boatGuide.pier.z, name: boatGoalName(boatGuide.pier) };
    if (boatPier && taxi.riding) { // 배 위 안내: 배 → 도착 선착장 점선
      mctx.save(); mctx.strokeStyle = '#007f96'; mctx.lineWidth = (big ? 3 : 2) * dpr; mctx.setLineDash([6 * dpr, 5 * dpr]);
      const line = boatRoute.path || [taxi.pos, boatPier]; // 물길이 있으면 물길을 따라
      mctx.beginPath(); mctx.moveTo(sx(taxi.pos.x), sy(taxi.pos.z)); for (const p of line.slice(1)) mctx.lineTo(sx(p.x), sy(p.z)); mctx.stroke(); mctx.restore();
    }
    const otherDots = others.dots();
    refreshFriendTarget(mmv.target, otherDots); // 검색으로 찾은 친구는 움직이는 자리를 따라간다
    const mapTarget = mmv.target || navigation?.place || boatPier;
    if (mapTarget?.friend) { // 찾은 친구: 커졌다 작아지는 민트색 고리가 반짝여서 어디 있는지 바로 보인다
      const x = sx(mapTarget.x), y = sy(mapTarget.z), t = friendBlink(performance.now());
      mctx.save();
      mctx.strokeStyle = `rgba(20,184,166,${(0.95 - 0.65 * t).toFixed(3)})`; mctx.fillStyle = `rgba(20,184,166,${(0.35 - 0.25 * t).toFixed(3)})`; mctx.lineWidth = 3 * dpr;
      mctx.beginPath(); mctx.arc(x, y, (11 + 9 * t) * dpr, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
      mctx.strokeStyle = `rgba(255,255,255,${(0.4 + 0.6 * t).toFixed(3)})`; mctx.lineWidth = 2 * dpr;
      mctx.beginPath(); mctx.arc(x, y, 8 * dpr, 0, Math.PI * 2); mctx.stroke();
      mctx.restore();
      if (big) label(`${mapTarget.name} · 친구`, x, y - 21 * labelUnit, '#087F74', { priority: 6 });
    } else if (mapTarget) {
      const x = sx(mapTarget.x), y = sy(mapTarget.z);
      mctx.strokeStyle = '#e14e57'; mctx.fillStyle = 'rgba(225,78,87,0.18)'; mctx.lineWidth = 3 * dpr;
      mctx.beginPath(); mctx.arc(x, y, 13 * dpr, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
      mctx.fillStyle = '#e14e57'; mctx.beginPath(); mctx.arc(x, y, 4 * dpr, 0, Math.PI * 2); mctx.fill();
      if (big&&!ownedMapHomes.some(home=>home.id===mapTarget.id)) label(mapTarget.name, x, y - 21 * labelUnit, '#b32a36', { priority: 4 });
    }
    // 이야기 퀘스트의 남은 목표 장소 (초록 마름모 · 밤 전용은 보라)
    for (const g of story.targets()) {
      const x = sx(g.x), y = sy(g.z), r = (big ? 6 : 4.5) * dpr;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      mctx.fillStyle = g.nightOnly ? '#a99cff' : '#3cb46e'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr;
      mctx.beginPath(); mctx.moveTo(x, y - r); mctx.lineTo(x + r, y); mctx.lineTo(x, y + r); mctx.lineTo(x - r, y); mctx.closePath(); mctx.fill(); mctx.stroke();
      if (showNames) label(g.label, x, y - r - 4 * labelUnit, '#22744a', { priority: 3 });
    }
    // 지금 편지 목적지: 빨간 동그라미 + 흰 '!' · 동그란 작은 지도 밖이면 안쪽 가장자리에 빨간 화살표
    const letterGoal = letterMapGoal();
    if (letterGoal) {
      const x = sx(letterGoal.x), y = sy(letterGoal.z), r = (big ? 9 : 7) * dpr;
      const edge = big ? null : minimapEdgeArrow(W / 2, H / 2, Math.min(W, H) / 2 - 9 * dpr, x, y);
      mctx.save();
      if (edge) {
        mctx.translate(edge.x, edge.y); mctx.rotate(edge.angle);
        mctx.fillStyle = '#e14e57'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr; mctx.lineJoin = 'round';
        mctx.beginPath(); mctx.moveTo(6 * dpr, 0); mctx.lineTo(-5 * dpr, -6 * dpr); mctx.lineTo(-2.5 * dpr, 0); mctx.lineTo(-5 * dpr, 6 * dpr); mctx.closePath();
        mctx.fill(); mctx.stroke();
      } else if (x > -20 && y > -20 && x < W + 20 && y < H + 20) {
        mctx.fillStyle = '#e14e57'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2 * dpr;
        mctx.beginPath(); mctx.arc(x, y, r, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
        mctx.fillStyle = '#fff'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
        mctx.font = `bold ${r * 1.45}px sans-serif`; mctx.fillText('!', x, y + r * 0.06);
      }
      mctx.restore();
    }
    // 다른 주민들: 친구는 민트색 이중 표식과 이름으로 작은 지도에서도 바로 구분한다.
    for (const o of otherDots) {
      const x = sx(o.x), y = sy(o.z);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      hover(o.name, o.friend ? '친구' : '플레이어', x, y);
      const radius = (o.friend ? (big ? 6 : 5) : (big ? 4.5 : 3.5)) * dpr;
      if (o.friend) {
        mctx.fillStyle = 'rgba(20,184,166,0.22)'; mctx.beginPath(); mctx.arc(x, y, radius + 4 * dpr, 0, 7); mctx.fill();
      }
      mctx.fillStyle = o.friend ? '#14B8A6' : '#B57EDC'; mctx.strokeStyle = '#fff'; mctx.lineWidth = (o.friend ? 2 : 1.5) * dpr;
      mctx.beginPath(); mctx.arc(x, y, radius, 0, 7); mctx.fill(); mctx.stroke();
      if (mmv.target?.friend === o.name) continue; // 찾은 친구 이름은 반짝이는 고리 위에 이미 적었다
      if (o.friend || showNames) label(o.friend ? `${o.name} · 친구` : o.name, x, y - (o.friend ? 11 : 8) * labelUnit,
        o.friend ? '#087F74' : '#6E4A99', { priority: o.friend ? 5 : 0 });
    }
    // 섬 주민(NPC): 초록 사람 모양 (다른 플레이어 보라 점과 구별) · 이름은 큰 지도에서만
    for (const d of npcDots) {
      const x = sx(d.x), y = sy(d.z), r = (big ? 3 : 2.3) * dpr;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      hover(d.label, 'NPC', x, y);
      mctx.fillStyle = '#2E9E5B'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5 * dpr;
      mctx.beginPath(); mctx.arc(x, y - r * 0.9, r, 0, 7); mctx.fill(); mctx.stroke(); // 머리
      mctx.beginPath(); mctx.ellipse(x, y + r * 1.3, r * 1.25, r * 1.1, 0, Math.PI, 0); mctx.closePath(); mctx.fill(); mctx.stroke(); // 어깨
      if (big && mmv.target?.npc !== d.code) label(d.label, x, y - r * 2.4 - 4 * labelUnit, '#1F6E3F', { priority: 1, offRoad: true });
    }
    // 지도에서 보기: 콕 찍은 핀 + 이름 (살짝 콩콩)
    if (mapFocus) {
      const x = sx(mapFocus.x), y = sy(mapFocus.z), bob = Math.sin(performance.now() / 180) * 2 * dpr, r = 7 * dpr;
      mctx.fillStyle = 'rgba(224,98,138,0.25)'; mctx.beginPath(); mctx.ellipse(x, y, r * 1.6, r * 0.7, 0, 0, 7); mctx.fill();
      mctx.fillStyle = '#E0628A'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2 * dpr;
      mctx.beginPath(); mctx.moveTo(x, y + bob); mctx.arc(x, y - r * 1.8 + bob, r, Math.PI * 0.75, Math.PI * 2.25); mctx.closePath(); mctx.fill(); mctx.stroke();
      mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(x, y - r * 1.8 + bob, r * 0.38, 0, 7); mctx.fill();
      label(mapFocus.label, x, y - r * 3.3 + bob, '#C2416B', { priority: 4 });
    }
    // 지도를 눌러 고른 목적지 후보: 파란 핀 (걷지 못하는 곳을 눌렀으면 누른 자리에서 맞춘 자리까지 점선)
    if (big && mmv.pick) {
      const { clicked, spot } = mmv.pick, r = 7 * dpr;
      if (!spot || spot.snapped) {
        mctx.strokeStyle = spot ? '#1f6fd1' : '#e14e57'; mctx.lineWidth = 2 * dpr; mctx.setLineDash([4 * dpr, 3 * dpr]);
        mctx.beginPath(); mctx.arc(sx(clicked.x), sy(clicked.z), 5 * dpr, 0, 7);
        if (spot) { mctx.moveTo(sx(clicked.x), sy(clicked.z)); mctx.lineTo(sx(spot.x), sy(spot.z)); }
        mctx.stroke(); mctx.setLineDash([]);
      }
      if (spot) {
        const x = sx(spot.x), y = sy(spot.z);
        mctx.fillStyle = 'rgba(31,111,209,0.25)'; mctx.beginPath(); mctx.ellipse(x, y, r * 1.6, r * 0.7, 0, 0, 7); mctx.fill();
        mctx.fillStyle = '#1f6fd1'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2 * dpr;
        mctx.beginPath(); mctx.moveTo(x, y); mctx.arc(x, y - r * 1.8, r, Math.PI * 0.75, Math.PI * 2.25); mctx.closePath(); mctx.fill(); mctx.stroke();
        mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(x, y - r * 1.8, r * 0.38, 0, 7); mctx.fill();
        label(spot.sea ? '바다 위' : '선택한 위치', x, y - r * 3.3, '#1a4f94', { priority: 4 });
      }
    }
    drawOwnedPropertyMapMarkers(mctx,ownedMapHomes,{sx,sy,width:W,height:H,dpr,big,label});
    // 내 위치는 항상 맨 위에, 작은 지도에서도 식별할 수 있는 최소 크기로 표시한다.
    const meX = sx(player.position.x), meY = sy(player.position.z);
    const meScale = (big ? 1 : 0.8) * Math.pow(zoom, 0.1);
    const meRadius = 13 * meScale * dpr;
    hover(S.name || '나', '내 위치', meX, meY, meRadius);
    for (const home of ownedMapHomes) if (home.placed) hover(home.name || '내 집', '내 집', sx(home.x), sy(home.z));
    mapHover.setMarkers(hoverMarkers, !big);
    // 차도 선 위인지 (차도를 그린 것과 같은 변환 · 두께)
    const onRoad = (px, py) => {
      if (!world.mapRoads) return false;
      mctx.save(); mctx.setTransform(k, 0, 0, k, W / 2 - cx * k, H / 2 - cz * k);
      let hit = false;
      for (const r of world.mapRoads) { mctx.lineWidth = Math.max(r.width, (MAP_ROAD_MIN * dpr) / k); if (mctx.isPointInStroke(r.path, px, py)) { hit = true; break; } }
      mctx.restore();
      return hit;
    };
    const measuredLabels = mapLabels.map((item) => {
      mctx.font = font(item.size);
      const halfWidth = mctx.measureText(item.txt).width / 2 + 3 * labelUnit;
      const measured = { ...item, bounds: { left: item.x - halfWidth, right: item.x + halfWidth,
        top: item.y - (item.size + 3) * labelUnit, bottom: item.y + 5 * labelUnit } };
      return item.offRoad ? nudgeOffRoads(measured, onRoad) : measured; // 구 · 주민 이름이 차도 선에 가리지 않게
    });
    const meSpace = 36 * meScale * dpr;
    const reserved = [{ left: meX - meSpace, right: meX + meSpace,
      top: meY - (big ? 53 : 21) * meScale * dpr, bottom: meY + 21 * meScale * dpr }];
    for (const item of layoutMinimapLabels(measuredLabels, W, H, reserved)) {
      mctx.font = font(item.size); mctx.lineWidth = 3 * labelUnit; mctx.strokeStyle = item.stroke;
      mctx.strokeText(item.txt, item.x, item.y); mctx.fillStyle = item.col; mctx.fillText(item.txt, item.x, item.y);
    }
    mctx.save(); mctx.translate(meX, meY); mctx.scale(dpr * meScale, dpr * meScale);
    // 보는 방향 부채꼴 (약 70° · 화살표와 같은 방향) — 내 표식 뒤에
    mctx.save(); mctx.rotate(-yaw + Math.PI);
    const cone = mctx.createRadialGradient(0, 0, 8, 0, 0, 46);
    cone.addColorStop(0, 'rgba(255,149,0,0.42)'); cone.addColorStop(1, 'rgba(255,149,0,0)');
    mctx.fillStyle = cone;
    mctx.beginPath(); mctx.moveTo(0, 0); mctx.arc(0, 0, 46, -Math.PI / 2 - VIEW_CONE / 2, -Math.PI / 2 + VIEW_CONE / 2); mctx.closePath(); mctx.fill();
    mctx.restore();
    mctx.fillStyle = 'rgba(19,93,230,0.2)';
    mctx.beginPath(); mctx.arc(0, 0, 21, 0, Math.PI * 2); mctx.fill();
    mctx.shadowColor = 'rgba(8,32,78,0.55)'; mctx.shadowBlur = 5 * dpr; mctx.shadowOffsetY = 2 * dpr;
    mctx.fillStyle = '#135de6'; mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 3;
    mctx.beginPath(); mctx.arc(0, 0, 13, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
    mctx.shadowColor = 'transparent'; mctx.shadowBlur = 0; mctx.shadowOffsetY = 0;
    mctx.rotate(-yaw + Math.PI);
    mctx.fillStyle = '#ffffff'; mctx.strokeStyle = '#12336b'; mctx.lineWidth = 1; mctx.lineJoin = 'round';
    mctx.beginPath(); mctx.moveTo(0, -8); mctx.lineTo(6.5, 6); mctx.lineTo(0, 3); mctx.lineTo(-6.5, 6); mctx.closePath(); mctx.fill(); mctx.stroke();
    mctx.restore();
    if (big && meX >= 0 && meX <= W && meY >= 0 && meY <= H) {
      // 주변 지명이 많아도 이름표 안으로 비치지 않게 불투명한 바탕에 그린다.
      mctx.save(); mctx.font = `${13 * meScale * dpr}px ${FONT}`;
      const pad = 10 * meScale * dpr, h = 26 * meScale * dpr;
      const w = mctx.measureText('내 위치').width + pad * 2, edge = 3 * dpr;
      const x = Math.max(edge, Math.min(W - w - edge, meX - w / 2));
      const above = meY - meRadius - h - 7 * dpr;
      const y = above >= edge ? above : Math.min(H - h - edge, meY + meRadius + 7 * dpr);
      mctx.fillStyle = '#12336b'; mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 2 * dpr;
      mctx.beginPath(); mctx.roundRect(x, y, w, h, h / 2); mctx.fill(); mctx.stroke();
      mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillStyle = '#ffffff';
      mctx.fillText('내 위치', x + w / 2, y + h / 2); mctx.restore();
    }
  }

  // ---------- 시작 화면 카메라 장면 ----------
  function pinNear(words) {
    for (const w of words) { const p = world.landmarkPins.find((l) => l.name.includes(w)); if (p) return p; }
    return null;
  }
  const SHOTS = (() => {
    const sp = world.spawn;
    const near = (list) => list.reduce((b, it) => (!b || Math.hypot(it.x - sp.x, it.z - sp.z) < Math.hypot(b.x - sp.x, b.z - sp.z) ? it : b), null);
    const tower = pinNear(['남산', 'N서울', '타워']);
    const river = world.piers?.find((p) => p.id === 'ichon') || pinNear(['한강', '반포', '여의도']);
    const game = near(world.interactables.filter((i) => i.kind === 'minigame'));
    // 광화문 북쪽 하늘에서 남산 쪽을 내려다보는 장면부터 (남산타워가 카메라를 가리지 않게)
    return {
      home: { x: sp.x, z: sp.z + 4, r: 26, h: 16, ly: 1, a: Math.PI },
      seoul: { x: tower?.x ?? sp.x, z: tower?.z ?? sp.z, r: 24, h: 15, ly: 4, a: Math.PI * 0.75 },
      river: { x: river?.x ?? sp.x, z: river?.z ?? sp.z, r: 24, h: 12, ly: 0, a: Math.PI },
      games: { x: game?.x ?? sp.x, z: game?.z ?? sp.z, r: 11, h: 6, ly: 1, a: Math.PI * 0.85 },
      friends: { x: sp.x, z: sp.z, r: 10, h: 4.5, ly: 1.4, a: 0 },
    };
  })();
  function titleShot(key, snap = false) {
    Object.assign(shot, SHOTS[key] || SHOTS.home);
    if (snap) Object.assign(tcam, { x: shot.x, z: shot.z, r: shot.r * 1.6, h: shot.h * 1.7, ly: shot.ly, a: shot.a });
  }
  titleShot('home', true);

  const makeYaw = 0; // 무대 캐릭터는 카메라(+z) 쪽을 봄

  // ---------- 루프 ----------
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = camera.aspect < 0.9 ? 62 : 46; camera.updateProjectionMatrix();
    for (const g of Object.values(games)) g.resize(w / h);
    interior?.resize(w / h);
    tryRoom?.resize(w / h);
    if (decorRoom) { decorRoom.resize(w / h); decorRoom.aim(shopInset()); }
    workshop?.resize(w / h);
    stage.resize(w / h);
    sizeMinimap();
  }
  addEventListener('resize', resize);
  resize();

  const timer = new THREE.Timer();
  timer.connect(document);
  let raf = 0, shadowKey = NaN, shadowFrame = 0;
  const titleFocus = new THREE.Vector3();
  const horizonSphere = new THREE.Sphere(), horizonCandidates = [], horizonHidden = [];
  let horizonAt = -Infinity, horizonX = NaN, horizonZ = NaN;
  function refreshHorizonCandidates(focus) {
    if (mode !== 'world' || !focus) {
      horizonCandidates.length = 0;
      horizonAt = -Infinity;
      return;
    }
    const now = performance.now();
    if (now - horizonAt < 500 && Math.hypot(focus.x - horizonX, focus.z - horizonZ) < 5) return;
    horizonAt = now; horizonX = focus.x; horizonZ = focus.z;
    horizonCandidates.length = 0;
    world.scene.updateMatrixWorld(true);
    world.scene.traverse((object) => {
      if (!object.isMesh && !object.isLine && !object.isPoints) return;
      if (distanceCullExemptMeshes.has(object) || isWorldSkyObject(object)) return;
      const sphere = object.isInstancedMesh
        ? (object.boundingSphere || (object.computeBoundingSphere(), object.boundingSphere))
        : (object.geometry.boundingSphere || (object.geometry.computeBoundingSphere(), object.geometry.boundingSphere));
      if (!sphere) return;
      horizonSphere.copy(sphere).applyMatrix4(object.matrixWorld);
      if (beyondDistance(horizonSphere.center.x, horizonSphere.center.z, horizonSphere.radius, focus.x, focus.z, WORLD_RENDER_DISTANCE)) {
        horizonCandidates.push(object);
      }
    });
  }
  // 휘는 지평선으로 화면에 가라앉아 들어오는 먼 메시: 그리는 동안만 절두체 컬링을 끔 (bentCulling.js)
  //  쪼갠 큰 메시 · 나무 구역은 world.bendChunks 가 경계 구를 늘려 이미 맞음 · 나머지(랜드마크 · 소품 · 주민)는 여기서
  const bendCandidates = [], bendShown = [], bendFrustum = new THREE.Frustum(), bendMatrix = new THREE.Matrix4(), bendWorld = new THREE.Sphere();
  let bendAt = -Infinity;
  function revealBentMeshes() {
    const curve = U.uCurve.value;
    if (!curve) return;
    const now = performance.now();
    if (now - bendAt >= 500) {
      bendAt = now; bendCandidates.length = 0;
      world.scene.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints) && o.frustumCulled) bendCandidates.push(o); });
    }
    bendFrustum.setFromProjectionMatrix(bendMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const o of bendCandidates) {
      if (!o.visible || !o.frustumCulled || !worldBoundingSphere(o, bendWorld)) continue;
      if (shownOnlyWhenBent(bendFrustum, bendWorld, camera, curve)) { o.frustumCulled = false; bendShown.push(o); }
    }
  }
  // 섬 그리기 (타이틀 · 월드): 해 그림자 패스는 4프레임에 한 번 · 그림자 상자가 옮겨 가면 바로
  // 이동 중 그림자 상자는 약 1m 격자로만 옮겨 매 프레임 전체 shadow pass를 반복하지 않음
  //  지하철이 그림자 상자 근처를 지나가는 동안도 매 프레임: 빠른 열차 몸 · 땅 그림자가 한 프레임씩 옛 자리라 번쩍였음 (역에 들어올 때)
  function renderIsland() {
    const sk = world.sun.target.position.x * 7919 + world.sun.target.position.z; // 해 방향은 하루 동안 천천히 돌아서 빼고, 상자 자리만 봄
    renderer.shadowMap.autoUpdate = false;
    const train = mode === 'world' && !!world.railway?.near(world.sun.target.position, SHADOW_TRAIN_R);
    renderer.shadowMap.needsUpdate = sk !== shadowKey || train || (shadowFrame = (shadowFrame + 1) % SHADOW_EVERY) === 0;
    shadowKey = sk;
    camera.updateMatrixWorld();
    world.bendChunks(camera); // 쪼갠 큰 메시(강둑 · 다리) · 나무 구역의 경계 구를 휘는 지평선만큼 늘림 (world.js splitBigMeshes · cullTreeCells)
    const horizonEnabled = usesWorldHorizon(mode, firstTut?.phase, !!tour);
    const focus = homePlacing?.focus || player?.position;
    if (horizonEnabled) refreshHorizonCandidates(focus);
    U.uRenderCenter.value.set(focus?.x || 0, focus?.z || 0);
    U.uRenderRadius.value = horizonEnabled ? WORLD_RENDER_DISTANCE : 0;
    if (horizonEnabled) for (const object of horizonCandidates) if (object.visible) { object.visible = false; horizonHidden.push(object); }
    revealBentMeshes();
    try { renderer.render(world.scene, camera); }
    finally {
      U.uRenderRadius.value = 0;
      for (const object of horizonHidden) object.visible = true;
      horizonHidden.length = 0;
      for (const object of bendShown) object.frustumCulled = true;
      bendShown.length = 0;
    }
    renderer.shadowMap.autoUpdate = true; // 가게 안 · 미니게임은 매 프레임 그대로
  }
  function renderWorldFrame() {
    renderIsland();
    // 렌더러가 집 미리보기 주변을 그린 첫 프레임이 끝난 뒤에만 배치를 연다.
    if (!homePlacing?.preparing) return;
    homePlacing.preparing = false;
    keys.clear(); stick = null;
    pushHomePlacing();
  }
  // 🐞 버그 신고에 붙일 FPS (1초 평균)
  let fps = 0, fpsN = 0, fpsT0 = 0;
  // 섬이 2초 내리 55fps 아래면 그리는 해상도를 0.25 씩 내림 (1배까지) · 다시 올리진 않음: 오르내릴 때마다 화면 버퍼를 새로 잡아 그 프레임이 끊김
  //  모드가 막 바뀐 뒤 · 탭을 가렸다 돌아온 1초는 셈에서 뺌 (불러오기 · 멈춤이라 느린 게 아님)
  let slowSecs = 0, fpsMode = '';
  function adaptResolution(span) {
    const pr = renderer.getPixelRatio();
    const sample = sampleWorldResolution({ fps, span, pixelRatio: pr, slowSamples: slowSecs, active: mode === 'world' && fpsMode === mode });
    fpsMode = mode;
    slowSecs = sample.slowSamples;
    if (sample.changed) renderer.setPixelRatio(sample.pixelRatio);
  }
  function frame(ts) {
    timer.update(ts);
    fpsN++;
    if (ts - fpsT0 >= 1000) { const span = ts - fpsT0; fps = fpsT0 ? fpsN * 1000 / span : 0; fpsN = 0; fpsT0 = ts; adaptResolution(span); }
    stepFrame(Math.min(timer.getDelta(), 0.05), timer.getElapsed(), true);
    raf = requestAnimationFrame(frame);
  }
  // 한 박자: draw=false 면 섬을 그리지 않음 (숨은 탭 자동이동, hiddenStep)
  function stepFrame(dt, t, draw) {
    snowIntensity = snowWeatherAt(serverNow());
    snow.setIntensity(snowIntensity);
    snow.setEnabled(snowIntensity > 0 && mode === 'world');
    if(mode==='world' && coop.session && !workshop)syncWorkshop(coop.session);
    // 친구 차 동승자는 숨기고 운전자만 보인다. 내리기·모드 변경 시 바로 복원한다.
    avatar?.setRiderHidden(mode === 'world' && ride.riding);
    tickCoffee();
    { // 💌 주민 편지 시계 (새 퀘스트 1차): 프레임 dt(최대 0.05초로 자름) 대신 실제 경과 시간 — 프레임이 낮아도 30~60초가 실제 30~60초
      const nowT = performance.now();
      letterQuest.tick(Math.min((nowT - letterTickAt) / 1000, 1), mode === 'world' && motion.moving);
      letterTickAt = nowT;
    }
    if (mode === 'title') {
      // 소개 장면이 바뀌면 그쪽으로 천천히 날아가며, 늘 조금씩 돌아봄
      const k = 1 - Math.exp(-dt * 1.1);
      for (const key of ['x', 'z', 'r', 'h', 'ly']) tcam[key] += (shot[key] - tcam[key]) * k;
      tcam.a += Math.atan2(Math.sin(shot.a - tcam.a), Math.cos(shot.a - tcam.a)) * k;
      const a = tcam.a + Math.sin(t * 0.13) * 0.4;
      camera.position.set(tcam.x + Math.sin(a) * tcam.r, tcam.h, tcam.z + Math.cos(a) * tcam.r);
      camera.lookAt(tcam.x, tcam.ly, tcam.z);
      titleFocus.set(tcam.x, 0, tcam.z);
      world.update(dt, t, null, null, titleFocus); // 보는 곳 둘레만 나무 · 나무 그림자 (안 넘기면 섬 전체를 그림)
      tickClock(dt);
      dayNight.update(gameMinutes / 60, t, camera);
      world.followSun(titleFocus);
      renderIsland();
    } else if (mode === 'make') {
      // 넓은 화면: 왼쪽 판 · 오른쪽 캐릭터 / 좁은 화면: 아래 판 · 위 캐릭터
      const cam2 = stage.camera;
      const face = makeView.zoom === 'face', narrow = innerWidth <= 760 || cam2.aspect < 0.9; // style.css 좁은 화면과 같은 기준
      const k = 1 - Math.exp(-dt * 4);
      const want = narrow
        ? (face ? { d: 3.6, h: 1.7, ly: 0.75, off: 0 } : { d: 6.6, h: 2.2, ly: -0.45, off: 0 }) // 캐릭터가 화면 위쪽(판 위)에 오게
        : (face ? { d: 2.9, h: 1.75, ly: 1.42, off: 0.8 } : { d: 5.2, h: 2.4, ly: 0.9, off: 1.6 });
      for (const key of ['d', 'h', 'ly', 'off']) mk[key] += (want[key] - mk[key]) * k;
      if (!makeView.dragging) makeView.spin *= Math.exp(-dt * 1.4); // 놓으면 천천히 앞을 봄
      const p = player.position, a = makeYaw + Math.sin(t * 0.4) * (face ? 0.12 : 0.35);
      const sx = Math.cos(makeYaw) * mk.off, sz = -Math.sin(makeYaw) * mk.off;
      cam2.position.set(p.x + Math.sin(a) * mk.d - sx, p.y + mk.h, p.z + Math.cos(a) * mk.d - sz);
      cam2.lookAt(p.x - sx, p.y + mk.ly, p.z - sz);
      // 모습이 바뀌면 통! 하고 튀어 오름
      makePop = Math.max(0, makePop - dt * 4);
      player.scale.setScalar(1 + Math.sin(makePop * Math.PI) * 0.1);
      avatar.animate(dt, t, { wave: !face && !makeView.dragging && Math.floor(t / 3) % 2 === 0, yaw: makeYaw + makeView.spin, fidget: true });
      stage.update(dt, t); // 구름 · 나비 · 꽃잎
      renderer.render(stage.scene, cam2);
    } else if (mode === 'world') {
      if (tour) { avatar.animate(dt, t, { yaw: Math.PI }); world.update(dt, t, null, null, tour.focus); tickClock(dt); if (tour.update(dt)) endTour(); }
      else if (firstTut?.phase === 'cutscene') frameFirstTutorial(dt, t);
      else {
        updateWorld(dt, t); rememberPos(dt); quest.update(dt, t); story.update(dt, t, player.position, dayNight.sample(gameMinutes / 60).night > 0.5); placeDiscovery.observe(player.position, LANDMARKS);
        if (firstTut) firstTut.dir.tickTalk(dt, t, player.position);
      }
      if (firstTut) hideSharedGuide();
      syncOthers(dt, t, !tour && !firstTut); // 첫 튜토리얼: 다른 주민 · 이름표 · 말풍선 숨김 (나도 남에게 안 보임 · myPlace)
      tickBgm();
      dayNight.update(gameMinutes / 60, t, camera, snowIntensity);
      world.followSun(tour ? tour.focus : firstTut?.phase === 'cutscene' ? firstTut.dir.focus : homePlacing?.focus || player.position);
      if (draw) snow.update(dt, camera.position);
      if (draw) renderWorldFrame();
    } else if(mode==='construction' && workshop) {
      const blocked=ui.get().coopExitPrompt;
      const near=workshop.update(dt,t,blocked?new Set():keys,net.online&&!blocked);
      const p=workshop.player.position;
      if(coop.hold&&Math.hypot(p.x-coop.hold.x,p.z-coop.hold.z)>.5)coop.release();
      coop.update(dt,player.position);
      ui.set({prompt:blocked?null:near==='coopExit'?'섬으로 돌아가기':near?.label||null});
      renderer.render(workshop.scene,workshop.camera);
    } else if (mode === 'interior' && interior) {
      const shop = ui.get().shop?.kind, editPanel = shop === 'homeEdit' && !!interior.draft; // 가구 배치 판이 열린 동안에도 WASD 로 가구 · 시점을 옮김
      const busy = !!dialog || (!!shop && !editPanel) ||!!ui.get().tutorialDialogOpen || !!ui.get().elevator || !!ui.get().casino || !!ui.get().bag || !!ui.get().questLog || !!ui.get().propertyPanel || !!ui.get().authExpired || !!ui.get().chatOpen;
      const mirror = mirrorView();
      if (follow) updateFollowInside(dt); // 따라가기: 건물 안에서도 그 사람을 따라 걷고 · 층 · 집을 옮김
      insideNearest = interior.update(dt, t, keys, busy, mirror, stick);
      if (fishShownAt === 'home' && fishShowAt() === 'home') fishShowcase.update(interior.avatar, dt, t, interior.player.visible, !!interior.homeSeat); // 집 안 물고기 자랑 (앉으면 내림)
      if (interior.farmTower) farm.tick(); // 다음 단계 시각이 지나면 내 텃밭 다시 부르기 (→ changed → 방 다시 그림)
      ui.set({ prompt: insideNearest && !busy && !interior.placing ? insideNearest.label : null });
      if (dialog) typeDialog(dt);
      tickClock(dt);
      const room = sharedRoom();
      if (room) {
        const p=interior.player.position;
        placeLabels.update(camera,{show:false,me:player.position,others});
        const activityStatus = localGameStatus({ place: room, casino: ui.get().casino });
        activityStatusChanged(net, activityStatus);
        others.update(dt,t,interior.camera,{seatHAt:(x,z)=>nearestSeatH(x,z),show:!interior.fitting,me:{x:p.x,y:p.y,z:p.z,place:room,status:activityStatus},meVisible:interior.player.visible&&!interior.fpSeen,room,scene:interior.scene,fps}); // 피팅룸 탈의실이면 다른 주민 · 이름표 · 말풍선 숨김
        if (housing.active) pollHome();
      }
      companionShopTick(dt, t);
      if (tryRoom) { tryRoom.update(dt, t, keys); renderer.render(tryRoom.room.scene, tryRoom.room.camera); } // 가구점 놓아 보기: 가게 대신 내 집
      else if (decorRoom) { decorRoom.update(dt); renderer.render(decorRoom.room.scene, decorRoom.room.camera); } // 홈데코 내 방 미리보기
      else renderer.render(interior.scene, interior.camera);
    } else if (mode === 'mini') {
      mini.update(dt, t, keys);
      companionGames.tick(dt, t, mini.state);
      tickClock(dt);
      dayNight.applyMini(mini, gameMinutes / 60);
      renderMinigameScene(renderer,mini);
    }
    if (mode !== 'world' && !sharedRoom() && player) syncOthers(dt, t, false);
    const fishingPhase = mode === 'world' && seaFishing.active ? seaFishing.phase : 'off';
    const fishNow = performance.now();
    if (fishingPhase !== sentFishingPhase || (fishingPhase !== 'off' && fishNow - sentFishingAt >= 2000)) {
      const caughtLook = fishingPhase === 'caught' ? seaFishing.heldFishLook() : null; // 낚아 든 물고기: 다른 화면에도 줄 끝에 매달려 보임
      net.send(caughtLook ? { t: 'fishing', phase: fishingPhase, fish: caughtLook } : { t: 'fishing', phase: fishingPhase });
      // Active follow companions mirror the current fishing pose. The server ignores this unless a real follow plan exists.
      if (save.member) void fishingApi.followAction(fishingPhase).catch(() => {});
      sentFishingPhase = fishingPhase;
      sentFishingAt = fishNow;
    }
    if (fishShowcase.fish && fishShowAt() !== fishShownAt) fishShowcase.clear(); // 섬 ↔ 집 안을 오가면 내림
    net.pump(); // 내 자세 보내기: 이번 프레임에 움직인 자리로, 0.1초마다 (보낸 시각 ts 는 그 순간)
    pumpNpcPoses(); // 내가 같이 다니는 동행 주민 자세 (S6)
  }

  // 숨은 탭에서도 자동이동은 계속: requestAnimationFrame 이 멈추므로 워커 박자(30Hz, racing tick.worker)로 섬만 움직이고 그리지 않음
  //  섬 시계(timer)는 숨은 동안 0 을 주므로 지난 시각을 직접 잼 · 박자가 늦게 와도(최대 1초) 0.05초씩 나눠 따라잡음
  //  내 자세는 계속 보내고 자리 비움은 끝난 뒤부터 잼 (net.setBackground)
  let hiddenTick = null, hiddenAt = 0;
  const autoMoving = () => mode === 'world' && !tour && !firstTut && !!(navigation?.automatic || carNav.current?.automatic || boatGuide?.automatic);
  function hiddenStep() {
    if (!document.hidden || !autoMoving()) { stopHiddenSteps(); return; }
    const now = performance.now(), t = timer.getElapsed();
    let left = Math.min((now - hiddenAt) / 1000, 1);
    hiddenAt = now;
    while (left > 0.001 && autoMoving()) { const dt = Math.min(left, 0.05); left -= dt; stepFrame(dt, t, false); }
  }
  function startHiddenSteps() {
    if (hiddenTick) return;
    hiddenAt = performance.now();
    try {
      const w = new Worker(new URL('../racing/core/tick.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = hiddenStep;
      hiddenTick = { stop: () => { w.postMessage('stop'); w.terminate(); } };
    } catch {
      const id = setInterval(hiddenStep, 100); // 워커를 못 만들면 타이머로 (숨은 탭은 1초에 한 번쯤)
      hiddenTick = { stop: () => clearInterval(id) };
    }
    net.setBackground(true);
  }
  function stopHiddenSteps() {
    if (!hiddenTick) return;
    hiddenTick.stop(); hiddenTick = null;
    net.setBackground(false);
  }
  const onHiddenSteps = () => { if (document.hidden && autoMoving()) startHiddenSteps(); else stopHiddenSteps(); };
  document.addEventListener('visibilitychange', onHiddenSteps);


  // 불러 온 주민(몽실 사장 인사)은 늘 땅 위에: 다리 · 물가에서 불러도 강 · 바다 · 다리 한가운데가 아닌 가장 가까운 땅에 선다 (guideLand.js)
  const guideIsLand = landChecker(world, TILE);
  const guideSnap = (p) => nearestLand(guideIsLand, p.x, p.z);

  // ---------- 🎬 신규 가입자 첫 튜토리얼 (firstTutorial.js · 서버 player_tutorial) ----------
  //  컷신(ARRIVAL) → 직접 걸어가 김싸피에게 말 걸기(TALK) → 컷신(TOUR) → 서울섬역에서 조작 시작 · 몽실 사장 인사
  //  새로고침 · 끊김이면 서버에 저장된 단계의 처음부터 · 다시 보기(replay)는 서버를 바꾸지 않고 끝나면 원래 자리로
  //  개발 서버에서만: ?tutorial=reset (내 튜토리얼을 신규처럼 처음부터) · replay (처음부터 보기만) · tour (소개 컷신만)
  const devTutorial = import.meta.env.DEV ? new URLSearchParams(location.search).get('tutorial') : null;
  let devTutorialUsed = false;
  async function firstTutorialStatus() {
    if (!save.member || !save.authenticated) return null;
    try {
      if (devTutorial === 'reset' && !devTutorialUsed) { devTutorialUsed = true; await tutorialApi.devReset(); }
      return await tutorialApi.get();
    } catch { return null; } // 서버가 답하지 않으면 튜토리얼 없이 (예전 흐름)
  }
  // 섬에 들어온 직후: 진행 중인 튜토리얼이 있으면 그 단계부터, 없으면 예전대로 첫 산책 안내 · 메인 스토리 인사
  function arriveOnIsland(status, { fresh }) {
    const dev = !devTutorialUsed && ['replay', 'tour'].includes(devTutorial) ? devTutorial : null;
    if (dev) devTutorialUsed = true;
    if (dev || status?.active) {
      startFirstTutorial(dev === 'tour' ? 'TOUR' : dev ? 'ARRIVAL' : status.step, { replay: !!dev });
      return;
    }
    if (fresh) tutorial.begin(); else tutorial.resume();
    if (tutorial.active) hideHint();
    setTimeout(() => toast(`${S.name}, ${fresh ? '동글서울에 온 걸 환영해요!' : '다시 온 걸 환영해요!'}${save.member ? '' : GUEST_NOTE}`), 500);
    setTimeout(() => void startMongsilIntro(), 900); // 새 퀘스트 1차: 옛 김싸피 메인 스토리 인사 대신 몽실 사장 (한 번) · 이미 봤으면 편지 시계만
  }
  function startFirstTutorial(step = 'ARRIVAL', { replay = false } = {}) {
    if (firstTut || mode !== 'world' || !player) return;
    if (dialog) closeDialog();
    keys.clear(); stick = null; hideHint(); stopNavigation();
    if (ui.get().mapBig) toggleMap();
    tutorial.stop(); // 첫 산책 안내 카드는 튜토리얼 동안 내림 (저장 단계는 그대로)
    ui.set({ mailPopups: [] }); // 가입하자마자 온 메일 알림(생활 정착 지원금 …)이 [넘기기] 단추를 가리지 않게 · 메일은 폰에 그대로
    const r = llmNpcs.get('rangi');
    firstTut = {
      dir: new TutorialDirector({ world, camera, look: () => S.look, playerPos: () => player.position, capture: captureTutorialPhoto }),
      step, replay, phase: null, confirm: false, it: null, shown: -1, shownChars: -1,
      back: replay ? { x: player.position.x, z: player.position.z, ry: player.rotation.y } : null,
      clock: clockLocked, guideShown: r ? r.npc.av.root.visible : null,
    };
    gameMinutes = 13 * 60; clockLocked = true; // 컷신은 밝은 낮에 (끝나면 섬 시계로 돌아감)
    ui.set({ phone: null, bag: null, questLog: null });
    if (step === 'TALK') enterFirstTutorialTalk();
    else {
      const script = tutorialScript(i18n.get());
      playFirstTutorialShots(step === 'TOUR' ? script.tourShots : script.arrivalShots);
    }
  }
  function saveFirstTutorialStep(step) {
    firstTut.step = step;
    if (!firstTut.replay) tutorialApi.step(step).catch(() => { /* 다음 단계 · 끝에서 다시 */ });
  }
  function playFirstTutorialShots(shots) {
    const ft = firstTut;
    ft.phase = 'cutscene'; ft.shown = -1; ft.shownChars = -1;
    if (ft.it) { world.interactables.splice(world.interactables.indexOf(ft.it) >>> 0, 1); ft.it = null; }
    player.visible = false;
    keys.clear(); drag.on = false; canvas.classList.remove('grabbing');
    ui.set({ touring: true, prompt: null });
    ft.dir.begin(shots);
    publishFirstTutorial();
  }
  function enterFirstTutorialTalk() {
    const ft = firstTut;
    ft.phase = 'talk';
    saveFirstTutorialStep('TALK');
    const g = ft.dir.stageTalk(), at = ft.dir.near(0.4);
    player.position.set(at.x, world.groundY(at.x, at.z), at.z);
    net.warp('respawn'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
    yaw = Math.atan2(g.x - at.x, g.z - at.z); player.rotation.y = yaw; player.visible = true;
    resetView(); cam.yaw = yaw + Math.PI; snapCamera();
    ft.it = { x: g.x, z: g.z, r: 1.8, label: '김싸피에게 말 걸기', kind: 'firstTutorial' };
    world.interactables.push(ft.it);
    keys.clear();
    ui.set({ touring: false });
    publishFirstTutorial();
  }
  function talkFirstTutorial() {
    if (firstTut?.phase !== 'talk') return;
    sfx.click();
    saveFirstTutorialStep('TOUR');
    playFirstTutorialShots(tutorialScript(i18n.get()).tourShots);
  }
  function advanceFirstTutorial() {
    const ft = firstTut;
    if (ft?.phase !== 'cutscene' || ft.confirm) return;
    if (!ft.dir.textReady) {
      ft.dir.revealLine();
      ft.shownChars = ft.dir.shot.line.length;
      publishFirstTutorial();
      return;
    }
    sfx.click();
    if (ft.dir.advance()) {
      if (ft.step === 'ARRIVAL') enterFirstTutorialTalk();
      else finishFirstTutorial(false);
      return;
    }
    ft.shown = ft.dir.i; ft.shownChars = 0;
    publishFirstTutorial();
  }
  function frameFirstTutorial(dt, t) {
    const ft = firstTut;
    if (ft.confirm) ft.dir.animate(dt, t); // 건너뛰기 확인창: 장면은 멈춤
    else {
      const before = ft.dir.lineShown;
      ft.dir.update(dt, t);
      if (shouldPlayDialogTick(before, ft.dir.lineShown)) sfx.talk();
      const chars = Math.floor(ft.dir.lineShown);
      if (ft.dir.i !== ft.shown || chars !== ft.shownChars || ft.dir.snap !== ft.snapShown) {
        ft.shown = ft.dir.i; ft.shownChars = chars; ft.snapShown = ft.dir.snap; publishFirstTutorial();
      }
    }
    const map = firstTut?.phase === 'cutscene' && firstTut.dir.shot?.id === 'map';
    mapStarPulse = map ? t : 0;
    if (map) drawMinimap(); // 화면 위 미니맵 카드(FirstTutorial.jsx)가 이 그림을 베껴 씀
    if (firstTut?.phase === 'cutscene') world.update(dt, t, null, null, firstTut.dir.focus);
    tickClock(dt);
  }
  // 섬의 모두가 보는 진짜 김싸피는 튜토리얼 동안 내 화면에서만 숨김 (내 화면 전용 김싸피와 겹치지 않게)
  function hideSharedGuide() {
    const r = llmNpcs.get('rangi');
    if (!r) return;
    r.npc.av.root.visible = false;
    if (r.it) r.it.hidden = true;
  }
  function publishFirstTutorial() {
    const ft = firstTut;
    if (!ft) { ui.set({ firstTutorial: null }); return; }
    const s = ft.phase === 'cutscene' ? ft.dir.shot : null;
    ui.set({ firstTutorial: {
      phase: ft.phase, step: ft.step, replay: ft.replay, confirm: ft.confirm, touch: coarsePointer(),
      shot: s ? { id: s.id, n: ft.dir.i, line: s.line.slice(0, Math.floor(ft.dir.lineShown)), fullLine: s.line, cut: !!s.cut } : null,
      goal: ft.phase === 'talk' ? tutorialScript(i18n.get()).talkGoal : null,
      snap: s ? ft.dir.snap || null : null, // 사진 장면에서 찰칵한 화면 (폴라로이드 카드)
    } });
  }
  // 튜토리얼 사진 장면: 지금 컷신 화면을 한 장 (카메라 앱 찰칵과 같은 방식 · 저장 · 업로드 없이 화면에만)
  function captureTutorialPhoto() {
    renderer.render(world.scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', 0.85);
  }
  function finishFirstTutorial(skipped) {
    const ft = firstTut;
    if (!ft) return;
    if (ft.it) world.interactables.splice(world.interactables.indexOf(ft.it) >>> 0, 1);
    const end = ft.dir.endAt || ft.dir.near(1.0), faceYaw = ft.dir.endAt ? ft.dir.actor.root.rotation.y : Math.atan2(ft.dir.st.out.x, ft.dir.st.out.z);
    ft.dir.dispose();
    firstTut = null; mapStarPulse = 0;
    const r = llmNpcs.get('rangi');
    if (r) { if (ft.guideShown !== null) r.npc.av.root.visible = ft.guideShown; if (r.it) r.it.hidden = false; }
    clockLocked = ft.clock;
    keys.clear();
    if (ft.replay && ft.back) { player.position.set(ft.back.x, world.groundY(ft.back.x, ft.back.z), ft.back.z); yaw = ft.back.ry; }
    else { player.position.set(end.x, world.groundY(end.x, end.z), end.z); yaw = faceYaw; }
    net.warp('respawn'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
    player.rotation.y = yaw; player.visible = true;
    resetView(); cam.yaw = yaw + Math.PI; snapCamera();
    ui.set({ touring: false, firstTutorial: null, prompt: null });
    if (ft.replay) { tutorial.resume(); return; }
    tutorialApi.finish(skipped).catch(() => { /* 다음 접속 때 다시 물어봄 */ });
    tutorial.finish(false); // 예전 첫 산책 안내는 끝낸 것으로 (몽실 사장 인사 · 편지가 이어서 안내)
    toast(skipped ? '튜토리얼을 건너뛰었어요. 메뉴의 ‘튜토리얼 다시 보기’에서 언제든 다시 볼 수 있어요' : '서울섬 생활 시작! 즐거운 하루 보내요');
    setTimeout(() => void startMongsilIntro(), 700); // 새 퀘스트 1차: 튜토리얼이 끝나면 몽실 사장이 다가와 말을 걸고, 편지 시계 시작
  }

  // 💌 새 퀘스트 1차: 몽실 사장 인트로 → 주민 편지 시계
  let mongsilIntroBusy = false;
  function startLetters() {
    if (!save.member || !save.authenticated) return;
    letterQuest.start();
    void attendance.start();
  }
  async function startMongsilIntro() {
    if (!save.member || !save.authenticated || mongsilIntroBusy) return;
    if (prefs.get(QUEST_INTRO_KEY)) { startLetters(); return; }
    const m = llmNpcs.get('mongsil');
    if (!m || !player || mode !== 'world') return;
    mongsilIntroBusy = true;
    // 따라올 대상은 '__main_story_player__' (= 내 캐릭터 · npcWhereIs). 없는 이름을 주면 바로 집으로 가 버린다
    m.npc.walker.summon('__main_story_player__', { x: player.position.x + 2.5, z: player.position.z + 1.5 }, { snap: guideSnap });
    let attempts = 0;
    const approach = setInterval(() => {
      attempts += 1;
      if (mode !== 'world' || !player || dialog) { if (attempts >= 60) { clearInterval(approach); m.npc.walker.goHome(); mongsilIntroBusy = false; } return; }
      const close = Math.hypot(m.npc.x - player.position.x, m.npc.z - player.position.z) <= 3.2;
      if (!close && attempts < 40) return;
      clearInterval(approach);
      // 대화하는 동안 내 옆에 그대로 서 있게 (story = 이 화면에만 고정) · 대화가 끝나야 집으로
      m.npc.walker.stage({ x: m.npc.x, z: m.npc.z });
      m.npc.walker.heading = Math.atan2(player.position.x - m.npc.x, player.position.z - m.npc.z); // 나를 보고 말함
      m.npc.command?.({ act: 'wave' });
      let finished = false;
      const leave = () => { clearInterval(watch); m.npc.walker.goHome(); mongsilIntroBusy = false; };
      // llm 을 넘기지 않음: LLM 입력창이 붙으면 마지막 줄에서 after 가 불리지 않는다
      openDialog({ name: m.def.name, tag: m.def.tag, lines: mongsilIntroLines(S.name), after: () => {
        finished = true;
        prefs.set(QUEST_INTRO_KEY, true);
        leave();
        startLetters();
      } });
      // 끝까지 안 보고 대화창이 닫히면(다른 화면으로 감 등) 몽실도 돌아감 · 인사는 다음 접속 때 다시
      const watch = setInterval(() => { if (!finished && !dialog) leave(); }, 500);
    }, 500);
  }

  rebuildPlayer();
  setMode('title');
  // 지금 섬 시각의 낮밤(밤이면 해 그림자 끔)을 먼저 맞춤 → 미리 컴파일 · GPU 올리기가 타이틀에서 실제로 쓸 셰이더를 만듦
  //  (안 맞추면 그림자 켠 셰이더만 만들어 두고, 밤인 타이틀 첫 프레임에 재질 셰이더 50여 개를 새로 만드느라 처음 쓰는 브라우저에서 3초 멈춤)
  tickClock(0);
  dayNight.update(gameMinutes / 60, 0, camera);
  boot.step('warm');
  const warmAt = performance.now();
  await warmUp(world.scene, camera);
  bootMeasure('warm', warmAt);
  await preloadIslandSlowly((k) => boot.progress('warm', k)); // 섬을 GPU 에 나눠 올림 (타이틀이 멈추지 않게 · 막대가 같이 참)
  boot.finish();
  raf = requestAnimationFrame(frame);
  // 타이틀이 뜬 뒤 반대쪽(해 그림자 켬/끔) 셰이더도 뒤에서 조금씩 컴파일 → 해가 뜨고 질 때 멈추지 않게
  setTimeout(() => { precompileOtherSunShadowSlowly(); }, 1500);

  // ---------- React가 부르는 함수들 ----------
  const api = {
    // 🏗️ 협동 건설 퀘스트 창 버튼
    constructionTeamSession:()=>coop.session,
    constructionTeamInput:message=>{if(mode==='constructionTeam'&&net.online&&coop.session?.sessionId===message.sessionId)net.send(message);},
    constructionTeamOnline:()=>net.online,
    constructionTeamLook:id=>[...others.list.values()].find(p=>p.vk===`player:${id}`)?.look||S.look,
    constructionTeamClose:async()=>{await coop.leave();if(!coop.session&&mode==='constructionTeam'){coop.inside=false;keys.clear();setMode('world');snapCamera();canvas.focus({preventScroll:true});}save.refreshCoins().catch(()=>{});},
    constructionTeamFinish:async()=>{
      const sessionId=coop.session?.sessionId;
      for(let attempt=0;attempt<20;attempt++){
        const session=coop.session;if(session?.sessionId!==sessionId)throw Error('공사장에서 나왔어요.');
        const result=session.results?.find(p=>p.playerId===save.playerId);
        if(result?.pay==='PAID')return {saved:true,clears:0,xp:0,level:0,coins:S.coins,gain:{total:0},reward:{total:result.amount}};
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      throw Error('정산을 확인하고 있어요. 잠시 후 보상 저장 다시 시도를 눌러 주세요.');
    },
    constructionSoloStart:enterConstructionSolo,
    constructionChoose:async choice=>{
      if(mode!=='constructionEntry')return;
      const siteId=constructionEntrySite;constructionEntrySite=null;setMode('world');keys.clear();
      if(choice==='solo')return enterConstructionSolo();
      if(choice==='team'&&siteId)return coop.interact({kind:'coop',siteId,team:true});
      canvas.focus({preventScroll:true});
    },
    constructionSoloFinish:state=>constructionSolo.finish(state),
    constructionSoloReplay:async()=>{try{return await constructionSolo.start(true);}catch(e){toast(e.message);return false;}},
    constructionSoloClose:()=>constructionSolo.close(),
    coopReady: (on) => coop.ready(on),
    farmChanged: (r) => farm.apply(r), // 폰 농장 앱에서 바꾼 결과를 농장 빌딩 밭 모형에도
    farmSeed: () => farm.seed, // 빈 칸 E 로 계속 심을 씨앗 (고르기 창 · 폰 농장 앱에서 바꿈)
    chooseFarmSeed: (code) => farm.chooseSeed(code),
    // 폰 농장 앱 칸 배치를 지금 보는 텃밭과 같게: 농장 빌딩 안 카메라가 보는 쪽 'N' | 'E' | 'S' | 'W' (밖 · C 전체 보기는 북쪽 'N')
    //  카메라 yaw 는 followCamera.orbitDir 기준 (보는 쪽 = (-sin yaw, -cos yaw) · 북 = −z)
    farmViewFacing() {
      const v = interior?.farmTower ? interior.view : null;
      if (!v || v.overview) return 'N';
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      return Math.abs(fz) >= Math.abs(fx) ? (fz < 0 ? 'N' : 'S') : (fx > 0 ? 'E' : 'W');
    },
    farmClaimed: (r) => farm.hooks.claimed?.(r), // 농장 상점에서 분양받으면 빌딩 높이를 다시
    coopLeave: () => coop.leave(),
    coopClose: () => coop.close(),
    // 🎬 첫 튜토리얼: 건너뛰기(확인창) · 메뉴의 '튜토리얼 다시 보기'
    firstTutorialNext: advanceFirstTutorial,
    firstTutorialSkip() { if (!firstTut || firstTut.confirm) return; firstTut.confirm = true; keys.clear(); publishFirstTutorial(); },
    firstTutorialCancelSkip() { if (!firstTut) return; firstTut.confirm = false; publishFirstTutorial(); canvas.focus({ preventScroll: true }); },
    firstTutorialConfirmSkip() { if (!firstTut?.confirm) return; sfx.click(); transition(() => finishFirstTutorial(true)); },
    replayFirstTutorial() {
      if (firstTut || tour) return;
      if (mode !== 'world' || !player) { toast('섬 밖(건물 · 미니게임 밖)에서 다시 볼 수 있어요'); return; }
      if (car.driving || taxi.riding || ride.riding || trainRide || seaFishing.active || seated) { toast('차 · 배 · 의자 · 낚시에서 내려온 뒤 다시 볼 수 있어요'); return; }
      sfx.open();
      transition(() => startFirstTutorial('ARRIVAL', { replay: true }));
    },
    guideMainStoryJob,
    guideCityHallFund: () => guideCityHallFund(),
    claimCityHallFund: (mailId) => claimCityHallFund(mailId),
    selectAgentExam: (id) => agentExamView.select(id),
    licenseTest: () => licenseRun.begin(),
    zoomMinimap: (dir) => zoomMinimap(dir),
    letters: letterQuest,
    attendance,
    runLetterAction: (action) => runLetterAction(api, action),
    licenseTestRetry: () => licenseRun.retry(),
    licenseTestQuit: () => licenseRun.quit(),
    async refreshWallet() {
      await save.refreshCoins();
    },
    coopRelease: () => coop.release(true),
    coopStrike: () => coop.strike(),
    coopShift: (minutes) => coop.shift(minutes),
    coopCancelExit:()=>{ui.set({coopExitPrompt:false});canvas.focus({preventScroll:true});},
    coopConfirmExit:()=>{ui.set({coopExitPrompt:false});return coop.session?.status==='FINISHED'?coop.close():coop.leave();},
    startNavigation,
    startAutoWalk,
    startNavigationTo,
    stopNavigation() { stopNavigation(); }, // HUD 「안내 종료」
    confirmMapPick,
    confirmAdminMapTeleport,
    cancelMapPick,
    toggleMap,
    centerMapOnPlayer() {
      if (!player || !ui.get().mapBig) return;
      mmTap.cancel();
      mmv.cx = player.position.x; mmv.cz = player.position.z;
      // 전체 보기나 섬 가장자리에서도 내 위치를 정확히 가운데에 둔다. 배율은 유지한다.
      mmv.freeCenter = true;
    },
    searchMap: (query) => searchMapPlaces(currentMapPlaces(), query),
    stopMapMovement() { keys.clear(); },
    clearMapTarget() { mmv.target = null; ui.set({ mapSelection: null }); },
    focusMapPlace(id) {
      const place = currentMapPlaces().find((p) => p.id === id);
      if (!place || !ui.get().mapBig) return;
      keys.clear(); cancelMapPick();
      mmv.target = place; mmv.cx = place.x; mmv.cz = place.z; mmv.big = Math.max(mmv.big, 3);
      ui.set({ mapSelection: place });
    },
    look: () => ({ ...makeLook }),
    name: () => S.name,
    // 시작 화면 · 주민 만들기
    async adoptAccount(me) {
      net.resetDuplicate(); // 이 탭에서 명시적으로 다시 로그인한 경우에만 섬 재입장을 허용
      marketAppearance.clear();
      dropDrawn(); clearLocalModel(); clearNpcLooks(); // 계정이 바뀌면 이전 주민의 그린 탈것 · 성능 · 주민 꾸미기를 내려놓음
      quest.stop(); story.stop(); net.close(); others.clear(); invalidateSession(); coop.setSession(null); farm.reset();
      housing.reset(); clearPropertyBuildings(); ui.set({ home: null });
      await save.adoptMember(me); await save.loadCustomization(); makeLook = { ...S.look };
      ui.set({ chatHidden: prefs.get(CHAT_HIDDEN) === true });
      ui.set({ authExpired: false, quest: null, bag: null, questLog: null, npcBook: null, npcLook: null, result: null });
      market.refresh(api.me()); // 내 작품 · 산 작품 표시가 회원마다 다름
      void refreshPropertyBuildings();
      ownBoat.reset(); void ownBoat.refresh(); // 내 보트 · 선착장에 대 둔 보트 (재접속하면 선착장에서 다시 탐)
    },
    endSession() {
      closeSlotSession();
      marketAppearance.clear();
      dropDrawn(); clearLocalModel(); clearNpcLooks(); // 계정이 바뀌면 이전 주민의 그린 탈것 · 성능 · 주민 꾸미기를 내려놓음
      quest.stop(); story.stop(); net.close(); others.clear(); invalidateSession(); coop.setSession(null); farm.reset(); save.guest(); housing.reset(); ui.set({ home: null });
      if (taxi.own) { taxi.leave(taxi.from); taxi.setHull(null); }
      ownBoat.reset(); ui.set({ boatDock: null });
      ui.set({ chatHidden: false });
      makeLook = { ...S.look }; ui.set({ quest: null, bag: null, questLog: null, npcBook: null, npcLook: null, authExpired: false });
      market.refresh(null); clearPropertyBuildings();
    },
    saved: () => (S.name && (!save.member || save.configured) ? { name: S.name, look: { ...S.look }, coins: S.coins, playSeconds: save.member ? save.playSeconds || 0 : 0, online: save.online } : null),
    resumed: () => resumed,
    titleShot: (key) => titleShot(key),
    resizeHud() { sizeMinimap(); if (mode === 'world' && player) drawMinimap(); },
    setTutorialDialogOpen(open) {
      setTutorialInputBlock(open, {get:ui.get,set:ui.set,clearInput:()=>{keys.clear();stick=null;}});
    },
    requestExit() {
      if ((mode !== 'world' && mode !== 'interior') || ui.get().exitConfirm) return;
      keys.clear(); drag.on = false;
      canvas.classList.remove('grabbing');
      ui.set({ exitConfirm: true, chatOpen: false });
    },
    cancelExit() { ui.set({ exitConfirm: false }); canvas.focus({ preventScroll: true }); },
    async confirmExit() {
      if (!ui.get().exitConfirm) return;
      await logoutFromWorld({
        save: async () => { rememberPos(0, true); await save.flush(); },
        logout: () => authApi.logout(),
        endSession: () => api.endSession(),
        openLogin: () => { ui.set({ exitConfirm: false, titleView: 'login' }); api.toTitle(); },
      });
    },
    toTitle() { quest.stop(); story.stop(); sfx.click(); transition(() => { setMode('title'); titleShot('home'); }); void save.refreshPlayTime().catch(() => {}); },
    openAuth() {
      const beginAuth = (runTransition = transition) => openAuthShortcut({
        stopQuest: () => quest.stop(), stopStory: () => story.stop(), click: () => sfx.click(),
        setTitleView: (titleView) => ui.set({ titleView }), transition: runTransition,
        setMode, titleShot,
      });
      if (mode === 'interior') { void leaveShop(() => beginAuth((change) => change()), 'title'); return; }
      beginAuth();
    },
    startNew() {
      sfx.unlock(); sfx.open();
      makeLook = S.name ? defaultLook() : { ...makeLook };
      transition(() => setMode('make'));
    },
    async continueGame() {
      if (!S.name) return;
      // 시작할 때 확인이 실패했어도 지금은 세션이 살아 있을 수 있다. 안내 전에 서버에 다시 묻는다
      if (save.member && !save.authenticated) await save.resume();
      if (save.member && !save.authenticated) { ui.set({ authExpired: true }); return; }
      void refreshPropertyBuildings();
      // 로그인된 채로 새로고침하면 adoptAccount 를 안 거쳐 내 보트를 못 불러왔다 → 선착장 E 가 수상택시만 태움 (2026-11-10)
      if (save.member && save.authenticated && !ownBoat.state) void ownBoat.refresh();
      sfx.unlock(); sfx.open();
      quest.start(questCoins, save.member && save.authenticated ? save.playerId : null);
      story.start(questCoins, save.member && save.authenticated ? save.playerId : null);
      const first = await firstTutorialStatus(); // 첫 튜토리얼을 끝내지 않았으면 저장된 단계부터 이어서
      transition(() => { setMode('world'); placeAtLastPos(); resetView(); snapCamera(); arriveOnIsland(first, { fresh: false }); });
      equipMyCar();
      void refreshNpcLooks();
      // 집 안에서 창을 닫았으면 그 집 안에서 이어감 (나가면 들어가기 전 자리로)
      if (save.member && save.authenticated) {
        const here = await housing.presence();
        if (here?.spaceId) setTimeout(() => { if (mode === 'world' && !firstTut) enterHome(here.spaceId); }, 700);
      }
    },
    setMakeView(patch) { Object.assign(makeView, patch); },
    setLook(look) { makeLook = { ...look }; if (mode === 'make') rebuildPlayer(); },
    async enterWorld(name, look) {
      sfx.unlock(); sfx.open();
      makeLook = { ...look };
      await save.login(name, look);
      void refreshPropertyBuildings();
      quest.start(questCoins, save.member && save.authenticated ? save.playerId : null);
      story.start(questCoins, save.member && save.authenticated ? save.playerId : null);
      const first = await firstTutorialStatus(); // 신규 가입자: 서울섬역 도착 컷신부터
      transition(() => { setMode('world'); resetView(); snapCamera(); arriveOnIsland(first, { fresh: true }); });
      equipMyCar();
      void refreshNpcLooks();
    },
    interact, choose, closeDialog,
    // LLM NPC 에게 말하기: 대답이 올 때까지 "…" → 대답을 한 글자씩 (목소리가 켜져 있으면 목소리에 맞춰) · 이름표 옆에 감정
    //  말로는 주민이 움직이지 않음 (D5): 대답의 제안 버튼(같이 가기 · 따라와 …)을 눌러야 움직임
    //  대답을 기다리는 동안 더 보낸 말은 버리지 않고 차례로 (npcSayQueue): 앞 대답을 읽을 틈을 두고 다음 말을 보낸다
    async npcSay(text) {
      const d = dialog, words = text.trim();
      if (!d?.talk || !words) return;
      if (npcSayQueue.waiting(d)) { npcSayQueue.push(d, words); return; }
      await npcSayOne(d, words);
    },
    // [🚩 신고] (설계 14-2 11단계): 지금 보이는 주민 대답을 운영팀에 알림 (대사 · 모드 · 노트 id)
    async npcReport() {
      const d = dialog;
      if (!d?.talk || !d.lastReply || d.lastReply.reported) return;
      if (!window.confirm('이 주민 대사를 신고할까요? 운영팀이 확인하고 고쳐요.')) return;
      d.lastReply.reported = true; pushDialog();
      const ok = await d.talk.report(d.lastReply);
      toast(ok ? '🚩 신고했어요. 고마워요 — 운영팀이 확인할게요' : '신고를 보내지 못했어요. 잠시 뒤 다시 해 주세요');
      if (!ok && dialog === d && d.lastReply) { d.lastReply.reported = false; pushDialog(); }
    },
    // 대화창 버튼: talk 다른 얘기(버튼만 치움) · places / games 목록 펼치기 (다시 누르면 접기) · pick_place 명소 고름 → [걸어서 · 내 차] ·
    //  나머지는 서버 버튼 행동 (go_walk · go_ride · follow · play · go_back · end) → 수락이면 이 화면에서만 주민이 움직임 (D10)
    async npcButton(b) {
      const d = dialog;
      if (!d?.talk || d.thinking || !b) return;
      sfx.click();
      if (b.action?.startsWith('onboarding_')) {
        try {
          if (b.action === 'onboarding_start') await npcOnboarding.start();
          else if (b.action === 'onboarding_skip') await npcOnboarding.skip();
          else if (b.action === 'onboarding_restart') await npcOnboarding.restart();
          else if (b.action === 'onboarding_retry_generation') { await retryGenerationJob(npcOnboarding.snapshot?.evidence?.jobId); await npcOnboarding.refresh(); }
          else if (b.action === 'onboarding_open_racing') { closeDialog(); enterRacing(world.interactables.find((i) => i.game === 'racing') || { game: 'racing', ret: [player.position.x, player.position.z] }); return; }
          else { closeDialog(); openGarage(b.action === 'onboarding_open_garage' ? 'create' : 'mine'); return; }
          if (dialog === d) { d.onboarding = npcOnboarding.presentation('rangi'); pushDialog(); }
        } catch (e) { toast(e?.message || '안내 상태를 갱신하지 못했어요.'); }
        return;
      }
      if (b.action === 'accept') { closeDialog(); return; } // 새 부탁 [👍 수락하기] → 받은 채로 대화 끝
      d.accept = false;
      if (b.action === 'talk') { gaEvent('npc_action', { npc_code: d.talk.def.code, action: 'talk', place: '' }); d.buttons = null; d.expand = null; pushDialog(); return; }
      if (b.disabled) return; // 회색 버튼: 이유는 버튼 줄 아래 한 줄로 이미 보임
      if (b.action === 'places' || b.action === 'games' || b.action === 'promises') { d.expand = (d.expand === b.action || (b.action === 'places' && d.expand?.place)) ? null : b.action; pushDialog(); return; }
      if (b.action === 'pick_place') { d.expand = { place: b.place }; pushDialog(); return; }
      if (b.action === 'request') {
        // [🙋 부탁 있어?] (11단계): 새 부탁 · 끝내기(냥 · 친밀도) · 단짝 선물 — 냥은 서버가 정한 그대로
        d.buttons = null; d.expand = null;
        d.thinking = true; d.heard = b.label.replace(/^\P{L}+/u, ''); d.lines = ['…']; d.i = 0; d.shown = 1;
        d.revealTo = undefined; d.rate = undefined; d.quiet = false; npcSpeaker.stop(); pushDialog();
        const r = await pressOffer(d.talk, b, islandClock()); // [수락하기] (close) 면 대답 뒤 대화창을 닫음 (1025 #8)
        if (!r) { d.thinking = false; pushDialog(); return; }
        d.talk.stale = true;
        if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance);
        if (r.bond) d.talk.onBond?.(d.talk.def.code, r.bond);
        // 부탁을 끝내면 퀘스트 완료와 같은 큰 카드 (+N냥 · 냥 날아가기). 새 부탁 · 선물은 지금처럼 토스트
        if (r.state === 'done') {
          sfx.gold();
          questCompleted({ code: npcRequestQuestCode(d.talk.def.code), title: `${d.baseName || d.talk.def.name}의 부탁`, coins: r.bells || 0, icon: '🙋',
            heading: '부탁 완료!', kicker: 'NEIGHBOR REQUEST', note: r.bells > 0 ? null : '친밀도가 올랐어요 (오늘 받을 냥은 다 받았어요)' });
        } else {
          const note = requestToast(r);
          if (note) toast(note);
        }
        if (r.told) toast(r.told, 4200); // 다른 주민이 이 주민에게 전해 달라던 말을 전함 (1103: [부탁 있어?] 만 눌러도) → 돌아가서 알리기
        if (r.state === 'asked' || r.state === 'done' || r.told) refreshRequestMarks(true); // 📖 받은 퀘스트 칸에 바로 넣기 · 빼기
        d.accept = r.state === 'asked'; // 새 부탁이면 [🙋 부탁 있어?] 자리에 [👍 수락하기] — 누르면 대화창을 닫음
        if (dialog === d) showNpcReply(d, r);
        return;
      }
      d.buttons = null; d.expand = null;
      d.thinking = true; d.heard = b.action === 'promise' ? `${b.label} 같이 가기로 약속하자` : b.action === 'play' && !b.label.includes('같이') ? `같이 ${b.label} 하자` : b.label.replace(/^\P{L}+/u, '').replace(/ ▸$/, ''); d.lines = ['…']; d.i = 0; d.shown = 1;
      d.revealTo = undefined; d.rate = undefined; d.quiet = false; npcSpeaker.stop(); pushDialog();
      // 주민 제안 고르기 버튼([같이 가기] · [다음에 하기], close)은 대답을 보여 준 뒤 대화창을 닫음 (1025 #8)
      const r = b.action === 'promise' ? await d.talk.promise(b.place) : await pressOffer(d.talk, b, islandClock());
      if (!r) { d.thinking = false; pushDialog(); return; }
      d.talk.stale = true; // 버튼 상태가 바뀌었을 수 있음 (같이 다니는 중 · 약속 · 거절) → 다음 버튼 줄에서 다시 물음
      if (b.action === 'promise') { if (dialog === d) showNpcReply(d, r); return; }
      // 섬 알림(나에게만)보다 HTTP 대답이 먼저 올 수 있음 (seq 로 한 번만)
      if (r.ok && r.seq) llmNpcs.get(d.talk.def.code)?.npc.command({ act: r.walk, place: r.place, follow: r.followId, seq: r.seq, from: net.me });
      if (r.ok && r.seq && ['go_to', 'ride', 'follow'].includes(r.walk)) npcDriving.add(d.talk.def.code); // 같이 다니기: 내 화면이 몬다 (S6, 섬 알림보다 먼저 올 수 있음)
      if (r.ok && r.walk === 'ride') rideWithMe(r.place, d.baseName);
      if (r.ok && r.action === 'play') playWithNpc(d, b.game);
      if (dialog !== d) return;
      showNpcReply(d, r);
    },
    // 🎤 한 번 누르면 듣기 시작, 다시 누르면(또는 8초 뒤) 글로 바꿔 npcSay
    async npcMic() {
      const d = dialog;
      if (!d?.talk || d.thinking) return;
      if (!npcMic.recording) {
        npcSpeaker.stop();
        try { await npcMic.start(); } catch { toast('마이크를 쓸 수 없어요. 브라우저의 마이크 권한을 확인해 주세요'); return; }
        if (dialog !== d) { npcMic.cancel(); return; }
        d.listening = true; pushDialog();
        return;
      }
      const blob = await npcMic.stop();
      d.listening = false;
      if (dialog !== d || !blob) return;
      d.thinking = true; d.heard = '🎤 …'; d.lines = ['…']; d.i = 0; d.shown = 1; pushDialog();
      let text = '';
      try { text = (await npcApi.listen(d.talk.def.code, blob)).text?.trim() || ''; }
      catch (e) { if (e?.code !== 'NPC_VOICE_UNAVAILABLE') console.warn('NPC 듣기 실패', e?.code || e); }
      if (dialog !== d) return;
      d.thinking = false;
      if (!text) { d.heard = ''; d.lines = [d.talk.def.missed]; d.i = 0; d.shown = 0; d.revealTo = undefined; d.rate = undefined; d.quiet = false; pushDialog(); return; }
      await api.npcSay(text);
    },
    // 🎵 배경음악 켜기 · 음량 (설정 앱)
    musicToggle() { toggleMusic(); },
    toggleMusic,
    setMusicVolume(v) { bgm.setVolume(v); },
    npcVoiceToggle() { setVoiceOn(!voiceOn()); if (!voiceOn()) { stopNearbyNpcVoice(); npcSpeaker.stop(); } pushDialog(); },
    pickChoice(i) { if (dialog) { dialog.pick = i; pushDialog(); } },
    openCab, closeCab,
    cabQuery(q) { if (!cab) return; cab.query = q; cab.sel = 0; renderCab(); },
    cabMove(d) { if (!cab) return; cab.sel = Math.max(0, Math.min(cab.list.length - 1, cab.sel + d)); renderCab(); },
    rideCab: (i) => rideCab(i ?? cab?.sel),
    closeSubway, rideTo,
    pickFloor, closeElevator,
    retry, exitMini, quitMini, toggleMap,
    // 🎒 가방·냥 내역 (MVP 2): tab = 'items' | 'coins'
    openBag(tab = 'items') { if (mode !== 'world' && mode !== 'interior') return; keys.clear(); ui.set({ bag: { tab }, questLog: null, npcBook: null }); },
    // 📖 퀘스트 수첩: tab = 'daily' | 'repeat' | 'open' | 'active' | 'done'
    openQuestLog(tab = DEFAULT_QUEST_LOG_TAB, code = null) { if (mode !== 'world' && mode !== 'interior') return; keys.clear(); ui.set({ questLog: { tab, code }, bag: null, npcBook: null }); },
    closeQuestLog() { ui.set({ questLog: null }); focusGame(canvas); },
    // 🗒️ 주민 수첩 (설계 npc-life-companion 14-2 10단계): J · 폰 [주민]. code: 펼 때 그 주민 카드로
    openNpcNotebook(code = null) { if (mode !== 'world' && mode !== 'interior') return; keys.clear(); ui.set({ npcBook: { code }, bag: null, questLog: null }); },
    closeNpcNotebook() { ui.set({ npcBook: null }); canvas.focus({ preventScroll: true }); },
    // 🧭 첫 산책 안내: 단계 건너뛰기 · 그만 보기 · 메뉴에서 다시 보기 · 처음 보는 기능 사용법 닫기
    tutorialSkip() { tutorial.skip(); canvas.focus({ preventScroll: true }); },
    tutorialQuit() { tutorial.quit(); canvas.focus({ preventScroll: true }); },
    tutorialRestart() { if (mode !== 'world' && mode !== 'interior') return; hideHint(); tutorial.restart(); },
    openRacingCenter() {
      const entrance = world.interactables.find((item) => item.game === 'racing');
      if (entrance) enterRacing(entrance);
    },
    closeHowto() { tutorial.closeHowto(); canvas.focus({ preventScroll: true }); },
    // 카드의 바로 하기 버튼: 말 걸기는 가까운 이웃까지 길 안내, 나머지는 그 창을 엶 (카드가 지도 · 퀘스트를 가리는 좁은 화면에서도 진행)
    tutorialAct() {
      const id = ui.get().tutorial?.id;
      if (id === 'talk') findNeighbor();
      else if (id === 'map') { if (mode === 'world' && !ui.get().mapBig) toggleMap(); }
      else if (id === 'bag') api.openBag();
      else if (id === 'phone') api.openPhone();
      else if (id === 'quest') api.openQuestLog();
    },
    // 🎨 내 화면에서만 주민 꾸미기 (설계 14-3): 대화창 🎨 · 수첩 카드 [꾸미기] → 고르기 창 (ui.npcLook = { code })
    openNpcLook(code) {
      if (!llmNpcs.has(code) && !LLM_NPCS.some((d) => d.code === code)) { toast('그 주민은 섬에서 아직 안 보여요'); return; }
      sfx.click(); ui.set({ npcLook: { code } });
    },
    closeNpcLook() { ui.set({ npcLook: null }); if (!dialog) canvas.focus({ preventScroll: true }); },
    // 고르기 창이 보여 줄 것: 원래 이름 · 지금 별명 · 지금 몸 · 회원인지 (손님은 별명만)
    npcLookOf(code) {
      const r = llmNpcs.get(code), look = npcLookBook.get(code);
      return { code, name: r?.def.name || code, tag: r?.def.tag || '#C9A77A', nick: look?.nickname || '', vehicleId: look?.vehicleId || null, member: npcMember() };
    },
    // 주민 몸으로 고를 수 있는 내 앞모습 캐릭터 탈것 (회원만) → [{ id, name, revision, thumbUrl, colors }]
    async npcLookVehicles() { return npcMember() ? (await npcApi.lookVehicles()).items || [] : []; },
    // 저장 → { ok, message }. 처음 별명이면 주민이 대화창에서 한 번 반응 (대화창이 닫혀 있으면 토스트)
    async saveNpcLook(code, { vehicleId = null, nickname = '' } = {}) {
      let r;
      try { r = await npcLookBook.save(code, { vehicleId, nickname }); }
      catch (e) { return { ok: false, message: lookError(e) }; }
      applyNpcLook(code);
      if (dialog?.lookCode === code) {
        const name = llmNpcs.get(code)?.def.name || code, nick = npcNick(code);
        dialog.sub = nick ? name : ''; dialog.baseName = nick || name; dialog.name = dialog.baseName;
        if (r.reaction && !dialog.thinking) { dialog.heard = ''; showNpcReply(dialog, { speech: r.reaction.speech, emotion: r.reaction.emotion }); return { ok: true }; }
        pushDialog();
      }
      if (r.reaction) { sfx.talk(); toast(`💬 ${npcShown(code, code)}: ${r.reaction.speech}`); }
      return { ok: true };
    },
    async resetNpcLook(code) {
      try { await npcLookBook.reset(code); }
      catch (e) { return { ok: false, message: lookError(e) }; }
      applyNpcLook(code);
      if (dialog?.lookCode === code) { const name = llmNpcs.get(code)?.def.name || code; dialog.sub = ''; dialog.baseName = name; dialog.name = name; pushDialog(); }
      return { ok: true };
    },
    // 수첩 카드의 지금 자리: 섬에 세운 주민(계획표대로 걷는 주민)의 자리 · 동네 이름 · 생김새
    npcNotebookLive() {
      const out = {};
      for (const [code, { def, npc }] of llmNpcs) {
        if (!npc || !Number.isFinite(npc.x)) continue;
        out[code] = { x: npc.x, z: npc.z, area: world.areaName(npc.x, npc.z) || zoneAt(npc.x, npc.z), look: def?.look || null, name: def?.name, nick: npcNick(code) };
      }
      return out;
    },
    // [길 안내] · [자동이동]: 그 주민이 지금 서 있는 자리로 (주민은 계속 움직이니 가까이 가면 다시 찾으면 됨)
    guideToNpc(code, automatic = false) {
      const r = llmNpcs.get(code);
      if (!r?.npc) { toast('그 주민은 섬에서 아직 안 보여요'); return; }
      if (mode !== 'world') { toast('밖으로 나가면 길 안내를 시작할 수 있어요'); return; }
      const name = npcShown(code, r.def?.name || '주민');
      const result = startNavigationTo({ x: r.npc.x, z: r.npc.z, name: `${name} 있는 곳` }, automatic);
      if (result.ok) { ui.set({ npcBook: null }); toast(`${name}에게 ${automatic ? '자동이동' : '길 안내'}를 시작해요`); }
    },
    async refreshQuests() { await Promise.all([story.refresh(), quest.refresh()]); },
    callCar: () => callCar(),
    // 🚗 내 차 만들기 (MVP 3)
    openGarage,
    ride, // 친구 차 같이 타기 (RidePanel 이 answer · leave · cancel 을 부름)
    setCoins(balance) { save.setCoins(balance); }, // 19단계 대회 보상 뒤 서버 잔액
    closeGarage() { ui.set({ garage: null }); canvas.focus({ preventScroll: true }); },
    refreshMyCar: () => equipMyCar(),
    rideDrawnVehicle,
    // 지운 그린 탈것을 타고 있었으면 내려놓고 원래 차로
    dropDrawnVehicle() { if (!car.driving) dropDrawn(); },
    // 지금 탈것의 성능 모델 코드 (상점의 '사용 중' 표시)
    currentModelCode() {
      if (drawnRide) return drawnRide.modelCode ?? STARTER_MODEL;
      if (myVehicleAssetId) return myVehicleDetail?.vehicleTemplate?.model?.modelCode ?? STARTER_MODEL;
      return localModel?.modelCode ?? STARTER_MODEL;
    },
    // 산(보유) 모델을 지금 탈것에 입힌다. 시스템 차(기본 차 · 기준 차)는 차종 차체도, 그린 탈것 · AI 차는 성능만.
    //  그린 탈것 → 섀시에 새 physics 로 다시 얹음 · 저장한 서버 차 → 서버가 소유 확인 후 저장(PUT) → 다시 받음
    //  서버 차가 없으면(손님 · 아직 안 고름) 이번 판 기본 차에만
    async applyVehicleModel(m) {
      if (car.driving) { toast('차에서 내린 다음 바꿀 수 있어요'); return { applied: false }; }
      if (!m?.owned) return { applied: false, reason: 'not-owned' };
      if (drawnRide) {
        // 저장한 그린 탈것이면 서버에도 성능을 남긴다 (서버가 보유 확인 · revision 으로 늦은 저장 방지)
        const saved = drawnRide.model.saved;
        if (drawnRide.savedId && saved) drawnRide.model.saved = await updateDrawnVehicle(drawnRide.savedId, { modelCode: m.modelCode, revision: saved.revision });
        unmountDrawn();
        drawnRide.physics = m.physics; drawnRide.modelCode = m.modelCode;
        mountDrawn();
        return { applied: true, target: 'drawn' };
      }
      if (myVehicleAssetId) {
        await applyVehicleModel(myVehicleAssetId, m.modelCode);
        const r = await equipMyCar();
        // 시스템 기준 차(PROCEDURAL)면 차종 차체로 바뀜 · AI GLB 차는 겉모습 그대로
        return { applied: true, target: 'vehicle', chassis: !!(r?.procedural || r?.fallback) };
      }
      localModel = { modelCode: m.modelCode, physics: m.physics, bodyClass: m.bodyClass, grade: m.grade?.code, realModel: m.appearance?.realModel ?? null };
      return { applied: true, target: 'local', chassis: useLocalChassis() };
    },
    get seatPreviewLook() { return S.look; },
    get drawnVehicle() { return drawnRide?.model ?? null; },
    // 차고에서 색을 저장함: 지금 타는 그 차면 바로 입힘 (GLB 다시 안 받음). 다른 주민에게는 서버가 알림
    myCarAppearanceSaved(vehicleAssetId, appearance) {
      if (!vehicleAssetId || vehicleAssetId !== myVehicleAssetId) return false;
      if (myVehicleDetail) myVehicleDetail = { ...myVehicleDetail, appearance };
      return setMyVehicleAppearance(car, appearance, { isBorrowed: !!ride.lent, isRental: !!licenseRentalCar.active, isDrawn: !!drawnRide });
    },
    async chooseMyCar(assetId, announce = true) {
      if (!myWorldId) { const w = await findWorld(); myWorldId = w?.id ?? null; }
      if (!myWorldId) throw new Error('월드를 찾지 못했어요');
      await chooseVehicle(myWorldId, assetId);
      prefs.set(CAR_DESIGN, undefined);
      dropDrawn(); // 서버 차를 고르면 그린 탈것은 내려놓음 (서버의 소환 선택도)
      await clearDrawnSelection().catch(() => {});
      await equipMyCar(announce);
    },
    coinsChanged(balance) {
      if (typeof balance !== 'number') return;
      save.setCoins(balance);
    },
    marketWallet(balance, owner) {
      if (save.member && save.authenticated && save.playerId === owner) save.setCoins(balance);
    },
    // 🧺 부스 화면에서: 꽃다발 수 다시 · 채소 부스 → 씨앗 · 텃밭(농장 상점 화면)
    bouquetsChanged(n) { if (typeof n === 'number') ui.set({ bouquets: n }); else void refreshBouquets(); },
    openFarmShop() { openShopPanel('farmshop'); },
    // 🌸 폰 친구 목록 [꽃 보내기] (친구가 섬에 없어도 됨)
    giveFlower(playerId, nickname) { return giveFlower(playerId, nickname); },
    async refreshMarketAppearance(targets) {
      if (prefs.get(CAR_DESIGN) || S.look.print) await equipMyCar();
      return marketAppearance.refresh(save.member && save.authenticated ? save.playerId : null, targets);
    },
    // 퀘스트를 주는 주민 (섬에 세워 둔 자리): { x, z, giver, place }
    questGiver(code) { const it = world.interactables.find((i) => i.kind === 'quest' && (i.questCode === code || i.questCodes?.includes(code))); return it ? { x: it.x, z: it.z, giver: it.giver, place: it.place } : null; },
    questCollectLocations(code) {
      return code === quest.giverIt.questCode ? quest.fruits.filter((f) => f.available && !f.it.hidden).map((f) => ({ x: f.it.x, z: f.it.z, label: '농부의마켓 과일 수집 장소' })) : [];
    },
    guideQuestLocation(x, z, name, automatic = false) {
      if (mode !== 'world') { toast('밖으로 나가면 퀘스트 길 안내를 시작할 수 있어요'); return; }
      const result = startNavigationTo({ x, z, name }, automatic);
      if (result.ok) { ui.set({ questLog: null, npcBook: null, bag: null }); toast(`${name}까지 ${automatic ? '자동이동' : '길 안내'}를 시작해요`); }
    },
    // 큰 지도를 열고 그 자리를 가운데에 핀으로 보여 줌
    // 주민 수첩 [지도에서 보기]: 큰 지도를 열고 그 주민에 초점 (걸어가면 표시가 따라감)
    showNpcOnMap(code) {
      ui.set({ questLog: null, npcBook: null, bag: null });
      const d = mapNpcDots().find((n) => n.code === code);
      if (!d) { toast('그 주민은 섬에서 아직 안 보여요'); return; }
      if (mode !== 'world') { toast(`밖으로 나가면 지도에서 ${d.label} 자리를 볼 수 있어요`); return; }
      if (!ui.get().mapBig) toggleMap();
      api.focusMapPlace(npcPlaceId(code));
    },
    showOnMap(x, z, label) {
      ui.set({ questLog: null, npcBook: null, bag: null });
      if (mode !== 'world') { toast(`밖으로 나가면 지도에서 ${label} 자리를 볼 수 있어요`); return; }
      if (!ui.get().mapBig) toggleMap();
      mapFocus = { x, z, label }; mmv.big = Math.max(mmv.big, 2.5 * WORLD_SCALE); mmv.cx = x; mmv.cz = z; // 그 자리를 가운데에 크게
    },
    async showFish(id) {
      const canShow = () => !!fishShowAt() && save.authenticated && !seaFishing.active && !car.driving && !taxi.riding && !ride.riding && !firstTut && !homePlacing && !interior?.homeSeat;
      if (!canShow()) { toast('섬이나 집 안에서 서 있는 상태로 물고기를 자랑해 주세요.'); return false; }
      const request = ++fishShowRequest, owner = save.playerId;
      try {
        const fish = await fishingApi.showcase(id);
        if (request !== fishShowRequest || save.playerId !== owner || !canShow()) return false;
        stopNavigation(); keys.clear(); ui.set({ bag: null, phone: null }); focusGame(canvas);
        fishShownAt = fishShowAt(); fishShowcase.show(fish); toast(fish.name + ' ' + fish.lengthCm + 'cm! 주변에 자랑하고 있어요.');
        return true;
      } catch (e) { if (request === fishShowRequest) toast(e.message || '물고기를 꺼내지 못했어요.'); return false; }
    },
    closeBag() { ui.set({ bag: null }); focusGame(canvas); },
    closeAquarium() { ui.set({ aquarium: null }); focusGame(canvas); },
    // 선착장 메뉴 (BoatDockPanel): 내 보트 상태 · 수상택시 · 내 보트 타기 · 회수 · 보트 고르기
    boatState() { return ownBoat.state; },
    async boatRefresh() { return ownBoat.refresh(); },
    closeBoatDock() { ui.set({ boatDock: null }); focusGame(canvas); },
    boatDockTaxi(pierId) {
      ui.set({ boatDock: null }); focusGame(canvas);
      const pier = world.piers.find((p) => p.id === pierId);
      if (pier && mode === 'world' && !taxi.riding) boardTaxi(pier);
    },
    async boatDockRide(pierId) {
      const pier = world.piers.find((p) => p.id === pierId);
      if (!pier || mode !== 'world' || taxi.riding || car.driving || ride.riding) return { ok: false };
      const r = await ownBoat.launchAndBoard(pierId);
      if (!r.ok) {
        toast(r.message);
        if (r.elsewhere?.stand) startNavigationTo({ x: r.elsewhere.stand[0], z: r.elsewhere.stand[1], name: `${r.elsewhere.name} 선착장` });
        return r;
      }
      ui.set({ boatDock: null }); focusGame(canvas);
      if (mode !== 'world' || taxi.riding) return r;
      save.savePosition(pier.land[0], pier.land[1], yaw); // 끊기면 이 선착장에서 다시 시작 (보트도 서버가 선착장에 둠)
      taxi.setHull(r.hull);
      boardTaxi(pier, false, { boatId: r.boat.id, name: r.boat.name });
      toast(`${r.boat.name} 출발! Space 제동 · 멈추면 E로 낚시 · 선착장 앞에서 E로 내려요`);
      return r;
    },
    async boatDockRecall() {
      const r = await ownBoat.recall();
      toast(r.ok ? '보트를 회수했어요. 차고에서 다른 보트를 고를 수 있어요' : r.message);
      return r;
    },
    async boatSelect(id) { return ownBoat.select(id); },
    boatDockGarage() { ui.set({ boatDock: null }); openGarage('boats'); },
    // 수족관 창에서 넣기 · 꺼내기 뒤 바뀐 물고기 → 지금 집 수족관에 바로 반영
    aquariumChanged(fish) { if (interior?.kind === 'home' && interior.setAquariumFish) interior.setAquariumFish(fish); },
    openSurvival() {
      if (mode !== 'world') return;
      if (car.driving || ride.riding || taxi.riding || trainRide || tour) { toast('탑승을 마친 다음 시작해 주세요'); return; }
      closeDialog(); stopNavigation(); keys.clear();
      ui.set({ bag: null, questLog: null, npcBook: null, garage: null, phone: null, photo: null });
      miniEntry = { ret: [player.position.x, player.position.z] }; mini = getGame('survival');
      transition(() => setMode('mini'));
    },
    openSoccerMultiplayer() {
      if (mode !== 'mini' || mini?.meta.id !== 'soccer' || mini.state !== 'choose') return;
      if (!save.authenticated) { toast('로그인한 뒤 멀티 축구에 참가해 주세요'); return; }
      keys.clear(); removeEventListener('keydown', mini.chooseKey); mini.leave();
      miniEntry = { ...miniEntry, game: 'soccermulti' }; mini = getGame('soccermulti');
      transition(() => setMode('mini'));
    },
    openDuckboatMultiplayer() {
      if (mode !== 'mini' || mini?.meta.id !== 'duckboat' || mini.state !== 'choose') return;
      if (!save.authenticated) { toast('로그인한 뒤 오리배 같이 하기에 참가해 주세요'); return; }
      keys.clear(); removeEventListener('keydown', mini.chooseKey); mini.leave();
      miniEntry = { ...miniEntry, game: 'duckboatmulti' }; mini = getGame('duckboatmulti');
      transition(() => setMode('mini'));
    },
    // 63빌딩 무한의 계단 설명 화면 → 팀 이어달리기 (stairsRelay.js · 로그인한 회원만)
    openStairsRelay() {
      if (mode !== 'mini' || mini?.meta.id !== 'stairs' || mini.state !== 'choose') return;
      if (!save.authenticated) { toast('로그인한 뒤 계단 이어달리기에 참가해 주세요'); return; }
      keys.clear(); removeEventListener('keydown', mini.chooseKey); mini.leave();
      miniEntry = { ...miniEntry, game: 'stairsrelay' }; mini = getGame('stairsrelay');
      transition(() => setMode('mini'));
    },
    openSurvivalCoop() {
      const fromSelector = mode === 'mini' && mini?.meta.id === 'survival' && mini.state === 'choose' && !mini.chosen;
      if (mode !== 'world' && !fromSelector) return;
      if (!save.authenticated) { toast('로그인한 뒤 협동 생존에 참가해 주세요'); return; }
      if (car.driving || ride.riding || taxi.riding || trainRide || tour) { toast('탑승을 마친 다음 시작해 주세요'); return; }
      closeDialog(); stopNavigation(); keys.clear(); coop.release();
      ui.set({ bag: null, questLog: null, npcBook: null, garage: null, phone: null, photo: null });
      if (fromSelector) mini.leave();
      else miniEntry = { ret: [player.position.x, player.position.z] };
      mini = getGame('survivalcoop');
      transition(() => setMode('mini'));
    },
    openBattleRoyale() {
      if (mode !== 'world') return;
      if (!save.authenticated) { toast('로그인한 뒤 배틀로얄에 참가해 주세요'); return; }
      if (car.driving || taxi.riding || trainRide || tour) { toast('탑승을 마친 다음 시작해 주세요'); return; }
      closeDialog(); stopNavigation(); keys.clear(); coop.release();
      ui.set({ bag: null, questLog: null, garage: null, phone: null, photo: null });
      if (!battleWithCompanion()) openBattlePage();
    },
    // 📱 폰: app = null(홈 화면) | 'car' | 'settings' | 'friends' | 'mail' — 다른 창을 여는 앱은 폰을 닫고 그 창을 엶
    openPhone(app = null, extra = {}) {
      if (mode !== 'world' && mode !== 'interior') return;
      if (tour || trainRide || ui.get().photo) return;
      keys.clear(); closeDialog();
      if (cab) closeCab();
      if (ui.get().shop) closeShop();
      ui.set({ bag: null, questLog: null, npcBook: null, garage: null });
      if (app && !enterPhoneApp(app)) { if (!ui.get().phone) return; app = null; } // 못 여는 앱이면 홈 화면 (이미 열려 있으면 그대로)
      sfx.open();
      ui.set({ phone: { app, ...extra } });
    },
    phoneApp(app, extra) {
      if (!ui.get().phone) return;
      leavePhoneApp(app);
      if (app && app !== ui.get().phone.app && !enterPhoneApp(app)) return;
      const onsite = app === 'learning' && interior?.studySeat ? { onsite: true } : {};
      sfx.click(); ui.set({ phone: { app, ...onsite, ...extra } });
    },
    studyStatus(state) { interior?.setStudyStatus?.(state); },
    // 바꾼 뒤 내 섬 접속으로도 알림: 닉네임 저장을 받은 서버와 섬 서버가 다를 수 있음 (blue/green 전환 중)
    async renameNickname(nickname) {
      const session = propertySession();
      const r = await save.renameNickname(nickname);
      if (r.ok && isCurrentPropertySession(session)) {
        others.rename(net.me, r.nickname, r.nickname); net.renamed();
        renameActiveHome(r.nickname, housing, interior, ui, placedHomes);
        placedHomes.renameMine(r.nickname);
        void refreshPropertyBuildings();
      }
      return r;
    },
    // gift: 처음 30분 학습을 마치면 받는 싸피 후드 (서버가 옷장에 넣음 → 옷장 목록 다시 받기)
    learningClaimed(xp, title, gift) {
      if (!gift) { toast(`✨ 개발 경험치 +${xp} · ${title}`); return; }
      toast(`🎁 ${gift.name} 증정! 옷장에서 입어 보세요 · 개발 경험치 +${xp}`, 4200);
      save.loadCustomization({ autoInit: false }).catch(() => {});
    },
    // 💬 친구와 1:1 대화 열기 (폰 친구 앱 안)
    openDm(friend) {
      if (!ui.get().phone) api.openPhone();
      if (ui.get().phone) ui.set({ phone: { app: 'friends', with: { playerId: friend.playerId, nickname: friend.nickname } } });
    },
    refreshSocial: () => refreshSocial(),
    // 👥 섬에 있는 친구 옆으로 자동으로 걸어가기 (친구는 회원 이름으로 찾음)
    goToFriend(nickname) {
      const r = [...others.list.values()].find((o) => o.member === nickname);
      if (!r) { toast(`${nickname}님은 지금 동글서울에 없어요`); return; }
      if (mode !== 'world') { toast('밖으로 나간 다음 찾아갈 수 있어요'); return; }
      if (r.place !== 'world') { toast(`${nickname}님은 지금 ${others.where(r.place, r.av.root.position.x, r.av.root.position.z)}에 있어요`); return; }
      const p = r.av.root.position;
      ui.set({ phone: null });
      startNavigationTo({ x: p.x, z: p.z, name: `${nickname}님 옆` }, true);
    },
    // 🏠 친구의 배치형 단독주택 (집 목록의 주인 이름 = 회원 이름 · 한 사람당 한 채) — 없으면 null
    friendHome: (nickname) => placedHomes.list().find((h) => h.ownerName === nickname) || null,
    // 🏠 폰 친구 목록에서 친구 집에 바로 놀러 가기 (택시로 내 집 갈 때처럼 그 집 문 앞에 내림 · 들어가기는 문 앞 E)
    visitFriendHome(nickname) {
      const h = api.friendHome(nickname);
      if (!h) { toast(`${nickname}님은 아직 섬에 지은 집이 없어요`); return; }
      if (mode === 'interior') { toast(interior?.kind === 'home' ? '집에서 나간 다음 놀러 갈 수 있어요' : '밖으로 나간 다음 놀러 갈 수 있어요'); return; }
      if (mode !== 'world') return;
      if (car.driving || ride.riding || taxi.riding) { toast('내린 다음 놀러 갈 수 있어요'); return; }
      const door = placedHomes.doorOf(h.propertyId);
      if (!door?.ret) { toast('집 정보를 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요'); void refreshHomeSites(); return; }
      if (homePlacing) cancelHomePlacement();
      leavePhoneApp(null); ui.set({ phone: null }); canvas.focus({ preventScroll: true });
      stopNavigation(); keys.clear();
      const [x, z] = door.ret;
      transition(() => {
        ui.set({ travel: { kind: 'cab', title: `🏠 ${nickname}님 집으로 가는 중…`, sub: '친구 집 앞으로 무료 이동해요' } });
        player.position.set(x, world.groundY(x, z), z); airborne = false; vy = 0;
        net.warp('taxi'); // 정상 순간이동 → 서버 이동 판정이 한 번 재지 않음 (14번 T4)
        yaw = door.retYaw || 0; player.rotation.y = yaw;
        snapCamera();
        setTimeout(() => transition(() => { ui.set({ travel: null }); sfx.open(); toast(`🏠 ${nickname}님 집 앞에 도착했어요!`); }), 1500);
      });
    },
    closePhone() { leavePhoneApp(null); ui.set({ phone: null }); canvas.focus({ preventScroll: true }); },
    // 폰에서 다른 창으로: 폰을 닫고 그 창을 엶
    fromPhone(fn) { leavePhoneApp(null); ui.set({ phone: null }); canvas.focus({ preventScroll: true }); fn(); },
    // 👕 옷장: 어디서든 가진 옷으로 갈아입기 (섬 위에서는 내 주민 모습이 바로 바뀜)
    openWardrobe() {
      if (mode !== 'world' && mode !== 'interior') return;
      if (car.driving || ride.riding || taxi.riding) { toast('내린 다음 갈아입을 수 있어요'); return; }
      if (interior?.placing || ui.get().propertyEditing) { toast('가구 배치를 마친 다음 갈아입을 수 있어요'); return; }
      openShopPanel('wardrobe'); // 옷장은 갈아입기만 (직접 그리기는 옷가게에서)
    },
    // 옷장 카메라: 'face' 얼굴 · 'body' 온몸
    wardrobeZoom(zoom) { const shop = ui.get().shop; if (shop?.kind === 'wardrobe' && shop.zoom !== zoom) ui.set({ shop: { ...shop, zoom } }); },
    // 👕 옷장: 얼굴 · 피부톤 · 머리 · 신발/바지 색은 무료로 바로 바뀜
    async changeBase(patch) {
      const r = await save.changeBase(patch);
      if (r.ok) { sfx.click(); showLook(); marketAppearance.render(); net.lookChanged(S.look); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    outfits: () => save.outfits(),
    async saveOutfit(name) {
      const r = await save.saveOutfit(name);
      if (r.ok) { sfx.gold(); toast(`'${r.outfit.name}' 코디를 저장했어요`); } else { sfx.miss(); toast(r.message); }
      return r;
    },
    deleteOutfit: (id) => save.deleteOutfit(id),
    async wearOutfit(o) {
      const r = await save.wearOutfit(o);
      if (r.ok) { sfx.gold(); showLook(); marketAppearance.render(); net.lookChanged(S.look); toast(r.missing?.length ? `'${o.name}' 코디를 입었어요 (이제 없는 옷 ${r.missing.length}개는 빼고)` : `'${o.name}' 코디로 갈아입었어요!`); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    // 🏠 내 집: 회원은 집 고르기(내 집 들어가기·사기), 손님은 우리 집으로 바로 (나오면 부른 자리로)
    openHome() {
      if (mode === 'interior') { toast(interior?.kind === 'home' ? '이미 집 안이에요' : '밖으로 나간 다음 집에 갈 수 있어요'); return; }
      if (mode !== 'world') return;
      if (car.driving || ride.riding || taxi.riding) { toast('내린 다음 집에 갈 수 있어요'); return; }
      const door = hereDoor();
      if (save.member && save.authenticated) { shopDoor = door; openShopPanel('realty', { tab: 'mine', remote: true }); } // 폰: 매물은 안 보여 줌
      else { sfx.open(); enterShop(door); }
    },
    // 📷 카메라: HUD 를 숨기고 지금 화면을 그대로 찍음
    openPhoto() {
      if (mode !== 'world' && mode !== 'interior') return;
      keys.clear();
      ui.set({ phone: null, photo: { shot: null } });
      canvas.focus({ preventScroll: true });
      toast('Space 또는 셔터로 찰칵! 드래그로 각도를 바꿔요');
    },
    snapPhoto() {
      if (!ui.get().photo || ui.get().photo.shot) return;
      if (mode === 'world') renderer.render(world.scene, camera);
      else if (mode === 'interior' && interior) renderer.render(interior.scene, interior.camera);
      else return;
      sfx.click();
      ui.set({ photo: { shot: renderer.domElement.toDataURL('image/png') } });
    },
    // 🐞 버그 · 의견 보내기: 자동 첨부(장소 · 좌표 · FPS)와 지금 3D 화면 (HUD · 폰은 안 찍힘)
    feedbackContext() {
      const p = mode === 'interior' && interior?.player ? interior.player.position : player.position;
      const hud = ui.get().hud || {};
      const r1 = (v) => Math.round(v * 10) / 10;
      return { place: myPlace(), area: [hud.area, hud.zone].filter(Boolean).join(' · '), x: r1(p.x), z: r1(p.z), fps: Math.round(fps) };
    },
    captureScreen() {
      if (mode === 'world') renderer.render(world.scene, camera);
      else if (mode === 'interior' && interior) renderer.render(interior.scene, interior.camera);
      else return null;
      return renderer.domElement.toDataURL('image/png');
    },
    retakePhoto() { if (ui.get().photo) ui.set({ photo: { shot: null } }); },
    closePhoto() { ui.set({ photo: null }); canvas.focus({ preventScroll: true }); },
    resetView() { resetView(); toast('시점을 처음대로 돌렸어요'); },
    toggleFirstPerson() { toggleFirstPerson(); },
    toggleRoomView() { toggleRoomView(); },
    games: () => Object.entries(GAMES).map(([id, G]) => ({ id, title: G.meta.title })),
    // 가게
    closeShop, leaveShop, startPlacing,
    setMarketCamera(mode) {
      if (interior?.kind === 'noryangjin' && interior.setCameraMode(mode)) {
        ui.set({ marketCamera: mode, roomView: { overview: interior.view.overview } });
        keys.clear(); canvas.focus({ preventScroll: true });
      }
    },
    // 회원 집 (MVP 5)
    openPoker() {
      if (!save.member || !save.authenticated) { toast('포커는 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior?.kind !== 'casino') return;
      keys.clear(); hideHint(); ui.set({ casino: { kind: 'poker' } });
    },
    openMarble() {
      if (!save.member || !save.authenticated) { toast('동글마블은 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior?.kind !== 'casino') return;
      keys.clear(); hideHint(); ui.set({ casino: { kind: 'marble', look: structuredClone(S.look) } });
    },
    openBlackjack() {
      if (!save.member || !save.authenticated) { toast('블랙잭은 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior?.kind !== 'casino') return;
      keys.clear(); hideHint(); ui.set({ casino: { kind: 'blackjack' } });
    },
    async sitRoulette(seatNo) {
      if (!save.member || !save.authenticated) { toast('룰렛은 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior !== floorRouletteRoom || !floorRoulette || floorRoulette.busy) return;
      keys.clear(); hideHint();
      const session = floorRoulette, room = interior;
      ui.set({ casino: { ...session.state, kind: 'roulette', floor: true, loading: true, busy: true } });
      try {
        const snapshot = await session.command('seat', seatNo);
        if (!snapshot || floorRoulette !== session) return;
        room.sitRoulette(snapshot.mySeatNo);
        ui.set({ casino: { ...snapshot, kind: 'roulette', floor: true, busy: false } });
      } catch (error) {
        if (floorRoulette !== session) return;
        ui.set({ casino: null });
        toast(error.message || '의자에 앉지 못했어요. 다른 빈자리를 이용해 주세요.');
        canvas.focus({ preventScroll: true });
      }
    },
    async betRouletteChips(amount) {
      const session = floorRoulette;
      if (!session || session.busy || !ui.get().casino?.floor) return;
      ui.set({ casino: { ...ui.get().casino, busy: true, error: null } });
      try {
        const snapshot = await session.command('bet', amount);
        if (snapshot && floorRoulette === session && ui.get().casino?.floor)
          ui.set({ casino: { ...snapshot, kind: 'roulette', floor: true, busy: false } });
      } catch (error) {
        if (floorRoulette === session && ui.get().casino?.floor)
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message || '베팅을 확인하지 못했어요. 같은 금액으로 다시 시도해 주세요.' } });
      }
    },
    async standRoulette() {
      const session = floorRoulette;
      if (!session || session.busy || !ui.get().casino?.floor) return;
      ui.set({ casino: { ...ui.get().casino, busy: true } });
      try {
        const snapshot = await session.command('seat', null);
        if (!snapshot || floorRoulette !== session) return;
        floorRouletteRoom?.standRoulette();
        ui.set({ casino: null });
        keys.clear();
        canvas.focus({ preventScroll: true });
      } catch (error) {
        if (floorRoulette === session && ui.get().casino?.floor)
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message || '자리에서 일어나지 못했어요. 다시 시도해 주세요.' } });
      }
    },
    async openRoulette() {
      if (!save.member || !save.authenticated) { toast('룰렛은 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior?.kind !== 'casino') return;
      keys.clear(); hideHint();
      const token = ++rouletteToken;
      ui.set({ casino: { kind: 'roulette', loading: true } });
      try {
        const current = await rouletteApi.state();
        if (token !== rouletteToken) return;
        if (current) showRoulette(current, token);
        else await showRouletteLobby(token);
      }
      catch (error) {
        if (token !== rouletteToken) return;
        if (ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, loading: false, error: error.message || '룰렛 방을 불러오지 못했어요.' } });
      }
      if (token === rouletteToken) pollRoulette(token);
    },
    async createRouletteRoom(name, password) {
      const token = rouletteToken;
      if (ui.get().casino?.kind !== 'roulette' || ui.get().casino.busy) return;
      rouletteRequest++;
      ui.set({ casino: { ...ui.get().casino, busy: true, error: null } });
      try {
        const joined = await rouletteApi.create(name, password);
        if (token !== rouletteToken) { void rouletteApi.leave().catch(() => {}); return; }
        showRoulette(joined, token);
      }
      catch (error) {
        try { showRoulette(await rouletteApi.state(), token); } catch { /* Poll will retry. */ }
        if (token === rouletteToken && ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message } });
      }
    },
    async joinRoulette(roomId, password) {
      const token = rouletteToken;
      if (ui.get().casino?.kind !== 'roulette' || ui.get().casino.busy) return;
      rouletteRequest++;
      ui.set({ casino: { ...ui.get().casino, busy: true, error: null } });
      try {
        const joined = await rouletteApi.join(roomId, password);
        if (token !== rouletteToken) { void rouletteApi.leave().catch(() => {}); return; }
        showRoulette(joined, token);
      }
      catch (error) {
        try { showRoulette(await rouletteApi.state(), token); } catch { /* Poll will retry. */ }
        if (token === rouletteToken && ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message } });
      }
    },
    async leaveRouletteRoom() {
      const token = rouletteToken;
      const current = ui.get().casino;
      if (current?.kind !== 'roulette' || !current.roomId || current.busy) return;
      rouletteRequest++;
      if (Number.isFinite(current.coinBalance)) save.setCoins(current.coinBalance);
      ui.set({ casino: { ...current, busy: true, error: null } });
      try { await rouletteApi.leave(); await showRouletteLobby(token); }
      catch (error) {
        if (token === rouletteToken && ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message } });
      }
    },
    async rouletteAction(kind, amount) {
      const token = rouletteToken;
      if (ui.get().casino?.kind !== 'roulette' || ui.get().casino.busy) return;
      rouletteRequest++;
      ui.set({ casino: { ...ui.get().casino, busy: true, error: null } });
      try {
        const roundId = ui.get().casino.roundId;
        const key = kind === 'bet' && roundId ? `roulette-bet-${roundId}` : undefined;
        showRoulette(await rouletteApi.action(kind, key, amount), token);
      } catch (error) {
        if (token === rouletteToken && ui.get().casino?.kind === 'roulette')
          ui.set({ casino: { ...ui.get().casino, busy: false, error: error.message || '룰렛 동작에 실패했어요.' } });
      }
    },
    revealRouletteResult(spinKey) {
      if (rouletteUnrevealedSpin !== spinKey) return;
      rouletteUnrevealedSpin = null;
      const current = ui.get().casino;
      if (current?.kind === 'roulette' && `${current.roundId}:${current.spunAt}` === spinKey) {
        if (Number.isFinite(current.coinBalance)) save.setCoins(current.coinBalance);
        if (current.payout != null && Number.isFinite(Number(current.payout)))
          toast(`${Number(current.payout) === 0 ? '꽝! ' : ''}${Number(current.payout).toLocaleString()}냥 획득!`);
      }
    },
    openCasinoLounge() {
      if (mode !== 'interior' || interior?.kind !== 'casino') return;
      keys.clear(); hideHint();
      ui.set({ casino: { kind: 'lounge' } });
    },
    async openCasino() {
      if (!save.member || !save.authenticated) { toast('777은 로그인한 주민만 이용할 수 있어요'); return; }
      if (mode !== 'interior' || interior?.kind !== 'casino') { toast('카지노 안의 슬롯머신 앞에서 이용해 주세요'); return; }
      keys.clear(); hideHint();
      ui.set({ casino: { kind: 'slot', phase: 'READY', loading: true, busy: false } });
      await currentSlotSession().open();
    },
    closeCasino() {
      if (ui.get().casino?.kind === 'lounge') { window.dispatchEvent(new Event('casino-lounge-close')); return; }
      if (ui.get().casino?.floor) { void api.standRoulette(); return; }
      if (ui.get().casino?.kind === 'roulette') stopRoulette();
      else if (ui.get().casino?.busy) return;
      if (ui.get().casino?.kind === 'slot') closeSlotSession();
      ui.set({ casino: null });
      canvas.focus({ preventScroll: true });
    },
    async spinCasino() {
      const state = ui.get().casino;
      if (state?.kind !== 'slot' || state.phase === 'SPINNING' || state.loading) return;
      const session = currentSlotSession();
      const request = session.spin();
      if (session.state.phase === 'SPINNING') {
        casinoSlotSound?.stop();
        casinoSlotSound = sfx.slotSpin();
      }
      await request;
    },
    settleCasinoReel(index) { casinoSlotSound?.stopReel(index); },
    revealCasinoSpin(spinId) { if (ui.get().casino?.kind === 'slot') casinoSlot?.reveal(spinId); },
    async refreshCasinoSlot() {
      if (ui.get().casino?.kind !== 'slot') return;
      if (casinoSlot?.state.wager == null) await casinoSlot?.open();
      else await casinoSlot?.refresh();
    },
    async loadHomes() {
      const request = ++propertyRefresh, session = propertySession();
      const homes = await housing.load();
      if (!isCurrentPropertySession(session)) throw Object.assign(new Error('로그인 상태가 바뀌었어요. 다시 열어 주세요.'), { code: 'SESSION_CHANGED' });
      if (request === propertyRefresh) { propertyBuildings.update(homes.parcels); updateResidences(homes.parcels, homes.mine); updateOwnedMapHomes(homes.parcels, homes.mine); }
      return homes;
    },
    // 부동산 [텃밭 분양받기] → 농장 빌딩 빈 자리 중 가장 아래층 (서버 FarmService.claim)
    async claimFarmLot() {
      try {
        const r = await farmApi.claim();
        save.setCoins(r.coinBalance); sfx.coin();
        farm.apply(r); farm.hooks.claimed?.(r);
        const message = `${r.farm.name}을 분양받았어요! 농장섬 농장 빌딩 엘리베이터로 ${r.farm.floor}층에 가 보세요`;
        toast(message);
        return { ok: true, farm: r.farm, message };
      } catch (e) { sfx.miss(); const message = e?.message || '텃밭을 분양받지 못했어요. 다시 시도해 주세요.'; toast(message); return { ok: false, message }; }
    },
    // 부동산 창은 동글서울 부동산 건물 안(복덕방 너구리)에서 연다. 밖이면 건물로 길 안내
    openRealty() {
      if (!save.member || !save.authenticated) { toast('부동산은 로그인이 필요해요'); return; }
      if (mode === 'interior' && interior?.kind === 'realty') { hideHint(); openShopPanel('realty'); return; }
      const door = world.shopDoors?.realty;
      toast('부동산은 성북구 "동글서울 부동산" 건물 안에서 이용해요');
      if (mode === 'world' && door) startNavigationTo({ x: door.x, z: door.z, name: '동글서울 부동산', id: 'shop-realty' });
    },
    homeTemplates: () => housing.templates(),
    async buildHome(propertyId,templateCode) { const session=propertySession(); return homeResult(await housing.build(propertyId,templateCode),'건물이 완성됐어요',session); },
    inviteHome: (spaceId) => housing.invite(spaceId),
    revokeHomeInvites: (spaceId) => housing.revokeInvites(spaceId),
    // 🔑 집 초대 창: 내 집 안에서 코드 만들기 (메인 스토리 '집 초대 준비하기') — 남의 집은 문 앞에서 바로 들어가 구경
    openHomeInvite(kind = 'make') {
      if (kind !== 'make') return;
      if (!save.member || !save.authenticated) { toast('초대는 로그인한 주민만 쓸 수 있어요'); return; }
      if (kind === 'make' && !(mode === 'interior' && housing.active && housing.canEdit)) { toast('내 집 안에서 친구를 초대할 수 있어요'); return; }
      keys.clear(); ui.set({ homeInvite: { mode: kind }, bag: null, questLog: null, npcBook: null, phone: null });
    },
    closeHomeInvite() { ui.set({ homeInvite: null }); canvas.focus({ preventScroll: true }); },
    closeGuestbook() { ui.set({ guestbook: null }); canvas.focus({ preventScroll: true }); },
    inviteMyHome() { if (!housing.space) throw new Error('내 집 안에서 친구를 초대할 수 있어요'); return housing.invite(housing.space.spaceId); },
    revokeMyHomeInvites() { if (!housing.space) throw new Error('내 집 안에서 초대를 끊을 수 있어요'); return housing.revokeInvites(housing.space.spaceId); },
    loadLottery: () => lottery.load(),
    async claimLottery() {
      const r = await lottery.claim();
      if (r.ok) { save.setCoins(r.coinBalance); sfx.gold(); toast(`🎉 로또 당첨금 ${r.claimed.toLocaleString()}냥을 받았어요!`); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    async buyLottery(roundNo, numbers) {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인한 주민만 로또를 살 수 있어요'); return { ok: false }; }
      const r = await lottery.buy(roundNo, numbers);
      if (r.ok) { save.setCoins(r.coinBalance); sfx.coin(); toast(`${r.roundNo}회 로또를 샀어요! ${r.numbers.join(' · ')}`); }
      else { if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance); sfx.miss(); toast(r.message); }
      return r;
    },
    async buyHome(parcelId) {
      const session = propertySession();
      const r = await housing.buy(parcelId);
      if (!isCurrentPropertySession(session)) return changedPropertySession();
      updatePropertyBuildings(r, session);
      if (r.ok) { save.setCoins(r.coinBalance); farm.reset(); farm.refresh(true); sfx.coin(); toast(r.releasedFloors?.length ? `새 집을 마련했어요! 건물이 다 팔려서 ${r.releasedFloors[0]}~${r.releasedFloors.at(-1)}층 분양이 새로 열렸어요` : '새 공간을 마련했어요! 부동산 소개서에서 이용해 보세요'); }
      else { if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance); sfx.miss(); toast(r.message); }
      return r;
    },
    // 부동산 경제: 매물 상세(서버 가격 재조회) · 팔기 (수익 받기는 보유 수익이 없어 늘 0 · 옛 응답 호환). 성공하면 housing 이 지갑·목록을 다시 받아 옴
    async homeDetail(parcelId) {
      const session = propertySession(), detail = await housing.detail(parcelId);
      if (!isCurrentPropertySession(session)) throw Object.assign(new Error('로그인 상태가 바뀌었어요. 다시 열어 주세요.'), { code: 'SESSION_CHANGED' });
      return detail;
    },
    homeMarket: (parcelId) => housing.market(parcelId),
    async claimHomeIncome(propertyId) {
      const session = propertySession();
      const r = await housing.claim(propertyId);
      return homeResult(r, r.claimedIncome > 0 ? `부동산 수익 ${r.claimedIncome.toLocaleString()}냥을 받았어요` : '받을 수익이 없어요', session);
    },
    async sellHome(propertyId) {
      const session = propertySession();
      const r = await housing.sell(propertyId);
      if (isCurrentPropertySession(session) && r.ok) { farm.reset(); farm.refresh(true); placedHomes.remove(propertyId); }
      return homeResult(r, `${(r.payout || 0).toLocaleString()}냥에 팔았어요${r.settledIncome > 0 ? ` · 남은 수익 ${r.settledIncome.toLocaleString()}냥도 받았어요` : ''}`, session);
    },
    // 배치형 단독주택: 사기 → 섬으로 나가 자리 정하기 · 자리 정하기/옮기기 · 색 바꾸기 (규칙 shared/home-sites.json)
    homeSiteRules: () => HOME_RULES,
    async buyHomeSite(look) {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인한 주민만 집을 살 수 있어요'); return { ok: false }; }
      const session = propertySession();
      const r = homeResult(await housing.buyHomeSite(look), null, session);
      if (!r.ok) return r;
      sfx.coin(); toast('단독주택을 샀어요! 섬으로 나가 집을 지을 빈 땅을 골라요');
      api.startHomePlacement(r.propertyId, look, false);
      return r;
    },
    // 대출로 단독주택 사기: 모자란 만큼 은행이 빌려줘서 그 자리에서 집값으로 나감 (담보 = 그 집 · 압류되면 섬에서 내려감)
    async buyHomeSiteWithLoan(look, loanAmount) {
      if (!save.member || !save.authenticated) { sfx.miss(); toast('로그인한 주민만 집을 살 수 있어요'); return { ok: false }; }
      const session = propertySession();
      const r = await loans.mortgageHome(look, loanAmount);
      if (!isCurrentPropertySession(session)) return changedPropertySession();
      if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance);
      if (!r.ok) { sfx.miss(); toast(r.message); return r; }
      void refreshPropertyBuildings();
      sfx.coin(); toast(`${loanAmount.toLocaleString()}냥을 빌려 단독주택을 샀어요! 14일 안에 동글서울 은행에서 갚아요 · 섬으로 나가 자리를 골라요`);
      api.startHomePlacement(r.propertyId, look, false);
      return r;
    },
    // 부동산 창 [자리 정하기] · [옮기기]: 건물 안이면 먼저 섬으로 나감
    startHomePlacement(propertyId, look, moving = false) {
      const currentShop = ui.get().shop;
      const returnView = currentShop?.kind === 'realty'
        ? { shop: { ...currentShop, tab: 'mine' }, room: interior?.kind === 'realty' ? interior : null, door: shopDoor }
        : null;
      if (mode === 'interior') { void leaveShop(() => startHomePlacement(propertyId, look, moving, returnView)); return true; }
      return startHomePlacement(propertyId, look, moving, returnView);
    },
    rotateHomePlacement: () => rotateHomePlacement(),
    confirmHomePlacement: () => confirmHomePlacement(),
    cancelHomePlacement: () => cancelHomePlacement(true),
    // 집 넓히기 (한 단계씩 · 값은 shared/home-sites.json levels) — 놓인 집이면 섬의 겉모습도 (4단계부터 2층), 그 집 안이면 방을 다시 지음
    async expandHome(propertyId, level) {
      const session = propertySession(), r = await housing.expandHome(propertyId, level);
      if (r.ok && isCurrentPropertySession(session)) {
        const h = placedHomes.list().find((it) => it.propertyId === propertyId);
        if (h && r.revision != null) placedHomes.put({ ...h, level: r.homeLevel, revision: r.revision });
        rebuildHomeRoom(propertyId, r.homeLevel);
      }
      const info = homeLevel(level);
      return homeResult(r, r.ok ? `집을 넓혔어요! ${info.name}이 됐어요 (-${(r.price ?? info.price).toLocaleString()}냥)${info.floors > 1 && level === 4 ? ' · 계단으로 2층에 올라가 보세요' : ''}` : null, session);
    },
    homeFloor(floor) { goHomeFloor(floor); },
    // 논현 홈데코: 내 집 실내 벽지 · 바닥 색 · 무늬, 입구 문 · 계단 · 창문 모양 (part: 'wallpaper' | 'floor' | 'door' | 'stairs' | 'window' · 둘 다 null = 기본
    //  · 값은 shared/home-decor.json) — 그 집 안이면 방을 다시 지음
    async paintHome(spaceId, part, color, pattern = null) {
      const session = propertySession(), r = await housing.paint(spaceId, part, color, pattern);
      if (r.ok && isCurrentPropertySession(session) && interior?.kind === 'home' && String(interior.homeInfo?.spaceId) === String(spaceId))
        rebuildHomeRoom(interior.propertyId, interior.homeLevel, decorPatch(part, r));
      // [을/를 · 이에요/예요 · 으로/로] — 받침 따라
      const [obj, is, to] = { floor: ['바닥을', '바닥이에요', '바닥으로'], wallpaper: ['벽지를', '벽지예요', '벽지로'], door: ['문을', '문이에요', '문으로'],
        stairs: ['계단을', '계단이에요', '계단으로'], window: ['창문을', '창문이에요', '창문으로'] }[part], verb = color ? '칠했어요' : '바꿨어요';
      return homeResult(r, r.ok ? r.price > 0 ? `${obj} 새로 ${verb}! (-${r.price.toLocaleString()}냥)` : color || pattern ? `이미 그 ${is}` : `기본 ${to} 되돌렸어요` : null, session);
    },
    async recolorHome(propertyId, placement, look) {
      if (!placement) { toast('먼저 집 자리를 정해 주세요'); return { ok: false }; }
      const session = propertySession(), spot = { x: placement.x, z: placement.z, rot: placement.rot, style: look.style, roof: look.roof, wall: look.wall };
      const r = await housing.placeHome(propertyId, spot);
      if (r.ok && isCurrentPropertySession(session)) {
        const h = placedHomes.list().find((it) => it.propertyId === propertyId);
        placedHomes.put({ propertyId, ownerName: h?.ownerName || S.name, ...spot, level: h?.level || look.level || 1, style: r.placement?.style ?? spot.style, revision: r.placement?.revision ?? (h?.revision || 0) + 1 });
      }
      return homeResult(r, r.fee > 0 ? `집 외관을 바꿨어요 (-${r.fee.toLocaleString()}냥)` : '집 외관은 그대로예요', session);
    },
    // 대출로 집 사기: 모자란 만큼 은행이 빌려줘서 그 자리에서 집값으로 나감
    async buyHomeWithLoan(parcelId, loanAmount) {
      const session = propertySession();
      const r = await loans.mortgage(parcelId, loanAmount);
      if (!isCurrentPropertySession(session)) return changedPropertySession();
      updatePropertyBuildings(r, session);
      if (r.ok) { save.setCoins(r.coinBalance); farm.reset(); farm.refresh(true); sfx.coin(); toast(`${loanAmount.toLocaleString()}냥을 빌려 부동산을 샀어요! 14일 안에 동글서울 은행에서 갚아요`); }
      else { if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance); sfx.miss(); toast(r.message); }
      return r;
    },
    loadLoans: () => loans.load(),
    async takeCashLoan(propertyId, amount) {
      const r = await loans.cash(propertyId, amount);
      if (r.ok) { save.setCoins(r.coinBalance); sfx.coin(); toast(`${amount.toLocaleString()}냥을 빌렸어요. 14일 안에 갚아요`); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    async repayLoan(loanId, amount) {
      const r = await loans.repay(loanId, amount);
      if (r.ok) { save.setCoins(r.coinBalance); sfx.coin(); toast(r.loan?.status === 'PAID' ? '대출을 다 갚았어요!' : `${r.paid.toLocaleString()}냥을 갚았어요`); }
      else { if (Number.isFinite(r.coinBalance)) save.setCoins(r.coinBalance); sfx.miss(); toast(r.message); }
      return r;
    },
    async enterHome(spaceId) { ui.set({ shop: null }); return enterHome(spaceId); },
    canTrade(kind) { return save.member && save.authenticated && canTradeHere(mode, interior?.kind, kind); },
    openMarket(shop = interior?.kind, tab) {
      const kind = Object.keys(MARKET_SHOPS).find((key) => MARKET_SHOPS[key].shop === shop);
      if (!api.canTrade(kind)) { toast('해당 상점의 직원에게 말을 걸어 거래해 주세요.'); return false; }
      keys.clear(); ui.set({ shop: { kind: shop, market: true, tab } }); return true;
    },
    previewLook(patch) { showLook({ ...S.look, ...patch }); marketAppearance.render(); },
    // 거울 보며 돌려 본 캐릭터를 다시 앞모습으로 (상점 · 피팅룸 '정면' 버튼)
    faceFront() { interior?.faceFront?.(); },
    // 👗 피팅룸 탭: 천막 친 탈의실 배경으로 (가게 · 다른 주민 안 보임) · 탭을 닫거나 가게를 나가면 되돌림
    fittingRoom(on) { interior?.setFitting?.(on); },
    // 🏠 가구점 놓아 보기 탭: 켜기(집 고르기) · 끄기 · 가구 띄우기 · 처음으로
    tryRoomOpen(spaceId) { return openTryRoom(spaceId); },
    tryRoomClose() { closeTryRoom(); },
    decorRoom(view) { return showDecorRoom(view); },
    tryRoomPlace(itemId) {
      if (!tryRoom) return;
      const err = tryRoom.place(itemId);
      if (err) { sfx.miss(); toast(err); } else sfx.click();
      canvas.focus({ preventScroll: true }); // 카드 단추에 포커스가 남으면 WASD · R · E 가 방으로 오지 않음
      syncTryRoom();
    },
    tryRoomReset() { if (tryRoom) { tryRoom.reset(); syncTryRoom(); } },
    // 놓아 본 가구마다 살 개수 바꾸기 (모자란 개수 + 더 · − / +)
    tryRoomChangeBuy(itemId, delta) { if (tryRoom) { tryRoom.changeBuy(itemId, delta); syncTryRoom(); } },
    // 놓아 본 가구를 고른 개수만큼 한 번에 사기 (가구점 구매 그대로 · 산 만큼 이 집에 놓을 수 있는 개수가 늚)
    async tryRoomBuy() {
      if (!tryRoom) return { ok: false };
      const rows = tryRoom.summary().rows.filter((r) => r.buy > 0);
      const room = tryRoom;
      for (const r of rows) {
        const res = await save.buy(r.id, r.buy);
        if (!res.ok) { sfx.miss(); syncTryRoom(); return res; }
        room.bought(r.id, r.buy);
      }
      if (rows.length) { sfx.coin(); toast(`놓아 본 가구 ${rows.reduce((s, r) => s + r.buy, 0)}개를 샀어요!`); }
      if (tryRoom === room) syncTryRoom();
      return { ok: true };
    },
    // 이대로 내 집에 놓기: 고른 개수만큼 가구를 사고 그 집 배치를 서버에 저장 (회원 집만)
    //  놓는 중인 가구는 E 를 누르지 않아도 지금 자리에 놓은 것으로 침 (못 놓는 자리면 사지 않고 멈춤)
    async tryRoomApply() {
      const room = tryRoom;
      if (!room?.home.spaceId) return { ok: false, message: '회원 집에만 바로 놓을 수 있어요' };
      if (room.placing) {
        const err = await room.confirm();
        if (tryRoom === room) syncTryRoom();
        if (err) { sfx.miss(); return { ok: false, message: err }; }
      }
      const bought = await api.tryRoomBuy();
      if (!bought.ok) return bought;
      try {
        const r = await housing.api.saveLayout(room.home.spaceId, room.home.layoutVersion, room.layout());
        room.applySaved(r.items || room.layout(), r.layoutVersion, r.furnitureAllowance);
        sfx.coin(); toast(`${room.home.name}에 그대로 놓았어요!`);
        if (tryRoom === room) syncTryRoom();
        return { ok: true };
      } catch (error) {
        sfx.miss(); toast(error?.message || '내 집에 놓지 못했어요');
        if (tryRoom === room) syncTryRoom();
        return { ok: false, message: error?.message };
      }
    },
    drawingPlayer: () => ({ id: S.playerId, nickname: S.name }),
    applyDrawingState(state) {
      if (!save.member || !save.authenticated || state?.playerId !== save.playerId || !state.look || !Array.isArray(state.house) || !state.inventory || !Number.isFinite(state.coins) || !Number.isFinite(state.revision)) {
        throw new Error('이 계정의 검증된 적용 결과가 필요해요. 생성 서비스 응답을 확인해 주세요.');
      }
      save.applyCustomization(state);
      interior?.setLook(S.look);
      if (interior?.kind === 'home' && !housing.active) { interior.cancelPlacing(); interior.layout = S.house.map((h) => ({ ...h })); interior.rebuildFurniture(); }
      if (mode === 'world') rebuildPlayer();
      net.lookChanged(S.look);
      toast('그린 아이템을 적용했어요.');
    },
    async applyDrawnHair(creationId) {
      const result = await save.applyDrawnHair(creationId);
      if (!result.ok) throw new Error(result.message);
      interior?.setLook(S.look); if (mode === 'world') rebuildPlayer(); net.lookChanged(S.look);
      toast('그린 헤어를 적용했어요.'); return result;
    },
    async applyDrawnTop(creationId) {
      const result = await save.applyDrawnTop(creationId);
      if (!result.ok) throw new Error(result.message);
      interior?.setLook(S.look); if (mode === 'world') rebuildPlayer(); net.lookChanged(S.look);
      toast('그린 상의를 적용했어요.'); return result;
    },
    async buy(itemId) { const r = await save.buy(itemId); r.ok ? (sfx.coin(), toast(`${(CUSTOM_ITEMS[itemId] || ITEMS[itemId]).name}을(를) 샀어요!`)) : (sfx.miss(), toast(r.message)); return r; },
    async refreshCustomization() { await save.loadCustomization(); return { ok: true }; },
    async recallFurniture(index) {
      if (interior?.draft) { // 회원 집 배치 중: 방에서만 빼 두고 배치 확정 때 함께 저장
        const room = interior, entry = room.layout[index];
        if (!entry || room.saving) return { ok: false };
        const err = await settleHomePlacing(room);
        if (err) { sfx.miss(); toast(err); return { ok: false, message: err }; }
        room.layout = room.layout.filter((h) => h !== entry); room.rebuildFurniture(); toast('가구를 뺐어요. 배치 확정을 누르면 저장돼요.');
        return { ok: true };
      }
      if (!interior || interior.kind !== 'home' || interior.saving || interior.placing) return { ok: false, message: '배치 중인 가구를 먼저 확정하거나 취소해 주세요.' };
      const next = (housing.active ? interior.layout : S.house).filter((_, i) => i !== index);
      interior.saving = true;
      try {
        const r = housing.active ? await housing.save(next, (items) => interior?.setLayout(items)) : await save.saveHouse(next);
        if (r.ok) { interior.layout = next.map((h) => ({ ...h })); interior.rebuildFurniture(); toast('가구를 회수했어요.'); }
        else toast(r.message);
        return r;
      } finally { interior.saving = false; }
    },
    // 창작물 판매 (MVP 4): 올리기는 공짜 → 검수 통과 후 판매 · 살 때 값은 냥으로 냄(서버 /spend) · 작품 기록은 market.js (지금은 이 브라우저 저장)
    me: () => ({ key: S.playerId ? `p${S.playerId}` : `n:${S.name}`, name: S.name }),
    async marketRegister(d) {
      if (!api.canTrade(d.kind)) { toast('해당 상점 안에서 작품을 등록해 주세요.'); return { ok: false }; }
      if (!save.member || !save.authenticated) { sfx.miss(); toast(MARKET_LOGIN); return { ok: false }; }
      try {
        const listing = await market.register(api.me(), d, () => api.canTrade(d.kind));
        sfx.open(); toast(`'${listing.name}'을(를) 올렸어요! 검수를 통과하면 상점에 나와요`);
        return { ok: true, listing };
      } catch (e) { sfx.miss(); toast(e.message); return { ok: false }; }
    },
    // 내가 갖기 (판매 없이 소장 · 검수 없음). 차·윗옷은 바로 타기·입기
    async marketKeep(d) {
      if (!save.member || !save.authenticated) { sfx.miss(); toast(MARKET_LOGIN); return { ok: false }; }
      const owner = save.playerId, epoch = sessionVersion(), who = api.me();
      const assertOwner = () => { if (epoch !== sessionVersion() || !save.authenticated || owner !== save.playerId) throw new Error('로그인 상태가 바뀌었어요.'); };
      try {
        // 자동차는 AI 3D 생성 결과를 저장해 내 차(자산)로 → 작품과 짝지어 둠
        const saved = d.jobId ? await saveJob(d.jobId) : null;
        assertOwner();
        if (saved) { const wallet = await new MarketSession(owner).wallet(); assertOwner(); api.marketWallet(wallet.coinBalance, owner); }
        const work = await market.keep(who, d);
        assertOwner();
        if (saved && work.versionId) market.linkCar(work.versionId, saved.assetId);
        if (work.id && market.usable(work)) await api.marketUse(work.id, true);
        else { sfx.gold(); toast(`'${work.name}'을(를) 내 작품으로 간직했어요!`); }
        return { ok: true, work };
      } catch (e) { sfx.miss(); toast(e.message); return { ok: false }; }
    },
    // 갖고 있던 내 작품을 판매로 올리기 (가격을 정하면 검수 → 판매)
    async marketSell(id, price) {
      const kind = market.get(id)?.kind;
      if (!api.canTrade(kind)) { toast('해당 상점 안에서 작품을 판매해 주세요.'); return { ok: false }; }
      try {
        const l = await market.sell(api.me(), id, price, () => api.canTrade(kind));
        sfx.open(); toast(l?.listingId ? `'${l.name}'을(를) 상점에 올렸어요!` : `'${l?.name}'을(를) 올렸어요! 검수를 통과하면 상점에 나와요`);
        return { ok: true };
      } catch (e) { sfx.miss(); toast(e.message); return { ok: false }; }
    },
    // 내 작품·산 작품 쓰기: 윗옷은 입고, 차는 내 차로 (V 로 불러 탐)
    //  id: 작품 id 또는 디자인 버전 id (서버 거래소 화면) · 목록에 아직 없으면 한 번 새로 받아 옴
    async marketUse(id, fresh = false) {
      const owner = save.playerId, epoch = sessionVersion();
      if (!save.member || !save.authenticated || await market.refresh() !== true || owner !== save.playerId || epoch !== sessionVersion()) return { ok: false };
      const l = market.get(id) || market.byVersion(id);
      if (!market.usable(l)) return { ok: false };
      const got = fresh ? `'${l.name}'을(를) 갖고 ` : '';
      if (l.kind === 'top') {
        const shirt = await edgeColor(l.art);
        if (owner !== save.playerId || epoch !== sessionVersion()) return { ok: false };
        const worn = await save.wearPrint(l.versionId, shirt);
        if (!worn.ok || owner !== save.playerId || epoch !== sessionVersion()) return worn;
        showLook(); net.lookChanged(S.look);
        sfx.gold(); toast(`${got}바로 입었어요!`);
        return { ok: true };
      }
      if (l.kind === 'hair') {
        const worn = await save.wearHairPrint(l.versionId);
        if (!worn.ok || owner !== save.playerId || epoch !== sessionVersion()) return worn;
        showLook(); net.lookChanged(S.look);
        sfx.gold(); toast(`${got}새 머리로 바꿨어요!`);
        return { ok: true };
      }
      const asset = market.carAsset(l);
      if (asset) {
        try { await api.chooseMyCar(asset, false); }
        catch { sfx.miss(); toast('차를 불러오지 못했어요. 잠시 뒤에 다시 해 주세요'); return { ok: false }; }
        sfx.gold(); toast(`${got}내 차로 삼았어요! 밖에서 V 로 불러 E 로 타 보세요`);
        return { ok: true };
      }
      const before = prefs.get(CAR_DESIGN);
      prefs.set(CAR_DESIGN, l.versionId);
      const r = await equipMyCar();
      if (owner !== save.playerId || epoch !== sessionVersion()) return { ok: false };
      if (r.drawn !== l.versionId) { prefs.set(CAR_DESIGN, before); sfx.miss(); toast('차를 불러오지 못했어요. 잠시 뒤에 다시 해 주세요'); return { ok: false }; }
      sfx.gold(); toast(`${got}내 차로 삼았어요! 밖에서 V 로 불러 E 로 타 보세요`);
      return { ok: true };
    },
    // 지금 입고 있거나 타는 작품인지 (버튼 글자용)
    marketInUse(l) {
      if (!l) return false;
      if (l.kind === 'top') return S.look.print === l.versionId;
      if (l.kind === 'hair') return S.look.hairPrint === l.versionId;
      const asset = market.carAsset(l);
      return asset ? !prefs.get(CAR_DESIGN) && myAssetId === asset : prefs.get(CAR_DESIGN) === l.versionId;
    },
    async marketBuy(id) {
      if (!api.canTrade(market.get(id)?.kind)) { toast('해당 상점 안에서 구매해 주세요.'); return { ok: false }; }
      if (!save.member || !save.authenticated) { sfx.miss(); toast(MARKET_LOGIN); return { ok: false }; }
      const me = api.me(), l = market.get(id), why = market.canBuy(me, l, S.coins);
      if (why) { sfx.miss(); toast(why); return { ok: false }; }
      try {
        const r = await market.buy(me, id, () => api.canTrade(l.kind));
        api.marketWallet(r.coinBalance, me.key.slice(1));
        sfx.coin(); toast(`${l.creatorName}님의 '${l.name}'을(를) 샀어요! (${l.creatorName}님 몫 ${r.creatorEarnings}냥)`);
        return { ok: true };
      } catch (e) {
        sfx.miss(); toast(e.code === 'PRICE_CHANGED' ? '가격이 바뀌었어요. 다시 확인해 주세요' : e.message);
        market.refresh();
        return { ok: false };
      }
    },
    async marketStop(id) {
      if (!api.canTrade(market.get(id)?.kind)) { toast('해당 상점 안에서 판매를 관리해 주세요.'); return; }
      const pending = market.review(market.get(id)) === 'pending';
      try {
        await market.stop(api.me(), id, () => api.canTrade(market.get(id)?.kind)); sfx.click();
        toast(pending ? '올리기를 취소했어요' : '판매를 그만뒀어요. 이미 산 주민은 그대로 가져요');
      } catch (e) { sfx.miss(); toast(e.message); }
    },
    // 👗 피팅룸: 입어 본 착장을 한 번에 사고 입기
    async checkout(outfit) {
      const r = await save.checkout(outfit);
      if (r.ok) { sfx.gold(); showLook(); marketAppearance.render(); net.lookChanged(S.look); toast('입어 본 옷을 그대로 입었어요!'); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    async changeLook(patch, service) {
      const r = await save.changeLook(patch, service);
      if (r.ok) { sfx.gold(); showLook(); marketAppearance.render(); net.lookChanged(S.look); toast('갈아입었어요!'); }
      else { sfx.miss(); toast(r.message); }
      return r;
    },
    rotatePlacing() { interior?.rotatePlacing(); },
    shelfPlacing() { if (interior?.placing) shelfToast(interior.shelfPlacing()); },
    placeHere() { if (interior?.placing) placeHere(); },
    cancelPlacing() { interior?.cancelPlacing(); ui.set({ placing: null }); },
    homeEdit() {
      if (housing.active && !housing.canEdit) { toast('친구 집은 구경만 할 수 있어요'); return; }
      if (!housing.active) { openShopPanel('homeEdit'); return; }
      if (interior?.placing) return;
      interior?.setEditMode(true);
      if (interior?.editMode) startHomeDraft(interior);
      ui.set({ propertyEditing: true });
      openShopPanel('homeEdit');
    },
    // 회원 집 가구 배치 (한 번에 확정): 가구 고르기 · 처음으로 · 배치 확정 · 판이 가린 화면 몫 알리기
    homeEditPlace: (itemId) => placeHomeItem(itemId),
    homeEditReset() { resetHomeDraft(); },
    homeEditRemove() { removeHomePlacing(); canvas.focus({ preventScroll: true }); },
    homeEditCommit: () => commitHomeEdit(),
    homeEditDraft: () => !!interior?.draft,
    homeEditPanel(open) {
      if (!interior?.draft) return;
      const panel = open && document.getElementById('shopPanel')?.getBoundingClientRect();
      interior.aimEdit(panel && panel.width < innerWidth * 0.8 ? panel.right / innerWidth : 0); // 판 옆 남은 곳에 방 · 판이 화면을 거의 덮는 폰은 그대로
    },
    showHomeFurnitureList() { if (interior?.editMode) openShopPanel('homeEdit'); },
    finishHomeEdit() {
      if (interior?.placementSaving) return;
      if (interior?.draft) { void commitHomeEdit(); return; } // 배치 완료 = 놓아 둔 가구를 한 번에 확정
      interior?.cancelPlacing(); interior?.setEditMode(false);
      keys.clear(); ui.set({ propertyEditing: false, placing: null, shop: null });
      canvas.focus({ preventScroll: true });
    },
    async storePlacing() {
      if (await interior?.storePlacing()) { ui.set({ placing: null }); toast('가구를 보관했어요'); }
      else { if (!interior?.placing) ui.set({ placing: null }); if (interior?.lastPlacementError) toast(interior.lastPlacementError); }
    },
    homeLayout: () => (interior?.kind === 'home' ? interior.layout.map((h) => ({ ...h })) : []),
    // 멀티플레이: 채팅 · 감정 표현
    openChat,
    closeChat() { ui.set({ chatOpen: false }); canvas.focus({ preventScroll: true }); },
    hideChat() { prefs.set(CHAT_HIDDEN, true); ui.set({ chatOpen: false, chatHidden: true }); canvas.focus({ preventScroll: true }); },
    async say(text) {
      try { return await agentConversation.say(text, value => net.say(value)); }
      catch(error) { toast(error.message); return false; }
    },
    nearbyAgents,
    openAgentConversation,
    sendAgentConversation: text => agentConversation.send(text),
    refreshAgentInteraction: () => agentConversation.refreshInteraction(),
    /** 발표 시연: 지금 같이 다니는 주민 (스위치가 꺼져 있거나 동행이 없으면 null) · 구독 */
    companion: () => companion.current(),
    /** 시연 전 확인: 지금 쓸 수 있는 제작 차 후보 수 */
    createdCarCandidates: () => createdCars.count(),
    companionDemo: companion,
    cancelAgentInteraction: () => agentConversation.cancelInteraction(),
    async validateAgentConversation() {
      const session=agentConversation.state;
      if(!session?.sessionId)return;
      if(!net.online){agentConversation.invalidate('연결이 끊겼어요. 다시 연결한 뒤 상대를 선택해 주세요.');return;}
      await agentConversation.keepalive();
    },
    closeAgentConversation() { agentSelectionEpoch++; void agentConversation.close(); },
    emote(e) {
      if (!net.online) { toast('서버와 연결되어 있을 때만 쓸 수 있어요'); return; }
      if (!EMOTES[e]) return;
      net.emote(e); myEmote = { id: e, at: performance.now() };
    },
    padStick(x, y) {
      if (ui.get().casino) return;
      if (x == null) { stick = null; return; }
      if (!stick && navigation?.automatic) manualTakeover();
      if (!stick && boatGuide?.automatic) boatAutoManual();
      stick = { x, y }; taxi.goal = null; hideHint();
    },
    padKey(code, down) { if (ui.get().casino) return; if (down) { if (navigation?.automatic && MOVE_KEYS.includes(code)) manualTakeover(); if (boatGuide?.automatic && MOVE_KEYS.includes(code)) boatAutoManual(); keys.add(code); hideHint(); } else keys.delete(code); },
    dispose() {
      closeSlotSession();
      stopNearbyNpcVoice(); npcSpeaker.stop();
      stopFloorRoulette();
      bgm.play(null, null); // 배경음악 플레이어는 페이지에 남김 (다음 엔진이 이어서 씀) · 이 엔진의 곡만 내림
      workshop?.dispose();constructionSolo?.invalidate();
      fishShowRequest++; fishShowcase.clear();
      seaFishing.dispose();
      agentExamView.dispose();
      dayNight.dispose();
      snow.dispose();
      if (ui.get().casino?.kind === 'roulette') stopRoulette();
      if (interior?.kind === 'noryangjin') interior.dispose();
      marketAppearance.clear();
      quest.dispose(); story.dispose(); offExpired();
      stopNavigation(); cancelMapPick(); mmTap.cancel();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onHiddenSteps); stopHiddenSteps();
      offFpBlock(); stopKeepAlive(); offRiderVisibility(); net.close(); others.clear(); placeLabels.dispose(); offReviewed();
      removeEventListener('keydown', onKeyDown); removeEventListener('keydown', onDozeKey); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); removeEventListener('focus', onFocus);
      fishingSpaceInput.reset(); fishingDirectionInput.reset(); fishingPointerInput.reset();
      removeEventListener('pointerup', fishingPointerInput.up, true); removeEventListener('pointercancel', fishingPointerInput.cancel, true); removeEventListener('blur', fishingPointerInput.cancel);
      canvas.removeEventListener('lostpointercapture', fishingPointerInput.cancel);
      removeEventListener('keydown', fishingDirectionInput.down, true); removeEventListener('keyup', fishingDirectionInput.up, true); removeEventListener('blur', fishingDirectionInput.reset);
      removeEventListener('keydown', fishingSpaceInput.down, true); removeEventListener('keyup', fishingSpaceInput.up, true); removeEventListener('blur', fishingSpaceInput.reset);
      removeEventListener('wheel', onWheel); removeEventListener('pointermove', onPointerMoveWin); removeEventListener('pointerup', onPointerUpWin);
      removeEventListener('resize', resize);
      canvas.removeEventListener('dblclick',agentAtPointer); void agentConversation.close();
      for (const t of demoTimers) clearInterval(t); companion.setEnabled(false);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerup', onUp);
      offCasinoPointer(); cancelCanvasDrag();
      canvas.removeEventListener('pointercancel', onUp); canvas.removeEventListener('lostpointercapture', cancelCanvasDrag); canvas.removeEventListener('contextmenu', onCtx);
      mapHover.dispose();
      mm.removeEventListener('wheel', mmWheel); mm.removeEventListener('pointerdown', mmDown); mm.removeEventListener('pointermove', mmMove); mm.removeEventListener('pointerup', mmUp); mm.removeEventListener('pointercancel', mmCancel);
      unguardContext(); renderer.dispose();
      for (const game of Object.values(games)) game.dispose?.();
    },
  };
  const offExpired = onSessionExpired((reason) => {
    if (!save.member) return;
    closeSlotSession();
    cancelCanvasDrag();
    stopFloorRoulette();
    if (ui.get().casino?.kind === 'roulette') stopRoulette();
    marketAppearance.clear(); quest.stop(); story.stop(); save.expire(); net.close(); others.clear(); market.refresh(null);
    clearPropertyBuildings(); clearNpcLooks();
    ui.set({ authExpired: reason === 'duplicate' ? 'duplicate' : true, npcLook: null, bag: null, questLog: null, npcBook: null, result: null, casino: null });
  });
  // 내가 올린 작품의 검수 결과 알림
  const offReviewed = onReviewed((l) => {
    if (l.creatorKey !== api.me().key) return;
    if (l.review === 'approved') { sfx.gold(); toast(`'${l.name}' 검수 통과! 이제 상점에서 팔려요`); }
    else { sfx.miss(); toast(`'${l.name}'이(가) 검수에서 반려됐어요${l.reviewNote ? `: ${l.reviewNote}` : ''}`); }
  });
  // 디버그·테스트용: 개발 서버에서만 (배포본 콘솔에선 게임 내부 · 저장 · 서버 호출을 못 만지게)
  if (import.meta.env.DEV) window.__game = { api, world, cam, camera, U, save, net, others, placedHomes, bgm, mk, tcam, stage, car, taxi, renderer, rangi: llmNpcs.get('rangi')?.npc, npcs: llmNpcs, setTime(h) { gameMinutes = h * 60; clockLocked = true; }, get player() { return player; }, get state() { return { mode, tour: !!tour, dialog: !!dialog, nearest: nearest?.kind, seated }; }, get navigation() { return walkGuide.current ?? carNav.current; }, get mini() { return mini; }, get interior() { return interior; }, get racing() { return racing; }, enterRacing() { enterRacing(world.interactables.find((i) => i.game === 'racing')); }, enter(id) { miniEntry = world.interactables.find((i) => i.game === id); mini = getGame(id); setMode('mini'); }, shop(id) { enterShop(world.interactables.find((i) => i.kind === 'shop' && i.shop === id)); }, leaveShop() { leaveShop(); }, warp(x, z) { player.position.set(x, 0, z); snapCamera(); } };
  return api;
}
