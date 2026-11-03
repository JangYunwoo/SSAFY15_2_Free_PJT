package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Player-controlled public light stories. Implementations must never store free-form player text. */
interface NpcSharedStoryStore {
    String PENDING = "PENDING", ALLOWED = "ALLOWED", DENIED = "DENIED", OFF = "OFF";
    record Story(UUID id, String npc, UUID player, String nickname, String topic, String subject, String consent, Instant at) { }

    Story find(String npc, UUID player, String topic);
    Story pending(String npc, UUID player);
    Story ask(String npc, UUID player, String topic, String subject);
    void decide(UUID id, UUID player, boolean allow);
    List<Story> mentioned(String npc, UUID viewer, String message, int limit);
    List<Story> mine(UUID player);
    boolean delete(UUID player, UUID id);
    void allOff(UUID player);

    final class Local implements NpcSharedStoryStore {
        private final Map<UUID, Story> rows = new ConcurrentHashMap<>();
        private final Map<UUID, String> names = new ConcurrentHashMap<>();
        private final java.util.Set<String> reported = ConcurrentHashMap.newKeySet();
        Local name(UUID id, String name) { names.put(id, name); return this; }
        Local reported(UUID owner, UUID viewer) { reported.add(owner + ":" + viewer); return this; }

        public Story find(String npc, UUID player, String topic) {
            return rows.values().stream().filter(x -> x.npc().equals(npc) && x.player().equals(player) && x.topic().equals(topic)).findFirst().orElse(null);
        }
        public Story pending(String npc, UUID player) {
            return rows.values().stream().filter(x -> x.npc().equals(npc) && x.player().equals(player) && PENDING.equals(x.consent()))
                    .max(Comparator.comparing(Story::at)).orElse(null);
        }
        public Story ask(String npc, UUID player, String topic, String subject) {
            Story old = find(npc, player, topic);
            if (old != null) {
                if (ALLOWED.equals(old.consent())) {
                    Story changed = new Story(old.id(), old.npc(), old.player(), old.nickname(), old.topic(), subject, ALLOWED, Instant.now());
                    rows.put(old.id(), changed);
                    return changed;
                }
                return old;
            }
            Story row = new Story(UUID.randomUUID(), npc, player, names.get(player), topic, subject, PENDING, Instant.now());
            rows.put(row.id(), row); return row;
        }
        public void decide(UUID id, UUID player, boolean allow) {
            rows.computeIfPresent(id, (k, x) -> x.player().equals(player)
                    ? new Story(x.id(), x.npc(), x.player(), x.nickname(), x.topic(), x.subject(), allow ? ALLOWED : DENIED, Instant.now()) : x);
        }
        public List<Story> mentioned(String npc, UUID viewer, String message, int limit) {
            String said = message == null ? "" : message.replace(" ", "");
            List<Story> out = new ArrayList<>();
            rows.values().stream().filter(x -> x.npc().equals(npc) && ALLOWED.equals(x.consent()) && !x.player().equals(viewer))
                    .sorted(Comparator.comparing(Story::at).reversed()).forEach(x -> {
                        String name = names.getOrDefault(x.player(), x.nickname());
                        if (name != null && name.replace(" ", "").length() >= 2 && said.contains(name.replace(" ", ""))
                                && !reported.contains(x.player() + ":" + viewer) && out.size() < limit)
                            out.add(new Story(x.id(), x.npc(), x.player(), name, x.topic(), x.subject(), x.consent(), x.at()));
                    });
            return List.copyOf(out);
        }
        public List<Story> mine(UUID player) { return rows.values().stream().filter(x -> x.player().equals(player)).sorted(Comparator.comparing(Story::at).reversed()).toList(); }
        public boolean delete(UUID player, UUID id) { Story x = rows.get(id); return x != null && x.player().equals(player) && rows.remove(id, x); }
        public void allOff(UUID player) { rows.replaceAll((k, x) -> x.player().equals(player) ? new Story(x.id(), x.npc(), x.player(), x.nickname(), x.topic(), x.subject(), OFF, Instant.now()) : x); }
    }
}
