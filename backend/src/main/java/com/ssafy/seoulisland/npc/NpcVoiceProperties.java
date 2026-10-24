package com.ssafy.seoulisland.npc;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * NPC 목소리 서비스 설정 (app.npc-voice.*). 프로젝트의 {@code npc-voice/server.py} 가 이 PC 에서 돈다.
 * 꺼져 있으면 말로 걸기만 503 이고, 김싸피 목소리는 브라우저 기본 한국어 목소리로 대신한다.
 *
 * @param url      목소리 서비스 주소 ({@code NPC_VOICE_URL}). 로컬 인터페이스만 쓴다
 * @param timeout  듣기 · 말하기 한 번을 기다리는 최대 시간
 * @param prebaked 미리 만든 노트 목소리 폴더 ({@code NPC_VOICE_PREBAKED_DIR}, 설계 6-5). {@code {폴더}/{code}/{파일}} 을
 *                 {@code GET /api/v1/npcs/{code}/voice/{파일}} 로 내준다. 없으면 쉬는 모드도 브라우저 목소리로 읽는다
 */
@ConfigurationProperties(prefix = "app.npc-voice")
public record NpcVoiceProperties(String url, Duration timeout, String prebaked) {

    public NpcVoiceProperties {
        url = url == null || url.isBlank() ? "http://127.0.0.1:8790" : url.strip().replaceAll("/+$", "");
        timeout = timeout == null ? Duration.ofSeconds(20) : timeout;
        prebaked = prebaked == null ? "" : prebaked.strip();
        if (!url.matches("^https?://\\S+$")) {
            throw new IllegalArgumentException("app.npc-voice.url(NPC_VOICE_URL) 은 http:// 또는 https:// 주소여야 합니다");
        }
    }
}
