package com.ssafy.seoulisland.player;

import java.time.LocalDateTime;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

/** 서울섬 주민 (이름으로 구분, 비밀번호 없는 데모 방식) */
@Entity
@Table(name = "player")
public class Player {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 20)
    private String nickname;

    /** 생김새 (종류·피부·머리·옷 색) JSON */
    @JdbcTypeCode(SqlTypes.LONG32VARCHAR)
    @Column(name = "look_json")
    private String lookJson;

    @Column(nullable = false)
    private long coins;

    /** 낚시 도감 JSON */
    @JdbcTypeCode(SqlTypes.LONG32VARCHAR)
    @Column(name = "dex_json")
    private String dexJson;

    /** 받은 도장 JSON (팔각정 야경 등) */
    @JdbcTypeCode(SqlTypes.LONG32VARCHAR)
    @Column(name = "stamps_json")
    private String stampsJson;

    /** 내 집 가구 배치 JSON [{itemId, x, z, rot}] */
    @JdbcTypeCode(SqlTypes.LONG32VARCHAR)
    @Column(name = "house_json")
    private String houseJson;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(nullable = false)
    private LocalDateTime updatedAt;

    protected Player() {
    }

    public Player(String nickname, String lookJson) {
        this.nickname = nickname;
        this.lookJson = lookJson;
        this.dexJson = "{}";
        this.stampsJson = "{}";
        this.houseJson = "[]";
    }

    @PrePersist
    void onCreate() {
        createdAt = updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public void earn(long amount) {
        coins += amount;
    }

    /** 벨이 모자라면 false */
    public boolean spend(long amount) {
        if (amount > coins) {
            return false;
        }
        coins -= amount;
        return true;
    }

    public Long getId() { return id; }
    public String getNickname() { return nickname; }
    public String getLookJson() { return lookJson; }
    public long getCoins() { return coins; }
    public String getDexJson() { return dexJson; }
    public String getStampsJson() { return stampsJson; }
    public String getHouseJson() { return houseJson; }
    public LocalDateTime getCreatedAt() { return createdAt; }

    public void setLookJson(String lookJson) { this.lookJson = lookJson; }
    public void setDexJson(String dexJson) { this.dexJson = dexJson; }
    public void setStampsJson(String stampsJson) { this.stampsJson = stampsJson; }
    public void setHouseJson(String houseJson) { this.houseJson = houseJson; }
}
