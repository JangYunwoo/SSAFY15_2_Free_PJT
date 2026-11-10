package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;

/**
 * LLM NPC 대화. 로그인 필요 ({@code /api/v1/**}).
 * <ul>
 *   <li>{@code POST /api/v1/npcs/{code}/chat { message, history[], clock }} → {@code 200 { speech, emotion, intent, place, buttons[], end, speechId, mode, voice }}.
 *       말로는 주민이 움직이지 않는다 — 의도에 맞는 제안 버튼만 돌려준다 (D5). mode: talk(LLM) · rest(GPU 가 없거나 줄 → 노트, 같이 하기 버튼 숨김 · D9).
 *       voice: 쉬는 모드 대답의 미리 만든 목소리 주소 (없으면 null → 브라우저 목소리).
 *       대화 모드에서 Ollama 가 꺼져 있으면 {@code 503 NPC_UNAVAILABLE}, 프런트는 고정 대사를 보여 준다</li>
 *   <li>{@code GET /api/v1/npcs/plan?day=N} → {@code 200 { day, now, holds, linesVersion, days: { N: { rangi: [...] }, N+1: {...} }, spots, people }}: 하루 계획표 (설계 5-4, 손님도 — 모든 화면이 같은 주민을 봄) · 데이터 생활 지점 · 주민 목록(이름 · 화면 문구, 8단계).
 *       오늘에서 2일 넘게 떨어진 날 {@code 400 INVALID_DAY}</li>
 *   <li>{@code GET /api/v1/npcs/voices} → {@code 200 { voices: { seohyun: { sample, server, browser, moods } } }}: 6인방 목소리 프로필 (4번 작업 2단계, 손님도)</li>
 *   <li>{@code GET /api/v1/npcs/{code}/career} → {@code 200 { code, job, level, xp, next, recent: [{ day, game, title, verb, rank, xp, line }] }}:
 *       6인방 경험치 · 레벨 · 최근 미션 (4번 작业 4단계, DB 없이 섬 날짜로 계산 · 랭킹 · 지갑과 무관). 6인방이 아니면 {@code 404 NPC_NOT_FOUND}</li>
 *   <li>{@code GET /api/v1/npcs/lines} →{@code 200 { version, npcs }}: 혼잣말 · 지나가며 인사 묶음 (설계 5-6, 손님도)</li>
 *   <li>{@code GET /api/v1/npcs/bonds} → {@code 200 { bonds: { rangi: "friend", mongsil: "new" } }}: 내 친밀도 단계 (설계 9장, 지나가며 인사 이름 부르기).
 *       대화 대답의 {@code bond} 칸에도 그 주민 단계가 온다</li>
 *   <li>{@code GET /api/v1/npcs/notebook} → {@code 200 { day, minute, now, residents: [{ code, name, doing, state, at, start, end, bond: { stage, next, progress, met }, facts: [{ id, label, known, text? }] }] }}:
 *       주민 수첩 (설계 14-2 10단계). 있는 곳은 계획표와 같은 칸 · 알게 된 것은 대화에서 들은 사실만 text 가 있다.
 *       11단계 단계 보상: photo(아는 사이부터 사진) · secret(친구부터 비밀 이야기) · request(열린 부탁 { label, state })</li>
 *   <li>{@code POST /api/v1/npcs/{code}/hold} → {@code 200 { held, until }}: 대화창을 열면 모든 화면에서 주민이 멈춤 (설계 5-5). 한 사람 몫 3분 · 그 뒤 5분 쉼 (held=false)</li>
 *   <li>{@code GET /api/v1/npcs/{code}/mode} → {@code 200 { mode, now, buttons: { go_walk: { state, until, clock, when, doing, note, speech }, go_ride, follow, play }, promise }}:
 *       대화창을 열 때 (자리는 안 잡음). 버튼마다 ok · soon(잠 · 일 칸, 풀리는 시각) · no(GPU 쉼 · 까닭 한 줄) — 누르기 전에 이유가 보이게 (설계 14-2 9단계).
 *       request: [부탁 있어?] 단추 상태 { state: new · open · ready · done · gift, kind, label, item } (11단계)</li>
 *   <li>{@code POST /api/v1/npcs/{code}/promise { action: go_walk, place }} → {@code 200 { action, place, at, clock, when, speech, emotion }}:
 *       [약속 잡기 ▸ 장소]. 그 버튼이 soon 일 때만 ({@code 409 NPC_NO_PROMISE}). 그 시각에 섬에 있으면 주민이 먼저 말 걸고 같이 감 (내 화면만)</li>
 *   <li>{@code GET /api/v1/npcs/{code}/voice/{file}} → {@code audio/ogg | audio/wav}: 미리 만든 노트 목소리 (설계 6-5, 이름에 문장 해시 → 오래 캐시)</li>
 *   <li>{@code POST /api/v1/npcs/{code}/act { action, place?, game?, clock? }} → {@code 200 { ok, action, walk, place, followId, seq, speech, emotion, buttons[], end, speechId }}:
 *       대화창 버튼 행동. 못 하면 ok=false + 주민다운 거절 대사 (GPU 가 꺼져 있으면 같이 하기는 거절, D9). 모르는 행동 {@code 400 INVALID_ACTION}</li>
 *   <li>{@code POST /api/v1/npcs/{code}/request} → {@code 200 { state, speech, emotion, label, bells, coinBalance, gift, bond, speechId }}:
 *       [부탁 있어?] (설계 14-2 11단계). state asked 새 부탁 · wait 아직 · done 끝냄(냥 · 친밀도 +3) · none 오늘은 없음 · gift 단짝 선물</li>
 *   <li>{@code POST /api/v1/npcs/{code}/report { speech, mode, note?, reason? }} → {@code 200 { ok }}: 주민 대사 신고 (관리자 목록).
 *       대사가 비었거나 200자 넘으면 {@code 400 INVALID_REPORT}</li>
 *   <li>{@code POST /api/v1/npcs/{code}/listen} (multipart {@code audio}) → {@code 200 { text }}: 말로 걸기</li>
 *   <li>{@code GET /api/v1/npcs/{code}/speech/{speechId}?part=0} → {@code audio/wav}: 방금 받은 대사의 목소리 (part 번째 문장, 없으면 404).
 *       목소리 서비스에 TTS 가 없으면 {@code 503 NPC_VOICE_UNAVAILABLE}, 프런트는 브라우저 목소리로 읽는다</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/npcs")
public class NpcController {

    /**
     * 운영 기록: 말 한 번에 한 줄 (설계 13장 '비용'). 모드 · 지연 · 글 자리 · 목소리 자리를 key=value 로 남겨 grep 으로 센다.
     * <pre>npc.turn npc=rangi mode=llm ms=1830 seat=2/3 wait=0 voice=server voiceSeat=2/2 action=none</pre>
     * 같은 값을 관리자 운영 숫자(GET /api/v1/admin/npc/stats, 최근 24시간 서버 메모리)에도 센다 (설계 14-2 11단계).
     * mode: llm(대화 모드) · notes(쉬는 모드: GPU 없음 · 줄) · limited(말 수 제한) · error(그 밖 실패). 쉬는 모드면 voice=prebaked(미리 만든 목소리) · browser.
     * 말이면 action 칸은 의도(go_with · bye · chat …), 버튼이면 mode=act(실행) · refused(주민이 거절)와 버튼 행동
     */
    private static final Logger turnLog = LoggerFactory.getLogger("npc.turn");

    private final NpcChatService chat;
    private final NpcVoiceService voice;
    private final NpcVoiceFiles voiceFiles;

    NpcController(NpcChatService chat, NpcVoiceService voice, NpcVoiceFiles voiceFiles) {
        this.chat = chat;
        this.voice = voice;
        this.voiceFiles = voiceFiles;
    }

    @PostMapping("/{code}/chat")
    public ResponseEntity<ChatReply> chat(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody ChatRequest req, @RequestHeader(name = "Accept-Language", required = false) String language) {
        long started = System.nanoTime();
        ChatReply reply;
        try {
            reply = language == null ? chat.chat(me, code, req) : chat.chat(me, code, req, language);
        } catch (ApiProblem e) {
            logTurn(me, code, mode(e.code()), started, null, "none");
            countError(code, e.code());
            throw e;
        } catch (RuntimeException e) {
            logTurn(me, code, "error", started, null, "none");
            countError(code, "INTERNAL");
            throw e;
        }
        if (reply.resting()) {
            // 쉬는 모드: 목소리 서비스(GPU PC 릴레이)를 안 쓰고 미리 만든 파일을 튼다. 없으면 브라우저 목소리
            String url = voice.customized(code) ? null : voiceFiles.url(reply.voice());
            long ms = (System.nanoTime() - started) / 1_000_000;
            turnLog.info("npc.turn npc={} mode=notes ms={} voice={} action={}", code, ms, url == null ? "browser" : "prebaked", reply.intent());
            chat.stats().turn(me.playerId(), code, "notes", ms);
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withVoice(url));
        }
        // 붐비거나 목소리가 밀리면 서버 목소리를 안 붙인다 → 화면은 브라우저 목소리로 읽는다
        boolean serverVoice = chat.voiceOk(code);
        String speechId = serverVoice ? voice.remember(me, code, reply.speech()) : null;
        logTurn(me, code, "llm", started, serverVoice, reply.intent());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId).withVoice(null));
    }

    /** 하루 계획표 (손님도 받는다 — SecurityConfig) */
    ResponseEntity<ChatReply> chat(PlayerPrincipal me, String code, ChatRequest req) {
        return chat(me, code, req, null);
    }

    @GetMapping("/plan")
    public ResponseEntity<Map<String, Object>> plan(@RequestParam(required = false) Long day) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.plan(day));
    }

    /** 6인방 목소리 프로필 (4번 작업 2단계, 손님도 — SecurityConfig): npc/voices.json 그대로 */
    @GetMapping("/voices")
    public ResponseEntity<Map<String, Object>> voices() {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(10))).body(NpcVoices.RAW);
    }

    /** 6인방 경험치 · 레벨 · 최근 미션 (4번 작업 4단계): 섬 날짜로만 계산 — 플레이어 랭킹 · 지갑에 쓰지 않는다 */
    @GetMapping("/{code}/career")
    public ResponseEntity<Map<String, Object>> career(@PathVariable String code) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.career(code));
    }

    /** 혼잣말 · 지나가며 인사 묶음 (손님도). 내용이 바뀌면 version 이 바뀌고, 화면은 계획표의 linesVersion 으로 알아챈다 */
    @GetMapping("/lines")
    public ResponseEntity<Map<String, Object>> lines() {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(10))).body(NpcLines.ALL);
    }

    /** 내 친밀도 단계 (설계 9장 · 5-6): 지나가며 인사가 친구 이상이면 이름을 부른다. 화면이 섬 날짜마다 한 번 받는다 */
    @GetMapping("/bonds")
    public ResponseEntity<Map<String, Object>> bonds(@CurrentPlayer PlayerPrincipal me) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("bonds", chat.bondStages(me)));
    }

    /** 주민 수첩 (설계 14-2 10단계): 16명 카드 — 지금 하는 일 · 있는 곳 · 친밀도 · 알게 된 것 */
    @GetMapping("/notebook")
    public ResponseEntity<Map<String, Object>> notebook(@CurrentPlayer PlayerPrincipal me) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.notebook(me));
    }

    /** S10 notebook control: remove one story residents may repeat. */
    @DeleteMapping("/notebook/shared-stories/{id}")
    public ResponseEntity<Map<String, Object>> deleteSharedStory(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        if (!chat.deleteSharedStory(me, id)) throw new ApiProblem(404, "NPC_SHARED_STORY_NOT_FOUND", "그 이야기는 없어요.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("ok", true));
    }

    /** S10 notebook control: stop sharing every stored light-story category. */
    @PostMapping("/notebook/shared-stories/off")
    public ResponseEntity<Map<String, Object>> disableSharedStories(@CurrentPlayer PlayerPrincipal me) {
        chat.disableSharedStories(me);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("ok", true));
    }

    /** 대화창을 열 때: 모든 화면에서 주민을 멈춤 (설계 5-5) */
    @PostMapping("/{code}/hold")
    public ResponseEntity<NpcChatService.HoldReply> hold(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.hold(me, code));
    }

    /** 대화창을 열 때: 지금 대화 모드인지 (쉬는 모드면 화면이 같이 하기 버튼을 숨긴다, D9) */
    @GetMapping("/{code}/mode")
    public ResponseEntity<Map<String, Object>> mode(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.status(me, code));
    }

    /** [약속 잡기 ▸ 장소] (설계 14-2 9단계). 운영 기록 한 줄: {@code npc.turn npc=rangi mode=promise ... action=go_walk} */
    @PostMapping("/{code}/promise")
    public ResponseEntity<NpcChatService.PromiseReply> promise(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody NpcChatService.PromiseRequest req) {
        long started = System.nanoTime();
        NpcChatService.PromiseReply reply = chat.promise(me, code, req);
        logTurn(me, code, "promise", started, null, reply.action());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply);
    }

    /**
     * [부탁 있어?] (설계 14-2 11단계): 새 부탁 · 끝내기(냥 · 친밀도) · 단짝 선물. 냥은 서버 데이터로만 정한다 (본문 없음).
     * 운영 기록 한 줄: {@code npc.turn npc=rangi mode=request ... action=done}
     */
    @PostMapping("/{code}/request")
    public ResponseEntity<NpcChatService.RequestReply> request(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        long started = System.nanoTime();
        NpcChatService.RequestReply reply = chat.request(me, code);
        boolean serverVoice = chat.voiceOk(code);
        String speechId = serverVoice ? voice.remember(me, code, reply.speech()) : null;
        logTurn(me, code, "request", started, serverVoice, reply.state());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId));
    }

    /** 받은 부탁 포기. 소유자는 세션에서만 결정하며 중복 요청도 안전하다. */
    @DeleteMapping("/requests/{requestId}")
    public ResponseEntity<Void> abandonRequest(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID requestId) {
        chat.requests().abandon(me.playerId(), requestId);
        return ResponseEntity.noContent().build();
    }

    /** 대사 신고 (설계 14-2 11단계 R8): 대화창 주민 대답의 [신고] → 저장 · 관리자 목록 */
    @PostMapping("/{code}/report")
    public ResponseEntity<Map<String, Object>> report(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody NpcChatService.ReportRequest req) {
        chat.report(me, code, req);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("ok", true));
    }

    /** 미리 만든 노트 목소리 (이름에 문장 해시가 있어 바뀌지 않는다 → 오래 캐시) */
    @GetMapping("/{code}/voice/{file:.+}")
    public ResponseEntity<byte[]> prebaked(@PathVariable String code, @PathVariable String file) throws IOException {
        var path = voiceFiles.file(code, file)
                .orElseThrow(() -> new ApiProblem(404, "NPC_VOICE_NOT_FOUND", "그 목소리는 없어요."));
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
                .contentType(MediaType.parseMediaType(file.endsWith(".ogg") ? "audio/ogg" : "audio/wav"))
                .body(Files.readAllBytes(path));
    }

    /** 운영 화면 실패 코드 필터 (6단계): 말 수 제한은 실패가 아니라 뺀다 */
    private void countError(String code, String problem) {
        if (!"RATE_LIMITED".equals(problem)) {
            chat.stats().error(code, problem);
        }
    }

    private static String mode(String problem) {
        return switch (problem == null ? "" : problem) {
            case "RATE_LIMITED" -> "limited";
            default -> "error";
        };
    }

    /**
     * 버튼 행동. 운영 기록 한 줄: {@code npc.turn npc=rangi mode=act ms=3 ... action=go_walk ok=true}
     * (같이 하기 버튼을 몇 번 눌렀고 GPU 가 꺼져서 몇 번 거절됐는지 센다)
     */
    @PostMapping("/{code}/act")
    public ResponseEntity<NpcChatService.ActReply> act(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody NpcChatService.ActRequest req) {
        long started = System.nanoTime();
        NpcChatService.ActReply reply;
        try {
            reply = chat.act(me, code, req);
        } catch (ApiProblem e) {
            logTurn(me, code, mode(e.code()), started, null, req == null ? "none" : String.valueOf(req.action()));
            countError(code, e.code());
            throw e;
        }
        boolean serverVoice = chat.voiceOk(code);
        String speechId = serverVoice ? voice.remember(me, code, reply.speech()) : null;
        logTurn(me, code, reply.ok() ? "act" : "refused", started, serverVoice, reply.action());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId));
    }

    /**
     * 6인방이 지나가는 플레이어에게 먼저 말 걸기 (설계 npc-play-friends 1). 노트에서 고르므로 GPU 를 안 쓴다. 시간 제한에 걸리면 빈 대사.
     * 운영 기록 한 줄: {@code npc.turn npc=seohyun mode=greet ...}
     */
    @PostMapping("/{code}/greet")
    public ResponseEntity<NpcChatService.GreetReply> greet(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        long started = System.nanoTime();
        NpcChatService.GreetReply reply = chat.greet(me, code);
        if (!reply.speech().isEmpty()) {
            logTurn(me, code, "greet", started, null, "greet");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withVoice(voiceFiles.url(reply.voice())));
    }

    /**
     * 같이 놀이 한 판의 순간 (설계 12장 훅: start · ahead · behind · finish · quit). 주민 한마디는 놀이 화면에 띄운다 (목소리 없음).
     * 운영 기록 한 줄: {@code npc.turn npc=rangi mode=play ... action=kart.finish}
     */
    @PostMapping("/{code}/play")
    public ResponseEntity<NpcChatService.PlayReply> play(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody NpcChatService.PlayRequest req) {
        long started = System.nanoTime();
        NpcChatService.PlayReply reply = chat.play(me, code, req);
        logTurn(me, code, "play", started, null, req.game() + "." + req.event());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply);
    }

    /** serverVoice: 서버 목소리를 붙였나 (null 이면 대답 없음). 같은 값을 관리자 운영 숫자(최근 24시간, {@link NpcStats})에도 센다 */
    private void logTurn(PlayerPrincipal me, String code, String mode, long started, Boolean serverVoice, String action) {
        long ms = (System.nanoTime() - started) / 1_000_000;
        chat.stats().turn(me.playerId(), code, mode, ms);
        Map<String, Object> seats = chat.seatStatus();
        turnLog.info("npc.turn npc={} mode={} ms={} seat={}/{} wait={} voice={} voiceSeat={}/{} action={}", code, mode, ms,
                seats.get("used"), cap(seats.get("capacity")), seats.get("waiting"),
                serverVoice == null ? "-" : serverVoice ? "server" : "browser", seats.get("used"), cap(seats.get("voiceCapacity")), action);
    }

    private static Object cap(Object capacity) {
        return capacity == null ? "inf" : capacity; // 로컬 Ollama 는 제한 없음
    }

    /** 대화창을 닫음 → 대화 자리를 다음 사람에게 (안 불러도 1분 지나면 비워짐) */
    @org.springframework.web.bind.annotation.DeleteMapping("/{code}/seat")
    public ResponseEntity<Void> leave(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        chat.leave(me, code); // 자리 · 대화 멈춤을 놓는다
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{code}/listen")
    public ResponseEntity<NpcVoiceService.Heard> listen(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestPart("audio") MultipartFile audio) throws IOException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(voice.listen(me, code, audio.getBytes(), audio.getContentType()));
    }

    @GetMapping("/{code}/speech/{speechId}")
    public ResponseEntity<byte[]> speech(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @PathVariable String speechId, @RequestParam(required = false) Integer part) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType("audio/wav"))
                .body(voice.speak(me, speechId, part));
    }
}
