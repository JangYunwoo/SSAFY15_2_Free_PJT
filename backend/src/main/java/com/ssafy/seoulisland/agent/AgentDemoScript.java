package com.ssafy.seoulisland.agent;

import java.io.InputStream;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 발표 시연 대본 (shared/agent-demo-script.json). 대본이 있는 이름의 AI 주민이 정해진 말을 들으면
 * 정해진 답과 행동만 한다. 대본에 없는 말은 기존 준비 대사 경로로 간다. 시연 대사 스위치가 꺼지면 쓰지 않는다.
 */
public final class AgentDemoScript {
    public record Line(String id,String reply,String action,String activity) {}
    record Entry(Line line,List<String> match) {}
    static final Set<String> ACTIONS=Set.of("none","follow","ride","farewell");
    private static final Map<String,List<Entry>> SCRIPTS=load();
    private AgentDemoScript() {}

    private static Map<String,List<Entry>> load(){
        try(InputStream input=AgentDemoScript.class.getResourceAsStream("/agent-demo-script.json")){
            if(input==null)return Map.of();
            JsonNode root=JsonMapper.builder().build().readTree(input);
            Map<String,List<Entry>> out=new LinkedHashMap<>();
            for(var agent:root.path("agents").properties()){
                List<Entry> lines=new ArrayList<>();
                for(JsonNode n:agent.getValue()){
                    String action=n.path("action").asString("none");
                    if(!ACTIONS.contains(action))throw new IllegalStateException("Unknown demo script action: "+action);
                    String activity=n.path("activity").asString("follow".equals(action)?"game":"none");
                    List<String> match=new ArrayList<>();for(JsonNode m:n.path("match"))match.add(compact(m.asString()));
                    if(match.isEmpty() || n.path("reply").asString("").isBlank())throw new IllegalStateException("Demo script line needs match and reply");
                    lines.add(new Entry(new Line(n.path("id").asString(""),n.path("reply").asString(),action,activity),List.copyOf(match)));
                }
                out.put(agent.getKey().strip(),List.copyOf(lines));
            }
            return Map.copyOf(out);
        }catch(java.io.IOException e){throw new IllegalStateException("Cannot load demo script",e);}
    }
    /** 띄어쓰기 · 문장부호 · 웃음 · 앞의 "야" 를 뺀 말. */
    static String compact(String text){
        return text==null?"":text.toLowerCase(Locale.ROOT).replaceAll("[\\s.,，!?？~^♡♥…]+","");
    }
    /** 이 주민(표시 이름)의 대본에서 이 말에 맞는 첫 줄. 대본이 없거나 맞는 줄이 없으면 null. */
    public static Line match(String agentName,String body){
        if(agentName==null || body==null)return null;
        var lines=SCRIPTS.get(agentName.strip());
        if(lines==null)return null;
        String t=compact(body);if(t.isEmpty())return null;
        for(var e:lines)for(String m:e.match())if(t.contains(m))return e.line();
        return null;
    }
    static Set<String> names(){return SCRIPTS.keySet();}
}
