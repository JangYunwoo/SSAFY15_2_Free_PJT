package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.island.TextFilter;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 📮 단독주택 방명록 (V20261029064456 home_guestbook): 남의 배치형 단독주택 앞 우체통에 방명록을 넣는다.
 *
 * <ul>
 *   <li>쓰기: 집 가까이(nearRadius) 섬 위에 있어야 하고, 내 집에는 못 쓴다. 한 집에 24시간 동안 {@value #PER_HOME_DAY}통까지.
 *       욕설은 섬 채팅과 같은 사전으로 가린다.</li>
 *   <li>알리기: 받은 사람이 섬에 있으면 커밋 뒤 바로 메일 ({@link HomeGuestbookMail}), 없으면 다음에 섬에 들어올 때 {@link #deliver} 로 메일.
 *       mailed_at 으로 한 통에 메일 한 번만 (dedupeKey 도 같이).</li>
 *   <li>읽기: 집주인은 우체통에서 받은 방명록 전부, 손님은 그 집에 내가 넣은 방명록만.</li>
 * </ul>
 */
@Service
public class HomeGuestbookService {
    static final int MAX_LENGTH = 200;
    static final int PER_HOME_DAY = 3;
    static final int PAGE = 30;

    /** 방명록이 들어감 (커밋 뒤 받은 사람이 섬에 있으면 바로 메일) */
    public record Posted(UUID owner) {}

    private final JdbcClient db;
    private final MailService mail;
    private final HomeSiteRules rules;
    private final IslandPositions positions;
    private final ApplicationEventPublisher events;

    public HomeGuestbookService(JdbcClient db, MailService mail, HomeSiteRules rules, IslandPositions positions, ApplicationEventPublisher events) {
        this.db = db; this.mail = mail; this.rules = rules; this.positions = positions; this.events = events;
    }

    private record Home(UUID owner, String ownerName, double x, double z) {}

    /** 지금 섬에 서 있는 배치형 단독주택 (없거나 팔리면 404) */
    private Home home(UUID propertyId) {
        return db.sql("""
            SELECT oa.owner_player_id, pl.nickname, hp.x, hp.z FROM home_placements hp
            JOIN property_instances pi ON pi.owned_asset_id = hp.property_asset_id AND pi.released_at IS NULL
            JOIN owned_assets oa ON oa.id = hp.property_asset_id AND oa.lifecycle_status = 'ACTIVE'
            JOIN players pl ON pl.id = oa.owner_player_id
            WHERE hp.property_asset_id = ?
            """).param(propertyId).query((rs, i) -> new Home(rs.getObject(1, UUID.class), rs.getString(2), rs.getDouble(3), rs.getDouble(4)))
                .optional().orElseThrow(() -> new ApiProblem(404, "HOME_NOT_FOUND", "집을 찾을 수 없어요."));
    }

    /** 우체통 열기: 집주인이면 받은 방명록, 손님이면 이 집에 내가 넣은 방명록 + 오늘 더 쓸 수 있는 수 */
    @Transactional(readOnly = true)
    public Map<String, Object> view(UUID me, UUID propertyId, Long before) {
        Home h = home(propertyId);
        boolean mine = h.owner.equals(me);
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("propertyId", propertyId);
        r.put("ownerName", h.ownerName);
        r.put("mine", mine);
        if (mine) {
            List<Map<String, Object>> items = new ArrayList<>(db.sql("""
                SELECT id, author_name, body, created_at FROM home_guestbook
                WHERE owner_player_id = :me AND property_asset_id = :home AND (CAST(:before AS BIGINT) IS NULL OR id < :before)
                ORDER BY id DESC LIMIT :limit
                """).param("me", me).param("home", propertyId).param("before", before).param("limit", PAGE + 1)
                    .query((rs, i) -> item(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant())).list());
            boolean more = items.size() > PAGE;
            r.put("items", more ? items.subList(0, PAGE) : items);
            r.put("more", more);
        } else {
            r.put("items", db.sql("""
                SELECT id, author_name, body, created_at FROM home_guestbook
                WHERE author_player_id = ? AND property_asset_id = ? ORDER BY id DESC LIMIT 10
                """).params(me, propertyId).query((rs, i) -> item(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant())).list());
            r.put("more", false);
            r.put("remaining", Math.max(0, PER_HOME_DAY - sentToday(me, propertyId)));
        }
        r.put("maxLength", MAX_LENGTH);
        return r;
    }

    /** 방명록 넣기 → { item, remaining } */
    @Transactional
    public Map<String, Object> post(UUID me, UUID propertyId, String text) {
        String name = db.sql("SELECT nickname FROM players WHERE id = ? FOR UPDATE").param(me).query(String.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        String body = text == null ? "" : text.strip();
        if (body.isEmpty()) throw new ApiProblem(400, "GUESTBOOK_EMPTY", "방명록에 쓸 말을 적어 주세요.");
        if (body.codePointCount(0, body.length()) > MAX_LENGTH)
            throw new ApiProblem(400, "GUESTBOOK_TOO_LONG", "방명록은 " + MAX_LENGTH + "자까지 쓸 수 있어요.", Map.of("maxLength", MAX_LENGTH));
        Home h = home(propertyId);
        if (h.owner.equals(me)) throw new ApiProblem(409, "GUESTBOOK_OWN_HOME", "내 집 우체통에는 방명록을 넣을 수 없어요.");
        double[] at = positions.outdoorPositionOf(me);
        if (at == null) throw new ApiProblem(409, "NOT_ON_ISLAND", "집 앞 우체통에서 방명록을 넣을 수 있어요.");
        if (Math.hypot(at[0] - h.x, at[1] - h.z) > rules.nearRadius)
            throw new ApiProblem(409, "GUESTBOOK_TOO_FAR", "집 앞 우체통 가까이 가 주세요.");
        int sent = sentToday(me, propertyId);
        if (sent >= PER_HOME_DAY)
            throw new ApiProblem(429, "GUESTBOOK_LIMIT", "한 집에는 하루에 " + PER_HOME_DAY + "통까지 넣을 수 있어요.", Map.of("perDay", PER_HOME_DAY));
        String clean = TextFilter.censor(body);
        var row = db.sql("""
            INSERT INTO home_guestbook (property_asset_id, owner_player_id, author_player_id, author_name, body)
            VALUES (?, ?, ?, ?, ?) RETURNING id, created_at
            """).params(propertyId, h.owner, me, name, clean)
                .query((rs, i) -> item(rs.getLong(1), name, clean, rs.getTimestamp(2).toInstant())).single();
        events.publishEvent(new Posted(h.owner));
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("item", row);
        r.put("remaining", Math.max(0, PER_HOME_DAY - sent - 1));
        return r;
    }

    /**
     * 받은 사람에게 아직 알리지 않은 방명록을 메일로 보낸다 (한 통에 메일 한 통). 보낸 수.
     * 커밋 뒤 이벤트 · 섬 입장 스레드에서 부르므로 늘 새 트랜잭션. 두 곳에서 동시에 불러도 SKIP LOCKED 로 한 번만 간다.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public int deliver(UUID owner) {
        return deliverPending(owner);
    }

    /** {@link #deliver} 의 본문 — 부른 쪽 트랜잭션 안에서 (테스트) */
    int deliverPending(UUID owner) {
        record Pending(long id, UUID home, String author, String body) {}
        List<Pending> pending = new ArrayList<>(db.sql("""
            UPDATE home_guestbook SET mailed_at = now()
            WHERE id IN (SELECT id FROM home_guestbook WHERE owner_player_id = ? AND mailed_at IS NULL ORDER BY id FOR UPDATE SKIP LOCKED)
            RETURNING id, property_asset_id, author_name, body
            """).param(owner).query((rs, i) -> new Pending(rs.getLong(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4))).list());
        pending.sort(Comparator.comparingLong(Pending::id));
        for (Pending p : pending) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("guestbookId", p.id);
            data.put("propertyId", p.home.toString());
            data.put("authorName", p.author);
            mail.send(owner, MailService.Kind.GUESTBOOK, p.author + "님이 방명록을 남겼어요", p.body, data, "guestbook:" + p.id);
        }
        return pending.size();
    }

    private int sentToday(UUID me, UUID propertyId) {
        return db.sql("""
            SELECT count(*) FROM home_guestbook WHERE author_player_id = ? AND property_asset_id = ? AND created_at > now() - interval '24 hours'
            """).params(me, propertyId).query(Integer.class).single();
    }

    private static Map<String, Object> item(long id, String author, String body, java.time.Instant at) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("authorName", author);
        m.put("body", body);
        m.put("at", at);
        return m;
    }
}
