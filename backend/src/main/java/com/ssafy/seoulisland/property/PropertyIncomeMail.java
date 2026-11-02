package com.ssafy.seoulisland.property;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mail.MailService;

/**
 * 📱 집 수익이 더 쌓이지 않을 만큼(오프라인 최대 시간) 찼으면 주인 메일함에 한 번 알린다.
 *
 * <p>수익은 받을 때까지 offline_cap_minutes 만큼만 쌓이고 그 뒤로는 버려진다 ({@link PropertyIncome}).
 * 수익 커서(income_calculated_at)마다 한 번만 보내므로, 받기 전까지는 다시 오지 않고 받은 뒤 다시 차면 또 온다.
 */
@Component
public class PropertyIncomeMail {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }
    private static final Logger log = LoggerFactory.getLogger(PropertyIncomeMail.class);

    private final JdbcClient db;
    private final PropertyClock clock;
    private final MailService mail;

    public PropertyIncomeMail(JdbcClient db, PropertyClock clock, MailService mail) {
        this.db = db; this.clock = clock; this.mail = mail;
    }

    @Scheduled(fixedDelayString = "${app.property.income-mail-check-ms:60000}", initialDelayString = "${app.property.income-mail-check-ms:60000}")
    public void run() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "property-income-mail", this::runNow);
    }

    void runNow() {
        try {
            check();
        } catch (RuntimeException e) {
            log.warn("부동산 수익 알림 확인 실패 (다음 확인 때 다시 시도): {}", e.getMessage());
        }
    }

    /** 가득 찬 집마다 메일 (이미 보낸 커서는 건너뜀) → 새로 보낸 수. 테스트도 부른다 */
    public int check() {
        Instant now = clock.now();
        record Full(UUID property, UUID owner, String name, Instant cursor, long income, long maintenance, int cap) {}
        var full = db.sql("""
            SELECT oa.id, oa.owner_player_id, pp.name, pi.income_calculated_at, COALESCE(pp.income_per_minute,c.income_per_minute), COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute), c.offline_cap_minutes
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            JOIN property_class_configs c ON c.property_class = pp.property_class
            WHERE pp.property_class <> 'SHOP' AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status = 'ACTIVE' AND COALESCE(pp.income_per_minute,c.income_per_minute) > COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute)
              AND pi.income_calculated_at + make_interval(mins => c.offline_cap_minutes) <= ?
            """).param(java.sql.Timestamp.from(now)).query((rs, i) -> new Full(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
                rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getLong(5), rs.getLong(6), rs.getInt(7))).list();
        int sent = 0;
        for (Full f : full) {
            long amount = PropertyIncome.claimable(f.cursor(), now, f.income(), f.maintenance(), f.cap(), true);
            if (amount <= 0) continue;
            if (mail.send(f.owner(), MailService.Kind.PROPERTY_INCOME_FULL, "집 수익이 가득 찼어요",
                    "'" + f.name() + "'에 수익 " + amount + "냥이 쌓였어요. 더는 쌓이지 않으니 내 부동산에서 받아 주세요.",
                    Map.of("propertyId", f.property(), "propertyName", f.name(), "amount", amount),
                    "income-full:" + f.property() + ":" + f.cursor().toEpochMilli())) sent++;
        }
        return sent;
    }
}
