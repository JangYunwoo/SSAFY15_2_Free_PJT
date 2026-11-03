package com.ssafy.seoulisland.npc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 활성 메인 스토리 대화에만 붙는 짧은 주민 역할 · 플레이어 프로필 · 현재 장면. */
@Component
final class NpcStory {
    static final int SYSTEM_BUDGET = 600;
    static final int USER_BUDGET = 250;

    /** 긴 원문(main-story-v2.md 14-1)을 작은 모델의 덧붙임 예산에 맞게 줄인 공통 규칙. */
    static final String STORY_RULES = """
            이야기 속 규칙:
            - 상대는 막 상경한 김싸피의 고향 친구야. 자기 이야기에 네 성격대로 진심으로 반응하되 비꼬지 마.
            - 힘들다거나 우울하다고 하면 농담·해결책보다 위로부터 해. 되묻기는 같은 주제에서 하나만 해.
            - (프로필)은 전에 직접 들은 사실이야. 지금 말과 이어지는 한 칸만 쓰고, 없는 사실은 만들지 마.
            - (장면)의 다음 할 일은 끝에 한 번만 권하고 장소 이름을 바꾸지 마.
            - 실명·나이·학교·회사·주소·연락처를 묻거나 되풀이하지 마. 냥·보상·결말을 약속하지 마.""";

    record Scene(int chapter, String title, String topic, String next) {
        String line() {
            StringBuilder b = new StringBuilder("장면: ").append(chapter).append("장 ").append(title);
            if (topic != null && !topic.isBlank()) b.append(" · 지금 주제 ").append(topic);
            if (next != null && !next.isBlank()) b.append(" · 다음 할 일 ").append(next);
            return b.toString();
        }
    }

    record Snapshot(int chapter, String step, Map<String, String> profile) {}
    record Augment(String system, String user) {
        static final Augment NONE = new Augment("", "");
        boolean present() { return !system.isBlank() || !user.isBlank(); }
    }

    private static final Map<String, Scene> SCENES = scenes();
    private static final Map<String, String> LABELS = Map.ofEntries(
            Map.entry("nickname", "호칭"), Map.entry("memory", "어릴 적 추억"), Map.entry("reason", "서울 온 이유"),
            Map.entry("dream", "꿈"), Map.entry("dreamMood", "꿈 상태"), Map.entry("hobby", "취미"),
            Map.entry("rest", "쉴 때"), Map.entry("food", "음식"), Map.entry("travel", "여행"));

    private final JdbcClient db;
    private final JsonMapper json;

    /** 단위 테스트에서 기존 비스토리 대화 경로를 그대로 쓰는 빈 조립기. */
    NpcStory() { this.db = null; this.json = null; }

    @Autowired
    NpcStory(JdbcClient db, JsonMapper json) { this.db = db; this.json = json; }

    Augment forChat(UUID playerId, String npcCode) {
        if (db == null || playerId == null) return Augment.NONE;
        NpcPeople.Person person = NpcPeople.find(npcCode).orElse(null);
        if (person == null || person.story() == null) return Augment.NONE;
        Snapshot snapshot = db.sql("""
                SELECT p.current_chapter,p.current_step,COALESCE(pp.story::text,'{}')
                  FROM main_story_progress p
                  LEFT JOIN player_profiles pp ON pp.player_id=p.player_id
                 WHERE p.player_id=? AND p.status='ACTIVE'
                """).param(playerId).query((rs, n) -> new Snapshot(rs.getInt(1), rs.getString(2), profile(rs.getString(3))))
                .optional().orElse(null);
        if (snapshot == null) return Augment.NONE;
        return assemble(person, withClaimedProfile(playerId, npcCode, person.story(), snapshot));
    }

