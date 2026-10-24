package com.ssafy.seoulisland.island;

import java.io.IOException;
import java.security.Principal;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.SessionLimitExceededException;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 모두가 같이 있는 서울섬 하나.
 * 주민들이 보낸 위치를 모아 두었다가 0.1초마다 바뀐 것만 모두에게 보내고,
 * 채팅 · 감정 표현 · 모습 바뀜 · 들어옴/나감 · 내 AI 차를 알려 줌.
 * 메시지 모양은 README 의 "멀티플레이" 참고.
 */
@Component
public class Island implements IslandPositions, com.ssafy.seoulisland.identity.PlayerDisconnector {

    private static final Logger log = LoggerFactory.getLogger(Island.class);

    static final Set<String> ANIMS = Set.of("idle", "walk", "run", "air", "sit");
    static final Set<String> EMOTES = Set.of("wave", "heart", "laugh", "wow");
    private static final Pattern PLACE = Pattern.compile("^(world|boat|train|tour|shop:[a-z]{1,16}|mini:[a-zA-Z0-9_-]{1,24})$");
    private static final int CHAT_MAX = 80;
    private static final int CHAT_KEEP = 30;
    private static final long CHAT_GAP_MS = 500;
    private static final long EMOTE_GAP_MS = 800;
    private static final long VEHICLE_GAP_MS = 500;
    /** 이 시간 동안 아무 메시지도 없으면 접속을 끊음 (브라우저는 2초마다 위치를 보냄) */
    static final long TIMEOUT_MS = 30_000;

    private final Map<String, Resident> residents = new LinkedHashMap<>(); // WebSocket 세션 id → 주민
    private final Deque<Map<String, Object>> recentChat = new ArrayDeque<>();
    private final AtomicLong seq = new AtomicLong();
    /** 차 모습 순서 번호 (12단계): 보낼 때마다 커지고, 서버를 다시 켜도 시계 기준이라 줄지 않는다. 보는 쪽은 더 작은 번호를 버린다 */
    private final AtomicLong lookSeq = new AtomicLong();
    private final JsonMapper mapper;
    private final int maxPlayers;
    private final IslandVehicles vehicles;
    private final ObjectStorage storage;
    private final Duration glbUrlTtl;
    /** 협동 퀘스트 등 (생성자 순환을 피하려고 처음 쓸 때 꺼냄) */
    private final ObjectProvider<IslandListener> listeners;

    private final com.ssafy.seoulisland.property.PropertyVisits propertyVisits;
    private final DrawnVehicleService drawnVehicles;
    // 도로 레이스 방(같이 달리기): 장소 race:{방} 은 그 방 참가자만 쓸 수 있다 → 같은 방 사람끼리만 서로 보임
    private final ObjectProvider<com.ssafy.seoulisland.racing.multi.KartRoomService> raceRooms;
    private final ObjectProvider<IslandActivity> activity;
    private final ObjectProvider<IslandEntryGate> entryGate;
    private final ObjectProvider<IslandChatGate> chatGates;
    /** 친구 차 같이 타기 (동승) */
    private final IslandRides rides;
    /** 지표 (S0): tick 지연 · 서버가 닫은 이유 · 보낸 양. 테스트에서 직접 만들면 기록 안 함 */
    private RealtimeMeters.Tick tickMeter = RealtimeMeters.Tick.NOOP;
    private RealtimeMeters.Channel net = RealtimeMeters.Channel.NOOP;

    public Island(JsonMapper mapper, @Value("${app.island.max-players:50}") int maxPlayers,
            IslandVehicles vehicles, ObjectStorage storage, StorageProperties storageProperties,
            ObjectProvider<IslandListener> listeners, com.ssafy.seoulisland.property.PropertyVisits propertyVisits,
            DrawnVehicleService drawnVehicles, ObjectProvider<com.ssafy.seoulisland.racing.multi.KartRoomService> raceRooms,
            ObjectProvider<IslandActivity> activity, ObjectProvider<IslandEntryGate> entryGate,
            ObjectProvider<IslandChatGate> chatGates, FriendCheck friendCheck) {
        this.rides = new IslandRides(friendCheck, new IslandRides.Out() {
            @Override public void send(Resident to, Map<String, Object> msg) { Island.this.send(to, msg); }
            @Override public void broadcast(Map<String, Object> msg) { Island.this.broadcast(msg, null); }
            @Override public Resident byId(String id) { return residents.values().stream().filter(o -> o.id.equals(id)).findFirst().orElse(null); }
            @Override public List<Resident> all() { return List.copyOf(residents.values()); }
            @Override public void moved(Resident r) { memberMoved(r); }
        });
        this.activity = activity;
        this.chatGates = chatGates;
        this.entryGate = entryGate;
        this.drawnVehicles = drawnVehicles;
        this.raceRooms = raceRooms;
        this.listeners = listeners;
        this.mapper = mapper;
        this.maxPlayers = maxPlayers;
        this.vehicles = vehicles;
        this.storage = storage;
        this.glbUrlTtl = storageProperties.previewUrlTtl();
        this.propertyVisits = propertyVisits;
    }

