package com.ssafy.seoulisland.vehicle;

import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.generation.*;
import com.ssafy.seoulisland.generation.validation.GlbValidator;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Optional, bounded observations on server-measured facts; never a generation gate. */
@Service
public class VehicleQualityWarnings {
    public static final String VERSION="vehicle-warnings-v1";
    static final double MIN_EXTENT_SHARE=.1, SEAT_MARGIN=.5;
    static final int MAX_REPORT_CHARS=262144;
    private final ObjectMapper json;
    private final boolean enabled;
    private final Set<String> players;
    @Value("${app.vehicle-quality.public-enabled:false}") private boolean publicEnabled;
    public VehicleQualityWarnings(ObjectMapper json,
            @Value("${app.vehicle-quality.warnings-enabled:false}") boolean enabled,
            @Value("${app.vehicle-quality.player-ids:}") String players) {
        this.json=json; this.enabled=enabled;
        this.players=Arrays.stream((players==null?"":players).split(",")).map(String::trim).filter(s->!s.isBlank()).collect(java.util.stream.Collectors.toUnmodifiableSet());
    }
    public boolean allows(UUID player) { return enabled && player!=null && (publicEnabled || players.contains(player.toString())); }

    public Map<String,Object> forJob(GenerationJob job, GlbValidator.Report required) {
        if (!allows(job.getRequesterPlayer().getId()) || job.getJobType()!=JobType.IMAGE_TO_VEHICLE) return null;
        try { return dimensions(required, job.getGenerationMode(), "SERVER_GLB_VALIDATION"); }
        catch(RuntimeException e) { return result("UNAVAILABLE",job.getGenerationMode(),"CHECK_ERROR", "SERVER_GLB_VALIDATION"); }
    }

    public static Map<String,Object> dimensions(GlbValidator.Report required, GenerationMode mode, String source) {
        if (required==null) return result("UNAVAILABLE",mode,"MISSING_REQUIRED_REPORT",source);
        if (!required.passed()) return result("NOT_RUN",mode,"REQUIRED_VALIDATION_FAILED",source);
        if (mode==GenerationMode.LEGACY) return result("NOT_APPLICABLE",mode,"LEGACY_POLICY",source);
        if (mode!=GenerationMode.GAME_DESIGN && mode!=GenerationMode.REALISTIC_PHOTO) return result("UNAVAILABLE",mode,"UNKNOWN_MODE",source);
        var m=required.measured();
        if (m==null || !positive(m.widthM()) || !positive(m.heightM()) || !positive(m.lengthM())) return result("UNAVAILABLE",mode,"MISSING_MEASUREMENTS",source);
        double low=Math.min(m.widthM(),Math.min(m.heightM(),m.lengthM())), high=Math.max(m.widthM(),Math.max(m.heightM(),m.lengthM()));
        double share=low/high;
        boolean thin=share<MIN_EXTENT_SHARE-1e-9;
        Map<String,Object> out=result(thin?"WARNING":"OK",mode,thin?"VERY_THIN_BOUNDS":null,source);
        out.put("checks",List.of("extentRatio"));
        out.put("measurements",Map.of("minExtentShare",share));
        out.put("thresholds",Map.of("minExtentShare",MIN_EXTENT_SHARE));
        return out;
    }
    private static boolean positive(Double d) { return d!=null && Double.isFinite(d) && d>0; }
    public static Map<String,Object> unavailable(GenerationMode mode) { return result("UNAVAILABLE",mode,"CHECK_ERROR","SERVER_GLB_VALIDATION"); }
    private static Map<String,Object> result(String status, GenerationMode mode, String code, String source) {
        Map<String,Object> out=new LinkedHashMap<>();
        out.put("schemaVersion",1); out.put("policyVersion",VERSION); out.put("status",status);
        out.put("mode",mode==null?"UNKNOWN":mode.name()); out.put("source",source);
        out.put("codes",code==null?List.of():List.of(code)); out.put("checks",List.of());
        out.put("notMeasured",List.of("fragmentation","silhouetteSimilarity","colourFidelity","seatSurfaceIntersection","humanSatisfaction"));
        return out;
    }

    /** Saved seat metadata is per owned instance. Never write it onto a shared artifact. */
    public Object seat(String appearance, GenerationMode mode) {
        try {
            if(mode==GenerationMode.LEGACY) return result("NOT_APPLICABLE",mode,"LEGACY_POLICY","SAVED_SEAT");
            if(mode!=GenerationMode.GAME_DESIGN && mode!=GenerationMode.REALISTIC_PHOTO) return result("UNAVAILABLE",mode,"UNKNOWN_MODE","SAVED_SEAT");
            if (appearance==null || appearance.length()>MAX_REPORT_CHARS) return result("UNAVAILABLE",mode,"INVALID_SEAT_METADATA","SAVED_SEAT");
            JsonNode node=json.readTree(appearance).get("seat");
            if (node==null || node.isNull()) return result("NOT_APPLICABLE",mode,"AUTOMATIC_SEAT","SAVED_SEAT");
            var seat=VehicleSeat.read(node);
            if(seat==null) return result("UNAVAILABLE",mode,"INVALID_SEAT_METADATA","SAVED_SEAT");
            var p=seat.position();
            double outside=Math.max(Math.max(Math.abs(p.get(0))-.5,Math.abs(p.get(2))-.5),Math.max(-p.get(1),p.get(1)-1));
            var out=result(outside>SEAT_MARGIN?"WARNING":"OK",mode,outside>SEAT_MARGIN?"SEAT_FAR_FROM_BOUNDS":null,"SAVED_SEAT");
            out.put("checks",List.of("normalizedSeatBounds")); out.put("thresholds",Map.of("extraBodySpan",SEAT_MARGIN));
            return out;
        } catch(RuntimeException e) { return result("UNAVAILABLE",mode,"INVALID_SEAT_METADATA","SAVED_SEAT"); }
    }

