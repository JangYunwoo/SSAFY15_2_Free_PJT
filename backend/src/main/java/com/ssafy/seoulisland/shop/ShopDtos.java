package com.ssafy.seoulisland.shop;

import java.util.List;
import java.util.Map;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public final class ShopDtos {

    private ShopDtos() {
    }

    public record TradeRequest(
            @NotBlank(message = "물건을 골라 주세요") String itemId,
            @Min(value = 1, message = "1개 이상이어야 해요") @Max(value = 20, message = "한 번에 20개까지예요") Integer count) {
        public int countOrOne() {
            return count == null ? 1 : count;
        }
    }

    /** service: wear(옷 갈아입기, 무료) · clinic(성형외과) · salon(미용실) */
    public record LookRequest(@NotNull(message = "바꿀 모습을 보내 주세요") Map<String, Object> look,
                              @NotBlank(message = "어디서 바꾸는지 알려 주세요") String service) {
    }

    public record HouseItem(@NotBlank String itemId, double x, double z, int rot) {
    }

    public record HouseRequest(@NotNull @Size(max = 40, message = "가구는 40개까지 놓을 수 있어요") List<@Valid HouseItem> items) {
    }
}