    Augment assemble(NpcPeople.Person person, Snapshot snapshot) {
        if (person == null || person.story() == null || snapshot == null) return Augment.NONE;
        Scene scene = SCENES.get(snapshot.step());
        if (scene == null) scene = new Scene(snapshot.chapter(), "서울 생활 이어가기", null, null);

        String role = String.join("\n", person.story().role());
        // NpcChatService가 기존 프롬프트와 구분하는 두 줄바꿈도 +600자 예산에 포함한다.
        String system = fit(STORY_RULES + (role.isBlank() ? "" : "\n" + role), SYSTEM_BUDGET - 2);

        List<String> fields = profileFields(person.story(), snapshot.profile());
        String tone = tone(snapshot.profile().get("mbti"));
        String sceneLine = scene.line();
        String user = userLine(fields, tone, sceneLine);
        // 기존 사용자 문맥 뒤 구분자(" · ")까지 +250자에 포함한다. 문맥이 없어도 같은 상한을 써서 조립 결과를 일정하게 둔다.
        int userContentBudget = USER_BUDGET - 3;
        while (length(user) > userContentBudget && !fields.isEmpty()) {
            fields.remove(fields.size() - 1); // 장면과 말하기 취향보다 프로필 칸부터 줄인다.
            user = userLine(fields, tone, sceneLine);
        }
        if (length(user) > userContentBudget && tone != null) user = userLine(fields, null, sceneLine);
        return new Augment(system, fit(user, userContentBudget));
    }

    private Map<String, String> profile(String raw) {
        Map<String, String> out = new LinkedHashMap<>();
        if (raw == null || raw.isBlank()) return out;
        JsonNode node = json.readTree(raw);
        for (String field : LABELS.keySet()) {
            JsonNode value = node.get(field);
            if (value != null && value.isString() && !value.asString().isBlank()) out.put(field, value.asString());
        }
        JsonNode mbti = node.get("mbti");
        if (mbti != null && mbti.isString() && !mbti.asString().isBlank()) out.put("mbti", mbti.asString());
        return out;
    }

    private static List<String> profileFields(NpcPeople.Story story, Map<String, String> profile) {
        List<String> order = new ArrayList<>();
        order.add("nickname");
        if (story.topic() != null && !"dreamMood".equals(story.topic())) order.add(story.topic());
        for (String field : story.knows()) if (!"dreamMood".equals(field) && !order.contains(field)) order.add(field);
        List<String> out = new ArrayList<>();
        for (String field : order) {
            String value = profile.get(field);
            if (value == null || value.isBlank() || !LABELS.containsKey(field)) continue;
            if ("dream".equals(field)) {
                String mood = snapshotValue(profile, "dreamMood");
                if (mood != null) value += "(" + dreamMood(mood) + ")";
            }
            out.add(LABELS.get(field) + " " + value);
            // 호칭은 대화의 기본값이고, 그 밖의 과거 이야기는 한 번에 관련 있는 한 칸만 회수한다.
            if (!"nickname".equals(field)) break;
        }
        return out;
    }

    private Snapshot withClaimedProfile(UUID playerId, String npcCode, NpcPeople.Story story, Snapshot snapshot) {
        List<String> candidates = profileCandidates(story);
        String claimed = null;
        for (String field : candidates) {
            String value = snapshot.profile().get(field);
            if (value == null || value.isBlank()) continue;
            claimed = db.sql("""
                    INSERT INTO npc_story_profile_recalls(player_id,npc_code,profile_field)
                    VALUES (?,?,?)
                    ON CONFLICT(player_id,npc_code,profile_field) DO UPDATE
                       SET last_recalled_at=excluded.last_recalled_at
                     WHERE npc_story_profile_recalls.last_recalled_at < now() - INTERVAL '3 days'
                    RETURNING profile_field
                    """).params(playerId, npcCode, field).query(String.class).optional().orElse(null);
            if (claimed != null) break;
        }
        Map<String, String> allowed = new LinkedHashMap<>(snapshot.profile());
        for (String field : candidates) if (!field.equals(claimed)) allowed.remove(field);
        return new Snapshot(snapshot.chapter(), snapshot.step(), Map.copyOf(allowed));
    }

    private static List<String> profileCandidates(NpcPeople.Story story) {
        List<String> fields = new ArrayList<>();
        if (story.topic() != null && LABELS.containsKey(story.topic())
                && !"nickname".equals(story.topic()) && !"dreamMood".equals(story.topic())) fields.add(story.topic());
        for (String field : story.knows()) {
            if (!"nickname".equals(field) && !"dreamMood".equals(field)
                    && LABELS.containsKey(field) && !fields.contains(field)) fields.add(field);
        }
        return fields;
    }

