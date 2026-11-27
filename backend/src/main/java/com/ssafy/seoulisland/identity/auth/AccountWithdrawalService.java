package com.ssafy.seoulisland.identity.auth;

import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.property.PropertyService;

/** Soft deletion: retained ledgers/licenses cannot lose their foreign-key references. */
@Service
public class AccountWithdrawalService {
    public record Withdrawn(UUID playerId, UUID accountId) {
        public Withdrawn(UUID playerId) { this(playerId, null); }
    }
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final PropertyService properties;
    private final ApplicationEventPublisher events;
    private final com.ssafy.seoulisland.customization.CustomizationStore customizations;

    public AccountWithdrawalService(JdbcClient db, PasswordEncoder passwords,
                                    PropertyService properties, ApplicationEventPublisher events,
                                    com.ssafy.seoulisland.customization.CustomizationStore customizations) {
        this.db=db; this.passwords=passwords; this.properties=properties; this.events=events; this.customizations=customizations;
    }

    /** No authentication identity is ever attached to this server-owned account. */
    @Transactional
    public UUID custodian() {
        db.sql("SELECT pg_advisory_xact_lock(hashtextextended('server-design-custodian',0))").query((r,n)->1).single();
        var existing=db.sql("SELECT player_id FROM server_design_custodian WHERE singleton").query(UUID.class).optional();
        if(existing.isPresent()) return existing.get();
        UUID account=UUID.randomUUID(),player=UUID.randomUUID();
        db.sql("INSERT INTO accounts(id,role,status) VALUES(?,'USER','ACTIVE')").param(account).update();
        String label="서버보관";
        while(db.sql("INSERT INTO players(id,account_id,nickname) VALUES(?,?,?) ON CONFLICT(nickname) DO NOTHING RETURNING id")
                .params(player,account,label).query(UUID.class).optional().isEmpty()) {
            label="서버보관"+UUID.randomUUID().toString().replace("-","").substring(0,4);
        }
        db.sql("INSERT INTO server_design_custodian(account_id,player_id) VALUES(?,?)").params(account,player).update();
        return player;
    }

