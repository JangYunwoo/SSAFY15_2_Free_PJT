package com.ssafy.seoulisland.profile;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.minigame.MinigameScoreRules;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.profile.ProfileDtos.ProfileResponse;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 게임 저장 데이터 읽기·쓰기.
 *
 * <p>쓰기는 <b>키 단위 교체</b>다. 보낸 키만 통째로 바꾸고(깊은 병합 없음), 보내지 않은 키는
 * 그대로 둔다. 클라이언트가 "도감만", "위치만" 따로 저장할 수 있게 하려는 것이다.
 *
 * <p>위치는 {@code players.last_position} 에 둔다. 그 행은 코인 결제가 비관적 잠금으로
 * 건드리고 {@code @Version} 도 있어서, 위치를 쓸 때도 같은 잠금
 * ({@link GamePlayerRepository#findByIdForUpdate})을 먼저 잡는다. 그러지 않으면 장터 결제와
 * 겹칠 때 낙관적 잠금 충돌로 500 이 난다. 이 잠금은 같은 플레이어의 첫 저장이 둘 동시에
 * 들어와 {@code player_profiles} 행을 두 번 만드는 일도 막는다.
 */
@Service
public class ProfileService {

    /** 칸 하나를 JSON 으로 직렬화했을 때의 상한. 저장 데이터가 무한히 커지지 않게 한다. */
    static final int MAX_FIELD_BYTES = 64 * 1024;

    private final PlayerProfileRepository profiles;
    private final GamePlayerRepository players;
    private final ObjectMapper json;
    private final JdbcClient db;

    public ProfileService(PlayerProfileRepository profiles, GamePlayerRepository players, ObjectMapper json, JdbcClient db) {
        this.db = db;
        this.profiles = profiles;
        this.players = players;
        this.json = json;
    }

    /** 저장한 적이 없으면 행을 만들지 않고 기본값을 돌려준다. */
    @Transactional(readOnly = true)
    public ProfileResponse get(UUID playerId) {
        GamePlayer player = players.findById(playerId).orElseThrow(ApiV1Exception::notFound);
        PlayerProfile profile = profiles.findById(playerId).orElseGet(() -> new PlayerProfile(playerId));
        return toResponse(profile, player);
    }

    @Transactional
    public ProfileResponse patch(UUID playerId, JsonNode body) {
        if (body == null || !body.isObject()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "저장 데이터는 JSON 객체여야 합니다.");
        }
        ObjectNode patch = (ObjectNode) body;
        // 쓰기 전에 전부 검사한다. 일부만 저장되고 일부는 거절되는 일이 없게 한다.
        String look = patch.has("look") ? objectOrNull(patch.get("look"), "look") : null;
        String best = patch.has("best") ? object(patch.get("best"), "best") : null;
        if (best != null) validateBest(patch.get("best"));
        String dex = patch.has("dex") ? object(patch.get("dex"), "dex") : null;
        String house = patch.has("house") ? array(patch.get("house"), "house") : null;
        String settings = patch.has("settings") ? object(patch.get("settings"), "settings") : null;
        String position = patch.has("position") ? position(patch.get("position")) : null;

        GamePlayer player = players.findByIdForUpdate(playerId).orElseThrow(ApiV1Exception::notFound);
        PlayerProfile profile = profiles.findById(playerId)
                .orElseGet(() -> profiles.save(new PlayerProfile(playerId)));

        if (patch.has("look")) {
            profile.changeLook(look);
        }
        if (best != null) {
            profile.changeBestScores(best);
        }
        if (dex != null) {
            profile.changeDex(dex);
        }
        if (house != null) {
            profile.changeHouse(house);
        }
        if (settings != null) {
            profile.changeSettings(settings);
        }
        if (patch.has("position")) {
            player.updateLastPosition(position);
        }
        profiles.flush();
        return toResponse(profile, player);
    }

    // --- 검사 ----------------------------------------------------------------

    private String objectOrNull(JsonNode node, String field) {
        if (node.isNull()) {
            return null;
        }
        return object(node, field);
    }

    private String object(JsonNode node, String field) {
        if (!node.isObject()) {
            throw invalid(field, "%s 는 객체여야 합니다.".formatted(field));
        }
        return sized(node, field);
    }

    private String array(JsonNode node, String field) {
        if (!node.isArray()) {
            throw invalid(field, "%s 는 배열이어야 합니다.".formatted(field));
        }
        return sized(node, field);
    }

    /** 위치는 {@code {"x","z","ry"}} 세 숫자만 받는다. 다른 키는 버린다. */
    private String position(JsonNode node) {
        if (node.isNull()) {
            return null;
        }
        if (!node.isObject()) {
            throw invalid("position", "position 은 객체여야 합니다.");
        }
        ObjectNode clean = json.createObjectNode();
        for (String key : new String[] {"x", "z", "ry"}) {
            JsonNode value = node.get(key);
            if (value == null || !value.isNumber() || !Double.isFinite(value.asDouble())) {
                throw invalid("position", "position.%s 는 숫자여야 합니다.".formatted(key));
            }
            clean.put(key, value.asDouble());
        }
        return json.writeValueAsString(clean);
    }

    private String sized(JsonNode node, String field) {
        String text = json.writeValueAsString(node);
        if (text.getBytes(StandardCharsets.UTF_8).length > MAX_FIELD_BYTES) {
            throw invalid(field, "%s 가 너무 큽니다 (최대 64KB).".formatted(field));
        }
        return text;
    }

    private static ApiV1Exception invalid(String field, String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", field);
    }

    // --- 응답 ----------------------------------------------------------------

    private ProfileResponse toResponse(PlayerProfile profile, GamePlayer player) {
        return new ProfileResponse(
                read(profile.getLook()),
                bestScores(profile, player.getId()),
                read(profile.getDex()),
                read(profile.getHouse()),
                read(profile.getSettings()),
                read(player.getLastPosition()));
    }

    private void validateBest(JsonNode best) {
        for (var game : GameCatalog.all().values()) {
            if (!game.solo() || !best.has(game.id())) continue;
            if (!validBest(game, best.get(game.id())))
                throw invalid("best", "게임 규칙을 벗어난 최고 기록은 저장할 수 없어요.");
        }
    }

    private boolean validBest(GameCatalog.Game game, JsonNode value) {
        return value != null && value.isIntegralNumber() && value.canConvertToInt()
                && MinigameScoreRules.valid(game, value.asInt());
    }

    private JsonNode bestScores(PlayerProfile profile, UUID player) {
        JsonNode raw = read(profile.getBestScores());
        ObjectNode best = raw != null && raw.isObject() ? ((ObjectNode) raw).deepCopy() : json.createObjectNode();
        for (var game : GameCatalog.all().values()) {
            if (game.solo() && best.has(game.id()) && !validBest(game, best.get(game.id()))) best.remove(game.id());
        }
        // 과거 프로필에 비정상 최고점이 있어도 실제 인정된 정상 기록으로 복원한다.
        db.sql("SELECT r.game_id, MAX(r.score) AS score FROM minigame_runs r WHERE r.player_id=? AND r.status IN ('ACCEPTED','LEGACY') AND "
                + MinigameScoreRules.VALID_RUN_SQL + " GROUP BY r.game_id").param(player)
                .query(rs -> { best.put(rs.getString(1),rs.getInt(2)); });
        return best;
    }

    private JsonNode read(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        JsonNode node = json.readTree(raw);
        return node.isNull() ? null : node;
    }
}
