package com.ssafy.seoulisland.property;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 지역(district)별 부동산 시장 요약 (11번 4-b · D7). 읽기 전용, 고정 쿼리 1개, 서버 전체 공용 캐시 60초.
 *
 * <ul>
 *   <li>매물 수 · 남은 수 · 최저/최고가: 매물 목록({@code GET /properties})에 나오는 필지만 센다
 *       (판매 중지 · 상점 · 농지 · 텃밭 · 배치형 단독주택 필지 제외). 남은 수 = 판매 중이고 지금 아무도 안 가진 필지.</li>
 *   <li>최근 7일 거래 수: 그 지역 필지의 분양(CREATE) · 시스템 매입(SALE) 이전 기록 수 ({@code asset_transfers}).</li>
 * </ul>
 * 지역별 가격 배율은 없다 — 필지별 {@code base_price} 가 정본이다. 요청 값(쿼리 파라미터 등)은 받지 않는다.
 */
@Service
public class PropertyMarketSummary {
    static final Duration TTL = Duration.ofSeconds(60);
    static final int TRADE_DAYS = 7;

    private static final String LISTED = """
        pp.sale_status <> 'DISABLED' AND pp.property_class NOT IN ('SHOP','FARMLAND')
        AND pp.parcel_code NOT LIKE 'FARMISLAND-F%' AND pp.parcel_code NOT LIKE 'FARMTOWER-%' AND pp.parcel_code NOT LIKE 'HOMESITE-%'
        """;

    private static final String SQL = """
        WITH listed AS (
            SELECT pp.district, count(*) AS parcels,
                   count(*) FILTER (WHERE pp.sale_status = 'AVAILABLE' AND pi.owned_asset_id IS NULL) AS remaining,
                   min(pp.base_price) AS min_price, max(pp.base_price) AS max_price
            FROM property_parcels pp
            LEFT JOIN property_instances pi ON pi.parcel_id = pp.id AND pi.released_at IS NULL
            WHERE {listed}
            GROUP BY pp.district
        ), trades AS (
            SELECT pp.district, count(*) AS trades
            FROM asset_transfers t
            JOIN property_instances pi ON pi.owned_asset_id = t.asset_id
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            WHERE t.transfer_type IN ('CREATE','SALE') AND t.created_at >= now() - make_interval(days => {days})
            GROUP BY pp.district
        )
        SELECT COALESCE(l.district, t.district) AS district, COALESCE(l.parcels, 0) AS parcels, COALESCE(l.remaining, 0) AS remaining,
               l.min_price, l.max_price, COALESCE(t.trades, 0) AS trades, now() AS as_of
        FROM listed l FULL OUTER JOIN trades t ON t.district = l.district
        ORDER BY 1
        """.replace("{listed}", LISTED).replace("{days}", Integer.toString(TRADE_DAYS));

    private record Cached(Map<String, Object> body, long loadedNanos) {}

    private final JdbcClient db;
    private volatile Cached cached;

    public PropertyMarketSummary(JdbcClient db) {
        this.db = db;
    }

    /** 요약 (60초 안에 다시 부르면 저장해 둔 응답). */
    public Map<String, Object> summary() {
        Cached c = cached;
        long now = System.nanoTime();
        if (c != null && now - c.loadedNanos < TTL.toNanos()) return c.body;
        synchronized (this) {
            c = cached;
            if (c != null && System.nanoTime() - c.loadedNanos < TTL.toNanos()) return c.body;
            Map<String, Object> body = load();
            cached = new Cached(body, System.nanoTime());
            return body;
        }
    }

    /** 캐시 비우기 (테스트용). */
    void evict() { cached = null; }

    private Map<String, Object> load() {
        Instant[] asOf = {null};
        List<Map<String, Object>> districts = db.sql(SQL).query((rs, i) -> {
            if (asOf[0] == null) asOf[0] = rs.getObject("as_of", java.time.OffsetDateTime.class).toInstant();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("district", rs.getString("district"));
            m.put("parcels", rs.getLong("parcels"));
            m.put("remaining", rs.getLong("remaining"));
            m.put("minPrice", rs.getObject("min_price") == null ? null : rs.getLong("min_price"));
            m.put("maxPrice", rs.getObject("max_price") == null ? null : rs.getLong("max_price"));
            m.put("recentTrades", rs.getLong("trades"));
            return m;
        }).list();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("asOf", (asOf[0] != null ? asOf[0] : Instant.now()).toString());
        body.put("tradeWindowDays", TRADE_DAYS);
        body.put("cacheSeconds", TTL.toSeconds());
        body.put("districts", List.copyOf(districts));
        return java.util.Collections.unmodifiableMap(body);
    }
}
