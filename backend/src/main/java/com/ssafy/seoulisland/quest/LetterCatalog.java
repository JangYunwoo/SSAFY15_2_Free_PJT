package com.ssafy.seoulisland.quest;

import java.util.List;
import java.util.Optional;
import java.util.random.RandomGenerator;

/**
 * 새 퀘스트: 주민이 보내는 짧은 편지 목록.
 * starter 편지(물고기 · 야경 · 면허)는 몽실 사장 인사가 끝나면 한꺼번에 오고 (황금딸기는 밭을 살 돈이 있어야 해서 나중에), 나머지는 하나씩 직전과 다른 종류를 먼저 골라 보낸다 ({@link LetterService#next}).
 * 열린 편지를 다 끝내면 {@link LetterService#REST_SECONDS}초 쉬었다가 다음 편지가 온다 (남아 있으면 {@link LetterService#STUCK_SECONDS}초 막혀야).
 *
 * <p>action: 화면이 편지의 [가 보기] 단추로 할 일 (engine.guideMainStoryJob 종류 · 'license' 는 면허 시험장 안내).
 * done: 편지가 온 뒤의 증거로 끝났는지 본다 ({@link LetterService#done}) · 끝내면 rewardMin~rewardMax 냥 중 하나 (난이도 · 걸리는 시간에 따라).
 * minBalance: 이 냥 이상 가졌을 때부터 보낼 수 있는 편지 (0 = 제한 없음)
 */
public final class LetterCatalog {
    private LetterCatalog() {}

    /** 편지 종류 — 다음 편지는 직전과 다른 종류에서 먼저 고른다 */
    public enum Category { FISH, FARM, SIGHT, MONEY, RIDE, STYLE, PEOPLE }

    /** 끝났는지 보는 증거 (모두 편지가 온 뒤에 한 것만) */
    public enum Done {
        FISH_CAUGHT, GOLDEN_STRAWBERRY, NIGHT_VIEW, LICENSE_PASSED, NEW_DRAWN_CAR,
        /** 남산 카페에서 커피를 삼 */
        COFFEE,
        /** 옷 · 모자 · 신발 · 액세서리 중 돈 주고 산 것 하나 */
        CLOTHES_BOUGHT,
        /** 미용실에서 머리 (동물 캐릭터는 성형외과에서 눈 · 코 · 입) 하나를 삼 */
        HAIR_BOUGHT,
        /** 카지노 게임 한 판 (슬롯 · 블랙잭 · 룰렛 · 포커) */
        CASINO_PLAYED,
        /** 순환열차를 타고 다른 역에서 내림 (화면이 도착할 때 알려 줌) */
        SUBWAY_RIDDEN,
        /** 아무 모드나 레이스 완주 (카트 · 레이싱 · F1) */
        RACE_FINISHED,
        /** 붉바리 1마리 */
        RED_GROUPER_CAUGHT,
        /** 먼 바다(원양 낚싯배)에서 물고기 {@link #OFFSHORE_NEEDED}마리 */
        OFFSHORE_FISH,
        /** 도감에 없던 물고기를 처음 잡음 */
        NEW_FISH_SPECIES,
        /** 토마토 {@link #TOMATO_NEEDED}개 수확 */
        TOMATO_HARVESTED,
        LOTTERY_BOUGHT,
        /** 주민(NPC)과 대화 */
        NPC_TALKED,
        /** 잠실 홈런 더비 한 판 */
        HOMERUN_PLAYED,
        /** 동글서울 은행에 들어감 */
        BANK_VISITED
    }

    public static final int FISH_NEEDED = 3;
    public static final int OFFSHORE_NEEDED = 5;
    public static final int TOMATO_NEEDED = 10;
    /** 은행 방문 편지: 이 냥 이상이 되면 온다 */
    public static final long BANK_BALANCE = 3000;

