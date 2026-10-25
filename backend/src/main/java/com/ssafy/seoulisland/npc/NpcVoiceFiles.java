package com.ssafy.seoulisland.npc;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

/**
 * 미리 만든 노트 목소리 (설계 6-5). 쉬는 모드 대답은 목소리 서비스(동시 2명)를 쓰지 않고 이 파일을 바로 튼다.
 *
 * <p>파일은 {@code tools/npc-voice-prebake.py} 가 {@code {폴더}/{code}/{변형 id}-{문장 해시 10자}.ogg}(ffmpeg 가 없으면 .wav)로 만들고,
 * 백엔드가 {@code GET /api/v1/npcs/{code}/voice/{파일}} 로 내준다 — nginx 가 이미 넘기는 {@code /api/} 아래라 운영 nginx 를 고칠 필요가 없고,
 * 파일은 이미지 밖 호스트 폴더라 이미지 · 저장소 크기에 안 들어간다. 이름에 문장 해시가 있어 문장을 고치면 이름이 바뀌므로 오래 캐시한다.
 * 파일이 없으면 대답에 목소리 주소를 안 붙이고, 화면은 브라우저 목소리로 읽는다.
 */
@Component
class NpcVoiceFiles {

    /** 내줄 수 있는 파일 이름 (폴더 밖으로 못 나가게 글자를 좁힌다) */
    static final Pattern NAME = Pattern.compile("[a-z0-9_.\\-]{1,160}\\.(ogg|wav)");
    private static final List<String> EXTS = List.of(".ogg", ".wav");

    private final Path dir;

    NpcVoiceFiles(NpcVoiceProperties props) {
        this.dir = props.prebaked().isBlank() ? null : Path.of(props.prebaked()).toAbsolutePath().normalize();
    }

    /** "{code}/{voiceKey}" → 파일이 있으면 화면이 받을 주소, 없으면 null */
    String url(String codeAndKey) {
        if (codeAndKey == null || dir == null) {
            return null;
        }
        int slash = codeAndKey.indexOf('/');
        if (slash < 0) {
            return null;
        }
        String code = codeAndKey.substring(0, slash), key = codeAndKey.substring(slash + 1);
        for (String ext : EXTS) {
            if (file(code, key + ext).isPresent()) {
                return "/api/v1/npcs/" + code + "/voice/" + key + ext;
            }
        }
        return null;
    }

    /** 내줄 파일 (이름이 이상하거나 없으면 비어 있음) */
    Optional<Path> file(String code, String name) {
        if (dir == null || code == null || name == null || !code.matches("[a-z]{1,20}") || !NAME.matcher(name).matches()) {
            return Optional.empty();
        }
        Path p = dir.resolve(code).resolve(name).normalize();
        return p.startsWith(dir) && Files.isRegularFile(p) ? Optional.of(p) : Optional.empty();
    }
}
