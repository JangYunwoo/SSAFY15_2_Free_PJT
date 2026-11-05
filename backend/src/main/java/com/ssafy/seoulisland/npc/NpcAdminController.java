package com.ssafy.seoulisland.npc;

import com.ssafy.seoulisland.admin.AdminWrite;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 관리자: NPC 를 대답해 주는 GPU PC 들과 대화 자리 · 운영 숫자 · 운영 모드 · 대사 신고.
 *
 * <pre>
 * GET /api/v1/admin/npc/relays → { capacity, used, waiting, breaker, control, relays: [{ name, kinds, gpu, vramUsedMb, vramTotalMb, slots, chatMs, voiceMs, healthy }] }
 * GET /api/v1/admin/npc/stats  → { since, now, turns, mode: { talk, rest, talkRatio }, fallback: { rest, fallback, ratio }, llmFallback,
 *                                  refusals: { presses, refused, rate, byCondition: [{ note, count, rate }] },
 *                                  conversations: { count, avgTurns }, latency: { llm: { count, avgMs } … }, npcs: { code: 말 수 } }
 * GET /api/v1/admin/npc/ops?npc=&amp;mode=&amp;hours=24 → { ops, status, reports, duplicateRewards, alerts: [{ level, code, message }] }   (6단계)
 * POST /api/v1/admin/npc/control { mode: auto|notes|off, reason } → status   (6단계, 감사 기록 NPC_CONTROL)
 * GET /api/v1/admin/npc/reports?limit=100&amp;npc=&amp;handled= → { reports: [{ id, nickname, npc, mode, noteId, speech, reason, at, handledAt, resolution }] }
 * POST /api/v1/admin/npc/reports/{id}/resolve { resolution: fixed|ignored|watch, reason } → { ok }   (6단계, 감사 기록 NPC_REPORT_RESOLVE)
 * GET /api/v1/admin/npc/voices → { voices: { code: { sample, settings, revision, customized } } }
 * PUT /api/v1/admin/npc/voices/{code} { settings, revision, reason } → 저장값 (revision 충돌은 409)
 * POST /api/v1/admin/npc/voice-preview { code, text?, settings? } → audio/wav (TTS 없으면 503)
 * </pre>
 * capacity 가 null 이면 제한 없음 (이 서버가 로컬 Ollama 를 직접 부름). 숫자는 서버 메모리 집계 ({@code npc.turn} 로그와 같은 값,
 * 다시 켜면 0 부터). 화면에는 시스템 프롬프트 · 비밀값 · 플레이어 대화 원문을 보내지 않는다 (신고 대사 · 사유는 저장할 때 가림, 3단계).
 */
@RestController
public class NpcAdminController {

    /** 경고 기준 (6단계 알림 기준) */
    static final double FAIL_RATE_ALERT = 0.05;
    static final long FIRST_P95_ALERT_MS = 5000;
    static final double FALLBACK_SURGE = 0.3;
    static final long REPORT_SURGE_PER_HOUR = 5;
    /** 숫자가 이보다 적으면 비율 경고를 내지 않는다 (말 몇 번으로 5% 가 넘지 않게) */
    static final long MIN_TURNS = 20;

    private final AdminGuard admins;
    private final NpcChatService chat;
    private final ObjectProvider<NpcRelay> relay;
    private final AdminAuditLog audit;
    private final NpcVoice voice;
    private final NpcVoiceSettings voiceSettings;
    private final NpcVoiceCandidates voiceCandidates = new NpcVoiceCandidates(java.time.Clock.systemUTC());

    public NpcAdminController(AdminGuard admins, NpcChatService chat, ObjectProvider<NpcRelay> relay, AdminAuditLog audit, NpcVoice voice, NpcVoiceSettings voiceSettings) {
        this.admins = admins;
        this.chat = chat;
        this.relay = relay;
        this.audit = audit;
        this.voice = voice;
        this.voiceSettings = voiceSettings;
    }

    /** 주민 생각 (설계 ai-npc-world S7 · S8) — 없으면(시험) 일지 빈 목록 */
    private NpcBrain brain;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void brain(NpcBrain brain) {
        this.brain = brain;
    }

