package com.ssafy.seoulisland.player;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.global.error.ApiException;
import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.player.PlayerDtos.StampResponse;
import com.ssafy.seoulisland.record.GameRecord;
import com.ssafy.seoulisland.record.GameRecordRepository;

@Service
@Transactional(readOnly = true)
public class PlayerService {

    private final PlayerRepository players;
    private final GameRecordRepository records;
    private final JsonText json;

    public PlayerService(PlayerRepository players, GameRecordRepository records, JsonText json) {
        this.players = players;
        this.records = records;
        this.json = json;
    }

    /** 이름으로 주민 등록. 이미 있는 이름이면 그 주민으로 이어서 (생김새는 새로 고른 걸로) */
    @Transactional
    public PlayerResponse login(String rawNickname, Map<String, Object> look) {
        String nickname = rawNickname.trim();
        if (nickname.isEmpty()) {
            throw ApiException.badRequest("이름을 입력해 주세요");
        }
        Player player = players.findByNickname(nickname)
                .orElseGet(() -> players.save(new Player(nickname, json.write(look))));
        if (look != null && !look.isEmpty()) {
            player.setLookJson(json.write(look));
        }
        return toResponse(player);
    }

    public PlayerResponse get(Long id) {
        return toResponse(find(id));
    }

    @Transactional
    public PlayerResponse update(Long id, Map<String, Object> look, Map<String, Object> dex) {
        Player player = find(id);
        if (look != null && !look.isEmpty()) {
            player.setLookJson(json.write(look));
        }
        if (dex != null) {
            player.setDexJson(json.write(dex));
        }
        return toResponse(player);
    }

    @Transactional
    public PlayerResponse spend(Long id, int amount) {
        Player player = find(id);
        if (!player.spend(amount)) {
            throw ApiException.badRequest("벨이 모자라요");
        }
        return toResponse(player);
    }

    /** 도장: 처음 받을 때만 보상 */
    @Transactional
    public StampResponse stamp(Long id, String stampId) {
        int reward = GameCatalog.stampReward(stampId);
        Player player = find(id);
        Map<String, Object> stamps = json.read(player.getStampsJson());
        if (Boolean.TRUE.equals(stamps.get(stampId))) {
            return new StampResponse(0, toResponse(player));
        }
        stamps.put(stampId, true);
        player.setStampsJson(json.write(stamps));
        player.earn(reward);
        return new StampResponse(reward, toResponse(player));
    }

    public Player find(Long id) {
        return players.findById(id).orElseThrow(() -> ApiException.notFound("주민을 찾을 수 없어요"));
    }

    public PlayerResponse toResponse(Player p) {
        Map<String, Integer> best = new LinkedHashMap<>();
        if (p.getId() != null) {
            for (GameRecord r : records.findByPlayerId(p.getId())) {
                best.put(r.getGameId(), r.getBestScore());
            }
        }
        return new PlayerResponse(p.getId(), p.getNickname(), json.read(p.getLookJson()), p.getCoins(), best,
                json.read(p.getDexJson()), json.read(p.getStampsJson()));
    }
}
