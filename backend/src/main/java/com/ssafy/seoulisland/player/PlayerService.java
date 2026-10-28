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
import com.ssafy.seoulisland.shop.ItemCatalog;
import com.ssafy.seoulisland.shop.PlayerItem;
import com.ssafy.seoulisland.shop.PlayerItemRepository;

@Service
@Transactional(readOnly = true)
public class PlayerService {

    private final PlayerRepository players;
    private final GameRecordRepository records;
    private final JsonText json;
    private final PlayerItemRepository inventory;
    private final ItemCatalog catalog;

    public PlayerService(PlayerRepository players, GameRecordRepository records, JsonText json,
                         PlayerItemRepository inventory, ItemCatalog catalog) {
        this.players = players;
        this.records = records;
        this.json = json;
        this.inventory = inventory;
        this.catalog = catalog;
    }

    /**
     * 이름으로 주민 등록. 이미 있는 이름이면 그 주민의 모습 그대로 이어서
     * (다시 등록하는 걸로 옷·얼굴·머리를 공짜로 바꾸지 못하게)
     */
    @Transactional
    public PlayerResponse login(String rawNickname, Map<String, Object> look) {
        String nickname = rawNickname.trim();
        if (nickname.isEmpty()) {
            throw ApiException.badRequest("이름을 입력해 주세요");
        }
        Player player = players.findByNickname(nickname)
                .orElseGet(() -> players.save(new Player(nickname, json.write(starterLook(look)))));
        return toResponse(player);
    }

    /** 처음 모습: 옷은 기본(무료)만 입을 수 있음 */
    private Map<String, Object> starterLook(Map<String, Object> look) {
        Map<String, Object> l = new LinkedHashMap<>(look == null ? Map.of() : look);
        for (String slot : ItemCatalog.WEAR_SLOTS) {
            Object v = l.get(slot);
            if (!(v instanceof String id) || !catalog.isFree(id)) {
                l.put(slot, catalog.defaultFor(slot));
            }
        }
        return l;
    }

    public PlayerResponse get(Long id) {
        return toResponse(find(id));
    }

    @Transactional
    public PlayerResponse update(Long id, Map<String, Object> look, Map<String, Object> dex) {
        Player player = find(id);
        // 생김새는 상점 API(/look)로만 바꿈 — 여기선 낚시 도감만
        if (dex != null) {
            player.setDexJson(json.write(dex));
        }
        return toResponse(player);
    }

    @Transactional
    public PlayerResponse spend(Long id, int amount) {
        Player player = findForUpdate(id);
        if (!player.spend(amount)) {
            throw ApiException.badRequest("냥이 모자라요");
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

    public Player findForUpdate(Long id) {
        return players.findByIdForUpdate(id).orElseThrow(() -> ApiException.notFound("주민을 찾을 수 없어요"));
    }

    public PlayerResponse toResponse(Player p) {
        Map<String, Integer> best = new LinkedHashMap<>();
        if (p.getId() != null) {
            for (GameRecord r : records.findByPlayerId(p.getId())) {
                best.put(r.getGameId(), r.getBestScore());
            }
        }
        Map<String, Integer> items = new LinkedHashMap<>();
        if (p.getId() != null) {
            for (PlayerItem it : inventory.findByPlayerId(p.getId())) {
                if (it.getCount() > 0) {
                    items.put(it.getItemId(), it.getCount());
                }
            }
        }
        return new PlayerResponse(p.getId(), p.getNickname(), json.read(p.getLookJson()), p.getCoins(), best,
                json.read(p.getDexJson()), json.read(p.getStampsJson()), items, json.readList(p.getHouseJson()));
    }
}