    @Transactional
    public void withdraw(PlayerPrincipal me, String confirmation, String password) {
        if (!"DELETE".equals(confirmation))
            throw ApiV1Exception.of(ErrorCode.INVALID_CONFIRMATION,"확인란에 DELETE를 입력해 주세요.");
        UUID custodian=custodian();
        if (me.playerId().equals(custodian))
            throw ApiV1Exception.of(ErrorCode.ACCOUNT_WITHDRAWAL_NOT_ALLOWED,"서버 보관 계정은 탈퇴할 수 없어요.");
        // Same ordering as market purchases. Concurrent repayments and purchases serialize here.
        db.sql("SELECT id FROM players WHERE id IN (?,?) ORDER BY id FOR UPDATE")
                .params(me.playerId(),custodian).query(UUID.class).list();
        var account=db.sql("SELECT role,status FROM accounts WHERE id=? FOR UPDATE")
                .param(me.accountId()).query((r,n)->new String[]{r.getString(1),r.getString(2)}).single();
        if (!"ACTIVE".equals(account[1])) throw ApiV1Exception.of(ErrorCode.AUTH_REQUIRED,"다시 로그인해 주세요.");
        if ("ADMIN".equals(account[0]))
            throw ApiV1Exception.of(ErrorCode.ACCOUNT_WITHDRAWAL_NOT_ALLOWED,"관리자 계정은 일반 탈퇴를 사용할 수 없어요.");
        var local=db.sql("SELECT password_hash FROM auth_identities WHERE account_id=? AND provider='LOCAL'")
                .param(me.accountId()).query(String.class).optional();
        if (local.isPresent() && (password==null || !passwords.matches(password,local.get())))
            throw ApiV1Exception.of(ErrorCode.INVALID_CURRENT_PASSWORD,"지금 비밀번호가 올바르지 않아요.");

        for (UUID house:db.sql("SELECT id FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE' ORDER BY id FOR UPDATE")
                .param(me.playerId()).query(UUID.class).list()) properties.terminate(house);
        db.sql("DELETE FROM inventory_stacks s USING item_definitions d WHERE s.item_definition_id=d.id AND s.player_id=? AND d.item_type='FURNITURE'")
                .param(me.playerId()).update();
        db.sql("DELETE FROM customization_stock WHERE player_id=?").param(me.playerId()).update();
        db.sql("UPDATE player_customization SET house='[]'::jsonb WHERE player_id=?").param(me.playerId()).update();
        db.sql("UPDATE owned_assets SET lifecycle_status='BURNED',row_version=row_version+1,updated_at=now() WHERE owner_player_id=? AND asset_type='UNIQUE_FURNITURE' AND lifecycle_status<>'BURNED'")
                .param(me.playerId()).update();
        db.sql("UPDATE loans SET status='FORGIVEN',closed_at=now() WHERE player_id=? AND status='ACTIVE'")
                .param(me.playerId()).update();

        for (UUID preset:db.sql("SELECT id FROM vehicle_customizations WHERE owner_player_id=? AND license_id IS NULL ORDER BY id FOR UPDATE")
                .param(me.playerId()).query(UUID.class).list()) customizations.recordSnapshot(preset);
        db.sql("INSERT INTO retired_design_custody(resource_kind,resource_id,original_player_id,custodian_player_id) SELECT 'DESIGN',id,creator_player_id,? FROM designs WHERE creator_player_id=? ON CONFLICT DO NOTHING")
                .params(custodian,me.playerId()).update();
        var json=tools.jackson.databind.json.JsonMapper.builder().build();
        var purchasedHashes=new java.util.HashSet<>(db.sql("SELECT s.data_json::text FROM design_licenses l JOIN vehicle_customization_snapshots s ON s.id=l.snapshot_id WHERE l.buyer_player_id=?")
                .param(me.playerId()).query((r,n)->com.ssafy.seoulisland.customization.DesignMarketService.designSha256(json.readTree(r.getString(1)))).list());
        db.sql("SELECT s.id,s.data_json::text FROM vehicle_customization_snapshots s WHERE s.owner_player_id=? AND NOT EXISTS(SELECT 1 FROM vehicle_customizations c WHERE c.id=s.customization_id AND c.license_id IS NOT NULL)")
                .param(me.playerId()).query((r,n)-> {
                    String hash=com.ssafy.seoulisland.customization.DesignMarketService.designSha256(json.readTree(r.getString(2)));
                    if (purchasedHashes.contains(hash)) return r.getObject(1,UUID.class);
                    db.sql("INSERT INTO retired_design_custody(resource_kind,resource_id,original_player_id,custodian_player_id,design_sha256) VALUES('CUSTOMIZATION',?,?,?,?) ON CONFLICT DO NOTHING")
                            .params(r.getObject(1,UUID.class),me.playerId(),custodian,hash).update();
                    return r.getObject(1,UUID.class);
                }).list();
        db.sql("UPDATE designs SET creator_player_id=? WHERE creator_player_id=?").params(custodian,me.playerId()).update();
        db.sql("UPDATE market_listings SET seller_player_id=?,listing_version=listing_version+1 WHERE seller_player_id=? AND status='ACTIVE'")
                .params(custodian,me.playerId()).update();
        db.sql("UPDATE design_listings SET seller_player_id=? WHERE seller_player_id=? AND status='ACTIVE'")
                .params(custodian,me.playerId()).update();
        // Vehicles themselves are not design licenses and are withdrawn from sale.
        db.sql("UPDATE vehicle_listings SET status='CANCELLED',cancelled_at=now(),listing_version=listing_version+1 WHERE seller_player_id=? AND status='ACTIVE'")
                .param(me.playerId()).update();
        db.sql("UPDATE accounts SET status='DELETED',updated_at=now() WHERE id=?").param(me.accountId()).update();
        db.sql("INSERT INTO account_withdrawals(account_id,player_id) VALUES(?,?)").params(me.accountId(),me.playerId()).update();
        events.publishEvent(new Withdrawn(me.playerId(),me.accountId()));
    }
}
