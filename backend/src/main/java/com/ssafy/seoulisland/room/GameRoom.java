package com.ssafy.seoulisland.room;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 게임방 하나 (방 = 한 판). 상태 전이는 {@link RoomStatus} 그림 그대로다.
 *
 * <p>모든 메서드는 이 객체로 잠근다. 서버 틱 · REST · WebSocket 이 동시에 불러도
 * 상태는 한 번에 한 칸씩만 움직인다. 특히 PLAYING → FINISHED 는 {@link #finish(long)} 하나만
 * 성공하므로 끝내기가 여러 번 겹쳐도 결과 계산과 보상 지급 요청은 한 번만 나간다.
 */
final class GameRoom {

    static final String GAME_CODE = "bug";

    enum Outcome { WIN, LOSE, FORFEIT }

    enum RewardStatus { NONE, PENDING, PAID }

    static final class Member {
        final UUID playerId;
        final String nickname;
        final long joinedAt;
        boolean ready;
        /** 경기 중에 나감 (몰수패). 대기 중에 나가면 아예 명단에서 빠진다 */
        boolean left;
        WebSocketSession socket;
        /** 소켓이 끊긴 (또는 아직 붙지 않은) 시각. 붙어 있으면 의미 없음 */
        long offlineSince;

        Member(UUID playerId, String nickname, long now) {
            this.playerId = playerId;
            this.nickname = nickname;
            this.joinedAt = now;
            this.offlineSince = now;
        }

        boolean connected() {
            return socket != null && socket.isOpen();
        }
    }

    static final class Result {
        final UUID playerId;
        final String nickname;
        final int score;
        final int hits;
        final Integer rank;
        final Outcome outcome;
        final int reward;
        RewardStatus rewardStatus;
        Long coinBalance;

        Result(Member m, int score, int hits, Integer rank, Outcome outcome, int reward) {
            this.playerId = m.playerId;
            this.nickname = m.nickname;
            this.score = score;
            this.hits = hits;
            this.rank = rank;
            this.outcome = outcome;
            this.reward = reward;
            this.rewardStatus = reward > 0 ? RewardStatus.PENDING : RewardStatus.NONE;
        }

        Map<String, Object> view() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", playerId);
            m.put("nickname", nickname);
            m.put("score", score);
            m.put("hits", hits);
            m.put("rank", rank);
            m.put("outcome", outcome.name());
            m.put("reward", reward);
            m.put("rewardStatus", rewardStatus.name());
            return m;
        }
    }

    final UUID id = UUID.randomUUID();
    final String name;
    final int maxPlayers;
    final long createdAt;
    private final RoomSettings settings;
    private final RoomSender sender;
    private final Map<UUID, Member> members = new LinkedHashMap<>();
    private RoomStatus status = RoomStatus.WAITING;
    private UUID hostId;
    private long touchedAt;
    private long startAt;
    private long closedAt;
    private BugMatch match;
    private List<Result> results = List.of();

    GameRoom(String name, int maxPlayers, RoomSettings settings, RoomSender sender, long now) {
        this.name = name;
        this.maxPlayers = maxPlayers;
        this.settings = settings;
        this.sender = sender;
        this.createdAt = now;
        this.touchedAt = now;
    }

    // ---------- 조회 ----------

    synchronized RoomStatus status() {
        return status;
    }

    /** 이 사람이 아직 이 방의 (나가지 않은) 참가자인지 */
    synchronized boolean isMember(UUID playerId) {
        Member m = members.get(playerId);
        return m != null && !m.left;
    }

    synchronized boolean holds(UUID playerId) {
        return status.active() && isMember(playerId);
    }

    synchronized boolean isEmpty() {
        return members.values().stream().allMatch(m -> m.left);
    }

    synchronized UUID sessionId() {
        return match == null ? null : match.sessionId;
    }

    // ---------- 참가 · 퇴장 · 준비 ----------

    synchronized void join(UUID playerId, String nickname, long now) {
        if (!status.open()) {
            throw new ApiProblem(409, "ROOM_NOT_JOINABLE", "이미 시작했거나 끝난 방이에요.");
        }
        if (members.containsKey(playerId)) {
            throw new ApiProblem(409, "ALREADY_IN_ROOM", "이미 이 방에 들어와 있어요.");
        }
        if (members.size() >= maxPlayers) {
            throw new ApiProblem(409, "ROOM_FULL", "방이 꽉 찼어요 (최대 " + maxPlayers + "명).");
        }
        members.put(playerId, new Member(playerId, nickname, now));
        if (hostId == null) {
            hostId = playerId;
        }
        touchedAt = now;
        if (status == RoomStatus.READY) {
            status = RoomStatus.WAITING; // 새 사람은 아직 준비 전
        }
        broadcastRoom(now);
    }

    /** 스스로 나가기 또는 연결이 끊긴 채 유예 시간이 지남 */
    synchronized void leave(UUID playerId, long now) {
        Member m = members.get(playerId);
        if (m == null || m.left) {
            throw new ApiProblem(404, "NOT_IN_ROOM", "이 방에 들어와 있지 않아요.");
        }
        touchedAt = now;
        WebSocketSession socket = m.socket;
        m.socket = null;
        if (status == RoomStatus.PLAYING) {
            m.left = true; // 점수는 남기되 순위·보상에서 빠짐
            if (isEmpty()) {
                cancel(now);
            } else {
                broadcastRoom(now);
            }
        } else if (status.open()) {
            members.remove(playerId);
            if (playerId.equals(hostId)) {
                hostId = members.isEmpty() ? null : members.keySet().iterator().next();
            }
            if (members.isEmpty()) {
                cancel(now);
            } else {
                if (status == RoomStatus.READY) {
                    status = RoomStatus.WAITING;
                }
                checkAllReady(now);
                broadcastRoom(now);
            }
        } else {
            m.left = true; // 끝난 방: 결과 화면을 닫고 나감
        }
        sender.close(socket);
    }

    synchronized void setReady(UUID playerId, boolean ready, long now) {
        Member m = members.get(playerId);
        if (m == null || m.left) {
            throw new ApiProblem(404, "NOT_IN_ROOM", "이 방에 들어와 있지 않아요.");
        }
        if (!status.open()) {
            throw new ApiProblem(409, "ROOM_NOT_WAITING", "대기 중인 방에서만 준비할 수 있어요.");
        }
        m.ready = ready;
        touchedAt = now;
        if (!ready && status == RoomStatus.READY) {
            status = RoomStatus.WAITING;
        }
        checkAllReady(now);
        broadcastRoom(now);
    }

    /** 시작 여부는 서버만 정한다: 최소 인원 이상 · 전원 준비 → 카운트다운 */
    private void checkAllReady(long now) {
        if (status == RoomStatus.WAITING && members.size() >= settings.minPlayers()
                && members.values().stream().allMatch(x -> x.ready)) {
            status = RoomStatus.READY;
            startAt = now + settings.countdownMs();
        }
    }

    // ---------- 소켓 (접속 · 재접속 · 끊김) ----------

    /** 소켓을 붙인다. 같은 사람의 예전 소켓(다른 탭)은 돌려줘서 닫게 한다 */
    synchronized WebSocketSession attach(UUID playerId, WebSocketSession socket, long now) {
        Member m = members.get(playerId);
        if (m == null || m.left) {
            throw new ApiProblem(403, "NOT_IN_ROOM", "이 방의 참가자가 아니에요.");
        }
        WebSocketSession old = m.socket;
        m.socket = socket;
        touchedAt = now;
        sender.send(socket, welcome(playerId, now));
        broadcastRoom(now);
        return old == socket ? null : old;
    }

    synchronized void detach(UUID playerId, WebSocketSession socket, long now) {
        Member m = members.get(playerId);
        if (m == null || m.socket != socket) {
            return; // 이미 새 소켓으로 바뀜
        }
        m.socket = null;
        m.offlineSince = now;
        broadcastRoom(now);
    }

    // ---------- 경기 ----------

    synchronized void whack(UUID playerId, int hole, long now) {
        if (status != RoomStatus.PLAYING || !isMember(playerId)) {
            return;
        }
        emitSpawns(match.advance(now));
        BugMatch.Whack w = match.whack(playerId, hole, now);
        if (!w.accepted()) {
            return;
        }
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", w.bug() == null ? "miss" : "hit");
        msg.put("by", playerId);
        msg.put("hole", hole);
        if (w.bug() != null) {
            msg.put("bugId", w.bug().id());
            msg.put("kind", w.bug().kind().name().toLowerCase());
            msg.put("points", w.points());
            msg.put("combo", w.combo());
        }
        msg.put("score", w.score());
        msg.put("scores", scoresView());
        broadcast(msg);
    }

    /**
     * 0.1초마다: 카운트다운 끝 → 시작, 벌레 띄우기, 시간이 다 됨 → 끝.
     *
     * @return 이번 호출로 경기가 끝났으면 true (보상을 지급해야 함)
     */
    synchronized boolean tick(long now, Random random) {
        if (status == RoomStatus.READY && now >= startAt) {
            begin(now, random);
        }
        if (status != RoomStatus.PLAYING) {
            return false;
        }
        emitSpawns(match.advance(now));
        return now >= match.endsAt && finish(now);
    }

    private void begin(long now, Random random) {
        List<UUID> players = new ArrayList<>(members.keySet());
        match = new BugMatch(players, startAt, settings.durationMs(), random);
        status = RoomStatus.PLAYING;
        touchedAt = now;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "start");
        msg.put("room", view(now));
        broadcast(msg);
    }

    /**
     * PLAYING → FINISHED. 이미 끝났으면 아무것도 안 하고 false.
     * 끝내는 시각은 서버 시계만 쓴다 (클라이언트의 "끝났어요" 요청은 받지 않음).
     */
    synchronized boolean finish(long now) {
        if (status != RoomStatus.PLAYING || now < match.endsAt) {
            return false;
        }
        status = RoomStatus.FINISHED;
        closedAt = now;
        touchedAt = now;
        results = rank();
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "end");
        msg.put("room", view(now));
        broadcast(msg);
        return true;
    }

    /** 점수 높은 순. 같은 점수는 같은 순위 (1, 1, 3). 나간 사람은 몰수패 */
    private List<Result> rank() {
        List<Member> playing = members.values().stream().filter(m -> !m.left)
                .sorted(Comparator.comparingInt((Member m) -> -match.score(m.playerId))).toList();
        List<Result> out = new ArrayList<>();
        int[] rewards = settings.rewards();
        for (Member m : playing) {
            int score = match.score(m.playerId);
            int rank = 1 + (int) playing.stream().filter(o -> match.score(o.playerId) > score).count();
            int reward = score > 0 && rank <= rewards.length ? rewards[rank - 1] : 0;
            out.add(new Result(m, score, match.hits(m.playerId), rank, rank == 1 ? Outcome.WIN : Outcome.LOSE, reward));
        }
        for (Member m : members.values()) {
            if (m.left) {
                out.add(new Result(m, match.score(m.playerId), match.hits(m.playerId), null, Outcome.FORFEIT, 0));
            }
        }
        return List.copyOf(out);
    }

    private void cancel(long now) {
        status = RoomStatus.CANCELLED;
        closedAt = now;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "cancelled");
        msg.put("room", view(now));
        broadcast(msg);
    }

    // ---------- 보상 표시 ----------

    synchronized List<Result> unpaid() {
        return results.stream().filter(r -> r.rewardStatus == RewardStatus.PENDING).toList();
    }

    synchronized void paid(UUID playerId, long coinBalance, long now) {
        for (Result r : results) {
            if (r.playerId.equals(playerId)) {
                r.rewardStatus = RewardStatus.PAID;
                r.coinBalance = coinBalance;
                Member m = members.get(playerId);
                if (m != null && m.connected()) {
                    sender.send(m.socket, Map.of("t", "reward", "reward", r.reward, "coinBalance", coinBalance));
                }
            }
        }
        broadcastRoom(now);
    }

    // ---------- 정리 ----------

    enum Sweep { KEEP, REMOVE }

    /**
     * 끊긴 채 유예 시간이 지난 사람은 나간 것으로, 오래 방치된 대기방은 취소,
     * 끝난 방은 결과를 보여 줄 시간이 지나면 지운다.
     */
    synchronized Sweep sweep(long now) {
        if (status.active()) {
            for (Member m : List.copyOf(members.values())) {
                if (!m.left && !m.connected() && now - m.offlineSince > settings.graceMs()) {
                    leave(m.playerId, now);
                    if (!status.active()) {
                        break;
                    }
                }
            }
        }
        if (status.open() && now - touchedAt > settings.idleTtlMs()) {
            cancel(now);
        }
        if (!status.active() && now - closedAt > settings.resultTtlMs() && unpaid().isEmpty()) {
            for (Member m : members.values()) {
                sender.close(m.socket);
                m.socket = null;
            }
            return Sweep.REMOVE;
        }
        return Sweep.KEEP;
    }

    // ---------- 보여 주기 ----------

    synchronized Map<String, Object> summary(long now) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("roomId", id);
        m.put("name", name);
        m.put("gameCode", GAME_CODE);
        m.put("status", status.name());
        m.put("playerCount", (int) members.values().stream().filter(x -> !x.left).count());
        m.put("maxPlayers", maxPlayers);
        Member host = hostId == null ? null : members.get(hostId);
        m.put("hostNickname", host == null ? null : host.nickname);
        m.put("createdAt", createdAt);
        return m;
    }

    synchronized Map<String, Object> view(long now) {
        Map<String, Object> m = summary(now);
        m.put("hostId", hostId);
        m.put("minPlayers", settings.minPlayers());
        m.put("serverNow", now);
        m.put("durationMs", settings.durationMs());
        if (status == RoomStatus.READY) {
            m.put("startAt", startAt);
        }
        if (match != null) {
            m.put("sessionId", match.sessionId);
            m.put("startAt", match.startAt);
            m.put("endsAt", match.endsAt);
            m.put("remainingMs", Math.max(0, match.endsAt - Math.max(now, match.startAt)));
        }
        List<Map<String, Object>> players = new ArrayList<>();
        for (Member x : members.values()) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("playerId", x.playerId);
            p.put("nickname", x.nickname);
            p.put("host", x.playerId.equals(hostId));
            p.put("ready", x.ready);
            p.put("connected", x.connected());
            p.put("left", x.left);
            p.put("score", match == null ? 0 : match.score(x.playerId));
            players.add(p);
        }
        m.put("players", players);
        if (status == RoomStatus.PLAYING) {
            m.put("bugs", match.liveBugs(now).stream().map(BugMatch::view).toList());
        }
        if (status == RoomStatus.FINISHED) {
            m.put("results", results.stream().map(Result::view).toList());
        }
        return m;
    }

    private Map<String, Object> welcome(UUID playerId, long now) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "welcome");
        msg.put("you", playerId);
        msg.put("room", view(now));
        return msg;
    }

    private Map<String, Object> scoresView() {
        Map<String, Object> out = new LinkedHashMap<>();
        match.scores().forEach((k, v) -> out.put(k.toString(), v));
        return out;
    }

    private void emitSpawns(List<BugMatch.Bug> bugs) {
        for (BugMatch.Bug b : bugs) {
            Map<String, Object> msg = new LinkedHashMap<>(BugMatch.view(b));
            msg.put("t", "bug");
            broadcast(msg);
        }
    }

    private void broadcastRoom(long now) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "room");
        msg.put("room", view(now));
        broadcast(msg);
    }

    private void broadcast(Map<String, Object> msg) {
        for (Member m : members.values()) {
            if (!m.left && m.connected()) {
                sender.send(m.socket, msg);
            }
        }
    }
}
