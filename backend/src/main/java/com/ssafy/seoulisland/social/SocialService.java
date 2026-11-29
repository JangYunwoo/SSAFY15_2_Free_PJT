package com.ssafy.seoulisland.social;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.booth.MarketBoothCatalog;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandNotice;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.CustomizationService;

/**
 * 📱 폰 친구 · 1:1 메시지 (회원끼리만, V33).
 *
 * <p>행위자는 언제나 세션의 players.id 다. 상대는 신청할 때만 닉네임으로 찾고, 그 뒤로는 players.id 로 부른다.
 * 친구 한 쌍은 방향과 상관없이 한 줄이고 (uq_friendship_pair), A→B 와 B→A 신청이 엇갈리면 나중 쪽이 수락이 된다.
 * 메시지는 ACCEPTED 친구끼리만 보낼 수 있다.
 *
 * <p>상대에게 가는 실시간 알림({@link IslandNotice})은 커밋된 뒤에만 섬으로 나간다.
 * 상대가 섬에 없으면 알림은 버려지고, 다음에 폰을 열 때 DB 에서 다시 읽는다.
 * 친구 신청 · 수락은 상대 메일함에도 남는다.
 *
 * <p>🌸 꽃 주기: 친구에게 꽃다발(꽃 부스에서 산 것)을 건넨다. 내 인벤토리 → 친구 인벤토리 (친구가 섬에 없어도 바로 들어가고
 * 메일로 남는다). 친한 친구 점수는 친구 한 쌍(friendships 한 줄)에 하나 — 누가 주든 한국 날짜로 하루 1점까지 오르고 (꽃 자체는 친구 한 명에게 하루 한 번)
 * {@link MarketBoothCatalog#bestFriendPoints()} 점이 되면 둘 다 베스트프렌드가 된다. 친구를 끊으면 줄과 함께 사라진다.
 */
@Service
public class SocialService {
    /** 신청 중 · 친구를 합친 최대 수 */
    static final int MAX_FRIENDS = 100;
    static final int MESSAGE_MAX = 200;
    static final int PAGE = 30;
    /** 한 사람이 메시지를 보내는 최소 간격 (도배 막기) */
    static final long SEND_GAP_MS = 300;

    private final JdbcClient db;
    private final Island island;
    private final ApplicationEventPublisher events;
    private final MailService mail;
    private final BusinessOperations operations;
    private final FarmInventory inventory;
    private final MarketBoothCatalog booths;
    private final CustomizationService looks;
    private final AgentAccounts agents;
    private final Map<UUID, Long> lastSend = new ConcurrentHashMap<>();
    /** 친한 친구 점수의 하루 경계 */
    static final ZoneId BOND_ZONE = ZoneId.of("Asia/Seoul");
    /** 오늘(한국 날짜) 0시 — 꽃은 친구 한 명에게 하루 한 번만 줄 수 있다 */
    static java.time.OffsetDateTime todayStart() { return LocalDate.now(BOND_ZONE).atStartOfDay(BOND_ZONE).toOffsetDateTime(); }

    public SocialService(JdbcClient db, Island island, ApplicationEventPublisher events, MailService mail,
                         BusinessOperations operations, FarmInventory inventory, MarketBoothCatalog booths,
                         CustomizationService looks, AgentAccounts agents) {
        this.db = db; this.island = island; this.events = events; this.mail = mail;
        this.operations = operations; this.inventory = inventory; this.booths = booths; this.looks = looks;
        this.agents = agents;
    }

    /** AI 주민끼리는 친구 신청 · 수락을 하지 않는다 (사람의 친구 칸을 채우지 않게). AI 는 사람하고만 친구가 된다 (3묶음 13-a) */
    private void requireNotAgentPair(UUID me, UUID them) {
        if (agents.isAgent(me) && agents.isAgent(them))
            throw new ApiProblem(422, "AGENT_PAIR", "AI 주민끼리는 친구 신청을 하지 않아요.");
    }

    // --- 친구 -----------------------------------------------------------------