    /**
     * face: 화면이 그릴 보낸 사람 얼굴 (farmer · mayor · examiner · cardealer …) · task: 목록 슬롯에 보일 짧은 할 일
     * title · body: 폰 메일 제목 · 편지 본문 · starter: 몽실 사장 인사 뒤 처음에 한꺼번에 오는 편지
     * rewardMin · rewardMax: 끝냈을 때 받는 냥 범위 (이 안에서 무작위 · 시간이 걸리거나 번거로울수록 높음)
     */
    public record Letter(String code, String sender, String face, Category category, String task, String title, String body,
                         String action, Done done, boolean starter, int rewardMin, int rewardMax, long minBalance) {
        public Letter {
            if (rewardMin < 30 || rewardMax > 500 || rewardMin > rewardMax) throw new IllegalArgumentException("보상은 30~500 냥 · " + code);
        }

        /** 끝낸 보상 한 번 뽑기 (5냥 단위) */
        public int rollReward(RandomGenerator random) {
            int steps = (rewardMax - rewardMin) / 5;
            return rewardMin + 5 * random.nextInt(steps + 1);
        }

        Letter withMinBalance(long balance) { return new Letter(code, sender, face, category, task, title, body, action, done, starter, rewardMin, rewardMax, balance); }
    }

    private static Letter letter(String code, String sender, String face, Category category, String task, String body, String action,
                                 Done done, boolean starter, int min, int max) {
        return new Letter(code, sender, face, category, task, who(sender) + "의 편지 · " + task, body, action, done, starter, min, max, 0);
    }

    /** 폰 메일 제목에 쓰는 보낸 사람 이름 (직함은 뗌) */
    private static String who(String sender) {
        for (String title : List.of("건어물상 ", "시험관 ", "농부 ")) if (sender.startsWith(title)) return sender.substring(title.length());
        return sender;
    }

