package com.ssafy.seoulisland.story;

import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.admin.AdminGuard;

@Service
public class PlaceDiscoveryService {
    private static final double EXPLORATION_CELL_SIZE = 12.0;
    private final JdbcClient db;
    private final IslandPositions positions;
    private final StoryFeatureProperties features;
    private final AdminGuard admins;
    private final StoryProgressionService progression;

    public PlaceDiscoveryService(JdbcClient db, IslandPositions positions, StoryFeatureProperties features, AdminGuard admins, StoryProgressionService progression) {
        this.db = db;
        this.positions = positions;
        this.features = features;
        this.admins = admins;
        this.progression = progression;
    }

    public record Discovery(String placeCode, String displayName, String source) {}
    public record ExploredCell(int cellX, int cellZ) {}
    public record DiscoverySnapshot(boolean restricted, boolean fogEnabled, List<Discovery> places,
            List<ExploredCell> exploredCells) {}

    @Transactional(readOnly = true)
    public DiscoverySnapshot list(UUID playerId) {
        if (!restricted(playerId)) return new DiscoverySnapshot(false, false, List.of(), List.of());
        List<Discovery> places = db.sql("""
                SELECT d.place_code,p.display_name,d.discovery_source
                  FROM player_place_discoveries d JOIN story_discoverable_places p USING(place_code)
                 WHERE d.player_id=? ORDER BY d.discovered_at,d.place_code
                """).param(playerId).query((rs, n) ->
                new Discovery(rs.getString(1), rs.getString(2), rs.getString(3))).list();
        List<ExploredCell> exploredCells = db.sql("""
                SELECT cell_x,cell_z FROM player_map_exploration_cells
                 WHERE player_id=? ORDER BY discovered_at,cell_x,cell_z
                """).param(playerId).query((rs, n) -> new ExploredCell(rs.getInt(1), rs.getInt(2))).list();
        return new DiscoverySnapshot(true, features.mapFog(), places, exploredCells);
    }

    @Transactional
    public ExploredCell exploreCurrentArea(UUID playerId) {
        requireEnabled();
        if (!restricted(playerId)) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "메인 스토리를 시작한 뒤 지도를 밝힐 수 있습니다.");
        }
        double[] at = positions.outdoorPositionOf(playerId);
        if (at == null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "동글서울 밖에서는 지도를 밝힐 수 없습니다.");
        int cellX = cell(at[0]);
        int cellZ = cell(at[1]);
        db.sql("""
                INSERT INTO player_map_exploration_cells(player_id,cell_x,cell_z)
                VALUES (?,?,?) ON CONFLICT(player_id,cell_x,cell_z) DO NOTHING
                """).params(playerId, cellX, cellZ).update();
        return new ExploredCell(cellX, cellZ);
    }

    @Transactional
    public Discovery discoverVisit(UUID playerId, String rawCode) {
        requireEnabled();
        progression.lockProgress(playerId);
        String code = normalize(rawCode);
        Place place = db.sql("SELECT display_name,center_x,center_z,discovery_radius FROM story_discoverable_places WHERE place_code=?")
                .param(code).query((rs, n) -> new Place(rs.getString(1), rs.getDouble(2), rs.getDouble(3), rs.getDouble(4)))
                .optional().orElseThrow(ApiV1Exception::notFound);
        double[] at = positions.outdoorPositionOf(playerId);
        if (at == null || Math.hypot(at[0] - place.x(), at[1] - place.z()) > place.radius()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "해당 장소를 직접 방문해야 발견할 수 있습니다.");
        }
        insert(playerId, code, "VISIT", null);
        progression.discoveredPlace(playerId, code);
        return new Discovery(code, place.name(), "VISIT");
    }

    /** Trusted story/NPC code may reveal a broad destination without teleporting the player. */
    public void revealFromNpc(UUID playerId, String placeCode, String npcCode) {
        if (!features.placeDiscovery() || !restricted(playerId)) return;
        insert(playerId, normalize(placeCode), "NPC_INFO", npcCode);
    }

    public boolean canUseDestination(UUID playerId, String placeCode) {
        if (!restricted(playerId)) return true;
        if (placeCode == null || placeCode.isBlank()) return false;
        return db.sql("SELECT EXISTS(SELECT 1 FROM player_place_discoveries WHERE player_id=? AND place_code=?)")
                .params(playerId, normalize(placeCode)).query(Boolean.class).single();
    }

    public void revealInitial(UUID playerId) {
        if (features.placeDiscovery()) insert(playerId, "gwanghwamun", "STORY", "NEW_ACCOUNT");
    }

    private boolean restricted(UUID playerId) {
        return !admins.isActiveAdminPlayer(playerId) && features.mainStory() && features.placeDiscovery()
                && db.sql("SELECT EXISTS(SELECT 1 FROM main_story_progress WHERE player_id=?)")
                    .param(playerId).query(Boolean.class).single();
    }

    private void insert(UUID playerId, String code, String source, String ref) {
        db.sql("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source,source_ref)
                SELECT ?,place_code,?,? FROM story_discoverable_places WHERE place_code=?
                ON CONFLICT(player_id,place_code) DO UPDATE
                  SET discovery_source=EXCLUDED.discovery_source,source_ref=EXCLUDED.source_ref,discovered_at=now()
                WHERE player_place_discoveries.discovered_at < COALESCE((
                    SELECT started_at FROM main_story_progress
                     WHERE player_id=EXCLUDED.player_id AND status='ACTIVE'
                ), player_place_discoveries.discovered_at)
                """).params(playerId, source, ref, code).update();
    }

    private void requireEnabled() {
        if (!features.mainStory() || !features.placeDiscovery())
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "장소 발견 기능이 비활성화되어 있습니다.");
    }

    private static String normalize(String code) { return code == null ? "" : code.strip().toLowerCase(); }
    private static int cell(double coordinate) { return (int) Math.floor(coordinate / EXPLORATION_CELL_SIZE); }
    private record Place(String name, double x, double z, double radius) {}
}
