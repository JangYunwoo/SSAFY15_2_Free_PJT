package com.ssafy.seoulisland.property;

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

@Entity
@Table(name = "player_property", uniqueConstraints = @UniqueConstraint(columnNames = {"player_id", "property_id"}))
public class PlayerProperty {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id")
    private Player player;

    @Column(name = "property_id", nullable = false, length = 40)
    private String propertyId;

    @Column(name = "layout_json", nullable = false, columnDefinition = "text")
    private String layoutJson = "[]";

    protected PlayerProperty() { }

    public PlayerProperty(Player player, String propertyId) {
        this.player = player;
        this.propertyId = propertyId;
    }

    public String getPropertyId() { return propertyId; }
    public String getLayoutJson() { return layoutJson; }
    public void setLayoutJson(String layoutJson) { this.layoutJson = layoutJson; }
}