    /** Archived mesh measurements are never a fresh inspection of edited visual settings. */
    public Object visual(String appearance,GenerationMode mode) {
        if(mode==GenerationMode.LEGACY) return result("NOT_APPLICABLE",mode,"LEGACY_POLICY","SAVED_VISUAL");
        if(mode!=GenerationMode.GAME_DESIGN && mode!=GenerationMode.REALISTIC_PHOTO)
            return result("UNAVAILABLE",mode,"UNKNOWN_MODE","SAVED_VISUAL");
        try {
            if(appearance==null || appearance.isBlank()) return result("NOT_APPLICABLE",mode,"ORIGINAL_VISUAL","SAVED_VISUAL");
            if(appearance.length()>MAX_REPORT_CHARS) return result("UNAVAILABLE",mode,"INVALID_EDIT_METADATA","SAVED_VISUAL");
            var value=VehicleAppearance.parseWrite(json.readTree(appearance),json);
            return value.primary()!=null || value.visual()!=null || !VehicleAppearance.WHEELS_AUTO.equals(value.wheels())
                ? result("UNAVAILABLE",mode,"VISUAL_EDITS_NOT_INSPECTED","SAVED_VISUAL")
                : result("NOT_APPLICABLE",mode,"ORIGINAL_VISUAL","SAVED_VISUAL");
        } catch(RuntimeException e) { return result("UNAVAILABLE",mode,"INVALID_EDIT_METADATA","SAVED_VISUAL"); }
    }

    /** New reports are archived; pre-feature reports may reuse archived server measurements explicitly. */
    public Object stored(String raw, GenerationMode mode) {
        try {
            if (raw==null || raw.length()>MAX_REPORT_CHARS) return result("UNAVAILABLE",mode,"REPORT_TOO_LARGE_OR_MISSING","ARCHIVE");
            JsonNode root=json.readTree(raw), stored=root.get("qualityWarnings");
            if (!root.path("passed").isBoolean()) return result("UNAVAILABLE",mode,"MISSING_REQUIRED_REPORT","ARCHIVE");
            if (!root.path("passed").asBoolean()) return result("NOT_RUN",mode,"REQUIRED_VALIDATION_FAILED","ARCHIVE");
            if (stored!=null) {
                if (!stored.isObject() || stored.path("schemaVersion").asInt()!=1 || !VERSION.equals(stored.path("policyVersion").asText())
                        || mode==null || !mode.name().equals(stored.path("mode").asText())
                        || !stored.path("codes").isArray() || !stored.path("checks").isArray()
                        || !Set.of("OK","WARNING","NOT_APPLICABLE","UNAVAILABLE").contains(stored.path("status").asText())
                        || (stored.path("status").asText().equals("OK") && !stored.path("codes").isEmpty())
                        || (stored.path("status").asText().equals("WARNING") && stored.path("codes").isEmpty()))
                    return result("UNAVAILABLE",mode,"UNSUPPORTED_REPORT_VERSION","ARCHIVE");
                for(JsonNode code:stored.path("codes")) if(!code.isString()) return result("UNAVAILABLE",mode,"UNSUPPORTED_REPORT_VERSION","ARCHIVE");
                return stored;
            }
            JsonNode m=root.path("measured");
            var measured=new GlbValidator.Measured(null,null,null,null,null,null,metric(m,"widthM"),metric(m,"heightM"),metric(m,"lengthM"),null,null);
            return dimensions(new GlbValidator.Report(root.path("passed").asBoolean(),List.of(),List.of(),measured),mode,"ARCHIVED_SERVER_MEASUREMENTS");
        } catch(RuntimeException e) { return result("UNAVAILABLE",mode,"CHECK_ERROR","ARCHIVE"); }
    }
    private static Double metric(JsonNode node,String key) { return node.path(key).isNumber()?node.path(key).asDouble():null; }

    /** Ordinary generation detail remains unchanged except this independent, owner-only field. */
    public JsonNode forViewer(String raw, UUID owner, GenerationMode mode) {
        JsonNode node=raw==null || raw.isBlank()?json.createObjectNode():json.readTree(raw);
        if (node instanceof tools.jackson.databind.node.ObjectNode obj) {
            obj.remove("qualityWarnings");
            if(allows(owner)) obj.set("qualityWarnings",json.valueToTree(stored(raw,mode)));
        }
        return node;
    }
}