    private static String snapshotValue(Map<String, String> profile, String field) {
        String value = profile.get(field);
        return value == null || value.isBlank() ? null : value;
    }

    private static String userLine(List<String> fields, String tone, String scene) {
        StringBuilder b = new StringBuilder();
        if (!fields.isEmpty()) b.append("프로필: ").append(String.join(" · ", fields));
        if (tone != null && !tone.isBlank()) {
            if (!b.isEmpty()) b.append(" · ");
            b.append("말하기 취향: ").append(tone);
        }
        if (!b.isEmpty()) b.append(" · ");
        return b.append(scene).toString();
    }

    static String tone(String mbti) {
        if (mbti == null || !mbti.matches("[EI][SN][TF][JP]")) return null;
        List<String> lines = new ArrayList<>();
        lines.add(mbti.charAt(0) == 'E' ? "수다를 좋아해. 2~3문장으로 신나게 받아 줘" : "긴 말을 부담스러워해. 1~2문장으로 짧게");
        lines.add(mbti.charAt(2) == 'T' ? "정보와 이유를 좋아해. 칭찬도 구체적으로" : "마음을 알아주는 걸 좋아해. 공감부터");
        lines.add(mbti.charAt(3) == 'J' ? "다음 할 일을 분명히 알려 줘" : "정해진 순서보다 자유로운 권유를 좋아해");
        return String.join("; ", lines);
    }

    private static String dreamMood(String mood) {
        return switch (mood) {
            case "GOOD" -> "잘 되는 중";
            case "STRUGGLING" -> "고생 중";
            case "SEARCHING" -> "모르겠음";
            default -> mood;
        };
    }

    private static int length(String text) { return text.codePointCount(0, text.length()); }

    private static String fit(String text, int budget) {
        if (length(text) <= budget) return text;
        int end = text.offsetByCodePoints(0, budget - 1);
        return text.substring(0, end).stripTrailing() + "…";
    }

