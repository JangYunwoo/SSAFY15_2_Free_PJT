package com.ssafy.seoulisland.vehicle;

import java.util.*;
import tools.jackson.databind.JsonNode;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/** Explicit, versioned GLB roles only. Names, colours and geometry are never semantic evidence. */
public final class VehicleVisual {
    private VehicleVisual() { }
    public static final String MATERIAL_ROLE = "material-role-v1";
    public record Config(int schemaVersion, double wheelScale, List<String> hiddenParts) { }
    public record Capability(List<String> bodyMaterials, List<String> wheelNodes, Map<String,String> parts) {
        public static final Capability NONE = new Capability(List.of(),List.of(),Map.of());
    }
    private static boolean id(String s) { return s.matches("[a-z][a-z0-9_-]{0,39}"); }
    private static ApiV1Exception invalid() {
        return ApiV1Exception.of(ErrorCode.INVALID_APPEARANCE,"외형 값 또는 명시된 부품 정보를 확인하지 못했습니다.");
    }
    public static Config parse(JsonNode n) {
        if(n==null || n.isNull()) return null;
        if(!n.isObject() || n.size()!=3 || !n.path("schemaVersion").isInt() || n.path("schemaVersion").asInt()!=1
            || !n.path("wheelScale").isNumber() || !Double.isFinite(n.path("wheelScale").asDouble())
            || n.path("wheelScale").asDouble()<.5 || n.path("wheelScale").asDouble()>1.5
            || !n.path("hiddenParts").isArray() || n.path("hiddenParts").size()>16) throw invalid();
        List<String> hidden=new ArrayList<>();
        for(JsonNode part:n.path("hiddenParts")) {
            if(!part.isString() || !id(part.asText()) || hidden.contains(part.asText())) throw invalid();
            hidden.add(part.asText());
        }
        Collections.sort(hidden);
        return n.path("wheelScale").asDouble()==1 && hidden.isEmpty() ? null : new Config(1,n.path("wheelScale").asDouble(),List.copyOf(hidden));
    }
    public static Config read(JsonNode n) { try { return parse(n); } catch(RuntimeException e) { return null; } }
    public static void requireSupported(Config value, Capability cap) {
        if(value==null) return;
        if(value.wheelScale()!=1 && cap.wheelNodes().isEmpty()) throw unsupported("바퀴 mesh가 명시적으로 식별되지 않았습니다.");
        if(!cap.parts().keySet().containsAll(value.hiddenParts())) throw unsupported("요청한 기존 부품을 식별할 수 없습니다.");
    }
    public static ApiV1Exception unsupported(String reason) { return ApiV1Exception.of(ErrorCode.APPEARANCE_NOT_SUPPORTED,reason); }

