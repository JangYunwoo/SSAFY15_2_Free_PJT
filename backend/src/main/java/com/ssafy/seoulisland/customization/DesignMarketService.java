package com.ssafy.seoulisland.customization;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.CustomizationStore.Preset;
import com.ssafy.seoulisland.customization.IdempotentOperations.Reply;
import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.json.JsonMapper;

/**
 * 12단계: 차량 디자인 사용권 거래 (docs/designs/vehicle-ecosystem-progress.md §12).
 *
 * <p>차 소유권 거래(market/VehicleMarketService)와 따로다. 파는 것은 바꿀 수 없는 저장 기록 하나의 영구 사용권이고,
 * 판 사람은 디자인을 그대로 가지며 여러 사람에게 팔 수 있다. 산 사람은 판매가 멈춰도 사용권을 가진다.
 * 성능(차종 · 등급)은 팔지 않는다 — 산 디자인은 색 · 마감 · 스티커뿐이고, 맞는 차종은 사기 전에 보인다.
 *
 * <p>가격 · 수수료 · 소유는 서버가 정한다. 구매는 구매자 · 판매자 players 행을 UUID 순으로 잠그고
 * (차 거래소와 같은 순서) 한 트랜잭션에서 사용권 · 구매자 차감 · 판매자 입금을 함께 남긴다.
 * 같은 사람이 같은 기록을 두 번 사는 것은 사용권 유일 인덱스가 마지막으로 막는다.
 */
@Service
public class DesignMarketService {

    private static final Logger log = LoggerFactory.getLogger(DesignMarketService.class);
    static final String OP_LIST = "DESIGN_LISTING_CREATE";
    static final String OP_BUY = "DESIGN_LICENSE_BUY";
    static final long MAX_PRICE = 1_000_000;
    private static final int PAGE = 50;

    public record ListRequest(UUID customizationId, Long price, String name) {
    }

    private final JdbcClient db;
    private final CustomizationStore store;
    private final IdempotentOperations operations;
    private final JsonMapper json;
    private final int feeBps;

    public DesignMarketService(JdbcClient db, CustomizationStore store, IdempotentOperations operations, JsonMapper json,
            @Value("${app.market.fee-bps:500}") int feeBps) {
        if (feeBps < 0 || feeBps > 10000) {
            throw new IllegalArgumentException("market fee-bps must be 0..10000");
        }
        this.db = db;
        this.store = store;
        this.operations = operations;
        this.json = json;
        this.feeBps = feeBps;
    }

    // --- 판매 글 ---------------------------------------------------------------

