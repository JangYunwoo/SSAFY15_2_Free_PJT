package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 텃밭 소유권을 운영자가 안전하게 옮긴다. 돈·작물·확장 상태를 따로 복제하지 않는다. */
@Service
public class AdminFarmTransferService {
    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final MailService mail;

    public AdminFarmTransferService(JdbcClient db, AdminAuditLog audit, MailService mail) {
        this.db = db;
        this.audit = audit;
        this.mail = mail;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> list(String q) {
        String like = q == null || q.isBlank() ? null : "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return db.sql("""
                SELECT oa.id, oa.owner_player_id, p.nickname, pp.name, fl.lot_no,
                       COALESCE(fi.plot_count, 4) AS plot_count,
                       (SELECT count(*) FROM farm_plots fp WHERE fp.property_asset_id=oa.id AND fp.crop_code IS NOT NULL) AS growing_count,
                       EXISTS (SELECT 1 FROM loans l WHERE l.collateral_asset_id=oa.id AND l.status='ACTIVE') AS loan_active
                  FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class='FARM'
                  JOIN farm_lots fl ON fl.parcel_id=pp.id
                  JOIN players p ON p.id=oa.owner_player_id
                  LEFT JOIN farm_instances fi ON fi.owned_asset_id=oa.id
                 WHERE oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                   AND (CAST(? AS varchar) IS NULL OR p.nickname ILIKE ? OR pp.name ILIKE ?)
                 ORDER BY fl.lot_no LIMIT 100
                """).params(like, like, like).query((rs, i) -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("assetId", rs.getObject("id", UUID.class));
            row.put("ownerId", rs.getObject("owner_player_id", UUID.class));
            row.put("owner", rs.getString("nickname"));
            row.put("name", rs.getString("name"));
            row.put("lotNo", rs.getInt("lot_no"));
            row.put("plotCount", rs.getInt("plot_count"));
            row.put("growingCount", rs.getInt("growing_count"));
            row.put("loanActive", rs.getBoolean("loan_active"));
            return row;
        }).list();
    }

    public record Transfer(String targetNickname, String reason) {}

    @Transactional
    public Map<String, Object> transfer(UUID admin, UUID assetId, Transfer in, String ip) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        String nickname = in == null || in.targetNickname() == null ? "" : in.targetNickname().strip();
        if (nickname.isBlank() || nickname.length() > 20) {
            throw new ApiProblem(400, "INVALID_TARGET", "받을 주민 닉네임을 정확히 입력해 주세요.");
        }
        UUID target = db.sql("""
                SELECT p.id FROM players p JOIN accounts a ON a.id=p.account_id
                 WHERE p.nickname=? AND a.status='ACTIVE'
                """).param(nickname).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "TARGET_NOT_FOUND", "받을 주민을 찾을 수 없어요."));
        var farm = db.sql("""
                SELECT oa.owner_player_id, p.nickname, pp.name, fl.lot_no
                  FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class='FARM'
                  JOIN farm_lots fl ON fl.parcel_id=pp.id
                  JOIN players p ON p.id=oa.owner_player_id
                 WHERE oa.id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                 FOR UPDATE OF oa
                """).param(assetId).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4)})
                .optional().orElseThrow(() -> new ApiProblem(404, "FARM_NOT_FOUND", "활성 텃밭을 찾을 수 없어요."));
        UUID source = (UUID) farm[0];
        if (source.equals(target)) throw new ApiProblem(409, "FARM_SAME_OWNER", "현재 주인과 받을 주민이 같아요.");
        if (Boolean.TRUE.equals(db.sql("SELECT EXISTS(SELECT 1 FROM loans WHERE collateral_asset_id=? AND status='ACTIVE')")
                .param(assetId).query(Boolean.class).single())) {
            throw new ApiProblem(409, "FARM_LOAN_ACTIVE", "대출 담보로 잡힌 텃밭은 먼저 대출을 정리해야 옮길 수 있어요.");
        }
        if (Boolean.TRUE.equals(db.sql("""
                SELECT EXISTS(
                  SELECT 1 FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                    JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class='FARM'
                   WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE')
                """).param(target).query(Boolean.class).single())) {
            throw new ApiProblem(409, "FARM_TARGET_HAS_FARM", "받을 주민은 이미 텃밭을 가지고 있어요.");
        }
        db.sql("UPDATE owned_assets SET owner_player_id=?, row_version=row_version+1, updated_at=now() WHERE id=?")
                .params(target, assetId).update();
        db.sql("INSERT INTO asset_transfers(asset_id, from_player_id, to_player_id, transfer_type) VALUES (?,?,?,'ADMIN_RECOVERY')")
                .params(assetId, source, target).update();
        String name = (String) farm[2];
        int lotNo = (Integer) farm[3];
        mail.send(source, MailService.Kind.ADMIN_NOTICE, "텃밭 소유자가 변경됐어요",
                "운영자 조치로 '" + name + "'의 소유자가 " + nickname + "님에게 이전됐어요. 심은 작물과 확장 상태도 함께 이전됐어요.",
                Map.of("type", "FARM_OWNER_TRANSFERRED", "propertyId", assetId.toString(), "toPlayerId", target.toString()), null);
        mail.send(target, MailService.Kind.ADMIN_NOTICE, "텃밭을 받았어요",
                "운영자 조치로 '" + name + "'이(가) 내 텃밭이 됐어요. 심은 작물과 확장 상태도 함께 받았어요.",
                Map.of("type", "FARM_OWNER_RECEIVED", "propertyId", assetId.toString(), "fromPlayerId", source.toString()), null);
        audit.record(new AdminAuditLog.Entry(admin, "FARM_OWNER_TRANSFER", "PROPERTY", assetId.toString(), reason,
                Map.of("fromPlayerId", source.toString(), "toPlayerId", target.toString(), "lotNo", lotNo, "name", name), null, ip));
        return Map.of("assetId", assetId, "changed", true, "from", farm[1], "to", nickname);
    }
}
