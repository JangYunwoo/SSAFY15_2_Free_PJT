package com.ssafy.seoulisland.shop;

import com.ssafy.seoulisland.player.Player;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/** 주민이 가진 물건 (옷·가구) 개수 */
@Entity
@Table(name = "player_item", uniqueConstraints = @UniqueConstraint(columnNames = {"player_id", "item_id"}))
public class PlayerItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id")
    private Player player;

    @Column(name = "item_id", nullable = false, length = 40)
    private String itemId;

    @Column(nullable = false)
    private int count;

    protected PlayerItem() {
    }

    public PlayerItem(Player player, String itemId) {
        this.player = player;
        this.itemId = itemId;
    }

    public void add(int n) { count += n; }
    public void remove(int n) { count -= n; }

    public Long getId() { return id; }
    public Player getPlayer() { return player; }
    public String getItemId() { return itemId; }
    public int getCount() { return count; }
}