    private static Map<String, Scene> scenes() {
        Map<String, Scene> m = new LinkedHashMap<>();
        put(m, 1, "ARRIVE_GWANGHWAMUN", "김싸피 다시 만나기", null, "광화문광장에서 김싸피에게 말 걸기");
        put(m, 1, "REUNION_TALK", "옛날 이야기", "어릴 적 추억", "김싸피와 재회 대화 마치기");
        put(m, 1, "TOUR_GWANGHWAMUN", "경복궁 한 바퀴", null, "화살표를 따라 경복궁을 시계방향으로 한 바퀴 걷기");
        put(m, 1, "OPEN_MAP", "지도 배우기", null, "큰 지도 열기");
        put(m, 1, "WALK_TO_HONGDAE", "걸어서 홍대", null, "광화문에서 홍대까지 걸어가기");
        put(m, 1, "EXPLORE_HONGDAE", "홍대 둘러보기", null, "홍대 놀이터 · 인형뽑기 · 홍대입구역 출구 둘러보기");
        put(m, 1, "TALK_TO_LOCAL", "레미 만나기", "취미 · 쉴 때", "홍대 코인노래방 레미와 이야기하기");
        put(m, 1, "SUBWAY_RIDE", "2호선 타기", null, "시청역에서 2호선을 타고 홍대입구역에서 내리기");
        put(m, 1, "DISCOVER_FIRST_PLACE", "첫 장소 발견", null, "홍대에서 새 장소 찾아보기");
        put(m, 1, "REPORT_FIRST_DISCOVERY", "첫 발견 보고", null, "김싸피에게 폰으로 보고하기");
        put(m, 2, "CREATE_STARTER_VEHICLE", "첫 자동차 만들기", null, "차고에서 정면과 측면을 모두 입력해 첫 자동차 저장하기");
        put(m, 3, "RIDE_TO_BORI", "지하철로 보리에게", null, "가까운 역에서 2호선을 타고 왕십리역에서 내려 보리에게 가기");
        put(m, 3, "TRY_DELIVERY", "보리 배달", "음식", "농부의마켓 보리의 과일 심부름하기");
        put(m, 3, "MEET_YUNA", "유나 만나기", "꿈", "강남역 무대에서 유나 만나기");
        put(m, 3, "TRY_MINIGAME", "유나 춤 게임", "꿈", "강남역 무대에서 유나의 K-팝 포즈 챌린지 한 판 하기");
        put(m, 3, "TRY_FISHING", "도윤이랑 낚시", null, "노량진 한강 낚시터에서 물고기 잡아 팔기");
        put(m, 3, "FARM_STARTER_FUND", "텃밭 지원금", null, "서울시청 민원실에서 생활 정착 지원금 받기");
        put(m, 3, "TRY_FARMING", "보리 농사", null, "농장섬 텃밭에 씨앗을 심고 물 주기");
        put(m, 3, "EARN_FIRST_BELL", "먹고살기 보고", "MBTI", "김싸피에게 폰으로 보고하기");
        put(m, 3, "FARM_HARVEST", "보리와 첫 수확", null, "농장섬 텃밭에서 다 자란 작물 수확하기");
        put(m, 3, "SELL_AT_BOOTH", "농부의마켓 판매", null, "수확한 작물을 농부의마켓 부스에 팔기");
        put(m, 3, "EARN_ACT1_INCOME", "첫 생활비 모으기", null, "배달 · 미니게임 · 낚시 · 농사 중 세 가지 이상으로 순수입 1,500냥 모으기");
        put(m, 3, "WALKING_CHALLENGE", "두 발 레이스", null, "서울 7개 스팟을 시계방향으로 돌아 자동차 매장 길음점까지 두 발로 달리기");
        put(m, 3, "GET_DRIVING_LICENSE", "장내기능시험", null, "도봉 운전면허시험장에서 합격하기");
        put(m, 3, "COMPLETE_FIRST_RACE", "첫 레이스", null, "도봉 레이싱 센터에서 카트 한 판 완주하기");
        put(m, 3, "COMPLETE_ITEM_RACE", "아이템전", null, "도봉 레이싱 센터에서 아이템전 한 판 완주하기");
        put(m, 3, "SAVE_FOR_FIRST_CAR", "첫 차 저축", null, "첫 레이스 뒤 일거리로 순수입 2,000냥 모으기");
        put(m, 3, "RECEIVE_FIRST_VEHICLE", "첫 차 마련", null, "차고 그리기에서 차를 만들어 냥을 내고 첫 차 사기");
        put(m, 4, "CONSULT_REALTOR", "몽실 집 상담", "서울 온 이유", "광화문 복덕방 몽실 사장과 상담하기");
        put(m, 4, "BUY_FIRST_HOME", "첫 집 마련", "서울 온 이유", "성북 동글서울 부동산에서 대출 100냥 이상 끼고 집 사기");
        put(m, 4, "REPAY_STORY_LOAN", "첫 대출 상환", "서울 온 이유", "은행에서 집 대출을 한 번 갚기");
        put(m, 4, "PLACE_FIRST_FURNITURE", "첫 가구", null, "내 집에 가구 하나 배치하기");
        put(m, 4, "SETTLE_UPKEEP", "첫 유지비", "서울 온 이유", "집 · 차 주간 유지비를 내고 300냥 이상 남기기");
        put(m, 4, "TRY_TEAM_SPORT", "한강 오리배", null, "한강 오리배 선착장에서 오리배 한 판 완주하기");
        put(m, 5, "FULFILL_NPC_COMMISSION", "주민이랑 친해지기", null, "주민 부탁 하나 완료하기");
        put(m, 6, "COMBINE_CLUES", "보물 단서 조합", null, "다섯 보물의 단서 조합하기");
        put(m, 6, "CLUE_JAMSIL", "마지막 구경", null, "석촌호수 러버덕 한 번 보고 오기");
        put(m, 6, "EXPLORE_FINAL_LANDMARK", "마지막 명소", null, "석촌호수 러버덕 바라보기");
        put(m, 6, "UNLOCK_SECRET_STUDIO", "비밀 작업실", null, "러버덕 앞에서 마지막 이야기 마치기");
        return Map.copyOf(m);
    }

    private static void put(Map<String, Scene> map, int chapter, String step, String title, String topic, String next) {
        map.put(step, new Scene(chapter, title, topic, next));
    }
}
