package com.ssafy.seoulisland.farm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

class FarmFertilizerSaleTest {
    @Test
    void paused_sales_reject_purchase_before_any_database_or_inventory_access() {
        var db = mock(JdbcClient.class);
        var operations = mock(BusinessOperations.class);
        var inventory = mock(FarmInventory.class);
        var service = new FarmService(db, operations, null, inventory, null, null, null, null, 1, 30, null, null);

        var problem = catchThrowableOfType(ApiProblem.class,
            () -> service.buyFertilizer(UUID.randomUUID(), 1, UUID.randomUUID().toString()));

        assertThat(problem.status()).isEqualTo(409);
        assertThat(problem.code()).isEqualTo("FARM_FERTILIZER_SALE_PAUSED");
        verifyNoInteractions(db, operations, inventory);
    }
}
