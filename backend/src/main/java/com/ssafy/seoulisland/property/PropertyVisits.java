package com.ssafy.seoulisland.property;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 초대 코드는 로그인한 방문자에게만 읽기 권한을 준다. 원문 코드는 DB에 남기지 않는다.
 * 집(단독주택 · 주거 단지 세대, {@link #VISITABLE})은 초대 없이 로그인한 누구나 구경할 수 있다 (가구 배치는 주인만).
 * 초대 코드는 메인 스토리 '집 초대 준비하기'(space_invitations)용으로 남아 있다.
 */
@Service
public class PropertyVisits {
    private final JdbcClient db;
    private final SecureRandom random = new SecureRandom();
    public PropertyVisits(JdbcClient db) { this.db = db; }

    /** 누구나 들어가 구경하는 등급 — 배치형 단독주택(HOMESITE-…)은 HOME, 주거 단지 세대는 APARTMENT · OFFICETEL */
    static final java.util.Set<String> VISITABLE = java.util.Set.of("HOME", "APARTMENT", "OFFICETEL");

    static final String ACCESS = """
        SELECT EXISTS(SELECT 1 FROM space_instances si
        JOIN owned_assets oa ON oa.id=si.property_asset_id
        JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
        JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
        WHERE si.id=? AND oa.lifecycle_status='ACTIVE' AND
        (oa.owner_player_id=? OR pp.property_class IN ('HOME','APARTMENT','OFFICETEL') OR EXISTS(SELECT 1 FROM space_visit_grants g
          JOIN space_invitations i ON i.id=g.invitation_id
          WHERE g.space_id=si.id AND g.player_id=? AND i.revoked_at IS NULL AND i.expires_at>now())))
        """;

    public boolean allowed(UUID player, UUID space) {
        return db.sql(ACCESS).params(space,player,player).query(Boolean.class).single();
    }

    /** WS가 보낸 공간 id를 신뢰하지 않고 REST 입장 기록과 현재 초대 권한을 함께 검사한다. */
    public boolean present(UUID player, UUID space) {
        return allowed(player,space) && db.sql("SELECT EXISTS(SELECT 1 FROM player_space_presence WHERE player_id=? AND space_id=?)")
                .params(player,space).query(Boolean.class).single();
    }

    @Transactional
    public Map<String,Object> invite(UUID account, UUID space) {
        UUID p = player(account);
        own(p,space);
        // 한 공간에 유효한 코드 하나. 새 코드는 이전 코드/방문 권한을 철회한다.
        db.sql("UPDATE space_invitations SET revoked_at=now() WHERE space_id=? AND revoked_at IS NULL").param(space).update();
        byte[] bytes = new byte[24]; random.nextBytes(bytes);
        String code = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        UUID id = UUID.randomUUID();
        var expires = db.sql("INSERT INTO space_invitations(id,space_id,code_hash,expires_at) VALUES(?,?,?,now()+interval '24 hours') RETURNING expires_at")
                .params(id,space,hash(code)).query(OffsetDateTime.class).single();
        return Map.of("invitationId",id,"code",code,"expiresAt",expires.toString(),"spaceId",space);
    }

    @Transactional
    public Map<String,Object> redeem(UUID account, String code) {
        UUID p = player(account);
        if (code == null || !code.matches("[A-Za-z0-9_-]{32}")) throw invalid();
        UUID invite = db.sql("SELECT id FROM space_invitations WHERE code_hash=?").param(hash(code)).query(UUID.class).optional().orElseThrow(PropertyVisits::invalid);
        UUID space = db.sql("SELECT space_id FROM space_invitations WHERE id=?").param(invite).query(UUID.class).single();
        // 공간 행으로 발급/철회/입장과 순서를 맞춘 뒤 코드를 다시 검사한다.
        db.sql("SELECT id FROM space_instances WHERE id=? FOR UPDATE").param(space).query(UUID.class).single();
        boolean valid = db.sql("""
            SELECT EXISTS(SELECT 1 FROM space_invitations i JOIN space_instances si ON si.id=i.space_id
              JOIN owned_assets oa ON oa.id=si.property_asset_id
              JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
              WHERE i.id=? AND i.revoked_at IS NULL AND i.expires_at>now() AND oa.lifecycle_status='ACTIVE')
            """).param(invite).query(Boolean.class).single();
        if (!valid) throw invalid();
        db.sql("INSERT INTO space_visit_grants(space_id,player_id,invitation_id) VALUES(?,?,?) ON CONFLICT(space_id,player_id) DO UPDATE SET invitation_id=EXCLUDED.invitation_id")
                .params(space,p,invite).update();
        return Map.of("spaceId",space);
    }

    @Transactional
    public void revoke(UUID account, UUID space) {
        own(player(account),space);
        db.sql("UPDATE space_invitations SET revoked_at=now() WHERE space_id=? AND revoked_at IS NULL").param(space).update();
    }

    private void own(UUID p, UUID space) {
        boolean owner = db.sql("""
            SELECT si.id FROM space_instances si JOIN owned_assets oa ON oa.id=si.property_asset_id
            JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
            WHERE si.id=? AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' FOR UPDATE OF si
            """).params(space,p).query(UUID.class).optional().isPresent();
        if (!owner) throw new ApiProblem(404,"SPACE_NOT_FOUND","초대할 공간을 찾을 수 없어요.");
    }
    private UUID player(UUID account) {
        return db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","로그인이 필요해요."));
    }
    private static ApiProblem invalid() { return new ApiProblem(404,"INVITATION_INVALID","초대 코드가 없거나 만료·철회되었어요. 친구에게 새 코드를 받아 주세요."); }
    private static String hash(String code) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
