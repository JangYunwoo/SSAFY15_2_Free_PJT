package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiException;
import com.ssafy.seoulisland.player.JsonText;
import com.ssafy.seoulisland.player.Player;
import com.ssafy.seoulisland.player.PlayerRepository;
import com.ssafy.seoulisland.player.PlayerService;
import com.ssafy.seoulisland.shop.PlayerItemRepository;
import com.ssafy.seoulisland.shop.ShopDtos.HouseItem;
import com.ssafy.seoulisland.shop.ShopService;

@Service
@Transactional
public class LegacyPropertyService {
    private static final Map<String, Integer> PRICES = Map.of("sunny", 1200, "garden", 1900);
    private static final Map<String, double[]> FURNITURE = Map.of(
            "sofa_mint", new double[] {2.2, 1.0}, "table_round", new double[] {1.2, 1.2},
            "chair_wood", new double[] {0.7, 0.7}, "bed_pink", new double[] {1.6, 2.4},
            "lamp_floor", new double[] {0.6, 0.6});

    public record PropertyState(com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse player,
                                List<String> owned, Map<String, List<Map<String, Object>>> layouts) { }

    private final PlayerRepository playerRepository;
    private final PlayerService players;
    private final PlayerPropertyRepository properties;
    private final PlayerItemRepository inventory;
    private final ShopService shop;
    private final JsonText json;

    public LegacyPropertyService(PlayerRepository playerRepository, PlayerService players,
                           PlayerPropertyRepository properties, PlayerItemRepository inventory,
                           ShopService shop, JsonText json) {
        this.playerRepository = playerRepository;
        this.players = players;
        this.properties = properties;
        this.inventory = inventory;
        this.shop = shop;
        this.json = json;
    }

    private Player lockedPlayer(Long id) {
        return playerRepository.findByIdForUpdate(id)
                .orElseThrow(() -> ApiException.notFound("주민을 찾을 수 없어요"));
    }

    private void grantStarter(Player player) {
        if (properties.findByPlayerId(player.getId()).isEmpty()) {
            properties.save(new PlayerProperty(player, "sunny"));
        }
    }

    private PropertyState response(Player player) {
        List<String> owned = new ArrayList<>();
        Map<String, List<Map<String, Object>>> layouts = new LinkedHashMap<>();
        for (PlayerProperty property : properties.findByPlayerId(player.getId())) {
            owned.add(property.getPropertyId());
            layouts.put(property.getPropertyId(), json.readList(property.getLayoutJson()));
        }
        return new PropertyState(players.toResponse(player), owned, layouts);
    }

    public PropertyState get(Long playerId) {
        Player player = lockedPlayer(playerId);
        grantStarter(player); // 기존 체험의 시작 집은 벨을 소급 차감하지 않고 지급한다.
        return response(player);
    }

    public PropertyState buyProperty(Long playerId, String propertyId) {
        Integer price = PRICES.get(propertyId);
        if (price == null) throw ApiException.badRequest("없는 집이에요");
        Player player = lockedPlayer(playerId);
        grantStarter(player);
        if (properties.findByPlayerIdAndPropertyId(playerId, propertyId).isPresent()) {
            throw ApiException.badRequest("이미 구매한 집이에요");
        }
        if (!player.spend(price)) throw ApiException.badRequest("벨이 모자라요");
        properties.save(new PlayerProperty(player, propertyId));
        return response(player);
    }

    public PropertyState buyFurniture(Long playerId, String itemId) {
        if (!FURNITURE.containsKey(itemId)) throw ApiException.badRequest("없는 가구예요");
        Player player = lockedPlayer(playerId);
        grantStarter(player);
        shop.buy(playerId, itemId, 1); // 기존 상점의 재고·벨 차감과 같은 트랜잭션
        return response(player);
    }