    /**
     * 주민 생각 일지 (설계 ai-npc-world 8-5, S8): AI 가 주민마다 다음 할 일을 고른 기록 — 본 후보 · 고른 것 · 이유 · 심판 결과(applied · kept ·
     * rejected:* · error:*). 최신 먼저 · 서버 메모리 200줄. 관리자만
     */
    @GetMapping("/api/v1/admin/npc/brain")
    public Map<String, Object> brain(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("enabled", brain != null && brain.enabled());
        out.put("idle", chat.idle());
        out.put("log", brain == null ? List.of() : brain.log());
        return out;
    }

    public record BrainRequest(Boolean enabled, String reason) {
    }

    /** 주민 생각 켜고 끄기 (끄면 알고리즘 계획표만). 관리자만 · CSRF · 사유 · 감사 기록 */
    @AdminWrite("NPC_BRAIN")
    @PostMapping("/api/v1/admin/npc/brain")
    @Transactional
    public Map<String, Object> brainSwitch(@CurrentPlayer PlayerPrincipal me, @RequestBody BrainRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        boolean on = req != null && Boolean.TRUE.equals(req.enabled());
        if (brain != null) {
            brain.enabled(on);
        }
        audit.record(me.playerId(), "NPC_BRAIN", "npc", "brain", reason, Map.of("enabled", on));
        return brain(me);
    }

    /** 목소리 시험 글 최대 길이 (4번 작업 2단계) */
    static final int PREVIEW_MAX = 80;

    /** 목소리 시험 요청. text가 없으면 기본 문장, settings가 없으면 저장된 설정을 사용한다. */
    public record VoicePreviewRequest(String code, String text, tools.jackson.databind.JsonNode settings) {
    }

