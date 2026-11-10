-- clear_stale_fishing_soft_cooldowns

-- Soft pace signals are observations, not proof of automation. Older rules could
-- persist a cooldown from those signals alone. Release only those stale rows;
-- hard rate/continuous-limit cooldowns stay active.
UPDATE fishing_pace_state
SET cooldown_until = NULL,
    cooldown_reasons = NULL,
    cooldown_count = 0,
    last_cooldown_at = NULL,
    warned_at = NULL,
    warn_reasons = NULL,
    updated_at = now()
WHERE cooldown_until > now()
  AND NOT (
      (',' || COALESCE(cooldown_reasons, '') || ',') LIKE '%,RATE_10M,%'
      OR (',' || COALESCE(cooldown_reasons, '') || ',') LIKE '%,RATE_60M,%'
      OR (',' || COALESCE(cooldown_reasons, '') || ',') LIKE '%,RATE_6H,%'
      OR (',' || COALESCE(cooldown_reasons, '') || ',') LIKE '%,CONTINUOUS_MAX,%'
  );

-- Warning memory no longer participates in blocking. Keep immutable event history.
UPDATE fishing_pace_state
SET warned_at = NULL,
    warn_reasons = NULL,
    updated_at = now()
WHERE warned_at IS NOT NULL OR warn_reasons IS NOT NULL;
