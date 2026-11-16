package com.ssafy.seoulisland.agent;

import java.io.InputStream;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Reviewed presentation dialogue. Unknown language never falls through to a model or generic acknowledgement. */
@Service
public class AgentDemoDialogue {
    private final boolean enabled;
    private final JsonNode data;
    private final List<String> foods;
    private final LinkedHashMap<UUID,State> states=new LinkedHashMap<>(16,.75f,true);
    static final long CONTEXT_MS=30*60_000L;
    static class State {long since;String food,meal,doing,weather="clear";int turn;State(long now){since=now;}}
    public record Reply(String category,String text) {}
    public AgentDemoDialogue(@Value("${app.agents.demo-dialogue.enabled:${APP_AGENTS_DEMO_DIALOGUE_ENABLED:true}}") boolean enabled) {
        this.enabled=enabled;
        try(InputStream input=getClass().getResourceAsStream("/agent-demo-dialogue.json")){
            if(input==null)throw new IllegalStateException("agent-demo-dialogue.json missing");
            data=JsonMapper.builder().build().readTree(input);
            List<String> list=new ArrayList<>();for(JsonNode group:data.path("foods"))for(JsonNode item:group.path("items"))list.add(item.asString());
            foods=List.copyOf(list);
            if(foods.size()!=300 || new HashSet<>(foods).size()!=300)throw new IllegalStateException("Exactly 300 unique foods required");
        }catch(java.io.IOException e){throw new IllegalStateException("Cannot load demo dialogue",e);}
    }
    public boolean enabled(){return enabled;}
    public List<String> foods(){return foods;}
    public static boolean polite(UUID agent){return Math.floorMod(agent.hashCode(),2)==0;}
    private static boolean matches(String text,String regex){return text.matches(regex);}
    public static String category(String raw){
        String t=raw==null?"":raw.strip().replaceAll("[\\s,，.!?？~ㅋㅎㅠㅜ]+$","").replaceAll("\\s+","");
        if(t.isEmpty())return "CALL";
        if(matches(t,".*(?:하자고|가자고|할래라고|하자는|하자던).*"))return "UNKNOWN";
        boolean emotion=matches(t,".*(?:기분(?:이)?(?:안좋|나쁘|좋)|속상|우울|행복|신나|뿌듯|피곤|힘들|짜증).*");
        // A negated plan is never an action, but feelings about a lost game still get sympathy.
        if(matches(t,".*(?:게임|축구|낚시|카지노|카트|레이싱|오리배|야구|노래방|배틀|서바이벌|계단|건설).*(?:안할|안갈|하지마|하지말|가지마|가지말|말자|싫어|못해).*"))return emotion?"EMOTION":"UNKNOWN";
        if(matches(t,".*(?:게임|축구|낚시|카지노|카트|레이싱|오리배|야구|노래방|배틀|서바이벌|계단|건설).*(?:할사람|갈사람|하실분|가실분).*"))return "RECRUIT";
        if(matches(t,".*(?:같이|함께).*(?:게임|축구|낚시|카지노|카트|레이싱|오리배|야구|노래방|배틀|서바이벌|계단|건설).*(?:할래|하자|갈래|가자|해요|할까요).*|.*(?:게임|축구|낚시|카지노|카트|레이싱|오리배|야구|노래방|배틀|서바이벌|계단|건설).*(?:같이할래|같이하자|하자|할래|가자|갈래|할까요).*|같이게임해"))return "INVITE";
        if(emotion)return "EMOTION";
        // Food must be the topic: "무슨 게임 좋아해" / "어떤 차 좋아해" stay silent instead of naming a dish.
        if(matches(t,".*(?:뭐|뭘|무슨|어떤).*(?:음식|메뉴|요리|맛|먹).*(?:좋아|취향).*|(?:뭐|뭘|무슨거|어떤거)(?:를|을)?좋아(?:해|해요|하세요|하니|하냐)?|.*(?:좋아하는|최애)(?:음식|메뉴|요리|맛).*|음식취향.*"))return "PREFERENCE";
        if(matches(t,".*(?:뭐먹지|뭐먹을까|뭐먹을까요|뭘먹(?:지|을까|을지|으면)|메뉴추천|음식추천|점심추천|저녁추천|아침추천|먹을거추천|먹을것추천).*"))return "MENU";
        if(matches(t,".*(?:밥|식사|아침|점심|저녁|야식|간식).*(?:먹었|먹엇|했어|하셨어|했니|했어요|했나요).*|.*(?:뭐|뭘|무엇)(?:를|을)?먹었.*|밥은(?:요)?|밥은(?:먹|드셨|드시|챙).*"))return "MEAL";
        if(matches(t,"(?:너|넌|지금|오늘|요즘|방금|아까|뭐좀)*(?:뭐해|뭐하고있어|뭐하는중|모해|뭐하니|뭐하세요|뭐하고계세요|뭐했어|뭐하고있었어|뭐하는거야|뭐하고있니|뭐하고있어요)(?:요|야|이야)?"))return "DOING";
        if(matches(t,".*(?:날씨|여긴비|여기는비|비와|비가와|눈와|눈이와|추워|춥|추운|더워|덥|따뜻|쌀쌀|환절기|해가짧|해짧|햇볕|햇살|겨울|여름|가을|봄날).*")){
            return matches(t,".*(?:어때|어떤|알려|어떻|뭐야).*" )?"WEATHER":"WEATHER_AGREE";
        }
        if(matches(t,"(?:안녕|안녕하세요|하이|ㅎㅇ|반가워|반가워요|반갑습니다|hello|hi)"))return "GREETING";
        return "UNKNOWN";
    }
    static String weather(String raw){
        if(raw.matches(".*(?:눈|설레).*"))return "snow";
        if(raw.matches(".*(?:비|장마).*"))return "rain";
        if(raw.matches(".*(?:해가?\\s*짧|환절기).*"))return "season";
        if(raw.matches(".*(?:추|춥|쌀쌀|겨울).*"))return "cold";
        if(raw.matches(".*(?:더워|덥|여름).*"))return "hot";
        return "clear";
    }
    public synchronized Reply reply(UUID agent,String raw,String activity,long now){
        String category=category(raw);if(category.equals("UNKNOWN"))return new Reply(category,"");
        State s=states.get(agent);
        if(s==null || now-s.since>=CONTEXT_MS){s=new State(now);s.food=foods.get(Math.floorMod(Objects.hash(agent,now/CONTEXT_MS),foods.size()));s.meal=Math.floorMod(Objects.hash(agent,now/CONTEXT_MS,"meal"),4)==0?"not_eaten":"eaten";states.put(agent,s);}
        while(states.size()>2048)states.remove(states.keySet().iterator().next());
        String style=polite(agent)?"polite":"casual",key=category.toLowerCase(Locale.ROOT);
        String food=s.food;
        if(category.equals("MEAL"))key="meal_"+s.meal;
        if(category.equals("PREFERENCE"))food=foods.get(Math.floorMod(agent.hashCode(),foods.size()));
        String taste="";
        if(category.equals("PREFERENCE") && Math.floorMod(agent.hashCode(),3)!=0){
            JsonNode profile=data.path("tastes").get(Math.floorMod(agent.hashCode(),data.path("tastes").size()));
            taste=profile.path("taste").asString();JsonNode choices=profile.path("items");food=choices.get(Math.floorMod(agent.hashCode(),choices.size())).asString();key="preference_taste";
        }
        if(category.equals("MENU"))food=foods.get(Math.floorMod(Objects.hash(agent,s.turn,"menu"),foods.size()));
        if(category.equals("WEATHER_AGREE")){s.weather=weather(raw);key="agree_"+s.weather;}
        if(category.equals("WEATHER"))key="weather_"+s.weather;
        if(category.equals("EMOTION"))key=raw.matches(".*(?:안\\s*좋|나쁘|속상|우울|피곤|힘들|짜증).*" )?"emotion_low":"emotion_high";
        String current=activity==null?"":activity;
        if(category.equals("DOING") && Set.of("fishing","farming","minigame","battle","shopping","ride","driving","explore","interaction").contains(current))key="doing_observed";
        JsonNode lines=data.path("templates").path(key).path(style);
        if(lines.isMissingNode() || lines.size()==0)return new Reply("UNKNOWN","");
        int selection=Math.floorMod(Objects.hash(agent,key)+s.turn++,lines.size());
        if(category.equals("MEAL") && s.meal.equals("eaten")){
            // Keep the verdict as well as the dish stable: the last four reviewed lines are disappointment variants.
            boolean disappointed=Math.floorMod(Objects.hash(agent,s.since,"verdict"),5)==0;
            selection=disappointed?20+selection%4:selection%20;
        }
        String text=lines.get(selection).asString();
        if(category.equals("DOING") && key.equals("doing")){
            if(s.meal.equals("not_eaten") && text.contains("밥 먹고"))text=lines.get(0).asString();
            if(s.doing==null)s.doing=text;else text=s.doing;
        }
        String observed=switch(current){case "fishing"->"낚시";case "farming"->"농사";case "minigame","battle"->"게임";case "shopping"->"쇼핑";case "ride","driving"->"운전";case "explore"->"산책";case "interaction"->polite(agent)?"같이 이야기":"너랑 이야기";default->"잠깐 쉬기";};
        return new Reply(category,text.replace("{food}",food).replace("{taste}",taste).replace("{activity}",observed).replace("{price}",Integer.toString(6000+Math.floorMod(Objects.hash(agent,s.since),7)*1000)));
    }
    /** Each line is generated from these same reviewed templates; no model needed for peer chat. */
    public List<String> openers(){List<String> out=new ArrayList<>();for(JsonNode n:data.path("openers"))out.add(n.asString());return List.copyOf(out);}
    public String opener(UUID agent,int index){
        JsonNode lines=data.path(polite(agent)?"openersPolite":"openers");
        return lines.get(Math.floorMod(index,lines.size())).asString();
    }
    public synchronized List<Map<String,String>> peerScript(UUID first,UUID second,int index,long now){
        return peerScript(first,second,index,now,null);
    }
    public synchronized List<Map<String,String>> peerScript(UUID first,UUID second,int index,long now,String activity){
        String question=opener(first,index);
        Reply answer=reply(second,question,activity,now);
        if(answer.text().isBlank())return List.of();
        JsonNode closings=data.path("peerClosings").path(answer.category()).path(polite(first)?"polite":"casual");
        if(closings.size()==0)return List.of();
        String closing=closings.get(Math.floorMod(index,closings.size())).asString();
        return List.of(Map.of("who","self","text",question),Map.of("who","partner","text",answer.text()),Map.of("who","self","text",closing));
    }
}