    /** 친구 · 받은 신청 · 보낸 신청. 친구는 접속 여부 · 안 읽은 메시지 수 · 마지막 메시지 · 생김새(프로필 얼굴)와 함께 */
    @Transactional(readOnly = true)
    public Map<String, Object> friends(UUID me) {
        Set<UUID> online = island.onlineMembers();
        Map<UUID, Integer> unread = new HashMap<>();
        db.sql("SELECT sender_id, count(*) AS n FROM direct_messages WHERE recipient_id = ? AND read_at IS NULL GROUP BY sender_id")
                .param(me).query((rs, i) -> unread.put(rs.getObject("sender_id", UUID.class), rs.getInt("n"))).list();
        Map<UUID, Map<String, Object>> last = new HashMap<>();
        db.sql("""
            SELECT DISTINCT ON (other) other, body, created_at, mine FROM (
              SELECT CASE WHEN sender_id = :me THEN recipient_id ELSE sender_id END AS other,
                     body, created_at, id, sender_id = :me AS mine
              FROM direct_messages WHERE sender_id = :me OR recipient_id = :me) d
            ORDER BY other, id DESC
            """).param("me", me).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("text", rs.getString("body"));
                m.put("at", rs.getTimestamp("created_at").toInstant());
                m.put("mine", rs.getBoolean("mine"));
                return last.put(rs.getObject("other", UUID.class), m);
            }).list();

        // 오늘 내가 꽃을 준 친구 (폰 친구 목록 💐 버튼을 끔)
        Set<UUID> giftedToday = new java.util.HashSet<>(db.sql("SELECT DISTINCT recipient_id FROM flower_gifts WHERE sender_id = ? AND created_at >= ?")
                .params(me, todayStart()).query(UUID.class).list());
        List<Map<String, Object>> friends = new ArrayList<>(), incoming = new ArrayList<>(), outgoing = new ArrayList<>();
        db.sql("""
            SELECT f.requester_id, f.status, f.created_at, f.bond_points, f.best_friend_at, p.id AS other, p.nickname
            FROM friendships f
            JOIN players p ON p.id = CASE WHEN f.requester_id = :me THEN f.addressee_id ELSE f.requester_id END
            WHERE f.requester_id = :me OR f.addressee_id = :me
            ORDER BY p.nickname
            """).param("me", me).query((rs, i) -> {
                UUID other = rs.getObject("other", UUID.class);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("playerId", other);
                m.put("nickname", rs.getString("nickname"));
                if ("ACCEPTED".equals(rs.getString("status"))) {
                    m.put("online", online.contains(other));
                    m.put("unread", unread.getOrDefault(other, 0));
                    m.put("last", last.get(other));
                    m.put("bond", rs.getInt("bond_points"));
                    m.put("bestFriend", rs.getTimestamp("best_friend_at") != null);
                    m.put("giftedToday", giftedToday.contains(other));
                    friends.add(m);
                } else {
                    m.put("at", rs.getTimestamp("created_at").toInstant());
                    (me.equals(rs.getObject("requester_id", UUID.class)) ? outgoing : incoming).add(m);
                }
                return m;
            }).list();
        // 프로필 얼굴로 그릴 생김새 (캐릭터를 아직 안 만들었으면 null)
        // 한 명씩 물으면 친구마다 쿼리 5번이라(친구 100명 = 500번) 한꺼번에 묻는다
        var lookOf = looks.looksOf(friends.stream().map(f -> (UUID) f.get("playerId")).toList());
        for (Map<String, Object> f : friends) f.put("look", lookOf.get((UUID) f.get("playerId")));
        // 베스트프렌드가 맨 위, 그다음 메시지가 최근에 온 친구, 접속한 친구, 나머지는 이름순
        friends.sort((a, b) -> {
            int best = Boolean.compare((boolean) b.get("bestFriend"), (boolean) a.get("bestFriend"));
            if (best != 0) return best;
            Instant la = lastAt(a), lb = lastAt(b);
            if (la != null || lb != null) return la == null ? 1 : lb == null ? -1 : lb.compareTo(la);
            return Boolean.compare((boolean) b.get("online"), (boolean) a.get("online"));
        });
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("friends", friends);
        r.put("incoming", incoming);
        r.put("outgoing", outgoing);
        r.put("limit", MAX_FRIENDS);
        r.put("bestFriendPoints", booths.bestFriendPoints());
        return r;
    }

    @SuppressWarnings("unchecked")
    private static Instant lastAt(Map<String, Object> friend) {
        Object last = friend.get("last");
        return last == null ? null : (Instant) ((Map<String, Object>) last).get("at");
    }

    /**
     * 닉네임으로 친구 신청 → { status: PENDING | ACCEPTED, friend: { playerId, nickname } }.
     * 상대가 이미 나에게 신청해 두었으면 바로 친구가 된다.
     */
    @Transactional
    public Map<String, Object> request(UUID me, String nickname) {
        String name = nickname == null ? "" : nickname.trim();
        if (name.isEmpty()) throw new ApiProblem(400, "INVALID_REQUEST", "친구로 신청할 주민 이름을 적어 주세요.");
        String myName = nickname(me);
        var other = db.sql("SELECT id, nickname FROM players WHERE nickname = ?").param(name)
                .query((rs, i) -> Map.of("id", rs.getObject("id", UUID.class), "nickname", rs.getString("nickname"))).optional()
                .orElseThrow(() -> new ApiProblem(404, "PLAYER_NOT_FOUND", "'" + name + "' 이름의 회원 주민이 없어요. 손님은 친구로 신청할 수 없어요."));
        UUID them = (UUID) other.get("id");
        if (them.equals(me)) throw new ApiProblem(422, "SELF_FRIEND", "나 자신은 친구로 신청할 수 없어요.");
        requireNotAgentPair(me, them);
        Map<String, Object> friend = Map.of("playerId", them, "nickname", other.get("nickname"));

        var existing = pair(me, them);
        if (existing != null) {
            if ("ACCEPTED".equals(existing.status())) throw new ApiProblem(409, "ALREADY_FRIENDS", "이미 친구예요.");
            if (existing.requester().equals(me)) throw new ApiProblem(409, "ALREADY_REQUESTED", "이미 신청했어요. 상대가 수락하면 친구가 돼요.");
            accept(me, them, myName);
            return Map.of("status", "ACCEPTED", "friend", friend);
        }
        if (links(me, false) >= MAX_FRIENDS) throw new ApiProblem(422, "FRIEND_LIMIT", "친구와 신청은 합쳐서 " + MAX_FRIENDS + "명까지예요.");
        // 받는 쪽도 같은 한도: 한 사람에게 신청이 끝없이 쌓이지 않게
        if (links(them, false) >= MAX_FRIENDS) throw new ApiProblem(422, "FRIEND_LIMIT_OTHER", "상대의 친구 자리가 꽉 찼어요.");
        try {
            db.sql("INSERT INTO friendships (requester_id, addressee_id) VALUES (?, ?)").params(me, them).update();
        } catch (DuplicateKeyException e) {
            // 상대가 같은 순간에 나에게 신청함 → 그 신청을 받아들이는 쪽은 상대 화면에서 다시 하면 됨
            throw new ApiProblem(409, "ALREADY_REQUESTED", "상대도 방금 신청했어요. 폰을 다시 열어 확인해 주세요.");
        }
        tell(them, "request", me, myName);
        // 신청 → 취소 → 신청을 되풀이해도 메일은 보낸 사람마다 한 통만 (실시간 알림과 받은 신청 목록은 그대로 간다)
        mail.send(them, MailService.Kind.FRIEND_REQUEST, "친구 신청", myName + "님이 친구가 되고 싶어 해요. 친구 앱에서 수락할 수 있어요.",
                Map.of("playerId", me, "nickname", myName), "friend-request:" + me);
        return Map.of("status", "PENDING", "friend", friend);
    }

    /** 받은 신청 수락 */
    @Transactional
    public Map<String, Object> accept(UUID me, UUID them) {
        accept(me, them, nickname(me));
        return Map.of("status", "ACCEPTED", "friend", Map.of("playerId", them, "nickname", nickname(them)));
    }

    private void accept(UUID me, UUID them, String myName) {
        requireNotAgentPair(me, them);
        // 신청이 쌓일 때는 한도 안이었어도, 수락으로 친구가 한도를 넘지 않게 양쪽 다 본다
        if (links(me, true) >= MAX_FRIENDS) throw new ApiProblem(422, "FRIEND_LIMIT", "친구는 " + MAX_FRIENDS + "명까지예요.");
        if (links(them, true) >= MAX_FRIENDS) throw new ApiProblem(422, "FRIEND_LIMIT_OTHER", "상대의 친구 자리가 꽉 찼어요.");
        int n = db.sql("""
            UPDATE friendships SET status = 'ACCEPTED', accepted_at = now()
            WHERE requester_id = ? AND addressee_id = ? AND status = 'PENDING'
            """).params(them, me).update();
        if (n == 0) throw new ApiProblem(404, "REQUEST_NOT_FOUND", "받은 친구 신청이 없어요. 상대가 취소했을 수 있어요.");
        tell(them, "accept", me, myName);
        mail.send(them, MailService.Kind.FRIEND_ACCEPTED, "친구가 됐어요", myName + "님이 친구 신청을 받아 줬어요. 이제 메시지를 주고받을 수 있어요.",
                Map.of("playerId", me, "nickname", myName), "friend-accepted:" + me);
    }

    /** 친구(acceptedOnly) 또는 친구 · 신청을 합친 수 */
    private int links(UUID player, boolean acceptedOnly) {
        return db.sql("SELECT count(*) FROM friendships WHERE (requester_id = :p OR addressee_id = :p)"
                + (acceptedOnly ? " AND status = 'ACCEPTED'" : "")).param("p", player).query(Integer.class).single();
    }

    /** 거절 · 신청 취소 · 친구 끊기 (모두 그 줄을 지움). 없어도 성공 */
    @Transactional
    public void remove(UUID me, UUID them) {
        int n = db.sql("""
            DELETE FROM friendships
            WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
            """).param("a", me).param("b", them).update();
        if (n > 0) {
            tell(them, "remove", me, nickname(me));
            events.publishEvent(new com.ssafy.seoulisland.island.IslandFriendRemoved(me, them)); // 같이 타던 중이면 내림
        }
    }

    // --- 꽃 주기 · 친한 친구 ----------------------------------------------------

    /**
     * 친구에게 꽃다발 하나 주기 → { friend, bond: { points, target, bestFriend, gained, becameBest }, bouquets(내게 남은 수) }.
     * 친구가 아니면 403 NOT_FRIENDS, 오늘 이미 그 친구에게 줬으면 409 ALREADY_GIVEN_TODAY, 꽃다발이 없으면 422 INSUFFICIENT_ITEM. 같은 키로 다시 오면 같은 응답 (한 번만 줌).
     */
    @Transactional
    public BusinessOperations.Result giveFlower(UUID me, UUID them, String key) {
        if (me.equals(them)) throw new ApiProblem(400, "INVALID_TARGET", "자기 자신에게는 줄 수 없어요.");
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(me).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(me, "FLOWER_GIFT", key, "flower:v1:" + them, 200, op -> {
            record Bond(int points, LocalDate day, boolean best) {}
            Bond bond = db.sql("""
                SELECT bond_points, bond_day, best_friend_at IS NOT NULL FROM friendships
                WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
                  AND status = 'ACCEPTED'
                FOR UPDATE
                """).param("a", me).param("b", them)
                    .query((rs, i) -> new Bond(rs.getInt(1), rs.getObject(2, LocalDate.class), rs.getBoolean(3))).optional()
                    .orElseThrow(() -> new ApiProblem(403, "NOT_FRIENDS", "친구에게만 꽃을 줄 수 있어요."));
            // 친구 한 명에게 하루 한 번 (한국 날짜) · 꽃다발을 쓰기 전에 막음
            boolean given = db.sql("SELECT EXISTS (SELECT 1 FROM flower_gifts WHERE sender_id = ? AND recipient_id = ? AND created_at >= ?)")
                    .params(me, them, todayStart()).query(Boolean.class).single();
            if (given) throw new ApiProblem(409, "ALREADY_GIVEN_TODAY", "오늘은 이미 꽃을 줬어요. 내일 다시 줄 수 있어요.");
            String code = booths.bouquet().code();
            int left = inventory.consume(me, code, 1, "FLOWER_GIFT_SENT", op, op);
            inventory.grant(them, code, 1, "FLOWER_GIFT_RECEIVED", op, op);

            LocalDate today = LocalDate.now(BOND_ZONE);
            boolean gained = !today.equals(bond.day());
            int points = gained ? bond.points() + 1 : bond.points();
            int target = booths.bestFriendPoints();
            boolean becameBest = !bond.best() && points >= target;
            db.sql("""
                UPDATE friendships SET bond_points = :points, bond_day = CASE WHEN :gained THEN CAST(:today AS DATE) ELSE bond_day END,
                       best_friend_at = CASE WHEN :best THEN now() ELSE best_friend_at END
                WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
                """).param("points", points).param("gained", gained).param("today", today).param("best", becameBest)
                    .param("a", me).param("b", them).update();
            db.sql("INSERT INTO flower_gifts (sender_id, recipient_id, item_code, bond_gained) VALUES (?, ?, ?, ?)")
                    .params(me, them, code, gained).update();

            String myName = nickname(me), theirName = nickname(them);
            boolean best = bond.best() || becameBest;
            Map<String, Object> bondView = new LinkedHashMap<>();
            bondView.put("points", points);
            bondView.put("target", target);
            bondView.put("bestFriend", best);
            bondView.put("gained", gained);
            bondView.put("becameBest", becameBest);
            // 받는 친구: 섬에 있으면 바로 알림 · 없으면 메일로 다음 접속 때
            mail.send(them, MailService.Kind.FLOWER_GIFT, "꽃다발이 왔어요", myName + "님이 꽃다발을 보냈어요. 가방에 넣어 두었어요.",
                    Map.of("playerId", me, "nickname", myName), "flower:" + op);
            Map<String, Object> notice = new LinkedHashMap<>();
            notice.put("t", "friend");
            notice.put("kind", "flower");
            notice.put("from", Map.of("playerId", me, "nickname", myName));
            notice.put("bond", bondView);
            events.publishEvent(new IslandNotice(them, notice));
            if (becameBest) {
                for (var who : List.of(Map.entry(me, Map.entry(them, theirName)), Map.entry(them, Map.entry(me, myName)))) {
                    UUID to = who.getKey();
                    String friendName = who.getValue().getValue();
                    mail.send(to, MailService.Kind.BEST_FRIEND, "베스트프렌드가 됐어요", friendName + "님과 베스트프렌드가 됐어요! 💗",
                            Map.of("playerId", who.getValue().getKey(), "nickname", friendName), "best-friend:" + who.getValue().getKey());
                    Map<String, Object> cheer = new LinkedHashMap<>();
                    cheer.put("t", "friend");
                    cheer.put("kind", "bestFriend");
                    cheer.put("from", Map.of("playerId", who.getValue().getKey(), "nickname", friendName));
                    events.publishEvent(new IslandNotice(to, cheer));
                }
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("friend", Map.of("playerId", them, "nickname", theirName));
            out.put("bond", bondView);
            out.put("bouquets", left);
            return out;
        });
    }

    // --- 메시지 ---------------------------------------------------------------

    /** 대화 (오래된 → 최근, 30개씩). before 를 주면 그보다 앞의 것. 받은 메시지는 읽음으로 바꿈 */
    @Transactional
    public Map<String, Object> messages(UUID me, UUID them, Long before) {
        requireFriends(me, them);
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT id, sender_id, body, created_at FROM direct_messages
            WHERE LEAST(sender_id, recipient_id) = LEAST(:a, :b) AND GREATEST(sender_id, recipient_id) = GREATEST(:a, :b)
              AND (CAST(:before AS BIGINT) IS NULL OR id < :before)
            ORDER BY id DESC LIMIT :limit
            """).param("a", me).param("b", them).param("before", before).param("limit", PAGE + 1)
                .query((rs, i) -> message(rs.getLong("id"), me.equals(rs.getObject("sender_id", UUID.class)), rs.getString("body"), rs.getTimestamp("created_at"))).list());
        boolean more = items.size() > PAGE;
        if (more) items = new ArrayList<>(items.subList(0, PAGE));
        Collections.reverse(items);
        db.sql("UPDATE direct_messages SET read_at = now() WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL").params(them, me).update();
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("friend", Map.of("playerId", them, "nickname", nickname(them), "online", island.onlineMembers().contains(them)));
        r.put("items", items);
        r.put("more", more);
        return r;
    }

    /** 메시지 보내기 → 보낸 메시지 { id, mine, text, at } */
    @Transactional
    public Map<String, Object> send(UUID me, UUID them, String text) {
        String body = text == null ? "" : text.strip();
        if (body.isEmpty()) throw new ApiProblem(400, "INVALID_REQUEST", "보낼 말을 적어 주세요.");
        if (body.codePointCount(0, body.length()) > MESSAGE_MAX) throw new ApiProblem(400, "MESSAGE_TOO_LONG", "메시지는 " + MESSAGE_MAX + "자까지 보낼 수 있어요.");
        requireFriends(me, them);
        long now = System.currentTimeMillis();
        Long prev = lastSend.put(me, now);
        if (prev != null && now - prev < SEND_GAP_MS) throw new ApiProblem(429, "RATE_LIMITED", "조금 천천히 보내 주세요.");
        var row = db.sql("INSERT INTO direct_messages (sender_id, recipient_id, body) VALUES (?, ?, ?) RETURNING id, created_at")
                .params(me, them, body).query((rs, i) -> message(rs.getLong("id"), true, body, rs.getTimestamp("created_at"))).single();
        Map<String, Object> incoming = new LinkedHashMap<>(row);
        incoming.put("mine", false);
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "dm");
        msg.put("from", Map.of("playerId", me, "nickname", nickname(me)));
        msg.put("msg", incoming);
        events.publishEvent(new IslandNotice(them, msg));
        return row;
    }

    // --- 도우미 ---------------------------------------------------------------

    private record Pair(UUID requester, String status) {}

    private Pair pair(UUID a, UUID b) {
        return db.sql("""
            SELECT requester_id, status FROM friendships
            WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
            FOR UPDATE
            """).param("a", a).param("b", b).query((rs, i) -> new Pair(rs.getObject("requester_id", UUID.class), rs.getString("status"))).optional().orElse(null);
    }

    private void requireFriends(UUID me, UUID them) {
        var p = me.equals(them) ? null : pair(me, them);
        if (p == null || !"ACCEPTED".equals(p.status())) throw new ApiProblem(403, "NOT_FRIENDS", "친구끼리만 메시지를 주고받을 수 있어요.");
    }

    private String nickname(UUID player) {
        return db.sql("SELECT nickname FROM players WHERE id = ?").param(player).query(String.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "PLAYER_NOT_FOUND", "주민을 찾지 못했어요."));
    }

    private void tell(UUID to, String kind, UUID from, String fromName) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "friend");
        msg.put("kind", kind);
        msg.put("from", Map.of("playerId", from, "nickname", fromName));
        events.publishEvent(new IslandNotice(to, msg));
    }

    private static Map<String, Object> message(long id, boolean mine, String text, Timestamp at) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("mine", mine);
        m.put("text", text);
        m.put("at", at.toInstant());
        return m;
    }
}
