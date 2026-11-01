package com.ssafy.seoulisland.market;

import java.util.UUID;
import jakarta.validation.constraints.*;

public final class MarketDtos {
    private MarketDtos() {}
    public enum Category { VEHICLE, FURNITURE, ACCESSORY, CHARACTER }
    public enum ModerationStatus { APPROVED, REJECTED, SUSPENDED }
    public record CreateDesign(@NotBlank @Size(max=100) String title, @Size(max=2000) String description) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record CreateListing(@NotNull UUID designVersionId, @NotNull @Min(1) @Max(1000000000) Long price) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record CreateVehicleListing(@NotNull UUID vehicleAssetId, @NotNull @Min(1) @Max(1000000000) Long price) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record ChangePrice(@NotNull @Min(1) @Max(1000000000) Long price) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record ApplyDesign(@NotNull UUID designVersionId) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record SlotApplication(UUID designVersionId, @NotNull @Min(0) Long expectedCustomizationRevision,
            @Pattern(regexp="#[0-9a-fA-F]{6}") String shirt) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record Report(@NotNull UUID designVersionId, @NotBlank @Size(max=1000) String reason) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record Moderate(@NotNull ModerationStatus status, @NotBlank @Size(max=1000) String reason, UUID reportId) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
    public record ProvisionTarget(@NotBlank @Size(max=60) String templateId, String reason) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }
}