    @Autowired(required = false)
    void realtimeMeters(RealtimeMeters meters) {
        this.tickMeter = meters.tick("island", 100, true);
        this.net = meters.channel("island");
    }

    // ---------- 접속 ----------

    synchronized void connect(WebSocketSession raw) {
        // 여러 스레드(틱 · 다른 주민 메시지)에서 보내도 안전하게, 느린 접속은 버퍼가 차면 끊음
        WebSocketSession session = new ConcurrentWebSocketSessionDecorator(raw, 2_000, 256 * 1024);
        residents.put(raw.getId(), new Resident("r" + seq.incrementAndGet(), session, member(raw.getPrincipal())));
    }

    /** WebSocket 을 열 때 붙어 온 로그인 세션의 회원. 손님이면 null */
    private static PlayerPrincipal member(Principal principal) {
        return principal instanceof Authentication auth && auth.getPrincipal() instanceof PlayerPrincipal me ? me : null;
    }

    synchronized void disconnect(String sessionId) {
        Resident r = residents.remove(sessionId);
        if (r != null && r.joined) {
            rides.gone(r); // 같이 타던 중이면 내림 · 기다리던 요청 정리
            activity.ifAvailable(a -> a.ended(sessionId, r.endReason));
            broadcast(Map.of("t", "leave", "id", r.id), null);
            if (r.member != null && !memberOnline(r.member.playerId())) {
                UUID id = r.member.playerId();
                listeners.forEach(l -> l.memberLeft(id));
            }
        }
    }

    private boolean memberOnline(UUID playerId) {
        return residents.values().stream().anyMatch(o -> o.joined && o.member != null && o.member.playerId().equals(playerId));
    }

    synchronized void receive(String sessionId, JsonNode m) {
        Resident r = residents.get(sessionId);
        if (r == null) {
            return;
        }
        r.lastSeen = System.currentTimeMillis();
        String type = text(m, "t");
        if ("hello".equals(type)) {
            hello(r, m);
            return;
        }
        if (!r.joined) {
            return;
        }
        switch (type) {
            case "move" -> move(r, m);
            case "chat" -> chat(r, m);
            case "emote" -> emote(r, m);
            case "look" -> look(r, m);
            case "vehicle" -> vehicle(r, m.path("id"), true);
            case "ride.ask" -> rides.ask(r, m);
            case "ride.cancel" -> rides.cancel(r);
            case "ride.answer" -> rides.answer(r, m);
            case "ride.leave" -> rides.leave(r);
            default -> {
                // 협동 퀘스트 행동 { t:coop.pick | coop.deliver | coop.assemble | coop.assembleCancel } 은 회원만
                if (type.startsWith("coop.") && r.member != null) {
                    UUID id = r.member.playerId();
                    listeners.forEach(l -> l.memberMessage(id, r.x, r.z, type, m));
                }
                // 그 밖(ping 등)은 lastSeen 만
            }
        }
    }

    // ---------- 메시지 ----------

