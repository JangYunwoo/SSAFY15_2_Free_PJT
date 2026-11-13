package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 집 수족관: 가방 물고기(OWNED ↔ AQUARIUM) 또는 판매 기록(SOLD 유지)을 전시한다.
 *
 * <p>지킬 것
 * <ul>
 *   <li>내 가방 물고기와 판매한 포획 기록을 전시한다. 판매 기록은 SOLD 상태를 유지해 재판매하거나 가방으로 되돌릴 수 없다.</li>
 *   <li>넣기 · 꺼내기는 조건부 한 줄 UPDATE — 두 번 눌러도 한 번만 바뀌고, 이미 그 상태면 그대로 성공 (복제 · 분실 없음).</li>
 *   <li>Idempotency-Key 가 같으면 같은 응답. 집 행을 잠가 배치 저장과 엇갈리지 않게 한다.</li>
 *   <li>넣기는 집 주인만 (남의 집 404). 보기는 방문할 수 있는 사람 누구나. 꺼내기는 물고기 주인이면 (집을 잃어도 되찾게).</li>
 * </ul>
 */
@Service
public class AquariumService {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyService property;

    public AquariumService(JdbcClient db, BusinessOperations operations, PropertyService property) {
        this.db = db;
        this.operations = operations;
        this.property = property;
    }

    public record PutRequest(UUID catchId) {}

    /** 응답 + 이미 그 상태였는지 (관리자 "중복 요청" 기록용) */
    public record Outcome(int status, Object body, boolean duplicate) {}

    /** 수족관 보기: 수용량 · 놓인 수족관 · 물고기 (방문자도 볼 수 있음, 고치기는 주인만) */
    @Transactional(readOnly = true)
    public Map<String, Object> view(UUID account, UUID spaceId) {
        UUID player = player(account, false);
        PropertyService.SpaceAccess access = property.spaceAccess(player, spaceId, false);
        return body(access);
    }

    @Transactional
    public Outcome put(UUID account, UUID spaceId, String key, PutRequest req) {
        UUID player = player(account, true);
        boolean replay = replayed(player, "AQUARIUM_PUT", key);
        UUID fishId = req == null ? null : req.catchId();
        boolean[] already = {false};
        var result = operations.execute(player, "AQUARIUM_PUT", key, spaceId + ":" + fishId, 200, op -> {
            if (fishId == null) throw new ApiProblem(400, "AQUARIUM_FISH_REQUIRED", "넣을 물고기를 골라 주세요.");
            PropertyService.SpaceAccess access = property.spaceAccess(player, spaceId, true);
            String status = fishStatus(player, fishId);
            if (("AQUARIUM".equals(status) || "SOLD".equals(status)) && spaceId.equals(fishSpace(fishId))) {
                already[0] = true; // 이미 이 수족관에 있음 → 그대로
                return body(access);
            }
            List<String> tanks = placedAquariums(spaceId);
            if (tanks.isEmpty()) throw new ApiProblem(409, "AQUARIUM_NONE", "집에 수족관을 먼저 놓아 주세요.");
            Double length = displayFishLength(player, fishId);
            if (length == null) throw new ApiProblem(409, "FISH_NOT_IN_BAG", "내 가방 물고기 또는 직접 잡아 판매한 기록만 전시할 수 있어요.");
            if (length > AquariumRules.maxCm(tanks)) {
                String need = AquariumRules.smallestTankFor(length);
                throw new ApiProblem(409, "AQUARIUM_TOO_SMALL",
                        Math.round(length) + "cm 물고기는 " + TANK_NAME.get(need) + "에 넣을 수 있어요.", Map.of("lengthCm", length, "needs", need));
            }
            List<AquariumRules.Fish> fish = new ArrayList<>(fishSizes(spaceId));
            fish.add(new AquariumRules.Fish(fishId.toString(), length));
            if (AquariumRules.pack(tanks, fish).isEmpty())
                throw new ApiProblem(409, "AQUARIUM_FULL", "수족관에 자리가 없어요. 더 큰 수족관을 놓거나 물고기를 꺼내 주세요.",
                        Map.of("capacity", AquariumRules.capacity(tanks), "used", AquariumRules.usedSlots(fish) - AquariumRules.slots(length),
                                "slots", AquariumRules.slots(length)));
            int moved = db.sql("""
                UPDATE sea_fish_catches SET status = CASE WHEN status = 'SOLD' THEN 'SOLD' ELSE 'AQUARIUM' END, aquarium_space_id = ?, aquarium_at = now()
                WHERE id = ? AND player_id = ? AND status IN ('OWNED','SOLD') AND aquarium_space_id IS NULL
                """).params(spaceId, fishId, player).update();
            if (moved == 0) throw new ApiProblem(409, "FISH_NOT_IN_BAG", "내 가방 물고기 또는 직접 잡아 판매한 기록만 전시할 수 있어요.");
            return body(access);
        });
        return new Outcome(result.status(), result.body(), replay || already[0]);
    }

