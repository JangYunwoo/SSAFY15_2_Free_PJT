-- agent_conversation_interaction_plans
ALTER TABLE agent_social_plans ADD COLUMN interaction JSONB;
COMMENT ON COLUMN agent_social_plans.interaction IS 'Server-created conversation/connection/lease contract; executed by the existing life runner';
CREATE UNIQUE INDEX uq_agent_open_conversation_interaction
    ON agent_social_plans ((interaction->>'agentId'))
    WHERE interaction IS NOT NULL AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE');
