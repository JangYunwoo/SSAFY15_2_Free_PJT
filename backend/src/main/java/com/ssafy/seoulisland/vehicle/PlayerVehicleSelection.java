package com.ssafy.seoulisland.vehicle;

import java.time.Instant;
import java.util.UUID;

import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.world.World;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * 월드별로 지금 타고 있는 자동차 1대.
 *
 * <p>(player_id, world_id) 가 유일하다 ({@code uq_player_vehicle_selection}).
 * 다른 차로 갈아타면 행을 새로 만들지 않고 {@link #changeVehicle(OwnedAsset, Instant)} 로 바꾼다.
 */
@Entity
@Table(name = "player_vehicle_selections")
public class PlayerVehicleSelection {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id", nullable = false)
    private GamePlayer player;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "world_id", nullable = false)
    private World world;

    /** 선택한 자동차 자산 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "vehicle_asset_id", nullable = false)
    private OwnedAsset vehicleAsset;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PlayerVehicleSelection() {
    }

    public PlayerVehicleSelection(GamePlayer player, World world, OwnedAsset vehicleAsset) {
        if (player == null) {
            throw new IllegalArgumentException("player 는 필수다");
        }
        if (world == null) {
            throw new IllegalArgumentException("world 는 필수다");
        }
        if (vehicleAsset == null) {
            throw new IllegalArgumentException("vehicleAsset 은 필수다");
        }
        this.player = player;
        this.world = world;
        this.vehicleAsset = vehicleAsset;
        this.updatedAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (updatedAt == null) {
            updatedAt = Instant.now();
        }
    }

    /** 같은 월드에서 다른 차로 갈아탄다. */
    public void changeVehicle(OwnedAsset vehicleAsset, Instant now) {
        if (vehicleAsset == null) {
            throw new IllegalArgumentException("vehicleAsset 은 필수다");
        }
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        this.vehicleAsset = vehicleAsset;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public GamePlayer getPlayer() { return player; }
    public World getWorld() { return world; }
    public OwnedAsset getVehicleAsset() { return vehicleAsset; }
    public Instant getUpdatedAt() { return updatedAt; }
}