    /**
     * 섬에 들어오기: { t:hello, name, look, x?, z?, place?, vehicle?, car? }
     *
     * <p>누구인지는 WebSocket 을 열 때의 로그인 세션({@link Resident#member})으로만 정한다.
     * 예전 클라이언트가 보내던 {@code playerId}(레거시 주민 번호)는 읽지 않는다. 그 값을 믿으면 남의 번호를 보내서
     * 그 사람 이름·모습으로 들어오거나, 그 사람의 창을 "다른 창에서 들어옴" 으로 내보낼 수 있었다.
     */
    private void hello(Resident r, JsonNode m) {
        if (r.joined) {
            return;
        }
        if (r.member != null) {
            // 로그인한 회원: 이름은 세션 기준 (보낸 이름은 안 믿음)
            r.name = clean(r.member.nickname() == null ? "" : r.member.nickname(), 8);
            r.look = guestLook(m.path("look"));
        }
        if (r.member == null) {
            r.guestKey = guestKey(text(m, "gk"));
        }
        if (r.name.isEmpty()) {
            r.name = clean(text(m, "name"), 8);
            if (r.name.isEmpty()) {
                r.name = "손님";
            }
            r.look = guestLook(m.path("look"));
        }
        // 점검 중(관리자는 통과) · 이용 정지
        for (IslandEntryGate gate : entryGate.orderedStream().toList()) {
            String refusal = gate.refusal(r.member == null ? null : r.member.playerId());
            if (refusal != null) {
                kick(r, gate.reason(), refusal);
                return;
            }
        }
        if (joinedCount() >= maxPlayers) {
            kick(r, "full", "서울섬이 꽉 찼어요 (최대 " + maxPlayers + "명). 잠시 후 다시 들어와 주세요");
            return;
        }
        // 같은 주민이 다른 창에서 또 들어오면 예전 창을 내보냄
        // (같은 계정의 차가 두 대 보이는 일도 이걸로 막음)
        if (r.member != null) {
            for (Resident o : List.copyOf(residents.values())) {
                if (o != r && o.joined && o.member != null && r.member.playerId().equals(o.member.playerId())) {
                    kick(o, "duplicate", "다른 창에서 같은 주민으로 들어와서 여기는 연결을 끊었어요");
                }
            }
        }
        readPose(r, m);
        if (m.has("vehicle")) {
            vehicle(r, m.path("vehicle"), false); // 다시 접속: 타던 차 그대로 (들어오기 전이라 따로 알리지 않음)
        }
        r.drawn = sharedDrawn(r); // 소환 중인 그린 탈것은 보낸 값이 아니라 DB 의 소환 선택 기준
        r.joined = true;
        r.dirty = false;

        List<Map<String, Object>> others = new ArrayList<>();
        for (Resident o : residents.values()) {
            if (o != r && o.joined) {
                others.add(profile(o));
            }
        }
        Map<String, Object> welcome = new LinkedHashMap<>();
        welcome.put("t", "welcome");
        welcome.put("you", r.id);
        welcome.put("name", r.name);
        welcome.put("now", System.currentTimeMillis());
        welcome.put("max", maxPlayers);
        welcome.put("players", others);
        welcome.put("chat", List.copyOf(recentChat));
        welcome.put("vehicle", view(r.vehicle));
        send(r, welcome);
        broadcast(Map.of("t", "join", "p", profile(r)), r);
        if (r.member != null) {
            UUID id = r.member.playerId();
            listeners.forEach(l -> l.memberJoined(id));
        }
        activity.ifAvailable(a -> a.started(r.session.getId(), r.member == null ? null : r.member.playerId(), r.guestKey, r.place));
        log.info("섬에 들어옴: {} ({}명)", r.name, joinedCount());
    }

    /**
     * 위치: { t:move, x, y, z, yaw, a, pl, car? } — car 는 내 차 자리 {x, z, h, d(타는 중)} 또는 null(차 없음)
     *
     * <p>다른 사람에게 보이는 값({@link Resident#state()})이 실제로 바뀐 경우에만 다음 틱에 보낸다.
     * 브라우저는 서 있어도 2초마다 같은 위치를 보내는데(연결 유지용), 이것까지 모두에게 다시 뿌리면
     * 가만히 있는 사람 수만큼 전송량이 는다. 연결 유지는 {@code lastSeen} 갱신으로 이미 됐다.
     */
    private void move(Resident r, JsonNode m) {
        Map<String, Object> before = r.state();
        String beforePlace = r.place;
        readPose(r, m);
        if (r.seatOf != null) { // 동승 중: 자리는 운전자 차 자리 (보낸 x, z 는 안 믿음)
            r.x = r.seatOf.carX;
            r.z = r.seatOf.carZ;
        }
        if (!beforePlace.equals(r.place)) {
            activity.ifAvailable(a -> a.moved(r.session.getId(), r.place));
        }
        if (!before.equals(r.state())) {
            r.dirty = true;
            memberMoved(r);
        }
        rides.moved(r); // 운전자면 동승자도 따라옴 · 내렸거나 섬을 떠났으면 같이 타기 끝
    }

    private void memberMoved(Resident r) {
        if (r.member != null) {
            UUID id = r.member.playerId();
            listeners.forEach(l -> l.memberMoved(id, r.x, r.z));
        }
    }

    private void readPose(Resident r, JsonNode m) {
        r.x = num(m, "x", r.x, 1000);
        r.y = num(m, "y", r.y, 200);
        r.z = num(m, "z", r.z, 1000);
        r.yaw = num(m, "yaw", r.yaw, 100);
        String a = text(m, "a");
        if (ANIMS.contains(a)) {
            r.anim = a;
        }
        String pl = text(m, "pl");
        if (pl.matches("space:[0-9a-fA-F-]{36}")) {
            long now=System.currentTimeMillis();
            if (!pl.equals(r.checkedSpace) || now-r.spaceCheckedAt>=1000) {
                r.checkedSpace=pl; r.spaceCheckedAt=now; r.spaceAllowed=false;
                try { r.spaceAllowed=r.member!=null && propertyVisits.present(r.member.playerId(),java.util.UUID.fromString(pl.substring(6))); }
                catch (IllegalArgumentException ignored) { /* 잘못된 공간은 숨김 */ }
            }
            r.place=r.spaceAllowed ? pl : "shop:home";
        } else if (pl.matches("race:[0-9a-fA-F-]{36}")) {
            // 같이 달리기 방: 참가자만 (아니면 섬 그대로 — 남의 레이스 공간에 숨어들 수 없음)
            boolean ok = false;
            var rooms = raceRooms.getIfAvailable();
            try { ok = r.member != null && rooms != null && rooms.inRoom(r.member.playerId(), java.util.UUID.fromString(pl.substring(5))); }
            catch (IllegalArgumentException ignored) { /* 잘못된 방 */ }
            r.place = ok ? pl : "world";
            r.checkedSpace = "";
        } else if (PLACE.matcher(pl).matches()) {
            r.place = pl;
            r.checkedSpace="";
        }
        if (m.has("car")) {
            JsonNode c = m.path("car");
            r.carOn = c.isObject();
            if (r.carOn) {
                r.carX = num(c, "x", r.carX, 1000);
                r.carZ = num(c, "z", r.carZ, 1000);
                r.carHeading = num(c, "h", r.carHeading, 100);
                r.carDriving = c.path("d").asBoolean(false);
            }
        }
    }

