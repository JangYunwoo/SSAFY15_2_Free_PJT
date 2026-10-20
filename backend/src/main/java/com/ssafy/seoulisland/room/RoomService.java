package com.ssafy.seoulisland.room;

import java.security.SecureRandom;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 멀티플레이 게임방 목록과 서버 틱.
 *
 * <p>방은 메모리에만 있다 (한 판이 1분이 안 되는 짧은 놀이). 서버가 재시작되면 진행 중인 판은 사라지고
 * 보상도 나가지 않는다. 이미 지급된 보상은 DB 원장에 남는다.
 *
 * <p>잠금 순서: 방 만들기·들어가기만 이 서비스({@code this})를 먼저 잠그고 그다음 방을 잠근다
 * ("한 사람은 진행 중인 방 하나" 검사와 추가를 한 번에 하려고). 틱·나가기·소켓은 방만 잠근다.
 * 방을 잠근 채 서비스를 잠그는 곳은 없어서 교착이 생기지 않는다.
 */
@Service
@EnableConfigurationProperties(RoomSettings.class)
public class RoomService {

    private static final Logger log = LoggerFactory.getLogger(RoomService.class);
    private static final int NAME_MAX = 20;

    private final Map<UUID, GameRoom> rooms = new ConcurrentHashMap<>();
    private final RoomSettings settings;
    private final RoomSender sender;
    private final RoomRewards rewards;
    private final Random random = new SecureRandom();

    public RoomService(RoomSettings settings, RoomSender sender, RoomRewards rewards) {
        this.settings = settings;
        this.sender = sender;
        this.rewards = rewards;
    }

    static long now() {
        return System.currentTimeMillis();
    }

    // ---------- REST ----------

    public synchronized Map<String, Object> create(UUID playerId, String nickname, String name, Integer maxPlayers) {
        requireFree(playerId);
        int max = maxPlayers == null ? settings.maxPlayers() : maxPlayers;
        if (max < settings.minPlayers() || max > settings.maxPlayers()) {
            throw new ApiProblem(400, "INVALID_REQUEST",
                    "인원은 " + settings.minPlayers() + "~" + settings.maxPlayers() + "명이에요.");
        }
        String title = clean(name == null ? "" : name);
        long now = now();
        GameRoom room = new GameRoom(title.isEmpty() ? nickname + "의 벌레 잡기" : title, max, settings, sender, now);
        room.join(playerId, nickname, now);
        rooms.put(room.id, room);
        log.info("게임방 만듦: {} ({})", room.id, nickname);
        return room.view(now);
    }

    public List<Map<String, Object>> list() {
        long now = now();
        return rooms.values().stream()
                .filter(r -> r.status().active())
                .sorted(Comparator.comparingLong((GameRoom r) -> r.createdAt).reversed())
                .map(r -> r.summary(now))
                .toList();
    }

    public Map<String, Object> get(UUID roomId) {
        return room(roomId).view(now());
    }

    /** 내가 들어가 있는 진행 중인 방 (재접속용). 없으면 null */
    public Map<String, Object> mine(UUID playerId) {
        long now = now();
        return rooms.values().stream().filter(r -> r.holds(playerId)).findFirst().map(r -> r.view(now)).orElse(null);
    }

    public synchronized Map<String, Object> join(UUID roomId, UUID playerId, String nickname) {
        GameRoom room = room(roomId);
        if (room.isMember(playerId)) {
            throw new ApiProblem(409, "ALREADY_IN_ROOM", "이미 이 방에 들어와 있어요.");
        }
        requireFree(playerId);
        long now = now();
        room.join(playerId, nickname, now);
        return room.view(now);
    }

    public Map<String, Object> leave(UUID roomId, UUID playerId) {
        GameRoom room = room(roomId);
        long now = now();
        room.leave(playerId, now);
        if (room.isEmpty() && room.status() == RoomStatus.CANCELLED) {
            rooms.remove(roomId);
        }
        return room.view(now);
    }