    /** 꺼내기: 가방 물고기는 가방으로, 판매 기록은 전시 위치만 해제한다. 반복 요청은 그대로 성공 */
    @Transactional
    public Outcome take(UUID account, UUID spaceId, UUID fishId, String key) {
        UUID player = player(account, true);
        boolean replay = replayed(player, "AQUARIUM_TAKE", key);
        boolean[] already = {false};
        var result = operations.execute(player, "AQUARIUM_TAKE", key, spaceId + ":" + fishId, 200, op -> {
            lockSpaceIfReadable(player, spaceId);
            int moved = db.sql("""
                UPDATE sea_fish_catches SET status = CASE WHEN status = 'SOLD' THEN 'SOLD' ELSE 'OWNED' END, aquarium_space_id = NULL, aquarium_at = NULL
                WHERE id = ? AND player_id = ? AND status IN ('AQUARIUM','SOLD') AND aquarium_space_id = ?
                """).params(fishId, player, spaceId).update();
            if (moved == 0) {
                if (("OWNED".equals(fishStatus(player, fishId)) || "SOLD".equals(fishStatus(player, fishId))) && fishSpace(fishId) == null) already[0] = true;
                else throw new ApiProblem(404, "FISH_NOT_IN_AQUARIUM", "수족관에서 그 물고기를 찾을 수 없어요.");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("catchId", fishId);
            List<Map<String, Object>> left = fishInSpace(spaceId);
            out.put("fish", left);
            out.put("capacity", capacity(spaceId));
            out.put("used", left.stream().mapToInt(m -> (Integer) m.get("slots")).sum());
            return out;
        });
        return new Outcome(result.status(), result.body(), replay || already[0]);
    }

    /** 판매 기록은 판매 상태 그대로 전시한다. 가방/판매 API에는 포함하지 않는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> records(UUID account, UUID spaceId) {
        UUID player = player(account, false);
        if (!property.spaceAccess(player, spaceId, false).canEdit())
            throw new ApiProblem(404, "SPACE_NOT_FOUND", "내 집에서만 기록을 선택할 수 있어요.");
        var items = db.sql("""
            SELECT f.id, f.species_code, s.name, f.length_cm, s.color, s.shape, f.grade
            FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
            WHERE f.player_id=? AND f.status='SOLD' AND f.aquarium_space_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM sea_fish_catches b WHERE b.player_id=f.player_id
                AND b.species_code=f.species_code AND b.status='SOLD' AND b.aquarium_space_id IS NULL
                AND (b.length_cm>f.length_cm OR (b.length_cm=f.length_cm AND b.id>f.id)))
            ORDER BY f.species_code
            """).param(player).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getObject("id", UUID.class)); m.put("speciesCode", rs.getString("species_code"));
                m.put("name", rs.getString("name")); m.put("lengthCm", rs.getInt("length_cm"));
                m.put("color", rs.getString("color")); m.put("shape", rs.getString("shape"));
                m.put("grade", rs.getString("grade")); m.put("recordOnly", true);
                return m;
            }).list();
        return Map.of("items", items);
    }

    // ---------- 내부 ----------

    private void lockSpaceIfReadable(UUID player, UUID spaceId) {
        // 꺼내기는 물고기 주인이면 된다 (집을 팔았어도 되찾기). 주인 집이면 잠가서 배치 저장과 순서를 맞춘다
        try {
            property.spaceAccess(player, spaceId, true);
        } catch (ApiProblem ignored) {
            // 남의 · 없어진 집: 잠그지 않고 물고기만 돌려받는다
        }
    }

    private Map<String, Object> body(PropertyService.SpaceAccess access) {
        List<String> tanks = placedAquariums(access.spaceId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("spaceId", access.spaceId());
        out.put("canEdit", access.canEdit());
        List<Map<String, Object>> fish = fishInSpace(access.spaceId());
        out.put("capacity", AquariumRules.capacity(tanks));
        out.put("used", fish.stream().mapToInt(m -> (Integer) m.get("slots")).sum());
        out.put("tanks", tanks.stream().map(id -> {
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("itemId", id);
            t.put("capacity", AquariumRules.capacityOf(id));
            int max = AquariumRules.maxCmOf(id);
            t.put("maxCm", max == Integer.MAX_VALUE ? null : max); // null = 제한 없음
            return t;
        }).toList());
        out.put("fish", fish);
        return out;
    }

    static final Map<String, String> TANK_NAME = Map.of("aquarium_small", "작은 수족관", "aquarium_medium", "중간 수족관", "aquarium_large", "큰 수족관");

    private Double displayFishLength(UUID player, UUID fishId) {
        return db.sql("SELECT length_cm FROM sea_fish_catches WHERE id = ? AND player_id = ? AND status IN ('OWNED','SOLD') AND aquarium_space_id IS NULL").params(fishId, player)
                .query(Double.class).optional().orElse(null);
    }

    private List<AquariumRules.Fish> fishSizes(UUID spaceId) {
        return db.sql("SELECT id, length_cm FROM sea_fish_catches WHERE aquarium_space_id = ? AND status IN ('AQUARIUM','SOLD')").param(spaceId)
                .query((rs, i) -> new AquariumRules.Fish(rs.getString("id"), rs.getDouble("length_cm"))).list();
    }

    private List<String> placedAquariums(UUID spaceId) {
        return db.sql("SELECT item_code FROM placed_assets WHERE space_id = ? ORDER BY sort_order, id").param(spaceId)
                .query(String.class).list().stream().filter(AquariumRules::isAquarium).toList();
    }

    int capacity(UUID spaceId) { return AquariumRules.capacity(placedAquariums(spaceId)); }

    private List<Map<String, Object>> fishInSpace(UUID spaceId) {
        return db.sql("""
            SELECT f.id, f.species_code, s.name, f.length_cm, s.color, s.shape, f.grade, f.size_class, f.aquarium_at, f.status
            FROM sea_fish_catches f JOIN fish_species s ON s.code = f.species_code
            WHERE f.aquarium_space_id = ? AND f.status IN ('AQUARIUM','SOLD') ORDER BY f.aquarium_at, f.id
            """).param(spaceId).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getObject("id", UUID.class));
                m.put("recordOnly", "SOLD".equals(rs.getString("status")));
                m.put("speciesCode", rs.getString("species_code"));
                m.put("name", rs.getString("name"));
                m.put("lengthCm", rs.getBigDecimal("length_cm"));
                m.put("color", rs.getString("color"));
                m.put("shape", rs.getString("shape"));
                m.put("grade", rs.getString("grade"));
                m.put("sizeClass", rs.getString("size_class"));
                m.put("slots", AquariumRules.slots(rs.getDouble("length_cm")));
                return m;
            }).list();
    }

    private String fishStatus(UUID player, UUID fishId) {
        return db.sql("SELECT status FROM sea_fish_catches WHERE id = ? AND player_id = ?").params(fishId, player).query(String.class)
                .optional().orElse(null);
    }

    private UUID fishSpace(UUID fishId) {
        return db.sql("SELECT aquarium_space_id FROM sea_fish_catches WHERE id = ?").param(fishId).query(UUID.class).optional().orElse(null);
    }

    private boolean replayed(UUID player, String type, String key) {
        return key != null && db.sql("SELECT EXISTS(SELECT 1 FROM business_operations WHERE actor_player_id = ? AND operation_type = ? AND idempotency_key = ?)")
                .params(player, type, key).query(Boolean.class).single();
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id = ?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }
}
