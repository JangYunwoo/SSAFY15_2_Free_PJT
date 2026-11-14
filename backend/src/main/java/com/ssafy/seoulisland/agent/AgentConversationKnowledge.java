package com.ssafy.seoulisland.agent;

import java.time.*;
import java.util.*;
import java.util.regex.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Grounded prepared speech. User claims, runner observations and model summaries stay separate. */
@Service
public class AgentConversationKnowledge {
    private final AgentMemory memory;
    private final JdbcClient db;
    private Clock clock=Clock.systemUTC();
    public AgentConversationKnowledge(AgentMemory memory,JdbcClient db){this.memory=memory;this.db=db;}
    void clock(Clock value){clock=value;}
    public record Query(String operation,String slot,String value) {}
    public record Answer(String reply,String intent,String trust,String source) {}
    public List<String> context(UUID agent,UUID user,String place){
        List<String> out=new ArrayList<>();
        for(String slot:List.of("name","address","preference")){
            String value=memory.profileValue(agent,user,slot);
            if(value!=null)out.add("상대가 알려준 정보("+slot+"): "+value);
        }
        Answer current=activity(agent,place,true);
        if(current.trust().equals("observation"))out.add("서버가 관측한 현재 활동: "+current.reply());
        return out;
    }
    static final Map<String,String> ACTIVITIES=Map.ofEntries(Map.entry("fishing","낚시"),Map.entry("farming","농사"),
            Map.entry("sell","물고기 판매"),Map.entry("explore","산책"),Map.entry("shopping","쇼핑"),Map.entry("home_life","집에서 생활"),
            Map.entry("minigame","게임"),Map.entry("battle","대전 게임"),Map.entry("together","약속 활동"),Map.entry("story","이야기 진행"),Map.entry("story_obj","이야기 진행"),Map.entry("place","장소 이동"),
            Map.entry("idle","다음 활동 준비"),Map.entry("ride","차량 탑승"),Map.entry("interaction","동행"));
    static Query parse(String raw){
        if(raw.strip().replaceAll("\\s+","").matches("(?:네가|너가|너의|네|지금|가지고있는|보유한|잡은)*(?:물고기|생선)(?:좀|를|는|가|도)?(?:보여줘|보여줄래|자랑해줘|자랑해봐|뭐있어|뭐있니|있어|있니)[.!?~]*"))return new Query("fish",null,null);
        boolean question=raw.strip().matches(".*[?？]$");
        String t=raw.strip().replaceFirst("^(?:아니[,，.]?\\s*|정정할게[,，.]?\\s*)","").replaceAll("[.!?？]+$","").strip();
        if(t.matches("내\\s*(?:이름|호칭|별명).*(?:뭐|무엇|누구|기억해|알아).*"))
            return new Query("read",t.matches(".*(?:호칭|별명).*")?"address":"name",null);
        if(t.matches("내\\s*취향.*(?:뭐|무엇|어떤).*|(?:난|나는|내가|나)\\s*(?:뭘|뭐|무엇|어떤).*좋아.*"))return new Query("read","preference",null);
        if(question && t.matches("내\\s*(?:이름|호칭|별명|취향)은.*"))
            return new Query("read",t.contains("취향")?"preference":t.matches(".*(?:호칭|별명).*")?"address":"name",null);
        if(t.matches("내\\s*(?:이름|호칭|별명|취향|기억)(?:을|은|는|도)?\\s*(?:(?:전부|모두|다)\\s*)?(?:잊어\\s*(?:버려\\s*)?(?:줘|주세요)?|지워\\s*(?:줘|주세요)?|삭제\\s*해\\s*(?:줘|주세요)?)"))
            return new Query("forget",t.contains("기억")?"all":t.contains("취향")?"preference":t.matches(".*(호칭|별명).*")?"address":"name",null);
        Matcher denied=Pattern.compile("^내\\s*(이름|호칭|별명|취향)은\\s*([\\p{L}\\p{N} _-]{1,40}?)(?:이|가)?\\s*(?:아니야|아니에요|아닙니다)$").matcher(t);
        if(!question && denied.matches())return new Query("deny",denied.group(1).equals("취향")?"preference":denied.group(1).equals("이름")?"name":"address",denied.group(2).strip());
        Matcher m=Pattern.compile("^내\\s*이름은\\s*(?:.{1,30}?아니라\\s*)?([\\p{L}\\p{N} _-]{1,24}?)(?:이야|야|입니다|이에요|예요)$").matcher(t);
        if(!question && m.matches())return new Query("write","name",m.group(1).strip());
        m=Pattern.compile("^(?:나를\\s*)?(?:.{1,24}?\\s*말고\\s*)?([\\p{L}\\p{N}_-]{1,24}?)(이라고|라고|으로|로)\\s*불러(?:줘|주세요)?$").matcher(t);
        if(!question && m.matches()){
            if(!t.startsWith("나를") && !m.group(2).endsWith("라고"))return null;
            if(!t.startsWith("나를") && m.group(1).matches(".*(?:이를|을|를).+"))return null;
            return new Query("write","address",m.group(1).strip());
        }
        m=Pattern.compile("^(?:나는|난)\\s*([\\p{L}\\p{N} ·,_-]{1,40}?)(?:을|를|이|가)?\\s*(?:안\\s*좋아(?:해|요)?|좋아하지\\s*않아(?:요)?|싫어(?:해|요)?)$").matcher(t);
        if(!question && m.matches())return preference(m.group(1).strip(),true);
        m=Pattern.compile("^(?:나는|난|내\\s*취향은)\\s*(?:.{1,60}?\\s*말고\\s*)?([\\p{L}\\p{N} ·,_-]{1,60}?)(?:이|가)?\\s*좋아(?:해|요)?$").matcher(t);
        if(!question && m.matches())return preference(m.group(1).strip(),false);
        m=Pattern.compile("^내\\s*취향은\\s*([\\p{L}\\p{N} ·,_-]{1,60}?)(?:이야|야|이에요|예요)$").matcher(t);
        if(!question && m.matches())return preference(m.group(1).strip(),false);
        if(t.matches("(?:내\\s*취향(?:은|을|이)?\\s*(?:기억해|알아)|내가\\s*좋아하는\\s*(?:건|것|거)\\s*(?:뭐야|기억해|알아))"))return new Query("read","preference",null);
        if(t.matches("내.*(?:이름|호칭|별명).*(?:뭐|기억|알아).*"))return new Query("read",t.matches(".*(?:호칭|별명).*")?"address":"name",null);
        if(t.matches("(?:너(?:는|도)?\\s*)?(?:(?:지금|현재)\\s*)?(?:뭐\\s*해(?:요)?|뭐\\s*하고\\s*있어(?:요)?|뭐\\s*하는\\s*중(?:이야|이에요)?|무슨\\s*(?:일|활동)\\s*(?:해(?:요)?|중(?:이야|이에요)?))"))return new Query("activity",null,null);
        return null;
    }
    private static Query preference(String value,boolean disliked){
        // Deictic affection/location is conversation, not a stable preference. Include attached particles/modifiers.
        if(value.matches("^(?:(?:너|네|니)(?:(?:을|를|이|가|은|는|도|만|랑|와|과|에게|한테).*|\\s.*|$)|(?:당신|너희|여기|거기|저기|이게|그게|저게|이거|그거|저거|이것|그것|저것|이쪽|그쪽|저쪽).*)"))return null;
        return new Query("write","preference",value+(disliked?" (좋아하지 않음)":""));
    }
    boolean supports(String text){return parse(text)!=null;}
    /** The name the user told this resident, or null; callers fall back to the game nickname. */
    String rememberedName(UUID agent,UUID user){return memory.profileValue(agent,user,"name");}
    boolean mutates(String text){var q=parse(text);return q!=null && Set.of("write","forget","deny").contains(q.operation());}
    Answer answer(UUID agent,UUID user,UUID event,String text,boolean polite,String persona,int variant,String place){
        return answer(agent,user,event,text,polite,persona,variant,place,()->{});
    }
    Answer answer(UUID agent,UUID user,UUID event,String text,boolean polite,String persona,int variant,String place,Runnable authorize){
        Query q=parse(text);if(q==null)throw new IllegalArgumentException("Unsupported knowledge query");
        authorize.run();
        String ending=polite?"요":"";
        if(q.operation().equals("activity"))return activity(agent,place,polite);
        if(q.operation().equals("fish"))return fish(agent,polite);
        String label=switch(q.slot()){case "name"->"이름";case "address"->"호칭";case "all"->"기억";default->"취향";};
        if(q.operation().equals("deny")){
            boolean matches=q.value().equals(memory.profileValue(agent,user,q.slot()));
            if(matches)memory.forgetProfile(agent,user,q.slot(),authorize);
            return new Answer(matches?"그 "+label+"은 기억에서 지웠어"+ending+". 맞는 내용을 알려줘"+ending+"."
                    :"지금 기억한 "+label+"과 달라"+ending+". 어떤 내용으로 고칠지 알려줘"+ending+".","MEMORY_CORRECT","claim","user_statement");
        }
        if(q.operation().equals("forget")){
            memory.forgetProfile(agent,user,q.slot(),authorize);return new Answer("말해준 "+label+"을 지웠어"+ending+".","MEMORY_FORGET","claim","user_statement");
        }
        if(q.operation().equals("write")){
            if(!memory.profileClaim(agent,user,q.slot(),q.value(),event,authorize))return new Answer("그 내용은 기억해 두기 어려워"+ending+".","MEMORY_REJECTED","none","policy");
            boolean brief=persona.matches(".*(?:과묵|차분|짧).*" );
        String line=(brief?label+" 기억했어"+ending+". ":(variant%2==0?"알겠어"+ending+". ":"")+"말해준 "+label+"을 기억할게"+ending+". ")+"‘"+q.value()+"’.";
            return new Answer(line,"MEMORY_WRITE","claim","user_statement");
        }
        String value=memory.profileValue(agent,user,q.slot());
        return new Answer(value==null?"지금 기억해 둔 "+label+"은 없어"+ending+".":"말해준 "+label+"을 기억하고 있어"+ending+". ‘"+value+"’.","MEMORY_READ",value==null?"none":"claim","user_statement");
    }
    private Answer fish(UUID agent,boolean polite){
        // One fresh statement/snapshot. Sold, displayed and business-owned catches never enter this answer.
        var fish=db.sql("""
            SELECT s.name,f.length_cm,count(*) OVER() AS total
            FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
            WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.length_cm DESC,f.id LIMIT 3
            """).param(agent).query((rs,i)->Map.<String,Object>of("name",rs.getString(1),"length",rs.getBigDecimal(2).stripTrailingZeros().toPlainString(),"total",rs.getLong(3))).list();
        String reply=fish.isEmpty()?(polite?"지금 가지고 있는 물고기는 없어요.":"지금 가지고 있는 물고기는 없어.")
            :"지금 가지고 있는 물고기는 "+fish.getFirst().get("total")+"마리"+(polite?"예요. ":"야. ")+String.join(", ",fish.stream().map(f->f.get("name")+" "+f.get("length")+"cm").toList())+".";
        return new Answer(reply,"FISH_INVENTORY","observation","inventory_ledger");
    }
    private Answer activity(UUID agent,String place,boolean polite){
        Instant now=clock.instant();
        String[] observation=db.sql("""
                SELECT h.activity,h.state,h.travel_phase FROM agent_heartbeats h JOIN agent_leases l ON l.player_id=h.player_id
                WHERE h.player_id=? AND h.fencing_token=l.token AND l.expires_at>? AND h.at>=l.acquired_at AND h.at<=? AND h.at>?
                AND h.place=? AND h.state NOT IN ('offline','away')
                AND NOT EXISTS (SELECT 1 FROM agent_action_runs r WHERE r.player_id=h.player_id AND r.activity=h.activity
                    AND r.status IN ('DONE','FAILED','CANCELLED') AND r.updated_at>h.at)
                AND NOT EXISTS (SELECT 1 FROM agent_heartbeats newer WHERE newer.player_id=h.player_id AND (newer.at,newer.id)>(h.at,h.id))
                ORDER BY h.at DESC,h.id DESC LIMIT 1
                """).params(agent,java.sql.Timestamp.from(now),java.sql.Timestamp.from(now),java.sql.Timestamp.from(now.minus(AgentWorldSnapshot.OBSERVATION_TTL)),place)
                .query((rs,i)->new String[]{rs.getString(1),rs.getString(2),rs.getString(3)}).optional().orElse(null);
        String label=observation==null?null:ACTIVITIES.get(observation[0]);
        if(observation!=null){
            String state=observation[1],travel=observation[2];
            if("ride".equals(state))label="차량 탑승";
            else if("travel".equals(state) || state.matches("to[A-Z].*") || (travel!=null && !Set.of("idle","arrived","done").contains(travel)))label="이동";
            else if(!Set.of("free","fishing","farming","market","minigame","home","shopping","together","story","interaction").contains(state))label=null;
        }
        return new Answer(label==null?(polite?"지금 하는 일을 정확히 확인하기 어려워요.":"지금 하는 일을 정확히 확인하기 어려워.")
                :label.equals("동행")?(polite?"지금은 같이 이야기하고 있어요.":"지금은 같이 이야기하고 있어.")
                :label+(polite?" 하고 있었어요.":" 하고 있었어."),"CURRENT_ACTIVITY",label==null?"none":"observation","runner_heartbeat");
    }
}