    /**
     * 내 AI 차 바꿈: { t:vehicle, id: 차 자산 id | null(기본 차) }
     *
     * <p>차 id 는 서버가 다시 확인한다 — 로그인한 그 회원 것이고, 서울섬에서 지금 고른 차이고, 탈 수 있는 상태여야 함.
     * 아니면 보낸 사람에게만 { t:denied, what:vehicle } 를 보내고 예전 차를 그대로 둔다 (남의 차를 내 것처럼 못 띄움).
     * 이미 같은 차면 아무것도 안 함 (같은 메시지가 여러 번 와도 한 번만 알림).
     */
    private void vehicle(Resident r, JsonNode id, boolean announce) {
        UUID wanted = uuid(id);
        if (wanted == null && !id.isNull()) {
            deny(r, "invalid");
            return;
        }
        UUID current = r.vehicle == null ? null : r.vehicle.assetId();
        if (Objects.equals(wanted, current)) {
            return;
        }
        if (r.rider != null || r.seatOf != null) {
            deny(r, "busy"); // 같이 타는 동안은 차를 못 바꿈 (동승자가 탄 차 모양이 갑자기 바뀌지 않게)
            return;
        }
        IslandVehicles.Card card = null;
        if (wanted != null) {
            long now = System.currentTimeMillis();
            if (r.member == null) {
                deny(r, "login");
                return;
            }
            if (now - r.lastVehicle < VEHICLE_GAP_MS) {
                deny(r, "busy");
                return;
            }
            r.lastVehicle = now;
            card = vehicles.verify(r.member.playerId(), wanted).orElse(null);
            if (card == null) {
                deny(r, "not-owner");
                return;
            }
        }
        r.vehicle = card;
        if (announce) {
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "vehicle");
            msg.put("id", r.id);
            msg.put("v", view(card));
            broadcast(msg, null);
        }
    }

    private void deny(Resident r, String reason) {
        send(r, Map.of("t", "denied", "what", "vehicle", "reason", reason));
    }

    /** 다른 사람에게 보여 줄 모습 + 차 + 그린 탈것 */
    private Map<String, Object> profile(Resident r) {
        Map<String, Object> p = r.profile();
        p.put("v", view(r.vehicle));
        p.put("dv", drawnView(r.drawn));
        return p;
    }

    /** 그린 탈것 { id, r: 꾸미기 revision } (없으면 null). 몸통은 보는 쪽이 GET /drawn-vehicles/{id}/shared 로 받는다 (섬 메시지는 작게) */
    private static Map<String, Object> drawnView(DrawnVehicleService.Shared d) {
        return d == null ? null : Map.of("id", d.id().toString(), "r", d.revision());
    }

    private DrawnVehicleService.Shared sharedDrawn(Resident r) {
        if (r.member == null) {
            return null;
        }
        try {
            return drawnVehicles.shared(r.member.playerId()).orElse(null);
        } catch (RuntimeException e) {
            log.debug("그린 탈것 확인 실패 ({}): {}", r.name, e.getMessage());
            return null; // 못 읽으면 다른 주민에겐 AI 차 · 기본 차로 보임
        }
    }

    /**
     * 그린 탈것 소환 · 해제 · 꾸미기 · 지우기가 저장됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>그 회원의 소환 선택을 DB 로 다시 확인해, 바뀌었으면 { t:drawn, id, dv } 를 모두에게 보낸다 (같으면 아무것도 안 함).
     */
    public synchronized void drawnChanged(UUID playerId) {
        for (Resident r : List.copyOf(residents.values())) {
            if (!r.joined || r.member == null || !r.member.playerId().equals(playerId)) {
                continue;
            }
            DrawnVehicleService.Shared fresh = sharedDrawn(r);
            if (Objects.equals(fresh, r.drawn)) {
                continue;
            }
            r.drawn = fresh;
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "drawn");
            msg.put("id", r.id);
            msg.put("dv", drawnView(fresh));
            broadcast(msg, null);
        }
    }

    /**
     * 보는 쪽이 그릴 차 { id, vehicleAssetId, glb, tpl, app } (기본 차면 null).
     * GLB 주소는 보낼 때마다 새로 서명한다 — 늦게 들어온 사람도 만료되지 않은 주소를 받음.
     * 모델이 미검증이거나 서명을 못 하면 glb=null (보는 쪽이 기본 차로 그림).
     * {@code id} 는 예전 클라이언트용으로 남긴 같은 값이다.
     */
    private Map<String, Object> view(IslandVehicles.Card card) {
        if (card == null) {
            return null;
        }
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("id", card.assetId().toString());
        v.put("vehicleAssetId", card.assetId().toString());
        String url = null;
        if (card.glbKey() != null) {
            try {
                url = storage.presignDownload(card.glbKey(), glbUrlTtl).toString();
            } catch (RuntimeException e) {
                log.debug("차 모델 주소 서명 실패 ({}): {}", card.assetId(), e.getMessage());
            }
        }
        v.put("glb", url);
        v.put("tpl", withArtifacts(card));
        v.put("app", app(card));
        v.put("seq", lookSeq.updateAndGet(last -> Math.max(last + 1, System.currentTimeMillis())));
        return v;
    }

    /**
     * tpl.look.art = { l: { u, h }, r: { u, h } } — 장착 꾸미기를 지금 차종으로 합성한 검증된 cache PNG 의 짧은 서명 주소 · raw RGBA 해시.
     * 원본 업로드 주소 · 저장 키는 보내지 않는다. 카드의 tpl 은 그대로 두고 보낼 때마다 새로 서명한 사본에 넣는다.
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> withArtifacts(IslandVehicles.Card card) {
        Map<String, Object> tpl = card.template();
        if (card.artifacts() == null || card.artifacts().isEmpty() || !(tpl.get("look") instanceof Map)) {
            return tpl;
        }
        Map<String, Object> art = new LinkedHashMap<>();
        try {
            for (var e : card.artifacts().entrySet()) {
                art.put("left".equals(e.getKey()) ? "l" : "r", Map.of(
                        "u", storage.presignDownload(e.getValue().storageKey(), glbUrlTtl).toString(),
                        "h", e.getValue().rawRgbaSha256()));
            }
        } catch (RuntimeException e) {
            log.debug("꾸미기 cache 주소 서명 실패 ({}): {}", card.assetId(), e.getMessage());
            return tpl; // 색만
        }
        Map<String, Object> look = new LinkedHashMap<>((Map<String, Object>) tpl.get("look"));
        look.put("art", art);
        Map<String, Object> copy = new LinkedHashMap<>(tpl);
        copy.put("look", look);
        return copy;
    }

    /** 외형 { v: 스키마, r: 리비전, p: "#RRGGBB" | null(원본 색) } */
    private static Map<String, Object> app(IslandVehicles.Card card) {
        Map<String, Object> app = new LinkedHashMap<>();
        app.put("v", 1);
        app.put("r", card.appearanceRevision());
        app.put("p", card.primary());
        return app;
    }

    /**
     * 차 외형이 저장됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>지금 그 차를 띄워 둔 주민마다 { t:vehicle-appearance, residentId, vehicleAssetId, app } 를 모두에게 보낸다.
     * 이미 같거나 더 새 리비전이면 아무것도 안 한다 (늦게 온 알림 · 중복 알림 무시). 모델 주소는 보내지 않는다 —
     * 보는 쪽은 가진 모델 그대로 색만 바꾼다.
     */
    public synchronized void appearanceChanged(UUID vehicleAssetId, long revision, String primary) {
        for (Resident r : List.copyOf(residents.values())) {
            IslandVehicles.Card card = r.vehicle;
            if (!r.joined || card == null || !card.assetId().equals(vehicleAssetId)
                    || revision <= card.appearanceRevision()) {
                continue;
            }
            r.vehicle = card.withAppearance(revision, primary);
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "vehicle-appearance");
            msg.put("residentId", r.id);
            msg.put("vehicleAssetId", vehicleAssetId.toString());
            msg.put("app", app(r.vehicle));
            broadcast(msg, null);
        }
    }

    /**
     * 차에 성능 모델(차종 · 등급)이 적용됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>그 차를 띄워 둔 주민의 카드를 DB 로 다시 확인해 { t:vehicle, id, v } 를 모두에게 보낸다.
     * 보는 쪽은 차종 · 등급이 바뀐 것만 다시 그린다 (같은 GLB 는 모델 캐시 그대로). 지금 그 차가 아니면 아무것도 안 한다.
     */
    public synchronized void vehicleModelChanged(UUID vehicleAssetId) {
        for (Resident r : List.copyOf(residents.values())) {
            IslandVehicles.Card card = r.vehicle;
            if (!r.joined || r.member == null || card == null || !card.assetId().equals(vehicleAssetId)) {
                continue;
            }
            IslandVehicles.Card fresh = vehicles.verify(r.member.playerId(), vehicleAssetId).orElse(null);
            if (fresh == null) {
                continue;
            }
            r.vehicle = fresh;
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "vehicle");
            msg.put("id", r.id);
            msg.put("v", view(fresh));
            broadcast(msg, null);
        }
    }

    /** 채팅: { t:chat, text } → 모두에게 (보낸 사람 포함) */
    private void chat(Resident r, JsonNode m) {
        long now = System.currentTimeMillis();
        String text = clean(text(m, "text"), CHAT_MAX);
        if (text.isEmpty() || now - r.lastChat < CHAT_GAP_MS) {
            return;
        }
        r.lastChat = now;
        // 손님은 신고할 수 없으니 채팅도 못 한다 (docs/designs/admin-console.md §4) · 채팅 금지 제재
        String refusal = r.member == null ? "로그인하면 채팅할 수 있어요" : null;
        if (refusal == null) {
            for (IslandChatGate gate : chatGates.orderedStream().toList()) {
                refusal = gate.chatRefusal(r.member.playerId());
                if (refusal != null) {
                    break;
                }
            }
        }
        if (refusal != null) {
            send(r, Map.of("t", "muted", "message", refusal));
            return;
        }
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "chat");
        msg.put("id", r.id);
        msg.put("name", r.name);
        msg.put("text", text);
        msg.put("at", now);
        if (r.place.startsWith("race:")) { // 같이 달리기 방: 같은 방 사람에게만
            TextMessage message=new TextMessage(mapper.writeValueAsString(msg));
            for (Resident to : List.copyOf(residents.values())) if (to.joined && r.place.equals(to.place)) send(to,message);
            return;
        }
        if (r.place.startsWith("space:")) {
            UUID space=UUID.fromString(r.place.substring(6));
            if (r.member==null || !propertyVisits.present(r.member.playerId(),space)) return;
            TextMessage message=new TextMessage(mapper.writeValueAsString(msg));
            for (Resident to : List.copyOf(residents.values())) {
                if (to.joined && r.place.equals(to.place) && to.member!=null && propertyVisits.present(to.member.playerId(),space)) send(to,message);
            }
            return; // 집 안 대화는 섬 전체 최근 채팅 기록에 남기지 않는다.
        }
        recentChat.addLast(msg);
        while (recentChat.size() > CHAT_KEEP) {
            recentChat.removeFirst();
        }
        broadcast(msg, null);
    }

    /** 감정 표현: { t:emote, e: wave|heart|laugh|wow } */
    private void emote(Resident r, JsonNode m) {
        long now = System.currentTimeMillis();
        String e = text(m, "e");
        if (!EMOTES.contains(e) || now - r.lastEmote < EMOTE_GAP_MS) {
            return;
        }
        r.lastEmote = now;
        broadcast(Map.of("t", "emote", "id", r.id, "e", e), null);
    }

    /** 모습이 바뀜 (상점에서 옷·얼굴·머리) */
    private void look(Resident r, JsonNode m) {
        r.look = guestLook(m.path("look"));
        broadcast(Map.of("t", "look", "id", r.id, "look", r.look), r);
    }

    // ---------- 틱 ----------

    /**
     * 0.1초마다: 움직인 주민 위치만 모아서 보낸다.
     *
     * <p>자기 위치는 자기에게 보내지 않는다(브라우저는 자기 id 를 버린다). 주민 하나의 위치 JSON 은
     * 한 번만 만들고, 받는 사람마다 자기 것만 빼고 이어 붙인다. 자기만 움직였으면 아무것도 안 보낸다.
     */
    @Scheduled(fixedRate = 100)
    public synchronized void tick() {
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        rides.tick(System.currentTimeMillis());
        Map<Resident, String> moved = new LinkedHashMap<>();
        for (Resident r : residents.values()) {
            if (r.joined && r.dirty) {
                r.dirty = false;
                moved.put(r, mapper.writeValueAsString(r.state()));
            }
        }
        if (moved.isEmpty()) {
            return;
        }
        for (Resident to : List.copyOf(residents.values())) {
            if (!to.joined) {
                continue;
            }
            StringBuilder ps = new StringBuilder();
            for (Map.Entry<Resident, String> e : moved.entrySet()) {
                if (e.getKey() != to) {
                    ps.append(ps.isEmpty() ? "" : ",").append(e.getValue());
                }
            }
            if (!ps.isEmpty()) {
                send(to, new TextMessage("{\"t\":\"state\",\"ps\":[" + ps + "]}"));
            }
        }
    }

    /** 오래 말이 없는 접속 정리 (탭을 닫지 않고 잠든 경우 등) */
    @Scheduled(fixedRate = 5_000)
    public synchronized void sweep() {
        long now = System.currentTimeMillis();
        for (Resident r : List.copyOf(residents.values())) {
            if (now - r.lastSeen > TIMEOUT_MS) {
                r.endReason = "TIMEOUT";
                net.serverClosed("timeout");
                close(r, CloseStatus.SESSION_NOT_RELIABLE);
            }
        }
    }

    /** 이용 정지: 이 회원의 섬 접속을 모두 안내 후 끊는다 */
    @Override
    public synchronized int disconnect(UUID playerId, String reason, String message) {
        int n = 0;
        for (Resident r : List.copyOf(residents.values())) {
            if (r.member != null && r.member.playerId().equals(playerId)) {
                kick(r, reason, message);
                n++;
            }
        }
        return n;
    }

    /** 점검 시작: keep(관리자) 이 아닌 모두를 안내 후 내보낸다. 내보낸 수 */
    public synchronized int kickUnless(java.util.Set<UUID> keep, String reason, String message) {
        int n = 0;
        for (Resident r : List.copyOf(residents.values())) {
            if (r.joined && (r.member == null || !keep.contains(r.member.playerId()))) {
                kick(r, reason, message);
                n++;
            }
        }
        return n;
    }

    public synchronized int joinedCount() {
        return (int) residents.values().stream().filter(r -> r.joined).count();
    }

    public int maxPlayers() {
        return maxPlayers;
    }

    // ---------- 보내기 ----------

    private void kick(Resident r, String reason, String message) {
        r.endReason = "KICK";
        net.serverClosed(reason);
        send(r, Map.of("t", "bye", "reason", reason, "message", message));
        close(r, new CloseStatus(4000, reason));
    }

    private void close(Resident r, CloseStatus status) {
        try {
            r.session.close(status);
        } catch (IOException | RuntimeException e) {
            // 이미 닫힘
        }
        disconnect(r.session.getId());
    }

    /** 이 회원의 지금 섬 위치 {x, z}. 섬에 없으면 null (협동 퀘스트 참가 때 현장 근처인지 확인) */
    public synchronized double[] positionOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return new double[] {r.x, r.z};
            }
        }
        return null;
    }

    /** 섬 지도 좌표를 쓰는 바깥(world · boat · train · tour · race:방) 위치. 가게 · 내 공간 · 미니게임 안은 다른 좌표계라 null */
    @Override
    public synchronized double[] outdoorPositionOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                boolean inside = r.place.startsWith("shop:") || r.place.startsWith("space:") || r.place.startsWith("mini:");
                return inside ? null : new double[] {r.x, r.z};
            }
        }
        return null;
    }

    /** 이 회원의 섬 주민 id (브라우저가 다른 주민을 구분하는 id). 섬에 없으면 null — LLM NPC 가 따라갈 대상 */
    public synchronized String residentIdOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return r.id;
            }
        }
        return null;
    }

    /**
     * 이 회원과 지금 같이 있는 회원들 (LLM NPC 동행 일행, 설계 10-4): 같은 차(운전자 · 동승자) · 같은 같이 달리기 방(race:방) ·
     * 바깥(world)에서 radius 안. 자기와 손님은 빼고, 섬에 없으면 빈 집합. radius ≤ 0 이면 차 · 방만 본다
     */
    public synchronized Set<UUID> companionsOf(UUID playerId, double radius) {
        Set<UUID> out = new java.util.LinkedHashSet<>();
        for (Resident me : residents.values()) {
            if (!me.joined || me.member == null || !me.member.playerId().equals(playerId)) {
                continue;
            }
            for (Resident o : residents.values()) {
                if (o == me || !o.joined || o.member == null || o.member.playerId().equals(playerId)) {
                    continue;
                }
                boolean car = o.seatOf == me || me.seatOf == o || (me.seatOf != null && o.seatOf == me.seatOf);
                boolean room = me.place.startsWith("race:") && me.place.equals(o.place);
                boolean near = radius > 0 && "world".equals(me.place) && "world".equals(o.place)
                        && Math.hypot(o.x - me.x, o.z - me.z) <= radius;
                if (car || room || near) {
                    out.add(o.member.playerId());
                }
            }
        }
        return out;
    }

    /** 친구가 끊김 (커밋 뒤): 둘이 같이 타고 있으면 내림 */
    public synchronized void friendRemoved(UUID a, UUID b) {
        rides.friendRemoved(a, b);
    }

    /** 지금 섬에 들어와 있는 로그인 회원 (players.id) — 폰 친구 목록의 접속 표시 */
    public synchronized Set<UUID> onlineMembers() {
        Set<UUID> ids = new java.util.HashSet<>();
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null) {
                ids.add(r.member.playerId());
            }
        }
        return ids;
    }

    /**
     * 한 회원에게만 보내는 소식 (친구 신청 · 1:1 메시지 { t:friend | dm, ... }).
     * 그 회원이 지금 섬에 없으면 버린다 — 저장은 DB 에 되어 있어서 다음에 폰을 열면 다시 받는다.
     */
    public synchronized void tell(UUID playerId, Map<String, Object> msg) {
        TextMessage text = null;
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                if (text == null) {
                    text = new TextMessage(mapper.writeValueAsString(msg));
                }
                send(r, text);
            }
        }
    }

    /** 서버가 직접 알리는 소식 (예: 로또 추첨 결과 { t:lotto, ... }). 섬에 들어와 있는 모두에게. */
    public synchronized void announce(Map<String, Object> msg) {
        broadcast(msg, null);
    }

    /** 777은 로그인한 주민이 실제 카지노 입구 근처에 있을 때만 허용한다. */
    public synchronized boolean atGangwonCasino(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "world".equals(r.place)
                && Math.hypot(r.x - 108, r.z - (-40)) <= 8);
    }

    /** Poker uses the separate casino interior and play chips, not the bell wallet. */
    public synchronized boolean atPokerCasino(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "shop:casino".equals(r.place));
    }

    /** 잭팟 알림은 강원 섬에 머무는 주민에게만 보낸다. */
    public synchronized void announceGangwonJackpot(UUID account, long payout) {
        String winner = residents.values().stream().filter(r -> r.joined && r.member != null
                && account.equals(r.member.accountId())).map(r -> r.name).findFirst().orElse("한 주민");
        TextMessage text = new TextMessage(mapper.writeValueAsString(Map.of(
                "t", "casino-jackpot", "name", winner, "payout", payout)));
        for (Resident r : List.copyOf(residents.values())) {
            if (r.joined && ("world".equals(r.place) || "boat".equals(r.place))
                    && Math.pow((r.x - 108) / 19.0, 2) + Math.pow((r.z + 45) / 17.0, 2) <= 1.4) send(r, text);
        }
    }

    private void broadcast(Map<String, Object> msg, Resident except) {
        TextMessage text = new TextMessage(mapper.writeValueAsString(msg));
        for (Resident r : List.copyOf(residents.values())) {
            if (r != except && r.joined) {
                send(r, text);
            }
        }
    }

    private void send(Resident r, Map<String, Object> msg) {
        send(r, new TextMessage(mapper.writeValueAsString(msg)));
    }

    private void send(Resident r, TextMessage text) {
        if (!r.session.isOpen()) {
            return;
        }
        try {
            r.session.sendMessage(text);
            net.sent(text.getPayloadLength());
        } catch (SessionLimitExceededException e) {
            // 느린 접속: 보내기가 2초 넘게 막혔거나 버퍼가 찼다. 꾸미개는 세션을 닫지 않고 그 뒤로 보내기만 멈춘다
            net.sendLimitExceeded();
            log.debug("보내기 한도 넘음 ({}): {}", r.name, e.getMessage());
        } catch (IOException | RuntimeException e) {
            net.sendFailed();
            log.debug("보내기 실패 ({}): {}", r.name, e.getMessage());
        }
    }

    // ---------- 값 다듬기 ----------

    private static UUID uuid(JsonNode v) {
        if (!v.isString()) {
            return null;
        }
        try {
            return UUID.fromString(v.stringValue());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String text(JsonNode m, String key) {
        JsonNode v = m.path(key);
        return v.isString() ? v.stringValue() : "";
    }

    private static double num(JsonNode m, String key, double fallback, double limit) {
        JsonNode v = m.path(key);
        if (!v.isNumber()) {
            return fallback;
        }
        double d = v.asDouble();
        return Double.isFinite(d) ? Math.max(-limit, Math.min(limit, d)) : fallback;
    }

    /** 제어 문자 빼고, 공백 하나로, 앞뒤 공백 없이, 최대 글자 수까지 */
    static String clean(String s, int max) {
        String t = s.replaceAll("\\p{Cntrl}", " ").replaceAll("\\s+", " ").strip();
        return t.codePointCount(0, t.length()) > max ? t.substring(0, t.offsetByCodePoints(0, max)) : t;
    }

    /** 오프라인 손님의 모습: 짧은 글자 · 숫자 · 참거짓 값만 받음 */
    /** 손님 통계 키: UUID 모양만 받는다 (아니면 null) */
    private static UUID guestKey(String raw) {
        if (raw == null || raw.length() != 36) {
            return null;
        }
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Map<String, Object> guestLook(JsonNode node) {
        Map<String, Object> look = new LinkedHashMap<>();
        if (!node.isObject()) {
            return look;
        }
        for (Map.Entry<String, JsonNode> e : node.properties()) {
            if (look.size() >= 30 || e.getKey().length() > 20) {
                break;
            }
            JsonNode v = e.getValue();
            if (v.isString() && v.stringValue().length() <= 30) {
                look.put(e.getKey(), v.stringValue());
            } else if (v.isNumber()) {
                look.put(e.getKey(), v.numberValue());
            } else if (v.isBoolean()) {
                look.put(e.getKey(), v.asBoolean());
            }
        }
        return look;
    }
}
