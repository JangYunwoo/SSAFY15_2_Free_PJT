package com.ssafy.seoulisland.vehicle;

import java.io.ByteArrayInputStream;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.customization.CustomizationFileService;
import com.ssafy.seoulisland.generation.upload.ImageProbe;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorage;

/** Free input suggestion. No generation claim, coin reservation or asset mutation. */
@Service
public class VehicleInputCorrection {
    public static final String VERSION = "game-input-sdxl-canny-v1";
    private final JdbcClient db;
    private final CustomizationFileService files;
    private final ObjectStorage storage;
    private final VehicleAiV2Access access;
    private final boolean enabled;

    public VehicleInputCorrection(JdbcClient db, CustomizationFileService files, ObjectStorage storage,
            VehicleAiV2Access access, @Value("${app.vehicle-input.correction-enabled:false}") boolean enabled) {
        this.db = db; this.files = files; this.storage = storage; this.access = access; this.enabled = enabled;
    }

    public Map<String, Object> options(UUID player) {
        boolean on = enabled && access.allows(player);
        return Map.of("enabled", on, "available", on && ready(), "version", VERSION);
    }

    private boolean ready() {
        return db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_input_workers WHERE version = ? AND seen_at > now() - interval '20 seconds')")
                .param(VERSION).query(Boolean.class).single();
    }

    private void expire() {
        db.sql("UPDATE vehicle_input_corrections SET status = 'TIMEOUT', error_code = 'CORRECTION_TIMEOUT', lease_token = NULL WHERE status IN ('QUEUED','RUNNING') AND deadline <= now()")
                .update();
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 15000)
    @Transactional
    public void expireTimedOut() { expire(); }

    @Transactional
    public Map<String, Object> create(UUID player, UUID fileId, UUID key) {
        if (!enabled || !access.allows(player)) throw ApiV1Exception.of(ErrorCode.FEATURE_DISABLED);
        if (fileId == null || key == null) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        // Player lock serializes admission across tabs/processes. Retries return
        // the original request, but cannot reuse a key for a different image.
        db.sql("SELECT pg_advisory_xact_lock(1635141)").query().listOfRows();
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).single();
        expire();
        var prior = db.sql("SELECT id, source_file_id FROM vehicle_input_corrections WHERE player_id = ? AND request_key = ?")
                .params(player, key).query().listOfRows().stream().findFirst();
        if (prior.isPresent()) {
            if (!fileId.equals(prior.get().get("source_file_id"))) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
            return get(player, (UUID) prior.get().get("id"));
        }
        if (!ready()) throw ApiV1Exception.of(ErrorCode.FEATURE_DISABLED, "손그림 보정 모델이 준비되지 않았습니다. 원본으로 진행할 수 있습니다.");
        var source = files.requireCleanUpload(player, fileId, true);
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM uploaded_files WHERE id=? AND (expires_at IS NULL OR expires_at > now()))")
                .param(fileId).query(Boolean.class).single()) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        long recent = db.sql("SELECT count(*) FROM vehicle_input_corrections WHERE player_id = ? AND (created_at > now() - interval '1 minute' OR status IN ('QUEUED','RUNNING'))")
                .param(player).query(Long.class).single();
        long active = db.sql("SELECT count(*) FROM vehicle_input_corrections WHERE status IN ('QUEUED','RUNNING')")
                .query(Long.class).single();
        if (recent >= 2 || active >= 8) throw ApiV1Exception.of(ErrorCode.RATE_LIMITED);
        if (db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_input_corrections WHERE player_id = ? AND status IN ('QUEUED','RUNNING'))")
                .param(player).query(Boolean.class).single()) throw ApiV1Exception.of(ErrorCode.RATE_LIMITED);
        files.stripPhotoMetadata(player, source, 25L * 1024 * 1024);
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO vehicle_input_corrections(id,player_id,source_file_id,status,request_key,deadline,version) VALUES(?,?,?,'QUEUED',?,now()+interval '180 seconds',?)")
                .params(id, player, fileId, key, VERSION).update();
        return get(player, id);
    }

    @Transactional
    public Map<String, Object> get(UUID player, UUID id) {
        expire();
        var row = db.sql("SELECT id,source_file_id,output_file_id,status,error_code,version FROM vehicle_input_corrections WHERE id = ? AND player_id = ?")
                .params(id, player).query().listOfRows().stream().findFirst().orElseThrow(ApiV1Exception::notFound);
        var out = new java.util.LinkedHashMap<String, Object>(row);
        out.put("jobId", row.get("id")); out.put("sourceFileId", row.get("source_file_id"));
        out.put("outputFileId", row.get("output_file_id"));
        if (row.get("output_file_id") instanceof UUID file) {
            var source = files.requireCleanUpload(player, file, false);
            out.put("previewUrl", storage.presignDownload(source.storageKey(), Duration.ofMinutes(5)).toString());
        }
        return out;
    }

    @Transactional
    public void cancel(UUID player, UUID id) {
        get(player, id);
        db.sql("UPDATE vehicle_input_corrections SET status = 'CANCELLED', lease_token = NULL WHERE id = ? AND player_id = ? AND status IN ('QUEUED','RUNNING')")
                .params(id, player).update();
    }

    @Transactional
    public Map<String, Object> claim(String worker, String version) {
        if (!enabled || !VERSION.equals(version)) throw ApiV1Exception.of(ErrorCode.FEATURE_DISABLED);
        // A failed model load must never call this endpoint. Version matches a
        // fixed installed implementation, not a user-controlled model URL.
        db.sql("INSERT INTO vehicle_input_workers(worker_id,version) VALUES(?,?) ON CONFLICT(worker_id) DO UPDATE SET version=excluded.version,seen_at=now()")
                .params(worker, version).update();
        expire();
        var row = db.sql("SELECT id,player_id,source_file_id FROM vehicle_input_corrections WHERE status='QUEUED' AND version=? AND deadline > now() ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED")
                .param(VERSION).query().listOfRows().stream().findFirst();
        if (row.isEmpty()) return Map.of();
        UUID token = UUID.randomUUID(), id = (UUID) row.get().get("id");
        var source = files.requireCleanUpload((UUID) row.get().get("player_id"), (UUID) row.get().get("source_file_id"), false);
        db.sql("UPDATE vehicle_input_corrections SET status='RUNNING',worker_id=?,lease_token=? WHERE id=?")
                .params(worker, token, id).update();
        return Map.of("jobId", id, "leaseToken", token, "version", VERSION,
                "downloadUrl", storage.presignDownload(source.storageKey(), Duration.ofMinutes(3)).toString(),
                "checksum", source.checksum(), "mimeType", source.mimeType());
    }

    @Transactional
    public void complete(String worker, UUID id, UUID token, String png, boolean failed) {
        expire();
        var row = db.sql("SELECT player_id,source_file_id FROM vehicle_input_corrections WHERE id=? AND worker_id=? AND lease_token=? AND status='RUNNING' AND deadline > now() FOR UPDATE")
                .params(id, worker, token).query().listOfRows().stream().findFirst().orElseThrow(() -> ApiV1Exception.of(ErrorCode.LEASE_INVALID));
        if (failed) {
            db.sql("UPDATE vehicle_input_corrections SET status='FAILED',error_code='CORRECTION_FAILED',lease_token=NULL WHERE id=?").param(id).update();
            return;
        }
        byte[] body = decodePng(png);
        UUID owner = (UUID) row.get("player_id"), file = UUID.randomUUID();
        String storageKey = storage.sourceKey(owner, file, "png");
        storage.write(storageKey, body, "image/png");
        // Rollbacks remove only our own new object; never the user's source.
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCompletion(int status) {
                        if (status != STATUS_COMMITTED) storage.delete(storageKey);
                    }
                });
        String checksum;
        try { checksum = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(body)); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        db.sql("""
                INSERT INTO uploaded_files(id,uploader_player_id,purpose,storage_key,mime_type,size_bytes,checksum,width_px,height_px,scan_status,created_at,finalized_at,expires_at)
                SELECT ?,?,'GENERATION_SOURCE',?,'image/png',?,?,768,768,'CLEAN',now(),now(),expires_at
                FROM uploaded_files WHERE id=?
                """).params(file, owner, storageKey, (long) body.length, checksum, row.get("source_file_id")).update();
        db.sql("UPDATE vehicle_input_corrections SET status='SUCCEEDED',output_file_id=?,lease_token=NULL WHERE id=?").params(file, id).update();
    }

    static byte[] decodePng(String text) {
        if (text == null || text.length() > 4_000_000) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        try {
            byte[] data = Base64.getDecoder().decode(text);
            var probe = ImageProbe.probe(data).orElseThrow();
            if (!"image/png".equals(probe.mimeType()) || probe.widthPx()!=768 || probe.heightPx()!=768) throw new IllegalArgumentException();
            if (ImageIO.read(new ByteArrayInputStream(data)) == null) throw new IllegalArgumentException();
            return data;
        } catch (Exception e) { throw ApiV1Exception.of(ErrorCode.UNSUPPORTED_IMAGE); }
    }
}