    public Map<String, Object> ready(UUID roomId, UUID playerId, boolean ready) {
        GameRoom room = room(roomId);
        long now = now();
        room.setReady(playerId, ready, now);
        return room.view(now);
    }

    // ---------- WebSocket ----------

    void attach(UUID roomId, UUID playerId, WebSocketSession socket) {
        WebSocketSession old = room(roomId).attach(playerId, socket, now());
        if (old != null) {
            sender.send(old, Map.of("t", "bye", "reason", "duplicate", "message", "다른 창에서 같은 방에 다시 들어왔어요."));
            sender.close(old);
        }
    }

    void detach(UUID roomId, UUID playerId, WebSocketSession socket) {
        GameRoom room = rooms.get(roomId);
        if (room != null) {
            room.detach(playerId, socket, now());
        }
    }

    void whack(UUID roomId, UUID playerId, int hole) {
        GameRoom room = rooms.get(roomId);
        if (room != null) {
            room.whack(playerId, hole, now());
        }
    }

    // ---------- 서버 틱 · 정리 ----------

    @Scheduled(fixedRate = 100)
    public void tick() {
        tick(now());
    }

    void tick(long now) {
        for (GameRoom room : rooms.values()) {
            if (room.tick(now, random)) {
                settle(room);
            }
        }
    }

    /**
     * 시간이 됐으면 끝낸다. 여러 곳에서 동시에 불러도 결과 계산 · 보상은 한 번.
     *
     * @return 이 호출이 경기를 끝냈으면 true
     */
    boolean finish(UUID roomId, long now) {
        GameRoom room = room(roomId);
        if (!room.finish(now)) {
            return false;
        }
        settle(room);
        return true;
    }

    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        sweep(now());
    }

    void sweep(long now) {
        for (GameRoom room : List.copyOf(rooms.values())) {
            settle(room); // 지난번에 DB 오류로 못 준 보상 다시 시도
            if (room.sweep(now) == GameRoom.Sweep.REMOVE
                    || room.status() == RoomStatus.CANCELLED && room.isEmpty()) {
                rooms.remove(room.id);
                log.info("게임방 정리: {} ({})", room.id, room.status());
            }
        }
    }

    /** 방 잠금 밖에서 DB 지급. 실패하면 PENDING 으로 남아 다음 정리 때 같은 키로 다시 시도 */
    private void settle(GameRoom room) {
        UUID session = room.sessionId();
        for (GameRoom.Result r : room.unpaid()) {
            try {
                long balance = rewards.pay(session, r.playerId, r.reward, r.rank, r.score);
                room.paid(r.playerId, balance, now());
            } catch (RuntimeException e) {
                log.warn("게임 보상 지급 실패 (다시 시도함): session={} player={} {}", session, r.playerId, e.getMessage());
            }
        }
    }

    int size() {
        return rooms.size();
    }

    // ---------- 도우미 ----------

    private GameRoom room(UUID roomId) {
        GameRoom room = rooms.get(roomId);
        if (room == null) {
            throw new ApiProblem(404, "ROOM_NOT_FOUND", "방을 찾을 수 없어요.");
        }
        return room;
    }

    private void requireFree(UUID playerId) {
        for (GameRoom r : rooms.values()) {
            if (r.holds(playerId)) {
                throw new ApiProblem(409, "ALREADY_IN_ROOM", "이미 다른 방에 들어가 있어요. 그 방에서 나온 뒤 다시 해 주세요.",
                        Map.of("roomId", r.id));
            }
        }
    }

    private static String clean(String s) {
        String t = s.replaceAll("\\p{Cntrl}", " ").replaceAll("\\s+", " ").strip();
        return t.codePointCount(0, t.length()) > NAME_MAX ? t.substring(0, t.offsetByCodePoints(0, NAME_MAX)) : t;
    }
}