    public static final List<Letter> LETTERS = List.of(
            // ── 처음에 한꺼번에 오는 편지 ──
            letter("FISH_THREE", "건어물상 파도", "pado", Category.FISH, "물고기 3마리 잡기",
                    "싱싱한 물고기가 3마리 필요해.",
                    "fishing_spot", Done.FISH_CAUGHT, true, 100, 200),
            letter("NIGHT_VIEW", "냥시장", "mayor", Category.SIGHT, "서울 야경 보기",
                    "서울에 온 걸 환영해요! 해 질 녘 서울 풍경이 얼마나 아름다운지 몰라요. 저녁 6시에서 9시 사이에 남산타워에서 확인해 보세요.",
                    "namsan", Done.NIGHT_VIEW, true, 30, 60),
            letter("LICENSE", "시험관 박문기", "examiner", Category.RIDE, "면허 발급받기",
                    "자유롭게 다니고 싶으신가요? 빠른 시일 내로 운전면허를 따러 오세요.",
                    "license", Done.LICENSE_PASSED, true, 200, 350),
            // ── 그다음부터 하나씩 ──
            letter("GOLDEN_STRAWBERRY", "농부 보리", "farmer", Category.FARM, "황금딸기 수확하기",
                    "반짝이는 건 언제나 예쁘지. 딸기를 수확하다 보면 가끔 황금색 딸기가 나올 거야!",
                    "farming", Done.GOLDEN_STRAWBERRY, false, 300, 500),
            letter("NEW_CAR", "부릉 사장", "cardealer", Category.RIDE, "새 차 하나 그리기",
                    "멍! 요즘 손님들이 새 차를 찾는다멍. 자동차 매장에 와서 네가 직접 그린 차 한 대만 만들어 줄래? 정면이랑 옆모습이면 충분하다멍!",
                    "garage_draw", Done.NEW_DRAWN_CAR, false, 200, 400),
            letter("COFFEE", "남산 카페", "cafe", Category.SIGHT, "커피 한 잔 마시기",
                    "가끔.. 정말 빠르게 달리고 싶지 않나요? 커피가 도움이 될지도..",
                    "cafe", Done.COFFEE, false, 40, 80),
            letter("NEW_CLOTHES", "세련", "boutique", Category.STYLE, "새 옷 사기",
                    "서울 멋쟁이가 되려면 새 옷은 필수지! 옷가게에 신상이 들어왔으니 한 벌 골라 봐. 입고 나가면 기분도 달라질걸?",
                    "boutique", Done.CLOTHES_BOUGHT, false, 200, 350),
            letter("NEW_HAIR", "미미", "salon", Category.STYLE, "머리 바꾸기",
                    "머리 바꿀 때 되지 않았어? 헤어스타일 한 번 바꿔 봐. 분위기가 확 달라진다니까!",
                    "salon", Done.HAIR_BOUGHT, false, 300, 450),
            letter("CASINO_PLAY", "크림슨 카지노", "casino", Category.MONEY, "카지노 게임 1회 플레이하기",
                    "바다너머 밤새 불꽃놀이가 터지던 곳.. 궁금하지 않으셨나요? 크림슨 카지노는 언제나 당신을 환영해요. 그럼, 기다리고 있을게요.",
                    "casino", Done.CASINO_PLAYED, false, 50, 100),
            letter("SUBWAY_RIDE", "초록 순환열차", "subway", Category.RIDE, "순환열차 타기",
                    "서울을 가장 느긋하게 도는 방법이 뭔지 알아? 초록 순환열차야! 시청역에서 타서 강남역에서 내려 봐.",
                    "subway", Done.SUBWAY_RIDDEN, false, 40, 80),
            letter("FIRST_RACE", "시험관 박문기", "examiner", Category.RIDE, "첫 레이스 완주하기",
                    "드라이브 한 번 가보실래요?",
                    "game:racing", Done.RACE_FINISHED, false, 100, 200),
            letter("RED_GROUPER", "건어물상 파도", "pado", Category.FISH, "붉바리 1마리 잡기",
                    "농부의 마켓 건어물 부스로 가져와. 싱싱하면 값 잘 쳐줄게.",
                    "fishing_spot", Done.RED_GROUPER_CAUGHT, false, 150, 300),
            letter("OFFSHORE_FIVE", "건어물상 파도", "pado", Category.FISH, "먼 바다에서 고기 5마리 잡기",
                    "저 먼 바다의 고기는 다를지도 몰라. 5마리 잡아줄래?",
                    "fishing_spot", Done.OFFSHORE_FISH, false, 300, 500),
            letter("NEW_FISH", "건어물상 파도", "pado", Category.FISH, "새로운 물고기 발견하기",
                    "아직 도감에 없는 물고기를 잡아서 올려 봐.",
                    "fishing_spot", Done.NEW_FISH_SPECIES, false, 200, 400),
            letter("TOMATO_TEN", "몽실 사장", "mongsil", Category.FARM, "토마토 10개 수확하기",
                    "토마토 샐러드가 먹고 싶네. 10개면 충분할 것 같아",
                    "farming", Done.TOMATO_HARVESTED, false, 150, 300),
            letter("LOTTERY", "금비", "bank", Category.MONEY, "로또 한 장 사기",
                    "안녕하세요, 동글서울 은행입니다. 이번 회차 로또가 열렸어요. 한 장쯤은 가볍게 도전해 보세요. 당첨은 하늘의 뜻이지만 재미는 보장합니다.",
                    "bank", Done.LOTTERY_BOUGHT, false, 400, 500),
            letter("TALK_RESIDENT", "냥시장", "mayor", Category.PEOPLE, "주민과 대화하기",
                    "서울에 왔으면 이웃 인사는 필수죠! 길에서 만나는 주민 아무에게나 말을 걸어 보세요. 의외의 이야기를 들을 수 있어요.",
                    "realtor", Done.NPC_TALKED, false, 30, 60),
            letter("HOMERUN_DERBY", "잠실 야구장 코치", "coach", Category.PEOPLE, "홈런 더비 한 판",
                    "잠실 야구장에서 홈런 더비가 열렸어! 한 판 쳐 보고 가. 배트만 들면 누구나 선수야.",
                    "game:homerun", Done.HOMERUN_PLAYED, false, 60, 120),
            letter("BANK_VISIT", "동글서울 은행", "bank", Category.MONEY, "동글서울 은행 방문하기",
                    "돈이 쌓이셨네요! 집을 마련하고 싶지 않나요? 동글서울 은행을 방문해보세요.",
                    "bank", Done.BANK_VISITED, false, 30, 60).withMinBalance(BANK_BALANCE));

    public static Optional<Letter> find(String code) {
        return LETTERS.stream().filter(l -> l.code().equals(code)).findFirst();
    }
}