    public PropertyState saveLayout(Long playerId, String propertyId, List<HouseItem> items) {
        Player player = lockedPlayer(playerId);
        grantStarter(player);
        PlayerProperty property = properties.findByPlayerIdAndPropertyId(playerId, propertyId)
                .orElseThrow(() -> ApiException.badRequest("소유하지 않은 집이에요"));
        if (items == null || items.size() > 20) throw ApiException.badRequest("가구는 집마다 최대 20개까지 놓을 수 있어요");
        for (int i = 0; i < items.size(); i++) {
            HouseItem item = items.get(i);
            validatePlacement(item, items.subList(0, i));
        }
        Map<String, Integer> used = new HashMap<>();
        for (Map<String, Object> old : json.readList(player.getHouseJson())) {
            if (old.get("itemId") instanceof String id) used.merge(id, 1, Integer::sum);
        }
        for (PlayerProperty other : properties.findByPlayerId(playerId)) {
            if (other.getPropertyId().equals(propertyId)) continue;
            for (Map<String, Object> old : json.readList(other.getLayoutJson())) {
                if (old.get("itemId") instanceof String id) used.merge(id, 1, Integer::sum);
            }
        }
        for (HouseItem item : items) used.merge(item.itemId(), 1, Integer::sum);
        for (var entry : used.entrySet()) {
            int have = inventory.findByPlayerIdAndItemId(playerId, entry.getKey())
                    .map(it -> it.getCount()).orElse(0);
            if (entry.getValue() > have) throw ApiException.badRequest("구매한 개수보다 많이 놓을 수 없어요");
        }
        List<Map<String, Object>> layout = items.stream().map(item -> {
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("itemId", item.itemId());
            value.put("x", Math.round(item.x() * 100) / 100.0);
            value.put("z", Math.round(item.z() * 100) / 100.0);
            value.put("rot", item.rot());
            return value;
        }).toList();
        property.setLayoutJson(json.writeList(layout));
        return response(player);
    }

    private void validatePlacement(HouseItem item, List<HouseItem> existing) {
        if (item == null || !FURNITURE.containsKey(item.itemId()) || !Double.isFinite(item.x())
                || !Double.isFinite(item.z()) || item.rot() < 0 || item.rot() > 3) {
            throw ApiException.badRequest("배치 좌표가 올바르지 않아요");
        }
        double[] size = FURNITURE.get(item.itemId());
        double hw = size[item.rot() % 2] / 2;
        double hd = size[1 - item.rot() % 2] / 2;
        double x = item.x(), z = item.z();
        double epsilon = 1e-8;
        if (x - hw < -4.8 - epsilon || x + hw > 4.8 + epsilon
                || z - hd < -3.8 - epsilon || z + hd > 3.8 + epsilon) {
            throw ApiException.badRequest("집 밖에는 놓을 수 없어요");
        }
        if (overlaps(x - hw, x + hw, z - hd, z + hd, -4.25, -2.75, -3.6, -2.7)) {
            throw ApiException.badRequest("옷장과 겹쳐요");
        }
        if (overlaps(x - hw, x + hw, z - hd, z + hd, -0.8, 0.8, 2.3, 3.9)) {
            throw ApiException.badRequest("출입 통로를 막을 수 없어요");
        }
        for (HouseItem other : existing) {
            double[] otherSize = FURNITURE.get(other.itemId());
            double ow = otherSize[other.rot() % 2] / 2;
            double od = otherSize[1 - other.rot() % 2] / 2;
            if (overlaps(x - hw, x + hw, z - hd, z + hd,
                    other.x() - ow, other.x() + ow, other.z() - od, other.z() + od)) {
                throw ApiException.badRequest("다른 가구와 겹쳐요");
            }
        }
    }

    private boolean overlaps(double ax0, double ax1, double az0, double az1,
                             double bx0, double bx1, double bz0, double bz1) {
        return ax0 < bx1 - 0.05 && ax1 > bx0 + 0.05 && az0 < bz1 - 0.05 && az1 > bz0 + 0.05;
    }
}