    /** 지금 파는 디자인 (최근 등록 순). 내 글 · 이미 산 글 표시. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> listings(UUID playerId) {
        return db.sql(LISTING_SELECT + " WHERE l.status = 'ACTIVE' ORDER BY l.created_at DESC, l.id DESC LIMIT ?")
                .params(playerId, PAGE).query(new ColumnMapRowMapper()).list().stream()
                .map(r -> listingView(r, playerId)).toList();
    }

    /** 내 preset 의 지금 버전을 판다. 산 디자인 · 그 복사본 · 직접 올린 스티커가 있는 디자인은 팔 수 없다. */
    @Transactional
    public Result list(UUID playerId, String idempotencyKey, ListRequest request) {
        if (request == null || request.customizationId() == null || request.price() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "customizationId 와 price 를 입력해 주세요.");
        }
        if (request.price() < 1 || request.price() > MAX_PRICE) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "가격은 1~" + MAX_PRICE + "벨입니다.", "field", "price");
        }
        String fingerprint = request.customizationId() + "|" + request.price() + "|" + (request.name() == null ? "\u0000" : request.name());
        return operations.execute(playerId, OP_LIST, idempotencyKey, fingerprint, operationId -> {
            Preset preset = store.requirePreset(playerId, request.customizationId());
            db.sql("SELECT id FROM vehicle_customizations WHERE id = ? FOR UPDATE").param(preset.id()).query(UUID.class).single();
            var row = db.sql("SELECT license_id, compatible_body_classes FROM vehicle_customizations WHERE id = ?")
                    .param(preset.id()).query(new ColumnMapRowMapper()).single();
            if (row.get("license_id") != null) {
                throw notSellable("산 디자인은 다시 팔 수 없어요.");
            }
            if (!CustomizationStore.uploadRefs(preset.data()).isEmpty()) {
                throw notSellable("직접 올린 스티커가 있는 디자인은 아직 팔 수 없어요. 기본 스티커만 쓴 디자인을 팔 수 있어요.");
            }
            store.recordSnapshot(preset.id()); // 11단계 전에 만든 preset 도 지금 버전 기록을 남긴다 (있으면 그대로)
            var snapshot = db.sql("SELECT id, data_sha256, name FROM vehicle_customization_snapshots WHERE customization_id = ? AND version = ?")
                    .params(preset.id(), preset.version()).query(new ColumnMapRowMapper()).single();
            boolean bought = db.sql("""
                    SELECT EXISTS (SELECT 1 FROM design_licenses l JOIN vehicle_customization_snapshots s ON s.id = l.snapshot_id
                                    WHERE l.buyer_player_id = ? AND s.data_sha256 = ?)
                    """).params(playerId, snapshot.get("data_sha256")).query(Boolean.class).single();
            if (bought) {
                throw notSellable("산 디자인과 똑같은 디자인은 팔 수 없어요.");
            }
            UUID snapshotId = (UUID) snapshot.get("id");
            if (db.sql("SELECT EXISTS (SELECT 1 FROM design_listings WHERE snapshot_id = ? AND status = 'ACTIVE')")
                    .param(snapshotId).query(Boolean.class).single()) {
                throw ApiV1Exception.of(ErrorCode.DESIGN_ALREADY_LISTED, "이 디자인은 이미 팔고 있어요.");
            }
            String name = request.name() == null || request.name().isBlank() ? (String) snapshot.get("name") : requireName(request.name());
            String compatible = (String) row.get("compatible_body_classes");
            UUID id = UUID.randomUUID();
            db.sql("""
                    INSERT INTO design_listings (id, snapshot_id, seller_player_id, name, price, compatible_body_classes)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """).params(id, snapshotId, playerId, name, request.price(), compatible == null ? "" : compatible).update();
            log.info("design_listing_created listingId={} snapshotId={} seller={} price={}", id, snapshotId, playerId, request.price());
            return new Reply(201, listing(id, playerId));
        });
    }

    /** 판매 멈춤 (판 사람만). 이미 산 사람의 사용권은 그대로다. 이미 멈췄으면 그대로 돌려준다. */
    @Transactional
    public Map<String, Object> stop(UUID playerId, UUID listingId) {
        UUID seller = db.sql("SELECT seller_player_id FROM design_listings WHERE id = ? FOR UPDATE").param(listingId)
                .query(UUID.class).optional().orElseThrow(ApiV1Exception::notFound);
        if (!seller.equals(playerId)) {
            throw ApiV1Exception.of(ErrorCode.NOT_OWNER, "내 판매 글만 멈출 수 있어요.");
        }
        db.sql("UPDATE design_listings SET status = 'STOPPED', stopped_at = now() WHERE id = ? AND status = 'ACTIVE'")
                .param(listingId).update();
        return listing(listingId, playerId);
    }

    // --- 구매 -----------------------------------------------------------------

    @Transactional
    public Result purchase(UUID playerId, UUID listingId, String idempotencyKey) {
        IdempotentOperations.requireKey(idempotencyKey);
        UUID seller = db.sql("SELECT seller_player_id FROM design_listings WHERE id = ?").param(listingId)
                .query(UUID.class).optional().orElseThrow(ApiV1Exception::notFound);
        // 구매자 · 판매자를 UUID 순으로 잠근다 (차 거래소와 같은 순서라 서로 사도 교착하지 않는다)
        db.sql("SELECT id FROM players WHERE id IN (?, ?) ORDER BY id FOR UPDATE").params(playerId, seller).query(UUID.class).list();
        return operations.execute(playerId, OP_BUY, idempotencyKey, listingId.toString(), operationId -> {
            var l = db.sql("SELECT snapshot_id, price, status FROM design_listings WHERE id = ? FOR UPDATE").param(listingId)
                    .query(new ColumnMapRowMapper()).single();
            if (playerId.equals(seller)) {
                throw ApiV1Exception.of(ErrorCode.SELF_PURCHASE_NOT_ALLOWED, "내 디자인은 살 수 없어요.");
            }
            if (!"ACTIVE".equals(l.get("status"))) {
                throw ApiV1Exception.of(ErrorCode.DESIGN_NOT_FOR_SALE, "지금은 팔지 않는 디자인이에요.");
            }
            UUID snapshotId = (UUID) l.get("snapshot_id");
            if (db.sql("SELECT EXISTS (SELECT 1 FROM design_licenses WHERE snapshot_id = ? AND buyer_player_id = ?)")
                    .params(snapshotId, playerId).query(Boolean.class).single()) {
                throw ApiV1Exception.of(ErrorCode.DESIGN_ALREADY_LICENSED, "이미 산 디자인이에요. 내 디자인에서 바로 쓸 수 있어요.");
            }
            long price = ((Number) l.get("price")).longValue();
            long fee = price * feeBps / 10000;
            long earnings = price - fee;
            long balance = balance(playerId);
            if (balance < price) {
                throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN, "디자인을 살 코인이 부족해요.",
                        "price", price, "coinBalance", balance);
            }
            long sellerBalance = balance(seller);
            if (sellerBalance > Long.MAX_VALUE - earnings) {
                throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "판매자 지갑의 잔액 한도를 넘어요.");
            }
            UUID license = UUID.randomUUID();
            db.sql("""
                    INSERT INTO design_licenses (id, listing_id, snapshot_id, buyer_player_id, seller_player_id, price,
                        seller_earnings, platform_fee, business_operation_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(license, listingId, snapshotId, playerId, seller, price, earnings, fee, operationId).update();
            moveCoins(playerId, -price, balance - price, "DESIGN_LICENSE_BUY", "BUYER_DEBIT", license, operationId);
            if (earnings > 0) {
                moveCoins(seller, earnings, sellerBalance + earnings, "DESIGN_LICENSE_SELL", "CREATOR_CREDIT", license, operationId);
            }
            log.info("design_license_sold licenseId={} listingId={} seller={} buyer={} price={} fee={}",
                    license, listingId, seller, playerId, price, fee);
            Map<String, Object> body = licenseView(licenseRow(license, playerId));
            body.put("paidCoins", price);
            body.put("coinBalance", balance - price);
            return new Reply(201, body);
        });
    }

    /** 내가 산 디자인 (판매가 멈춰도 그대로) */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> licenses(UUID playerId) {
        return db.sql(LICENSE_SELECT + " WHERE l.buyer_player_id = ? ORDER BY l.created_at DESC, l.id DESC")
                .param(playerId).query(new ColumnMapRowMapper()).list().stream().map(this::licenseView).toList();
    }

    // --- 도움 ----------------------------------------------------------------

    private static final String LISTING_SELECT = """
            SELECT l.id, l.name, l.price, l.status, l.compatible_body_classes, l.created_at, l.seller_player_id,
                   p.nickname AS seller, s.data_json::text AS data, s.body_class, s.grade_code, s.version,
                   (s.photo_job_id IS NOT NULL) AS photo,
                   EXISTS (SELECT 1 FROM design_licenses d WHERE d.snapshot_id = l.snapshot_id AND d.buyer_player_id = ?) AS licensed
              FROM design_listings l JOIN vehicle_customization_snapshots s ON s.id = l.snapshot_id
              JOIN players p ON p.id = l.seller_player_id
            """;

    private static final String LICENSE_SELECT = """
            SELECT l.id, l.listing_id, l.price, l.created_at, d.name, d.compatible_body_classes, d.status AS listing_status,
                   p.nickname AS seller, s.data_json::text AS data, s.body_class, s.grade_code, s.version
              FROM design_licenses l JOIN design_listings d ON d.id = l.listing_id
              JOIN vehicle_customization_snapshots s ON s.id = l.snapshot_id
              JOIN players p ON p.id = l.seller_player_id
            """;

    private Map<String, Object> listing(UUID id, UUID playerId) {
        return listingView(db.sql(LISTING_SELECT + " WHERE l.id = ?").params(playerId, id)
                .query(new ColumnMapRowMapper()).single(), playerId);
    }

    private Map<String, Object> licenseRow(UUID id, UUID playerId) {
        return db.sql(LICENSE_SELECT + " WHERE l.id = ? AND l.buyer_player_id = ?").params(id, playerId)
                .query(new ColumnMapRowMapper()).single();
    }

    private Map<String, Object> listingView(Map<String, Object> r, UUID playerId) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("listingId", r.get("id"));
        v.put("name", r.get("name"));
        v.put("price", r.get("price"));
        v.put("status", r.get("status"));
        v.put("seller", r.get("seller"));
        v.put("mine", playerId.equals(r.get("seller_player_id")));
        v.put("licensed", r.get("licensed"));
        v.put("compatibleBodyClasses", classes(r.get("compatible_body_classes")));
        v.put("savedOn", Map.of("bodyClass", r.get("body_class"), "gradeCode", r.get("grade_code"), "version", r.get("version")));
        v.put("photo", r.get("photo"));
        v.put("data", json.readTree((String) r.get("data")));
        v.put("createdAt", String.valueOf(r.get("created_at")));
        return v;
    }

    private Map<String, Object> licenseView(Map<String, Object> r) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("licenseId", r.get("id"));
        v.put("listingId", r.get("listing_id"));
        v.put("name", r.get("name"));
        v.put("price", r.get("price"));
        v.put("seller", r.get("seller"));
        v.put("onSale", "ACTIVE".equals(r.get("listing_status")));
        v.put("compatibleBodyClasses", classes(r.get("compatible_body_classes")));
        v.put("savedOn", Map.of("bodyClass", r.get("body_class"), "gradeCode", r.get("grade_code"), "version", r.get("version")));
        v.put("data", json.readTree((String) r.get("data")));
        v.put("createdAt", String.valueOf(r.get("created_at")));
        return v;
    }

    private static List<String> classes(Object column) {
        return column == null || column.toString().isBlank() ? List.of() : Arrays.asList(column.toString().split(","));
    }

    private long balance(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
    }

    private void moveCoins(UUID player, long delta, long balance, String reason, String leg, UUID license, UUID operationId) {
        db.sql("UPDATE players SET coin_balance = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                .params(balance, player).update();
        db.sql("""
                INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """).params(UUID.randomUUID(), player, delta, balance, reason, license, operationId, leg).update();
    }

    private static String requireName(String raw) {
        String name = raw.strip();
        int length = name.codePointCount(0, name.length());
        if (length < 1 || length > 40) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "이름은 1~40자입니다.", "field", "name");
        }
        return name;
    }

    private static ApiV1Exception notSellable(String message) {
        return ApiV1Exception.of(ErrorCode.DESIGN_NOT_SELLABLE, message);
    }
}