    /**
     * 관리자 전용 서버 음성 미리 듣기. 초안 디자인을 전달하면 저장하지 않고 합성한다.
     * 모르는 주민은 404, 80자 초과 또는 잘못된 설정은 400, 음성 사용 불가는 503이다.
     */
    @AdminWrite(value = "NPC_VOICE_PREVIEW", audited = false)
    @PostMapping("/api/v1/admin/npc/voice-preview")
    public ResponseEntity<byte[]> voicePreview(@CurrentPlayer PlayerPrincipal me, @RequestBody VoicePreviewRequest req) {
        admins.require(me.accountId());
        NpcVoices.Profile p = NpcVoices.find(req == null ? null : req.code())
                .orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "목소리 프로필이 없는 주민이에요."));
        String text = req.text() == null || req.text().isBlank() ? p.sample() : req.text().strip();
        if (text.length() > PREVIEW_MAX) {
            throw new ApiProblem(400, "INVALID_MESSAGE", "시험 글은 " + PREVIEW_MAX + "자까지예요.");
        }
        if (req.settings() != null && !req.settings().isNull() && !NpcVoiceSettings.supports(req.code())) {
            throw new ApiProblem(404, "NPC_NOT_FOUND", "목소리 설정을 지원하지 않는 주민이에요.");
        }
        var selected = req.settings() == null || req.settings().isNull() ? voiceSettings.customized(req.code())
                : new NpcVoiceSettings.Voice(NpcVoiceSettings.parse(req.settings()), null);
        byte[] wav = previewWav(req.code(), text, p, selected);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType("audio/wav")).body(wav);
    }

    private byte[] previewWav(String code, String text, NpcVoices.Profile profile, NpcVoiceSettings.Voice selected) {
        var design = selected == null ? null : selected.settings();
        double speed = design == null ? profile.server().speed() : design.speed();
        double pitch = profile.server().pitch();
        byte[] wav;
        try {
            wav = selected != null && selected.reference() != null
                    ? voice.speakReference(code, text, speed, pitch, selected.reference())
                    : voice.speak(code, text, speed, pitch, design);
        } catch (NpcVoice.NpcVoiceException e) {
            wav = null;
        }
        if (wav == null) {
            throw new ApiProblem(503, "NPC_VOICE_UNAVAILABLE", "목소리 서비스가 꺼져 있어요.");
        }
        return wav;
    }

    public record VoiceCandidateRequest(tools.jackson.databind.JsonNode variant) { }
    public record VoiceCandidateResponse(UUID id, String text, String audio) { }

    @AdminWrite(value = "NPC_VOICE_PREVIEW", audited = false)
    @PostMapping("/api/v1/admin/npc/voices/{code}/candidates")
    public ResponseEntity<VoiceCandidateResponse> voiceCandidate(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody VoiceCandidateRequest req) {
        admins.require(me.accountId());
        var profile = NpcVoiceSettings.profile(code);
        int variant = (int) NpcVoiceSettings.integer(req == null ? null : req.variant(), 2);
        var design = NpcVoiceCandidates.design(code, variant);
        var wav = previewWav(code, NpcVoiceCandidates.TEXT, profile, new NpcVoiceSettings.Voice(design, null));
        UUID id = voiceCandidates.put(me.accountId(), code, design, wav);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new VoiceCandidateResponse(
                id, NpcVoiceCandidates.TEXT, java.util.Base64.getEncoder().encodeToString(wav)));
    }

    public record VoiceSaveRequest(tools.jackson.databind.JsonNode settings, tools.jackson.databind.JsonNode revision, String reason, UUID candidateId) { }

    @GetMapping("/api/v1/admin/npc/voices")
    public Map<String, Object> voices(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, NpcVoiceSettings.Entry> voices = new LinkedHashMap<>();
        NpcVoiceSettings.supportedCodes().forEach(code -> voices.put(code, voiceSettings.get(code)));
        return Map.of("voices", voices);
    }

    @AdminWrite("NPC_VOICE_SETTINGS")
    @PutMapping("/api/v1/admin/npc/voices/{code}")
    @Transactional
    public NpcVoiceSettings.Entry saveVoice(@CurrentPlayer PlayerPrincipal me, @PathVariable String code, @RequestBody VoiceSaveRequest req) {
        admins.require(me.accountId());
        String reason = com.ssafy.seoulisland.admin.AdminReason.require(req == null ? null : req.reason());
        boolean manual = req.settings() != null && !req.settings().isNull();
        if (manual == (req.candidateId() != null)) {
            throw new ApiProblem(400, "INVALID_VOICE_SETTINGS", "수동 설정이나 목소리 후보 중 하나를 선택해 주세요.");
        }
        long revision = NpcVoiceSettings.integer(req.revision(), Long.MAX_VALUE);
        var before = voiceSettings.get(code);
        if (before.revision() != revision) throw new ApiProblem(409, "VOICE_SETTINGS_CONFLICT", "목소리 설정이 변경되었어요. 다시 불러와 주세요.");
        var candidate = manual ? null : voiceCandidates.get(me.accountId(), code, req.candidateId());
        var entry = manual ? voiceSettings.save(code, NpcVoiceSettings.parse(req.settings()), revision)
                : voiceSettings.save(code, candidate.settings(), revision, candidate.reference());
        audit.record(me.playerId(), "NPC_VOICE_SETTINGS", "npc", code, reason, Map.of("before", before, "after", entry));
        return entry;
    }

    @GetMapping("/api/v1/admin/npc/relays")
    public Map<String, Object> relays(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, Object> m = new LinkedHashMap<>(chat.seatStatus());
        NpcRelay r = relay.getIfAvailable();
        m.put("relays", r == null ? List.of() : r.relayList());
        return m;
    }

    @GetMapping("/api/v1/admin/npc/stats")
    public Map<String, Object> stats(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return chat.stats().snapshot();
    }

    /** 운영 화면 한 장 (6단계): 숫자 · 상태 · 신고 수 · 중복 보상 · 경고. hours 는 1~24 */
    @GetMapping("/api/v1/admin/npc/ops")
    public Map<String, Object> ops(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String npc,
            @RequestParam(required = false) String mode, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        if (npc != null && (npc.isBlank() || NpcPersonas.find(npc).isEmpty())) {
            npc = null;
        }
        if (mode != null && !List.of("llm", "notes", "fallback", "error").contains(mode)) {
            mode = null;
        }
        Duration window = Duration.ofHours(Math.max(1, Math.min(24, hours)));
        Map<String, Object> ops = chat.stats().ops(npc, mode, window);
        Map<String, Object> status = status();
        Instant now = Instant.now();
        Map<String, Long> reports = chat.reports().countByNpc(now.minus(window));
        long reportsLastHour = chat.reports().countByNpc(now.minus(Duration.ofHours(1))).values().stream().mapToLong(Long::longValue).sum();
        long duplicates = chat.requests().duplicateRewards(now.minus(window));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ops", ops);
        out.put("status", status);
        out.put("reports", reports);
        out.put("reportsLastHour", reportsLastHour);
        out.put("duplicateRewards", duplicates);
        out.put("alerts", alerts(ops, status, reportsLastHour, duplicates));
        return out;
    }

    /** 지금 상태: 운영 모드 · 차단기 · 자리 · 릴레이 · 줄 · 모델 */
    private Map<String, Object> status() {
        return new NpcOpsStatus(chat, relay).status();
    }

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> alerts(Map<String, Object> ops, Map<String, Object> status, long reportsLastHour, long duplicates) {
        List<Map<String, Object>> out = new ArrayList<>();
        Map<String, Object> t = (Map<String, Object>) ops.get("total");
        long turns = ((Number) t.get("turns")).longValue();
        double fail = ((Number) t.get("failRate")).doubleValue();
        long p95 = ((Number) t.get("firstP95")).longValue();
        if (duplicates > 0) {
            out.add(alert("critical", "DUPLICATE_REWARD", "같은 부탁에 냥이 두 번 넘게 나간 부탁 " + duplicates + "건 — 원장 확인"));
        }
        if ("off".equals(status.get("control"))) {
            out.add(alert("warn", "NPC_OFF", "주민 대화가 꺼져 있어요 (화면은 고정 대사)"));
        } else if ("notes".equals(status.get("control"))) {
            out.add(alert("info", "NOTES_ONLY", "LLM 이 꺼져 있어요 — 모두 쉬는 모드 노트로 대답"));
        }
        if (Boolean.TRUE.equals(status.get("relayMode")) && ((Number) status.getOrDefault("relayCount", 0)).intValue() == 0) {
            out.add(alert("critical", "RELAY_OFFLINE", "붙은 GPU 릴레이가 없어요 — 대화는 쉬는 모드 노트로"));
        }
        if (NpcBreaker.OPEN.equals(status.get("breaker"))) {
            out.add(alert("critical", "LLM_BREAKER_OPEN", "LLM 이 잇달아 실패해 잠깐 멈췄어요 (30초 뒤 다시 시험)"));
        }
        if (status.get("queue") instanceof Number q && ((Number) q).intValue() >= NpcRelay.QUEUE_MAX * 0.8) {
            out.add(alert("warn", "QUEUE_FULL", "릴레이 줄이 " + q + " / " + NpcRelay.QUEUE_MAX + " — 곧 쉬는 모드로 넘어가요"));
        }
        if (turns >= MIN_TURNS && fail > FAIL_RATE_ALERT) {
            out.add(alert("critical", "FAIL_RATE", "대화 최종 실패율 " + Math.round(fail * 1000) / 10.0 + "% (> 5%)"));
        }
        if (turns >= MIN_TURNS && p95 > FIRST_P95_ALERT_MS) {
            out.add(alert("warn", "SLOW_P95", "첫 답변 p95 " + p95 + "ms (> 5초)"));
        }
        Map<String, Object> hour = (Map<String, Object>) ops.get("lastHour");
        double hourRate = ((Number) hour.get("fallbackRate")).doubleValue();
        double dayRate = ((Number) t.get("fallbackRate")).doubleValue();
        if (((Number) hour.get("turns")).longValue() >= MIN_TURNS && hourRate > FALLBACK_SURGE && hourRate > dayRate * 2) {
            out.add(alert("warn", "FALLBACK_SURGE", "최근 1시간 fallback " + Math.round(hourRate * 100) + "% (전체 " + Math.round(dayRate * 100) + "%)"));
        }
        if (reportsLastHour >= REPORT_SURGE_PER_HOUR) {
            out.add(alert("warn", "REPORT_SURGE", "최근 1시간 대사 신고 " + reportsLastHour + "건"));
        }
        return out;
    }

    private static Map<String, Object> alert(String level, String code, String message) {
        return Map.of("level", level, "code", code, "message", message);
    }

    /** 운영 모드 바꾸기 요청: mode auto · notes · off, reason 운영 사유 (감사 기록, 2자 이상) */
    public record ControlRequest(String mode, String reason) {
    }

    /** 운영 모드 바꾸기 (6단계 kill switch). 관리자만 · CSRF (SecurityConfig /api/v1/admin/**) · 사유 필수 · admin_actions 감사 기록 */
    @AdminWrite("NPC_CONTROL")
    @PostMapping("/api/v1/admin/npc/control")
    @Transactional
    public Map<String, Object> control(@CurrentPlayer PlayerPrincipal me, @RequestBody ControlRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        String before = chat.control(req.mode());
        audit.record(me.playerId(), "NPC_CONTROL", "npc", "control", reason, Map.of("from", before, "to", req.mode()));
        return status();
    }

    @GetMapping("/api/v1/admin/npc/reports")
    public Map<String, Object> reports(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "100") int limit,
            @RequestParam(required = false) String npc, @RequestParam(required = false) Boolean handled) {
        admins.require(me.accountId());
        List<Map<String, Object>> out = new ArrayList<>();
        for (NpcReportStore.Report r : chat.reports().recent(Math.max(1, Math.min(500, limit)), npc == null || npc.isBlank() ? null : npc, handled)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id());
            m.put("nickname", r.nickname());
            m.put("npc", r.npc());
            m.put("name", NpcPeople.find(r.npc()).map(NpcPeople.Person::name).orElse(r.npc()));
            m.put("mode", r.mode());
            m.put("noteId", r.noteId());
            m.put("speech", r.speech());
            m.put("reason", r.reason());
            m.put("at", r.at().toString());
            m.put("handledAt", r.handledAt() == null ? null : r.handledAt().toString());
            m.put("resolution", r.resolution());
            out.add(m);
        }
        return Map.of("reports", out);
    }

    /** 신고 처리 요청: resolution fixed · ignored · watch, reason 처리 메모 (감사 기록) */
    public record ResolveRequest(String resolution, String reason) {
    }

    @AdminWrite("NPC_REPORT_RESOLVE")
    @PostMapping("/api/v1/admin/npc/reports/{id}/resolve")
    @Transactional
    public Map<String, Object> resolve(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody ResolveRequest req) {
        admins.require(me.accountId());
        String resolution = req == null ? null : req.resolution();
        if (resolution == null || !NpcReportStore.RESOLUTIONS.contains(resolution)) {
            throw new ApiProblem(400, "INVALID_RESOLUTION", "처리 결과는 fixed · ignored · watch 중 하나예요.");
        }
        String reason = reason(req.reason());
        if (!chat.reports().resolve(id, me.playerId(), resolution)) {
            // 이미 처리된 신고: 200 changed:false + 그때 결과, 감사 없음 (9번 2-c). 없는 신고는 404
            NpcReportStore.Report done = chat.reports().find(id)
                    .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "없는 신고예요."));
            com.ssafy.seoulisland.admin.AdminAuditLog.noChange();
            Map<String, Object> same = new java.util.LinkedHashMap<>();
            same.put("ok", true);
            same.put("changed", false);
            same.put("resolution", done.resolution());
            return same;
        }
        audit.record(me.playerId(), "NPC_REPORT_RESOLVE", "npc_report", id, reason, Map.of("resolution", resolution));
        return Map.of("ok", true, "changed", true, "resolution", resolution);
    }

    private static String reason(String reason) {
        return com.ssafy.seoulisland.admin.AdminReason.require(reason);
    }
}
