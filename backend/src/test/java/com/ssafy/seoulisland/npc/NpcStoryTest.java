package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

class NpcStoryTest {
    private final NpcStory story = new NpcStory();

    @Test
    void activeStoryAddsRoleKnownProfileToneAndScene() {
        Map<String, String> profile = new LinkedHashMap<>();
        profile.put("nickname", "지민이");
        profile.put("hobby", "등산");
        profile.put("rest", "영화 보기");
        profile.put("food", "국밥"); // 레미가 모르는 칸
        profile.put("mbti", "ISFJ");

        NpcStory.Augment out = story.assemble(NpcPeople.of("karaoke"),
                new NpcStory.Snapshot(1, "TALK_TO_LOCAL", profile));

        assertThat(out.system()).contains("이야기 속 규칙", "스토리 속 너", "홍대 밤 분위기");
        assertThat(out.user()).contains("호칭 지민이", "취미 등산", "1장 레미 만나기", "홍대 코인노래방");
        assertThat(out.user()).contains("긴 말을 부담스러워해", "공감부터", "다음 할 일을 분명히");
        assertThat(out.user()).doesNotContain("쉴 때 영화 보기", "국밥", "음식");
    }

    @Test
    void residentWithoutStoryKeepsExistingPrompt() {
        NpcStory.Augment out = story.assemble(NpcPeople.of("bug"),
                new NpcStory.Snapshot(1, "TALK_TO_LOCAL", Map.of("nickname", "지민")));
        assertThat(out.present()).isFalse();
    }

    @Test
    void fixedBoriIsStillALoadedPersonaWithSixExamples() {
        assertThat(NpcPeople.PERSONA_CODES).contains("bori");
        assertThat(NpcPeople.CODES).doesNotContain("bori");
        assertThat(NpcPeople.of("bori").examples()).hasSize(6);
        assertThat(NpcPersonas.find("bori")).isPresent();
    }

    @Test
    void emptyOrUnknownProfileFieldsAreNeverInvented() {
        NpcStory.Augment out = story.assemble(NpcPeople.of("bori"),
                new NpcStory.Snapshot(2, "TRY_DELIVERY", Map.of("nickname", "지민", "school", "서울대")));
        assertThat(out.user()).contains("호칭 지민", "2장 보리 배달", "농부의마켓 보리");
        assertThat(out.user()).doesNotContain("서울대", "학교");
    }

    @Test
    void insertedRelayScenesHaveResidentFacingObjectives() {
        assertThat(story.assemble(NpcPeople.of("karaoke"), new NpcStory.Snapshot(1, "SUBWAY_RIDE", Map.of())).user())
                .contains("1장 2호선 타기", "홍대입구역");
        assertThat(story.assemble(NpcPeople.of("bori"), new NpcStory.Snapshot(2, "MEET_YUNA", Map.of())).user())
                .contains("2장 유나 만나기", "강남역 무대");
    }

    @Test
    void additionsStayInsideBudgetsAndDropProfileBeforeScene() {
        String longText = "가".repeat(200);
        NpcStory.Augment out = story.assemble(NpcPeople.of("kpop"), new NpcStory.Snapshot(2, "TRY_MINIGAME", Map.of(
                "nickname", longText, "dream", longText, "dreamMood", "STRUGGLING", "food", longText, "mbti", "ENFP")));

        assertThat(out.system().codePointCount(0, out.system().length()) + 2).isLessThanOrEqualTo(NpcStory.SYSTEM_BUDGET);
        assertThat(out.user().codePointCount(0, out.user().length()) + 3).isLessThanOrEqualTo(NpcStory.USER_BUDGET);
        assertThat(out.user()).contains("장면: 2장 유나 손 게임", "강남역 무대");
        assertThat(out.user()).doesNotContain(longText);
    }

    @Test
    void mbtiIsRenderedAsAxesWithoutTypeName() {
        String tone = NpcStory.tone("ENTP");
        assertThat(tone).contains("수다를 좋아해", "정보와 이유", "자유로운 권유").doesNotContain("ENTP");
        assertThat(NpcStory.tone(null)).isNull();
    }

    @Test
    void dreamAndMoodAreOneProfileField() {
        NpcStory.Augment out = story.assemble(NpcPeople.of("kpop"),
                new NpcStory.Snapshot(2, "TRY_MINIGAME", Map.of("dream", "작가", "dreamMood", "STRUGGLING")));

        assertThat(out.user()).contains("꿈 작가(고생 중)").doesNotContain("꿈 상태");
    }

    @Test
    void unknownFutureStepDoesNotLeakAnInternalIdentifier() {
        NpcStory.Augment out = story.assemble(NpcPeople.of("rangi"),
                new NpcStory.Snapshot(7, "FUTURE_INTERNAL_STEP", Map.of()));

        assertThat(out.user()).contains("7장 서울 생활 이어가기").doesNotContain("FUTURE_INTERNAL_STEP");
    }
}