    /** Called only on the server's already-parsed GLB; malformed new role metadata fails validation. */
    public static Capability fromGlb(JsonNode root) {
        List<String> body=new ArrayList<>(), wheels=new ArrayList<>(); Map<String,String> parts=new LinkedHashMap<>();
        Set<String> ids=new HashSet<>();
        Set<Integer> active=new HashSet<>(), usedMaterials=new HashSet<>();
        for(JsonNode index:root.path("scenes").path(root.path("scene").asInt(0)).path("nodes")) visit(root,index.asInt(-1),active);
        for(Integer index:active) for(JsonNode primitive:root.path("meshes").path(root.path("nodes").path(index).path("mesh").asInt(-1)).path("primitives"))
            usedMaterials.add(primitive.path("material").asInt(-1));
        int materialIndex=0;
        for(JsonNode material:root.path("materials")) {
            JsonNode tag=material.path("extras").get("seoulislandEdit");
            if(tag==null) { materialIndex++; continue; }
            String name=tag(tag,ids);
            if(!usedMaterials.contains(materialIndex) || !"body".equals(tag.path("role").asText()) || !"OPAQUE".equals(material.path("alphaMode").asText("OPAQUE"))
                || material.path("extensions").has("KHR_materials_transmission")) throw invalid();
            body.add(name);
            materialIndex++;
        }
        int nodeIndex=0;
        for(JsonNode node:root.path("nodes")) {
            JsonNode tag=node.path("extras").get("seoulislandEdit");
            if(tag!=null) {
                String name=tag(tag,ids), role=tag.path("role").asText();
                if(!active.contains(nodeIndex) || !node.path("mesh").isInt() || node.path("mesh").asInt()<0 || node.path("mesh").asInt()>=root.path("meshes").size()
                    || (node.has("children") && (!node.path("children").isArray() || !node.path("children").isEmpty())) || node.has("skin")) throw invalid();
                JsonNode primitives=root.path("meshes").path(node.path("mesh").asInt()).path("primitives");
                if(!primitives.isArray() || primitives.size()!=1 || root.path("accessors").path(primitives.path(0).path("attributes").path("POSITION").asInt(-1)).path("count").asInt(0)<=0) throw invalid();
                for(JsonNode animation:root.path("animations")) for(JsonNode channel:animation.path("channels"))
                    if(channel.path("target").path("node").asInt(-1)==nodeIndex) throw invalid();
                if("wheel".equals(role)) wheels.add(name);
                else if("part".equals(role)) parts.put(name,tag.path("label").asText(name));
                else throw invalid();
            }
            nodeIndex++;
        }
        if(body.size()>16 || wheels.size()>16 || parts.size()>16) throw invalid();
        // Existing required bounds validation measures baked vehicle-local POSITION.
        // This new static-role contract therefore requires baked node transforms;
        // it never expands the old parser's transform/animation support implicitly.
        if(!ids.isEmpty()) {
            if(!root.path("animations").isMissingNode() && !root.path("animations").isEmpty()) throw invalid();
            for(JsonNode node:root.path("nodes")) {
                identity(node.path("translation"),new double[]{0,0,0});
                identity(node.path("scale"),new double[]{1,1,1});
                identity(node.path("rotation"),new double[]{0,0,0,1});
                identity(node.path("matrix"),new double[]{1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1});
            }
        }
        return new Capability(List.copyOf(body),List.copyOf(wheels),Collections.unmodifiableMap(parts));
    }
    private static void identity(JsonNode n,double[] expected) {
        if(n.isMissingNode()) return;
        if(!n.isArray() || n.size()!=expected.length) throw invalid();
        for(int i=0;i<expected.length;i++) if(!n.path(i).isNumber() || !Double.isFinite(n.path(i).asDouble()) || Math.abs(n.path(i).asDouble()-expected[i])>1e-9) throw invalid();
    }
    private static void visit(JsonNode root,int index,Set<Integer> active) {
        Deque<Integer> pending=new ArrayDeque<>(); pending.push(index);
        while(!pending.isEmpty()) {
            int next=pending.pop();
            if(next<0 || next>=root.path("nodes").size() || !active.add(next)) continue;
            for(JsonNode child:root.path("nodes").path(next).path("children")) pending.push(child.asInt(-1));
        }
    }
    private static String tag(JsonNode tag,Set<String> ids) {
        if(!tag.isObject() || !tag.path("schemaVersion").isInt() || tag.path("schemaVersion").asInt()!=1
            || !tag.path("id").isString() || !id(tag.path("id").asText()) || !ids.add(tag.path("id").asText())
            || !tag.path("role").isString() || tag.properties().stream().anyMatch(e->!Set.of("schemaVersion","id","role","label").contains(e.getKey()))
            || (tag.has("label") && (!tag.path("label").isString() || tag.path("label").asText().isBlank() || tag.path("label").asText().length()>40))) throw invalid();
        return tag.path("id").asText();
    }
    /** Only server-verified validation reports are copied into the instance capability. */
    public static Capability readCapability(JsonNode n) {
        try {
            if(n==null || !n.isObject() || !n.path("bodyMaterials").isArray() || !n.path("wheelNodes").isArray() || !n.path("parts").isObject()) return Capability.NONE;
            List<String> body=new ArrayList<>(), wheels=new ArrayList<>(); Map<String,String> parts=new LinkedHashMap<>();
            for(JsonNode v:n.path("bodyMaterials")) { if(!v.isString() || !id(v.asText())) return Capability.NONE; body.add(v.asText()); }
            for(JsonNode v:n.path("wheelNodes")) { if(!v.isString() || !id(v.asText())) return Capability.NONE; wheels.add(v.asText()); }
            if(n.path("parts").isObject()) for(var entry:n.path("parts").properties()) {
                if(!id(entry.getKey()) || !entry.getValue().isString() || entry.getValue().asText().length()>40) return Capability.NONE;
                parts.put(entry.getKey(),entry.getValue().asText());
            }
            if(body.size()>16 || wheels.size()>16 || parts.size()>16) return Capability.NONE;
            return new Capability(List.copyOf(body),List.copyOf(wheels),Map.copyOf(parts));
        } catch(RuntimeException e) { return Capability.NONE; }
    }
}
