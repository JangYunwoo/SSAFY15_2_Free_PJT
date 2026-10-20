package com.ssafy.seoulisland.profile;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

/**
 * 플레이어의 게임 저장 데이터. 플레이어 1명당 최대 1행이다.
 *
 * <p>테이블 {@code player_profiles} (V10__server_side_save.sql). 행이 없으면 아직 아무것도
 * 저장하지 않은 상태이고, 조회는 기본값을 돌려준다. 처음 {@code PATCH} 할 때 만든다.
 *
 * <p>JSON 칸은 서버가 모양을 정의하지 않는다. 클라이언트가 보낸 JSON 텍스트를 그대로 둔다.
 * 마지막 위치는 여기가 아니라 {@code players.last_position} 에 있다.
 */
@Entity
@Table(name = "player_profiles")
public class PlayerProfile {

    @Id
    @Column(name = "player_id", nullable = false)
    private UUID playerId;

    /** 캐릭터 꾸미기. 아직 꾸민 적이 없으면 null. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "look", columnDefinition = "jsonb")
    private String look;

    /** 미니게임 최고 기록 (게임 id → 점수). */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "best_scores", columnDefinition = "jsonb", nullable = false)
    private String bestScores;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "dex", columnDefinition = "jsonb", nullable = false)
    private String dex;

    /** 집 안 가구 배치 (배열). */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "house", columnDefinition = "jsonb", nullable = false)
    private String house;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "settings", columnDefinition = "jsonb", nullable = false)
    private String settings;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PlayerProfile() {
    }

    /** 빈 저장 데이터. DB 기본값과 같다. */
    public PlayerProfile(UUID playerId) {
        this.playerId = playerId;
        this.look = null;
        this.bestScores = "{}";
        this.dex = "{}";
        this.house = "[]";
        this.settings = "{}";
        this.updatedAt = Instant.now();
    }

    @PrePersist
    @PreUpdate
    void touch() {
        updatedAt = Instant.now();
    }

    public void changeLook(String look) {
        this.look = look;
    }

    public void changeBestScores(String bestScores) {
        this.bestScores = bestScores;
    }

    public void changeDex(String dex) {
        this.dex = dex;
    }

    public void changeHouse(String house) {
        this.house = house;
    }

    public void changeSettings(String settings) {
        this.settings = settings;
    }

    public UUID getPlayerId() {
        return playerId;
    }

    public String getLook() {
        return look;
    }

    public String getBestScores() {
        return bestScores;
    }

    public String getDex() {
        return dex;
    }

    public String getHouse() {
        return house;
    }

    public String getSettings() {
        return settings;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
