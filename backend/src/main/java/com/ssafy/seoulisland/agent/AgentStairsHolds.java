package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * AI residents invited to a 63-building stairs game (4-1). Shared by the stairs cohort and the conversation:
 * while held, nobody else may call the resident, and the owner's conversation with it survives the game.
 * After the game a resident that was talking with (following) the owner is called back to them once.
 */
@Component
public class AgentStairsHolds {
    /** After the game (or a failed invitation) the owner's conversation calls its resident back within this time. */
    public static final long REJOIN_MS=5*60_000;
    record Hold(UUID owner,UUID room,boolean withOwner,long releasedAt){}
    private final Map<UUID,Hold> holds=new ConcurrentHashMap<>();
    long now(){return System.currentTimeMillis();}

    public void hold(UUID agent,UUID owner,UUID room,boolean withOwner){holds.put(agent,new Hold(owner,room,withOwner,0));}
    /** The game (or this resident's seat) is over. A resident that was with the owner is called back once. */
    public void release(UUID agent){
        holds.computeIfPresent(agent,(id,h)->h.releasedAt()>0?h:h.withOwner()?new Hold(h.owner(),h.room(),true,now()):null);
    }
    /** Who invited this resident to a game it has not finished yet, or null. */
    public UUID holder(UUID agent){var h=current(agent);return h==null || h.releasedAt()>0?null:h.owner();}
    public UUID room(UUID agent){var h=current(agent);return h==null || h.releasedAt()>0?null:h.room();}
    public Set<UUID> held(){return holds.entrySet().stream().filter(e->e.getValue().releasedAt()==0).map(Map.Entry::getKey).collect(java.util.stream.Collectors.toSet());}
    /** The owner's conversation with this resident is kept through the game and the call back after it. */
    public boolean keeps(UUID owner,UUID agent){var h=current(agent);return h!=null && h.owner().equals(owner) && (h.withOwner() || h.releasedAt()==0);}
    /** The game is over and the resident that was with the owner should follow them again. */
    public boolean rejoinDue(UUID owner,UUID agent){var h=current(agent);return h!=null && h.withOwner() && h.releasedAt()>0 && h.owner().equals(owner);}
    public void rejoined(UUID agent){holds.computeIfPresent(agent,(id,h)->h.releasedAt()>0?null:h);}
    private Hold current(UUID agent){
        var h=holds.get(agent);
        if(h!=null && h.releasedAt()>0 && now()-h.releasedAt()>REJOIN_MS){holds.remove(agent,h);return null;}
        return h;
    }
}
