--
-- PostgreSQL database dump
--

\restrict zP5EoqsjOGUWNNGXRRmKz13vbQJTgKFbFOBuooz8lDmIitXPEAYZ6ZzUnkorzwz

-- Dumped from database version 16.15 (Debian 16.15-1.pgdg13+2)
-- Dumped by pg_dump version 16.15 (Debian 16.15-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: admin_ro; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA admin_ro;


--
-- Name: account_type_from_agent_card(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_type_from_agent_card() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    UPDATE accounts a SET account_type = 'AI_AGENT'
      FROM auth_identities ai
     WHERE ai.account_id = a.id AND ai.provider = 'LOCAL' AND ai.provider_subject = NEW.login_id;
    RETURN NEW;
END
$$;


--
-- Name: account_type_from_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_type_from_identity() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
BEGIN
    IF NEW.provider = 'LOCAL' THEN
        IF EXISTS (SELECT 1 FROM agent_cards c WHERE c.login_id = NEW.provider_subject) THEN
            UPDATE accounts SET account_type = 'AI_AGENT' WHERE id = NEW.account_id;
        ELSIF NEW.provider_subject ~* '^bot([rgsmb]?[0-9]+)?$' THEN
            UPDATE accounts SET account_type = 'GUEST_BOT' WHERE id = NEW.account_id AND account_type = 'REAL_USER';
        ELSIF NEW.provider_subject ~* '^ec2[a-z]?[rgsmb][0-9]+$' OR NEW.provider_subject ~* '^syn[0-9a-z]+[ab]$' THEN
            UPDATE accounts SET account_type = 'TEST_ACCOUNT' WHERE id = NEW.account_id AND account_type = 'REAL_USER';
        END IF;
    END IF;
    RETURN NEW;
END
$_$;


--
-- Name: account_type_from_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.account_type_from_role() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.role = 'ADMIN' AND NEW.account_type = 'REAL_USER' THEN
        NEW.account_type := 'ADMIN';
    ELSIF NEW.role = 'USER' AND NEW.account_type = 'ADMIN' THEN
        NEW.account_type := 'REAL_USER';
    END IF;
    RETURN NEW;
END
$$;


--
-- Name: admin_actions_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_actions_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'admin_actions is append-only';
END
$$;


--
-- Name: move_legacy_photo_analysis_jobs(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.move_legacy_photo_analysis_jobs() RETURNS integer
    LANGUAGE plpgsql
    AS $$
DECLARE
    moved integer;
BEGIN
    INSERT INTO generation_jobs (id, requester_player_id, job_type, profile_code, vehicle_template_id, style_profile_id,
                                 model_name, model_version, status, progress_percent, error_code, error_message,
                                 attempt_count, user_retry_count, cancel_requested_at, leased_by, lease_token_hash,
                                 lease_expires_at, heartbeat_at, request_operation_id, created_at, started_at, finished_at)
    SELECT v.id, v.requester_player_id, 'PHOTO_STYLE_ANALYSIS', 'PHOTO_STYLE_ANALYSIS', NULL,
           (SELECT s.id FROM asset_style_profiles s WHERE s.code = 'seoul-island' ORDER BY s.version DESC LIMIT 1),
           'photo-style-analysis', 'v1',
           CASE v.status
                WHEN 'ANALYZING' THEN 'PREPROCESSING'
                WHEN 'REMOVING_BACKGROUND' THEN 'GENERATING'
                WHEN 'EXTRACTING_STYLE' THEN 'STYLING'
                WHEN 'GENERATING' THEN 'OPTIMIZING'
                WHEN 'COMPLETED' THEN 'SUCCEEDED'
                ELSE v.status END,
           v.progress_percent, v.error_code, v.error_message, 0, v.attempt - 1, v.cancel_requested_at,
           v.leased_by, v.lease_token_hash, v.lease_expires_at, v.heartbeat_at, v.request_operation_id,
           v.created_at, v.started_at, v.finished_at
      FROM vehicle_image_jobs v
     WHERE NOT EXISTS (SELECT 1 FROM generation_jobs g WHERE g.id = v.id);
    GET DIAGNOSTICS moved = ROW_COUNT;

    INSERT INTO photo_analysis_jobs (job_id, vehicle_asset_id, source_file_id, template_code, template_version, retryable,
                                     error_reason, queued_at, updated_at, rights_confirmed_at, source_metadata_stripped,
                                     moved_from_legacy)
    SELECT v.id, v.vehicle_asset_id, v.source_file_id, v.template_code, v.template_version, v.retryable, v.error_reason,
           v.queued_at, v.updated_at, v.rights_confirmed_at, v.source_metadata_stripped, TRUE
      FROM vehicle_image_jobs v
     WHERE NOT EXISTS (SELECT 1 FROM photo_analysis_jobs p WHERE p.job_id = v.id);

    INSERT INTO photo_analysis_results (job_id, candidates_json, analysis_json, created_at)
    SELECT r.job_id, r.candidates_json, r.analysis_json, r.created_at
      FROM vehicle_image_job_results r
     WHERE NOT EXISTS (SELECT 1 FROM photo_analysis_results n WHERE n.job_id = r.job_id);
    RETURN moved;
END;
$$;


--
-- Name: record_property_price(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_property_price() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO property_price_history(parcel_id, price) VALUES (NEW.id, NEW.base_price);
    ELSIF NEW.base_price IS DISTINCT FROM OLD.base_price THEN
        INSERT INTO property_price_history(parcel_id, price) VALUES (NEW.id, NEW.base_price);
    END IF;
    RETURN NEW;
END;
$$;


--
-- Name: reject_legacy_photo_analysis_write(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_legacy_photo_analysis_write() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '% 는 읽기 전용입니다 (8번 4단계: 사진 분석은 generation_jobs 의 PHOTO_STYLE_ANALYSIS 로 옮김)', TG_TABLE_NAME
        USING ERRCODE = 'read_only_sql_transaction';
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    role character varying(20) DEFAULT 'USER'::character varying NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    email character varying(254),
    password_reset_hash character(64),
    password_reset_expires_at timestamp with time zone,
    account_type character varying(20) DEFAULT 'REAL_USER'::character varying NOT NULL,
    CONSTRAINT ck_account_role CHECK (((role)::text = ANY ((ARRAY['USER'::character varying, 'ADMIN'::character varying])::text[]))),
    CONSTRAINT ck_account_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'SUSPENDED'::character varying, 'DELETED'::character varying])::text[]))),
    CONSTRAINT ck_account_type CHECK (((account_type)::text = ANY ((ARRAY['REAL_USER'::character varying, 'AI_AGENT'::character varying, 'GUEST_BOT'::character varying, 'ADMIN'::character varying, 'TEST_ACCOUNT'::character varying])::text[])))
);


--
-- Name: accounts; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.accounts AS
 SELECT id,
    role,
    status,
    created_at,
    updated_at
   FROM public.accounts;


--
-- Name: admin_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_player_id uuid NOT NULL,
    action character varying(40) NOT NULL,
    target_type character varying(30),
    target_id character varying(64),
    reason character varying(500) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    business_operation_id uuid,
    request_ip character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    request_id character varying(64),
    CONSTRAINT ck_admin_action_name CHECK (((action)::text ~ '^[A-Z][A-Z0-9_]{1,39}$'::text)),
    CONSTRAINT ck_admin_action_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0))
);


--
-- Name: admin_actions; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.admin_actions AS
 SELECT id,
    admin_player_id,
    action,
    target_type,
    target_id,
    reason,
    payload,
    business_operation_id,
    created_at,
    request_id
   FROM public.admin_actions;


--
-- Name: auth_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_identities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    provider character varying(20) NOT NULL,
    provider_subject character varying(255) NOT NULL,
    password_hash character varying(255),
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_auth_identity_local_password CHECK ((((provider)::text <> 'LOCAL'::text) OR (password_hash IS NOT NULL))),
    CONSTRAINT ck_auth_identity_provider CHECK (((provider)::text = ANY ((ARRAY['LOCAL'::character varying, 'GITLAB'::character varying])::text[])))
);


--
-- Name: auth_identities; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.auth_identities AS
 SELECT account_id,
    provider,
    last_login_at,
    created_at
   FROM public.auth_identities;


--
-- Name: business_operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_operations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_player_id uuid NOT NULL,
    operation_type character varying(40) NOT NULL,
    idempotency_key character varying(100) NOT NULL,
    request_hash character(64) NOT NULL,
    status character varying(20) DEFAULT 'STARTED'::character varying NOT NULL,
    response_status integer,
    response_body_json jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT ck_business_operation_request_hash CHECK ((request_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_business_operation_status CHECK (((status)::text = ANY ((ARRAY['STARTED'::character varying, 'COMMITTED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: business_operations; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.business_operations AS
 SELECT id,
    actor_player_id,
    operation_type,
    status,
    created_at
   FROM public.business_operations;


--
-- Name: campaign_recipients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaign_recipients (
    campaign_id uuid NOT NULL,
    player_id uuid NOT NULL,
    status character varying(10) DEFAULT 'PENDING'::character varying NOT NULL,
    skip_reason character varying(20),
    transaction_id uuid,
    paid_at timestamp with time zone,
    CONSTRAINT ck_campaign_recipient_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'PAID'::character varying, 'SKIPPED'::character varying])::text[])))
);


--
-- Name: campaign_recipients; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.campaign_recipients AS
 SELECT campaign_id,
    player_id,
    status,
    skip_reason,
    transaction_id,
    paid_at
   FROM public.campaign_recipients;


--
-- Name: coin_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coin_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    amount bigint NOT NULL,
    balance_after bigint NOT NULL,
    reason_type character varying(40) NOT NULL,
    reason_id uuid,
    business_operation_id uuid,
    leg_type character varying(30) DEFAULT 'PRIMARY'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_coin_transaction_amount CHECK ((amount <> 0)),
    CONSTRAINT ck_coin_transaction_balance CHECK ((balance_after >= 0)),
    CONSTRAINT ck_coin_transaction_leg CHECK (((leg_type)::text = ANY ((ARRAY['PRIMARY'::character varying, 'BUYER_DEBIT'::character varying, 'CREATOR_CREDIT'::character varying, 'SELLER_CREDIT'::character varying, 'PLATFORM_FEE'::character varying, 'LOAN_CREDIT'::character varying, 'INCOME_CREDIT'::character varying, 'PRIZE_CREDIT'::character varying, 'DEVELOPMENT_BONUS'::character varying])::text[]))),
    CONSTRAINT ck_coin_transaction_reason CHECK (((reason_type)::text = ANY ((ARRAY['QUEST_REWARD'::character varying, 'GAME_REWARD'::character varying, 'SHOP_PURCHASE'::character varying, 'VEHICLE_SAVE'::character varying, 'TAXI_FARE'::character varying, 'PROPERTY_BUY'::character varying, 'PROPERTY_SELL'::character varying, 'MARKET_BUY'::character varying, 'MARKET_SELL'::character varying, 'CREATOR_ROYALTY'::character varying, 'REFUND'::character varying, 'ADMIN_ADJUSTMENT'::character varying, 'MIGRATION_OPENING_BALANCE'::character varying, 'VEHICLE_GENERATION'::character varying, 'LOTTERY_TICKET'::character varying, 'LOTTERY_PRIZE'::character varying, 'LOAN_DISBURSE'::character varying, 'LOAN_REPAY'::character varying, 'PROPERTY_INCOME'::character varying, 'PROPERTY_BUILD'::character varying, 'CASINO_BET'::character varying, 'CASINO_PRIZE'::character varying, 'VEHICLE_MODEL_PURCHASE'::character varying, 'FARM_SEED_BUY'::character varying, 'FARM_CROP_SELL'::character varying, 'FARM_EXPAND'::character varying, 'FARM_FERTILIZER_BUY'::character varying, 'DESIGN_LICENSE_BUY'::character varying, 'DESIGN_LICENSE_SELL'::character varying, 'QA_REWARD'::character varying, 'FISH_SALE'::character varying, 'DRAWN_VEHICLE_SAVE'::character varying, 'MAIN_STORY_REWARD'::character varying, 'NICKNAME_CHANGE'::character varying, 'PROPERTY_MOVE'::character varying, 'CASINO_CHIP_BUY'::character varying, 'CASINO_CHIP_SELL'::character varying, 'UPKEEP_PAYMENT'::character varying, 'BUSINESS_REGISTRATION'::character varying, 'BUSINESS_SETTLEMENT'::character varying, 'CAFE_PURCHASE'::character varying, 'FISH_COLLECTION_REWARD'::character varying, 'FISHING_BOAT_FEE'::character varying, 'SEASON_REWARD'::character varying, 'BUSINESS_INVESTMENT'::character varying, 'VEHICLE_REPAIR'::character varying, 'VEHICLE_REGISTRATION'::character varying, 'BUSINESS_PROMOTION'::character varying, 'DEVELOPMENT_INCOME_BONUS'::character varying])::text[])))
);


--
-- Name: coin_transactions; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.coin_transactions AS
 SELECT id,
    player_id,
    amount,
    balance_after,
    reason_type,
    reason_id,
    business_operation_id,
    leg_type,
    created_at
   FROM public.coin_transactions;


--
-- Name: content_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_reports (
    id uuid NOT NULL,
    reporter_player_id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    reason character varying(1000) NOT NULL,
    status character varying(20) DEFAULT 'OPEN'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_reports_reason_check CHECK ((length(TRIM(BOTH FROM reason)) > 0)),
    CONSTRAINT content_reports_status_check CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'RESOLVED'::character varying])::text[])))
);


--
-- Name: content_reports; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.content_reports AS
 SELECT id,
    reporter_player_id,
    design_version_id,
    reason,
    status,
    created_at
   FROM public.content_reports;


--
-- Name: daily_metrics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_metrics (
    day date NOT NULL,
    dau_members integer DEFAULT 0 NOT NULL,
    dau_guests integer DEFAULT 0 NOT NULL,
    new_signups integer DEFAULT 0 NOT NULL,
    peak_ccu integer DEFAULT 0 NOT NULL,
    peak_at timestamp with time zone,
    sessions integer DEFAULT 0 NOT NULL,
    avg_session_sec integer DEFAULT 0 NOT NULL,
    median_session_sec integer DEFAULT 0 NOT NULL,
    by_place jsonb DEFAULT '{}'::jsonb NOT NULL,
    by_minigame jsonb DEFAULT '{}'::jsonb NOT NULL,
    d1_retention numeric(5,4),
    d7_retention numeric(5,4),
    computed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: daily_metrics; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.daily_metrics AS
 SELECT day,
    dau_members,
    dau_guests,
    new_signups,
    peak_ccu,
    peak_at,
    sessions,
    avg_session_sec,
    median_session_sec,
    by_place,
    by_minigame,
    d1_retention,
    d7_retention,
    computed_at
   FROM public.daily_metrics;


--
-- Name: drawn_vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.drawn_vehicles (
    id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    name character varying(30) NOT NULL,
    source_file_id uuid,
    generator_version smallint NOT NULL,
    mesh_json jsonb NOT NULL,
    look_json jsonb NOT NULL,
    model_code character varying(40) NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    side_source_file_id uuid,
    hidden_at timestamp with time zone,
    hidden_by uuid,
    hidden_reason character varying(500),
    vehicle_type character varying(8) DEFAULT 'CAR'::character varying NOT NULL,
    CONSTRAINT ck_drawn_vehicle_generator CHECK ((generator_version > 0)),
    CONSTRAINT ck_drawn_vehicle_name CHECK (((char_length(btrim((name)::text)) >= 1) AND (char_length(btrim((name)::text)) <= 30))),
    CONSTRAINT ck_drawn_vehicle_revision CHECK ((revision > 0)),
    CONSTRAINT ck_drawn_vehicle_type CHECK (((vehicle_type)::text = ANY ((ARRAY['CAR'::character varying, 'BOAT'::character varying])::text[])))
);


--
-- Name: drawn_vehicles; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.drawn_vehicles AS
 SELECT id,
    owner_player_id,
    name,
    model_code,
    revision,
    created_at,
    updated_at,
    deleted_at,
    hidden_at,
    hidden_by
   FROM public.drawn_vehicles;


--
-- Name: feedback_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feedback_tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    category character varying(16) NOT NULL,
    title character varying(80) NOT NULL,
    body character varying(2000) NOT NULL,
    context jsonb DEFAULT '{}'::jsonb NOT NULL,
    screenshot_id uuid,
    status character varying(16) DEFAULT 'NEW'::character varying NOT NULL,
    priority character varying(2),
    assignee_player_id uuid,
    duplicate_of uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    good boolean DEFAULT false NOT NULL,
    reward_base_coins integer,
    reward_bonus_coins integer,
    gitlab_issue_iid integer,
    gitlab_closed boolean DEFAULT false NOT NULL,
    gitlab_attempts smallint DEFAULT 0 NOT NULL,
    gitlab_error character varying(300),
    CONSTRAINT ck_feedback_category CHECK (((category)::text = ANY ((ARRAY['BUG'::character varying, 'IDEA'::character varying, 'QUESTION'::character varying, 'APPEAL'::character varying])::text[]))),
    CONSTRAINT ck_feedback_duplicate CHECK (((((status)::text = 'DUPLICATE'::text) = (duplicate_of IS NOT NULL)) AND (duplicate_of <> id))),
    CONSTRAINT ck_feedback_priority CHECK (((priority IS NULL) OR ((priority)::text = ANY ((ARRAY['P0'::character varying, 'P1'::character varying, 'P2'::character varying, 'P3'::character varying])::text[])))),
    CONSTRAINT ck_feedback_status CHECK (((status)::text = ANY ((ARRAY['NEW'::character varying, 'TRIAGED'::character varying, 'IN_PROGRESS'::character varying, 'RESOLVED'::character varying, 'WONTFIX'::character varying, 'DUPLICATE'::character varying])::text[])))
);


--
-- Name: feedback_tickets; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.feedback_tickets AS
 SELECT id,
    player_id,
    category,
    title,
    body,
    status,
    priority,
    assignee_player_id,
    duplicate_of,
    created_at,
    updated_at
   FROM public.feedback_tickets;


--
-- Name: generation_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generation_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    requester_player_id uuid NOT NULL,
    job_type character varying(30) NOT NULL,
    vehicle_template_id uuid,
    style_profile_id uuid NOT NULL,
    model_name character varying(80) NOT NULL,
    model_version character varying(80) NOT NULL,
    status character varying(20) DEFAULT 'QUEUED'::character varying NOT NULL,
    progress_percent smallint DEFAULT 0 NOT NULL,
    error_code character varying(60),
    error_message character varying(500),
    attempt_count integer DEFAULT 0 NOT NULL,
    user_retry_count integer DEFAULT 0 NOT NULL,
    cancel_requested_at timestamp with time zone,
    leased_by character varying(80),
    lease_token_hash character(64),
    lease_expires_at timestamp with time zone,
    heartbeat_at timestamp with time zone,
    request_operation_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    profile_code character varying(40),
    generation_mode character varying(20) DEFAULT 'LEGACY'::character varying NOT NULL,
    same_subject_confirmed boolean,
    admission_protocol_version integer,
    CONSTRAINT ck_generation_job_attempts CHECK (((attempt_count >= 0) AND (user_retry_count >= 0))),
    CONSTRAINT ck_generation_job_lease_complete CHECK ((((leased_by IS NULL) AND (lease_token_hash IS NULL) AND (lease_expires_at IS NULL)) OR ((leased_by IS NOT NULL) AND (lease_token_hash IS NOT NULL) AND (lease_expires_at IS NOT NULL)))),
    CONSTRAINT ck_generation_job_lease_hash CHECK (((lease_token_hash IS NULL) OR (lease_token_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT ck_generation_job_mode CHECK (((generation_mode)::text = ANY ((ARRAY['LEGACY'::character varying, 'GAME_DESIGN'::character varying, 'REALISTIC_PHOTO'::character varying])::text[]))),
    CONSTRAINT ck_generation_job_photo_attempts CHECK ((((job_type)::text <> 'PHOTO_STYLE_ANALYSIS'::text) OR ((user_retry_count >= 0) AND (user_retry_count <= 2)))),
    CONSTRAINT ck_generation_job_progress CHECK (((progress_percent >= 0) AND (progress_percent <= 100))),
    CONSTRAINT ck_generation_job_status CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'PREPROCESSING'::character varying, 'GENERATING'::character varying, 'STYLING'::character varying, 'OPTIMIZING'::character varying, 'VALIDATING'::character varying, 'SUCCEEDED'::character varying, 'FAILED'::character varying, 'TIMEOUT'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT ck_generation_job_terminal_finished CHECK ((((status)::text <> ALL ((ARRAY['SUCCEEDED'::character varying, 'FAILED'::character varying, 'TIMEOUT'::character varying, 'CANCELLED'::character varying])::text[])) OR (finished_at IS NOT NULL))),
    CONSTRAINT ck_generation_job_type CHECK (((job_type)::text = ANY ((ARRAY['IMAGE_TO_VEHICLE'::character varying, 'IMAGE_TO_FURNITURE'::character varying, 'IMAGE_TO_COSMETIC'::character varying, 'IMAGE_TO_FISH'::character varying, 'PHOTO_STYLE_ANALYSIS'::character varying])::text[]))),
    CONSTRAINT ck_generation_job_vehicle_template CHECK ((((job_type)::text <> 'IMAGE_TO_VEHICLE'::text) OR (vehicle_template_id IS NOT NULL)))
);


--
-- Name: generation_jobs; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.generation_jobs AS
 SELECT id,
    requester_player_id,
    job_type,
    status,
    progress_percent,
    error_code,
    error_message,
    attempt_count,
    user_retry_count,
    created_at,
    started_at,
    finished_at
   FROM public.generation_jobs;


--
-- Name: minigame_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.minigame_runs (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    game_id character varying(20) NOT NULL,
    seed bigint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    status character varying(10) DEFAULT 'OPEN'::character varying NOT NULL,
    submitted_at timestamp with time zone,
    score integer,
    awarded_coins integer DEFAULT 0 NOT NULL,
    reject_reason character varying(30),
    input_mode character varying(20),
    CONSTRAINT ck_minigame_runs_coins CHECK ((awarded_coins >= 0)),
    CONSTRAINT ck_minigame_runs_input_mode CHECK (((input_mode IS NULL) OR ((input_mode)::text = ANY ((ARRAY['KEYBOARD'::character varying, 'MEDIAPIPE'::character varying])::text[])))),
    CONSTRAINT ck_minigame_runs_score CHECK (((score IS NULL) OR (score >= 0))),
    CONSTRAINT ck_minigame_runs_status CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'ABANDONED'::character varying, 'LEGACY'::character varying, 'TASTE'::character varying])::text[])))
);


--
-- Name: minigame_runs; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.minigame_runs AS
 SELECT id,
    player_id,
    game_id,
    seed,
    started_at,
    status,
    submitted_at,
    score,
    awarded_coins,
    reject_reason
   FROM public.minigame_runs;


--
-- Name: npc_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    mode character varying(8) NOT NULL,
    note_id character varying(96),
    speech character varying(200) NOT NULL,
    reason character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    handled_at timestamp with time zone,
    handled_by uuid,
    resolution character varying(16),
    CONSTRAINT npc_reports_mode_check CHECK (((mode)::text = ANY ((ARRAY['talk'::character varying, 'rest'::character varying])::text[]))),
    CONSTRAINT npc_reports_resolution_check CHECK (((resolution)::text = ANY ((ARRAY['fixed'::character varying, 'ignored'::character varying, 'watch'::character varying])::text[])))
);


--
-- Name: npc_reports; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.npc_reports AS
 SELECT id,
    player_id,
    npc_code,
    mode,
    note_id,
    speech,
    reason,
    created_at
   FROM public.npc_reports;


--
-- Name: place_visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.place_visits (
    id bigint NOT NULL,
    session_id uuid NOT NULL,
    player_id uuid,
    place_kind character varying(16) NOT NULL,
    place_ref character varying(64),
    entered_at timestamp with time zone NOT NULL,
    left_at timestamp with time zone
);


--
-- Name: place_visits; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.place_visits AS
 SELECT id,
    session_id,
    player_id,
    place_kind,
    place_ref,
    entered_at,
    left_at
   FROM public.place_visits;


--
-- Name: play_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.play_sessions (
    id uuid NOT NULL,
    instance_id uuid NOT NULL,
    player_id uuid,
    guest_key uuid,
    started_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    end_reason character varying(20),
    CONSTRAINT ck_play_session_end CHECK (((ended_at IS NULL) = (end_reason IS NULL))),
    CONSTRAINT ck_play_session_reason CHECK (((end_reason)::text = ANY ((ARRAY['CLOSE'::character varying, 'TIMEOUT'::character varying, 'KICK'::character varying, 'RECONCILED'::character varying, 'SERVER_STOP'::character varying])::text[]))),
    CONSTRAINT ck_play_session_who CHECK (((player_id IS NULL) OR (guest_key IS NULL)))
);


--
-- Name: play_sessions; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.play_sessions AS
 SELECT id,
    player_id,
    (guest_key IS NOT NULL) AS guest,
    started_at,
    last_seen_at,
    ended_at,
    end_reason
   FROM public.play_sessions;


--
-- Name: player_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reporter_player_id uuid,
    target_player_id uuid NOT NULL,
    type character varying(20) NOT NULL,
    description character varying(300) DEFAULT ''::character varying NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    place character varying(80),
    status character varying(20) DEFAULT 'OPEN'::character varying NOT NULL,
    handled_by uuid,
    handled_at timestamp with time zone,
    handle_note character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolution_sanction_id uuid,
    repeat_count integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source character varying(20) DEFAULT 'PLAYER'::character varying NOT NULL,
    CONSTRAINT ck_player_report_self CHECK ((reporter_player_id <> target_player_id)),
    CONSTRAINT ck_player_report_source CHECK (((((source)::text = 'PLAYER'::text) AND (reporter_player_id IS NOT NULL)) OR (((source)::text = 'LAYA'::text) AND (reporter_player_id IS NULL) AND ((type)::text = 'ABUSE'::text)) OR (((source)::text = 'PROFANITY'::text) AND (reporter_player_id IS NULL) AND ((type)::text = 'ABUSE'::text)))),
    CONSTRAINT ck_player_report_status CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'RESOLVED'::character varying, 'DISMISSED'::character varying])::text[]))),
    CONSTRAINT ck_player_report_type CHECK (((type)::text = ANY ((ARRAY['ABUSE'::character varying, 'SPAM'::character varying, 'SCAM'::character varying, 'INAPPROPRIATE'::character varying, 'OTHER'::character varying, 'CHAT'::character varying, 'NAME'::character varying, 'BEHAVIOR'::character varying, 'CHEAT'::character varying])::text[])))
);


--
-- Name: player_reports; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.player_reports AS
 SELECT id,
    reporter_player_id,
    target_player_id,
    type,
    description,
    evidence,
    place,
    status,
    handled_by,
    handled_at,
    handle_note,
    created_at,
    resolution_sanction_id,
    repeat_count,
    updated_at
   FROM public.player_reports;


--
-- Name: players; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.players (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    nickname character varying(20) NOT NULL,
    coin_balance bigint DEFAULT 0 NOT NULL,
    last_position jsonb,
    row_version bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    beta_tester boolean DEFAULT false NOT NULL,
    play_seconds bigint DEFAULT 0 NOT NULL,
    play_credited_at timestamp with time zone,
    CONSTRAINT ck_player_coin_balance CHECK ((coin_balance >= 0)),
    CONSTRAINT ck_player_row_version CHECK ((row_version >= 0)),
    CONSTRAINT ck_players_play_seconds CHECK ((play_seconds >= 0))
);


--
-- Name: players; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.players AS
 SELECT id,
    account_id,
    nickname,
    coin_balance,
    beta_tester,
    created_at,
    updated_at
   FROM public.players;


--
-- Name: presence_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.presence_snapshots (
    at timestamp with time zone NOT NULL,
    online integer NOT NULL,
    members integer NOT NULL,
    guests integer NOT NULL,
    by_place jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: presence_snapshots; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.presence_snapshots AS
 SELECT at,
    online,
    members,
    guests,
    by_place
   FROM public.presence_snapshots;


--
-- Name: reward_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reward_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title character varying(40) NOT NULL,
    mail_body character varying(200) DEFAULT ''::character varying NOT NULL,
    amount bigint NOT NULL,
    target character varying(20) NOT NULL,
    target_spec jsonb DEFAULT '{}'::jsonb NOT NULL,
    reason character varying(500) NOT NULL,
    status character varying(12) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_by uuid NOT NULL,
    run_by uuid,
    frozen_at timestamp with time zone,
    recipients integer DEFAULT 0 NOT NULL,
    paid integer DEFAULT 0 NOT NULL,
    skipped integer DEFAULT 0 NOT NULL,
    paid_total bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT ck_campaign_amount CHECK ((amount > 0)),
    CONSTRAINT ck_campaign_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0)),
    CONSTRAINT ck_campaign_status CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'RUNNING'::character varying, 'DONE'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT ck_campaign_target CHECK (((target)::text = ANY ((ARRAY['ALL_MEMBERS'::character varying, 'ACTIVE_SINCE'::character varying])::text[]))),
    CONSTRAINT ck_campaign_title CHECK ((length(TRIM(BOTH FROM title)) > 0))
);


--
-- Name: reward_campaigns; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.reward_campaigns AS
 SELECT id,
    title,
    mail_body,
    amount,
    target,
    target_spec,
    reason,
    status,
    created_by,
    run_by,
    frozen_at,
    recipients,
    paid,
    skipped,
    paid_total,
    created_at,
    finished_at
   FROM public.reward_campaigns;


--
-- Name: sanctions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sanctions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    type character varying(20) NOT NULL,
    starts_at timestamp with time zone DEFAULT now() NOT NULL,
    ends_at timestamp with time zone,
    reason character varying(500) NOT NULL,
    public_reason character varying(200),
    report_id uuid,
    issued_by uuid NOT NULL,
    revoked_by uuid,
    revoked_at timestamp with time zone,
    revoke_reason character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_sanction_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0)),
    CONSTRAINT ck_sanction_revoke CHECK (((revoked_at IS NULL) = (revoked_by IS NULL))),
    CONSTRAINT ck_sanction_type CHECK (((type)::text = ANY ((ARRAY['WARNING'::character varying, 'CHAT_MUTE'::character varying, 'GAME_BAN'::character varying])::text[]))),
    CONSTRAINT ck_sanction_window CHECK (((ends_at IS NULL) OR (ends_at > starts_at)))
);


--
-- Name: sanctions; Type: VIEW; Schema: admin_ro; Owner: -
--

CREATE VIEW admin_ro.sanctions AS
 SELECT id,
    player_id,
    type,
    starts_at,
    ends_at,
    reason,
    public_reason,
    report_id,
    issued_by,
    revoked_by,
    revoked_at,
    revoke_reason,
    created_at
   FROM public.sanctions;


--
-- Name: account_withdrawals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_withdrawals (
    account_id uuid NOT NULL,
    player_id uuid NOT NULL,
    withdrawn_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: activity_spots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.activity_spots (
    id character varying(80) NOT NULL,
    place character varying(80) NOT NULL,
    activity character varying(40) NOT NULL,
    x numeric(8,2) NOT NULL,
    z numeric(8,2) NOT NULL,
    face_x numeric(8,2),
    face_z numeric(8,2),
    min_distance numeric(4,2) DEFAULT 1.5 NOT NULL,
    enabled boolean DEFAULT true NOT NULL
);


--
-- Name: admin_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_preferences (
    admin_player_id uuid NOT NULL,
    prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_admin_preferences_object CHECK ((jsonb_typeof(prefs) = 'object'::text)),
    CONSTRAINT ck_admin_preferences_size CHECK ((octet_length((prefs)::text) <= 16384))
);


--
-- Name: agent_action_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_action_runs (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    action_key uuid NOT NULL,
    activity character varying(40) NOT NULL,
    source character varying(16) NOT NULL,
    status character varying(16) NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    failure_code character varying(40),
    dedupe_key character varying(80),
    detail character varying(300),
    coins integer,
    replays integer DEFAULT 0 NOT NULL,
    selected_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    correlation_id uuid,
    decision_id bigint,
    world_state_version bigint,
    failure_class character varying(24),
    failure_version character varying(16),
    recovery character varying(12),
    server_proof jsonb,
    world_proof jsonb,
    evidence_level character varying(8) DEFAULT 'none'::character varying NOT NULL,
    recovered_from uuid,
    fencing_token bigint,
    CONSTRAINT ck_agent_action_attempts CHECK (((attempts >= 1) AND (attempts <= 100))),
    CONSTRAINT ck_agent_action_evidence CHECK (((evidence_level)::text = ANY ((ARRAY['none'::character varying, 'server'::character varying, 'world'::character varying, 'both'::character varying])::text[]))),
    CONSTRAINT ck_agent_action_proofs CHECK ((((server_proof IS NULL) OR (jsonb_typeof(server_proof) = 'object'::text)) AND ((world_proof IS NULL) OR (jsonb_typeof(world_proof) = 'object'::text)))),
    CONSTRAINT ck_agent_action_recovery CHECK (((recovery IS NULL) OR ((recovery)::text = ANY ((ARRAY['RETRY'::character varying, 'REPLAN'::character varying, 'FALLBACK'::character varying, 'ABANDON'::character varying])::text[])))),
    CONSTRAINT ck_agent_action_source CHECK (((source)::text = ANY ((ARRAY['rule'::character varying, 'ai'::character varying, 'plan'::character varying, 'admin'::character varying, 'goal'::character varying, 'quest'::character varying, 'together'::character varying, 'story'::character varying, 'social'::character varying, 'recovery'::character varying])::text[]))),
    CONSTRAINT ck_agent_action_status CHECK (((status)::text = ANY ((ARRAY['SELECTED'::character varying, 'STARTED'::character varying, 'RUNNING'::character varying, 'DONE'::character varying, 'FAILED'::character varying, 'CANCELLED'::character varying])::text[])))
);


--
-- Name: agent_action_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_action_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_action_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_action_runs_id_seq OWNED BY public.agent_action_runs.id;


--
-- Name: agent_ai_calls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_ai_calls (
    id bigint NOT NULL,
    player_id uuid,
    purpose character varying(24) NOT NULL,
    ok boolean NOT NULL,
    latency_ms integer,
    failure character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    priority character varying(8),
    cached boolean DEFAULT false NOT NULL,
    skipped boolean DEFAULT false NOT NULL,
    prompt_chars integer
);


--
-- Name: agent_ai_calls_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_ai_calls_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_ai_calls_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_ai_calls_id_seq OWNED BY public.agent_ai_calls.id;


--
-- Name: agent_ai_prod_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_ai_prod_runs (
    run_id character varying(64) NOT NULL,
    player_id uuid NOT NULL,
    activity character varying(20) NOT NULL,
    decision_id bigint,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    stage character varying(16) DEFAULT 'fishing'::character varying NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    allowed jsonb,
    CONSTRAINT ck_agent_ai_prod_runs_allowed CHECK (((allowed IS NULL) OR (jsonb_typeof(allowed) = 'object'::text))),
    CONSTRAINT ck_agent_ai_prod_runs_attempts CHECK (((attempts >= 1) AND (attempts <= 2))),
    CONSTRAINT ck_agent_ai_prod_runs_stage CHECK (((stage)::text = ANY ((ARRAY['fishing'::character varying, 'sell'::character varying, 'buy'::character varying])::text[])))
);


--
-- Name: agent_cards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_cards (
    login_id character varying(20) NOT NULL,
    nickname character varying(20) NOT NULL,
    card jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_card_json CHECK ((jsonb_typeof(card) = 'object'::text)),
    CONSTRAINT ck_agent_card_login_id CHECK (((login_id)::text ~ '^[a-z0-9]{4,20}$'::text))
);


--
-- Name: agent_chat_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_chat_claims (
    message_key character varying(120) NOT NULL,
    agent_player_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    counterpart_player_id uuid,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_chat_claim_kind CHECK (((kind)::text = ANY ((ARRAY['reply'::character varying, 'opener'::character varying])::text[])))
);


--
-- Name: agent_chat_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_chat_feedback (
    id bigint NOT NULL,
    agent_player_id uuid NOT NULL,
    text character varying(80) NOT NULL,
    positive boolean NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_chat_feedback_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_chat_feedback_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_chat_feedback_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_chat_feedback_id_seq OWNED BY public.agent_chat_feedback.id;


--
-- Name: agent_chat_style_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_chat_style_profile (
    scope character varying(60) NOT NULL,
    samples integer NOT NULL,
    polite_ratio real NOT NULL,
    casual_ratio real NOT NULL,
    avg_length real NOT NULL,
    length_bucket character varying(8) NOT NULL,
    laugh_ratio real NOT NULL,
    emoticon_ratio real NOT NULL,
    question_ratio real NOT NULL,
    exclaim_ratio real NOT NULL,
    short_ratio real NOT NULL,
    chats_per_hour real NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_chat_style_bucket CHECK (((length_bucket)::text = ANY ((ARRAY['short'::character varying, 'medium'::character varying, 'long'::character varying])::text[])))
);


--
-- Name: agent_conversation_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_conversation_state (
    agent_player_id uuid NOT NULL,
    counterpart_player_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    last_intent character varying(40),
    last_meaning_group character varying(80),
    last_topic character varying(80),
    last_activity character varying(40),
    short_summary character varying(500),
    unanswered_question character varying(200),
    turn_count integer DEFAULT 0 NOT NULL,
    last_spoke_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    unanswered_intent character varying(40),
    promise_activity character varying(40),
    promise_at timestamp with time zone,
    promise_plan_id uuid,
    promise_status character varying(20),
    CONSTRAINT ck_agent_conv_promise_status CHECK (((promise_status IS NULL) OR ((promise_status)::text = ANY ((ARRAY['proposed'::character varying, 'accepted'::character varying, 'declined'::character varying, 'done'::character varying, 'missed'::character varying])::text[]))))
);


--
-- Name: agent_decision_explanations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_decision_explanations (
    id bigint NOT NULL,
    decision_id bigint,
    player_id uuid NOT NULL,
    kind character varying(12) NOT NULL,
    picked character varying(40),
    rule character varying(20),
    engine character varying(8) NOT NULL,
    llm_status character varying(24) NOT NULL,
    goal jsonb DEFAULT '{}'::jsonb NOT NULL,
    personality jsonb DEFAULT '{}'::jsonb NOT NULL,
    scores jsonb DEFAULT '[]'::jsonb NOT NULL,
    excluded jsonb DEFAULT '[]'::jsonb NOT NULL,
    outcome character varying(10),
    failure_code character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT ck_agent_decision_explanations_engine CHECK (((engine)::text = ANY ((ARRAY['rule'::character varying, 'llm'::character varying, 'none'::character varying])::text[]))),
    CONSTRAINT ck_agent_decision_explanations_kind CHECK (((kind)::text = ANY ((ARRAY['activity'::character varying, 'chat'::character varying])::text[]))),
    CONSTRAINT ck_agent_decision_explanations_outcome CHECK (((outcome IS NULL) OR ((outcome)::text = ANY ((ARRAY['success'::character varying, 'failure'::character varying, 'skipped'::character varying])::text[]))))
);


--
-- Name: agent_decision_explanations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_decision_explanations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_decision_explanations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_decision_explanations_id_seq OWNED BY public.agent_decision_explanations.id;


--
-- Name: agent_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_decisions (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    candidates jsonb NOT NULL,
    picked character varying(40) NOT NULL,
    reason character varying(300) NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    decided_by character varying(8) NOT NULL,
    latency_ms integer,
    result character varying(300),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    world_state_version bigint,
    goal_key character varying(80),
    policy_source character varying(8),
    reason_code character varying(40),
    reason_summary character varying(120),
    scored jsonb,
    constraints_checked jsonb,
    expected_cost integer,
    expected_duration_s integer,
    difficulty character varying(8),
    action_key uuid,
    CONSTRAINT ck_agent_decisions_by CHECK (((decided_by)::text = ANY ((ARRAY['ai'::character varying, 'rule'::character varying])::text[]))),
    CONSTRAINT ck_agent_decisions_difficulty CHECK (((difficulty IS NULL) OR ((difficulty)::text = ANY ((ARRAY['LOW'::character varying, 'NORMAL'::character varying, 'HIGH'::character varying])::text[])))),
    CONSTRAINT ck_agent_decisions_policy CHECK (((policy_source IS NULL) OR ((policy_source)::text = ANY ((ARRAY['rule'::character varying, 'ai'::character varying, 'admin'::character varying])::text[]))))
);


--
-- Name: agent_decisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_decisions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_decisions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_decisions_id_seq OWNED BY public.agent_decisions.id;


--
-- Name: agent_driving_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_driving_skills (
    player_id uuid NOT NULL,
    steering double precision NOT NULL,
    braking double precision NOT NULL,
    parking double precision NOT NULL,
    reaction double precision NOT NULL,
    speed_control double precision NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone,
    CONSTRAINT ck_agent_driving_skills CHECK ((((steering >= (0)::double precision) AND (steering <= (1)::double precision)) AND ((braking >= (0)::double precision) AND (braking <= (1)::double precision)) AND ((parking >= (0)::double precision) AND (parking <= (1)::double precision)) AND ((reaction >= (0)::double precision) AND (reaction <= (1)::double precision)) AND ((speed_control >= (0)::double precision) AND (speed_control <= (1)::double precision))))
);


--
-- Name: agent_duty_acks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_duty_acks (
    player_id uuid NOT NULL,
    version bigint NOT NULL,
    on_duty boolean NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_eval_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_eval_snapshots (
    id bigint NOT NULL,
    label character varying(80) NOT NULL,
    window_hours integer NOT NULL,
    report jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_eval_snapshots_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_eval_snapshots_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_eval_snapshots_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_eval_snapshots_id_seq OWNED BY public.agent_eval_snapshots.id;


--
-- Name: agent_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_events (
    event_id uuid NOT NULL,
    player_id uuid NOT NULL,
    type character varying(40) NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    source character varying(8) NOT NULL,
    trust character varying(16) NOT NULL,
    participants jsonb DEFAULT '[]'::jsonb NOT NULL,
    place character varying(80),
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    result character varying(20),
    correlation_id uuid,
    CONSTRAINT ck_agent_events_participants CHECK ((jsonb_typeof(participants) = 'array'::text)),
    CONSTRAINT ck_agent_events_payload CHECK ((jsonb_typeof(payload) = 'object'::text)),
    CONSTRAINT ck_agent_events_source CHECK (((((source)::text = 'server'::text) AND ((trust)::text = 'fact'::text)) OR (((source)::text = 'runner'::text) AND ((trust)::text = 'observation'::text)) OR (((source)::text = 'ai'::text) AND ((trust)::text = 'interpretation'::text))))
);


--
-- Name: agent_game_skill; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_game_skill (
    player_id uuid NOT NULL,
    game character varying(20) NOT NULL,
    tier character varying(12) NOT NULL,
    level real NOT NULL,
    cap real NOT NULL,
    samples integer DEFAULT 0 NOT NULL,
    day_gain real DEFAULT 0 NOT NULL,
    gain_day date,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_game_skill_game CHECK (((game)::text = ANY ((ARRAY['battle'::character varying, 'racing'::character varying])::text[]))),
    CONSTRAINT ck_agent_game_skill_level CHECK (((level >= (0)::double precision) AND (level <= cap) AND (cap <= (1)::double precision))),
    CONSTRAINT ck_agent_game_skill_tier CHECK (((tier)::text = ANY ((ARRAY['beginner'::character varying, 'intermediate'::character varying, 'advanced'::character varying])::text[])))
);


--
-- Name: agent_game_skill_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_game_skill_history (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    game character varying(20) NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    before real NOT NULL,
    after real NOT NULL,
    metrics jsonb DEFAULT '{}'::jsonb NOT NULL,
    ignored character varying(30)
);


--
-- Name: agent_game_skill_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_game_skill_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_game_skill_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_game_skill_history_id_seq OWNED BY public.agent_game_skill_history.id;


--
-- Name: agent_goal_failures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_goal_failures (
    id bigint NOT NULL,
    goal_id uuid NOT NULL,
    code character varying(40) NOT NULL,
    detail character varying(200),
    action character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_goal_failures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_goal_failures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_goal_failures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_goal_failures_id_seq OWNED BY public.agent_goal_failures.id;


--
-- Name: agent_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    goal_key character varying(80) NOT NULL,
    parent_key character varying(80),
    level character varying(8) NOT NULL,
    kind character varying(32) NOT NULL,
    title character varying(80) NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    done_when jsonb DEFAULT '{}'::jsonb NOT NULL,
    abandon_when jsonb DEFAULT '{}'::jsonb NOT NULL,
    priority smallint DEFAULT 50 NOT NULL,
    status character varying(12) DEFAULT 'ACTIVE'::character varying NOT NULL,
    progress real DEFAULT 0 NOT NULL,
    failures integer DEFAULT 0 NOT NULL,
    blocker jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT ck_agent_goal_finished CHECK ((((status)::text = ANY ((ARRAY['DONE'::character varying, 'ABANDONED'::character varying])::text[])) = (finished_at IS NOT NULL))),
    CONSTRAINT ck_agent_goal_json CHECK (((jsonb_typeof(params) = 'object'::text) AND (jsonb_typeof(done_when) = 'object'::text) AND (jsonb_typeof(abandon_when) = 'object'::text))),
    CONSTRAINT ck_agent_goal_level CHECK (((level)::text = ANY ((ARRAY['long'::character varying, 'mid'::character varying, 'short'::character varying])::text[]))),
    CONSTRAINT ck_agent_goal_priority CHECK (((priority >= 0) AND (priority <= 100))),
    CONSTRAINT ck_agent_goal_progress CHECK (((progress >= (0)::double precision) AND (progress <= (1)::double precision))),
    CONSTRAINT ck_agent_goal_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'BLOCKED'::character varying, 'DONE'::character varying, 'ABANDONED'::character varying])::text[])))
);


--
-- Name: agent_heartbeats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_heartbeats (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    activity character varying(40) NOT NULL,
    state character varying(20) NOT NULL,
    place character varying(80),
    x real,
    z real,
    progress bigint DEFAULT 0 NOT NULL,
    waiting character varying(40),
    forced boolean DEFAULT false NOT NULL,
    belief_coins bigint,
    actual_coins bigint,
    belief_fish integer,
    actual_fish integer,
    travel_mode character varying(10),
    travel_phase character varying(20),
    dest_place character varying(80),
    dest_x real,
    dest_z real,
    stuck_reason character varying(20),
    stuck_seconds integer DEFAULT 0 NOT NULL,
    fencing_token bigint,
    CONSTRAINT ck_agent_heartbeats_stuck_seconds CHECK (((stuck_seconds >= 0) AND (stuck_seconds <= 86400))),
    CONSTRAINT ck_agent_heartbeats_travel_mode CHECK (((travel_mode IS NULL) OR ((travel_mode)::text = ANY ((ARRAY['walk'::character varying, 'run'::character varying, 'car'::character varying, 'subway'::character varying])::text[]))))
);


--
-- Name: COLUMN agent_heartbeats.fencing_token; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.agent_heartbeats.fencing_token IS 'Current runner lease token; NULL legacy observations cannot ground interactive activity replies';


--
-- Name: agent_heartbeats_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_heartbeats_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_heartbeats_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_heartbeats_id_seq OWNED BY public.agent_heartbeats.id;


--
-- Name: agent_home_demolition_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_home_demolition_items (
    run_id uuid NOT NULL,
    property_asset_id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    space_id uuid,
    x double precision,
    z double precision,
    rot integer,
    status character varying(10) DEFAULT 'PENDING'::character varying NOT NULL,
    paid_buy bigint,
    paid_build bigint,
    paid_exterior bigint,
    paid_decor bigint,
    gross_refund bigint,
    debt_settled bigint,
    debt_written_off bigint,
    cash_refund bigint,
    aquarium_fish integer,
    hold_reason text,
    processed_at timestamp with time zone,
    CONSTRAINT ck_agent_home_demolition_money CHECK ((((status)::text <> 'DONE'::text) OR ((gross_refund >= 0) AND (debt_settled >= 0) AND (debt_written_off >= 0) AND (cash_refund = (gross_refund - debt_settled)) AND (gross_refund = (((paid_buy + paid_build) + paid_exterior) + paid_decor))))),
    CONSTRAINT ck_agent_home_demolition_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'DONE'::character varying, 'HELD'::character varying, 'SKIPPED'::character varying])::text[])))
);


--
-- Name: agent_home_demolition_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_home_demolition_runs (
    id uuid NOT NULL,
    created_by uuid,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);


--
-- Name: agent_interactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_interactions (
    id bigint NOT NULL,
    agent_id uuid NOT NULL,
    other_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    outcome character varying(16),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_interaction_kind CHECK (((kind)::text = ANY ((ARRAY['together'::character varying, 'chat'::character varying, 'compete'::character varying, 'gift'::character varying, 'promise'::character varying])::text[]))),
    CONSTRAINT ck_agent_interaction_outcome CHECK (((outcome IS NULL) OR ((outcome)::text = ANY ((ARRAY['win'::character varying, 'lose'::character varying, 'draw'::character varying, 'accepted'::character varying, 'declined'::character varying, 'completed'::character varying, 'failed'::character varying, 'no_show'::character varying, 'repaired'::character varying])::text[])))),
    CONSTRAINT ck_agent_interaction_self CHECK ((agent_id <> other_id))
);


--
-- Name: agent_interactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_interactions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_interactions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_interactions_id_seq OWNED BY public.agent_interactions.id;


--
-- Name: agent_journal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_journal (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    activity character varying(40) NOT NULL,
    coins integer,
    count integer,
    summary character varying(300) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_journal_kind CHECK (((kind)::text = ANY ((ARRAY['did'::character varying, 'heard'::character varying, 'chat'::character varying, 'plan'::character varying])::text[])))
);


--
-- Name: agent_journal_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_journal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_journal_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_journal_id_seq OWNED BY public.agent_journal.id;


--
-- Name: agent_learned_params; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_learned_params (
    player_id uuid NOT NULL,
    param_key character varying(80) NOT NULL,
    value double precision NOT NULL,
    samples integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_learned_key CHECK (((param_key)::text ~ '^(success|duration_ms|income|cost|strategy|interest|partner)\.[a-z0-9_.:-]{1,60}$'::text)),
    CONSTRAINT ck_agent_learned_samples CHECK ((samples >= 0))
);


--
-- Name: agent_leases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_leases (
    player_id uuid NOT NULL,
    holder character varying(80) NOT NULL,
    token bigint NOT NULL,
    acquired_at timestamp with time zone DEFAULT now() NOT NULL,
    renewed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_agent_leases_token CHECK ((token >= 1))
);


--
-- Name: agent_memories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_memories (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(12) NOT NULL,
    origin character varying(8) NOT NULL,
    subject character varying(80) NOT NULL,
    counterpart_id uuid,
    content character varying(300) NOT NULL,
    facts jsonb DEFAULT '{}'::jsonb NOT NULL,
    importance smallint DEFAULT 3 NOT NULL,
    source_event_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_recalled_at timestamp with time zone,
    recall_count integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT ck_agent_memory_facts CHECK ((jsonb_typeof(facts) = 'object'::text)),
    CONSTRAINT ck_agent_memory_importance CHECK (((importance >= 1) AND (importance <= 10))),
    CONSTRAINT ck_agent_memory_kind CHECK (((kind)::text = ANY ((ARRAY['fact'::character varying, 'episode'::character varying, 'relation'::character varying, 'conversation'::character varying, 'summary'::character varying, 'procedure'::character varying])::text[]))),
    CONSTRAINT ck_agent_memory_origin CHECK (((origin)::text = ANY ((ARRAY['direct'::character varying, 'claim'::character varying, 'rumor'::character varying, 'ai'::character varying])::text[]))),
    CONSTRAINT ck_agent_memory_summary_ai CHECK ((((kind)::text = 'summary'::text) = ((origin)::text = 'ai'::text)))
);


--
-- Name: agent_memories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_memories_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_memories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_memories_id_seq OWNED BY public.agent_memories.id;


--
-- Name: agent_population_patterns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_population_patterns (
    week_start date NOT NULL,
    patterns jsonb NOT NULL,
    eligible_users integer NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_population_group CHECK ((eligible_users >= 20))
);


--
-- Name: agent_population_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_population_runs (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    trigger character varying(20) NOT NULL,
    target integer NOT NULL,
    before_count integer NOT NULL,
    needed integer NOT NULL,
    created integer NOT NULL,
    failed integer NOT NULL,
    retried integer NOT NULL,
    last_failure_code character varying(40),
    last_failure_reason character varying(200)
);


--
-- Name: agent_population_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_population_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_population_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_population_runs_id_seq OWNED BY public.agent_population_runs.id;


--
-- Name: agent_runtime_controls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_runtime_controls (
    player_id uuid NOT NULL,
    forced_activity character varying(20),
    stats jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    consumed_at timestamp with time zone,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT ck_agent_runtime_activity CHECK (((forced_activity IS NULL) OR ((forced_activity)::text = ANY ((ARRAY['fishing'::character varying, 'explore'::character varying, 'home'::character varying, 'chat'::character varying, 'farming'::character varying, 'minigame'::character varying])::text[])) OR ((forced_activity)::text ~ '^place:[A-Za-z0-9_]{1,40}$'::text)))
);


--
-- Name: agent_runtime_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_runtime_state (
    player_id uuid NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    state jsonb DEFAULT '{}'::jsonb NOT NULL,
    ledger jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    world_version bigint DEFAULT 0 NOT NULL,
    ledger_version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT ck_agent_runtime_state_object CHECK (((jsonb_typeof(state) = 'object'::text) AND (jsonb_typeof(ledger) = 'object'::text)))
);


--
-- Name: agent_showroom_purchases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_showroom_purchases (
    player_id uuid NOT NULL,
    model_code character varying(40) NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    purchased_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_social_plan_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_social_plan_members (
    plan_id uuid NOT NULL,
    player_id uuid NOT NULL,
    role character varying(20) NOT NULL,
    response character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    responded_at timestamp with time zone,
    arrived_at timestamp with time zone,
    CONSTRAINT ck_agent_social_member_response CHECK (((response)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'LEFT'::character varying])::text[]))),
    CONSTRAINT ck_agent_social_member_role CHECK (((role)::text = ANY ((ARRAY['host'::character varying, 'guest'::character varying])::text[])))
);


--
-- Name: agent_social_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_social_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    creator_player_id uuid NOT NULL,
    activity character varying(40) NOT NULL,
    place character varying(80) NOT NULL,
    game character varying(40),
    scheduled_at timestamp with time zone,
    status character varying(20) DEFAULT 'PROPOSED'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    correlation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    replan_count smallint DEFAULT 0 NOT NULL,
    interaction jsonb,
    CONSTRAINT ck_agent_social_plan_replan_count CHECK (((replan_count >= 0) AND (replan_count <= 1))),
    CONSTRAINT ck_agent_social_plan_status CHECK (((status)::text = ANY ((ARRAY['PROPOSED'::character varying, 'ACCEPTED'::character varying, 'MEETING'::character varying, 'ACTIVE'::character varying, 'DONE'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: COLUMN agent_social_plans.interaction; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.agent_social_plans.interaction IS 'Server-created conversation/connection/lease contract; executed by the existing life runner';


--
-- Name: agent_spot_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_spot_queue (
    place character varying(80) NOT NULL,
    activity character varying(40) NOT NULL,
    player_id uuid NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_until timestamp with time zone NOT NULL
);


--
-- Name: agent_story_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_story_events (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    act character varying(20) NOT NULL,
    objective_code character varying(60) NOT NULL,
    event_type character varying(40) NOT NULL,
    npc_code character varying(40),
    result character varying(20) NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    correlation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_story_event_detail CHECK ((jsonb_typeof(detail) = 'object'::text))
);


--
-- Name: agent_story_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_story_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_story_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_story_events_id_seq OWNED BY public.agent_story_events.id;


--
-- Name: agent_story_execution; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_story_execution (
    player_id uuid NOT NULL,
    act character varying(20) NOT NULL,
    objective_code character varying(60) NOT NULL,
    task_kind character varying(40) NOT NULL,
    status character varying(20) DEFAULT 'IDLE'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    blocker_code character varying(60),
    blocker_detail jsonb,
    next_retry_at timestamp with time zone,
    paused boolean DEFAULT false NOT NULL,
    last_action_at timestamp with time zone DEFAULT now() NOT NULL,
    last_evidence_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_story_execution_attempts CHECK ((attempts >= 0)),
    CONSTRAINT ck_agent_story_execution_status CHECK (((status)::text = ANY ((ARRAY['IDLE'::character varying, 'PLANNED'::character varying, 'RUNNING'::character varying, 'WAITING'::character varying, 'BLOCKED'::character varying])::text[])))
);


--
-- Name: agent_utterance_generation_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_utterance_generation_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent character varying(40) NOT NULL,
    speech_style character varying(30) NOT NULL,
    requested_count integer NOT NULL,
    persona_constraints jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(20) DEFAULT 'queued'::character varying NOT NULL,
    model character varying(80),
    accepted_count integer DEFAULT 0 NOT NULL,
    rejected_count integer DEFAULT 0 NOT NULL,
    error character varying(500),
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT ck_agent_utt_batch_count CHECK (((requested_count >= 1) AND (requested_count <= 50))),
    CONSTRAINT ck_agent_utt_batch_status CHECK (((status)::text = ANY ((ARRAY['queued'::character varying, 'generating'::character varying, 'validating'::character varying, 'completed'::character varying, 'failed'::character varying])::text[])))
);


--
-- Name: agent_utterance_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_utterance_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    intent character varying(40) NOT NULL,
    meaning_group character varying(80) NOT NULL,
    speech_style character varying(30) NOT NULL,
    persona_tags jsonb DEFAULT '[]'::jsonb NOT NULL,
    activity_tags jsonb DEFAULT '[]'::jsonb NOT NULL,
    relationship_min character varying(20) DEFAULT 'stranger'::character varying NOT NULL,
    context_tags jsonb DEFAULT '[]'::jsonb NOT NULL,
    language character varying(10) DEFAULT 'ko'::character varying NOT NULL,
    text character varying(120) NOT NULL,
    normalized_text character varying(120) NOT NULL,
    text_hash character(64) NOT NULL,
    quality_score smallint DEFAULT 70 NOT NULL,
    source character varying(20) NOT NULL,
    generation_batch_id uuid,
    enabled boolean DEFAULT true NOT NULL,
    review_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    rejection_reason character varying(200),
    embedding real[],
    embedding_model character varying(80),
    embedding_version integer,
    embedded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_agent_utt_intent CHECK (((intent)::text = ANY ((ARRAY['CALL_NAME'::character varying, 'GREETING'::character varying, 'WHAT_DOING'::character varying, 'WHERE_ARE_YOU'::character varying, 'WHY'::character varying, 'INVITE'::character varying, 'INVITE_ACCEPT'::character varying, 'INVITE_DECLINE'::character varying, 'ACTIVITY_COMMENT'::character varying, 'GOAL_PROGRESS'::character varying, 'RECENT_EVENT'::character varying, 'FOLLOW_UP'::character varying, 'ACKNOWLEDGE'::character varying, 'UNKNOWN'::character varying, 'SMALL_TALK'::character varying])::text[]))),
    CONSTRAINT ck_agent_utt_language CHECK (((language)::text = ANY ((ARRAY['ko'::character varying, 'en'::character varying, 'ja'::character varying, 'zh'::character varying])::text[]))),
    CONSTRAINT ck_agent_utt_quality CHECK (((quality_score >= 0) AND (quality_score <= 100))),
    CONSTRAINT ck_agent_utt_rel CHECK (((relationship_min)::text = ANY ((ARRAY['stranger'::character varying, 'acquaintance'::character varying, 'friend'::character varying, 'close'::character varying])::text[]))),
    CONSTRAINT ck_agent_utt_review CHECK (((review_status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[]))),
    CONSTRAINT ck_agent_utt_source CHECK (((source)::text = ANY ((ARRAY['seed'::character varying, 'ai'::character varying, 'admin'::character varying, 'user_chat'::character varying])::text[])))
);


--
-- Name: agent_utterance_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_utterance_usage (
    id bigint NOT NULL,
    agent_player_id uuid NOT NULL,
    counterpart_player_id uuid,
    template_id uuid,
    intent character varying(40) NOT NULL,
    meaning_group character varying(80),
    rendered_text character varying(120),
    conversation_id uuid,
    message_id character varying(80),
    used_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_utterance_usage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_utterance_usage_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: agent_utterance_usage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_utterance_usage_id_seq OWNED BY public.agent_utterance_usage.id;


--
-- Name: agent_workforce; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_workforce (
    id smallint DEFAULT 1 NOT NULL,
    mode character varying(12) DEFAULT 'auto'::character varying NOT NULL,
    target_online integer DEFAULT 30 NOT NULL,
    shift_hours integer DEFAULT 3 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    population_target integer DEFAULT 150 NOT NULL,
    fixed_on_minute integer DEFAULT 540 NOT NULL,
    fixed_off_minute integer DEFAULT 1320 NOT NULL,
    settings_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT agent_workforce_fixed_off_minute_check CHECK (((fixed_off_minute >= 0) AND (fixed_off_minute <= 1439))),
    CONSTRAINT agent_workforce_fixed_on_minute_check CHECK (((fixed_on_minute >= 0) AND (fixed_on_minute <= 1439))),
    CONSTRAINT agent_workforce_id_check CHECK ((id = 1)),
    CONSTRAINT agent_workforce_mode_check CHECK (((mode)::text = ANY ((ARRAY['auto'::character varying, 'all_in'::character varying, 'all_out'::character varying, 'fixed'::character varying])::text[]))),
    CONSTRAINT agent_workforce_population_target_check CHECK (((population_target >= 0) AND (population_target <= 300))),
    CONSTRAINT agent_workforce_shift_hours_check CHECK (((shift_hours >= 1) AND (shift_hours <= 24))),
    CONSTRAINT agent_workforce_target_online_check CHECK (((target_online >= 0) AND (target_online <= 500)))
);


--
-- Name: analytics_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_events (
    event_id uuid NOT NULL,
    event_name character varying(40) NOT NULL,
    source character varying(10) NOT NULL,
    stage character varying(20) NOT NULL,
    actor_hash character(64) NOT NULL,
    job_id uuid,
    duration_ms bigint,
    failure_code character varying(60),
    dedup_key character varying(200) NOT NULL,
    client_event_id uuid,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_analytics_event_actor_hash CHECK ((actor_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_analytics_event_duration CHECK (((duration_ms IS NULL) OR (duration_ms >= 0))),
    CONSTRAINT ck_analytics_event_failure_code CHECK (((failure_code IS NULL) OR ((failure_code)::text ~ '^[A-Z0-9_]{1,60}$'::text))),
    CONSTRAINT ck_analytics_event_failure_pair CHECK ((((event_name)::text = ANY ((ARRAY['generation_failed'::character varying, 'vehicle_save_failed'::character varying])::text[])) = (failure_code IS NOT NULL))),
    CONSTRAINT ck_analytics_event_name CHECK (((event_name)::text = ANY ((ARRAY['generation_started'::character varying, 'generation_succeeded'::character varying, 'generation_failed'::character varying, 'vehicle_save_started'::character varying, 'vehicle_saved'::character varying, 'vehicle_save_failed'::character varying, 'vehicle_drive_started'::character varying])::text[]))),
    CONSTRAINT ck_analytics_event_source CHECK (((source)::text = ANY ((ARRAY['SERVER'::character varying, 'CLIENT'::character varying])::text[]))),
    CONSTRAINT ck_analytics_event_stage CHECK (((stage)::text = ANY ((ARRAY['GENERATION'::character varying, 'SAVE'::character varying, 'DRIVE'::character varying])::text[])))
);


--
-- Name: TABLE analytics_events; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.analytics_events IS '베타 분석 이벤트. 생성 -> 저장 -> 운전 퍼널과 실패 코드 집계용.';


--
-- Name: COLUMN analytics_events.source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_events.source IS 'SERVER = 백엔드가 기록(신뢰), CLIENT = 프론트가 보냄(조작 가능)';


--
-- Name: COLUMN analytics_events.actor_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_events.actor_hash IS 'HMAC-SHA256(서버 비밀, player id). 원래 id 로 되돌릴 수 없다.';


--
-- Name: COLUMN analytics_events.duration_ms; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_events.duration_ms IS '서버가 잰 처리 시간. 클라이언트가 보낸 값은 쓰지 않는다.';


--
-- Name: COLUMN analytics_events.failure_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_events.failure_code IS '오류 코드만. 자유 문장 메시지는 개인정보가 섞일 수 있어 남기지 않는다.';


--
-- Name: announcements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.announcements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind character varying(10) NOT NULL,
    title character varying(40) NOT NULL,
    body character varying(200) DEFAULT ''::character varying NOT NULL,
    starts_at timestamp with time zone DEFAULT now() NOT NULL,
    ends_at timestamp with time zone,
    announced_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_announcement_kind CHECK (((kind)::text = ANY ((ARRAY['TOAST'::character varying, 'BANNER'::character varying])::text[]))),
    CONSTRAINT ck_announcement_title CHECK ((length(TRIM(BOTH FROM title)) > 0)),
    CONSTRAINT ck_announcement_window CHECK (((ends_at IS NULL) OR (ends_at > starts_at)))
);


--
-- Name: asset_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    asset_id uuid NOT NULL,
    uploaded_file_id uuid NOT NULL,
    file_role character varying(20) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_asset_file_role CHECK (((file_role)::text = ANY ((ARRAY['GLB'::character varying, 'THUMBNAIL'::character varying])::text[])))
);


--
-- Name: asset_licenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_licenses (
    id uuid NOT NULL,
    trade_id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    player_id uuid NOT NULL,
    license_type character varying(30) DEFAULT 'PERMANENT_PERSONAL'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT asset_licenses_license_type_check CHECK (((license_type)::text = 'PERMANENT_PERSONAL'::text))
);


--
-- Name: asset_style_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_style_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(60) NOT NULL,
    version integer NOT NULL,
    shader_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    material_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    palette_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(20) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_style_profile_status CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'ACTIVE'::character varying, 'RETIRED'::character varying])::text[]))),
    CONSTRAINT ck_style_profile_version CHECK ((version > 0))
);


--
-- Name: asset_transfers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_transfers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    asset_id uuid NOT NULL,
    from_player_id uuid,
    to_player_id uuid,
    transfer_type character varying(20) NOT NULL,
    business_operation_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_asset_transfer_create_origin CHECK ((((transfer_type)::text <> 'CREATE'::text) OR (from_player_id IS NULL))),
    CONSTRAINT ck_asset_transfer_parties CHECK (((((transfer_type)::text = 'CREATE'::text) AND (from_player_id IS NULL) AND (to_player_id IS NOT NULL)) OR (((transfer_type)::text = ANY ((ARRAY['PURCHASE'::character varying, 'GIFT'::character varying])::text[])) AND (from_player_id IS NOT NULL) AND (to_player_id IS NOT NULL)) OR (((transfer_type)::text = 'SALE'::text) AND (from_player_id IS NOT NULL) AND (to_player_id IS NULL)) OR (((transfer_type)::text = 'ADMIN_RECOVERY'::text) AND (to_player_id IS NOT NULL)))),
    CONSTRAINT ck_asset_transfer_type CHECK (((transfer_type)::text = ANY ((ARRAY['CREATE'::character varying, 'PURCHASE'::character varying, 'SALE'::character varying, 'GIFT'::character varying, 'ADMIN_RECOVERY'::character varying])::text[])))
);


--
-- Name: attendance_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_claims (
    player_id uuid NOT NULL,
    claim_date date NOT NULL,
    day smallint NOT NULL,
    coins integer DEFAULT 0 NOT NULL,
    item_code character varying(64),
    title_code character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_claims_day_check CHECK (((day >= 1) AND (day <= 7)))
);


--
-- Name: battle_artworks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.battle_artworks (
    player_id uuid NOT NULL,
    category_id character varying(16) NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    art_data text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT battle_artworks_category_id_check CHECK (((category_id)::text = ANY ((ARRAY['pistol'::character varying, 'rifle'::character varying, 'shotgun'::character varying])::text[])))
);


--
-- Name: battle_matches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.battle_matches (
    id uuid NOT NULL,
    rule_version character varying(48) NOT NULL,
    server_run_id uuid NOT NULL,
    status character varying(16) NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    game_mode character varying(8),
    humans smallint,
    elapsed_seconds double precision,
    end_reason character varying(16),
    ended_by uuid,
    simulated boolean DEFAULT false NOT NULL,
    CONSTRAINT battle_matches_end_reason_check CHECK (((end_reason)::text = ANY ((ARRAY['last_standing'::character varying, 'time_limit'::character varying, 'all_left'::character varying, 'admin'::character varying, 'countdown_cancel'::character varying, 'server_stop'::character varying])::text[]))),
    CONSTRAINT battle_matches_status_check CHECK (((status)::text = ANY ((ARRAY['playing'::character varying, 'finished'::character varying, 'aborted'::character varying])::text[])))
);


--
-- Name: battle_practice_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.battle_practice_results (
    match_id uuid NOT NULL,
    player_id uuid NOT NULL,
    difficulty character varying(16) NOT NULL,
    placement integer NOT NULL,
    participants integer NOT NULL,
    kills integer NOT NULL,
    damage bigint NOT NULL,
    survived double precision NOT NULL,
    engaged boolean NOT NULL,
    left_match boolean NOT NULL,
    finished_at timestamp with time zone DEFAULT now() NOT NULL,
    match_elapsed_seconds double precision,
    CONSTRAINT battle_practice_results_participants_check CHECK (((participants >= 1) AND (participants <= 8))),
    CONSTRAINT battle_practice_results_placement_check CHECK (((placement >= 1) AND (placement <= 8)))
);


--
-- Name: battle_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.battle_results (
    match_id uuid NOT NULL,
    player_id uuid NOT NULL,
    placement integer NOT NULL,
    kills integer NOT NULL,
    damage bigint NOT NULL,
    survived double precision NOT NULL,
    left_match boolean DEFAULT false NOT NULL,
    engaged boolean,
    CONSTRAINT battle_results_placement_check CHECK (((placement >= 1) AND (placement <= 8)))
);


--
-- Name: boat_aquarium_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.boat_aquarium_events (
    id bigint NOT NULL,
    player_id uuid,
    action character varying(24) NOT NULL,
    outcome character varying(12) NOT NULL,
    code character varying(48),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT boat_aquarium_events_outcome_check CHECK (((outcome)::text = ANY ((ARRAY['FAILED'::character varying, 'DUPLICATE'::character varying])::text[])))
);


--
-- Name: boat_aquarium_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.boat_aquarium_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: boat_aquarium_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.boat_aquarium_events_id_seq OWNED BY public.boat_aquarium_events.id;


--
-- Name: business_missions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_missions (
    business_id uuid NOT NULL,
    week_start date NOT NULL,
    code character varying(24) NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    target integer NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    done_at timestamp with time zone,
    CONSTRAINT ck_business_mission CHECK (((progress >= 0) AND (target > 0) AND (attempts >= 0)))
);


--
-- Name: business_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    sector character varying(16) NOT NULL,
    status character varying(10) DEFAULT 'ACTIVE'::character varying NOT NULL,
    registration_fee bigint NOT NULL,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    business_operation_id uuid NOT NULL,
    site_property_id uuid,
    equipment_level smallint DEFAULT 1 NOT NULL,
    reputation smallint DEFAULT 30 NOT NULL,
    investment_total bigint DEFAULT 0 NOT NULL,
    CONSTRAINT ck_business_equipment CHECK (((equipment_level >= 1) AND (equipment_level <= 3))),
    CONSTRAINT ck_business_fee CHECK ((registration_fee >= 0)),
    CONSTRAINT ck_business_investment CHECK ((investment_total >= 0)),
    CONSTRAINT ck_business_reputation CHECK (((reputation >= 0) AND (reputation <= 100))),
    CONSTRAINT ck_business_sector CHECK (((sector)::text = ANY ((ARRAY['FISHERY'::character varying, 'AGRI'::character varying, 'MOTORSPORT'::character varying, 'REAL_ESTATE'::character varying])::text[]))),
    CONSTRAINT ck_business_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'CLOSED'::character varying])::text[])))
);


--
-- Name: business_reputation_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_reputation_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    settlement_id uuid,
    reason character varying(24) NOT NULL,
    delta integer NOT NULL,
    reputation_after smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: business_settlements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_settlements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    player_id uuid NOT NULL,
    sector character varying(16) NOT NULL,
    week_start date NOT NULL,
    period_start timestamp with time zone NOT NULL,
    period_end timestamp with time zone NOT NULL,
    sales_count integer NOT NULL,
    contract_target integer NOT NULL,
    contract_met boolean NOT NULL,
    inventory integer DEFAULT 0 NOT NULL,
    revenue bigint NOT NULL,
    bonus bigint NOT NULL,
    operating_cost bigint NOT NULL,
    penalty bigint NOT NULL,
    tax bigint NOT NULL,
    net_profit bigint NOT NULL,
    coin_delta bigint NOT NULL,
    balance_after bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tax_basis character varying(8) DEFAULT 'GROSS'::character varying NOT NULL,
    stock_sold integer DEFAULT 0 NOT NULL,
    stock_value bigint DEFAULT 0 NOT NULL,
    markup bigint DEFAULT 0 NOT NULL,
    packaging_cost bigint DEFAULT 0 NOT NULL,
    profit_cap_cut bigint DEFAULT 0 NOT NULL,
    sales_cap integer DEFAULT 0 NOT NULL,
    reputation_after smallint,
    v2 boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_business_settlement_amounts CHECK (((revenue >= 0) AND (bonus >= 0) AND (operating_cost >= 0) AND (penalty >= 0) AND (tax >= 0) AND (sales_count >= 0) AND (balance_after >= 0) AND (stock_sold >= 0) AND (stock_value >= 0) AND (markup >= 0) AND (packaging_cost >= 0) AND (profit_cap_cut >= 0) AND (sales_cap >= 0) AND ((tax_basis)::text = ANY ((ARRAY['GROSS'::character varying, 'MADE'::character varying])::text[])) AND (coin_delta = (((((((stock_value + bonus) + markup) - operating_cost) - packaging_cost) - penalty) - tax) - profit_cap_cut)) AND (net_profit =
CASE tax_basis
    WHEN 'MADE'::text THEN (coin_delta - stock_value)
    ELSE ((revenue + coin_delta) - stock_value)
END)))
);


--
-- Name: business_stock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_stock (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    player_id uuid NOT NULL,
    item_code character varying(64) NOT NULL,
    source_id uuid,
    qty integer NOT NULL,
    sold_qty integer DEFAULT 0 NOT NULL,
    discarded_qty integer DEFAULT 0 NOT NULL,
    unit_value bigint NOT NULL,
    delivered_at timestamp with time zone DEFAULT now() NOT NULL,
    business_operation_id uuid NOT NULL,
    CONSTRAINT ck_business_stock_qty CHECK (((qty > 0) AND (sold_qty >= 0) AND (discarded_qty >= 0) AND ((sold_qty + discarded_qty) <= qty))),
    CONSTRAINT ck_business_stock_value CHECK ((unit_value >= 0))
);


--
-- Name: casino_blackjack_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_blackjack_members (
    room_id uuid NOT NULL,
    player_id uuid NOT NULL,
    seat_no smallint NOT NULL,
    join_order bigint NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    window_id uuid,
    window_open boolean DEFAULT true NOT NULL,
    window_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT casino_blackjack_members_seat_no_check CHECK (((seat_no >= 1) AND (seat_no <= 6)))
);


--
-- Name: casino_blackjack_members_join_order_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.casino_blackjack_members ALTER COLUMN join_order ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.casino_blackjack_members_join_order_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: casino_blackjack_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_blackjack_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_name character varying(30) NOT NULL,
    password_hash character varying(255),
    active boolean DEFAULT true NOT NULL,
    phase character varying(16) DEFAULT 'START'::character varying NOT NULL,
    round_no bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    solo boolean DEFAULT false NOT NULL,
    CONSTRAINT casino_blackjack_rooms_phase_check CHECK (((phase)::text = ANY ((ARRAY['START'::character varying, 'BETTING'::character varying, 'PLAYING'::character varying, 'COMPLETE'::character varying])::text[]))),
    CONSTRAINT casino_blackjack_rooms_round_no_check CHECK ((round_no >= 0)),
    CONSTRAINT ck_blackjack_room_name CHECK ((((room_name)::text = btrim((room_name)::text)) AND ((room_name)::text <> ''::text)))
);


--
-- Name: casino_blackjack_round_bots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_blackjack_round_bots (
    round_id uuid NOT NULL,
    seat_no smallint NOT NULL,
    nickname character varying(30) NOT NULL,
    wager bigint NOT NULL,
    cards text DEFAULT ''::text NOT NULL,
    status character varying(16) DEFAULT 'WAITING'::character varying NOT NULL,
    payout bigint,
    CONSTRAINT casino_blackjack_round_bots_payout_check CHECK ((payout >= 0)),
    CONSTRAINT casino_blackjack_round_bots_seat_no_check CHECK ((seat_no = ANY (ARRAY[2, 3]))),
    CONSTRAINT casino_blackjack_round_bots_status_check CHECK (((status)::text = ANY ((ARRAY['WAITING'::character varying, 'STAND'::character varying, 'BUST'::character varying, 'BLACKJACK'::character varying])::text[]))),
    CONSTRAINT casino_blackjack_round_bots_wager_check CHECK ((wager > 0))
);


--
-- Name: casino_blackjack_round_players; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_blackjack_round_players (
    round_id uuid NOT NULL,
    player_id uuid NOT NULL,
    seat_no smallint NOT NULL,
    wager bigint,
    cards text DEFAULT ''::text NOT NULL,
    status character varying(16) DEFAULT 'WAITING'::character varying NOT NULL,
    payout bigint,
    bet_operation_id uuid,
    settlement_operation_id uuid,
    settled_at timestamp with time zone,
    CONSTRAINT casino_blackjack_round_players_payout_check CHECK ((payout >= 0)),
    CONSTRAINT casino_blackjack_round_players_status_check CHECK (((status)::text = ANY ((ARRAY['WAITING'::character varying, 'PLAYING'::character varying, 'STAND'::character varying, 'BUST'::character varying, 'BLACKJACK'::character varying, 'FORFEIT'::character varying])::text[]))),
    CONSTRAINT casino_blackjack_round_players_wager_check CHECK ((wager > 0)),
    CONSTRAINT ck_blackjack_settled CHECK ((((payout IS NULL) AND (settled_at IS NULL)) OR ((payout IS NOT NULL) AND (wager IS NOT NULL) AND (settled_at IS NOT NULL))))
);


--
-- Name: casino_blackjack_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_blackjack_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    round_no bigint NOT NULL,
    phase character varying(16) DEFAULT 'BETTING'::character varying NOT NULL,
    deck_cards text DEFAULT ''::text NOT NULL,
    dealer_cards text DEFAULT ''::text NOT NULL,
    turn_player_id uuid,
    deadline_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    currency text DEFAULT 'LOUNGE_CHIP'::text NOT NULL,
    CONSTRAINT casino_blackjack_rounds_currency_check CHECK ((currency = ANY (ARRAY['COIN'::text, 'LOUNGE_CHIP'::text]))),
    CONSTRAINT casino_blackjack_rounds_phase_check CHECK (((phase)::text = ANY ((ARRAY['BETTING'::character varying, 'PLAYING'::character varying, 'COMPLETE'::character varying])::text[]))),
    CONSTRAINT casino_blackjack_rounds_round_no_check CHECK ((round_no > 0))
);


--
-- Name: casino_chip_spins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_chip_spins (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    reel_a smallint NOT NULL,
    reel_b smallint NOT NULL,
    reel_c smallint NOT NULL,
    wager integer NOT NULL,
    payout integer NOT NULL,
    chip_balance_after bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT casino_chip_spins_chip_balance_after_check CHECK ((chip_balance_after >= 0)),
    CONSTRAINT casino_chip_spins_reel_a_check CHECK (((reel_a >= 0) AND (reel_a <= 9))),
    CONSTRAINT casino_chip_spins_reel_b_check CHECK (((reel_b >= 0) AND (reel_b <= 9))),
    CONSTRAINT casino_chip_spins_reel_c_check CHECK (((reel_c >= 0) AND (reel_c <= 9))),
    CONSTRAINT casino_chip_spins_wager_check CHECK ((wager = ANY (ARRAY[1, 10]))),
    CONSTRAINT ck_casino_chip_spins_payout CHECK ((payout = ANY (ARRAY[0, 1, 5, 38, 100, 200, 10, 50, 380, 1000])))
);


--
-- Name: casino_escrows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_escrows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    idempotency_key character varying(120) NOT NULL,
    game character varying(16) NOT NULL,
    table_id uuid NOT NULL,
    player_id uuid NOT NULL,
    session_id uuid NOT NULL,
    instance character varying(16) NOT NULL,
    buy_in bigint NOT NULL,
    buy_in_chips integer NOT NULL,
    confirmed_chips integer NOT NULL,
    status character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    final_chips integer,
    payout bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    currency character varying(20) DEFAULT 'COIN'::character varying NOT NULL,
    poker_coin_fee boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_casino_escrow_buy_in CHECK (((buy_in >= 0) AND (buy_in_chips > 0) AND (confirmed_chips >= 0))),
    CONSTRAINT ck_casino_escrow_currency CHECK (((currency)::text = ANY ((ARRAY['COIN'::character varying, 'LOUNGE_CHIP'::character varying])::text[]))),
    CONSTRAINT ck_casino_escrow_status CHECK (((((status)::text = 'OPEN'::text) AND (final_chips IS NULL) AND (payout IS NULL) AND (settled_at IS NULL)) OR (((status)::text = ANY ((ARRAY['SETTLED'::character varying, 'REFUNDED'::character varying])::text[])) AND (final_chips >= 0) AND (payout >= 0) AND (settled_at IS NOT NULL))))
);


--
-- Name: casino_lounge_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_lounge_ledger (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    round_id uuid,
    operation_id uuid NOT NULL,
    reason character varying(32) NOT NULL,
    amount bigint NOT NULL,
    balance_after bigint NOT NULL,
    grant_date date,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT casino_lounge_ledger_balance_after_check CHECK ((balance_after >= 0))
);


--
-- Name: casino_lounge_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_lounge_rounds (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    game character varying(16) NOT NULL,
    state character varying(16) NOT NULL,
    data_json jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: casino_lounge_wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_lounge_wallets (
    player_id uuid NOT NULL,
    balance bigint NOT NULL,
    last_grant_date date NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT casino_lounge_wallets_balance_check CHECK ((balance >= 0))
);


--
-- Name: casino_roulette_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_members (
    room_id uuid NOT NULL,
    player_id uuid NOT NULL,
    seat_no smallint NOT NULL,
    join_order bigint NOT NULL,
    ready_at timestamp with time zone,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_casino_roulette_member_seat CHECK (((seat_no >= 1) AND (seat_no <= 8)))
);


--
-- Name: casino_roulette_members_join_order_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.casino_roulette_members ALTER COLUMN join_order ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.casino_roulette_members_join_order_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: casino_roulette_presence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_presence (
    player_id uuid NOT NULL,
    seat_no integer,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT casino_roulette_presence_seat_no_check CHECK (((seat_no >= 1) AND (seat_no <= 9)))
);


--
-- Name: casino_roulette_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    machine_code character varying(80) NOT NULL,
    phase character varying(16) DEFAULT 'START'::character varying NOT NULL,
    round_no bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    room_name character varying(30) DEFAULT '크림슨 룰렛'::character varying NOT NULL,
    password_hash character varying(255),
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT ck_casino_roulette_room_name CHECK ((((room_name)::text = btrim((room_name)::text)) AND ((room_name)::text <> ''::text))),
    CONSTRAINT ck_casino_roulette_room_phase CHECK (((phase)::text = ANY ((ARRAY['START'::character varying, 'BETTING'::character varying, 'COMPLETE'::character varying])::text[]))),
    CONSTRAINT ck_casino_roulette_room_round_no CHECK ((round_no >= 0))
);


--
-- Name: casino_roulette_round_players; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_round_players (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    player_id uuid NOT NULL,
    wager bigint,
    bet_operation_id uuid,
    bet_at timestamp with time zone,
    bet_completed_at timestamp with time zone,
    payout bigint,
    settlement_operation_id uuid,
    settled_at timestamp with time zone,
    CONSTRAINT ck_casino_roulette_bet CHECK ((((wager IS NULL) AND (bet_operation_id IS NULL) AND (bet_at IS NULL) AND (bet_completed_at IS NULL)) OR ((wager IS NOT NULL) AND (wager > 0) AND (bet_operation_id IS NOT NULL) AND (bet_at IS NOT NULL)))),
    CONSTRAINT ck_casino_roulette_settlement CHECK ((((payout IS NULL) AND (settlement_operation_id IS NULL) AND (settled_at IS NULL)) OR ((payout IS NOT NULL) AND (payout >= 0) AND (wager IS NOT NULL) AND (settlement_operation_id IS NOT NULL) AND (settled_at IS NOT NULL))))
);


--
-- Name: casino_roulette_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    round_no bigint NOT NULL,
    phase character varying(16) DEFAULT 'BETTING'::character varying NOT NULL,
    betting_started_at timestamp with time zone DEFAULT now() NOT NULL,
    betting_deadline_at timestamp with time zone DEFAULT (now() + '00:01:00'::interval) NOT NULL,
    winning_segment smallint,
    multiplier smallint,
    spun_at timestamp with time zone,
    CONSTRAINT ck_casino_roulette_deadline CHECK ((betting_deadline_at = (betting_started_at + '00:01:00'::interval))),
    CONSTRAINT ck_casino_roulette_round_no CHECK ((round_no > 0)),
    CONSTRAINT ck_casino_roulette_round_phase CHECK (((((phase)::text = 'BETTING'::text) AND (winning_segment IS NULL) AND (multiplier IS NULL) AND (spun_at IS NULL)) OR (((phase)::text = 'COMPLETE'::text) AND (winning_segment IS NOT NULL) AND ((winning_segment >= 0) AND (winning_segment <= 11)) AND (multiplier IS NOT NULL) AND (multiplier = ANY (ARRAY[0, 1, 3, 5, 10, 20])) AND (spun_at IS NOT NULL))))
);


--
-- Name: casino_roulette_warnings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_warnings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    player_id uuid NOT NULL,
    warned_at timestamp with time zone DEFAULT now() NOT NULL,
    blocked_until timestamp with time zone,
    CONSTRAINT ck_casino_roulette_warning_block CHECK (((blocked_until IS NULL) OR (blocked_until = (warned_at + '00:30:00'::interval))))
);


--
-- Name: casino_roulette_wheel; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_wheel (
    id integer NOT NULL,
    round_no bigint DEFAULT 0 NOT NULL,
    CONSTRAINT casino_roulette_wheel_id_check CHECK ((id = 1))
);


--
-- Name: casino_roulette_wheel_bets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_wheel_bets (
    round_id uuid NOT NULL,
    player_id uuid NOT NULL,
    amount integer NOT NULL,
    payout integer,
    bet_operation_id uuid NOT NULL,
    settlement_operation_id uuid,
    CONSTRAINT casino_roulette_wheel_bets_amount_check CHECK (((amount > 0) AND (amount <= 107374182))),
    CONSTRAINT casino_roulette_wheel_bets_payout_check CHECK ((payout >= 0))
);


--
-- Name: casino_roulette_wheel_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_roulette_wheel_rounds (
    id uuid NOT NULL,
    round_no bigint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    betting_closes_at timestamp with time zone NOT NULL,
    result_at timestamp with time zone NOT NULL,
    next_round_at timestamp with time zone NOT NULL,
    segment integer,
    multiplier integer,
    settled_at timestamp with time zone,
    CONSTRAINT casino_roulette_wheel_rounds_check1 CHECK ((result_at = (betting_closes_at + '00:00:05.2'::interval))),
    CONSTRAINT casino_roulette_wheel_rounds_check2 CHECK ((next_round_at = (result_at + '00:00:00.8'::interval))),
    CONSTRAINT casino_roulette_wheel_rounds_check3 CHECK (((segment IS NULL) = (multiplier IS NULL))),
    CONSTRAINT casino_roulette_wheel_rounds_check4 CHECK (((settled_at IS NULL) OR (segment IS NOT NULL))),
    CONSTRAINT casino_roulette_wheel_rounds_multiplier_check CHECK ((multiplier = ANY (ARRAY[0, 1, 3, 5, 10, 20]))),
    CONSTRAINT casino_roulette_wheel_rounds_segment_check CHECK (((segment >= 0) AND (segment <= 29))),
    CONSTRAINT ck_roulette_wheel_betting_duration CHECK (((((betting_closes_at = (started_at + '00:00:09'::interval)) OR (betting_closes_at = (started_at + '00:00:15'::interval))) OR (betting_closes_at = (started_at + '00:00:24'::interval))) OR (betting_closes_at = (started_at + '00:00:30'::interval))))
);


--
-- Name: casino_spins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_spins (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    reel_a smallint NOT NULL,
    reel_b smallint NOT NULL,
    reel_c smallint NOT NULL,
    wager bigint NOT NULL,
    payout bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT casino_spins_reel_a_check CHECK (((reel_a >= 0) AND (reel_a <= 9))),
    CONSTRAINT casino_spins_reel_b_check CHECK (((reel_b >= 0) AND (reel_b <= 9))),
    CONSTRAINT casino_spins_reel_c_check CHECK (((reel_c >= 0) AND (reel_c <= 9))),
    CONSTRAINT casino_spins_wager_check CHECK ((wager = 100)),
    CONSTRAINT ck_casino_spins_payout CHECK ((payout = ANY (ARRAY[(0)::bigint, (100)::bigint, (500)::bigint, (3800)::bigint, (10000)::bigint, (20000)::bigint])))
);


--
-- Name: casino_wallet_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_wallet_migrations (
    player_id uuid NOT NULL,
    inventory_chips bigint NOT NULL,
    lounge_chips bigint NOT NULL,
    balance_after bigint NOT NULL,
    migrated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: collectible_spawns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collectible_spawns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    spawn_code character varying(40) NOT NULL,
    item_definition_id uuid NOT NULL,
    "position" jsonb NOT NULL,
    respawn_seconds integer NOT NULL,
    active boolean NOT NULL,
    CONSTRAINT collectible_spawns_respawn_seconds_check CHECK ((respawn_seconds > 0))
);


--
-- Name: content_passport_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_passport_items (
    code character varying(40) NOT NULL,
    area character varying(16) NOT NULL,
    title character varying(60) NOT NULL,
    objective character varying(200) NOT NULL,
    evidence_source character varying(80) NOT NULL,
    required boolean DEFAULT true NOT NULL,
    sort_order smallint NOT NULL,
    CONSTRAINT ck_content_passport_area CHECK (((area)::text = ANY ((ARRAY['MOVE'::character varying, 'LIFE'::character varying, 'MINIGAME'::character varying, 'DRIVE'::character varying, 'SOCIAL'::character varying, 'COMBAT'::character varying, 'COOP'::character varying, 'CASINO'::character varying, 'ECONOMY'::character varying, 'EXPLORE'::character varying, 'STYLE'::character varying])::text[])))
);


--
-- Name: content_taste_uses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_taste_uses (
    player_id uuid NOT NULL,
    content_key character varying(40) NOT NULL,
    taste_day date NOT NULL,
    run_id uuid,
    used_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: content_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    version character varying(40) NOT NULL,
    status character varying(20) DEFAULT 'DRAFT'::character varying NOT NULL,
    published_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_content_version_status CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying, 'RETIRED'::character varying])::text[])))
);


--
-- Name: coop_session_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coop_session_results (
    session_id uuid NOT NULL,
    player_id uuid NOT NULL,
    site_id character varying(64) NOT NULL,
    outcome character varying(16) NOT NULL,
    score integer NOT NULL,
    left_reason character varying(16) NOT NULL,
    amount integer NOT NULL,
    played_seconds double precision,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT coop_session_results_amount_check CHECK ((amount >= 0)),
    CONSTRAINT coop_session_results_score_check CHECK ((score >= 0))
);


--
-- Name: customization_decal_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customization_decal_files (
    file_id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    source_file_id uuid NOT NULL,
    width_px integer NOT NULL,
    height_px integer NOT NULL,
    raw_rgba_sha256 character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_customization_decal_hash CHECK ((raw_rgba_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_customization_decal_size CHECK ((((width_px >= 1) AND (width_px <= 1024)) AND ((height_px >= 1) AND (height_px <= 1024))))
);


--
-- Name: customization_stock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customization_stock (
    player_id uuid NOT NULL,
    item_code character varying(60) NOT NULL,
    quantity integer NOT NULL,
    acquired_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_customization_stock_racing_suit_singleton CHECK ((((item_code)::text <> 'racing_suit'::text) OR (quantity = 1))),
    CONSTRAINT customization_stock_quantity_check CHECK ((quantity > 0))
);


--
-- Name: daily_quest_bonus_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_quest_bonus_claims (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    period_start timestamp with time zone NOT NULL,
    reward_coins bigint NOT NULL,
    claimed_at timestamp with time zone NOT NULL,
    CONSTRAINT daily_quest_bonus_claims_reward_coins_check CHECK ((reward_coins > 0))
);


--
-- Name: design_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_applications (
    target_id uuid NOT NULL,
    player_id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: design_licenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_licenses (
    id uuid NOT NULL,
    listing_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    buyer_player_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    price bigint NOT NULL,
    seller_earnings bigint NOT NULL,
    platform_fee bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_design_license_money CHECK (((price > 0) AND (seller_earnings >= 0) AND (platform_fee >= 0) AND ((seller_earnings + platform_fee) = price))),
    CONSTRAINT ck_design_license_not_self CHECK ((buyer_player_id <> seller_player_id))
);


--
-- Name: design_listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_listings (
    id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    price bigint NOT NULL,
    status character varying(10) DEFAULT 'ACTIVE'::character varying NOT NULL,
    compatible_body_classes character varying(40) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stopped_at timestamp with time zone,
    design_sha256 character(64),
    CONSTRAINT ck_design_listing_price CHECK (((price >= 1) AND (price <= 1000000))),
    CONSTRAINT ck_design_listing_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'STOPPED'::character varying])::text[]))),
    CONSTRAINT ck_design_listing_stopped CHECK ((((status)::text = 'STOPPED'::text) = (stopped_at IS NOT NULL)))
);


--
-- Name: design_moderations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_moderations (
    id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    moderator_player_id uuid NOT NULL,
    previous_status character varying(20) NOT NULL,
    new_status character varying(20) NOT NULL,
    reason character varying(1000) NOT NULL,
    report_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT design_moderations_reason_check CHECK ((length(TRIM(BOTH FROM reason)) > 0))
);


--
-- Name: design_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_targets (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    template_id character varying(60) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    slot character varying(30) NOT NULL,
    character_type character varying(20) NOT NULL,
    CONSTRAINT design_targets_character_type_check CHECK (((character_type)::text = ANY ((ARRAY['human'::character varying, 'animal'::character varying, 'any'::character varying])::text[])))
);


--
-- Name: design_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_templates (
    id character varying(60) NOT NULL,
    category character varying(20) NOT NULL,
    version integer NOT NULL,
    slot character varying(30) NOT NULL,
    name character varying(100) NOT NULL,
    rules jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT design_templates_category_check CHECK (((category)::text = ANY ((ARRAY['VEHICLE'::character varying, 'FURNITURE'::character varying, 'ACCESSORY'::character varying, 'CHARACTER'::character varying])::text[]))),
    CONSTRAINT design_templates_version_check CHECK ((version > 0))
);


--
-- Name: design_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.design_versions (
    id uuid NOT NULL,
    design_id uuid NOT NULL,
    version_no integer NOT NULL,
    template_id character varying(60) NOT NULL,
    artifact bytea NOT NULL,
    checksum character varying(64) NOT NULL,
    scan_status character varying(20) NOT NULL,
    moderation_status character varying(20) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    preview bytea,
    hair_style character varying(40),
    CONSTRAINT design_versions_artifact_check CHECK (((octet_length(artifact) >= 20) AND (octet_length(artifact) <= 10485760))),
    CONSTRAINT design_versions_hair_style_check CHECK (((hair_style IS NULL) OR ((hair_style)::text ~ '^[a-zA-Z0-9_-]{1,40}$'::text))),
    CONSTRAINT design_versions_moderation_status_check CHECK (((moderation_status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PENDING_REVIEW'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'SUSPENDED'::character varying])::text[]))),
    CONSTRAINT design_versions_preview_check CHECK (((preview IS NULL) OR ((octet_length(preview) >= 8) AND (octet_length(preview) <= 524288)))),
    CONSTRAINT design_versions_scan_status_check CHECK (((scan_status)::text = 'PASSED'::text)),
    CONSTRAINT design_versions_version_no_check CHECK ((version_no > 0))
);


--
-- Name: designs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.designs (
    id uuid NOT NULL,
    creator_player_id uuid NOT NULL,
    title character varying(100) NOT NULL,
    description character varying(2000) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT designs_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0))
);


--
-- Name: development_xp_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.development_xp_accounts (
    player_id uuid NOT NULL,
    total_xp integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT development_xp_accounts_total_xp_check CHECK ((total_xp >= 0))
);


--
-- Name: development_xp_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.development_xp_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    session_id uuid NOT NULL,
    amount smallint NOT NULL,
    balance_after integer NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT development_xp_transactions_amount_check CHECK ((amount > 0)),
    CONSTRAINT development_xp_transactions_check CHECK ((balance_after >= amount))
);


--
-- Name: direct_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.direct_messages (
    id bigint NOT NULL,
    sender_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    body character varying(200) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    CONSTRAINT ck_dm_body CHECK (((char_length(btrim((body)::text)) >= 1) AND (char_length(btrim((body)::text)) <= 200))),
    CONSTRAINT ck_dm_not_self CHECK ((sender_id <> recipient_id))
);


--
-- Name: direct_messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.direct_messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.direct_messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: driving_license_tests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.driving_license_tests (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    status character varying(12) DEFAULT 'OPEN'::character varying NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    reject_reason character varying(30),
    agent_exam jsonb,
    CONSTRAINT ck_driving_license_test_status CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'PASSED'::character varying, 'ABANDONED'::character varying, 'REJECTED'::character varying])::text[])))
);


--
-- Name: duckboat_room_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.duckboat_room_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    player_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    rank smallint NOT NULL,
    humans smallint NOT NULL,
    finish_time numeric(6,3),
    dnf boolean NOT NULL,
    bot_finished boolean DEFAULT false NOT NULL,
    awarded_coins bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_duckboat_room_awarded CHECK (((awarded_coins >= 0) AND (awarded_coins <= 60) AND ((awarded_coins = 0) OR ((NOT dnf) AND (NOT bot_finished) AND (rank <= 3) AND (humans >= 2))))),
    CONSTRAINT ck_duckboat_room_humans CHECK (((humans >= 1) AND (humans <= 6))),
    CONSTRAINT ck_duckboat_room_rank CHECK (((rank >= 1) AND (rank <= 6))),
    CONSTRAINT ck_duckboat_room_shape CHECK (((dnf AND (finish_time IS NULL)) OR ((NOT dnf) AND (finish_time > (0)::numeric) AND (finish_time <= (120)::numeric))))
);


--
-- Name: economy_anomalies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.economy_anomalies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    day date NOT NULL,
    rule character varying(32) NOT NULL,
    player_id uuid NOT NULL,
    dim_key character varying(80) DEFAULT ''::character varying NOT NULL,
    amount bigint DEFAULT 0 NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    acknowledged_at timestamp with time zone,
    acknowledged_by uuid,
    ack_note character varying(500),
    CONSTRAINT ck_economy_anomaly_rule CHECK (((rule)::text = ANY ((ARRAY['HOURLY_EXCESS'::character varying, 'CAP_FAST_GAME'::character varying, 'CAP_FAST_FISH'::character varying, 'FUNNEL_PAIR'::character varying, 'FUNNEL_NEW_ACCOUNT'::character varying, 'LEDGER_MISMATCH'::character varying, 'DIRECT_WRITE'::character varying, 'CASINO_PROFIT'::character varying, 'CASINO_RTP'::character varying])::text[])))
);


--
-- Name: economy_daily_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.economy_daily_snapshots (
    day date NOT NULL,
    metric character varying(40) NOT NULL,
    dim character varying(80) DEFAULT ''::character varying NOT NULL,
    value numeric(24,4) NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: f1_best_laps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_best_laps (
    player_id uuid NOT NULL,
    lap_key character varying(80) NOT NULL,
    lap_time numeric(8,3) NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    verified boolean DEFAULT false NOT NULL,
    CONSTRAINT f1_best_laps_lap_time_check CHECK ((lap_time > (0)::numeric))
);


--
-- Name: f1_race_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_race_entries (
    race_id uuid NOT NULL,
    peer_id character varying(64) NOT NULL,
    player_id uuid,
    agent boolean DEFAULT false NOT NULL,
    agent_position smallint,
    agent_finished boolean,
    agent_time numeric(10,3),
    CONSTRAINT f1_race_entries_agent_position_check CHECK (((agent_position IS NULL) OR (agent_position >= 1))),
    CONSTRAINT f1_race_entries_agent_time_check CHECK (((agent_time IS NULL) OR (agent_time > (0)::numeric)))
);


--
-- Name: f1_race_laps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_race_laps (
    id uuid NOT NULL,
    race_id uuid NOT NULL,
    peer_id character varying(64) NOT NULL,
    source character varying(4) NOT NULL,
    reporter_id uuid NOT NULL,
    lap_key character varying(80),
    lap_time numeric(8,3) NOT NULL,
    verified boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    valid boolean DEFAULT true NOT NULL,
    CONSTRAINT ck_f1_race_laps_source CHECK (((source)::text = ANY ((ARRAY['HOST'::character varying, 'SELF'::character varying])::text[]))),
    CONSTRAINT f1_race_laps_lap_time_check CHECK ((lap_time > (0)::numeric))
);


--
-- Name: f1_race_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_race_results (
    race_id uuid NOT NULL,
    player_id uuid NOT NULL,
    peer_id character varying(64) NOT NULL,
    track_id character varying(40) NOT NULL,
    finished boolean NOT NULL,
    verified_laps smallint NOT NULL,
    total_time numeric(10,3),
    "position" smallint,
    finishers smallint NOT NULL,
    points smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone NOT NULL,
    agent boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_f1_race_results_finish CHECK (((finished AND (total_time IS NOT NULL) AND ("position" IS NOT NULL)) OR ((NOT finished) AND ("position" IS NULL) AND (points = 0)))),
    CONSTRAINT f1_race_results_finishers_check CHECK ((finishers >= 0)),
    CONSTRAINT f1_race_results_points_check CHECK ((points >= 0)),
    CONSTRAINT f1_race_results_position_check CHECK ((("position" IS NULL) OR ("position" >= 1))),
    CONSTRAINT f1_race_results_total_time_check CHECK (((total_time IS NULL) OR (total_time > (0)::numeric))),
    CONSTRAINT f1_race_results_verified_laps_check CHECK ((verified_laps >= 0))
);


--
-- Name: f1_races; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_races (
    id uuid NOT NULL,
    host_player_id uuid NOT NULL,
    track_id character varying(40) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    laps smallint,
    ended_at timestamp with time zone,
    fixed_entries boolean DEFAULT false NOT NULL,
    CONSTRAINT f1_races_laps_check CHECK (((laps IS NULL) OR ((laps >= 1) AND (laps <= 80))))
);


--
-- Name: f1_seasons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.f1_seasons (
    player_id uuid NOT NULL,
    state jsonb NOT NULL,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: farm_instances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.farm_instances (
    owned_asset_id uuid NOT NULL,
    plot_count smallint NOT NULL,
    row_version bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_farm_instance_plot_count CHECK (((plot_count >= 1) AND (plot_count <= 16))),
    CONSTRAINT ck_farm_instance_row_version CHECK ((row_version >= 0))
);


--
-- Name: farm_lot_dedupe_refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.farm_lot_dedupe_refunds (
    property_asset_id uuid NOT NULL,
    player_id uuid NOT NULL,
    kept_asset_id uuid NOT NULL,
    purchase_refund bigint NOT NULL,
    expand_refund bigint NOT NULL,
    retired_at timestamp with time zone NOT NULL,
    CONSTRAINT farm_lot_dedupe_refunds_expand_refund_check CHECK ((expand_refund >= 0)),
    CONSTRAINT farm_lot_dedupe_refunds_purchase_refund_check CHECK ((purchase_refund >= 0))
);


--
-- Name: farm_lots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.farm_lots (
    lot_no integer NOT NULL,
    parcel_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_farm_lot_no CHECK ((lot_no >= 1))
);


--
-- Name: farm_plots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.farm_plots (
    property_asset_id uuid NOT NULL,
    slot_index smallint NOT NULL,
    crop_code character varying(40),
    stage smallint DEFAULT 0 NOT NULL,
    stage_ready_at timestamp with time zone,
    planted_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_farm_plot_empty CHECK (((crop_code IS NOT NULL) OR ((stage = 0) AND (stage_ready_at IS NULL) AND (planted_at IS NULL)))),
    CONSTRAINT ck_farm_plot_planted CHECK (((crop_code IS NULL) OR (planted_at IS NOT NULL))),
    CONSTRAINT ck_farm_plot_slot CHECK (((slot_index >= 0) AND (slot_index <= 15))),
    CONSTRAINT ck_farm_plot_stage CHECK ((stage >= 0))
);


--
-- Name: feature_switches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_switches (
    code character varying(40) NOT NULL,
    enabled boolean NOT NULL,
    expires_at timestamp with time zone,
    message character varying(200),
    reason character varying(500) NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 0 NOT NULL
);


--
-- Name: feedback_screenshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feedback_screenshots (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    storage_key character varying(300) NOT NULL,
    content_type character varying(20) NOT NULL,
    size_bytes integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attached_at timestamp with time zone,
    CONSTRAINT ck_feedback_shot_size CHECK (((size_bytes > 0) AND (size_bytes <= 2097152))),
    CONSTRAINT ck_feedback_shot_type CHECK (((content_type)::text = ANY ((ARRAY['image/png'::character varying, 'image/jpeg'::character varying])::text[])))
);


--
-- Name: fish_collection; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fish_collection (
    player_id uuid NOT NULL,
    species_code character varying(32) NOT NULL,
    first_caught_at timestamp with time zone NOT NULL,
    first_catch_id uuid NOT NULL,
    first_zone character varying(24),
    first_access character varying(16),
    catch_count integer DEFAULT 1 NOT NULL,
    best_cm smallint NOT NULL,
    best_size_class character varying(8),
    last_caught_at timestamp with time zone NOT NULL,
    CONSTRAINT fish_collection_best_cm_check CHECK ((best_cm > 0)),
    CONSTRAINT fish_collection_catch_count_check CHECK ((catch_count >= 1))
);


--
-- Name: fish_collection_rewards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fish_collection_rewards (
    player_id uuid NOT NULL,
    reward_code character varying(48) NOT NULL,
    coins bigint DEFAULT 0 NOT NULL,
    xp integer DEFAULT 0 NOT NULL,
    title_code character varying(80),
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fish_collection_rewards_coins_check CHECK ((coins >= 0)),
    CONSTRAINT fish_collection_rewards_xp_check CHECK ((xp >= 0))
);


--
-- Name: fish_species; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fish_species (
    code character varying(32) NOT NULL,
    name character varying(40) NOT NULL,
    min_cm smallint NOT NULL,
    max_cm smallint NOT NULL,
    base_price bigint NOT NULL,
    cm_divisor numeric(6,2) NOT NULL,
    catch_weight integer NOT NULL,
    difficulty numeric(4,2) NOT NULL,
    color character(7) NOT NULL,
    grade character varying(2) NOT NULL,
    rank_order smallint NOT NULL,
    sci_name character varying(80),
    water character varying(5) NOT NULL,
    zones character varying(160) NOT NULL,
    min_access character varying(16) NOT NULL,
    v2_price bigint NOT NULL,
    v2_weight integer NOT NULL,
    v2_min_cm smallint NOT NULL,
    v2_max_cm smallint NOT NULL,
    legacy boolean DEFAULT false NOT NULL,
    visible boolean DEFAULT true NOT NULL,
    toxic boolean DEFAULT false NOT NULL,
    traits character varying(120),
    shape character varying(16),
    sources character varying(60),
    modifiers text DEFAULT '{}'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    kind character varying(12) DEFAULT 'FISH'::character varying NOT NULL,
    CONSTRAINT ck_fish_species_access CHECK (((min_access)::text = ANY ((ARRAY['SHORE'::character varying, 'COASTAL_BOAT'::character varying, 'OFFSHORE_BOAT'::character varying])::text[]))),
    CONSTRAINT ck_fish_species_difficulty CHECK (((difficulty >= (0)::numeric) AND (difficulty <= (1)::numeric))),
    CONSTRAINT ck_fish_species_grade CHECK (((grade)::text = ANY ((ARRAY['C'::character varying, 'B'::character varying, 'A'::character varying, 'S'::character varying, 'S+'::character varying])::text[]))),
    CONSTRAINT ck_fish_species_kind CHECK (((kind)::text = ANY ((ARRAY['FISH'::character varying, 'CRUSTACEAN'::character varying, 'CEPHALOPOD'::character varying])::text[]))),
    CONSTRAINT ck_fish_species_price CHECK (((base_price >= 0) AND (cm_divisor > (0)::numeric))),
    CONSTRAINT ck_fish_species_size CHECK (((min_cm > 0) AND (max_cm >= min_cm))),
    CONSTRAINT ck_fish_species_v2 CHECK (((v2_price >= 1) AND (v2_weight >= 0) AND (v2_min_cm > 0) AND (v2_max_cm >= v2_min_cm))),
    CONSTRAINT ck_fish_species_water CHECK (((water)::text = ANY ((ARRAY['SEA'::character varying, 'FRESH'::character varying])::text[]))),
    CONSTRAINT ck_fish_species_weight CHECK ((catch_weight > 0))
);


--
-- Name: fishing_boat_trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_boat_trips (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    boat_type character varying(16) NOT NULL,
    access character varying(16) NOT NULL,
    zone_code character varying(24) NOT NULL,
    fee bigint NOT NULL,
    bait_left integer NOT NULL,
    status character varying(8) DEFAULT 'ACTIVE'::character varying NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    end_reason character varying(16),
    CONSTRAINT fishing_boat_trips_access_check CHECK (((access)::text = ANY ((ARRAY['COASTAL_BOAT'::character varying, 'OFFSHORE_BOAT'::character varying])::text[]))),
    CONSTRAINT fishing_boat_trips_bait_left_check CHECK ((bait_left >= 0)),
    CONSTRAINT fishing_boat_trips_boat_type_check CHECK (((boat_type)::text = ANY ((ARRAY['SMALL_BOAT'::character varying, 'FISHING_BOAT'::character varying, 'OFFSHORE_BOAT'::character varying])::text[]))),
    CONSTRAINT fishing_boat_trips_fee_check CHECK ((fee >= 0)),
    CONSTRAINT fishing_boat_trips_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'ENDED'::character varying, 'VOID'::character varying])::text[])))
);


--
-- Name: fishing_flags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_flags (
    code character varying(32) NOT NULL,
    enabled boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: fishing_grade_mix; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_grade_mix (
    access character varying(16) NOT NULL,
    grade character varying(2) NOT NULL,
    percent numeric(6,3) NOT NULL,
    CONSTRAINT fishing_grade_mix_access_check CHECK (((access)::text = ANY ((ARRAY['SHORE'::character varying, 'COASTAL_BOAT'::character varying, 'OFFSHORE_BOAT'::character varying])::text[]))),
    CONSTRAINT fishing_grade_mix_grade_check CHECK (((grade)::text = ANY ((ARRAY['C'::character varying, 'B'::character varying, 'A'::character varying, 'S'::character varying, 'S+'::character varying])::text[]))),
    CONSTRAINT fishing_grade_mix_percent_check CHECK (((percent >= (0)::numeric) AND (percent <= (100)::numeric)))
);


--
-- Name: fishing_pace_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_pace_events (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    reasons text NOT NULL,
    metrics jsonb DEFAULT '{}'::jsonb NOT NULL,
    cooldown_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fishing_pace_events_kind_check CHECK (((kind)::text = ANY ((ARRAY['WARN'::character varying, 'COOLDOWN'::character varying, 'BLOCKED'::character varying])::text[])))
);


--
-- Name: fishing_pace_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.fishing_pace_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: fishing_pace_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.fishing_pace_events_id_seq OWNED BY public.fishing_pace_events.id;


--
-- Name: fishing_pace_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_pace_state (
    player_id uuid NOT NULL,
    warned_at timestamp with time zone,
    warn_reasons text,
    cooldown_until timestamp with time zone,
    cooldown_reasons text,
    cooldown_count integer DEFAULT 0 NOT NULL,
    last_cooldown_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fishing_rod_attempt_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fishing_rod_attempt_receipts (
    player_id uuid NOT NULL,
    request_key character varying(100) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: flower_gifts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.flower_gifts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sender_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    item_code character varying(64) NOT NULL,
    bond_gained boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_flower_gift_not_self CHECK ((sender_id <> recipient_id))
);


--
-- Name: flyway_schema_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.flyway_schema_history (
    installed_rank integer NOT NULL,
    version character varying(50),
    description character varying(200) NOT NULL,
    type character varying(20) NOT NULL,
    script character varying(1000) NOT NULL,
    checksum integer,
    installed_by character varying(100) NOT NULL,
    installed_on timestamp without time zone DEFAULT now() NOT NULL,
    execution_time integer NOT NULL,
    success boolean NOT NULL
);


--
-- Name: friendships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friendships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    requester_id uuid NOT NULL,
    addressee_id uuid NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    accepted_at timestamp with time zone,
    bond_points integer DEFAULT 0 NOT NULL,
    bond_day date,
    best_friend_at timestamp with time zone,
    CONSTRAINT ck_friendship_accepted_at CHECK ((((status)::text = 'ACCEPTED'::text) = (accepted_at IS NOT NULL))),
    CONSTRAINT ck_friendship_bond_points CHECK ((bond_points >= 0)),
    CONSTRAINT ck_friendship_not_self CHECK ((requester_id <> addressee_id)),
    CONSTRAINT ck_friendship_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying])::text[])))
);


--
-- Name: game_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_notices (
    id bigint NOT NULL,
    kind character varying(20) NOT NULL,
    title character varying(60) NOT NULL,
    body character varying(500) DEFAULT ''::character varying NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    dedupe_key character varying(80),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_game_notice_kind CHECK (((kind)::text = ANY ((ARRAY['LOTTO'::character varying, 'NEW_ITEM'::character varying])::text[]))),
    CONSTRAINT ck_game_notice_title CHECK ((length(TRIM(BOTH FROM title)) > 0))
);


--
-- Name: game_notices_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.game_notices_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: game_notices_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.game_notices_id_seq OWNED BY public.game_notices.id;


--
-- Name: game_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_record (
    id bigint NOT NULL,
    player_id bigint NOT NULL,
    game_id character varying(20) NOT NULL,
    best_score integer NOT NULL,
    play_count integer NOT NULL,
    best_at timestamp without time zone
);


--
-- Name: game_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.game_record ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.game_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: game_season_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_season_results (
    season integer NOT NULL,
    game_id character varying(40) NOT NULL,
    player_id uuid NOT NULL,
    rank integer NOT NULL,
    total integer NOT NULL,
    score integer NOT NULL,
    nickname text,
    plays integer DEFAULT 0 NOT NULL
);


--
-- Name: game_season_rewards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_season_rewards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    season integer NOT NULL,
    game_id character varying(40) NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    status character varying(8) DEFAULT 'PENDING'::character varying NOT NULL,
    coins integer DEFAULT 0 NOT NULL,
    title_code text,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    granted_at timestamp with time zone,
    CONSTRAINT game_season_rewards_coins_check CHECK ((coins >= 0)),
    CONSTRAINT game_season_rewards_kind_check CHECK (((kind)::text = ANY ((ARRAY['PARTICIPATION'::character varying, 'TOP10'::character varying, 'CHAMPION'::character varying])::text[]))),
    CONSTRAINT game_season_rewards_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'GRANTED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: game_seasons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_seasons (
    id integer NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    status character varying(8) DEFAULT 'ACTIVE'::character varying NOT NULL,
    settled_at timestamp with time zone,
    rewards_done_at timestamp with time zone,
    CONSTRAINT game_seasons_check CHECK ((ends_at > starts_at)),
    CONSTRAINT game_seasons_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'ENDED'::character varying])::text[])))
);


--
-- Name: game_xp_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_xp_grants (
    id uuid NOT NULL,
    source_type character varying(30) NOT NULL,
    source_id character varying(100) NOT NULL,
    player_id uuid NOT NULL,
    game_id character varying(40) NOT NULL,
    xp integer NOT NULL,
    outcome character varying(10) NOT NULL,
    reason character varying(30),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seconds numeric(9,2),
    CONSTRAINT game_xp_grants_outcome_check CHECK (((outcome)::text = ANY ((ARRAY['WIN'::character varying, 'COMPLETE'::character varying, 'LOSS'::character varying])::text[]))),
    CONSTRAINT game_xp_grants_xp_check CHECK ((xp >= 0))
);


--
-- Name: generated_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generated_assets (
    owned_asset_id uuid NOT NULL,
    generation_job_id uuid NOT NULL,
    generation_artifact_id uuid NOT NULL,
    generation_metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    disabled_at timestamp with time zone,
    disabled_by uuid,
    disabled_reason character varying(500),
    CONSTRAINT ck_generated_asset_disabled CHECK ((((disabled_at IS NULL) AND (disabled_by IS NULL) AND (disabled_reason IS NULL)) OR ((disabled_at IS NOT NULL) AND (disabled_by IS NOT NULL) AND (disabled_reason IS NOT NULL))))
);


--
-- Name: COLUMN generated_assets.disabled_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.generated_assets.disabled_at IS '관리자가 끈 시각. 있으면 게임은 GLB 대신 기본 모양을 쓴다.';


--
-- Name: generated_content_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generated_content_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_code character varying(40) NOT NULL,
    content_key character varying(60) NOT NULL,
    generation_job_id uuid NOT NULL,
    status character varying(20) DEFAULT 'GENERATING'::character varying NOT NULL,
    source_file_id uuid NOT NULL,
    source_kind character varying(20) NOT NULL,
    model_file_id uuid,
    lod_file_id uuid,
    thumbnail_file_id uuid,
    model_sha256 character(64),
    lod_sha256 character(64),
    prompt character varying(2000),
    prompt_version character varying(40),
    image_model character varying(120),
    image_model_license character varying(200),
    image_seed bigint,
    model_name character varying(80) NOT NULL,
    model_version character varying(80) NOT NULL,
    display_length_m numeric(5,3) NOT NULL,
    requested_by uuid NOT NULL,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    review_note character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_content_asset_approved CHECK ((((status)::text <> 'APPROVED'::text) OR ((model_file_id IS NOT NULL) AND (model_sha256 IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)))),
    CONSTRAINT ck_content_asset_length CHECK ((display_length_m > (0)::numeric)),
    CONSTRAINT ck_content_asset_sha CHECK ((((model_sha256 IS NULL) OR (model_sha256 ~ '^[0-9a-f]{64}$'::text)) AND ((lod_sha256 IS NULL) OR (lod_sha256 ~ '^[0-9a-f]{64}$'::text)))),
    CONSTRAINT ck_content_asset_source_kind CHECK (((source_kind)::text = ANY ((ARRAY['AI_IMAGE'::character varying, 'HAND_DRAWN'::character varying])::text[]))),
    CONSTRAINT ck_content_asset_status CHECK (((status)::text = ANY ((ARRAY['GENERATING'::character varying, 'PENDING_REVIEW'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'FAILED'::character varying, 'SUPERSEDED'::character varying, 'DISABLED'::character varying])::text[])))
);


--
-- Name: TABLE generated_content_assets; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.generated_content_assets IS '운영자 미리 만들기 결과 (8번 · 7번 도감). APPROVED 만 게임에 나온다.';


--
-- Name: generation_artifacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generation_artifacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    generation_job_id uuid NOT NULL,
    model_file_id uuid NOT NULL,
    thumbnail_file_id uuid,
    validation_status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    validation_report_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    polygon_count integer,
    file_size_bytes bigint,
    width_m numeric(8,3),
    height_m numeric(8,3),
    length_m numeric(8,3),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT ck_generation_artifact_dimensions CHECK ((((width_m IS NULL) OR (width_m > (0)::numeric)) AND ((height_m IS NULL) OR (height_m > (0)::numeric)) AND ((length_m IS NULL) OR (length_m > (0)::numeric)))),
    CONSTRAINT ck_generation_artifact_passed_measured CHECK ((((validation_status)::text <> 'PASSED'::text) OR ((polygon_count IS NOT NULL) AND (file_size_bytes IS NOT NULL) AND (width_m IS NOT NULL) AND (height_m IS NOT NULL) AND (length_m IS NOT NULL)))),
    CONSTRAINT ck_generation_artifact_polygons CHECK (((polygon_count IS NULL) OR (polygon_count >= 0))),
    CONSTRAINT ck_generation_artifact_size CHECK (((file_size_bytes IS NULL) OR (file_size_bytes > 0))),
    CONSTRAINT ck_generation_artifact_status CHECK (((validation_status)::text = ANY ((ARRAY['PENDING'::character varying, 'PASSED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: generation_charges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generation_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    generation_job_id uuid NOT NULL,
    player_id uuid NOT NULL,
    charge_seq integer NOT NULL,
    amount bigint NOT NULL,
    status character varying(20) DEFAULT 'HELD'::character varying NOT NULL,
    business_operation_id uuid,
    debit_transaction_id uuid NOT NULL,
    refund_transaction_id uuid,
    settled_job_status character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    CONSTRAINT ck_generation_charge_amount CHECK ((amount > 0)),
    CONSTRAINT ck_generation_charge_refund CHECK ((((status)::text = 'REFUNDED'::text) = (refund_transaction_id IS NOT NULL))),
    CONSTRAINT ck_generation_charge_seq CHECK ((charge_seq >= 0)),
    CONSTRAINT ck_generation_charge_settled CHECK (((((status)::text = 'HELD'::text) AND (settled_at IS NULL) AND (settled_job_status IS NULL)) OR (((status)::text <> 'HELD'::text) AND (settled_at IS NOT NULL) AND (settled_job_status IS NOT NULL)))),
    CONSTRAINT ck_generation_charge_status CHECK (((status)::text = ANY ((ARRAY['HELD'::character varying, 'CAPTURED'::character varying, 'REFUNDED'::character varying])::text[])))
);


--
-- Name: generation_job_inputs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generation_job_inputs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    generation_job_id uuid NOT NULL,
    uploaded_file_id uuid NOT NULL,
    view_role character varying(10) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_generation_job_input_view CHECK (((view_role)::text = ANY ((ARRAY['FRONT'::character varying, 'BACK'::character varying, 'LEFT'::character varying, 'RIGHT'::character varying])::text[])))
);


--
-- Name: generation_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.generation_profiles (
    code character varying(40) NOT NULL,
    kind character varying(20) NOT NULL,
    job_type character varying(30) NOT NULL,
    name character varying(80) NOT NULL,
    input_rules_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    output_kind character varying(10) NOT NULL,
    limit_config_json jsonb,
    vehicle_template_code character varying(60),
    creator character varying(10) NOT NULL,
    price integer,
    daily_limit integer,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_generation_profile_code CHECK (((code)::text ~ '^[A-Z][A-Z0-9_]{1,39}$'::text)),
    CONSTRAINT ck_generation_profile_creator CHECK (((creator)::text = ANY ((ARRAY['USER'::character varying, 'OPERATOR'::character varying])::text[]))),
    CONSTRAINT ck_generation_profile_daily CHECK (((daily_limit IS NULL) OR (daily_limit > 0))),
    CONSTRAINT ck_generation_profile_glb_limits CHECK ((((output_kind)::text <> 'GLB'::text) OR (limit_config_json IS NOT NULL) OR (vehicle_template_code IS NOT NULL))),
    CONSTRAINT ck_generation_profile_kind CHECK (((kind)::text = ANY ((ARRAY['VEHICLE'::character varying, 'FURNITURE'::character varying, 'COSMETIC'::character varying, 'FISH'::character varying, 'PHOTO_ANALYSIS'::character varying])::text[]))),
    CONSTRAINT ck_generation_profile_operator_free CHECK ((((creator)::text = 'USER'::text) OR (COALESCE(price, 0) = 0))),
    CONSTRAINT ck_generation_profile_output CHECK (((output_kind)::text = ANY ((ARRAY['GLB'::character varying, 'JSON'::character varying])::text[]))),
    CONSTRAINT ck_generation_profile_price CHECK (((price IS NULL) OR (price >= 0)))
);


--
-- Name: TABLE generation_profiles; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.generation_profiles IS '2D→3D 생성 공통 프로필 (8번 작업). 종류 차이는 이 표의 데이터뿐이다.';


--
-- Name: COLUMN generation_profiles.limit_config_json; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.generation_profiles.limit_config_json IS 'GLB 검사 기준. NULL 이면 vehicle_template_code 의 템플릿 기준을 쓴다.';


--
-- Name: COLUMN generation_profiles.price; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.generation_profiles.price IS '생성 1회 냥. NULL 이면 app.generation.cost-coins.';


--
-- Name: COLUMN generation_profiles.daily_limit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.generation_profiles.daily_limit IS '하루 상한. NULL 이면 app.generation.daily-job-limit.';


--
-- Name: home_guestbook; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.home_guestbook (
    id bigint NOT NULL,
    property_asset_id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    author_player_id uuid,
    author_name character varying(20) NOT NULL,
    body character varying(200) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    mailed_at timestamp with time zone,
    CONSTRAINT ck_guestbook_body CHECK ((length(btrim((body)::text)) > 0))
);


--
-- Name: home_guestbook_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.home_guestbook ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.home_guestbook_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: home_placement_bans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.home_placement_bans (
    player_id uuid NOT NULL,
    until timestamp with time zone NOT NULL,
    reason character varying(500) NOT NULL,
    banned_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_home_ban_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0))
);


--
-- Name: home_placements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.home_placements (
    property_asset_id uuid NOT NULL,
    x double precision NOT NULL,
    z double precision NOT NULL,
    rot smallint NOT NULL,
    roof_color character varying(16) NOT NULL,
    wall_color character varying(16) NOT NULL,
    x0 double precision NOT NULL,
    z0 double precision NOT NULL,
    x1 double precision NOT NULL,
    z1 double precision NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    placed_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    house_style character varying(16) DEFAULT 'gable'::character varying NOT NULL,
    CONSTRAINT ck_home_area CHECK (((x0 < x1) AND (z0 < z1))),
    CONSTRAINT ck_home_rot CHECK (((rot >= 0) AND (rot <= 3)))
);


--
-- Name: income_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.income_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    content_key character varying(30) NOT NULL,
    base_amount bigint NOT NULL,
    paid_amount bigint NOT NULL,
    fatigue_bps integer DEFAULT 10000 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_income_event_amounts CHECK (((base_amount >= 0) AND (paid_amount >= 0) AND (paid_amount <= base_amount))),
    CONSTRAINT ck_income_event_fatigue CHECK (((fatigue_bps >= 0) AND (fatigue_bps <= 10000)))
);


--
-- Name: inventory_stacks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_stacks (
    player_id uuid NOT NULL,
    item_definition_id uuid NOT NULL,
    quantity integer DEFAULT 0 NOT NULL,
    reserved_quantity integer DEFAULT 0 NOT NULL,
    row_version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT inventory_stacks_check CHECK (((reserved_quantity >= 0) AND (reserved_quantity <= quantity))),
    CONSTRAINT inventory_stacks_quantity_check CHECK ((quantity >= 0))
);


--
-- Name: island_chat_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.island_chat_history (
    seq bigint NOT NULL,
    message_id uuid NOT NULL,
    player_id uuid NOT NULL,
    public_id character varying(64) NOT NULL,
    name character varying(100) NOT NULL,
    place character varying(100) NOT NULL,
    text character varying(80) NOT NULL,
    at timestamp with time zone NOT NULL
);


--
-- Name: island_chat_history_seq_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.island_chat_history ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.island_chat_history_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: item_definitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.item_definitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(60) NOT NULL,
    name character varying(80) NOT NULL,
    item_type character varying(30) NOT NULL,
    base_price bigint DEFAULT 0 NOT NULL,
    stackable boolean DEFAULT true NOT NULL,
    tradable boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_item_definition_price CHECK ((base_price >= 0)),
    CONSTRAINT ck_item_definition_type CHECK (((item_type)::text = ANY ((ARRAY['RESOURCE'::character varying, 'CONSUMABLE'::character varying, 'COSMETIC'::character varying, 'FURNITURE'::character varying, 'VEHICLE_TEMPLATE'::character varying])::text[])))
);


--
-- Name: item_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.item_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    item_definition_id uuid NOT NULL,
    quantity_delta integer NOT NULL,
    reason_type character varying(40) NOT NULL,
    reason_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT item_transactions_quantity_delta_check CHECK ((quantity_delta <> 0))
);


--
-- Name: kart_ghosts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kart_ghosts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    race_id uuid NOT NULL,
    track_id character varying(32) NOT NULL,
    mode character varying(20) NOT NULL,
    sim_version integer NOT NULL,
    hz integer NOT NULL,
    seed bigint NOT NULL,
    checksum character(8) NOT NULL,
    finish_tick integer NOT NULL,
    finish_time numeric(6,3) NOT NULL,
    request_hash character(64) NOT NULL,
    inputs jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_kart_ghost_checksum CHECK ((checksum ~ '^[0-9a-f]{8}$'::text)),
    CONSTRAINT ck_kart_ghost_numbers CHECK (((sim_version > 0) AND ((hz >= 30) AND (hz <= 240)) AND (finish_tick > 0) AND (finish_time > (0)::numeric)))
);


--
-- Name: kart_race_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kart_race_tickets (
    race_id uuid NOT NULL,
    player_id uuid NOT NULL,
    track_id character varying(32) NOT NULL,
    mode character varying(16) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: kart_races; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kart_races (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    race_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    request_hash character(64) NOT NULL,
    vehicle_id character varying(64),
    difficulty character varying(20) NOT NULL,
    input_mode character varying(20) NOT NULL,
    dnf boolean NOT NULL,
    finish_rank smallint,
    finish_time numeric(6,3),
    best_lap_time numeric(6,3),
    completed_laps smallint NOT NULL,
    checkpoint_count smallint NOT NULL,
    drift_count integer NOT NULL,
    boost_count integer NOT NULL,
    offroad_time numeric(6,3) NOT NULL,
    awarded_coins bigint NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    track_id character varying(32) DEFAULT 'rookie'::character varying NOT NULL,
    mode character varying(20) DEFAULT 'GRAND_PRIX'::character varying NOT NULL,
    CONSTRAINT ck_kart_race_awarded CHECK ((((dnf OR ((mode)::text = 'TIME_ATTACK'::text)) AND (awarded_coins = 0)) OR ((NOT dnf) AND ((mode)::text = 'GRAND_PRIX'::text) AND ((awarded_coins >= 0) AND (awarded_coins <= 270))))),
    CONSTRAINT ck_kart_race_best_lap_range CHECK (((best_lap_time IS NULL) OR ((best_lap_time > (0)::numeric) AND (best_lap_time <= (300)::numeric)))),
    CONSTRAINT ck_kart_race_counts CHECK ((((drift_count >= 0) AND (drift_count <= 1000)) AND ((boost_count >= 0) AND (boost_count <= 1000)))),
    CONSTRAINT ck_kart_race_difficulty CHECK (((difficulty)::text = ANY ((ARRAY['BEGINNER'::character varying, 'NORMAL'::character varying, 'EXPERT'::character varying])::text[]))),
    CONSTRAINT ck_kart_race_input_mode CHECK (((input_mode)::text = ANY ((ARRAY['KEYBOARD'::character varying, 'HAND'::character varying, 'MIXED'::character varying])::text[]))),
    CONSTRAINT ck_kart_race_mode CHECK (((mode)::text = ANY ((ARRAY['GRAND_PRIX'::character varying, 'TIME_ATTACK'::character varying])::text[]))),
    CONSTRAINT ck_kart_race_offroad CHECK (((offroad_time >= (0)::numeric) AND (offroad_time <= (300)::numeric))),
    CONSTRAINT ck_kart_race_request_hash CHECK ((request_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_kart_race_shape CHECK ((((NOT dnf) AND ((finish_rank >= 1) AND (finish_rank <= 4)) AND (completed_laps = 3) AND (checkpoint_count = 24) AND (finish_time > (0)::numeric) AND (finish_time <= (300)::numeric) AND (best_lap_time IS NOT NULL) AND (best_lap_time <= finish_time)) OR (dnf AND (finish_rank IS NULL) AND (finish_time IS NULL) AND ((completed_laps >= 0) AND (completed_laps <= 2)) AND ((checkpoint_count >= (completed_laps * 8)) AND (checkpoint_count <= ((completed_laps * 8) + 8))) AND ((completed_laps = 0) = (best_lap_time IS NULL))))),
    CONSTRAINT ck_kart_race_time_attack_rank CHECK ((((mode)::text <> 'TIME_ATTACK'::text) OR dnf OR (finish_rank = 1))),
    CONSTRAINT ck_kart_race_track_id CHECK (((track_id)::text ~ '^[a-z0-9_-]{1,32}$'::text)),
    CONSTRAINT ck_kart_race_vehicle CHECK (((vehicle_id IS NULL) OR ((vehicle_id)::text ~ '^[A-Za-z0-9_-]{1,64}$'::text)))
);


--
-- Name: kart_room_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kart_room_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    player_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    track_id character varying(32) NOT NULL,
    rank smallint NOT NULL,
    finish_time numeric(6,3),
    dnf boolean NOT NULL,
    awarded_coins bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_kart_room_awarded CHECK (((awarded_coins >= 0) AND (((kind)::text = 'RANKED'::text) OR (awarded_coins = 0)))),
    CONSTRAINT ck_kart_room_kind CHECK (((kind)::text = ANY ((ARRAY['RANKED'::character varying, 'FRIENDLY'::character varying, 'ITEM'::character varying])::text[]))),
    CONSTRAINT ck_kart_room_rank CHECK (((rank >= 0) AND (rank <= 4))),
    CONSTRAINT ck_kart_room_shape CHECK (((dnf AND (finish_time IS NULL) AND (awarded_coins = 0)) OR ((NOT dnf) AND (finish_time > (0)::numeric) AND (finish_time <= (300)::numeric))))
);


--
-- Name: learning_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.learning_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    duration_minutes smallint NOT NULL,
    base_xp smallint NOT NULL,
    reward_xp smallint NOT NULL,
    reward_period_start timestamp with time zone NOT NULL,
    status character varying(12) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    completes_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone,
    claimed_at timestamp with time zone,
    start_operation_id uuid NOT NULL,
    claim_operation_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT ck_learning_completion_after_start CHECK ((completes_at > started_at)),
    CONSTRAINT ck_learning_session_state CHECK (((((status)::text = 'STARTED'::text) AND (completed_at IS NULL) AND (claimed_at IS NULL) AND (claim_operation_id IS NULL)) OR (((status)::text = 'COMPLETED'::text) AND (completed_at IS NOT NULL) AND (claimed_at IS NULL) AND (claim_operation_id IS NULL)) OR (((status)::text = 'CLAIMED'::text) AND (completed_at IS NOT NULL) AND (claimed_at IS NOT NULL) AND (claim_operation_id IS NOT NULL)))),
    CONSTRAINT learning_sessions_base_xp_check CHECK ((base_xp > 0)),
    CONSTRAINT learning_sessions_check CHECK (((reward_xp > 0) AND (reward_xp <= base_xp))),
    CONSTRAINT learning_sessions_duration_minutes_check CHECK ((duration_minutes = ANY (ARRAY[30, 120, 240, 480]))),
    CONSTRAINT learning_sessions_status_check CHECK (((status)::text = ANY ((ARRAY['STARTED'::character varying, 'COMPLETED'::character varying, 'CLAIMED'::character varying])::text[])))
);


--
-- Name: loans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.loans (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    collateral_asset_id uuid NOT NULL,
    principal bigint NOT NULL,
    principal_left bigint NOT NULL,
    interest_left bigint DEFAULT 0 NOT NULL,
    interest_paid bigint DEFAULT 0 NOT NULL,
    daily_rate_bps integer NOT NULL,
    accrued_until timestamp with time zone NOT NULL,
    due_at timestamp with time zone NOT NULL,
    foreclose_at timestamp with time zone NOT NULL,
    status character varying(12) DEFAULT 'ACTIVE'::character varying NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT ck_loan_amounts CHECK (((principal > 0) AND ((principal_left >= 0) AND (principal_left <= principal)) AND (interest_left >= 0) AND (interest_paid >= 0))),
    CONSTRAINT ck_loan_dates CHECK (((due_at > created_at) AND (foreclose_at >= due_at))),
    CONSTRAINT ck_loan_kind CHECK (((kind)::text = ANY ((ARRAY['MORTGAGE'::character varying, 'CASH'::character varying])::text[]))),
    CONSTRAINT ck_loan_rate CHECK (((daily_rate_bps >= 0) AND (daily_rate_bps <= 10000))),
    CONSTRAINT ck_loan_status CHECK (((((status)::text = 'ACTIVE'::text) AND (closed_at IS NULL)) OR (((status)::text = 'PAID'::text) AND (closed_at IS NOT NULL) AND (principal_left = 0) AND (interest_left = 0)) OR (((status)::text = ANY ((ARRAY['FORECLOSED'::character varying, 'FORGIVEN'::character varying])::text[])) AND (closed_at IS NOT NULL))))
);


--
-- Name: lottery_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lottery_rounds (
    id uuid NOT NULL,
    round_no integer NOT NULL,
    draw_at timestamp with time zone NOT NULL,
    status character varying(10) DEFAULT 'OPEN'::character varying NOT NULL,
    ticket_price bigint NOT NULL,
    seed character(64) NOT NULL,
    seed_hash character(64) NOT NULL,
    carryover bigint DEFAULT 0 NOT NULL,
    sales bigint,
    winning_numbers integer[],
    prizes_json jsonb,
    bank_cut bigint,
    leftover bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    drawn_at timestamp with time zone,
    picked_ticket_index integer,
    CONSTRAINT ck_lottery_round_carryover CHECK ((carryover >= 0)),
    CONSTRAINT ck_lottery_round_drawn CHECK (((((status)::text = 'OPEN'::text) AND (drawn_at IS NULL) AND (winning_numbers IS NULL)) OR (((status)::text = 'DRAWN'::text) AND (drawn_at IS NOT NULL) AND (winning_numbers IS NOT NULL) AND (sales >= 0) AND (bank_cut >= 0) AND (leftover >= 0) AND (prizes_json IS NOT NULL)))),
    CONSTRAINT ck_lottery_round_no CHECK ((round_no > 0)),
    CONSTRAINT ck_lottery_round_picked CHECK (((picked_ticket_index IS NULL) OR (picked_ticket_index >= 0))),
    CONSTRAINT ck_lottery_round_price CHECK ((ticket_price > 0)),
    CONSTRAINT ck_lottery_round_seed CHECK (((seed ~ '^[0-9a-f]{64}$'::text) AND (seed_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT ck_lottery_round_status CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'DRAWN'::character varying])::text[])))
);


--
-- Name: lottery_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lottery_tickets (
    id uuid NOT NULL,
    round_id uuid NOT NULL,
    player_id uuid NOT NULL,
    numbers integer[] NOT NULL,
    price bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    match_count smallint,
    prize bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    claimed_at timestamp with time zone,
    CONSTRAINT ck_lottery_ticket_claim CHECK (((claimed_at IS NULL) OR (prize > 0))),
    CONSTRAINT ck_lottery_ticket_numbers CHECK (((cardinality(numbers) = 4) AND (1 <= ALL (numbers)) AND (20 >= ALL (numbers)))),
    CONSTRAINT ck_lottery_ticket_price CHECK ((price > 0)),
    CONSTRAINT ck_lottery_ticket_result CHECK ((((match_count IS NULL) AND (prize IS NULL)) OR (((match_count >= 0) AND (match_count <= 4)) AND (prize >= 0))))
);


--
-- Name: main_story_campaign; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_campaign (
    player_id uuid NOT NULL,
    act character varying(16) DEFAULT 'ACT3'::character varying NOT NULL,
    epilogue_challenge boolean DEFAULT false NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    act_started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_main_story_campaign_act CHECK (((act)::text = ANY ((ARRAY['ACT3'::character varying, 'ACT4'::character varying, 'ACT5'::character varying, 'FINALE'::character varying, 'FREE_PLAY'::character varying])::text[])))
);


--
-- Name: main_story_completion_acknowledgements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_completion_acknowledgements (
    player_id uuid NOT NULL,
    story_version integer DEFAULT 1 NOT NULL,
    chapter smallint NOT NULL,
    acknowledged_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_main_story_completion_ack_chapter CHECK (((chapter >= 1) AND (chapter <= 6)))
);


--
-- Name: main_story_finale; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_finale (
    player_id uuid NOT NULL,
    completed_at timestamp with time zone DEFAULT now() NOT NULL,
    reward_coins bigint NOT NULL,
    snapshot jsonb NOT NULL,
    ending_status character varying(12) DEFAULT 'PENDING'::character varying NOT NULL,
    ending_viewed_at timestamp with time zone,
    view_count integer DEFAULT 0 NOT NULL,
    business_operation_id uuid NOT NULL,
    CONSTRAINT ck_main_story_finale_ending CHECK (((ending_status)::text = ANY ((ARRAY['PENDING'::character varying, 'WATCHED'::character varying, 'SKIPPED'::character varying, 'FALLBACK'::character varying])::text[]))),
    CONSTRAINT ck_main_story_finale_reward CHECK ((reward_coins >= 0))
);


--
-- Name: main_story_progress; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_progress (
    player_id uuid NOT NULL,
    story_version smallint DEFAULT 1 NOT NULL,
    enrollment_type character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    current_chapter smallint DEFAULT 1 NOT NULL,
    current_step character varying(60) DEFAULT 'ARRIVE_GWANGHWAMUN'::character varying NOT NULL,
    consecutive_failures smallint DEFAULT 0 NOT NULL,
    assist_level smallint DEFAULT 0 NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    max_reached_chapter smallint DEFAULT 1 NOT NULL,
    CONSTRAINT ck_main_story_assist CHECK (((assist_level >= 0) AND (assist_level <= 2))),
    CONSTRAINT ck_main_story_chapter CHECK (((current_chapter >= 1) AND (current_chapter <= 6))),
    CONSTRAINT ck_main_story_completion CHECK (((((status)::text = 'COMPLETED'::text) AND (completed_at IS NOT NULL)) OR (((status)::text <> 'COMPLETED'::text) AND (completed_at IS NULL)))),
    CONSTRAINT ck_main_story_enrollment CHECK (((enrollment_type)::text = ANY ((ARRAY['NEW_ACCOUNT'::character varying, 'OPT_IN'::character varying])::text[]))),
    CONSTRAINT ck_main_story_failures CHECK (((consecutive_failures >= 0) AND (consecutive_failures <= 32767))),
    CONSTRAINT ck_main_story_max_reached_chapter CHECK (((max_reached_chapter >= 1) AND (max_reached_chapter <= 6))),
    CONSTRAINT ck_main_story_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'PAUSED'::character varying, 'COMPLETED'::character varying])::text[]))),
    CONSTRAINT ck_main_story_version CHECK ((story_version > 0))
);


--
-- Name: main_story_review_modes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_review_modes (
    player_id uuid NOT NULL,
    enabled boolean NOT NULL,
    enabled_by uuid,
    enabled_at timestamp with time zone,
    reason character varying(500) NOT NULL,
    updated_by uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_main_story_review_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0))
);


--
-- Name: main_story_reward_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_reward_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    reward_code character varying(80) NOT NULL,
    reward_type character varying(30) NOT NULL,
    owned_asset_id uuid,
    business_operation_id uuid NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_main_story_reward_type CHECK (((reward_type)::text = ANY ((ARRAY['COIN'::character varying, 'TREASURE'::character varying, 'VEHICLE'::character varying, 'LICENSE'::character varying, 'UNLOCK'::character varying])::text[])))
);


--
-- Name: main_story_step_completions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.main_story_step_completions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    story_version smallint NOT NULL,
    chapter smallint NOT NULL,
    step_code character varying(60) NOT NULL,
    evidence_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    completed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_main_story_step_chapter CHECK (((chapter >= 1) AND (chapter <= 6))),
    CONSTRAINT ck_main_story_step_version CHECK ((story_version > 0))
);


--
-- Name: maintenance_windows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.maintenance_windows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    message character varying(200) NOT NULL,
    warned_until integer,
    began_at timestamp with time zone,
    ended_at timestamp with time zone,
    created_by uuid NOT NULL,
    ended_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    auto_end boolean DEFAULT true NOT NULL,
    end_reason character varying(20),
    CONSTRAINT ck_maintenance_end_reason CHECK (((end_reason IS NULL) OR ((end_reason)::text = ANY ((ARRAY['MANUAL'::character varying, 'EXPIRED'::character varying])::text[])))),
    CONSTRAINT ck_maintenance_message CHECK ((length(TRIM(BOTH FROM message)) > 0)),
    CONSTRAINT ck_maintenance_window CHECK ((ends_at > starts_at))
);


--
-- Name: market_listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.market_listings (
    id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    price bigint NOT NULL,
    listing_version bigint DEFAULT 1 NOT NULL,
    status character varying(20) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cancelled_at timestamp with time zone,
    CONSTRAINT market_listings_check CHECK (((((status)::text = 'ACTIVE'::text) AND (cancelled_at IS NULL)) OR (((status)::text = 'CANCELLED'::text) AND (cancelled_at IS NOT NULL)))),
    CONSTRAINT market_listings_listing_version_check CHECK ((listing_version > 0)),
    CONSTRAINT market_listings_price_check CHECK (((price >= 1) AND (price <= 1000000000))),
    CONSTRAINT market_listings_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'CANCELLED'::character varying])::text[])))
);


--
-- Name: market_trades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.market_trades (
    id uuid NOT NULL,
    listing_id uuid NOT NULL,
    design_version_id uuid NOT NULL,
    buyer_player_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    listing_version bigint NOT NULL,
    price bigint NOT NULL,
    creator_earnings bigint NOT NULL,
    platform_fee bigint NOT NULL,
    fee_bps integer NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT market_trades_check CHECK ((price = (creator_earnings + platform_fee))),
    CONSTRAINT market_trades_check1 CHECK ((buyer_player_id <> seller_player_id)),
    CONSTRAINT market_trades_creator_earnings_check CHECK ((creator_earnings >= 0)),
    CONSTRAINT market_trades_fee_bps_check CHECK (((fee_bps >= 0) AND (fee_bps <= 10000))),
    CONSTRAINT market_trades_platform_fee_check CHECK ((platform_fee >= 0)),
    CONSTRAINT market_trades_price_check CHECK ((price > 0))
);


--
-- Name: npc_ai_turns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_ai_turns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    npc_code character varying(40) NOT NULL,
    response_hash character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: npc_bonds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_bonds (
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    met_count integer DEFAULT 0 NOT NULL,
    last_met_at timestamp with time zone DEFAULT now() NOT NULL,
    talk_day bigint DEFAULT '-1'::integer NOT NULL,
    gain_date date,
    gain_today integer DEFAULT 0 NOT NULL,
    together_count integer DEFAULT 0 NOT NULL,
    streak_days integer DEFAULT 0 NOT NULL,
    streak_date date,
    recall_date date,
    CONSTRAINT ck_npc_bonds_gain CHECK ((gain_today >= 0)),
    CONSTRAINT ck_npc_bonds_met CHECK ((met_count >= 0)),
    CONSTRAINT ck_npc_bonds_score CHECK ((score >= 0)),
    CONSTRAINT ck_npc_bonds_streak CHECK ((streak_days >= 0)),
    CONSTRAINT ck_npc_bonds_together CHECK ((together_count >= 0))
);


--
-- Name: npc_definitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_definitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(40) NOT NULL,
    name character varying(100) NOT NULL,
    "position" jsonb NOT NULL,
    content_version_id uuid NOT NULL
);


--
-- Name: npc_gifts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_gifts (
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    item_code character varying(64) NOT NULL,
    given_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: npc_journal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_journal (
    id bigint NOT NULL,
    npc_code character varying(32) NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    subject character varying(80) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_npc_journal_kind CHECK (((kind)::text = ANY ((ARRAY['go'::character varying, 'play'::character varying, 'request'::character varying])::text[]))),
    CONSTRAINT ck_npc_journal_npc CHECK (((npc_code)::text ~ '^[a-z0-9_-]+$'::text))
);


--
-- Name: npc_journal_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.npc_journal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: npc_journal_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.npc_journal_id_seq OWNED BY public.npc_journal.id;


--
-- Name: npc_known_facts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_known_facts (
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    fact_id character varying(64) NOT NULL,
    learned_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: npc_letters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_letters (
    player_id uuid NOT NULL,
    code character varying(40) NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    done_at timestamp with time zone,
    reward_coins integer
);


--
-- Name: npc_looks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_looks (
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    vehicle_id uuid,
    nickname character varying(12),
    named_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_npc_look_nickname CHECK (((nickname IS NULL) OR (((char_length((nickname)::text) >= 1) AND (char_length((nickname)::text) <= 12)) AND ((nickname)::text = btrim((nickname)::text)))))
);


--
-- Name: npc_memories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_memories (
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    facts text DEFAULT ''::text NOT NULL,
    talks integer DEFAULT 0 NOT NULL,
    last_talked_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_npc_memories_facts CHECK ((length(facts) <= 1000)),
    CONSTRAINT ck_npc_memories_talks CHECK ((talks >= 0))
);


--
-- Name: npc_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    npc_code character varying(32) NOT NULL,
    island_day bigint NOT NULL,
    request_id character varying(64) NOT NULL,
    kind character varying(16) NOT NULL,
    goal character varying(64) NOT NULL,
    state character varying(16) DEFAULT 'open'::character varying NOT NULL,
    bells integer DEFAULT 0 NOT NULL,
    asked_at timestamp with time zone DEFAULT now() NOT NULL,
    done_at timestamp with time zone,
    CONSTRAINT npc_requests_bells_check CHECK ((bells >= 0)),
    CONSTRAINT npc_requests_kind_check CHECK (((kind)::text = ANY ((ARRAY['tell'::character varying, 'deliver'::character varying, 'go'::character varying, 'play'::character varying])::text[]))),
    CONSTRAINT npc_requests_state_check CHECK (((state)::text = ANY ((ARRAY['open'::character varying, 'ready'::character varying, 'done'::character varying])::text[])))
);


--
-- Name: npc_shared_stories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_shared_stories (
    id uuid NOT NULL,
    npc_code character varying(40) NOT NULL,
    player_id uuid NOT NULL,
    topic character varying(24) NOT NULL,
    subject character varying(40),
    consent character varying(12) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT npc_shared_stories_check CHECK (((((consent)::text = 'ALLOWED'::text) AND (subject IS NOT NULL)) OR ((consent)::text <> 'ALLOWED'::text))),
    CONSTRAINT npc_shared_stories_consent_check CHECK (((consent)::text = ANY ((ARRAY['PENDING'::character varying, 'ALLOWED'::character varying, 'DENIED'::character varying, 'OFF'::character varying])::text[])))
);


--
-- Name: npc_story_profile_recalls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_story_profile_recalls (
    player_id uuid NOT NULL,
    npc_code character varying(40) NOT NULL,
    profile_field character varying(40) NOT NULL,
    last_recalled_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_npc_story_profile_recalls_field CHECK (((profile_field)::text ~ '^[A-Za-z][A-Za-z0-9]*$'::text)),
    CONSTRAINT ck_npc_story_profile_recalls_npc CHECK (((npc_code)::text ~ '^[a-z0-9_-]+$'::text))
);


--
-- Name: npc_voice_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.npc_voice_settings (
    npc_code character varying(32) NOT NULL,
    gender character varying(16) NOT NULL,
    age character varying(24) NOT NULL,
    tone character varying(16) NOT NULL,
    style character varying(16) NOT NULL,
    speed double precision NOT NULL,
    seed bigint NOT NULL,
    revision bigint NOT NULL,
    reference_wav bytea,
    reference_text character varying(80),
    CONSTRAINT npc_voice_reference_pair CHECK ((((reference_wav IS NULL) AND (reference_text IS NULL)) OR ((reference_wav IS NOT NULL) AND (reference_text IS NOT NULL) AND ((octet_length(reference_wav) >= 46) AND (octet_length(reference_wav) <= 480044)) AND (length(TRIM(BOTH FROM reference_text)) > 0)))),
    CONSTRAINT npc_voice_settings_npc_code_check CHECK (((npc_code)::text = ANY ((ARRAY['seohyun'::character varying, 'yujin'::character varying, 'dohyun'::character varying, 'woojoo'::character varying, 'seoa'::character varying, 'jinuk'::character varying, 'actor'::character varying, 'catchball'::character varying, 'chicken'::character varying, 'claw'::character varying, 'fish'::character varying, 'fruit'::character varying, 'garden'::character varying, 'gunner'::character varying, 'locks'::character varying, 'parade'::character varying])::text[]))),
    CONSTRAINT npc_voice_settings_revision_check CHECK ((revision > 0))
);


--
-- Name: outbox_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outbox_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_operation_id uuid,
    event_type character varying(60) NOT NULL,
    aggregate_type character varying(40) NOT NULL,
    aggregate_id uuid NOT NULL,
    payload_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    last_error character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_outbox_event_attempts CHECK ((attempt_count >= 0)),
    CONSTRAINT ck_outbox_event_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'PROCESSING'::character varying, 'SENT'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: owned_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.owned_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    asset_type character varying(30) NOT NULL,
    template_item_id uuid,
    creator_player_id uuid,
    owner_player_id uuid NOT NULL,
    lifecycle_status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    tradable boolean DEFAULT false NOT NULL,
    row_version bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_owned_asset_lifecycle CHECK (((lifecycle_status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'SUSPENDED'::character varying, 'BURNED'::character varying])::text[]))),
    CONSTRAINT ck_owned_asset_row_version CHECK ((row_version >= 0)),
    CONSTRAINT ck_owned_asset_type CHECK (((asset_type)::text = ANY ((ARRAY['VEHICLE'::character varying, 'PROPERTY'::character varying, 'GENERATED_ART'::character varying, 'UNIQUE_FURNITURE'::character varying, 'UNIQUE_COSMETIC'::character varying, 'DRAWN_VEHICLE'::character varying])::text[])))
);


--
-- Name: photo_analysis_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.photo_analysis_jobs (
    job_id uuid NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    source_file_id uuid NOT NULL,
    template_code character varying(40) NOT NULL,
    template_version integer NOT NULL,
    retryable boolean DEFAULT false NOT NULL,
    error_reason character varying(60),
    queued_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    rights_confirmed_at timestamp with time zone,
    source_metadata_stripped boolean DEFAULT false NOT NULL,
    moved_from_legacy boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_photo_analysis_job_template CHECK ((template_version > 0))
);


--
-- Name: photo_analysis_jobs_view; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.photo_analysis_jobs_view AS
 SELECT j.id,
    j.requester_player_id,
    p.vehicle_asset_id,
    p.source_file_id,
    p.template_code,
    p.template_version,
        CASE j.status
            WHEN 'PREPROCESSING'::text THEN 'ANALYZING'::character varying
            WHEN 'GENERATING'::text THEN 'REMOVING_BACKGROUND'::character varying
            WHEN 'STYLING'::text THEN 'EXTRACTING_STYLE'::character varying
            WHEN 'OPTIMIZING'::text THEN 'GENERATING'::character varying
            WHEN 'VALIDATING'::text THEN 'GENERATING'::character varying
            WHEN 'SUCCEEDED'::text THEN 'COMPLETED'::character varying
            ELSE j.status
        END AS status,
    j.progress_percent,
    (j.user_retry_count + 1) AS attempt,
    p.retryable,
    j.error_code,
    j.error_message,
    p.error_reason,
    j.leased_by,
    j.lease_token_hash,
    j.lease_expires_at,
    j.heartbeat_at,
    j.cancel_requested_at,
    j.request_operation_id,
    j.created_at,
    p.queued_at,
    j.started_at,
    p.updated_at,
    j.finished_at,
    p.rights_confirmed_at,
    p.source_metadata_stripped
   FROM (public.generation_jobs j
     JOIN public.photo_analysis_jobs p ON ((p.job_id = j.id)))
  WHERE ((j.job_type)::text = 'PHOTO_STYLE_ANALYSIS'::text);


--
-- Name: photo_analysis_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.photo_analysis_results (
    job_id uuid NOT NULL,
    candidates_json jsonb NOT NULL,
    analysis_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_photo_analysis_result_analysis CHECK ((jsonb_typeof(analysis_json) = 'object'::text)),
    CONSTRAINT ck_photo_analysis_result_candidates CHECK (((jsonb_typeof(candidates_json) = 'array'::text) AND ((jsonb_array_length(candidates_json) >= 1) AND (jsonb_array_length(candidates_json) <= 5))))
);


--
-- Name: place_visits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.place_visits ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.place_visits_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: placed_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.placed_assets (
    id uuid NOT NULL,
    space_id uuid NOT NULL,
    owned_asset_id uuid,
    item_code character varying(40),
    position_x numeric(6,2) NOT NULL,
    position_z numeric(6,2) NOT NULL,
    rotation_quarter smallint DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    floor smallint DEFAULT 0 NOT NULL,
    shelf smallint DEFAULT 0 NOT NULL,
    CONSTRAINT ck_placed_asset_floor CHECK (((floor >= 0) AND (floor <= 1))),
    CONSTRAINT ck_placed_asset_one_source CHECK (((owned_asset_id IS NULL) <> (item_code IS NULL))),
    CONSTRAINT ck_placed_asset_rotation CHECK (((rotation_quarter >= 0) AND (rotation_quarter <= 3))),
    CONSTRAINT ck_placed_asset_shelf CHECK (((shelf >= 0) AND (shelf <= 2))),
    CONSTRAINT ck_placed_asset_x CHECK (((position_x >= '-6.5'::numeric) AND (position_x <= 6.5))),
    CONSTRAINT ck_placed_asset_z CHECK (((position_z >= '-4.9'::numeric) AND (position_z <= 4.8)))
);


--
-- Name: platform_fee_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_fee_transactions (
    id uuid NOT NULL,
    trade_id uuid NOT NULL,
    amount bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT platform_fee_transactions_amount_check CHECK ((amount > 0))
);


--
-- Name: player; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player (
    id bigint NOT NULL,
    nickname character varying(20) NOT NULL,
    look_json text,
    coins bigint NOT NULL,
    dex_json text,
    stamps_json text,
    house_json text,
    created_at timestamp without time zone NOT NULL,
    updated_at timestamp without time zone NOT NULL
);


--
-- Name: player_active_boats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_active_boats (
    player_id uuid NOT NULL,
    drawn_vehicle_id uuid NOT NULL,
    pier_code character varying(24) NOT NULL,
    aboard boolean DEFAULT false NOT NULL,
    launched_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_activity_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_activity_days (
    player_id uuid NOT NULL,
    activity_day date NOT NULL,
    first_source character varying(32) NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_attendance (
    player_id uuid NOT NULL,
    streak smallint NOT NULL,
    last_date date NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT player_attendance_streak_check CHECK (((streak >= 1) AND (streak <= 7)))
);


--
-- Name: player_boat_selections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_boat_selections (
    player_id uuid NOT NULL,
    drawn_vehicle_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_collect_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_collect_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    spawn_id uuid NOT NULL,
    spawn_cycle_key character varying(60) NOT NULL,
    quest_run_id uuid NOT NULL,
    collected_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: player_creations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_creations (
    player_id uuid NOT NULL,
    kind character varying(20) NOT NULL,
    slot character varying(64) NOT NULL,
    name character varying(30) DEFAULT ''::character varying NOT NULL,
    data jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_player_creations_kind CHECK (((kind)::text = ANY ((ARRAY['drawing'::character varying, 'blaster'::character varying, 'kart-circuit'::character varying])::text[])))
);


--
-- Name: player_custom_titles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_custom_titles (
    player_id uuid NOT NULL,
    title_text character varying(20) NOT NULL,
    color character varying(7) NOT NULL,
    color_target character varying(8) DEFAULT 'TITLE'::character varying NOT NULL,
    granted_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    effect character varying(8) DEFAULT 'NONE'::character varying NOT NULL,
    CONSTRAINT player_custom_titles_color_check CHECK (((color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT player_custom_titles_color_target_check CHECK (((color_target)::text = ANY ((ARRAY['TITLE'::character varying, 'NAME'::character varying])::text[]))),
    CONSTRAINT player_custom_titles_effect_check CHECK (((effect)::text = ANY ((ARRAY['NONE'::character varying, 'SHINE'::character varying])::text[]))),
    CONSTRAINT player_custom_titles_title_text_check CHECK (((char_length(btrim((title_text)::text)) >= 0) AND (char_length(btrim((title_text)::text)) <= 20)))
);


--
-- Name: TABLE player_custom_titles; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.player_custom_titles IS '관리자가 지정한 이름표 칭호. 레이싱·개발 칭호보다 우선 표시';


--
-- Name: player_customization; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_customization (
    player_id uuid NOT NULL,
    base_look jsonb DEFAULT '{}'::jsonb NOT NULL,
    equipped jsonb DEFAULT '{}'::jsonb NOT NULL,
    house jsonb DEFAULT '[]'::jsonb NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT player_customization_revision_check CHECK ((revision >= 0))
);


--
-- Name: player_drawn_vehicle_selections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_drawn_vehicle_selections (
    player_id uuid NOT NULL,
    drawn_vehicle_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_driving_licenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_driving_licenses (
    player_id uuid NOT NULL,
    license_type character varying(30) DEFAULT 'SEOUL_BASIC'::character varying NOT NULL,
    issued_at timestamp with time zone DEFAULT now() NOT NULL,
    qualifying_race_id uuid,
    CONSTRAINT ck_player_license_type CHECK (((license_type)::text = 'SEOUL_BASIC'::text))
);


--
-- Name: player_fishing_rods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_fishing_rods (
    player_id uuid NOT NULL,
    durability integer DEFAULT 60 NOT NULL,
    repair_id uuid,
    repair_ready_at timestamp with time zone,
    depleted_warning_at timestamp with time zone,
    depleted_attempts smallint DEFAULT 0 NOT NULL,
    restriction_level smallint DEFAULT 0 NOT NULL,
    last_restricted_at timestamp with time zone,
    restricted_until timestamp with time zone,
    CONSTRAINT player_fishing_rods_check CHECK (((repair_ready_at IS NULL) OR (repair_id IS NOT NULL))),
    CONSTRAINT player_fishing_rods_depleted_attempts_check CHECK (((depleted_attempts >= 0) AND (depleted_attempts <= 5))),
    CONSTRAINT player_fishing_rods_durability_check CHECK (((durability >= 0) AND (durability <= 100))),
    CONSTRAINT player_fishing_rods_restriction_level_check CHECK (((restriction_level >= 0) AND (restriction_level <= 3)))
);


--
-- Name: player_game_xp; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_game_xp (
    player_id uuid NOT NULL,
    game_id character varying(40) NOT NULL,
    xp integer DEFAULT 0 NOT NULL,
    plays integer DEFAULT 0 NOT NULL,
    wins integer DEFAULT 0 NOT NULL,
    best_score integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT player_game_xp_plays_check CHECK ((plays >= 0)),
    CONSTRAINT player_game_xp_wins_check CHECK ((wins >= 0)),
    CONSTRAINT player_game_xp_xp_check CHECK ((xp >= 0))
);


--
-- Name: player_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.player ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.player_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: player_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_item (
    id bigint NOT NULL,
    player_id bigint NOT NULL,
    item_id character varying(40) NOT NULL,
    count integer NOT NULL
);


--
-- Name: player_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.player_item ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.player_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: player_mail; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_mail (
    id bigint NOT NULL,
    player_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    title character varying(80) NOT NULL,
    body character varying(300) NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    dedupe_key character varying(160),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    attachment_coins bigint,
    attachment_reason character varying(40),
    attachment_operation_id uuid,
    claimed_at timestamp with time zone,
    CONSTRAINT ck_mail_attachment CHECK ((((attachment_coins IS NULL) AND (attachment_reason IS NULL) AND (claimed_at IS NULL)) OR ((attachment_coins > 0) AND (attachment_reason IS NOT NULL)))),
    CONSTRAINT ck_mail_kind CHECK (((kind)::text = ANY ((ARRAY['FRIEND_REQUEST'::character varying, 'FRIEND_ACCEPTED'::character varying, 'MARKET_SOLD'::character varying, 'VEHICLE_SOLD'::character varying, 'LOTTERY_RESULT'::character varying, 'LOAN_FORECLOSED'::character varying, 'PROPERTY_INCOME_FULL'::character varying, 'DESIGN_REVIEWED'::character varying, 'ADMIN_NOTICE'::character varying, 'TICKET_REPLY'::character varying, 'STORY_REWARD'::character varying, 'FLOWER_GIFT'::character varying, 'BEST_FRIEND'::character varying, 'GUESTBOOK'::character varying, 'LOAN_REMINDER'::character varying, 'NPC_LETTER'::character varying])::text[])))
);


--
-- Name: player_mail_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.player_mail ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.player_mail_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: player_map_exploration_cells; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_map_exploration_cells (
    player_id uuid NOT NULL,
    cell_x integer NOT NULL,
    cell_z integer NOT NULL,
    discovered_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_notice_cursors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_notice_cursors (
    player_id uuid NOT NULL,
    seen_id bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_notice_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_notice_reads (
    player_id uuid NOT NULL,
    notice_id bigint NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_onboarding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_onboarding (
    player_id uuid NOT NULL,
    version smallint NOT NULL,
    control_state character varying(20) NOT NULL,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    completed_race_id uuid,
    completed_vehicle_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_player_onboarding_completion CHECK ((((completed_at IS NULL) AND (completed_race_id IS NULL) AND (completed_vehicle_asset_id IS NULL)) OR ((completed_at IS NOT NULL) AND (completed_race_id IS NOT NULL) AND (completed_vehicle_asset_id IS NOT NULL)))),
    CONSTRAINT ck_player_onboarding_control_state CHECK (((control_state)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'ACTIVE'::character varying, 'SKIPPED'::character varying])::text[]))),
    CONSTRAINT ck_player_onboarding_started CHECK ((((control_state)::text = 'NOT_STARTED'::text) OR (started_at IS NOT NULL))),
    CONSTRAINT ck_player_onboarding_version CHECK ((version > 0))
);


--
-- Name: player_outfits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_outfits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    name character varying(20) NOT NULL,
    outfit jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_outfit_name CHECK (((char_length(btrim((name)::text)) >= 1) AND (char_length(btrim((name)::text)) <= 20)))
);


--
-- Name: player_passport_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_passport_entries (
    player_id uuid NOT NULL,
    item_code character varying(40) NOT NULL,
    evidence_type character varying(40) NOT NULL,
    evidence_id character varying(80) NOT NULL,
    completed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_place_discoveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_place_discoveries (
    player_id uuid NOT NULL,
    place_code character varying(80) NOT NULL,
    discovery_source character varying(20) NOT NULL,
    source_ref character varying(80),
    discovered_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_place_discovery_source CHECK (((discovery_source)::text = ANY ((ARRAY['VISIT'::character varying, 'NPC_INFO'::character varying, 'STORY'::character varying])::text[])))
);


--
-- Name: player_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_profiles (
    player_id uuid NOT NULL,
    look jsonb,
    best_scores jsonb DEFAULT '{}'::jsonb NOT NULL,
    dex jsonb DEFAULT '{}'::jsonb NOT NULL,
    house jsonb DEFAULT '[]'::jsonb NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    story jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: player_property; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_property (
    id bigint NOT NULL,
    player_id bigint NOT NULL,
    property_id character varying(40) NOT NULL,
    layout_json text DEFAULT '[]'::text NOT NULL
);


--
-- Name: player_property_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.player_property ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.player_property_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: player_race_badges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_race_badges (
    player_id uuid NOT NULL,
    badge_code character varying(32) NOT NULL,
    season_id uuid NOT NULL,
    label character varying(20) NOT NULL,
    emoji character varying(8) NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_representative_title; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_representative_title (
    player_id uuid NOT NULL,
    code character varying(80) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: player_space_presence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_space_presence (
    player_id uuid NOT NULL,
    space_id uuid NOT NULL,
    return_position jsonb NOT NULL,
    entered_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_space_presence_return CHECK ((jsonb_typeof(return_position) = 'object'::text))
);


--
-- Name: player_titles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_titles (
    player_id uuid NOT NULL,
    code character varying(80) NOT NULL,
    game_id character varying(40),
    kind character varying(10) NOT NULL,
    season integer,
    label character varying(40) NOT NULL,
    color character varying(7),
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT player_titles_check CHECK ((((kind)::text = 'SEASON'::text) = (season IS NOT NULL))),
    CONSTRAINT player_titles_color_check CHECK (((color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT player_titles_kind_check CHECK (((kind)::text = ANY ((ARRAY['PERMANENT'::character varying, 'SEASON'::character varying])::text[]))),
    CONSTRAINT player_titles_label_check CHECK (((char_length(btrim((label)::text)) >= 1) AND (char_length(btrim((label)::text)) <= 40)))
);


--
-- Name: player_treasures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_treasures (
    player_id uuid NOT NULL,
    treasure_code character varying(60) NOT NULL,
    story_chapter smallint NOT NULL,
    awarded_at timestamp with time zone DEFAULT now() NOT NULL,
    business_operation_id uuid,
    CONSTRAINT ck_player_treasure_chapter CHECK (((story_chapter >= 1) AND (story_chapter <= 6)))
);


--
-- Name: player_tutorial; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_tutorial (
    player_id uuid NOT NULL,
    status character varying(12) NOT NULL,
    step character varying(12) NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_player_tutorial_done CHECK ((((status)::text = 'ACTIVE'::text) = (completed_at IS NULL))),
    CONSTRAINT ck_player_tutorial_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'COMPLETED'::character varying, 'SKIPPED'::character varying])::text[]))),
    CONSTRAINT ck_player_tutorial_step CHECK (((step)::text = ANY ((ARRAY['ARRIVAL'::character varying, 'TALK'::character varying, 'TOUR'::character varying, 'DONE'::character varying])::text[])))
);


--
-- Name: player_vehicle_models; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_vehicle_models (
    player_id uuid NOT NULL,
    model_code character varying(40) NOT NULL,
    price_paid bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    purchased_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_player_vehicle_model_price CHECK ((price_paid >= 0))
);


--
-- Name: player_vehicle_selections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.player_vehicle_selections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    world_id uuid NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: position_samples; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.position_samples (
    id bigint NOT NULL,
    at timestamp with time zone NOT NULL,
    x real NOT NULL,
    z real NOT NULL
);


--
-- Name: TABLE position_samples; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.position_samples IS '관리자 섬 지도용 위치 표본 (익명, 30일 보관)';


--
-- Name: position_samples_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.position_samples_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: position_samples_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.position_samples_id_seq OWNED BY public.position_samples.id;


--
-- Name: property_building_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_building_templates (
    code character varying(24) NOT NULL,
    name character varying(60) NOT NULL,
    property_class character varying(20) NOT NULL,
    exterior_style character varying(20) NOT NULL,
    build_cost bigint NOT NULL,
    furniture_allowance jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT property_building_templates_build_cost_check CHECK ((build_cost > 0)),
    CONSTRAINT property_building_templates_exterior_style_check CHECK (((exterior_style)::text = ANY ((ARRAY['HANOK'::character varying, 'COTTAGE'::character varying, 'GARAGE'::character varying, 'WORKSHOP'::character varying, 'SHOP'::character varying])::text[]))),
    CONSTRAINT property_building_templates_furniture_allowance_check CHECK ((jsonb_typeof(furniture_allowance) = 'object'::text))
);


--
-- Name: property_class_configs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_class_configs (
    property_class character varying(20) NOT NULL,
    display_name character varying(40) NOT NULL,
    garage_slots integer NOT NULL,
    income_per_minute bigint NOT NULL,
    maintenance_per_minute bigint NOT NULL,
    sell_rate_bp integer DEFAULT 9000 NOT NULL,
    sell_fee_bp integer DEFAULT 500 NOT NULL,
    offline_cap_minutes integer DEFAULT 24 NOT NULL,
    CONSTRAINT ck_property_class_cap CHECK (((offline_cap_minutes >= 1) AND (offline_cap_minutes <= 24))),
    CONSTRAINT ck_property_class_code CHECK (((property_class)::text = ANY ((ARRAY['SMALL_GARAGE'::character varying, 'WORKSHOP'::character varying, 'SHOP'::character varying, 'LAND'::character varying, 'HOME'::character varying, 'APARTMENT'::character varying, 'FARMLAND'::character varying, 'FARM'::character varying, 'OFFICETEL'::character varying])::text[]))),
    CONSTRAINT ck_property_class_income CHECK (((income_per_minute >= 0) AND (income_per_minute <= 1000000000))),
    CONSTRAINT ck_property_class_maintenance CHECK (((maintenance_per_minute >= 0) AND (maintenance_per_minute <= 1000000000))),
    CONSTRAINT ck_property_class_sell_fee CHECK (((sell_fee_bp >= 0) AND (sell_fee_bp <= 10000))),
    CONSTRAINT ck_property_class_sell_rate CHECK (((sell_rate_bp >= 0) AND (sell_rate_bp <= 10000))),
    CONSTRAINT ck_property_class_slots CHECK (((garage_slots >= 0) AND (garage_slots <= 100)))
);


--
-- Name: COLUMN property_class_configs.garage_slots; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.property_class_configs.garage_slots IS '쓰지 않음 (V20261026 차고 칸 제도 폐지)';


--
-- Name: property_farm_retirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_farm_retirements (
    property_asset_id uuid NOT NULL,
    player_id uuid NOT NULL,
    purchase_refund bigint NOT NULL,
    income_refund bigint NOT NULL,
    cultivation_refund bigint NOT NULL,
    retired_at timestamp with time zone NOT NULL
);


--
-- Name: property_home_retirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_home_retirements (
    property_asset_id uuid NOT NULL,
    player_id uuid NOT NULL,
    purchase_refund bigint NOT NULL,
    retired_at timestamp with time zone NOT NULL,
    CONSTRAINT property_home_retirements_purchase_refund_check CHECK ((purchase_refund >= 0))
);


--
-- Name: property_instances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_instances (
    owned_asset_id uuid NOT NULL,
    parcel_id uuid NOT NULL,
    property_type character varying(20) NOT NULL,
    purchase_price bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    released_at timestamp with time zone,
    income_calculated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ck_property_instance_price CHECK ((purchase_price > 0))
);


--
-- Name: property_parcels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_parcels (
    id uuid NOT NULL,
    parcel_code character varying(40) NOT NULL,
    name character varying(60) NOT NULL,
    district character varying(40) NOT NULL,
    property_type character varying(20) NOT NULL,
    base_price bigint NOT NULL,
    sale_status character varying(20) DEFAULT 'AVAILABLE'::character varying NOT NULL,
    furniture_allowance jsonb DEFAULT '{}'::jsonb NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    property_class character varying(20) NOT NULL,
    development_stage character varying(12) DEFAULT 'BUILT'::character varying NOT NULL,
    exterior_style character varying(20) DEFAULT 'HANOK'::character varying NOT NULL,
    income_per_minute bigint,
    maintenance_per_minute bigint,
    building_code character varying(40),
    unit_label character varying(20),
    description character varying(300),
    area_m2 integer,
    soil_type character varying(30),
    water_supply character varying(40),
    CONSTRAINT ck_apartment_unit CHECK ((((property_class)::text <> ALL ((ARRAY['APARTMENT'::character varying, 'OFFICETEL'::character varying])::text[])) OR ((building_code IS NOT NULL) AND (unit_label IS NOT NULL)))),
    CONSTRAINT ck_farmland_details CHECK ((((property_class)::text <> 'FARMLAND'::text) OR ((area_m2 IS NOT NULL) AND (soil_type IS NOT NULL) AND (water_supply IS NOT NULL)))),
    CONSTRAINT ck_property_development CHECK (((((development_stage)::text = 'LAND'::text) AND ((property_class)::text = 'LAND'::text) AND ((exterior_style)::text = 'LAND'::text)) OR (((development_stage)::text = 'LAND'::text) AND ((property_class)::text = 'FARMLAND'::text) AND ((exterior_style)::text ~~ 'FARM_%'::text)) OR (((development_stage)::text = 'BUILT'::text) AND ((property_class)::text = 'FARM'::text) AND ((exterior_style)::text = ANY ((ARRAY['FARM'::character varying, 'FARM_ISLAND'::character varying])::text[]))) OR (((development_stage)::text = 'BUILT'::text) AND ((property_class)::text <> ALL ((ARRAY['LAND'::character varying, 'FARMLAND'::character varying, 'FARM'::character varying])::text[])) AND ((exterior_style)::text <> 'LAND'::text) AND ((exterior_style)::text !~~ 'FARM_%'::text)))),
    CONSTRAINT ck_property_parcel_allowance CHECK ((jsonb_typeof(furniture_allowance) = 'object'::text)),
    CONSTRAINT ck_property_parcel_price CHECK ((base_price > 0)),
    CONSTRAINT ck_property_parcel_sale_status CHECK (((sale_status)::text = ANY ((ARRAY['AVAILABLE'::character varying, 'RESERVED'::character varying, 'DISABLED'::character varying])::text[]))),
    CONSTRAINT ck_property_parcel_type CHECK (((property_type)::text = ANY ((ARRAY['STUDIO'::character varying, 'DELUXE'::character varying, 'PENTHOUSE'::character varying])::text[]))),
    CONSTRAINT property_parcels_area_m2_check CHECK ((area_m2 > 0)),
    CONSTRAINT property_parcels_development_stage_check CHECK (((development_stage)::text = ANY ((ARRAY['LAND'::character varying, 'BUILT'::character varying])::text[]))),
    CONSTRAINT property_parcels_exterior_style_check CHECK (((exterior_style)::text = ANY ((ARRAY['LAND'::character varying, 'HANOK'::character varying, 'COTTAGE'::character varying, 'GARAGE'::character varying, 'WORKSHOP'::character varying, 'SHOP'::character varying, 'LOFT'::character varying, 'APT_301'::character varying, 'APT_302'::character varying, 'APT_501'::character varying, 'BAKERY'::character varying, 'FLORIST'::character varying, 'BOOKSHOP'::character varying, 'FARM_GARDEN'::character varying, 'FARM_RIVER'::character varying, 'FARM_FIELD'::character varying, 'FARM_ORCHARD'::character varying, 'FARM'::character varying, 'FARM_ISLAND'::character varying, 'OFFICE_601'::character varying, 'OFFICE_602'::character varying, 'APT_SONGPA'::character varying, 'OFFICE_SONGPA'::character varying])::text[]))),
    CONSTRAINT property_parcels_income_per_minute_check CHECK (((income_per_minute >= 0) AND (income_per_minute <= 1000000000))),
    CONSTRAINT property_parcels_maintenance_per_minute_check CHECK (((maintenance_per_minute >= 0) AND (maintenance_per_minute <= 1000000000)))
);


--
-- Name: property_price_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_price_history (
    id bigint NOT NULL,
    parcel_id uuid NOT NULL,
    price bigint NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT property_price_history_price_check CHECK ((price > 0))
);


--
-- Name: property_price_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.property_price_history ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.property_price_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: property_shop_retirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.property_shop_retirements (
    property_asset_id uuid NOT NULL,
    player_id uuid NOT NULL,
    purchase_refund bigint NOT NULL,
    income_refund bigint NOT NULL,
    retired_at timestamp with time zone NOT NULL,
    CONSTRAINT property_shop_retirements_income_refund_check CHECK ((income_refund >= 0)),
    CONSTRAINT property_shop_retirements_purchase_refund_check CHECK ((purchase_refund >= 0))
);


--
-- Name: qa_checklist_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_checklist_results (
    release_tag character varying(40) NOT NULL,
    item_id character varying(80) NOT NULL,
    status character varying(8) NOT NULL,
    memo character varying(500),
    ticket_id uuid,
    updated_by uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_qa_status CHECK (((status)::text = ANY ((ARRAY['PASS'::character varying, 'FAIL'::character varying, 'SKIP'::character varying])::text[])))
);


--
-- Name: qa_todo_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_todo_reports (
    day date NOT NULL,
    markdown text NOT NULL,
    committed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: quest_checkpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quest_checkpoints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quest_definition_id uuid NOT NULL,
    code character varying(40) NOT NULL,
    label character varying(100) NOT NULL,
    "position" jsonb NOT NULL,
    radius numeric(5,2) NOT NULL,
    night_only boolean DEFAULT false NOT NULL,
    sort_order integer NOT NULL,
    landmark_id character varying(60),
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT quest_checkpoints_radius_check CHECK (((radius > (0)::numeric) AND (radius <= (10)::numeric)))
);


--
-- Name: quest_definitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quest_definitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(40) NOT NULL,
    title character varying(100) NOT NULL,
    npc_id uuid NOT NULL,
    repeat_type character varying(20) NOT NULL,
    objective_config jsonb NOT NULL,
    reward_coins bigint NOT NULL,
    content_version_id uuid NOT NULL,
    status character varying(20) NOT NULL,
    description character varying(300),
    chain_code character varying(40),
    chain_step integer,
    prerequisite_quest_id uuid,
    dialog jsonb DEFAULT '{}'::jsonb NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT ck_quest_not_self_prerequisite CHECK (((prerequisite_quest_id IS NULL) OR (prerequisite_quest_id <> id))),
    CONSTRAINT ck_quest_repeat_type CHECK (((repeat_type)::text = ANY ((ARRAY['ONCE'::character varying, 'DAILY'::character varying, 'UNLIMITED'::character varying])::text[]))),
    CONSTRAINT quest_definitions_chain_step_check CHECK (((chain_step IS NULL) OR (chain_step > 0))),
    CONSTRAINT quest_definitions_reward_coins_check CHECK ((reward_coins >= 0))
);


--
-- Name: quest_run_checkpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quest_run_checkpoints (
    quest_run_id uuid NOT NULL,
    checkpoint_id uuid NOT NULL,
    reached_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


--
-- Name: quest_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quest_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    quest_definition_id uuid NOT NULL,
    attempt_no integer NOT NULL,
    status character varying(20) NOT NULL,
    current_count integer DEFAULT 0 NOT NULL,
    target_count integer NOT NULL,
    reward_coins_snapshot bigint NOT NULL,
    content_version_id uuid NOT NULL,
    accepted_at timestamp with time zone DEFAULT now() NOT NULL,
    claimed_at timestamp with time zone,
    CONSTRAINT quest_runs_attempt_no_check CHECK ((attempt_no > 0)),
    CONSTRAINT quest_runs_current_count_check CHECK ((current_count >= 0)),
    CONSTRAINT quest_runs_reward_coins_snapshot_check CHECK ((reward_coins_snapshot >= 0)),
    CONSTRAINT quest_runs_status_check CHECK (((status)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'IN_PROGRESS'::character varying, 'READY_TO_CLAIM'::character varying, 'CLAIMED'::character varying, 'FAILED'::character varying, 'EXPIRED'::character varying, 'ABANDONED'::character varying])::text[]))),
    CONSTRAINT quest_runs_target_count_check CHECK ((target_count > 0))
);


--
-- Name: race_cup_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_cup_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cup_key character varying(40) NOT NULL,
    player_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    rank integer NOT NULL,
    best_time numeric(6,3) NOT NULL,
    awarded_coins bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_race_cup_coins CHECK (((awarded_coins >= 0) AND (rank > 0))),
    CONSTRAINT ck_race_cup_key CHECK (((cup_key)::text ~ '^(daily-[0-9]{8}|weekly-[0-9]{4}W[0-9]{2})$'::text))
);


--
-- Name: race_season_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_season_results (
    season_id uuid NOT NULL,
    player_id uuid NOT NULL,
    rank integer NOT NULL,
    nickname character varying(20) NOT NULL,
    best_time numeric(6,3) NOT NULL,
    track_id character varying(32) NOT NULL
);


--
-- Name: race_seasons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_seasons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(32) NOT NULL,
    name character varying(40) NOT NULL,
    status character varying(10) DEFAULT 'SCHEDULED'::character varying NOT NULL,
    tracks jsonb NOT NULL,
    badge_code character varying(32) NOT NULL,
    badge_label character varying(20) NOT NULL,
    badge_emoji character varying(8) NOT NULL,
    reward_top integer DEFAULT 10 NOT NULL,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_race_season_code CHECK (((code)::text ~ '^[a-z0-9-]{3,32}$'::text)),
    CONSTRAINT ck_race_season_ended CHECK ((((status)::text = 'ENDED'::text) = (ended_at IS NOT NULL))),
    CONSTRAINT ck_race_season_status CHECK (((status)::text = ANY ((ARRAY['SCHEDULED'::character varying, 'ACTIVE'::character varying, 'ENDED'::character varying])::text[]))),
    CONSTRAINT ck_race_season_times CHECK ((((status)::text = 'SCHEDULED'::text) OR (started_at IS NOT NULL))),
    CONSTRAINT ck_race_season_top CHECK (((reward_top >= 1) AND (reward_top <= 100)))
);


--
-- Name: racing_agent_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_agent_results (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    race_id uuid NOT NULL,
    source character varying(16) NOT NULL,
    tier character varying(20) NOT NULL,
    map_id character varying(80) NOT NULL,
    laps smallint NOT NULL,
    place smallint,
    field smallint NOT NULL,
    finished boolean NOT NULL,
    finish_time numeric(10,3),
    simulated boolean DEFAULT false NOT NULL,
    xp_points integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT racing_agent_results_field_check CHECK ((field >= 1)),
    CONSTRAINT racing_agent_results_finish_time_check CHECK (((finish_time IS NULL) OR (finish_time > (0)::numeric))),
    CONSTRAINT racing_agent_results_laps_check CHECK ((laps >= 1)),
    CONSTRAINT racing_agent_results_place_check CHECK (((place IS NULL) OR (place >= 1))),
    CONSTRAINT racing_agent_results_source_check CHECK (((source)::text = ANY ((ARRAY['SOLO'::character varying, 'RANKED'::character varying, 'ROOM'::character varying, 'VIRTUAL'::character varying])::text[])))
);


--
-- Name: racing_agent_turns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_agent_turns (
    player_id uuid NOT NULL,
    holder_id uuid,
    leased_until timestamp with time zone,
    cooldown_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: racing_car_builds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_car_builds (
    player_id uuid NOT NULL,
    tier character varying(16) NOT NULL,
    car_key character varying(64) NOT NULL,
    stats jsonb NOT NULL,
    source character varying(16) NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT racing_car_builds_source_check CHECK (((source)::text = ANY ((ARRAY['recommend'::character varying, 'manual'::character varying])::text[]))),
    CONSTRAINT racing_car_builds_tier_check CHECK (((tier)::text = ANY ((ARRAY['silver'::character varying, 'gold'::character varying, 'platinum'::character varying, 'diamond'::character varying])::text[])))
);


--
-- Name: racing_daily_settlements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_daily_settlements (
    day date NOT NULL,
    tier character varying(16) NOT NULL,
    winner_id uuid,
    settled_at timestamp with time zone NOT NULL,
    CONSTRAINT racing_daily_settlements_tier_check CHECK (((tier)::text = ANY ((ARRAY['silver'::character varying, 'gold'::character varying, 'platinum'::character varying, 'diamond'::character varying])::text[])))
);


--
-- Name: racing_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_profiles (
    player_id uuid NOT NULL,
    season smallint DEFAULT 1 NOT NULL,
    tier character varying(16) NOT NULL,
    rp smallint NOT NULL,
    series character varying(16),
    series_games smallint DEFAULT 0 NOT NULL,
    series_wins smallint DEFAULT 0 NOT NULL,
    peak_tier character varying(16) NOT NULL,
    ranked_games integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT racing_profiles_check CHECK (((series IS NOT NULL) OR ((series_games = 0) AND (series_wins = 0)))),
    CONSTRAINT racing_profiles_peak_tier_check CHECK (((peak_tier)::text = ANY ((ARRAY['silver'::character varying, 'gold'::character varying, 'platinum'::character varying, 'diamond'::character varying])::text[]))),
    CONSTRAINT racing_profiles_rp_check CHECK (((rp >= 0) AND (rp <= 1000))),
    CONSTRAINT racing_profiles_series_check CHECK (((series)::text = ANY ((ARRAY['promotion'::character varying, 'relegation'::character varying])::text[]))),
    CONSTRAINT racing_profiles_tier_check CHECK (((tier)::text = ANY ((ARRAY['silver'::character varying, 'gold'::character varying, 'platinum'::character varying, 'diamond'::character varying])::text[])))
);


--
-- Name: racing_race_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_race_tickets (
    race_id uuid NOT NULL,
    player_id uuid NOT NULL,
    tier character varying(16) NOT NULL,
    car_id character varying(40) NOT NULL,
    car_key character varying(64) NOT NULL,
    stats jsonb NOT NULL,
    map_id character varying(64) NOT NULL,
    laps smallint NOT NULL,
    ai_count smallint NOT NULL,
    started_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    mode character varying(16) DEFAULT 'record'::character varying NOT NULL,
    ai_field jsonb,
    CONSTRAINT racing_race_tickets_mode_check CHECK (((mode)::text = ANY ((ARRAY['record'::character varying, 'ranked'::character varying, 'arcade'::character varying])::text[])))
);


--
-- Name: racing_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_results (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    race_id uuid NOT NULL,
    idempotency_key character varying(100) NOT NULL,
    request_hash character varying(64) NOT NULL,
    tier character varying(16) NOT NULL,
    car_id character varying(40) NOT NULL,
    car_key character varying(64) NOT NULL,
    stats jsonb NOT NULL,
    map_id character varying(64) NOT NULL,
    laps smallint NOT NULL,
    ai_count smallint NOT NULL,
    dnf boolean NOT NULL,
    finish_rank smallint,
    finish_time numeric(9,3),
    best_lap_time numeric(9,3),
    lap_times jsonb NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamp with time zone NOT NULL,
    mode character varying(16) DEFAULT 'record'::character varying NOT NULL,
    rank_change jsonb,
    room_id uuid,
    xp_points smallint,
    CONSTRAINT racing_results_check CHECK ((dnf OR (finish_time IS NOT NULL))),
    CONSTRAINT racing_results_mode_check CHECK (((mode)::text = ANY ((ARRAY['record'::character varying, 'ranked'::character varying, 'room_ranked'::character varying, 'room_friendly'::character varying, 'room_arcade'::character varying, 'arcade'::character varying])::text[]))),
    CONSTRAINT racing_results_xp_points_check CHECK (((xp_points IS NULL) OR ((xp_points >= 0) AND (xp_points <= 10))))
);


--
-- Name: racing_reward_vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_reward_vehicles (
    player_id uuid NOT NULL,
    reward_code character varying(64) NOT NULL,
    owned_asset_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: racing_rewards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_rewards (
    player_id uuid NOT NULL,
    code character varying(64) NOT NULL,
    kind character varying(16) NOT NULL,
    ref character varying(64),
    label character varying(40) NOT NULL,
    season smallint,
    coins bigint DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone,
    granted_at timestamp with time zone NOT NULL,
    seen_at timestamp with time zone,
    CONSTRAINT racing_rewards_coins_check CHECK ((coins >= 0)),
    CONSTRAINT racing_rewards_kind_check CHECK (((kind)::text = ANY ((ARRAY['item'::character varying, 'livery'::character varying, 'vehicle'::character varying, 'title'::character varying, 'badge'::character varying, 'coins'::character varying])::text[])))
);


--
-- Name: racing_season_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_season_results (
    season smallint NOT NULL,
    player_id uuid NOT NULL,
    tier character varying(16) NOT NULL,
    rank integer NOT NULL,
    rp smallint NOT NULL,
    nickname character varying(20) NOT NULL,
    CONSTRAINT racing_season_results_rank_check CHECK ((rank > 0)),
    CONSTRAINT racing_season_results_tier_check CHECK (((tier)::text = ANY ((ARRAY['silver'::character varying, 'gold'::character varying, 'platinum'::character varying, 'diamond'::character varying])::text[])))
);


--
-- Name: racing_seasons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_seasons (
    id smallint NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    status character varying(8) NOT NULL,
    settled_at timestamp with time zone,
    badge_season_id uuid,
    CONSTRAINT racing_seasons_check CHECK ((ends_at > starts_at)),
    CONSTRAINT racing_seasons_check1 CHECK ((((status)::text = 'ENDED'::text) = (settled_at IS NOT NULL))),
    CONSTRAINT racing_seasons_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'ENDED'::character varying])::text[])))
);


--
-- Name: racing_xp; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.racing_xp (
    player_id uuid NOT NULL,
    xp integer DEFAULT 0 NOT NULL,
    races integer DEFAULT 0 NOT NULL,
    wins integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT racing_xp_races_check CHECK ((races >= 0)),
    CONSTRAINT racing_xp_wins_check CHECK ((wins >= 0)),
    CONSTRAINT racing_xp_xp_check CHECK ((xp >= 0))
);


--
-- Name: retired_design_custody; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.retired_design_custody (
    resource_kind character varying(20) NOT NULL,
    resource_id uuid NOT NULL,
    original_player_id uuid NOT NULL,
    custodian_player_id uuid NOT NULL,
    design_sha256 character(64),
    transferred_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT retired_design_custody_design_sha256_check CHECK (((design_sha256 IS NULL) OR (design_sha256 ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT retired_design_custody_resource_kind_check CHECK (((resource_kind)::text = ANY ((ARRAY['DESIGN'::character varying, 'CUSTOMIZATION'::character varying])::text[])))
);


--
-- Name: richest_title; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.richest_title (
    id smallint DEFAULT 1 NOT NULL,
    player_id uuid,
    title_text character varying(20) NOT NULL,
    color character varying(7) NOT NULL,
    color_target character varying(8) DEFAULT 'TITLE'::character varying NOT NULL,
    effect character varying(8) DEFAULT 'SHINE'::character varying NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT richest_title_color_check CHECK (((color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT richest_title_color_target_check CHECK (((color_target)::text = ANY ((ARRAY['TITLE'::character varying, 'NAME'::character varying])::text[]))),
    CONSTRAINT richest_title_effect_check CHECK (((effect)::text = ANY ((ARRAY['NONE'::character varying, 'SHINE'::character varying])::text[]))),
    CONSTRAINT richest_title_id_check CHECK ((id = 1)),
    CONSTRAINT richest_title_title_text_check CHECK (((char_length(btrim((title_text)::text)) >= 1) AND (char_length(btrim((title_text)::text)) <= 20)))
);


--
-- Name: TABLE richest_title; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.richest_title IS '보유 냥 1등 자동 칭호 (한 행). player_id 는 RichestTitleService 가 옮긴다';


--
-- Name: road_race_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.road_race_tickets (
    race_id uuid NOT NULL,
    player_id uuid NOT NULL,
    course_id character varying(32) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: road_races; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.road_races (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    race_id uuid NOT NULL,
    business_operation_id uuid NOT NULL,
    request_hash character(64) NOT NULL,
    course_id character varying(32) NOT NULL,
    vehicle_model_code character varying(40),
    finished boolean NOT NULL,
    finish_time numeric(6,3),
    checkpoint_count smallint NOT NULL,
    splits jsonb NOT NULL,
    returns smallint NOT NULL,
    off_course_time numeric(6,3) NOT NULL,
    awarded_coins bigint NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_road_race_counts CHECK ((((checkpoint_count >= 0) AND (checkpoint_count <= 64)) AND ((returns >= 0) AND (returns <= 50)))),
    CONSTRAINT ck_road_race_course CHECK (((course_id)::text ~ '^[a-z0-9_-]{1,32}$'::text)),
    CONSTRAINT ck_road_race_model CHECK (((vehicle_model_code IS NULL) OR ((vehicle_model_code)::text ~ '^[a-z0-9-]{1,40}$'::text))),
    CONSTRAINT ck_road_race_off_course CHECK (((off_course_time >= (0)::numeric) AND (off_course_time <= (600)::numeric))),
    CONSTRAINT ck_road_race_request_hash CHECK ((request_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_road_race_shape CHECK (((finished AND (finish_time > (0)::numeric) AND (finish_time <= (600)::numeric) AND (checkpoint_count > 0) AND (awarded_coins >= 0)) OR ((NOT finished) AND (finish_time IS NULL) AND (awarded_coins = 0))))
);


--
-- Name: sea_fish_catches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sea_fish_catches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    species_code character varying(32) NOT NULL,
    length_cm smallint NOT NULL,
    status character varying(12) DEFAULT 'CASTING'::character varying NOT NULL,
    cast_at timestamp with time zone DEFAULT now() NOT NULL,
    caught_at timestamp with time zone,
    sold_at timestamp with time zone,
    sold_price bigint,
    grade character varying(2),
    size_class character varying(8),
    sale_price bigint,
    zone_code character varying(24),
    access character varying(16),
    bait character varying(16),
    rule_version character varying(40),
    table_version character varying(24),
    bite_at timestamp with time zone,
    trip_id uuid,
    bait_refunded boolean DEFAULT false NOT NULL,
    challenge_hash bytea,
    hook_presses smallint,
    hook_ms integer,
    claim_delay_ms integer,
    live_bite boolean DEFAULT false NOT NULL,
    nibble_ms integer[],
    hooked_at timestamp with time zone,
    hook_delay_ms integer,
    spooked_at timestamp with time zone,
    spook_reason character varying(8),
    aquarium_space_id uuid,
    aquarium_at timestamp with time zone,
    CONSTRAINT ck_sea_fish_aquarium CHECK (((((status)::text = 'AQUARIUM'::text) AND (aquarium_space_id IS NOT NULL)) OR ((status)::text = 'SOLD'::text) OR (((status)::text <> ALL ((ARRAY['AQUARIUM'::character varying, 'SOLD'::character varying])::text[])) AND (aquarium_space_id IS NULL)))),
    CONSTRAINT ck_sea_fish_lifecycle CHECK (((((status)::text = ANY ((ARRAY['CASTING'::character varying, 'VOID'::character varying])::text[])) AND (caught_at IS NULL) AND (sold_at IS NULL) AND (sold_price IS NULL)) OR (((status)::text = ANY ((ARRAY['OWNED'::character varying, 'BUSINESS'::character varying, 'AQUARIUM'::character varying])::text[])) AND (caught_at IS NOT NULL) AND (sold_at IS NULL) AND (sold_price IS NULL)) OR (((status)::text = 'SOLD'::text) AND (caught_at IS NOT NULL) AND (sold_at IS NOT NULL) AND (sold_price IS NOT NULL)))),
    CONSTRAINT sea_fish_catches_length_cm_check CHECK ((length_cm > 0)),
    CONSTRAINT sea_fish_catches_sale_price_check CHECK (((sale_price IS NULL) OR (sale_price >= 1))),
    CONSTRAINT sea_fish_catches_sold_price_check CHECK ((sold_price > 0)),
    CONSTRAINT sea_fish_catches_spook_reason_check CHECK (((spook_reason)::text = ANY ((ARRAY['EARLY'::character varying, 'LATE'::character varying])::text[]))),
    CONSTRAINT sea_fish_catches_status_check CHECK (((status)::text = ANY ((ARRAY['CASTING'::character varying, 'OWNED'::character varying, 'SOLD'::character varying, 'VOID'::character varying, 'BUSINESS'::character varying, 'AQUARIUM'::character varying])::text[])))
);


--
-- Name: server_design_custodian; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.server_design_custodian (
    singleton boolean DEFAULT true NOT NULL,
    account_id uuid NOT NULL,
    player_id uuid NOT NULL,
    CONSTRAINT server_design_custodian_singleton_check CHECK (singleton)
);


--
-- Name: shop_items_seen; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_items_seen (
    source character varying(20) NOT NULL,
    code character varying(80) NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: site_contributions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_contributions (
    session_id uuid NOT NULL,
    site_id character varying(40) NOT NULL,
    delta integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_site_contribution_delta CHECK ((delta > 0))
);


--
-- Name: site_progress; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_progress (
    site_id character varying(40) NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    max_progress integer NOT NULL,
    stage smallint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_site_progress_range CHECK (((progress >= 0) AND (progress <= max_progress))),
    CONSTRAINT ck_site_stage CHECK (((stage >= 0) AND (stage <= 2)))
);


--
-- Name: soccer_match_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.soccer_match_results (
    match_id uuid NOT NULL,
    player_id uuid NOT NULL,
    team character varying(1) NOT NULL,
    result character varying(8) NOT NULL,
    goals integer DEFAULT 0 NOT NULL,
    tackles integer DEFAULT 0 NOT NULL,
    team_score integer DEFAULT 0 NOT NULL,
    other_score integer DEFAULT 0 NOT NULL,
    humans integer NOT NULL,
    seconds numeric(8,2),
    season_score integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT soccer_match_results_goals_check CHECK ((goals >= 0)),
    CONSTRAINT soccer_match_results_result_check CHECK (((result)::text = ANY ((ARRAY['WIN'::character varying, 'DRAW'::character varying, 'LOSS'::character varying, 'LEFT'::character varying, 'INACTIVE'::character varying])::text[]))),
    CONSTRAINT soccer_match_results_tackles_check CHECK ((tackles >= 0)),
    CONSTRAINT soccer_match_results_team_check CHECK (((team)::text = ANY ((ARRAY['B'::character varying, 'R'::character varying])::text[])))
);


--
-- Name: space_instances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.space_instances (
    id uuid NOT NULL,
    property_asset_id uuid NOT NULL,
    space_type character varying(20) DEFAULT 'HOME'::character varying NOT NULL,
    layout_version bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    home_level smallint DEFAULT 1 NOT NULL,
    wallpaper_color character varying(7),
    floor_color character varying(7),
    wallpaper_pattern character varying(40),
    floor_pattern character varying(40),
    door_style character varying(40),
    stairs_style character varying(40),
    window_style character varying(40),
    CONSTRAINT ck_space_instance_door_style CHECK (((door_style)::text ~ '^[a-z0-9_]{1,40}$'::text)),
    CONSTRAINT ck_space_instance_floor CHECK (((floor_color)::text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT ck_space_instance_floor_one CHECK (((floor_color IS NULL) OR (floor_pattern IS NULL))),
    CONSTRAINT ck_space_instance_floor_pattern CHECK (((floor_pattern)::text ~ '^[a-z0-9_]{1,40}$'::text)),
    CONSTRAINT ck_space_instance_home_level CHECK (((home_level >= 1) AND (home_level <= 5))),
    CONSTRAINT ck_space_instance_layout_version CHECK ((layout_version >= 0)),
    CONSTRAINT ck_space_instance_stairs_style CHECK (((stairs_style)::text ~ '^[a-z0-9_]{1,40}$'::text)),
    CONSTRAINT ck_space_instance_type CHECK (((space_type)::text = 'HOME'::text)),
    CONSTRAINT ck_space_instance_wallpaper CHECK (((wallpaper_color)::text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT ck_space_instance_wallpaper_one CHECK (((wallpaper_color IS NULL) OR (wallpaper_pattern IS NULL))),
    CONSTRAINT ck_space_instance_wallpaper_pattern CHECK (((wallpaper_pattern)::text ~ '^[a-z0-9_]{1,40}$'::text)),
    CONSTRAINT ck_space_instance_window_style CHECK (((window_style)::text ~ '^[a-z0-9_]{1,40}$'::text))
);


--
-- Name: space_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.space_invitations (
    id uuid NOT NULL,
    space_id uuid NOT NULL,
    code_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: space_visit_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.space_visit_grants (
    space_id uuid NOT NULL,
    player_id uuid NOT NULL,
    invitation_id uuid NOT NULL
);


--
-- Name: spring_session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spring_session (
    primary_id character(36) NOT NULL,
    session_id character(36) NOT NULL,
    creation_time bigint NOT NULL,
    last_access_time bigint NOT NULL,
    max_inactive_interval integer NOT NULL,
    expiry_time bigint NOT NULL,
    principal_name character varying(100)
);


--
-- Name: spring_session_attributes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spring_session_attributes (
    session_primary_id character(36) NOT NULL,
    attribute_name character varying(200) NOT NULL,
    attribute_bytes bytea NOT NULL
);


--
-- Name: story_discoverable_places; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.story_discoverable_places (
    place_code character varying(80) NOT NULL,
    display_name character varying(100) NOT NULL,
    center_x double precision NOT NULL,
    center_z double precision NOT NULL,
    discovery_radius double precision NOT NULL,
    CONSTRAINT ck_story_place_radius CHECK ((discovery_radius > (0)::double precision))
);


--
-- Name: survival_daily_bonus; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.survival_daily_bonus (
    player_id uuid NOT NULL,
    period_start timestamp with time zone NOT NULL,
    run_id uuid NOT NULL
);


--
-- Name: survival_run_players; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.survival_run_players (
    run_id uuid NOT NULL,
    player_id uuid NOT NULL,
    eligible boolean NOT NULL,
    active_seconds integer NOT NULL,
    boss_contributions integer NOT NULL,
    revives integer NOT NULL,
    time_coins integer NOT NULL,
    boss_coins integer NOT NULL,
    daily_bonus integer NOT NULL,
    requested_coins integer NOT NULL,
    awarded_coins integer NOT NULL
);


--
-- Name: survival_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.survival_runs (
    id uuid NOT NULL,
    mode character varying(8) NOT NULL,
    participants integer NOT NULL,
    team_key text NOT NULL,
    elapsed_seconds integer NOT NULL,
    kills integer NOT NULL,
    boss_kills integer NOT NULL,
    score integer NOT NULL,
    ranked boolean NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    CONSTRAINT survival_runs_boss_kills_check CHECK ((boss_kills >= 0)),
    CONSTRAINT survival_runs_check CHECK (((((mode)::text = 'solo'::text) AND (participants = 1)) OR (((mode)::text = 'coop'::text) AND ((participants >= 2) AND (participants <= 6))))),
    CONSTRAINT survival_runs_elapsed_seconds_check CHECK ((elapsed_seconds >= 0)),
    CONSTRAINT survival_runs_kills_check CHECK ((kills >= 0)),
    CONSTRAINT survival_runs_mode_check CHECK (((mode)::text = ANY ((ARRAY['solo'::character varying, 'coop'::character varying])::text[]))),
    CONSTRAINT survival_runs_participants_check CHECK (((participants >= 1) AND (participants <= 6))),
    CONSTRAINT survival_runs_score_check CHECK ((score >= 0))
);


--
-- Name: ticket_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ticket_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ticket_id uuid NOT NULL,
    author_player_id uuid NOT NULL,
    public boolean NOT NULL,
    body character varying(1000) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: upkeep_settlements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.upkeep_settlements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    player_id uuid NOT NULL,
    week_start date NOT NULL,
    home_amount bigint NOT NULL,
    vehicle_amount bigint NOT NULL,
    total_amount bigint NOT NULL,
    homes integer NOT NULL,
    vehicles integer NOT NULL,
    premium_apartment boolean DEFAULT false NOT NULL,
    balance_after bigint NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_upkeep_amounts CHECK (((home_amount >= 0) AND (vehicle_amount >= 0) AND (total_amount = (home_amount + vehicle_amount)) AND (total_amount > 0) AND (balance_after >= 0)))
);


--
-- Name: uploaded_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.uploaded_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    uploader_player_id uuid NOT NULL,
    purpose character varying(30) NOT NULL,
    storage_key character varying(512) NOT NULL,
    mime_type character varying(100),
    size_bytes bigint,
    checksum character(64),
    width_px integer,
    height_px integer,
    scan_status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    reject_reason character varying(80),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finalized_at timestamp with time zone,
    expires_at timestamp with time zone,
    purged_at timestamp with time zone,
    CONSTRAINT ck_uploaded_file_checksum CHECK (((checksum IS NULL) OR (checksum ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT ck_uploaded_file_clean_complete CHECK ((((scan_status)::text <> 'CLEAN'::text) OR ((mime_type IS NOT NULL) AND (size_bytes IS NOT NULL) AND (checksum IS NOT NULL)))),
    CONSTRAINT ck_uploaded_file_pixels CHECK ((((width_px IS NULL) OR (width_px > 0)) AND ((height_px IS NULL) OR (height_px > 0)))),
    CONSTRAINT ck_uploaded_file_purpose CHECK (((purpose)::text = ANY ((ARRAY['GENERATION_SOURCE'::character varying, 'GENERATION_RESULT'::character varying, 'THUMBNAIL'::character varying, 'CUSTOMIZATION_DECAL'::character varying, 'CUSTOMIZATION_PREVIEW'::character varying])::text[]))),
    CONSTRAINT ck_uploaded_file_scan_status CHECK (((scan_status)::text = ANY ((ARRAY['PENDING'::character varying, 'CLEAN'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT ck_uploaded_file_size CHECK (((size_bytes IS NULL) OR (size_bytes > 0)))
);


--
-- Name: COLUMN uploaded_files.purged_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.uploaded_files.purged_at IS '보존 기간이 지나 object storage 의 실제 파일을 지운 시각. 행과 계보는 남는다.';


--
-- Name: vehicle_body_classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_body_classes (
    code character varying(10) NOT NULL,
    display_name character varying(20) NOT NULL,
    role character varying(60) NOT NULL,
    base_physics jsonb NOT NULL,
    bonus_order jsonb NOT NULL,
    locked_stat character varying(10) NOT NULL,
    sort_order integer NOT NULL,
    CONSTRAINT ck_vehicle_body_class_code CHECK (((code)::text = ANY ((ARRAY['OPEN'::character varying, 'KEI'::character varying, 'SEDAN'::character varying, 'SUV'::character varying, 'SPORTS'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_body_class_locked CHECK (((locked_stat)::text = ANY ((ARRAY['speed'::character varying, 'accel'::character varying, 'brake'::character varying, 'steer'::character varying])::text[])))
);


--
-- Name: vehicle_customization_artifacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_customization_artifacts (
    customization_id uuid NOT NULL,
    side character varying(5) NOT NULL,
    template_version integer NOT NULL,
    customization_version bigint NOT NULL,
    raw_rgba_sha256 character(64) NOT NULL,
    file_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    body_class character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    real_model character varying(40),
    CONSTRAINT ck_customization_artifact_body_class CHECK (((body_class)::text = ANY ((ARRAY['OPEN'::character varying, 'KEI'::character varying, 'SEDAN'::character varying, 'SUV'::character varying, 'SPORTS'::character varying])::text[]))),
    CONSTRAINT ck_customization_artifact_hash CHECK ((raw_rgba_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_customization_artifact_side CHECK (((side)::text = ANY ((ARRAY['left'::character varying, 'right'::character varying])::text[]))),
    CONSTRAINT ck_customization_artifact_version CHECK (((customization_version >= 1) AND (template_version > 0)))
);


--
-- Name: vehicle_customization_decals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_customization_decals (
    customization_id uuid NOT NULL,
    decal_file_id uuid NOT NULL,
    owner_player_id uuid NOT NULL
);


--
-- Name: vehicle_customization_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_customization_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customization_id uuid,
    vehicle_asset_id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    version bigint NOT NULL,
    name character varying(40) NOT NULL,
    template_code character varying(40) NOT NULL,
    template_version integer NOT NULL,
    data_json jsonb NOT NULL,
    data_sha256 character(64) NOT NULL,
    source character varying(10) NOT NULL,
    body_class character varying(16) NOT NULL,
    grade_code character varying(16) NOT NULL,
    model_code character varying(40) NOT NULL,
    photo_job_id uuid,
    photo_candidate_id character varying(40),
    photo_style character varying(16),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_customization_snapshot_class CHECK (((body_class)::text = ANY ((ARRAY['OPEN'::character varying, 'KEI'::character varying, 'SEDAN'::character varying, 'SUV'::character varying, 'SPORTS'::character varying])::text[]))),
    CONSTRAINT ck_customization_snapshot_hash CHECK ((data_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT ck_customization_snapshot_photo CHECK (((photo_job_id IS NULL) = (photo_candidate_id IS NULL))),
    CONSTRAINT ck_customization_snapshot_version CHECK (((version >= 1) AND (template_version > 0)))
);


--
-- Name: vehicle_customizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_customizations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    owner_player_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    template_code character varying(40) NOT NULL,
    template_version integer NOT NULL,
    data_json jsonb NOT NULL,
    source character varying(10) NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    compatible_body_classes character varying(64),
    license_id uuid,
    CONSTRAINT ck_vehicle_customization_compatible CHECK (((compatible_body_classes IS NULL) OR ((compatible_body_classes)::text ~ '^((OPEN|KEI|SEDAN|SUV|SPORTS)(,(OPEN|KEI|SEDAN|SUV|SPORTS))*)?$'::text))),
    CONSTRAINT ck_vehicle_customization_data CHECK (((jsonb_typeof(data_json) = 'object'::text) AND ((data_json ->> 'vehicleAssetId'::text) = (vehicle_asset_id)::text) AND ((data_json ->> 'source'::text) = (source)::text) AND ((data_json ->> 'templateCode'::text) = (template_code)::text) AND (((data_json ->> 'templateVersion'::text))::numeric = (template_version)::numeric))),
    CONSTRAINT ck_vehicle_customization_name CHECK (((char_length(btrim((name)::text)) >= 1) AND (char_length(btrim((name)::text)) <= 40))),
    CONSTRAINT ck_vehicle_customization_source CHECK (((source)::text = ANY ((ARRAY['manual'::character varying, 'image'::character varying, 'mixed'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_customization_template CHECK ((template_version > 0)),
    CONSTRAINT ck_vehicle_customization_version CHECK ((version >= 1))
);


--
-- Name: vehicle_durability; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_durability (
    owned_asset_id uuid NOT NULL,
    durability smallint DEFAULT 100 NOT NULL,
    races_since_wear integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_vehicle_durability_races CHECK ((races_since_wear >= 0)),
    CONSTRAINT ck_vehicle_durability_range CHECK (((durability >= 0) AND (durability <= 100)))
);


--
-- Name: vehicle_grades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_grades (
    code character varying(10) NOT NULL,
    display_name character varying(20) NOT NULL,
    price bigint NOT NULL,
    bonus_budget jsonb NOT NULL,
    appearance_tier smallint NOT NULL,
    color character(7) NOT NULL,
    sort_order integer NOT NULL,
    CONSTRAINT ck_vehicle_grade_code CHECK (((code)::text = ANY ((ARRAY['COMMON'::character varying, 'PREMIUM'::character varying, 'RARE'::character varying, 'ELITE'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_grade_color CHECK ((color ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT ck_vehicle_grade_price CHECK ((price > 0)),
    CONSTRAINT ck_vehicle_grade_tier CHECK (((appearance_tier >= 1) AND (appearance_tier <= 4)))
);


--
-- Name: vehicle_image_job_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_image_job_results (
    job_id uuid NOT NULL,
    candidates_json jsonb NOT NULL,
    analysis_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_vehicle_image_job_result_analysis CHECK ((jsonb_typeof(analysis_json) = 'object'::text)),
    CONSTRAINT ck_vehicle_image_job_result_candidates CHECK (((jsonb_typeof(candidates_json) = 'array'::text) AND ((jsonb_array_length(candidates_json) >= 1) AND (jsonb_array_length(candidates_json) <= 5))))
);


--
-- Name: vehicle_image_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_image_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    requester_player_id uuid NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    source_file_id uuid NOT NULL,
    template_code character varying(40) NOT NULL,
    template_version integer NOT NULL,
    status character varying(30) DEFAULT 'QUEUED'::character varying NOT NULL,
    progress_percent smallint DEFAULT 0 NOT NULL,
    attempt integer DEFAULT 1 NOT NULL,
    retryable boolean DEFAULT false NOT NULL,
    error_code character varying(60),
    error_message character varying(500),
    error_reason character varying(60),
    leased_by character varying(80),
    lease_token_hash character(64),
    lease_expires_at timestamp with time zone,
    heartbeat_at timestamp with time zone,
    cancel_requested_at timestamp with time zone,
    request_operation_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    queued_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    rights_confirmed_at timestamp with time zone,
    source_metadata_stripped boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_vehicle_image_job_attempt CHECK (((attempt >= 1) AND (attempt <= 3))),
    CONSTRAINT ck_vehicle_image_job_error CHECK ((((status)::text <> ALL ((ARRAY['FAILED'::character varying, 'TIMEOUT'::character varying])::text[])) OR (error_code IS NOT NULL))),
    CONSTRAINT ck_vehicle_image_job_lease_complete CHECK ((((leased_by IS NULL) AND (lease_token_hash IS NULL) AND (lease_expires_at IS NULL)) OR ((leased_by IS NOT NULL) AND (lease_token_hash IS NOT NULL) AND (lease_expires_at IS NOT NULL)))),
    CONSTRAINT ck_vehicle_image_job_lease_hash CHECK (((lease_token_hash IS NULL) OR (lease_token_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT ck_vehicle_image_job_lease_state CHECK (((lease_token_hash IS NULL) OR ((status)::text = ANY ((ARRAY['ANALYZING'::character varying, 'REMOVING_BACKGROUND'::character varying, 'EXTRACTING_STYLE'::character varying, 'GENERATING'::character varying])::text[])))),
    CONSTRAINT ck_vehicle_image_job_progress CHECK (((progress_percent >= 0) AND (progress_percent <= 100))),
    CONSTRAINT ck_vehicle_image_job_status CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'ANALYZING'::character varying, 'REMOVING_BACKGROUND'::character varying, 'EXTRACTING_STYLE'::character varying, 'GENERATING'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying, 'TIMEOUT'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_image_job_template CHECK ((template_version > 0)),
    CONSTRAINT ck_vehicle_image_job_terminal_finished CHECK ((((status)::text <> ALL ((ARRAY['COMPLETED'::character varying, 'FAILED'::character varying, 'TIMEOUT'::character varying, 'CANCELLED'::character varying])::text[])) OR (finished_at IS NOT NULL)))
);


--
-- Name: TABLE vehicle_image_jobs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.vehicle_image_jobs IS '읽기 전용 (8번 4단계). 사진 분석은 generation_jobs(PHOTO_STYLE_ANALYSIS) + photo_analysis_jobs.';


--
-- Name: vehicle_input_corrections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_input_corrections (
    id uuid NOT NULL,
    player_id uuid NOT NULL,
    source_file_id uuid NOT NULL,
    output_file_id uuid,
    status character varying(16) NOT NULL,
    worker_id character varying(100),
    lease_token uuid,
    request_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deadline timestamp with time zone NOT NULL,
    error_code character varying(60),
    version character varying(60) DEFAULT 'game-input-sdxl-canny-v1'::character varying NOT NULL,
    CONSTRAINT vehicle_input_corrections_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'RUNNING'::character varying, 'SUCCEEDED'::character varying, 'FAILED'::character varying, 'CANCELLED'::character varying, 'TIMEOUT'::character varying])::text[])))
);


--
-- Name: vehicle_input_workers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_input_workers (
    worker_id character varying(100) NOT NULL,
    version character varying(60) NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: vehicle_instances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_instances (
    owned_asset_id uuid NOT NULL,
    vehicle_template_id uuid NOT NULL,
    appearance_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    appearance_revision bigint DEFAULT 0 NOT NULL,
    appearance_capability_json jsonb DEFAULT '{"primaryPaint": "unsupported", "schemaVersion": 1}'::jsonb NOT NULL,
    parked_property_asset_id uuid,
    row_version bigint DEFAULT 0 NOT NULL,
    appearance_kind character varying(20) DEFAULT 'GLB'::character varying NOT NULL,
    active_customization_id uuid,
    procedural_creator_player_id uuid,
    model_code character varying(40),
    CONSTRAINT ck_vehicle_instance_active_customization CHECK (((active_customization_id IS NULL) OR ((appearance_kind)::text = 'PROCEDURAL'::text))),
    CONSTRAINT ck_vehicle_instance_appearance_kind CHECK (((appearance_kind)::text = ANY ((ARRAY['GLB'::character varying, 'PROCEDURAL'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_instance_appearance_revision CHECK ((appearance_revision >= 0)),
    CONSTRAINT ck_vehicle_instance_procedural_creator CHECK (((procedural_creator_player_id IS NULL) OR ((appearance_kind)::text = 'PROCEDURAL'::text))),
    CONSTRAINT ck_vehicle_instance_row_version CHECK ((row_version >= 0))
);


--
-- Name: COLUMN vehicle_instances.parked_property_asset_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_instances.parked_property_asset_id IS '쓰지 않음 (V20261026 차고 · 주차 제도 폐지). 늘 NULL';


--
-- Name: vehicle_listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_listings (
    id uuid NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    price bigint NOT NULL,
    listing_version bigint DEFAULT 1 NOT NULL,
    status character varying(20) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sold_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    CONSTRAINT ck_vehicle_listing_status_time CHECK (((((status)::text = 'ACTIVE'::text) AND (sold_at IS NULL) AND (cancelled_at IS NULL)) OR (((status)::text = 'SOLD'::text) AND (sold_at IS NOT NULL) AND (cancelled_at IS NULL)) OR (((status)::text = 'CANCELLED'::text) AND (cancelled_at IS NOT NULL) AND (sold_at IS NULL)))),
    CONSTRAINT vehicle_listings_listing_version_check CHECK ((listing_version > 0)),
    CONSTRAINT vehicle_listings_price_check CHECK (((price >= 1) AND (price <= 1000000000))),
    CONSTRAINT vehicle_listings_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'SOLD'::character varying, 'CANCELLED'::character varying])::text[])))
);


--
-- Name: vehicle_models; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_models (
    model_code character varying(40) NOT NULL,
    body_class character varying(10) NOT NULL,
    grade_code character varying(10) NOT NULL,
    display_name character varying(40) NOT NULL,
    tuning_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    appearance_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    starter boolean DEFAULT false NOT NULL,
    status character varying(10) DEFAULT 'ACTIVE'::character varying NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_vehicle_model_code CHECK (((model_code)::text ~ '^[a-z0-9-]{3,40}$'::text)),
    CONSTRAINT ck_vehicle_model_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'HIDDEN'::character varying, 'RETIRED'::character varying])::text[])))
);


--
-- Name: vehicle_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_item_id uuid NOT NULL,
    code character varying(60) NOT NULL,
    version integer NOT NULL,
    physics_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    attachment_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    limit_config_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(20) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_vehicle_template_status CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'ACTIVE'::character varying, 'RETIRED'::character varying])::text[]))),
    CONSTRAINT ck_vehicle_template_version CHECK ((version > 0))
);


--
-- Name: vehicle_trades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_trades (
    id uuid NOT NULL,
    listing_id uuid NOT NULL,
    vehicle_asset_id uuid NOT NULL,
    buyer_player_id uuid NOT NULL,
    seller_player_id uuid NOT NULL,
    listing_version bigint NOT NULL,
    price bigint NOT NULL,
    seller_earnings bigint NOT NULL,
    platform_fee bigint NOT NULL,
    fee_bps integer NOT NULL,
    business_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    purchased_vehicle_asset_id uuid,
    CONSTRAINT ck_vehicle_copy_distinct CHECK (((purchased_vehicle_asset_id IS NULL) OR (purchased_vehicle_asset_id <> vehicle_asset_id))),
    CONSTRAINT vehicle_trades_check CHECK ((price = (seller_earnings + platform_fee))),
    CONSTRAINT vehicle_trades_check1 CHECK ((buyer_player_id <> seller_player_id)),
    CONSTRAINT vehicle_trades_fee_bps_check CHECK (((fee_bps >= 0) AND (fee_bps <= 10000))),
    CONSTRAINT vehicle_trades_platform_fee_check CHECK ((platform_fee >= 0)),
    CONSTRAINT vehicle_trades_price_check CHECK ((price > 0)),
    CONSTRAINT vehicle_trades_seller_earnings_check CHECK ((seller_earnings >= 0))
);


--
-- Name: vehicle_wear_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_wear_events (
    player_id uuid NOT NULL,
    race_key character varying(120) NOT NULL,
    owned_asset_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: vehicle_worker_capabilities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_worker_capabilities (
    worker_id character varying(100) NOT NULL,
    protocol_version integer NOT NULL,
    worker_version character varying(80) NOT NULL,
    ready_modes jsonb DEFAULT '[]'::jsonb NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_vehicle_worker_modes_array CHECK ((jsonb_typeof(ready_modes) = 'array'::text))
);


--
-- Name: worker_heartbeats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.worker_heartbeats (
    worker_id character varying(80) NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    last_action character varying(20) NOT NULL,
    current_job_id uuid,
    CONSTRAINT ck_worker_heartbeat_action CHECK (((last_action)::text = ANY ((ARRAY['CLAIM'::character varying, 'IDLE'::character varying, 'HEARTBEAT'::character varying, 'COMPLETE'::character varying, 'FAIL'::character varying])::text[])))
);


--
-- Name: TABLE worker_heartbeats; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.worker_heartbeats IS 'AI Worker 마지막 활동 시각. 생존 판정(health aiWorker)용 관측 데이터.';


--
-- Name: COLUMN worker_heartbeats.last_action; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.worker_heartbeats.last_action IS 'CLAIM=작업을 집음, IDLE=집을 작업이 없었음, HEARTBEAT/COMPLETE/FAIL=작업 보고';


--
-- Name: COLUMN worker_heartbeats.current_job_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.worker_heartbeats.current_job_id IS '마지막으로 다룬 작업. IDLE 이면 NULL.';


--
-- Name: world_spot_reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.world_spot_reservations (
    spot_id character varying(80) NOT NULL,
    player_id uuid NOT NULL,
    activity character varying(40) NOT NULL,
    lease_until timestamp with time zone NOT NULL,
    correlation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: worlds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.worlds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    content_version_id uuid NOT NULL,
    code character varying(40) NOT NULL,
    name character varying(80) NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_world_status CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'ACTIVE'::character varying, 'RETIRED'::character varying])::text[])))
);


--
-- Name: agent_action_runs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_action_runs ALTER COLUMN id SET DEFAULT nextval('public.agent_action_runs_id_seq'::regclass);


--
-- Name: agent_ai_calls id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_calls ALTER COLUMN id SET DEFAULT nextval('public.agent_ai_calls_id_seq'::regclass);


--
-- Name: agent_chat_feedback id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_feedback ALTER COLUMN id SET DEFAULT nextval('public.agent_chat_feedback_id_seq'::regclass);


--
-- Name: agent_decision_explanations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decision_explanations ALTER COLUMN id SET DEFAULT nextval('public.agent_decision_explanations_id_seq'::regclass);


--
-- Name: agent_decisions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decisions ALTER COLUMN id SET DEFAULT nextval('public.agent_decisions_id_seq'::regclass);


--
-- Name: agent_eval_snapshots id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_eval_snapshots ALTER COLUMN id SET DEFAULT nextval('public.agent_eval_snapshots_id_seq'::regclass);


--
-- Name: agent_game_skill_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_game_skill_history ALTER COLUMN id SET DEFAULT nextval('public.agent_game_skill_history_id_seq'::regclass);


--
-- Name: agent_goal_failures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goal_failures ALTER COLUMN id SET DEFAULT nextval('public.agent_goal_failures_id_seq'::regclass);


--
-- Name: agent_heartbeats id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_heartbeats ALTER COLUMN id SET DEFAULT nextval('public.agent_heartbeats_id_seq'::regclass);


--
-- Name: agent_interactions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_interactions ALTER COLUMN id SET DEFAULT nextval('public.agent_interactions_id_seq'::regclass);


--
-- Name: agent_journal id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_journal ALTER COLUMN id SET DEFAULT nextval('public.agent_journal_id_seq'::regclass);


--
-- Name: agent_memories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories ALTER COLUMN id SET DEFAULT nextval('public.agent_memories_id_seq'::regclass);


--
-- Name: agent_population_runs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_population_runs ALTER COLUMN id SET DEFAULT nextval('public.agent_population_runs_id_seq'::regclass);


--
-- Name: agent_story_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_events ALTER COLUMN id SET DEFAULT nextval('public.agent_story_events_id_seq'::regclass);


--
-- Name: agent_utterance_usage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_usage ALTER COLUMN id SET DEFAULT nextval('public.agent_utterance_usage_id_seq'::regclass);


--
-- Name: boat_aquarium_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boat_aquarium_events ALTER COLUMN id SET DEFAULT nextval('public.boat_aquarium_events_id_seq'::regclass);


--
-- Name: fishing_pace_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_pace_events ALTER COLUMN id SET DEFAULT nextval('public.fishing_pace_events_id_seq'::regclass);


--
-- Name: game_notices id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_notices ALTER COLUMN id SET DEFAULT nextval('public.game_notices_id_seq'::regclass);


--
-- Name: npc_journal id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_journal ALTER COLUMN id SET DEFAULT nextval('public.npc_journal_id_seq'::regclass);


--
-- Name: position_samples id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_samples ALTER COLUMN id SET DEFAULT nextval('public.position_samples_id_seq'::regclass);


--
-- Data for Name: account_withdrawals; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.account_withdrawals (account_id, player_id, withdrawn_at) FROM stdin;
\.


--
-- Data for Name: accounts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.accounts (id, role, status, created_at, updated_at, email, password_reset_hash, password_reset_expires_at, account_type) FROM stdin;
\.


--
-- Data for Name: activity_spots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.activity_spots (id, place, activity, x, z, face_x, face_z, min_distance, enabled) FROM stdin;
fish_2_0	water	fishing	-62.50	15.50	-71.44	19.97	2.00	t
fish_2_1	water	fishing	-63.62	13.27	-72.56	17.73	2.00	t
fish_2_2	water	fishing	-61.38	17.73	-70.32	22.20	2.00	t
fish_3_0	water	fishing	-50.50	19.50	-50.50	29.50	2.00	t
fish_3_1	water	fishing	-53.00	19.50	-53.00	29.50	2.00	t
fish_3_2	water	fishing	-48.00	19.50	-48.00	29.50	2.00	t
fish_4_0	water	fishing	44.50	21.50	48.97	30.44	2.00	t
fish_4_1	water	fishing	42.27	22.62	46.73	31.56	2.00	t
fish_4_2	water	fishing	46.73	20.38	51.20	29.32	2.00	t
fish_5_0	water	fishing	-38.50	22.50	-38.50	32.50	2.00	t
fish_5_1	water	fishing	-41.00	22.50	-41.00	32.50	2.00	t
fish_5_2	water	fishing	-36.00	22.50	-36.00	32.50	2.00	t
fish_6_0	water	fishing	56.50	22.50	56.50	32.50	2.00	t
fish_6_1	water	fishing	54.00	22.50	54.00	32.50	2.00	t
fish_6_2	water	fishing	59.00	22.50	59.00	32.50	2.00	t
fish_7_0	water	fishing	-109.50	24.50	-100.56	20.03	2.00	t
fish_7_1	water	fishing	-108.38	26.73	-99.44	22.27	2.00	t
fish_7_2	water	fishing	-110.62	22.27	-101.68	17.80	2.00	t
fish_8_0	water	fishing	-27.50	29.50	-31.97	38.44	2.00	t
fish_8_1	water	fishing	-29.73	28.38	-34.20	37.32	2.00	t
fish_8_2	water	fishing	-25.27	30.62	-29.73	39.56	2.00	t
fish_9_0	water	fishing	34.50	29.50	43.44	33.97	2.00	t
fish_9_1	water	fishing	33.38	31.73	42.32	36.20	2.00	t
fish_9_2	water	fishing	35.62	27.27	44.56	31.73	2.00	t
fish_10_0	water	fishing	-99.50	31.50	-95.03	22.56	2.00	t
fish_10_1	water	fishing	-97.27	32.62	-92.80	23.68	2.00	t
fish_10_2	water	fishing	-101.73	30.38	-97.27	21.44	2.00	t
fish_11_0	water	fishing	-18.50	38.50	-27.44	42.97	2.00	t
fish_11_1	water	fishing	-19.62	36.27	-28.56	40.73	2.00	t
fish_11_2	water	fishing	-17.38	40.73	-26.32	45.20	2.00	t
fish_12_0	water	fishing	25.50	38.50	34.44	42.97	2.00	t
fish_12_1	water	fishing	24.38	40.73	33.32	45.20	2.00	t
fish_12_2	water	fishing	26.62	36.27	35.56	40.73	2.00	t
fish_13_0	water	fishing	-90.50	40.50	-86.03	31.56	2.00	t
fish_13_1	water	fishing	-88.27	41.62	-83.80	32.68	2.00	t
fish_13_2	water	fishing	-92.73	39.38	-88.27	30.44	2.00	t
fish_14_0	water	fishing	17.50	47.50	26.44	51.97	2.00	t
fish_14_1	water	fishing	16.38	49.73	25.32	54.20	2.00	t
fish_14_2	water	fishing	18.62	45.27	27.56	49.73	2.00	t
fish_15_0	water	fishing	-11.50	48.50	-11.50	58.50	2.00	t
fish_15_1	water	fishing	-14.00	48.50	-14.00	58.50	2.00	t
fish_15_2	water	fishing	-9.00	48.50	-9.00	58.50	2.00	t
fish_16_0	water	fishing	5.50	49.50	9.97	58.44	2.00	t
fish_16_1	water	fishing	3.27	50.62	7.73	59.56	2.00	t
fish_16_2	water	fishing	7.73	48.38	12.20	57.32	2.00	t
fish_17_0	water	fishing	-67.50	50.50	-57.50	50.50	2.00	t
fish_17_1	water	fishing	-67.50	53.00	-57.50	53.00	2.00	t
fish_17_2	water	fishing	-67.50	48.00	-57.50	48.00	2.00	t
fish_18_0	water	fishing	-41.50	59.50	-32.56	55.03	2.00	t
fish_18_1	water	fishing	-40.38	61.73	-31.44	57.27	2.00	t
fish_18_2	water	fishing	-42.62	57.27	-33.68	52.80	2.00	t
fish_19_0	water	fishing	49.50	62.50	49.50	52.50	2.00	t
fish_19_1	water	fishing	52.00	62.50	52.00	52.50	2.00	t
fish_19_2	water	fishing	47.00	62.50	47.00	52.50	2.00	t
fish_20_0	water	fishing	-31.50	67.50	-27.03	58.56	2.00	t
fish_20_1	water	fishing	-29.27	68.62	-24.80	59.68	2.00	t
fish_20_2	water	fishing	-33.73	66.38	-29.27	57.44	2.00	t
fish_21_0	water	fishing	60.50	68.50	60.50	58.50	2.00	t
fish_21_1	water	fishing	63.00	68.50	63.00	58.50	2.00	t
fish_21_2	water	fishing	58.00	68.50	58.00	58.50	2.00	t
fish_22_0	water	fishing	40.50	71.50	36.03	62.56	2.00	t
fish_22_1	water	fishing	42.73	70.38	38.27	61.44	2.00	t
fish_22_2	water	fishing	38.27	72.62	33.80	63.68	2.00	t
fish_23_0	water	fishing	71.50	73.50	75.97	64.56	2.00	t
fish_23_1	water	fishing	73.73	74.62	78.20	65.68	2.00	t
fish_23_2	water	fishing	69.27	72.38	73.73	63.44	2.00	t
fish_24_0	water	fishing	-28.50	79.50	-19.56	75.03	2.00	t
fish_24_1	water	fishing	-27.38	81.73	-18.44	77.27	2.00	t
fish_24_2	water	fishing	-29.62	77.27	-20.68	72.80	2.00	t
fish_25_0	water	fishing	32.50	80.50	32.50	70.50	2.00	t
fish_25_1	water	fishing	35.00	80.50	35.00	70.50	2.00	t
fish_25_2	water	fishing	30.00	80.50	30.00	70.50	2.00	t
fish_26_0	water	fishing	-19.50	87.50	-19.50	77.50	2.00	t
fish_26_1	water	fishing	-17.00	87.50	-17.00	77.50	2.00	t
fish_26_2	water	fishing	-22.00	87.50	-22.00	77.50	2.00	t
fish_27_0	water	fishing	18.50	88.50	18.50	78.50	2.00	t
fish_27_1	water	fishing	21.00	88.50	21.00	78.50	2.00	t
fish_27_2	water	fishing	16.00	88.50	16.00	78.50	2.00	t
fish_28_0	water	fishing	-7.50	91.50	-7.50	81.50	2.00	t
fish_28_1	water	fishing	-5.00	91.50	-5.00	81.50	2.00	t
fish_28_2	water	fishing	-10.00	91.50	-10.00	81.50	2.00	t
fish_29_0	water	fishing	4.50	91.50	4.50	81.50	2.00	t
fish_29_1	water	fishing	7.00	91.50	7.00	81.50	2.00	t
fish_29_2	water	fishing	2.00	91.50	2.00	81.50	2.00	t
look_gyeongbok_0	gyeongbok	explore	-1.51	-19.01	1.00	-35.00	1.50	t
look_gyeongbok_1	gyeongbok	explore	-0.32	-18.14	1.00	-35.00	1.50	t
look_gyeongbok_2	gyeongbok	explore	1.16	-18.09	1.00	-35.00	1.50	t
look_gyeongbok_3	gyeongbok	explore	2.40	-18.88	1.00	-35.00	1.50	t
look_namsan_cafe_0	namsan_cafe	explore	1.40	49.85	4.00	43.50	1.50	t
look_namsan_cafe_1	namsan_cafe	explore	2.53	50.80	4.00	43.50	1.50	t
look_namsan_cafe_2	namsan_cafe	explore	4.00	50.95	4.00	43.50	1.50	t
look_namsan_cafe_3	namsan_cafe	explore	5.29	50.24	4.00	43.50	1.50	t
game_namsan_cafe_0	namsan_cafe	minigame	1.31	48.28	4.00	43.50	1.50	t
game_namsan_cafe_1	namsan_cafe	minigame	5.69	48.72	4.00	43.50	1.50	t
look_gyeongdong_0	gyeongdong	explore	45.03	-32.52	59.00	-30.00	1.50	t
look_gyeongdong_1	gyeongdong	explore	44.14	-31.33	59.00	-30.00	1.50	t
look_gyeongdong_2	gyeongdong	explore	44.08	-29.86	59.00	-30.00	1.50	t
look_gyeongdong_3	gyeongdong	explore	44.87	-28.61	59.00	-30.00	1.50	t
look_itaewon_0	itaewon	explore	27.67	34.86	22.50	23.00	1.50	t
look_itaewon_1	itaewon	explore	29.15	34.91	22.50	23.00	1.50	t
look_itaewon_2	itaewon	explore	30.40	34.12	22.50	23.00	1.50	t
look_itaewon_3	itaewon	explore	30.99	32.77	22.50	23.00	1.50	t
game_itaewon_0	itaewon	minigame	26.64	33.67	22.50	23.00	1.50	t
game_itaewon_1	itaewon	minigame	30.36	31.33	22.50	23.00	1.50	t
look_karaoke_0	karaoke	explore	-41.83	21.41	-37.50	14.00	1.50	t
look_karaoke_1	karaoke	explore	-40.91	22.57	-37.50	14.00	1.50	t
look_karaoke_2	karaoke	explore	-39.50	23.00	-37.50	14.00	1.50	t
look_karaoke_3	karaoke	explore	-38.09	22.56	-37.50	14.00	1.50	t
game_karaoke_0	karaoke	minigame	-41.60	19.85	-37.50	14.00	1.50	t
game_karaoke_1	karaoke	minigame	-37.40	21.15	-37.50	14.00	1.50	t
look_clawshop_0	clawshop	explore	-28.56	19.00	-31.50	14.00	1.50	t
look_clawshop_1	clawshop	explore	-27.14	18.60	-31.50	14.00	1.50	t
look_clawshop_2	clawshop	explore	-26.19	17.46	-31.50	14.00	1.50	t
look_clawshop_3	clawshop	explore	-26.05	15.99	-31.50	14.00	1.50	t
game_clawshop_0	clawshop	minigame	-29.91	18.19	-31.50	14.00	1.50	t
game_clawshop_1	clawshop	minigame	-27.09	14.81	-31.50	14.00	1.50	t
look_hongdaePark_0	hongdaePark	explore	-47.70	19.68	-44.50	13.00	1.50	t
look_hongdaePark_1	hongdaePark	explore	-46.65	20.72	-44.50	13.00	1.50	t
look_hongdaePark_2	hongdaePark	explore	-45.20	20.98	-44.50	13.00	1.50	t
look_hongdaePark_3	hongdaePark	explore	-43.85	20.38	-44.50	13.00	1.50	t
look_license_0	license	explore	51.44	-111.08	54.00	-120.00	1.50	t
look_license_1	license	explore	52.60	-110.17	54.00	-120.00	1.50	t
look_license_2	license	explore	54.08	-110.07	54.00	-120.00	1.50	t
look_license_3	license	explore	55.35	-110.82	54.00	-120.00	1.50	t
look_worldcup_0	worldcup	explore	-43.69	-27.30	-47.00	-40.00	1.50	t
look_worldcup_1	worldcup	explore	-42.24	-27.01	-47.00	-40.00	1.50	t
look_worldcup_2	worldcup	explore	-40.88	-27.60	-47.00	-40.00	1.50	t
look_worldcup_3	worldcup	explore	-40.09	-28.84	-47.00	-40.00	1.50	t
look_mokdong_0	mokdong	explore	-86.27	68.88	-88.50	62.00	1.50	t
look_mokdong_1	mokdong	explore	-84.79	68.90	-88.50	62.00	1.50	t
look_mokdong_2	mokdong	explore	-83.56	68.08	-88.50	62.00	1.50	t
look_mokdong_3	mokdong	explore	-83.01	66.71	-88.50	62.00	1.50	t
look_gasan_0	gasan	explore	-81.46	118.05	-79.50	112.50	1.50	t
look_gasan_1	gasan	explore	-80.24	118.89	-79.50	112.50	1.50	t
look_gasan_2	gasan	explore	-78.76	118.89	-79.50	112.50	1.50	t
look_gasan_3	gasan	explore	-77.54	118.05	-79.50	112.50	1.50	t
game_gasan_0	gasan	minigame	-81.70	116.50	-79.50	112.50	1.50	t
game_gasan_1	gasan	minigame	-77.30	116.50	-79.50	112.50	1.50	t
look_assembly_0	assembly	explore	-45.78	65.90	-51.50	61.50	1.50	t
look_assembly_1	assembly	explore	-44.56	65.07	-51.50	61.50	1.50	t
look_assembly_2	assembly	explore	-44.01	63.70	-51.50	61.50	1.50	t
look_assembly_3	assembly	explore	-44.33	62.26	-51.50	61.50	1.50	t
look_b63_0	b63	explore	-30.10	68.78	-34.50	74.50	1.50	t
look_b63_1	b63	explore	-30.93	67.56	-34.50	74.50	1.50	t
look_b63_2	b63	explore	-32.30	67.01	-34.50	74.50	1.50	t
look_b63_3	b63	explore	-33.74	67.33	-34.50	74.50	1.50	t
game_b63_0	b63	minigame	-30.46	70.32	-34.50	74.50	1.50	t
game_b63_1	b63	minigame	-34.54	68.68	-34.50	74.50	1.50	t
look_noryangjin_0	noryangjin	explore	-39.27	97.26	-38.00	91.00	1.50	t
look_noryangjin_1	noryangjin	explore	-37.97	97.96	-38.00	91.00	1.50	t
look_noryangjin_2	noryangjin	explore	-36.50	97.79	-38.00	91.00	1.50	t
look_noryangjin_3	noryangjin	explore	-35.38	96.83	-38.00	91.00	1.50	t
look_artscenter_0	artscenter	explore	38.59	114.13	36.00	121.00	1.50	t
look_artscenter_1	artscenter	explore	37.45	113.19	36.00	121.00	1.50	t
look_artscenter_2	artscenter	explore	35.98	113.05	36.00	121.00	1.50	t
look_artscenter_3	artscenter	explore	34.69	113.78	36.00	121.00	1.50	t
game_artscenter_0	artscenter	minigame	38.69	115.70	36.00	121.00	1.50	t
game_artscenter_1	artscenter	minigame	34.31	115.30	36.00	121.00	1.50	t
look_coex_0	coex	explore	61.95	89.54	70.00	91.50	1.50	t
look_coex_1	coex	explore	61.11	90.76	70.00	91.50	1.50	t
look_coex_2	coex	explore	61.11	92.24	70.00	91.50	1.50	t
look_coex_3	coex	explore	61.95	93.46	70.00	91.50	1.50	t
look_bongeunsa_0	bongeunsa	explore	62.13	75.41	69.00	78.00	1.50	t
look_bongeunsa_1	bongeunsa	explore	61.19	76.55	69.00	78.00	1.50	t
look_bongeunsa_2	bongeunsa	explore	61.05	78.02	69.00	78.00	1.50	t
look_bongeunsa_3	bongeunsa	explore	61.78	79.31	69.00	78.00	1.50	t
look_gangnamstn_0	gangnamstn	explore	44.54	102.05	46.50	97.50	1.50	t
look_gangnamstn_1	gangnamstn	explore	45.76	102.89	46.50	97.50	1.50	t
look_gangnamstn_2	gangnamstn	explore	47.24	102.89	46.50	97.50	1.50	t
look_gangnamstn_3	gangnamstn	explore	48.46	102.05	46.50	97.50	1.50	t
game_gangnamstn_0	gangnamstn	minigame	44.30	100.50	46.50	97.50	1.50	t
game_gangnamstn_1	gangnamstn	minigame	48.70	100.50	46.50	97.50	1.50	t
look_clinic_0	clinic	explore	47.36	91.80	50.00	86.50	1.50	t
look_clinic_1	clinic	explore	48.47	92.78	50.00	86.50	1.50	t
look_clinic_2	clinic	explore	49.94	92.96	50.00	86.50	1.50	t
look_clinic_3	clinic	explore	51.25	92.28	50.00	86.50	1.50	t
look_furniture_0	furniture	explore	40.36	91.80	43.00	86.50	1.50	t
look_furniture_1	furniture	explore	41.47	92.78	43.00	86.50	1.50	t
look_furniture_2	furniture	explore	42.94	92.96	43.00	86.50	1.50	t
look_furniture_3	furniture	explore	44.25	92.28	43.00	86.50	1.50	t
look_homedecor_0	homedecor	explore	36.36	97.00	32.00	90.50	1.50	t
look_homedecor_1	homedecor	explore	37.79	96.64	32.00	90.50	1.50	t
look_homedecor_2	homedecor	explore	38.78	95.53	32.00	90.50	1.50	t
look_homedecor_3	homedecor	explore	38.96	94.07	32.00	90.50	1.50	t
look_sebitseom_0	sebitseom	explore	10.98	91.48	11.00	83.50	1.50	t
look_sebitseom_1	sebitseom	explore	12.36	92.00	11.00	83.50	1.50	t
look_sebitseom_2	sebitseom	explore	13.80	91.64	11.00	83.50	1.50	t
look_sebitseom_3	sebitseom	explore	14.78	90.53	11.00	83.50	1.50	t
look_cafe_garden_0	cafe_garden	explore	-128.27	48.26	-127.50	37.50	1.50	t
look_cafe_garden_1	cafe_garden	explore	-126.97	48.96	-127.50	37.50	1.50	t
look_cafe_garden_2	cafe_garden	explore	-125.50	48.79	-127.50	37.50	1.50	t
look_cafe_garden_3	cafe_garden	explore	-124.38	47.83	-127.50	37.50	1.50	t
market_noryangjin_0	noryangjin	market	-35.50	97.00	-38.00	91.00	1.50	t
market_noryangjin_1	noryangjin	market	-39.50	97.00	-38.00	91.00	1.50	t
market_noryangjin_2	noryangjin	market	-34.00	98.50	-38.00	91.00	1.50	t
market_noryangjin_3	noryangjin	market	-41.00	98.50	-38.00	91.00	1.50	t
casino_slot_1	shop:casino	casino_slot	-15.60	-6.58	-17.20	-6.58	0.80	t
casino_slot_2	shop:casino	casino_slot	-15.60	-8.50	-17.20	-8.50	0.80	t
casino_slot_3	shop:casino	casino_slot	-15.60	-10.42	-17.20	-10.42	0.80	t
casino_idle_1	shop:casino	casino_idle	-3.00	12.00	0.00	0.00	1.20	t
casino_idle_2	shop:casino	casino_idle	3.00	12.00	0.00	0.00	1.20	t
casino_idle_3	shop:casino	casino_idle	0.00	9.00	0.00	0.00	1.20	t
casino_idle_4	shop:casino	casino_idle	-3.00	3.00	-15.60	-8.50	1.20	t
furniture_counter_1	shop:furniture	shop_counter	0.00	-1.15	0.00	-3.00	0.80	t
furniture_browse_1	shop:furniture	shop_browse	-2.30	-1.20	-4.60	-1.20	0.80	t
furniture_browse_2	shop:furniture	shop_browse	-2.30	0.60	-4.60	0.60	0.80	t
furniture_browse_3	shop:furniture	shop_browse	2.30	-1.20	4.60	-1.20	0.80	t
furniture_browse_4	shop:furniture	shop_browse	2.30	0.60	4.60	0.60	0.80	t
furniture_browse_5	shop:furniture	shop_browse	-0.60	0.30	-0.60	-1.50	0.80	t
furniture_browse_6	shop:furniture	shop_browse	0.60	0.30	0.60	-1.50	0.80	t
fish_0_0	water	sea_fishing	-97.50	-13.50	-97.50	-23.50	2.00	t
fish_0_1	water	sea_fishing	-95.00	-13.50	-95.00	-23.50	2.00	t
fish_0_2	water	sea_fishing	-100.00	-13.50	-100.00	-23.50	2.00	t
fish_1_0	water	sea_fishing	-120.50	6.50	-120.50	-3.50	2.00	t
fish_1_1	water	sea_fishing	-118.00	6.50	-118.00	-3.50	2.00	t
fish_1_2	water	sea_fishing	-123.00	6.50	-123.00	-3.50	2.00	t
\.


--
-- Data for Name: admin_actions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.admin_actions (id, admin_player_id, action, target_type, target_id, reason, payload, business_operation_id, request_ip, created_at, request_id) FROM stdin;
\.


--
-- Data for Name: admin_preferences; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.admin_preferences (admin_player_id, prefs, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_action_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_action_runs (id, player_id, action_key, activity, source, status, attempts, failure_code, dedupe_key, detail, coins, replays, selected_at, started_at, finished_at, updated_at, correlation_id, decision_id, world_state_version, failure_class, failure_version, recovery, server_proof, world_proof, evidence_level, recovered_from, fencing_token) FROM stdin;
\.


--
-- Data for Name: agent_ai_calls; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_ai_calls (id, player_id, purpose, ok, latency_ms, failure, created_at, priority, cached, skipped, prompt_chars) FROM stdin;
\.


--
-- Data for Name: agent_ai_prod_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_ai_prod_runs (run_id, player_id, activity, decision_id, claimed_at, expires_at, stage, attempts, allowed) FROM stdin;
\.


--
-- Data for Name: agent_cards; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_cards (login_id, nickname, card, enabled, created_at, updated_at) FROM stdin;
daesan01	돼산	{"look": {"hair": "#3b2416", "skin": "#f6cba6", "pants": "#4a6fa5", "shirt": "#ff9f43"}, "risk": 90, "spot": {"x": 6, "z": 4}, "talk": 80, "wish": "슈퍼카", "likes": ["casino", "fishing"], "stats": {"life": 40, "story": 30, "social": 60, "explore": 50, "minigame": 45}, "casino": "often", "gender": "m", "saving": 20, "speech": "반말, ㅋㅋ 많음, 오타 가끔", "loginId": "daesan01", "summary": "시끄러운 단골", "nickname": "돼산"}	t	2026-11-18 11:16:13.413658+09	2026-11-18 11:16:13.413658+09
wakachika	와카치카	{"look": {"hair": "#1c1c21", "skin": "#ffdcbf", "pants": "#7fcb98", "shirt": "#7bc8f6"}, "risk": 50, "spot": {"x": -8, "z": 10}, "talk": 25, "wish": "레이싱 1등", "likes": ["kart", "minigame"], "stats": {"life": 15, "story": 40, "social": 20, "explore": 60, "minigame": 55}, "casino": "sometimes", "gender": "m", "saving": 50, "speech": "짧은 반말 (ㄱㄱ, ㅇㅇ)", "loginId": "wakachika", "summary": "가끔 오는 레이서", "nickname": "와카치카"}	t	2026-11-18 11:16:13.413658+09	2026-11-18 11:16:13.413658+09
wakanda4ever	와칸다포에버	{"look": {"hair": "#c98a46", "skin": "#e8b48a", "pants": "#ffffff", "shirt": "#ff8fa3"}, "risk": 15, "spot": {"x": 12, "z": -6}, "talk": 50, "wish": "2층 집", "likes": ["farming", "home"], "stats": {"life": 55, "story": 65, "social": 35, "explore": 45, "minigame": 20}, "casino": "rarely", "gender": "f", "saving": 85, "speech": "존댓말, 이모티콘 (ㅎㅎ)", "loginId": "wakanda4ever", "summary": "성실한 저축러", "nickname": "와칸다포에버"}	t	2026-11-18 11:16:13.413658+09	2026-11-18 11:16:13.413658+09
soddandji	소딴지	{"look": {"hair": "#432818", "skin": "#e8b48a", "pants": "#2a9d8f", "shirt": "#f4a261"}, "risk": 45, "spot": {"x": 5.5, "z": 48.5}, "talk": 65, "wish": "서울섬 맛집 도장깨기", "likes": ["explore", "fishing", "minigame"], "stats": {"life": 50, "story": 55, "social": 60, "explore": 70, "minigame": 45}, "casino": "rarely", "gender": "f", "saving": 55, "speech": "짧은 반말, 농담 가끔", "loginId": "soddandji", "summary": "호기심 많은 장난꾸러기", "nickname": "소딴지"}	t	2026-11-18 11:16:13.515063+09	2026-11-18 11:16:13.515063+09
\.


--
-- Data for Name: agent_chat_claims; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_chat_claims (message_key, agent_player_id, kind, counterpart_player_id, claimed_at) FROM stdin;
\.


--
-- Data for Name: agent_chat_feedback; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_chat_feedback (id, agent_player_id, text, positive, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: agent_chat_style_profile; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_chat_style_profile (scope, samples, polite_ratio, casual_ratio, avg_length, length_bucket, laugh_ratio, emoticon_ratio, question_ratio, exclaim_ratio, short_ratio, chats_per_hour, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_conversation_state; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_conversation_state (agent_player_id, counterpart_player_id, conversation_id, last_intent, last_meaning_group, last_topic, last_activity, short_summary, unanswered_question, turn_count, last_spoke_at, expires_at, unanswered_intent, promise_activity, promise_at, promise_plan_id, promise_status) FROM stdin;
\.


--
-- Data for Name: agent_decision_explanations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_decision_explanations (id, decision_id, player_id, kind, picked, rule, engine, llm_status, goal, personality, scores, excluded, outcome, failure_code, created_at, finished_at) FROM stdin;
\.


--
-- Data for Name: agent_decisions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_decisions (id, player_id, candidates, picked, reason, evidence, decided_by, latency_ms, result, created_at, finished_at, world_state_version, goal_key, policy_source, reason_code, reason_summary, scored, constraints_checked, expected_cost, expected_duration_s, difficulty, action_key) FROM stdin;
\.


--
-- Data for Name: agent_driving_skills; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_driving_skills (player_id, steering, braking, parking, reaction, speed_control, attempts, next_attempt_at) FROM stdin;
\.


--
-- Data for Name: agent_duty_acks; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_duty_acks (player_id, version, on_duty, seen_at) FROM stdin;
\.


--
-- Data for Name: agent_eval_snapshots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_eval_snapshots (id, label, window_hours, report, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: agent_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_events (event_id, player_id, type, occurred_at, received_at, source, trust, participants, place, payload, result, correlation_id) FROM stdin;
\.


--
-- Data for Name: agent_game_skill; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_game_skill (player_id, game, tier, level, cap, samples, day_gain, gain_day, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_game_skill_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_game_skill_history (id, player_id, game, at, before, after, metrics, ignored) FROM stdin;
\.


--
-- Data for Name: agent_goal_failures; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_goal_failures (id, goal_id, code, detail, action, created_at) FROM stdin;
\.


--
-- Data for Name: agent_goals; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_goals (id, player_id, goal_key, parent_key, level, kind, title, params, done_when, abandon_when, priority, status, progress, failures, blocker, created_at, updated_at, finished_at) FROM stdin;
\.


--
-- Data for Name: agent_heartbeats; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_heartbeats (id, player_id, at, activity, state, place, x, z, progress, waiting, forced, belief_coins, actual_coins, belief_fish, actual_fish, travel_mode, travel_phase, dest_place, dest_x, dest_z, stuck_reason, stuck_seconds, fencing_token) FROM stdin;
\.


--
-- Data for Name: agent_home_demolition_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_home_demolition_items (run_id, property_asset_id, owner_player_id, space_id, x, z, rot, status, paid_buy, paid_build, paid_exterior, paid_decor, gross_refund, debt_settled, debt_written_off, cash_refund, aquarium_fish, hold_reason, processed_at) FROM stdin;
\.


--
-- Data for Name: agent_home_demolition_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_home_demolition_runs (id, created_by, reason, created_at, finished_at) FROM stdin;
\.


--
-- Data for Name: agent_interactions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_interactions (id, agent_id, other_id, kind, outcome, created_at) FROM stdin;
\.


--
-- Data for Name: agent_journal; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_journal (id, player_id, kind, activity, coins, count, summary, created_at) FROM stdin;
\.


--
-- Data for Name: agent_learned_params; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_learned_params (player_id, param_key, value, samples, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_leases; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_leases (player_id, holder, token, acquired_at, renewed_at, expires_at) FROM stdin;
\.


--
-- Data for Name: agent_memories; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_memories (id, player_id, kind, origin, subject, counterpart_id, content, facts, importance, source_event_id, created_at, last_recalled_at, recall_count, expires_at) FROM stdin;
\.


--
-- Data for Name: agent_population_patterns; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_population_patterns (week_start, patterns, eligible_users, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_population_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_population_runs (id, at, trigger, target, before_count, needed, created, failed, retried, last_failure_code, last_failure_reason) FROM stdin;
\.


--
-- Data for Name: agent_runtime_controls; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_runtime_controls (player_id, forced_activity, stats, updated_at, consumed_at, settings) FROM stdin;
\.


--
-- Data for Name: agent_runtime_state; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_runtime_state (player_id, version, state, ledger, updated_at, world_version, ledger_version) FROM stdin;
\.


--
-- Data for Name: agent_showroom_purchases; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_showroom_purchases (player_id, model_code, vehicle_asset_id, purchased_at) FROM stdin;
\.


--
-- Data for Name: agent_social_plan_members; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_social_plan_members (plan_id, player_id, role, response, responded_at, arrived_at) FROM stdin;
\.


--
-- Data for Name: agent_social_plans; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_social_plans (id, creator_player_id, activity, place, game, scheduled_at, status, expires_at, correlation_id, created_at, updated_at, replan_count, interaction) FROM stdin;
\.


--
-- Data for Name: agent_spot_queue; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_spot_queue (place, activity, player_id, joined_at, lease_until) FROM stdin;
\.


--
-- Data for Name: agent_story_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_story_events (id, player_id, act, objective_code, event_type, npc_code, result, detail, correlation_id, created_at) FROM stdin;
\.


--
-- Data for Name: agent_story_execution; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_story_execution (player_id, act, objective_code, task_kind, status, attempts, blocker_code, blocker_detail, next_retry_at, paused, last_action_at, last_evidence_at, updated_at) FROM stdin;
\.


--
-- Data for Name: agent_utterance_generation_batches; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_utterance_generation_batches (id, intent, speech_style, requested_count, persona_constraints, status, model, accepted_count, rejected_count, error, created_by, created_at, completed_at) FROM stdin;
\.


--
-- Data for Name: agent_utterance_templates; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_utterance_templates (id, intent, meaning_group, speech_style, persona_tags, activity_tags, relationship_min, context_tags, language, text, normalized_text, text_hash, quality_score, source, generation_batch_id, enabled, review_status, rejection_reason, embedding, embedding_model, embedding_version, embedded_at, created_at, updated_at) FROM stdin;
ac639cea-08f8-4b29-8d37-731d6f4d0576	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ko	응?	응?	2925e58d90ea0ab995c1c9766e9680e07888694c40d87e7d8be35a470aac25b5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
e16ae233-9987-44c5-9dcc-c4ceccf53adc	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ko	왜 불러	왜 불러	19ff12ce48e337c610020bd61d48ae8bf25893893049af311145e5f4d3ddc7c8	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a53d073c-7bb3-46b9-8d61-ac379b536242	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ko	어 나 여기	어 나 여기	97715465d8059994443e96d2d0c2be973e98f1fdcb898b036cd5cfc4c3424494	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ec1632f4-8305-4748-929e-7723bdc5d0e9	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ko	부름?	부름?	d5b6076ffaacc9cda21a501517a4638bc1c755c5e363f56ce9331e75c2c8f4f7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
381db337-137d-4333-9def-1b7c4e52d1b2	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ko	오 무슨 일	오 무슨 일	f0adc357445f97e22ad864772762a01968aefa90e018f1ee9472c23c8b0607fb	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
1d932059-a126-47f6-9f1e-b0b13477f34a	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ko	네?	네?	008b877725a5728fb3ecec5278c42196edec4e599fe3149ee48be15e73ffd9c0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
057b00a1-a11b-4b3c-9733-1bc9ea01d0d6	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ko	부르셨어요?	부르셨어요?	a23a23864e86cd80e10857e00cef2443b73e600eaa24924b46628afb82274eef	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
26fe9b37-f7a2-466c-9029-f7a1635aa635	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ko	네 저 여기 있어요	네 저 여기 있어요	5cc19f838e45f71e180986e96577506b882d306a1c0f58085236ae730801ba33	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
78b2586e-636c-4ed6-99b8-26b002fd5452	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ko	무슨 일이세요?	무슨 일이세요?	355e9f01550b105c27f731b9d8e139f90ce73fb9798f505afdccfbda4d8887f9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7289e122-adfa-478a-85dc-dbfbc8d76ec9	CALL_NAME	CALL_ACK_READY	terse	[]	[]	stranger	[]	ko	ㅇ?	ㅇ?	9ae3513387603e7175c70406a02c743dfa97e903e67ee930d542e90f2887d942	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
592c7381-acfc-4d47-a781-721f0bd18f7e	CALL_NAME	CALL_ACK_READY	terse	[]	[]	stranger	[]	ko	왜	왜	1baed437ebc5ff0a4988b8be24f0ef59cf84fa3f9d606736ea8733d48c461497	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
76324cc4-eee4-4076-ae54-c650696100b2	CALL_NAME	CALL_ACK_READY	terse	[]	[]	stranger	[]	ko	?	?	12af05ebe535a3ff160cee5b315be9774e0672517c5b3b0e7f908f14f16e6781	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b2e9cd69-0b15-4d27-8885-dde6dad447a8	CALL_NAME	CALL_ACK_READY	terse	[]	[]	stranger	[]	ko	ㅇㅇ 왜	ㅇㅇ 왜	ab21ab5d135c47fdf8300a466817b143b71e318f84441c73a6a3e1113c686119	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
67d5a02a-76c0-4e5d-bc8b-6056cbee574d	CALL_NAME	CALL_ACK_READY	playful	[]	[]	stranger	[]	ko	짜잔 나 불렀어?	짜잔 나 불렀어?	fbd867ef32112bef09ca4624934ac31d32112a23da786ac9950378ac6c3e0618	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
e91f0fb7-e4dd-4cb1-864d-77b3db5a6a1d	CALL_NAME	CALL_ACK_READY	playful	[]	[]	stranger	[]	ko	부르면 온다~	부르면 온다~	5194491eca7a17f3837fbd02b18c6fc51bbc3e1f61f5af6ca7b7e5f234b4bde8	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b6680b49-3a99-4c11-8c84-3b56384d5a13	CALL_NAME	CALL_ACK_READY	playful	[]	[]	stranger	[]	ko	호출 받았다 ㅋㅋ	호출 받았다 ㅋㅋ	94a5baa2a9f408d96649ad1b22dd6dc4f415f8f5d4c5b0eeb9638ddd243a2ef6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
56b0a1ba-a22b-45b9-879a-16d02e13dcf3	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	ko	잠깐만 {activity} 하는 중	잠깐만 {activity} 하는 중	c7fed949135303dd4accfb1e5f3fb8d1f3cf534e70cffc3cd0fac1049393b817	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
4736fe5c-c9af-490e-a292-9504c537003b	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	ko	어 지금 {activity} 중이라	어 지금 {activity} 중이라	97f5ab75c74a7619a3e68b6f0f9914975e1f74bea0c0866fc6eb5df0e74790c3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
01fc1543-791f-4223-a7c5-37242ebf6455	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	ko	{activity} 하다가 봤어	{activity} 하다가 봤어	8105d4d02449d743f8c029afbcff69c586dff1a76951c00b2c17bd05aced8b39	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b0680f4f-837c-407e-8cdf-626e4a566764	CALL_NAME	CALL_ACK_BUSY	polite	[]	[]	stranger	["busy"]	ko	지금 {activity} 중이라 조금만요	지금 {activity} 중이라 조금만요	f429638fecc39a8a4b704cd9349c0464aff221fe3e4e1f36e84c1ecbf66be7e2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
1f125051-620d-4364-b45b-46535111d1cc	CALL_NAME	CALL_ACK_BUSY	polite	[]	[]	stranger	["busy"]	ko	{activity} 하고 있어서 잠시만요	{activity} 하고 있어서 잠시만요	e68b0c1478c41dcb630616ee919b79871472de77e2a45159ef2149a8473a6247	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f8c62e86-fed5-475b-a6cf-b21d22281076	CALL_NAME	CALL_ACK_BUSY	terse	[]	[]	stranger	["busy"]	ko	{activity} 중	{activity} 중	4a0c17470b529bd4c376ff24fa2ebfcbb8e6e34c287cb32fa73b21e16645b65f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7f3a6afa-1ac4-48d6-80b9-9776494ffa3b	CALL_NAME	CALL_ACK_BUSY	terse	[]	[]	stranger	["busy"]	ko	잠깐	잠깐	d3c981c4f82f482906d400ea6576ba1fe719b49df52e3c77e89babca8f507766	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b6aaf502-3ff4-47f4-9be7-070668e482b9	CALL_NAME	CALL_ACK_FRIEND	casual	[]	[]	friend	[]	ko	오 왔네 ㅋㅋ	오 왔네 ㅋㅋ	ec49234c77000a1b40563bb8955e587e074031baa58aa847ea0152dbf04279ed	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7426bb51-6a75-4ae5-bd4f-dbadd11fc272	CALL_NAME	CALL_ACK_FRIEND	casual	[]	[]	friend	[]	ko	어 너구나	어 너구나	57ae84632e0015618ddaf823c54f3dd332575116a03d2ecd48a0e187689f1d23	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
93ff938d-515a-4732-bad4-f2888db7f7b0	CALL_NAME	CALL_ACK_FRIEND	casual	[]	[]	friend	[]	ko	왜 왜 ㅋㅋ	왜 왜 ㅋㅋ	08c90381b52459d47e5ee4d717465f864202d1419a1d38c87e18f9608631a302	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
88b6cd3e-74fa-4142-9ad2-1019c34ae2d6	CALL_NAME	CALL_ACK_FRIEND	polite	[]	[]	friend	[]	ko	오 오셨네요 ㅎㅎ	오 오셨네요 ㅎㅎ	39250e561770cdd7ab3ca8446e17b720fd934a230cb38fb71101b1aa7641af10	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
6cd7b82f-f074-4e6c-b800-e86a629194e2	CALL_NAME	CALL_ACK_FRIEND	polite	[]	[]	friend	[]	ko	반가워요 무슨 일이에요?	반가워요 무슨 일이에요?	70fd7c8af40453813baa5bb007181d5d27376fec69cb46f3411bbce6f1daf7c9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
daf80a9f-c887-4c3d-8e3d-5c5262583b59	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ko	ㅎㅇ	ㅎㅇ	c3a9bff79deeccda622a79af48ffd1279fc2564355b303b70b070a2a7c5d5f3b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
0cd855ab-f174-4a88-98d0-4fa113fb05ba	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ko	안녕~	안녕~	c05175531ef5ed34305faa7ecbfe81e860e1fe7cfdc16a20bbfb7be6ce87bd4c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ef31da52-536a-4c27-99bb-4b697d6590cc	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ko	오 안녕	오 안녕	ab8cc836e59349ebf76cda7817b78efc9b62c800b13ef1fb34748b12418f7fd0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
68441d8f-3ecc-4f3b-a9a9-0b657c334586	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ko	하이 ㅋㅋ	하이 ㅋㅋ	942276926e06b9cec4a93685abc616e9c68b31ad94c214e4a0dd3ff69d7dd65a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
aac66227-911a-456c-b8c6-593c63aee88e	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ko	반가워	반가워	047bcf895b160a1c0eca79dee5932a9b12a426782b177686a211fb1a6a2da6d4	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fc183ad7-a7ce-4400-83c5-147be16ca5ec	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ko	안녕하세요 ㅎㅎ	안녕하세요 ㅎㅎ	afdf9b9bdd7ce4aa5c1ae1df84229c113afe90f34cc56f1353d618ea10d82bd6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
18a34850-1d30-4383-acfd-fa2b0012691d	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ko	반가워요	반가워요	9643aafb69f8d784e20ac19106c3ecb815a30ba4000beb203694bb548705ad42	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
427a80a4-f156-4bfe-8da2-ff7ef95f9dce	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ko	안녕하세요!	안녕하세요!	344e5e08919d2f7b5ef256094e0c8ad3e22d3e25817c10cbd4bff97d4a800e9c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
9dad2d0f-5111-4e78-9894-5b4cb978e483	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ko	좋은 하루예요	좋은 하루예요	5139c000194b49165e5c97666fed8701c93ce9e04501f066132c1395720dbc6a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
726bc826-d0f1-4def-a585-4824b547733f	GREETING	GREET_HELLO	terse	[]	[]	stranger	[]	ko	ㅎㅇ	ㅎㅇ	6f9272f0210c7c5ff66e74f333273ba3653a1fc696e3759b7faef8c4fec584c2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
32bf8c05-0cbc-4a2d-841b-32c9694be0ab	GREETING	GREET_HELLO	terse	[]	[]	stranger	[]	ko	ㅎㅇㅎㅇ	ㅎㅇㅎㅇ	11d96a2fe1cbd4f07d1b011667a2d76ea7b0ffbb2fb03a582a1e96a98904aafd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f8a92e88-65ed-4a80-b1f9-bcfe37f40a56	GREETING	GREET_HELLO	terse	[]	[]	stranger	[]	ko	안녕	안녕	d4317d1d4b052e635db80bb4fdfc4649ea6b041f43a19ae1cdd571d25dd8ff5c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f3fa9ddb-5f8e-4777-a811-57c732f25dc0	GREETING	GREET_HELLO	playful	[]	[]	stranger	[]	ko	하이하이 ㅋㅋ	하이하이 ㅋㅋ	982c1d71401d56b63628730455d49691d83aba5e99f5c9a9f3553386407e959a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
afe40b5b-01c3-4ae2-bd47-e34358d5e47e	GREETING	GREET_HELLO	playful	[]	[]	stranger	[]	ko	안녕안녕~	안녕안녕~	7d545a46442a1a5e7124edf5082e3b3cf9a902620f5f27fb2ab2a2d3281e7809	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c661c814-c4d0-44d7-986f-05ffa58bd24d	GREETING	GREET_HELLO	playful	[]	[]	stranger	[]	ko	오 반갑다!	오 반갑다!	6555d8a456668cb75acfcd614b6664a04bb85a25e81d724698a3ed1d639ad813	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c96c4690-2f5e-43f4-be73-e67a5737111e	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	ko	어 왔어?	어 왔어?	b70c2f6a41d46b5dc8d67b7362fa9def3079b76bf227cd4b8204fecc659c79c7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
9b082852-3901-4ab0-a64e-0c0d9a568258	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	ko	오랜만이네	오랜만이네	e9ecebbe4d64725426282ec3fadea21189a88e76d9cc2e41eccca5e5567ef43b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
dd1150de-940a-45c2-b157-9e163f479a0d	GREETING	GREET_BACK	polite	[]	[]	acquaintance	[]	ko	또 뵙네요 ㅎㅎ	또 뵙네요 ㅎㅎ	77985f60c691da5d5637636fcce3c7622b53d31cb893ba9aaf25dac703e9dd29	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c44a136c-e55a-4552-99c6-2a928bc6c474	GREETING	GREET_BACK	polite	[]	[]	acquaintance	[]	ko	오랜만이에요	오랜만이에요	7061713bef5c277ad2a5692b7f5eeaaae5e0e03f064613a1a62dcb9a3752c36e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b09bd918-c6f1-46ef-ab9b-bb6ba86fc171	WHAT_DOING	DOING_ACTIVITY	casual	[]	[]	stranger	[]	ko	{activity} 하는 중	{activity} 하는 중	fa9df5ed15bc994991317248bc45c97cfb587e67064cbab0892b7206d6a00370	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
1301b4a4-1799-46e8-ac44-7bafe82947e3	WHAT_DOING	DOING_ACTIVITY	casual	[]	[]	stranger	[]	ko	지금 {activity} 하고 있어	지금 {activity} 하고 있어	4892cd72ee19639e263d7e332736745882e6c78b8967b368dfccc429419c0403	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
dbd1fbb5-adfe-48e3-9bd2-1eaf6a2e5647	WHAT_DOING	DOING_ACTIVITY	casual	[]	[]	stranger	[]	ko	{activity} 중이야 ㅋㅋ	{activity} 중이야 ㅋㅋ	59f60b55d0ee7faf6196348ee89b021857be62230d2c533e7864f16fdd7ff53c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f4af3338-38b3-40a9-a11f-e08a5bffcfde	WHAT_DOING	DOING_ACTIVITY	casual	[]	[]	stranger	[]	ko	그냥 {activity}	그냥 {activity}	e489ea96b12a54ffc07b3b55293d4208848fa3c50ffba64ddf0a1f3119fcb097	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
48467b22-79e0-436a-a155-e2bd88008f68	WHAT_DOING	DOING_ACTIVITY	polite	[]	[]	stranger	[]	ko	{activity} 하고 있어요	{activity} 하고 있어요	3a374aec5191fa6936e93570c18c4c6fcb4ed8ae8f4ab980b8b7dd74651f8104	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
49c3bb01-b0ba-4570-9044-04c122cf8eb1	WHAT_DOING	DOING_ACTIVITY	polite	[]	[]	stranger	[]	ko	지금 {activity} 중이에요	지금 {activity} 중이에요	01786c64e68312045b6c9f0d6f5162a8d81f4426ce5a47c98e8f7e566543c527	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
6b43a508-1f23-40d8-8e5d-61970e0c7456	WHAT_DOING	DOING_ACTIVITY	polite	[]	[]	stranger	[]	ko	{activity} 하는 중이에요 ㅎㅎ	{activity} 하는 중이에요 ㅎㅎ	614b63bc9bcdb289639ec6e3e9560445b7177a7db9300fc7f9db2dcdde3ecdee	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
490256f3-ef6c-4c03-9da2-0fdd03d890d8	WHAT_DOING	DOING_ACTIVITY	terse	[]	[]	stranger	[]	ko	{activity}	{activity}	85f254385bfe5cea8078934676bca3baae35dc0fedc69661182b29816266d873	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
95e9428a-a8d3-473c-8ea2-17725ec1d783	WHAT_DOING	DOING_ACTIVITY	terse	[]	[]	stranger	[]	ko	{activity} 중	{activity} 중	666d5d82a5fe0d69b52395a372791ceb9ae389db7f28a394e5085f8c606964f6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
18208f67-688e-4fe0-9ce7-17a52f1bfef2	WHAT_DOING	DOING_ACTIVITY	playful	[]	[]	stranger	[]	ko	{activity} 장인 되는 중 ㅋㅋ	{activity} 장인 되는 중 ㅋㅋ	c96c8e4e1980b5c2512025933878d89bc0c4733224771af02302396343ee4b6a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
631e1ac5-01a1-49eb-b985-93f16b48c337	WHAT_DOING	DOING_ACTIVITY	playful	[]	[]	stranger	[]	ko	열심히 {activity} 중~	열심히 {activity} 중~	e3211935e1eb6fbc42e4472a74974e7be358800ccddcede3951b61ae41726d61	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b6e7f4e9-ae82-4ec5-974f-225b19106a4f	WHAT_DOING	DOING_GOAL	casual	[]	[]	stranger	[]	ko	{goal} 하려고 돈 모으는 중	{goal} 하려고 돈 모으는 중	cdf362a01188eea97f85a1f0d6ddbed0e800611c69fbf2a177370e79851b7ad3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
90894b44-6413-4623-a703-e664611de5f3	WHAT_DOING	DOING_GOAL	casual	[]	[]	stranger	[]	ko	{goal} 목표라 열심히 하는 중	{goal} 목표라 열심히 하는 중	fa4d0218dbce0fe7bfb0480043cd7b3b41f71c06d8905d232e690501d3e2772d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b4ef270f-df91-4e7f-8e2e-7ee529e2a1ac	WHAT_DOING	DOING_GOAL	polite	[]	[]	stranger	[]	ko	{goal} 때문에 모으고 있어요	{goal} 때문에 모으고 있어요	530392ab66bcffefd2aa6ed1e7fe01e8aff5045f8dfeda1e9e6f99f74ecb2360	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7b5c053a-fbe6-4682-8235-18875e6ec78e	WHAT_DOING	DOING_GOAL	polite	[]	[]	stranger	[]	ko	{goal} 준비 중이에요	{goal} 준비 중이에요	2e0a0e4656545aebad89a72edd7845a21454adabde72930488f752c6d563f250	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
92441aa7-ca25-4cf0-8018-b6484f084730	WHERE_ARE_YOU	WHERE_PLACE	casual	[]	[]	stranger	[]	ko	나 {place} 쪽	나 {place} 쪽	9f38b9cf71f9168fe0053ad2c8063f8263b6cda1ef24b2929c97c8a614e4608f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ba7457bc-f7de-4f95-a375-1e71def41e20	WHERE_ARE_YOU	WHERE_PLACE	casual	[]	[]	stranger	[]	ko	{place}에 있어	{place}에 있어	6cb92893fcdc832e0760d4b9f3cee34da376a3e41a1e62cd6d50bb1180775b53	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a21fc5f1-67c6-4571-b924-3c7715793dbe	WHERE_ARE_YOU	WHERE_PLACE	casual	[]	[]	stranger	[]	ko	지금 {place}	지금 {place}	12f3733301dc53b48f5d5d47e09b0e31e8c6d4ac16774b2999ecba4c535288dd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b69fd5e3-9fda-499d-9127-449afaf8c1b5	WHERE_ARE_YOU	WHERE_PLACE	polite	[]	[]	stranger	[]	ko	저 {place} 쪽이에요	저 {place} 쪽이에요	08f7d578ee10e0a3010f49ed15598db3b4f09d0758c5e8fe2bef6c2c06310ff4	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
9c96a145-b926-4ac2-b7ac-65eb93d294e8	WHERE_ARE_YOU	WHERE_PLACE	polite	[]	[]	stranger	[]	ko	{place}에 있어요	{place}에 있어요	0e61ab12d0ba08bd8185afc1ed184ea64b207ffeddfd609e173cfbeec51f496d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
e71b08ed-d37c-4c08-b9ab-0fc43e5c0ab9	WHERE_ARE_YOU	WHERE_PLACE	terse	[]	[]	stranger	[]	ko	{place}	{place}	7116b32b11cd54d4bbf7e11d7dea2d40b6122d46684cc1fe21b513f2a274f701	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
2667b873-6efc-4ac0-87fe-f2ac275ac1e7	WHERE_ARE_YOU	WHERE_PLACE	terse	[]	[]	stranger	[]	ko	{place} 쪽	{place} 쪽	e4d84fe7fdac42250e70bcdaf56fb5fdf3d608302083dc4da06d121f4996e1b6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
3773c457-ce15-40ef-90d7-e935dcb64d4e	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	ko	그냥 ㅋㅋ	그냥 ㅋㅋ	de009669373e421f94c736a3915d4cd880f3388c6a06ceb12da8d19300d031a0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7d931c2b-d8c2-4388-95ef-945cb91416b6	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	ko	음 그냥 그러고 싶었어	음 그냥 그러고 싶었어	5fef51999342c0b2ed2d86807b4b909d8b02c6e528d96e5b07ddc4de21a7cb4a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
3d704238-9d49-4317-b550-5337ca276df7	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	ko	딱히 이유는 없어	딱히 이유는 없어	d0fabf3b3ff8935c8116b48ec47ba974b5a684d017d93fde610fb66bf07d1025	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a272cd93-50db-43ab-a1e9-e680dc411077	WHY	WHY_SHRUG	polite	[]	[]	stranger	[]	ko	그냥 그러고 싶었어요 ㅎㅎ	그냥 그러고 싶었어요 ㅎㅎ	be6a3dff16d8ebf7bcfddf1181697147a3bb292d467c41e493d150cb60ddf410	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
47d64937-9f01-48e9-aa9f-1efb27b4171b	WHY	WHY_SHRUG	polite	[]	[]	stranger	[]	ko	특별한 이유는 없어요	특별한 이유는 없어요	492d2af762f8c6badcc8e7c597bbed869b57e3b252af284ef4ba77f550f23282	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
8a2041ba-909a-4cfe-ad81-132b00e5fb65	WHY	WHY_GOAL	casual	[]	[]	stranger	[]	ko	{goal} 하려고	{goal} 하려고	695c02bfed86e8066dc515d2b2813ca117c4a7ab01b3e5ff87ab919ef128cc2d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
af5c0064-140e-459e-a4da-7fefffa4d9c1	WHY	WHY_GOAL	casual	[]	[]	stranger	[]	ko	{goal} 때문이지	{goal} 때문이지	02cef0d0862b51f06a24a0d2ff914368df52363e35c74e110c804701dcdfb753	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
81ce3abc-bf13-4013-b884-66e42bd27544	WHY	WHY_GOAL	polite	[]	[]	stranger	[]	ko	{goal} 하려고요	{goal} 하려고요	ba2e91d4a55893c057783d64b0f5daa208d02e81dde80cc4fdee6b563000ab7a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a741f1c1-0f5e-4a83-beaf-32ecbbc85db9	WHY	WHY_GOAL	polite	[]	[]	stranger	[]	ko	{goal} 때문에요	{goal} 때문에요	5d699d1b9d9d54d4e2c340eeace3eb536ef7c3544522f794e4863dab5e5d1b99	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fce9d62c-7e9d-4582-855f-9a0eede58075	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	ko	{activity} 같이 할래?	{activity} 같이 할래?	23817d4412f68569f543d0211f3af63f8bee43689b0f1d09e244258d8028cc42	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a06632a6-73de-4adb-990a-b3ca0593673d	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	ko	같이 {activity} 갈 사람	같이 {activity} 갈 사람	823a9ceb1860c95f28f4907e24d1155cb1c39a214c838ac05c7c4f1b12cfda0e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
4e78c734-0c6e-44ac-9e24-4ff821c8803f	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	ko	{activity} 하러 갈 건데 같이 가자	{activity} 하러 갈 건데 같이 가자	de2b1c0b26125a1841769b96934cc683954daf754df9b51621775872d502f5c9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ab97bcd8-3d07-4578-ac5d-af68a2d391a0	INVITE	INVITE_OFFER	polite	[]	[]	stranger	[]	ko	{activity} 같이 하실래요?	{activity} 같이 하실래요?	eb0b888c008aed6ab56e918d6a0a020e6b8132e15431ff5b3fcb3c8044aef9d7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
8729e9dc-ebd0-412b-994e-98537796a841	INVITE	INVITE_OFFER	polite	[]	[]	stranger	[]	ko	같이 {activity} 가실 분 있어요?	같이 {activity} 가실 분 있어요?	3f7dc95a292298e39bd0d97a238139e3d88b7cbca9dc6ff47b48a45b65b1a6a7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ac9b4dbe-02b9-4881-afcc-8c6fe3159594	INVITE	INVITE_OFFER	terse	[]	[]	stranger	[]	ko	{activity} ㄱ?	{activity} ㄱ?	eb1932297deb35686d203bcfdbd9f4edbf3ff02a16c7d609c1c5695be9d6d0e2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
b5e464b9-c82d-4c20-8d94-7902f03e5998	INVITE	INVITE_OFFER	terse	[]	[]	stranger	[]	ko	{activity} 할 사람	{activity} 할 사람	ea2b30fc0912251f020df0877779d1dd64e2e229bbd323db47544d06cb45b8c2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f92f9316-1d18-4c05-9451-760b3d3151d6	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ko	ㄱㄱ	ㄱㄱ	e6239aef77465e5ba876b2ff53fbabfc66d59389140488760abe9debcd498401	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
04318090-0189-467e-8b8e-a535e3ad336c	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ko	좋아 가자	좋아 가자	1c97f5cd4355c86a38efed2866696b0f6dbb90d53fb24290ee13325d5d7daccf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
9f3fb342-95b2-479f-8e4d-adbc022a1686	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ko	오 나도 갈래	오 나도 갈래	7b97469faaaad234d238910191e49693a1845de8fd201715051f6e3002c956a5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fbdd89ed-0557-47d5-bf92-eaff2d3e12e8	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ko	콜	콜	4a826699e5b8e8e8bf6b9470adccd01e965b9c863fdee16a0fee8c8212e1b6de	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
9433b6c6-a4b6-4446-9297-3685317ad992	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	ko	좋아요 같이 가요	좋아요 같이 가요	1967c6ab6a36f7f0d23ba9a1e3676a6bac4b56f8b11cca5ddc76788bbea131ee	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7be1d8e9-19b0-4a08-8133-474aad317d81	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	ko	저도 갈게요 ㅎㅎ	저도 갈게요 ㅎㅎ	55298cb1ca92810bf2fafdf3eec150aad8bc18a41b6aa5bf5b9a958a22e6c41b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
cb76fbcc-4054-4e27-b3dd-9b1f19555ecc	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	ko	네 좋아요	네 좋아요	fd79b7c6d573db8b7f1eeaffed5ca65d56ec13fa46bb68e15af9b8445bb1279e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7c71505f-67b4-4d64-8baf-ae166c9065e9	INVITE_ACCEPT	INVITE_YES	terse	[]	[]	stranger	[]	ko	ㄱㄱ	ㄱㄱ	91f71e558f704f74bbbd669206bb0b0d3506bfe23700b151114f84e4489709fd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
0897d471-b984-49e4-ae51-5b73097629f7	INVITE_ACCEPT	INVITE_YES	terse	[]	[]	stranger	[]	ko	ㅇㅋ	ㅇㅋ	10fdc08168744d451d285da03f9c83300c0982b850909cb2629b6b8088e3955c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
95150692-3eba-4f32-a300-d43493de5612	INVITE_ACCEPT	INVITE_YES	playful	[]	[]	stranger	[]	ko	가즈아 ㅋㅋ	가즈아 ㅋㅋ	bb021c302a064e38a57ef77845ca78c3b0f2c0b6694192e84d19223ca546474a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
35deb3f7-ba6a-4d34-b7bb-7875508ba067	INVITE_ACCEPT	INVITE_YES	playful	[]	[]	stranger	[]	ko	완전 좋아~	완전 좋아~	bd3abda1b60f7b4284d5df63db3590b616591dc0268e1370b8d95bb47baea47f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c5ef685d-07db-4621-aa3d-0ea219082842	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	ko	지금은 좀 그렇고 이따가	지금은 좀 그렇고 이따가	28d64d665dee439044ea34bf289586d8718ee2141f07ff9423f97ac6fedfc7f0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a92705e8-e71f-4ea6-9e76-da37620b374a	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	ko	조금 있다가 가자	조금 있다가 가자	2b9294b90d084249de15515db086698a9a8d622caac213918d3e01c7566d77c0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
2d42ef30-d76d-493f-999d-a898884d88be	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	ko	이거 끝나고 갈게	이거 끝나고 갈게	fa2002e2729f82475fce8234e809be4af1605bf90a3a3be805a5e55059b85ef6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fcaa62d9-b2be-47c9-8a68-3819c3e29e39	INVITE_DECLINE	INVITE_LATER	polite	[]	[]	stranger	[]	ko	지금은 어렵고 조금 이따가요	지금은 어렵고 조금 이따가요	8c2c7df9fbe4ab58ba270d659eec54f208272aa8689677b860abb34eb3328aae	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f7b8f14c-7c4e-40cf-b120-258505a19edf	INVITE_DECLINE	INVITE_LATER	polite	[]	[]	stranger	[]	ko	이것만 끝내고 갈게요	이것만 끝내고 갈게요	a762e289e9404e3a13545e799b7138b855e1f9450518a209d780cfb97c954281	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
972d34b2-aefa-401b-882c-cc4fee166550	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	ko	오늘은 패스	오늘은 패스	ef34536b267c449b7ffc4c338b04eaac7711896031a7f12020f9e3a710400edd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
3861a6e8-f1f0-4aec-82f4-8917ec5f3e6b	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	ko	난 이번엔 빠질게	난 이번엔 빠질게	3066781c0048ee958e969bbc2c1095a08c386f9ae87b7db1e660c74e81e07365	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
7a0f49be-30a5-4755-98bd-95b5bc1d752c	INVITE_DECLINE	INVITE_NO	polite	[]	[]	stranger	[]	ko	오늘은 쉴게요	오늘은 쉴게요	1cb18b55708ae83850851a6a7c44c1c7eeb2ace9fa1ef2aa44d2a0e52f65d6ff	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
3fef38d2-4a58-4bc5-b35f-4b86ca9b72c8	INVITE_DECLINE	INVITE_NO	polite	[]	[]	stranger	[]	ko	이번엔 빠질게요 미안해요	이번엔 빠질게요 미안해요	d9e8ecae94d304d9ed992d1f970273cb6906e12053b954bbcf48a172441d848f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
d0a5625a-a3a7-49e5-ad89-7489040ff540	INVITE_DECLINE	INVITE_NO	terse	[]	[]	stranger	[]	ko	패스	패스	ea1c132f148c01956502f1f4f6c9fda8b97634273ee4d77d2e1db6383b6cc06f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
780ea89b-9aa1-4f88-9d94-5cf28b2c3a20	INVITE_DECLINE	INVITE_NO	terse	[]	[]	stranger	[]	ko	ㄴㄴ	ㄴㄴ	0b403d2a412c3607c43094d78beaa46b9552e6be9c31d08b698e24e12b022833	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fd1ad2c0-baca-4766-ba8e-4e36d14f92c5	ACTIVITY_COMMENT	ACTIVITY_FISH	casual	[]	["fishing"]	stranger	[]	ko	오늘 입질 괜찮네	오늘 입질 괜찮네	bcadd0efe8738083044a77aaf95f2376bbb38b1c428452c34c44b3acbd1d8730	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
23dccefb-aaa1-44b6-aa47-223301c6127a	ACTIVITY_COMMENT	ACTIVITY_FISH	casual	[]	["fishing"]	stranger	[]	ko	물고기 좀 잡히는 듯	물고기 좀 잡히는 듯	772c7e11b5565a1d104a068ce887d4ec7a8b860dff455786c2b01a6f39fce831	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
2cd8b514-9d88-4990-ba48-7ec05b3134db	ACTIVITY_COMMENT	ACTIVITY_FISH	casual	[]	["fishing"]	stranger	[]	ko	노량진 가서 팔아야지	노량진 가서 팔아야지	4df97064ad0be4e2d8a5d42749ef5938efae2a43103204660957d7a567245142	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
fea47736-795e-4592-8234-f85ce6bfe1c0	ACTIVITY_COMMENT	ACTIVITY_FISH	polite	[]	["fishing"]	stranger	[]	ko	오늘은 잘 잡히는 편이에요	오늘은 잘 잡히는 편이에요	bd2adb2860e81c2539c8821659c0bbc0f3b594592595baaff9da4ecf12f32163	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
348e94fb-2114-4735-bb67-4b75fecc13a7	ACTIVITY_COMMENT	ACTIVITY_FISH	polite	[]	["fishing"]	stranger	[]	ko	모이면 노량진에 팔려고요	모이면 노량진에 팔려고요	aa4bf424b4dbbe42dfd8688a9217588da6519c8b8ff935f4917182d8ec8e8104	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
0344aa68-e6a7-4667-8d92-dfcbd12492b1	ACTIVITY_COMMENT	ACTIVITY_FARM	casual	[]	["farming"]	stranger	[]	ko	밭에 물 주고 왔어	밭에 물 주고 왔어	ef5a77648064c14d63ee1c8b4e78c5af4d0b5784e69c3ec6bf3044e14f04c08c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
f0b8a93c-e2c0-4c77-aba6-2667a1894391	ACTIVITY_COMMENT	ACTIVITY_FARM	casual	[]	["farming"]	stranger	[]	ko	상추 금방 자라더라	상추 금방 자라더라	6fb929adc4cde8c1900d9e7f8cc2fb7310db755066224912f36a4003ae9b0ea1	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
38925894-8f72-4009-b877-f87ace517445	ACTIVITY_COMMENT	ACTIVITY_FARM	polite	[]	["farming"]	stranger	[]	ko	텃밭 다녀왔어요	텃밭 다녀왔어요	5d47d2885082bf26c99636af8a909520b065cb31791d37f9dab1ff5fc65b5822	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a7d9c578-fb5a-4ae0-b8fa-e01694c97102	ACTIVITY_COMMENT	ACTIVITY_FARM	polite	[]	["farming"]	stranger	[]	ko	작물이 잘 자라고 있어요	작물이 잘 자라고 있어요	9375522dfc550c406a7a5d7d65bffc11a616edb700edbcc6ce67a12c1d5b55b9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c767b072-c0e4-40b7-a796-db5c66cc3f23	ACTIVITY_COMMENT	ACTIVITY_GAME	casual	[]	["minigame"]	stranger	[]	ko	한 판만 더 하고 싶다	한 판만 더 하고 싶다	8c02c62200ab690e95c46d9ed6a7ec74c060c9c70789cfb8bb0f30315bb3093e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c6cb18df-2255-429a-ae96-08d0b79f3912	ACTIVITY_COMMENT	ACTIVITY_GAME	casual	[]	["minigame"]	stranger	[]	ko	이번 판 아깝게 졌어	이번 판 아깝게 졌어	e6ddd8ffbba1a7a5391a711097609bc7e71637d96c4693c908ca15680d58f714	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
51ee4125-cdac-43ab-a2ab-37eae96a340b	ACTIVITY_COMMENT	ACTIVITY_GAME	polite	[]	["minigame"]	stranger	[]	ko	한 판 더 해 보려고요	한 판 더 해 보려고요	1578005318ea9d288d3086e1a53b1bd51522a66f146f9f6e45357621a7bdfce9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
405d9997-8ca1-4a4a-b7f5-53b087992ff5	ACTIVITY_COMMENT	ACTIVITY_GAME	polite	[]	["minigame"]	stranger	[]	ko	점수가 조금씩 올라요	점수가 조금씩 올라요	bc8dcc6d1d06c1aef710a44fa651eda16f369f886a788d2c9daffda0416d36db	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
2beedaa4-76f0-429f-913e-86183927c70d	GOAL_PROGRESS	GOAL_SAVING	casual	[]	[]	stranger	[]	ko	{goal}까지 아직 멀었어	{goal}까지 아직 멀었어	b6c56f97cf67b46dfcc4562c399885aca2819fd091beffab45e091f2e0c09a8e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
20c25486-a177-4da0-9e17-560723e5b86f	GOAL_PROGRESS	GOAL_SAVING	casual	[]	[]	stranger	[]	ko	조금씩 모이는 중	조금씩 모이는 중	84144ed7f1e244a05a89e8b4135fbbea2226e192e7987d999e593f88310aa5fb	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ef949463-14c3-418f-a70c-5013cc86178d	GOAL_PROGRESS	GOAL_SAVING	polite	[]	[]	stranger	[]	ko	{goal}까지 조금씩 모으고 있어요	{goal}까지 조금씩 모으고 있어요	5a3290222fa4c8db39d5e182c5775249c8f1be2537b1ac7e730e26d7a07f6863	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
07885a4e-af1b-4a91-b4a4-bf5c36ffc29c	GOAL_PROGRESS	GOAL_SAVING	polite	[]	[]	stranger	[]	ko	아직 멀었지만 모으는 중이에요	아직 멀었지만 모으는 중이에요	4d2b55793e26cb8bb396d9e6e49a11dd44ff3cde4aa534f4cabe107403a6af3d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
eec4bc99-e194-456f-8b77-cc27fde37a23	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	ko	오늘 운 좋았어 ㅋㅋ	오늘 운 좋았어 ㅋㅋ	87c5a1e2457dba4a3b0b78fa6490efc0cd857c797d2dee7cb24949181e20b2bc	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
84e53509-0d98-4cda-bf88-b7f14b175e89	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	ko	아까 잘 풀렸어	아까 잘 풀렸어	8c17c6a1ab1970efeaec722d71f5d588b9944ea4b37841123f29c3c04a4da03c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
078d0213-bd27-47b0-862f-03e0457612af	RECENT_EVENT	RECENT_GOOD	polite	[]	[]	stranger	["after_success"]	ko	오늘은 운이 좋았어요	오늘은 운이 좋았어요	c6b7887211ab83178c99ef385c45536b752963a428ae131d8bec01180e44db78	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
56f8dbd5-2abe-49f4-8a5d-8f2baf67a680	RECENT_EVENT	RECENT_GOOD	polite	[]	[]	stranger	["after_success"]	ko	아까 잘 됐어요	아까 잘 됐어요	0068d27a6fae7bbadb50d87acb0870150e064d893591ada23627617b4db4b0b6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c7dced57-2c8b-4c86-b5af-1f89369facef	RECENT_EVENT	RECENT_BAD	casual	[]	[]	stranger	["after_failure"]	ko	아까 좀 망했어	아까 좀 망했어	3e6b14a71b2c99a42dba5aebdf8037f6a9365c79b63dcec51f049156e225b81b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
593099e0-ab68-4314-82bb-022f649ea410	RECENT_EVENT	RECENT_BAD	casual	[]	[]	stranger	["after_failure"]	ko	오늘은 잘 안 되네	오늘은 잘 안 되네	ea34cc30bf6db3b71c14662583e6bef30ab33b5afde7319d1b2b50bbd05a7402	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
0194a5d4-ceb4-4c97-b0a8-7731aa5b4d70	RECENT_EVENT	RECENT_BAD	polite	[]	[]	stranger	["after_failure"]	ko	아까는 잘 안 됐어요	아까는 잘 안 됐어요	b90b19433e0406d884c56ec9780f60d4659025f21343134d789445aa60941d6a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
acbb161e-a660-4ffb-abcf-dcbe85643354	RECENT_EVENT	RECENT_BAD	polite	[]	[]	stranger	["after_failure"]	ko	오늘은 조금 아쉬워요	오늘은 조금 아쉬워요	949fb36cf030eeb06158b81ece38f87ea6257526ccab3033addd87183cb24183	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
30ec069a-aeb9-482e-9972-48cf4a813924	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	ko	아 그거 말하는 거구나	아 그거 말하는 거구나	7d33f8400b03e4b2e820da1ec60750fa911762399c16203be486b71141f7a4fa	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
703fe29c-e443-466b-a9cd-4540556be851	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	ko	아까 말한 거 맞아	아까 말한 거 맞아	f70e5c0873d3651f23964aa3e467830b3c4fb5f2f7b5e1714148098ec59e9e60	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
65b24e0d-8e85-4dd3-9644-d199255ef701	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	ko	그래서 그거 어떻게 됐어?	그래서 그거 어떻게 됐어?	b48d773118b60d60693dbc5a21fbf1574d72eec5d395178393c73a644acf0004	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
82169c16-dfab-478a-a494-308b50e835d8	FOLLOW_UP	FOLLOW_CONTINUE	polite	[]	[]	stranger	[]	ko	아까 말씀하신 거요?	아까 말씀하신 거요?	040cd44f14c2d8d9c4e691ae2d89f9ccab04bd123d7712cce391d2aa0cdb62c5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
26f46d4b-c827-40e4-9ca5-9dd2d7920d14	FOLLOW_UP	FOLLOW_CONTINUE	polite	[]	[]	stranger	[]	ko	그 얘기 맞아요	그 얘기 맞아요	b5fdbf60066dedf876d2fafc723258659b76c78065974b58cfd1bf777aae08ad	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
d6abdb3a-1dd1-43c5-9c9d-21a8d99c69d2	FOLLOW_UP	FOLLOW_CONTINUE	polite	[]	[]	stranger	[]	ko	그래서 어떻게 됐어요?	그래서 어떻게 됐어요?	36d9683b162e009075b07d7315bf67ab0780d71741623d1583674d8724fba413	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
a6f2c251-8101-4b7d-a4b4-7f00816f6b38	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ko	ㅇㅇ	ㅇㅇ	dcd61457a75e8f668198144d03a37613d6eec8ee8afd7136bbc3e636a2abe73d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
15e465b9-6837-4c54-bbff-dee3a258ea9a	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ko	그렇구나	그렇구나	1826ba1190142609f3675cd47a9527e0594c99f95e7fe1e18c47150f3dd90df5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
35198bf3-5f52-4006-8396-772e0ee9c6b8	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ko	오 그래?	오 그래?	6a11a8817da0bfa62c249348d0da18a98fa02ec2d5dbf09c1c822ca546f97686	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
d5ed85c7-d356-4eaa-8aa2-dfce45da61bb	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ko	ㅋㅋ 그치	ㅋㅋ 그치	8a2e20e807e95568f1d729eebfdc5553fdf3edba8b8a38cbaaafbc94e78ba381	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
5dee95d2-1f5e-43f0-9694-f4c0a4935f62	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	ko	아 그렇군요	아 그렇군요	0ec4a9aef896f174c8482ffcab24a31f655963faa3dfa91646db9c94d868ead9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ce9e2672-433b-4640-831f-4383add8d524	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	ko	네 그렇네요 ㅎㅎ	네 그렇네요 ㅎㅎ	b0a357c36223fe143d7f375c58840b09dd76c527d71480723e89cf7359153e91	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
cca64452-d5c1-49f7-9f6c-5d1c95003772	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	ko	그렇구나요	그렇구나요	0fbc7b68d019de44816bc90573130643773ef482b6f7b5ed7c3f2d1e05cf1d21	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
cbdc121b-eca6-49b3-bd2d-877cb0dc8748	ACKNOWLEDGE	ACK_SHORT	terse	[]	[]	stranger	[]	ko	ㅇㅇ	ㅇㅇ	c02fa6b0a6521f0f1a319c8e17f0c2a66231f23da29ffb3df22e0853ca575bf9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
c045c001-d767-4c36-865a-6e32dd501cf7	ACKNOWLEDGE	ACK_SHORT	terse	[]	[]	stranger	[]	ko	ㅇㅋ	ㅇㅋ	4fc3debfb8c5ea0da0c3134541a0c1643d4dba5d102fa1661f3c031d1845ccf2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:13.894493+09	2026-11-18 11:16:13.894493+09
ed8497ca-a20e-4b94-85f9-281dbf86e33e	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	en	yeah?	yeah?	fa97a8c0e9ea2f3e93f79161ee77259e1a260af1be70c3fb65e0ecc5a1194dcb	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9e3604bf-606b-4433-a435-7bd867b21440	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	en	sup	sup	faa3f1ee3358b64fbd7871d4753cfa1543d21a6013de8270cde77210d22cee12	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
cbc7d1b9-4374-4c72-9b75-9ba176e77a56	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	en	i'm here	i'm here	4320ae0e80acc1b67d9a37dab6aab296eaa495f2aff8e57f33f912290f1f1d4f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b90b5d9e-1036-4e04-a2a8-67dd4d96e7b8	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	en	what's up?	what's up?	dc8518125480be2977ffe08204d7d78bf1188fe6ab2072207285cf6db1e3b5e2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
32984be7-8ec8-43a1-8741-4012d15cc9a4	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	en	yes?	yes?	f39ffffc0db23991cf68f217f7d54ec85549d8dfdb04f944beacab4a7ac3696b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a3fad42f-440d-4819-94d8-a8d617f28931	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	en	hi, need something?	hi, need something?	93e5ae2118f8e23e82ef8fac9fc1b239a4c8a069782cad7fd28d5efde1e183de	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
2c2f2d2a-b8fa-4bc5-bb48-8720ea32604a	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	en	sec, kinda busy	sec, kinda busy	b3e9b75a91d855867b2311515767843916f4099028708e14003d56d0156a9404	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
0b1a9dbe-6d08-4e2e-9889-d255350fbf36	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	en	one min	one min	a45fc3e312088fac239f53b3fde61bb3bd88d5659f84067ad595d2c24c4bd1b5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
20a0ce7c-1d74-4cf8-ad5f-f2015ae786dd	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	en	hey!	hey!	806ee497d6d9158c749e7595a5ade706caab88da1361be4df617d46428285053	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
44b1f212-8796-43e8-8c92-cafc86f553cb	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	en	yo	yo	3e0b1564ffb7fe183e4b148a80e5d6c0ed827db23f47dc7815e73d53508b5db1	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
687620ca-aa99-4dee-aed7-de8984d0600d	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	en	hiii	hiii	22707bab1b7195e88a72e15953540b5a0315e863045ccce6a1817c3ee304b14d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
e67b753b-c9a8-4ceb-a9fb-3a12f2436882	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	en	heyo	heyo	41ad69b2cf7b0b25b61557fd2220c2ff5b297bd0482e2ace4f11a92503d464dd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
f6f7cf72-ab01-43d6-92e2-d6a3b7d1c243	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	en	hello!	hello!	a65479b987adfb2ee5ead25462f86f51aa0d8dd188cfa07c54371d78afd4f2c5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a57db2da-7aaf-406c-a3fa-d77a37ed66f6	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	en	hi there	hi there	963fd2d56e3ca918bc5d3531c68f922a689149d7836484f0318e951350105e0a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
40502b51-b71a-481f-9bc7-ca049040b581	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	en	nice to meet you	nice to meet you	29669237dfbb14fc27b4e60dd8f94c5d40e02537b78f38897c367112cd752306	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5865565e-dd26-43f2-99b5-2791834f7c0b	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	en	oh hey again	oh hey again	cf682a6ab2b47788c18de55503fb58fa37ca773d5b25c2ff569ca6a6f5c75fd1	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
509c356a-8a94-4686-8e02-225d938c8779	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	en	long time no see	long time no see	8651507e094ce441093959a88298e275e69e15da1afebabfeb7e74df65512b39	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8f8c93c0-81bb-459f-a277-7348ec38628e	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	en	just chilling	just chilling	003c2c784d3e21480f5401a665d1d1827fe8706b28dd5868710fd7674df7d6cf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
658ed373-5bb2-4131-a5d4-819003c7b1e8	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	en	grinding a bit	grinding a bit	00ce7b6327b5552c71ab8fb24ce80628f810e00e53178ed1d1937da9b75ea4af	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9d2f5b53-7c43-4dcc-906b-be11bc48ba60	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	en	walking around lol	walking around lol	fd7fd753f801b7363c7634302f97f17cf33f3e211af22131efc5495821ec35c5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
cab7661d-1579-43ea-bcc1-73a5a25e7598	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	en	just looking around	just looking around	ac66ddf26ef234c15e7b859da1cd17a581b9c99df4fa19be1db0f17e87808b84	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
7fa03570-3775-4829-8181-89635f4a5a69	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	en	taking it easy today	taking it easy today	cd29a9aa1a0fc725c61a798e954dff09d571700ac00f0e7986587492e847f8cf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1295e81d-7158-4411-9d85-1d1f66844251	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	en	around the island	around the island	ce056ce3f6bc7e9d42ef5647af3f52a271b685a4c7f4f13b51247da67a2b98c5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
35be2125-6eff-4072-a6df-67838d76d968	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	en	not far lol	not far lol	9102b812f6be6f67f7b690abe4b05e4c6d3dfbba63ac38288fec21c2fe534f23	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
86c41505-f4fa-4735-8718-9f18cefee5d9	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	en	idk just felt like it	idk just felt like it	70cc623e9ebb54ee767599888be2f9a33c647a7f270a2591470e96920e94da31	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
d7033230-9cd8-4a36-81fd-3c830e9254b9	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	en	no reason lol	no reason lol	84829d54dfea5deeead8bc1fa88c0c4695563efeedfb71d3a2b77c87d2ce86cf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
3694cd3b-1ce7-4fc6-b389-d5aa9043c8c8	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	en	wanna play together?	wanna play together?	a2b061cb18972871d96c2f5c61b24d1710a0e23781e94069c913383e89a7dc4d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
2e440a70-d017-4e03-8954-4e7d90ef5aab	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	en	anyone down for a game?	anyone down for a game?	ad8b738b247d67d79dcfabdc84f28fdb39fb24f87dd5f9a446c4258278bbcef3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
dbcf6d13-b4cf-4012-9788-85dc61b1c843	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	en	sure!	sure!	d5008d17c754a9285a5af73df16772316820ed28c97e2ac731857cec1c1998f3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
0fffda2e-9f6b-4b7d-b043-34a6ddcab531	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	en	let's go	let's go	b6bf9c08b594d4814cc65e835d77c10c98e8ebe60f3a4a4e006b1d56ecbff452	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
920a1f11-df71-46e7-a191-8f7e53718719	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	en	i'm in	i'm in	a6ef8e8e64bf9c83c1d1e076aaf8e56c8e6db8e7f0fa166cc75100e11d5b7b12	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8a2d4f88-d433-41b1-bf9a-0862ee4499bc	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	en	sounds good	sounds good	571ad4e0a2ea557efa62896341b3587d741b658f0629ee449aab51412d139fe7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
33f6a644-d744-401d-8eae-f04c6b73890e	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	en	sure, why not	sure, why not	a373052cce4f7a68740a4d840612090e377e77d6574f1629b123265203a2c585	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ad16ed3e-d40b-4304-bb83-10792b904db8	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	en	maybe later	maybe later	57cb8a3ffbd6830a6969dec5326a6dc7d44b4df67e1bd1e449a61ef4c0f14092	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8fe354db-f37f-4bca-9611-8fbaf995bc56	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	en	after this one	after this one	1ffec4ba169a240c8f7b3f3099f922e92786488c87c0f5c0902f1ffb7c21de82	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9cf156b2-8005-40bb-afec-95988fbef68f	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	en	i'll pass this time	i'll pass this time	e38caf230d5932c6931f8bc2f95b5deb62a13f161983120686cf551076845e75	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ae852957-df05-41e1-a15d-7fd51aa3b5af	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	en	nah not now	nah not now	8af41645daebe0e45003d984e7dc80cb8053687c7967686893c58e46c44a34e7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
2a5696be-ca7d-49d7-b770-e00340d7c602	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	en	this is kinda fun	this is kinda fun	69ff90faef5f3d16aa81668205631485b703e573f0400244bf2d1aa9394b7b2f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
76019d3a-c12a-4cf1-af7a-e6d99b45ce3f	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	en	one more round	one more round	f2e107ff815cce90e482706d73f8ea810adf4536d2afe5f51c9abe59f372884a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9f02b264-4bf6-4da7-b6a2-3d0f34e20d64	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	en	got lucky today	got lucky today	688d8103c26a4657004e2eb8731ad96fab4461112cf8f54798dd31c11501b1f1	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
334ff7d8-a5af-46a6-96ff-334c4cc511b6	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	en	went pretty well	went pretty well	036bda95fbf2e583a3e49c5b5bcb1d0c545bc801e081383ba964ecb861a7fc71	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
fada1d21-9fb3-4d72-b39a-b6d036a98e70	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	en	oh that thing?	oh that thing?	e2ddea88c0bc4cef752b8d60b22881e736641e95ae8c06cc8bbf5008a0b32e33	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
30df97e3-d418-4f7e-80db-0b279457c018	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	en	so how did it go?	so how did it go?	90d8f74077ba923f7613e8ea1af2abdc8975f83259dc34799e3f74211689577d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
dbd60b55-3e19-4d57-9131-f8e85bb452b4	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	en	ahh ok	ahh ok	a0f0d08ec332148f7d94cc4bc8c825e4935018d67f826be218d7fd3131bc15da	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
0dec8aac-d82e-46a2-b114-b56da72861c8	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	en	nice	nice	cb01125fee214b092dc0de43d33c925501ddd2441fa49a0a9597b7b76d06072d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
d3e1e758-ee7e-451d-944b-4a745b0e873c	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	en	lol true	lol true	64b26bd488ea397a5052cde6ed153434c0a2d79e15487d887d47d108cff26bfa	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
fa507dd5-4b86-429a-89f2-f59c4d96bd3f	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	en	i see	i see	f390b2d4a8578c137038f79785657ded128dd6c08fb4dafc8caaeaa3bd6eb218	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
f79abbfa-7ac5-4b27-b658-98c843efa93f	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	en	got it	got it	c27ac3785b2f931a7ca59d431fc6a545d2cabb6759e807a62f7cecbd0fa3905d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4d1a37c3-691c-4755-a357-0ac41fe5b75c	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	en	sorry, i don't really get it	sorry, i don't really get it	7fc117dc09b98c1be49f2c3b0a4322afbcd86dddff20d5fc5cc961046724cd0c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
15b163d7-d986-42d1-bc0d-96076b691bb7	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	en	english pls?	english pls?	75cf843450934d11565ca0b3363a2d115aec11f27201fda06d9b3c301b7cac25	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
521f12d2-ee71-4d86-8785-2032ac21feb9	UNKNOWN	LANG_CLARIFY	polite	[]	[]	stranger	[]	en	sorry, i didn't catch that	sorry, i didn't catch that	fb88ba76371d85768934f593c17e8dae5dc1c9d43f16958d0b87389fc6d2053f	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
cc592e41-a02c-4a3f-8b6a-9d2d61c6642a	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ja	ん?	ん?	67f4b60e0ba361d97adbb64e1c8d828fde74486107f0a74aed33b8f232639ef8	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
de42325b-89b0-4c7d-aaa0-ae4a2ed8652b	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ja	なになに	なになに	30091969a9199f1a1062568a4f3a54db2d064e5580135654f682963b46023589	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ec15e3b3-58f7-48e4-b65e-1a32c604f67d	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	ja	いるよー	いるよー	af7bc9e6eceaba968fc0f3bf4e12e41a4339a37f589d99a59e19209285138430	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
538ebe85-cfb9-432c-9a9c-994658ba855e	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ja	はい?	はい?	03935018390dbdaeaadea770f2dbc80b7a5614a5cfc8adbfb0112bf6ad4702eb	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4857e29d-6c90-4dc1-a911-ad536aeece87	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	ja	どうしました?	どうしました?	66ff76b47b5b1b529aace7393187f93526069912a45a0e3f9487306c33fc2f9d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4c41cfa5-da8c-4ddc-bd4a-34f850595b02	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	ja	ちょっと待って	ちょっと待って	1b764b337c253ed21168385b5b5a543de28899a1ac82f6599adbac90bf344c7a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5e1f3e4d-2186-4c38-a721-8d4ae1104955	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	ja	今ちょい忙しい	今ちょい忙しい	7064b32029a068a7624dcad523b956a4a6becdb1242c41740e2b1e1077002204	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1e1e4348-1c82-4bcc-9505-509cd88b7300	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ja	やっほー	やっほー	6023a07072834c2ec865056e84e5bfdcff881e8074f2605d4a2f92eacffb1289	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4038d62b-e825-4012-8bd9-2c5403f282cf	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ja	おつー	おつー	09ffb9b0c47cf77dee315eceac2047c3e8cdfb54da3debdb4c5e4604cff99098	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
dcc9bf87-e0ef-4f89-82d5-708333f189b7	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	ja	こんちゃ	こんちゃ	d16d685f8726dfe5cbfb612787f46842133cdc2d4c54c4def5750adf0db432d9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
031e0fe4-b524-45ec-a094-4e9375db9269	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ja	こんにちは!	こんにちは!	dd4fd8e6c1b99f8665c8c239f6c32fac341641c047c1704079d2deb67338c13d	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
d01b096f-3721-4580-b0ba-51603103f1e7	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	ja	はじめまして	はじめまして	6315d15fbe0693b6b8a0a8071ec1f5fb9dac599cd09f1de002879453f2e92626	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
bb1c5929-bd48-4f61-b602-a92ecc2e158d	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	ja	お、また会ったね	お、また会ったね	2911d7a0631623f23578b502e153f61ccec40a93edc8e0ec77f0637b020088f6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
6be63c0a-9da0-441c-9bb2-62a9edc25723	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	ja	久しぶり!	久しぶり!	a8f65d15d78c0b0614294dbafd066ed2538a1e3ab31809b26e540fba22e2b602	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
6fee053d-9846-4c03-88ad-7811215ef806	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	ja	ぶらぶらしてる	ぶらぶらしてる	0870c054958fe48712716c7aeafb25c0a880db164e070485740be6fa95ab9057	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
2c8e0da4-f62a-41cc-90b8-7df07ea72e6c	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	ja	ちょっと稼いでる	ちょっと稼いでる	a023f0cd4a1b8108904a4ddac1c0dbe51c9afbb43ead57886bcb05c6187e6299	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
d6021151-c2af-45fc-b92f-3513c5f2548c	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	ja	散歩してます	散歩してます	59963ddaeb69ad491b6b2f837c9e22975119c9e60906af6359948606ce2589d5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
eed8f317-80d6-4ba2-9846-0c43102524b7	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	ja	のんびりしてます	のんびりしてます	f4da2553be7e80264f3cf911b1357ca8e29a7aaab27a8538b6d9efc0f44eaef5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
84bb677f-f264-49d1-bec7-cee79b318e16	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	ja	島のどこか笑	島のどこか笑	7343b6981924186a5be3b0e29ae6b4e06361589622d3c75f0172484474ac99e6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5c7d15df-9c3c-4dc5-9f12-911856f6d930	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	ja	わりと近くだよ	わりと近くだよ	4f71db8acd04a7cff868c822070d492c8bd68056ceb00048f9ed56d81fbd9c87	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
eb4c1c20-2752-47bc-837c-2637ad18f610	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	ja	なんとなく笑	なんとなく笑	ad859569b9875a51447c30ad0224b795e2bec759c6ba41f87c60f1ba424b219b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9656de28-6fd7-42cd-bf9f-8acecc816524	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	ja	特に理由はないよ	特に理由はないよ	e31a512b7444182c6cecc24ed72dc3e23acf6f42a67fd79cbf53f2939ed6413b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
df9089a2-1653-4c1f-a9e2-74b5072d9587	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	ja	一緒にやらない?	一緒にやらない?	fd492ec0eee9aebee062620f0b5a4132922cf8fde09cc380169aa27dd4da0f81	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
dd928252-b7da-4def-8636-984faf4b8c64	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	ja	誰か一緒に行こ	誰か一緒に行こ	f9d465ff5cc4436c3e0b20dcbc3b2e80db2d152f4cae3d8cc0ac87d20e455d0e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
28e1445c-b763-4490-a791-737f6f137984	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ja	いいよー	いいよー	cb54c2895c4273a0d2cc304d8e8945375179f6910574e8784b754de8f293d766	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
35c63688-2721-4acd-a62e-6a79177ec1c6	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ja	行く行く	行く行く	de5aa6163a5cb9892c77e39714e7f4035bb6c468de8db090c86cda4d30d75572	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
32a24497-516f-47e6-8f6f-468a29fdd770	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	ja	おけ	おけ	49c29954f8512a7a252d5ae40b0b607b81c1de125c4e99a7551846dfc0beeac4	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
3008912d-a4c1-4e1e-9b38-2c569a82889f	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	ja	いいですね	いいですね	a54a0c4f3686bf61b6b7964fe9090d3f4f36e37fa8a4f51427c18ef823dcda6e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5e30ba6c-5291-4a51-b834-392d4fee5716	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	ja	ぜひ!	ぜひ!	87c5f718cbbaf3718927fd9d7f769a5fbde50dee947ac631b6e94e115ab0b4de	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1d3e509f-8515-41d1-a28f-be9ef2cd4164	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	ja	また後でね	また後でね	69d07ecca0f0c4aeec999d7c7cdfc620cd07fd9e5fe11f9f637af50fd33b2715	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5095f9e8-bf87-4622-b80f-d8114fb81c9b	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	ja	これ終わったら	これ終わったら	4b7f63faaad6e4d45e0e1a97f76b384bb46a695741367dc2fcd0316c3f89816b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
afbebeb2-7691-4fb7-9952-3c328f012888	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	ja	今回はパス	今回はパス	391f552be657ab67cba26defed85517c3e5d616bebc27b85f0372fc121cf6981	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ec3e98c3-af05-486b-afac-06a7d99a6618	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	ja	ごめん今日はやめとく	ごめん今日はやめとく	5158b874701fc451dda49e8baf164d73b10325146e1ac57f64388f69e1a0f098	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
30e41271-a8fa-4395-93de-87d60066587a	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	ja	これ地味に楽しい	これ地味に楽しい	413a6c43293ed94dfb3f49fb82642740b2ceab486e336ff5b7a858d6f1d3261e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
6903648b-58a6-4110-82b2-992bbdb93e73	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	ja	もう一回だけ	もう一回だけ	b100f3ff00323bac418aa924296a2dc829f9c1d6b184051767c22fe2332b0b08	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ad0c5e1a-7e24-4b93-8bd0-567fba1d2015	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	ja	今日ついてる	今日ついてる	3102bc4629479f53722bb1231a7809ddeb467dfdd7b097804501b38c7824296c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
6f15a908-4939-484b-8027-aa35ed40a1e3	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	ja	さっきうまくいった	さっきうまくいった	fd413c93b1ddfffe979300836b866d8276066a6d3e242b51d00e114e087b9d67	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
cdf9e962-5e48-470d-b6c3-96aac8c68b2f	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	ja	あ、あれのこと?	あ、あれのこと?	30cda75626ba4b90438edfdb738085be1e652b6d5a048a2deaf656067cd5325c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b89e1ada-11dc-4078-8662-3aa2ad75fccb	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	ja	で、どうなった?	で、どうなった?	627dd5d511b604707acb1f54f220a57987e81c239dfb6b22e0610b23ed94b0a7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9a584c7a-f062-4cc7-9524-e3bd43e1233c	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ja	なるほど	なるほど	95f9358dc3adb6271ea391b425f6565202f5141e00d88d6be6701ff5c32c6d26	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
be7f60d8-afe9-4174-8061-0f7c2e7ac2df	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ja	たしかに	たしかに	6d97d7157d872053d7f660acd82ead2175c587fdd6bc31be38552335ca7c7f52	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8a351e4f-e22a-4f92-9d9b-1a77ad82a4c8	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	ja	へー	へー	b23007073c2201298939e3c09c02753b52035b4cf49070fac055999356d44d91	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
778504a3-00b4-40e3-a42f-ff77805549a5	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	ja	そうなんですね	そうなんですね	b960a45f47c6cd1e0da1b053e66d9be0ad3847ef83c544b62ca02d347d2f4ec9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
3e0566e3-6cca-4748-b2f9-22e840588e35	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	ja	わかりました	わかりました	31810247d539c6bb96bbb903ea0059e6870cc69dff91cf4fe8ede1964030c4ab	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a1417fdf-0980-4df8-8a0a-bde96c03a342	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	ja	ごめん、よくわからない	ごめん、よくわからない	51de3ae66bd3f24e33f06a161c91e650fb5744aeb63d95f7a54cc66e8ca35591	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1fc75f48-166b-45c0-9207-6acd8e200f22	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	ja	日本語でもいい?	日本語でもいい?	b3980e12a83e6c2454f9aea6cd7220b2b5fe9f146a8a37d5a3148fe7bf71a7c9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5467051a-5aea-4249-abc0-66bf03317a09	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	zh	嗯?	嗯?	72c529979d56e087e59f67c9dcf8055860844afef32bfa4a2a2d021b7265b22e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ac33208f-3659-4101-bc4e-83ac70f8926b	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	zh	在呢	在呢	6a487fd1780efc6fa0f959a3ecfd624f2e7facca5e4d52ef253c0885238fc972	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
62c56299-5df5-4a87-8a60-55658842e1c8	CALL_NAME	CALL_ACK_READY	casual	[]	[]	stranger	[]	zh	咋了	咋了	90bd991a4070f98d0fb0e899b1dc3edb59f9e78313121ef1fa9d18ded83c48c5	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
e4eeadeb-c964-49b4-aaa8-e8bdf9ef3ae8	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	zh	你好,有事吗?	你好,有事吗?	f5e7b3c2433fc32f91a813a23824b243572f5502e8d918bc1077acda064f0bb3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
f355c09c-98c0-4afe-b747-573b8200cc07	CALL_NAME	CALL_ACK_READY	polite	[]	[]	stranger	[]	zh	在的	在的	764968bcde5f503974e570ad9ffc316f140b6642d9e38f69521c8c74d089fdc9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
53f9b964-7ce7-4dfd-bc83-a7cb4725407b	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	zh	等一下哈	等一下哈	5d8ae1580b148075a059b72dfeb6eb91209342a7bcc0557c7465693f37b65223	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
eccd3220-bc30-4a40-abeb-875e985b6a0e	CALL_NAME	CALL_ACK_BUSY	casual	[]	[]	stranger	["busy"]	zh	我先忙一会	我先忙一会	5265c4518f59fd4dae75f80a92b14749c2027263f6604a99a0eab7274f7ac835	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
9880e95e-d51b-48cc-a403-a4b66327f636	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	zh	嗨~	嗨~	6aca64bf21fb87f8e76e6fe8780164ca67daafb3a5f8bef0da6b80baf7e64624	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
43782198-f235-44f6-9bec-c9fd3c9e7972	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	zh	哈喽	哈喽	b2056a20687ee2f9ef35038a2551a2b08fc051fdb3bd2e24b5ee13718ed027ea	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
88b8bb8f-7d25-48b7-8502-45183892a0cc	GREETING	GREET_HELLO	casual	[]	[]	stranger	[]	zh	来啦	来啦	fa2b001c56b1043055528719aca369f2ac23092a96065008ef36173e49267a6e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
189b6f62-0092-4d38-a198-c8e023529394	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	zh	你好!	你好!	830684df62412dbdf2a624db9db1fb73a4ca881d7349ca8205a3acf155bd47f9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ef9111bd-ff88-496d-8230-eb2d8806cd20	GREETING	GREET_HELLO	polite	[]	[]	stranger	[]	zh	很高兴认识你	很高兴认识你	2b8b0b98a1f86f0a8e62b98b2f6af8ef37759ffd605830a6303666bdb333796c	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
158af7e4-b50b-4fc6-8cf6-a53170b3c04c	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	zh	又见面啦	又见面啦	ea474e8255e1c8c1c236d97e4dffc702058360af0550ed141d53e7eae808110b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8110b0f3-8d60-4776-a455-5222850ab348	GREETING	GREET_BACK	casual	[]	[]	acquaintance	[]	zh	好久不见	好久不见	5b8075dc02a9736747245cf9675d37323bdce9a615fd126d7faa4a14ce88fa77	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
d2d4f9d5-4479-448d-8e4a-f84f9f260916	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	zh	随便逛逛	随便逛逛	7bb7d263cd787019d3cae4bf49395eb965aa392e011bb78e794d051a0815e1e7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
fe5cfa82-d57f-4e9b-9f93-6bedd39aa44f	WHAT_DOING	DOING_VAGUE	casual	[]	[]	stranger	[]	zh	在攒钱呢	在攒钱呢	f8b5eaa0b42a76a669603a3481e9ae0be838e208598938b38e31a149eb91672a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1d4add3b-2c9f-4110-a9ee-7de70b01e53c	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	zh	在岛上散步	在岛上散步	41cbd461c5772a88655297b14a4c8a0d254ba9419b701fc09322dbd730ee9626	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
87aa3d9f-84b3-444e-b582-b67f3cd6aa19	WHAT_DOING	DOING_VAGUE	polite	[]	[]	stranger	[]	zh	今天比较悠闲	今天比较悠闲	fe41e90dc34a828fbeb013625589a045619deb20aafbac77e08b6bef5cba79bd	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b79af812-9e24-46b2-8397-022b46a5cffe	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	zh	就在岛上哈哈	就在岛上哈哈	754789901b0d62cb04ffbbe86556060e956b2232f42d91a3771dad61ee8d8042	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
7ffae55f-d590-49a2-a14a-36ac212329db	WHERE_ARE_YOU	WHERE_VAGUE	casual	[]	[]	stranger	[]	zh	离你不远	离你不远	879891014544db2bcee64ded17f366a04162c61c7b9f9266e920b0d337b934a7	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b6e1d43b-291a-4e99-930c-d82ac1bbb4c2	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	zh	就是想玩哈哈	就是想玩哈哈	539cb1000d940c4397c2bde64d02f3426e0d05ece58b2699ff2812e779e9ccd4	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
09dc22c7-23e5-409b-be79-ae7f04959941	WHY	WHY_SHRUG	casual	[]	[]	stranger	[]	zh	没啥原因	没啥原因	fd1c4a1a2af8130f4be08473e995ffb4e84ce42e2cb346e09e63a5827bc73275	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
108f8ea2-e261-42b7-a71e-9431d84e44d2	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	zh	一起玩吗?	一起玩吗?	6b1f31ea940e6ac657ce0dcb61ad675d42765fe0a0ae01ebab9a15d00af4df1a	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5136caeb-bda2-49ac-8866-0773c3fbd43a	INVITE	INVITE_OFFER	casual	[]	[]	stranger	[]	zh	有人一起去吗	有人一起去吗	ec3a6ecfe3efe0125b312741aadd644add26f4b888857153e51ecc8144a90140	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
561daae7-7fa1-4ef9-b295-b243e14d1208	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	zh	好啊	好啊	cbecb1684b79b9e393871264bf65bda8e08406fe76276c229c2375ab5b93259b	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b8c06ee4-844d-4803-b031-188c48eb687b	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	zh	走起	走起	e235653a62a184a7e4570d8d79f3cfadb61c4db52b5f7bdd1943a67326934dc9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4a286c68-0b46-41fe-abef-cb28016048de	INVITE_ACCEPT	INVITE_YES	casual	[]	[]	stranger	[]	zh	可以可以	可以可以	e4be76b79742100891b60d81f1f4b3b14b93d50592376fdcfd4c6d95824c167e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
4271a6e0-7d50-489c-b385-5b1d347563bf	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	zh	好的,一起吧	好的,一起吧	7c22fbf64819c77a7816fabbd3ad78a7a0c525d53668877e8e651d2c6ba05c68	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a6bc918d-42b6-4d70-9e91-cf1757454f6b	INVITE_ACCEPT	INVITE_YES	polite	[]	[]	stranger	[]	zh	没问题	没问题	3dd232be97061810a52dcbc16069bd3adadc9e762ff51fa41923ce6665b1c911	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b3bba1af-0de8-45bc-a0f3-6b9f5e1fe79d	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	zh	等会儿吧	等会儿吧	efa4a0f2f8e64937c528d6ac3b22e3da3df4a75e95e019064eee14d09f4fb9d0	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
49bc4456-b926-4708-8be9-ddde4f1dfc49	INVITE_DECLINE	INVITE_LATER	casual	[]	[]	stranger	[]	zh	这局完了再说	这局完了再说	3b9c30bb7531f6ac6c5a34b6d1e474ad3b1814d2f3189c2a3f82ed66c7951810	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
8330475e-dac2-4587-9b8f-9dfd9e4db0e1	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	zh	这次就不了	这次就不了	2976133fbe786b545d25c008530f61e19df03df55e291ef307b60f3e6a91766e	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
bcbb9ac3-e845-4aa5-8c7d-c3ae69737be1	INVITE_DECLINE	INVITE_NO	casual	[]	[]	stranger	[]	zh	今天先算了	今天先算了	fc40d802f01dc93633d9f0e150fb7b78ddb890c58bf2ad649026cf3efabb2754	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
2f28a804-df7b-4203-b18e-89531786388b	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	zh	这个还挺好玩	这个还挺好玩	5387f35ecbf1f54d644697c626456124cf01712b48f317c3a624e1a956430828	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
04f56eb4-c851-4530-b780-8e4c1b8eafdf	ACTIVITY_COMMENT	ACTIVITY_GENERIC	casual	[]	[]	stranger	[]	zh	再来一局	再来一局	c6e941cf0d5aa501d5a6a65ae86edd8842a6d5983e4795f1d898e014f0078b35	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
ce70c48c-3e01-4c00-9f6f-8e959fe8c71c	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	zh	今天运气不错	今天运气不错	3abe5d882184f9b3814714d22674e67c87aad5bfffddae0406a13eadd2318da4	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
5a696d1d-928a-4d24-9e9b-b0376b230eac	RECENT_EVENT	RECENT_GOOD	casual	[]	[]	stranger	["after_success"]	zh	刚才挺顺的	刚才挺顺的	3a7091629132248460943b26ba2cfe24d8cc596ff639e52b374938114e287a73	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
884e820c-d9f5-4dce-9fd9-da34d4125dd1	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	zh	你说那个啊?	你说那个啊?	bc99fdfd7b43b8a080ea4bb32463d213731ebffab5bae20a83ea77d030cd55ec	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
f1f275a9-fbc1-4a14-96af-c3c382c79e46	FOLLOW_UP	FOLLOW_CONTINUE	casual	[]	[]	stranger	[]	zh	后来怎么样了?	后来怎么样了?	44249f94512dbd421e8f755d496b5bd81b008abf4d0ed933d8c867e1423d1a07	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b24dd673-b0bf-476a-9eaa-7a0af170a89f	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	zh	原来如此	原来如此	db4523fa93eeeed82578f9f19ca29f13b8b99adf1ba4ecafd8a5b8be706378c3	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
0d212485-c53d-4988-b36b-21e654dd7780	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	zh	确实	确实	06a400ae32d8e5393e25ae759722a1d917b9237bc6f69de80f11163088b8b1b9	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
c18f7252-f3db-40ab-a9d3-30ae33625c7f	ACKNOWLEDGE	ACK_SHORT	casual	[]	[]	stranger	[]	zh	哈哈好	哈哈好	e46c97299407f6a2a2e8e8fa6806430490e31fdd3c7548b9d2bbc863fc458dc1	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
3d129be0-0a5b-44bd-a960-acf222110f0e	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	zh	明白了	明白了	66d33b442c6f03c141c936f9cbd40d5186c9b2b59f5e687d0ba07a36b74d8bbf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a19575c1-053c-42f2-abf7-d4509dc55b32	ACKNOWLEDGE	ACK_SHORT	polite	[]	[]	stranger	[]	zh	这样啊	这样啊	f5a315182a8766574a6d6e0c3a6e11a010401c1ec36f18936d3f2f4eb5525784	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
011bc472-e105-42ce-8f9c-2dd919a8578c	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	zh	不好意思,没太懂	不好意思,没太懂	e64649b3c8164346d5baaa9b3c00f609167afaeda907c3ffda510cc6553ef3cf	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
dc94ff7f-81d5-485e-8a2c-19afed94ae56	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	zh	可以说中文吗?	可以说中文吗?	c46c284cadb14c6a6f63d315a306661a982b128cc462165560962b775d79d7e6	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
1ad67e96-afea-42a5-9601-dd29d90b1d68	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	ko	앗 그 말은 잘 몰라 ㅠ	앗 그 말은 잘 몰라 ㅠ	069bdf1fdb20162bbeb82ff3574d234c5077f76b445f72b20470dd6c5d4778c2	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
a09052df-03cc-4b9c-8ab7-b041370c0deb	UNKNOWN	LANG_CLARIFY	casual	[]	[]	stranger	[]	ko	한국어로 말해 줄래?	한국어로 말해 줄래?	7d5acc95c124edd422246dc554b60ee9186adc557ed694633a772fe7dfbfe950	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
424a5e46-bf3f-40e4-bf77-12ef78a3d7fc	UNKNOWN	LANG_CLARIFY	polite	[]	[]	stranger	[]	ko	죄송해요 그 말은 잘 몰라요	죄송해요 그 말은 잘 몰라요	b36f4240be27cf545761d65df095fc70a17ab17ebb45f7259c754040eb0f7338	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
c54443b2-fb90-42ec-a758-5ea90c748c39	UNKNOWN	LANG_CLARIFY	polite	[]	[]	stranger	[]	ko	한국어로 말씀해 주실래요?	한국어로 말씀해 주실래요?	d1d2a5e272330a7b3e3e7737c5f892ad63a78b23bf3f3e944557abc8eea58a09	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
b3d9ec83-35a7-43b3-b3d5-22dc8cb0ca2d	UNKNOWN	LANG_CLARIFY	terse	[]	[]	stranger	[]	ko	? 잘 모르겠어	? 잘 모르겠어	87e4ab515a72cd415c8d2cd23569597bb19df874dd92b26bf5a9a09c5b0a6246	85	seed	\N	t	approved	\N	\N	\N	\N	\N	2026-11-18 11:16:14.050797+09	2026-11-18 11:16:14.050797+09
\.


--
-- Data for Name: agent_utterance_usage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_utterance_usage (id, agent_player_id, counterpart_player_id, template_id, intent, meaning_group, rendered_text, conversation_id, message_id, used_at) FROM stdin;
\.


--
-- Data for Name: agent_workforce; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.agent_workforce (id, mode, target_online, shift_hours, updated_by, updated_at, population_target, fixed_on_minute, fixed_off_minute, settings_version) FROM stdin;
1	auto	150	3	\N	2026-11-18 11:16:14.405789+09	150	540	1320	1
\.


--
-- Data for Name: analytics_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.analytics_events (event_id, event_name, source, stage, actor_hash, job_id, duration_ms, failure_code, dedup_key, client_event_id, occurred_at) FROM stdin;
\.


--
-- Data for Name: announcements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.announcements (id, kind, title, body, starts_at, ends_at, announced_at, cancelled_at, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: asset_files; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.asset_files (id, asset_id, uploaded_file_id, file_role, created_at) FROM stdin;
\.


--
-- Data for Name: asset_licenses; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.asset_licenses (id, trade_id, design_version_id, player_id, license_type, created_at) FROM stdin;
\.


--
-- Data for Name: asset_style_profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.asset_style_profiles (id, code, version, shader_config_json, material_config_json, palette_config_json, status, created_at) FROM stdin;
1befc994-be99-46dd-9c6f-31d0f91099c2	seoul-island	1	{"steps": 3, "outline": true, "shading": "toon", "outlineWidthPx": 2}	{"doubleSided": false, "metallicFactor": 0.0, "roughnessFactor": 0.85}	{"clampSaturation": 0.82, "clampLightnessMax": 0.94, "clampLightnessMin": 0.18}	ACTIVE	2026-11-18 11:16:04.500823+09
\.


--
-- Data for Name: asset_transfers; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.asset_transfers (id, asset_id, from_player_id, to_player_id, transfer_type, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: attendance_claims; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.attendance_claims (player_id, claim_date, day, coins, item_code, title_code, created_at) FROM stdin;
\.


--
-- Data for Name: auth_identities; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.auth_identities (id, account_id, provider, provider_subject, password_hash, last_login_at, created_at) FROM stdin;
\.


--
-- Data for Name: battle_artworks; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.battle_artworks (player_id, category_id, revision, art_data, updated_at) FROM stdin;
\.


--
-- Data for Name: battle_matches; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.battle_matches (id, rule_version, server_run_id, status, started_at, finished_at, game_mode, humans, elapsed_seconds, end_reason, ended_by, simulated) FROM stdin;
\.


--
-- Data for Name: battle_practice_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.battle_practice_results (match_id, player_id, difficulty, placement, participants, kills, damage, survived, engaged, left_match, finished_at, match_elapsed_seconds) FROM stdin;
\.


--
-- Data for Name: battle_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.battle_results (match_id, player_id, placement, kills, damage, survived, left_match, engaged) FROM stdin;
\.


--
-- Data for Name: boat_aquarium_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.boat_aquarium_events (id, player_id, action, outcome, code, created_at) FROM stdin;
\.


--
-- Data for Name: business_missions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_missions (business_id, week_start, code, progress, target, attempts, done_at) FROM stdin;
\.


--
-- Data for Name: business_operations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_operations (id, actor_player_id, operation_type, idempotency_key, request_hash, status, response_status, response_body_json, created_at, completed_at) FROM stdin;
\.


--
-- Data for Name: business_profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_profiles (id, player_id, sector, status, registration_fee, registered_at, closed_at, business_operation_id, site_property_id, equipment_level, reputation, investment_total) FROM stdin;
\.


--
-- Data for Name: business_reputation_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_reputation_events (id, business_id, settlement_id, reason, delta, reputation_after, created_at) FROM stdin;
\.


--
-- Data for Name: business_settlements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_settlements (id, business_id, player_id, sector, week_start, period_start, period_end, sales_count, contract_target, contract_met, inventory, revenue, bonus, operating_cost, penalty, tax, net_profit, coin_delta, balance_after, business_operation_id, created_at, tax_basis, stock_sold, stock_value, markup, packaging_cost, profit_cap_cut, sales_cap, reputation_after, v2) FROM stdin;
\.


--
-- Data for Name: business_stock; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.business_stock (id, business_id, player_id, item_code, source_id, qty, sold_qty, discarded_qty, unit_value, delivered_at, business_operation_id) FROM stdin;
\.


--
-- Data for Name: campaign_recipients; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.campaign_recipients (campaign_id, player_id, status, skip_reason, transaction_id, paid_at) FROM stdin;
\.


--
-- Data for Name: casino_blackjack_members; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_blackjack_members (room_id, player_id, seat_no, join_order, joined_at, window_id, window_open, window_seen_at) FROM stdin;
\.


--
-- Data for Name: casino_blackjack_rooms; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_blackjack_rooms (id, room_name, password_hash, active, phase, round_no, updated_at, created_at, solo) FROM stdin;
\.


--
-- Data for Name: casino_blackjack_round_bots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_blackjack_round_bots (round_id, seat_no, nickname, wager, cards, status, payout) FROM stdin;
\.


--
-- Data for Name: casino_blackjack_round_players; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_blackjack_round_players (round_id, player_id, seat_no, wager, cards, status, payout, bet_operation_id, settlement_operation_id, settled_at) FROM stdin;
\.


--
-- Data for Name: casino_blackjack_rounds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_blackjack_rounds (id, room_id, round_no, phase, deck_cards, dealer_cards, turn_player_id, deadline_at, completed_at, created_at, currency) FROM stdin;
\.


--
-- Data for Name: casino_chip_spins; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_chip_spins (id, player_id, business_operation_id, reel_a, reel_b, reel_c, wager, payout, chip_balance_after, created_at) FROM stdin;
\.


--
-- Data for Name: casino_escrows; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_escrows (id, idempotency_key, game, table_id, player_id, session_id, instance, buy_in, buy_in_chips, confirmed_chips, status, final_chips, payout, created_at, updated_at, settled_at, currency, poker_coin_fee) FROM stdin;
\.


--
-- Data for Name: casino_lounge_ledger; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_lounge_ledger (id, player_id, round_id, operation_id, reason, amount, balance_after, grant_date, created_at) FROM stdin;
\.


--
-- Data for Name: casino_lounge_rounds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_lounge_rounds (id, player_id, game, state, data_json, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: casino_lounge_wallets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_lounge_wallets (player_id, balance, last_grant_date, created_at) FROM stdin;
\.


--
-- Data for Name: casino_roulette_members; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_members (room_id, player_id, seat_no, join_order, ready_at, joined_at) FROM stdin;
\.


--
-- Data for Name: casino_roulette_presence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_presence (player_id, seat_no, expires_at) FROM stdin;
\.


--
-- Data for Name: casino_roulette_rooms; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_rooms (id, machine_code, phase, round_no, created_at, updated_at, room_name, password_hash, active) FROM stdin;
78928925-4623-4e72-91b7-7555d640b704	gangwon-left-center	START	0	2026-11-18 11:16:06.392248+09	2026-11-18 11:16:06.392248+09	크림슨 룰렛	\N	f
\.


--
-- Data for Name: casino_roulette_round_players; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_round_players (id, round_id, player_id, wager, bet_operation_id, bet_at, bet_completed_at, payout, settlement_operation_id, settled_at) FROM stdin;
\.


--
-- Data for Name: casino_roulette_rounds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_rounds (id, room_id, round_no, phase, betting_started_at, betting_deadline_at, winning_segment, multiplier, spun_at) FROM stdin;
\.


--
-- Data for Name: casino_roulette_warnings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_warnings (id, round_id, player_id, warned_at, blocked_until) FROM stdin;
\.


--
-- Data for Name: casino_roulette_wheel; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_wheel (id, round_no) FROM stdin;
1	0
\.


--
-- Data for Name: casino_roulette_wheel_bets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_wheel_bets (round_id, player_id, amount, payout, bet_operation_id, settlement_operation_id) FROM stdin;
\.


--
-- Data for Name: casino_roulette_wheel_rounds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_roulette_wheel_rounds (id, round_no, started_at, betting_closes_at, result_at, next_round_at, segment, multiplier, settled_at) FROM stdin;
\.


--
-- Data for Name: casino_spins; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_spins (id, player_id, business_operation_id, reel_a, reel_b, reel_c, wager, payout, created_at) FROM stdin;
\.


--
-- Data for Name: casino_wallet_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.casino_wallet_migrations (player_id, inventory_chips, lounge_chips, balance_after, migrated_at) FROM stdin;
\.


--
-- Data for Name: coin_transactions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.coin_transactions (id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at) FROM stdin;
\.


--
-- Data for Name: collectible_spawns; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.collectible_spawns (id, spawn_code, item_definition_id, "position", respawn_seconds, active) FROM stdin;
10000000-0000-0000-0000-000000000001	FRUIT_01	00000000-0000-0000-0000-000000000002	{"x": 63.64, "y": 0, "z": -28.49}	300	t
10000000-0000-0000-0000-000000000002	FRUIT_02	00000000-0000-0000-0000-000000000002	{"x": 61.87, "y": 0, "z": -26.06}	300	t
10000000-0000-0000-0000-000000000003	FRUIT_03	00000000-0000-0000-0000-000000000002	{"x": 59, "y": 0, "z": -25.13}	300	t
10000000-0000-0000-0000-000000000004	FRUIT_04	00000000-0000-0000-0000-000000000002	{"x": 56.13, "y": 0, "z": -26.06}	300	t
10000000-0000-0000-0000-000000000005	FRUIT_05	00000000-0000-0000-0000-000000000002	{"x": 54.36, "y": 0, "z": -28.49}	300	t
10000000-0000-0000-0000-000000000006	FRUIT_06	00000000-0000-0000-0000-000000000002	{"x": 54.36, "y": 0, "z": -31.51}	300	t
10000000-0000-0000-0000-000000000007	FRUIT_07	00000000-0000-0000-0000-000000000002	{"x": 56.13, "y": 0, "z": -33.94}	300	t
10000000-0000-0000-0000-000000000008	FRUIT_08	00000000-0000-0000-0000-000000000002	{"x": 59, "y": 0, "z": -34.88}	300	t
10000000-0000-0000-0000-000000000009	FRUIT_09	00000000-0000-0000-0000-000000000002	{"x": 61.87, "y": 0, "z": -33.94}	300	t
10000000-0000-0000-0000-000000000010	FRUIT_10	00000000-0000-0000-0000-000000000002	{"x": 63.64, "y": 0, "z": -31.51}	300	t
\.


--
-- Data for Name: content_passport_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.content_passport_items (code, area, title, objective, evidence_source, required, sort_order) FROM stdin;
MOVE_SUBWAY	MOVE	지하철 타기	2호선을 타고 다른 역에서 내리기	main_story_step_completions:SUBWAY_RIDE	t	10
MOVE_TAXI	MOVE	택시 타기	택시 앱으로 택시를 불러 목적지까지 가기	coin_transactions:TAXI_FARE	t	20
LIFE_DELIVERY	LIFE	배달 완료	배달 의뢰를 끝내고 급여 받기	coin_transactions:QUEST_REWARD	t	30
LIFE_FISH_SALE	LIFE	물고기 팔기	잡은 물고기를 노량진 수산시장에 팔기	coin_transactions:FISH_SALE	t	40
LIFE_FARM_SALE	LIFE	작물 팔기	직접 키운 작물을 농부의마켓에 팔기	coin_transactions:FARM_CROP_SELL	t	50
MINIGAME_THREE	MINIGAME	C급 미니게임 3종	서로 다른 C급 미니게임 세 가지를 끝까지 하기	minigame_runs:ACCEPTED	t	60
DRIVE_KART	DRIVE	카트 완주	카트 레이스를 한 번 완주하기	kart_races|kart_room_results:NOT_DNF	t	70
DRIVE_RACE	DRIVE	레이싱 완주	레이싱 센터 레이스를 한 번 완주하기	racing_results:NOT_DNF	t	80
DRIVE_F1	DRIVE	F1 체험	F1 트랙에서 검증된 랩을 한 번 기록하기	f1_race_laps:VERIFIED	t	90
SOCIAL_MATCH	SOCIAL	오리배 · 축구 한 판	오리배나 축구 경기를 끝까지 마치기	duckboat_room_results|soccer_match_results	t	100
COMBAT_SURVIVAL	COMBAT	서바이벌 한 판	서바이벌을 잠수 없이 끝까지 하기	survival_run_players:ELIGIBLE	t	110
ECONOMY_MARKET	ECONOMY	장터 판매	장터에 물건을 올려 다른 주민에게 팔기	coin_transactions:MARKET_SELL	t	150
ECONOMY_PROPERTY	ECONOMY	부동산 수입 받기	내 부동산의 수익을 한 번 수령하기	coin_transactions:PROPERTY_INCOME	t	160
EXPLORE_LANDMARKS	EXPLORE	서울섬 명소 10곳	지도에 나오는 명소를 10곳 이상 직접 발견하기	player_place_discoveries	t	170
COMBAT_BATTLE	COMBAT	배틀로얄 한 판	배틀로얄을 잠수 없이 끝까지 마치기 (혼자면 봇 연습 경기 보통 이상도 인정)	battle_results|battle_practice_results:ENGAGED	t	120
COOP_ONE	COOP	협동 한 판	협동 건설에 기여하거나 협동 서바이벌을 잠수 없이 끝내기 (혼자 시작 가능)	coop_session_results|survival_runs:coop	t	130
CASINO_TRY	CASINO	카지노 체험	슬롯 · 블랙잭 · 룰렛 · 포커 중 한 판 해 보기 (잃어도 인정)	casino_spins|casino_*_round_players|casino_escrows:poker	t	140
STYLE_HAIR	STYLE	미용실 가기	홍대 미용실에서 헤어 하나 사기 (동물 캐릭터는 성형외과 눈 · 코 · 입도 인정)	customization_stock:hair|face	t	180
STYLE_OUTFIT	STYLE	옷가게 쇼핑	성수 옷가게에서 옷이나 소품 하나 사기	customization_stock:outfit	t	190
STYLE_HOME	STYLE	집 꾸미기	내 집에 가구를 놓거나 논현 홈데코에서 벽지 · 바닥 · 문을 바꾸기	placed_assets|business_operations:HOME_*	t	200
\.


--
-- Data for Name: content_reports; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.content_reports (id, reporter_player_id, design_version_id, reason, status, created_at) FROM stdin;
\.


--
-- Data for Name: content_taste_uses; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.content_taste_uses (player_id, content_key, taste_day, run_id, used_at) FROM stdin;
\.


--
-- Data for Name: content_versions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.content_versions (id, version, status, published_at, created_at) FROM stdin;
00000000-0000-0000-0000-000000000001	mvp2-v1	PUBLISHED	\N	2026-11-18 11:16:04.296417+09
d66185e1-517f-4909-a47b-58601794e4bd	2026.10-mvp3	PUBLISHED	2026-11-18 11:16:04.500823+09	2026-11-18 11:16:04.500823+09
00000000-0000-0000-0000-000000000016	beta-quests-v1	PUBLISHED	2026-11-18 11:16:04.810192+09	2026-11-18 11:16:04.810192+09
00000000-0000-0000-0000-000000000026	routine-quests-v1	PUBLISHED	2026-11-18 11:16:05.161715+09	2026-11-18 11:16:05.161715+09
00000000-0000-0000-0000-000000000027	daily-quest-pool-v1	PUBLISHED	2026-11-18 11:16:05.190319+09	2026-11-18 11:16:05.190319+09
\.


--
-- Data for Name: coop_session_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.coop_session_results (session_id, player_id, site_id, outcome, score, left_reason, amount, played_seconds, created_at) FROM stdin;
\.


--
-- Data for Name: customization_decal_files; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.customization_decal_files (file_id, owner_player_id, source_file_id, width_px, height_px, raw_rgba_sha256, created_at) FROM stdin;
\.


--
-- Data for Name: customization_stock; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.customization_stock (player_id, item_code, quantity, acquired_at) FROM stdin;
\.


--
-- Data for Name: daily_metrics; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.daily_metrics (day, dau_members, dau_guests, new_signups, peak_ccu, peak_at, sessions, avg_session_sec, median_session_sec, by_place, by_minigame, d1_retention, d7_retention, computed_at) FROM stdin;
\.


--
-- Data for Name: daily_quest_bonus_claims; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.daily_quest_bonus_claims (id, player_id, period_start, reward_coins, claimed_at) FROM stdin;
\.


--
-- Data for Name: design_applications; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_applications (target_id, player_id, design_version_id, applied_at) FROM stdin;
\.


--
-- Data for Name: design_licenses; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_licenses (id, listing_id, snapshot_id, buyer_player_id, seller_player_id, price, seller_earnings, platform_fee, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: design_listings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_listings (id, snapshot_id, seller_player_id, name, price, status, compatible_body_classes, created_at, stopped_at, design_sha256) FROM stdin;
\.


--
-- Data for Name: design_moderations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_moderations (id, design_version_id, moderator_player_id, previous_status, new_status, reason, report_id, created_at) FROM stdin;
\.


--
-- Data for Name: design_targets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_targets (id, player_id, template_id, created_at, slot, character_type) FROM stdin;
\.


--
-- Data for Name: design_templates; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_templates (id, category, version, slot, name, rules, enabled) FROM stdin;
vehicle-l1-v1	VEHICLE	1	BODY	레벨 1 자동차	{"level": 1, "seats": 1, "bounds": [2, 2, 4], "origin": [0, 0, 0], "maxSpeed": 30, "steering": 0.8, "collision": "BOX", "acceleration": 4}	t
vehicle-l2-v1	VEHICLE	1	BODY	레벨 2 자동차	{"level": 2, "seats": 2, "bounds": [2, 2, 4], "origin": [0, 0, 0], "maxSpeed": 45, "steering": 0.9, "collision": "BOX", "acceleration": 6}	t
vehicle-l3-v1	VEHICLE	1	BODY	레벨 3 자동차	{"level": 3, "seats": 4, "bounds": [2, 2, 4], "origin": [0, 0, 0], "maxSpeed": 60, "steering": 1.0, "collision": "BOX", "acceleration": 8}	t
chair-v1	FURNITURE	1	APPEARANCE	둥근 의자	{"style": "ROUNDED", "bounds": [1, 1.5, 1], "origin": [0, 0, 0], "collision": "BOX", "seatPosition": [0, 0.6, 0]}	t
hat-v1	ACCESSORY	1	HEAD	모자	{"scale": 1, "bounds": [0.5, 0.4, 0.5], "origin": [0, 0, 0], "attachment": "HEAD"}	t
top-v1	CHARACTER	1	TOP	윗옷	{"scale": 1, "bounds": [1, 1, 0.2], "origin": [0, 0, 0], "attachment": "BODY", "characterType": "human", "renderContract": "procedural-character-v1"}	t
hair-v1	CHARACTER	1	HAIR	헤어	{"scale": 1, "bounds": [0.6, 0.6, 0.6], "origin": [0, 0, 0], "attachment": "HEAD", "characterType": "human", "renderContract": "procedural-character-v1"}	t
\.


--
-- Data for Name: design_versions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.design_versions (id, design_id, version_no, template_id, artifact, checksum, scan_status, moderation_status, created_at, preview, hair_style) FROM stdin;
\.


--
-- Data for Name: designs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.designs (id, creator_player_id, title, description, created_at) FROM stdin;
\.


--
-- Data for Name: development_xp_accounts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.development_xp_accounts (player_id, total_xp, updated_at) FROM stdin;
\.


--
-- Data for Name: development_xp_transactions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.development_xp_transactions (id, player_id, session_id, amount, balance_after, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: direct_messages; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.direct_messages (id, sender_id, recipient_id, body, created_at, read_at) FROM stdin;
\.


--
-- Data for Name: drawn_vehicles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.drawn_vehicles (id, owner_player_id, name, source_file_id, generator_version, mesh_json, look_json, model_code, revision, business_operation_id, created_at, updated_at, deleted_at, side_source_file_id, hidden_at, hidden_by, hidden_reason, vehicle_type) FROM stdin;
\.


--
-- Data for Name: driving_license_tests; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.driving_license_tests (id, player_id, status, started_at, finished_at, reject_reason, agent_exam) FROM stdin;
\.


--
-- Data for Name: duckboat_room_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.duckboat_room_results (id, room_id, player_id, business_operation_id, rank, humans, finish_time, dnf, bot_finished, awarded_coins, created_at) FROM stdin;
\.


--
-- Data for Name: economy_anomalies; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.economy_anomalies (id, day, rule, player_id, dim_key, amount, evidence, detected_at, acknowledged_at, acknowledged_by, ack_note) FROM stdin;
\.


--
-- Data for Name: economy_daily_snapshots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.economy_daily_snapshots (day, metric, dim, value, computed_at) FROM stdin;
\.


--
-- Data for Name: f1_best_laps; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_best_laps (player_id, lap_key, lap_time, updated_at, verified) FROM stdin;
\.


--
-- Data for Name: f1_race_entries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_race_entries (race_id, peer_id, player_id, agent, agent_position, agent_finished, agent_time) FROM stdin;
\.


--
-- Data for Name: f1_race_laps; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_race_laps (id, race_id, peer_id, source, reporter_id, lap_key, lap_time, verified, created_at, valid) FROM stdin;
\.


--
-- Data for Name: f1_race_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_race_results (race_id, player_id, peer_id, track_id, finished, verified_laps, total_time, "position", finishers, points, created_at, agent) FROM stdin;
\.


--
-- Data for Name: f1_races; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_races (id, host_player_id, track_id, created_at, laps, ended_at, fixed_entries) FROM stdin;
\.


--
-- Data for Name: f1_seasons; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.f1_seasons (player_id, state, updated_at) FROM stdin;
\.


--
-- Data for Name: farm_instances; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.farm_instances (owned_asset_id, plot_count, row_version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: farm_lot_dedupe_refunds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.farm_lot_dedupe_refunds (property_asset_id, player_id, kept_asset_id, purchase_refund, expand_refund, retired_at) FROM stdin;
\.


--
-- Data for Name: farm_lots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.farm_lots (lot_no, parcel_id, created_at) FROM stdin;
\.


--
-- Data for Name: farm_plots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.farm_plots (property_asset_id, slot_index, crop_code, stage, stage_ready_at, planted_at, updated_at) FROM stdin;
\.


--
-- Data for Name: feature_switches; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.feature_switches (code, enabled, expires_at, message, reason, updated_by, updated_at, version) FROM stdin;
\.


--
-- Data for Name: feedback_screenshots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.feedback_screenshots (id, player_id, storage_key, content_type, size_bytes, created_at, attached_at) FROM stdin;
\.


--
-- Data for Name: feedback_tickets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.feedback_tickets (id, player_id, category, title, body, context, screenshot_id, status, priority, assignee_player_id, duplicate_of, created_at, updated_at, good, reward_base_coins, reward_bonus_coins, gitlab_issue_iid, gitlab_closed, gitlab_attempts, gitlab_error) FROM stdin;
\.


--
-- Data for Name: fish_collection; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fish_collection (player_id, species_code, first_caught_at, first_catch_id, first_zone, first_access, catch_count, best_cm, best_size_class, last_caught_at) FROM stdin;
\.


--
-- Data for Name: fish_collection_rewards; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fish_collection_rewards (player_id, reward_code, coins, xp, title_code, granted_at) FROM stdin;
\.


--
-- Data for Name: fish_species; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fish_species (code, name, min_cm, max_cm, base_price, cm_divisor, catch_weight, difficulty, color, grade, rank_order, sci_name, water, zones, min_access, v2_price, v2_weight, v2_min_cm, v2_max_cm, legacy, visible, toxic, traits, shape, sources, modifiers, updated_at, kind) FROM stdin;
SEA_BREAM	참돔	30	60	300	0.10	3	0.78	#d67768	S	28	Pagrus major	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	320	10	30	60	t	t	f	붉은 몸과 푸른 반점	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
BLUEFIN_TUNA	참다랑어	80	200	190	1.00	20	0.98	#2f4f7a	S+	7	Thunnus orientalis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	870	10	80	200	f	t	f	유선형 대형 몸체, 금속성 청색	tuna	NIFS,NIBR	{"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
ROCK_BREAM	돌돔	25	55	165	1.00	25	0.90	#3d4148	S+	11	Oplegnathus fasciatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	760	10	25	55	f	t	f	검은 세로줄과 단단한 입	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
BROWN_CROAKER	민어	50	100	140	1.00	30	0.88	#9aa3a6	S+	12	Miichthys miiuy	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	640	10	50	100	f	t	f	은회색 큰 몸체, 긴 등지느러미	stout	NIFS,NIBR	{"seasons":{"SUMMER":2}}	2026-11-18 11:16:14.430699+09	FISH
SEVENBAND_GROUPER	능성어	30	80	120	1.00	10	0.86	#5d5a52	S	13	Hyporthodus septemfasciatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	550	10	30	80	f	t	f	묵직한 체형과 얼룩무늬	grouper	NIFS,NIBR	{"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
SNAKEHEAD	가물치	40	80	30	1.00	12	0.72	#4f5a3c	A	66	Channa argus	FRESH	HAN_RIVER	SHORE	140	10	40	80	f	t	f	길쭉한 원통형 몸과 뱀 같은 얼룩무늬	stream	NIBR,NNIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
DARKBANDED_ROCKFISH	볼락	15	30	24	1.00	14	0.58	#6b5a4a	A	89	Sebastes inermis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	110	10	15	30	f	t	f	큰 눈과 검은 가로 띠, 짧은 몸	stout	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
SKIPJACK_TUNA	가다랑어	40	80	20	1.00	14	0.62	#3f5f86	B	93	Katsuwonus pelamis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	40	80	f	t	f	배에 검은 세로줄, 방추형 몸	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
FAT_GREENLING	쥐노래미	20	45	18	1.00	13	0.50	#7d6b4f	B	103	Hexagrammos otakii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	20	45	f	t	f	얼룩 갈색 몸, 옆줄 여러 개	stream	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
PACIFIC_COD	대구	40	90	36	1.00	12	0.66	#8b8068	A	44	Gadus macrocephalus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	40	90	f	t	f	큰 머리와 턱수염 한 가닥, 얼룩 갈색 몸	stout	NIFS,NIBR	{"seasons":{"WINTER":2.5,"SUMMER":0.5}}	2026-11-18 11:16:14.430699+09	FISH
GREATER_AMBERJACK	잿방어	60	150	75	1.00	12	0.90	#8a8470	S	27	Seriola dumerili	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	340	10	60	150	f	t	f	머리에 비스듬한 검은 띠, 굵은 방추형 몸	tuna	NIFS,NIBR	{"seasons":{"AUTUMN":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
JAPANESE_EEL	뱀장어(민물장어)	40	90	65	1.00	12	0.84	#4a4a3a	S	29	Anguilla japonica	FRESH	HAN_RIVER	SHORE	300	10	40	90	f	t	f	길고 미끈한 몸, 작은 가슴지느러미	eel	NIBR,NNIBR	{"night":2,"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
YELLOWTAIL_AMBERJACK	부시리	60	120	44	1.00	12	0.80	#7f9a8a	A	37	Seriola lalandi	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	200	10	60	120	f	t	f	노란 세로띠가 있는 긴 방추형 몸	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
LARGESCALE_BLACKFISH	벵에돔	20	45	31	1.00	12	0.66	#4e5d66	A	65	Girella punctata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	20	45	f	t	f	둥근 청회색 몸체	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
SEA_BASS	농어	35	80	42	1.00	11	0.70	#a7b0b6	A	38	Lateolabrax japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	190	10	35	80	f	t	f	긴 은회색 몸과 큰 입	stout	NIFS,NIBR	{}	2026-11-18 11:16:14.430699+09	FISH
OLIVE_FLOUNDER	넙치(광어)	30	70	38	1.00	12	0.62	#7a6a55	A	43	Paralichthys olivaceus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	30	70	f	t	f	납작한 몸과 한쪽으로 모인 눈	flat	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
BUKHANG_SHARK	부캉이	60	150	35	1.00	80	0.90	#7d8a94	S+	4	Triakis scyllium	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	950	20	60	150	f	t	f	북항 방파제를 돌아다니는 장난꾸러기 까치상어, 회색 몸에 검은 점과 높은 등지느러미	shark	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
FINESPOTTED_FLOUNDER	도다리	15	30	28	1.00	14	0.50	#8a7a62	A	74	Pleuronichthys cornutus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	15	30	f	t	f	광어와 반대 방향 눈	flat	NIFS,NIBR	{"seasons":{"SPRING":2},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
YELLOW_CROAKER	참조기	15	30	25	1.00	14	0.50	#d9b85c	A	83	Larimichthys polyactis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	120	10	15	30	f	t	f	금빛 몸과 부드러운 곡선	stout	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
SPANISH_MACKEREL	삼치	40	90	21	1.00	12	0.60	#5f7f95	B	92	Scomberomorus niphonius	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	100	10	40	90	f	t	f	길고 날렵한 청회색 몸	stream	NIFS,NIBR	{"seasons":{"AUTUMN":1.5,"WINTER":1.3},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
CONGER_EEL	붕장어	40	90	19	1.00	13	0.55	#6b5d4a	B	94	Conger myriaster	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	40	90	f	t	f	긴 원통형 몸체	eel	NIFS,NIBR	{"night":2,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
TILEFISH	옥돔	25	45	92	1.00	14	0.78	#e79a96	S	18	Branchiostegus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	420	10	25	45	f	t	f	분홍빛 몸과 노란 줄무늬	deep	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
BLACK_SEA_BREAM	감성돔	25	50	80	1.00	16	0.82	#8c939a	S	25	Acanthopagrus schlegelii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	370	10	25	50	f	t	f	은회색 몸과 등지느러미	deep	NIFS,NIBR	{"seasons":{"SPRING":1.3,"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
MANDARIN_FISH	쏘가리	20	45	23	1.00	14	0.68	#b08a3e	A	90	Siniperca scherzeri	FRESH	HAN_RIVER	SHORE	110	10	20	45	f	t	f	노란 갈색 호피무늬	stout	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
FLATFISH	가자미(참가자미)	15	35	17	1.00	14	0.40	#8b7355	B	104	Pseudopleuronectes herzensteini	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	15	35	f	t	f	갈색 납작한 몸체	flat	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
GIZZARD_SHAD	전어	15	28	15	1.00	15	0.35	#a9b4bd	B	116	Konosirus punctatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	15	28	f	t	f	은색 몸과 등쪽 점	stream	NIFS,NIBR	{"seasons":{"AUTUMN":2.5}}	2026-11-18 11:16:14.21706+09	FISH
YELLOWHEAD_CATFISH	동자개(빠가사리)	15	30	14	1.00	14	0.48	#b89a4a	B	132	Tachysurus fulvidraco	FRESH	HAN_RIVER	SHORE	60	10	15	30	f	t	f	노란 몸에 짙은 얼룩, 네 쌍 수염	catfish	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
MULLET	숭어	30	70	13	1.00	15	0.50	#8f9aa3	B	133	Mugil cephalus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	60	10	30	70	f	t	f	굵은 은색 몸과 큰 비늘	stout	NIFS,NIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
MASU_SALMON	송어	25	50	12	1.00	15	0.55	#9b8a7a	B	134	Oncorhynchus masou masou	FRESH	HAN_RIVER	SHORE	60	10	25	50	f	t	f	붉은 옆줄과 반점	stream	NIBR,NNIBR	{"seasons":{"SPRING":1.5}}	2026-11-18 11:16:14.21706+09	FISH
LONGTOOTH_GROUPER	자바리(제주 다금바리)	40	100	250	1.00	10	0.95	#6b5440	S+	1	Epinephelus bruneus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	1150	10	40	100	f	t	f	굵은 체형, 갈색 얼룩, 큰 입	grouper	NIFS,NIBR	{"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
RED_SPOTTED_GROUPER	붉바리	25	45	220	1.00	15	0.92	#c8553d	S+	2	Epinephelus akaara	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	1010	10	25	45	f	t	f	붉은 주황색 몸과 점무늬	grouper	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
BLACKTHROAT_SEAPERCH	금태(눈볼대)	15	35	105	1.00	12	0.80	#e0473a	S	14	Doederleinia berycoides	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	480	10	15	35	f	t	f	선명한 붉은색과 큰 눈	deep	NIFS,NIBR	{"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
YELLOWTAIL	대방어	60	100	60	1.00	14	0.88	#6f8fa8	S	33	Seriola quinqueradiata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	280	10	60	100	f	t	f	노란 옆줄과 강한 유선형 몸체	tuna	NIFS,NIBR	{"seasons":{"WINTER":2.5,"SUMMER":0.4},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
PALE_CHUB	피라미	8	15	20	1.00	10	0.20	#b8c8d0	C	185	Zacco platypus	FRESH	HAN_RIVER	SHORE	20	10	8	15	f	t	f	은빛 몸에 푸르고 분홍빛 도는 세로 띠, 긴 뒷지느러미	slender	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
STRIPED_MARLIN	청새치	150	300	900	1.00	10	0.97	#2f5f9e	S+	5	Kajikia audax	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	900	10	150	300	f	t	f	창처럼 긴 주둥이와 돛 같은 등지느러미, 파란 세로 줄무늬	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
OCEAN_SUNFISH	개복치	100	250	800	1.00	10	0.93	#9fb2c2	S+	9	Mola mola	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	800	10	100	250	f	t	f	뒤가 잘린 듯한 둥근 원반 몸, 위아래로 긴 지느러미	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.430699+09	FISH
SWORDFISH	황새치	120	250	450	1.00	10	0.90	#5a4a5e	S	16	Xiphias gladius	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	450	10	120	250	f	t	f	칼처럼 넓적하고 긴 주둥이, 비늘 없는 보랏빛 몸	tuna	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
PUFFER	복어(자주복)	25	60	52	1.00	18	0.70	#c9b98a	S	35	Takifugu rubripes	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	240	10	25	60	f	t	t	둥근 몸과 팽창 연출 (독성 어종: 설명만, 조리 안내 없음)	round	NIFS,NIBR,MFDS	{}	2026-11-18 11:16:14.430699+09	FISH
HAIRTAIL	갈치	60	120	46	1.00	10	0.72	#d7dde2	A	36	Trichiurus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	210	10	60	120	f	t	f	길고 얇은 은색 몸체	ribbon	NIFS,NIBR	{"night":2,"seasons":{"AUTUMN":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
GOLDEYE_ROCKFISH	불볼락(열기)	15	30	7	1.00	14	0.34	#c4513f	C	155	Sebastes thompsoni	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	15	30	f	t	f	붉은 몸과 큰 눈	stout	NIFS,NIBR	{"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
STRIPED_JEWFISH	돗돔	80	200	1000	1.00	10	0.96	#5b5a52	S+	3	Stereolepis doederleini	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	1000	10	80	200	f	t	f	사람만큼 자라는 전설의 심해 돔, 어린 때는 검은 세로 띠	grouper	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
YELLOWFIN_PUFFER	까치복	25	50	160	1.00	10	0.70	#3f5a6a	A	53	Takifugu xanthopterus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	25	50	f	t	t	검푸른 등에 흰 줄이 굽이치고 지느러미가 노란 복어	round	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
BLACK_MARLIN	흑새치	150	350	900	1.00	10	0.97	#2c3e5a	S+	6	Istiompax indica	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	900	10	150	350	f	t	f	곧게 선 가슴지느러미와 창 같은 주둥이, 검푸른 등	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
SAILFISH	돛새치	150	300	820	1.00	10	0.95	#2f5d8f	S+	8	Istiophorus platypterus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	820	10	150	300	f	t	f	돛처럼 넓게 펴지는 푸른 등지느러미, 긴 창 주둥이	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
BIGEYE_TUNA	눈다랑어	80	200	780	1.00	10	0.94	#2b4a78	S+	10	Thunnus obesus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	780	10	80	200	f	t	f	이름처럼 큰 눈과 통통한 방추형 몸, 노란 토막지느러미	tuna	NIFS,NIBR	{"night":1.3,"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
SHORTFIN_MAKO	청상아리	150	300	460	1.00	10	0.92	#3a5f8f	S	15	Isurus oxyrinchus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	460	10	150	300	f	t	f	가장 빠른 상어, 짙은 파란 등과 흰 배, 초승달 꼬리	shark	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
YELLOWFIN_TUNA	황다랑어	60	180	420	1.00	10	0.90	#30558a	S	19	Thunnus albacares	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	420	10	60	180	f	t	f	길게 뻗은 노란 등 · 뒷지느러미, 금빛 옆띠	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	FISH
ROUGHSCALE_SOLE	줄가자미	30	60	400	1.00	10	0.85	#6b5e48	S	21	Clidoderma asperrimum	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	400	10	30	60	f	t	f	등에 돌기가 줄지어 난 귀한 가자미 (이시가리)	flat	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
SPOTTED_KNIFEJAW	강담돔	25	60	380	1.00	10	0.86	#6f6a5a	S	24	Oplegnathus punctatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	380	10	25	60	f	t	f	온몸에 검은 점이 촘촘한 돌돔 사촌, 새부리 같은 입	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
SPOTTED_HALIBUT	범가자미	30	60	350	1.00	10	0.84	#7a6648	S	26	Verasper variegatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	350	10	30	60	f	t	f	눈 쪽 몸에 범 같은 짙은 점, 지느러미에 검은 무늬	flat	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
STONE_FLOUNDER	돌가자미	25	50	160	1.00	10	0.68	#6f6450	A	54	Platichthys bicoloratus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	25	50	f	t	f	비늘 대신 돌 같은 혹이 몸 가운데 줄지어 난 가자미	flat	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
DAGGERTOOTH_PIKE_CONGER	갯장어	60	150	160	1.00	10	0.72	#8a8476	A	55	Muraenesox cinereus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	60	150	f	t	f	송곳니가 날카로운 긴 은회색 장어 (하모)	eel	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
SPOTTED_SEA_BASS	점농어	30	80	150	1.00	10	0.66	#8d9aa2	A	58	Lateolabrax maculatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	30	80	f	t	f	은빛 몸 등쪽에 검은 점이 또렷한 농어	stout	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
LARGE_YELLOW_CROAKER	부세	30	60	150	1.00	10	0.64	#c8a64a	A	59	Larimichthys crocea	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	30	60	f	t	f	참조기보다 크고 금빛이 짙은 민어과 물고기	stout	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
RED_CUSK_EEL	붉은메기	30	70	150	1.00	10	0.66	#c8806a	A	60	Hoplobrotula armata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	30	70	f	t	f	분홍빛 긴 몸, 턱에 수염 같은 배지느러미, 깊은 바다 바닥	eel	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
STRIPED_JACK	줄전갱이	30	80	150	1.00	10	0.67	#9aa8b0	A	61	Pseudocaranx dentex	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	30	80	f	t	f	은빛 몸 한가운데 노란 띠, 꼬리 쪽 단단한 모비늘	stream	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
YELLOWBACK_SEABREAM	황돔	20	40	150	1.00	10	0.62	#e0806a	A	62	Dentex hypselosomus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	20	40	f	t	f	분홍빛 몸에 노란 점이 흩어진 도미, 이마가 높다	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
DEVIL_STINGER	쑤기미	15	30	140	1.00	10	0.70	#7a5a4a	A	68	Inimicus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	15	30	f	t	t	울퉁불퉁 바위 같은 얼굴, 등지느러미 가시에 강한 독	stout	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
MAHI_MAHI	만새기	50	150	140	1.00	10	0.70	#3aa07a	A	69	Coryphaena hippurus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	50	150	f	t	f	깎아지른 이마와 머리부터 꼬리까지 이어진 등지느러미, 초록 금빛 몸	stream	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
CRIMSON_SEABREAM	붉돔	15	35	140	1.00	10	0.60	#e06a62	A	70	Evynnis tumifrons	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	15	35	f	t	f	참돔을 닮았지만 아가미 뚜껑 끝이 짙게 붉은 작은 도미	deep	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
THREELINE_GRUNT	벤자리	20	40	130	1.00	10	0.60	#8a8a6a	A	77	Parapristipoma trilineatum	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	20	40	f	t	f	어릴 때 갈색 세 줄이 옆구리를 가로지르는 여름 물고기	stout	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
KAWAKAWA	점다랑어	40	90	130	1.00	10	0.65	#355d8a	A	78	Euthynnus affinis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	40	90	f	t	f	등에 물결무늬, 가슴지느러미 아래 검은 점 몇 개	tuna	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
SPOTTED_GRUNT	동갈돗돔	20	40	130	1.00	10	0.60	#6a6a62	A	79	Hapalogenys nigripinnis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	20	40	f	t	f	굵은 검은 띠 두세 개와 짙은 배지느러미	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
BARRED_GRUNT	군평선이	15	30	120	1.00	10	0.58	#7a7a70	A	86	Hapalogenys mucronatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	120	10	15	30	f	t	f	비스듬한 검은 띠가 있는 남해 딱돔, 가시가 억세다	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
STARSPOTTED_SMOOTHHOUND	별상어	50	100	90	1.00	10	0.55	#7d8790	B	96	Mustelus manazo	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	50	100	f	t	f	회색 몸에 흰 별 같은 점, 순한 바닥 상어	shark	NIFS,NIBR	{"night":1.3,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
RED_LIONFISH	쏠배감펭	15	30	90	1.00	10	0.55	#c86a4a	B	97	Pterois lunulata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	15	30	f	t	t	부채처럼 펼친 가슴지느러미와 붉은 세로 띠, 가시에 독	stout	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
BLACK_ROCKFISH_KOREAN	개볼락	15	30	90	1.00	10	0.52	#5a4a3a	B	98	Sebastes pachycephalus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	15	30	f	t	f	머리가 크고 몸에 노란 얼룩이 흩어진 갯바위 볼락	stout	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
MORAY_EEL	곰치	40	90	85	1.00	10	0.54	#7a6440	B	101	Gymnothorax kidako	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	85	10	40	90	f	t	f	갈색 그물 무늬 긴 몸, 바위 굴에서 입을 벌리고 있다	eel	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
WHITE_CROAKER_YELLOW	수조기	25	45	85	1.00	10	0.50	#b0a070	B	102	Nibea albiflora	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	85	10	25	45	f	t	f	노르스름한 몸에 비스듬한 점줄, 부레로 소리를 낸다	stout	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
PANTHER_PUFFER	졸복	15	25	80	1.00	10	0.48	#8a7a50	B	106	Takifugu pardalis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	15	25	f	t	t	울퉁불퉁 얼룩무늬의 작은 복어, 내장에 강한 독	round	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
THREAD_SAIL_FILEFISH	말쥐치	20	35	80	1.00	10	0.50	#6a7a8a	B	107	Thamnaconus modestus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	20	35	f	t	f	푸르스름한 회색 몸, 머리 위 가시 하나, 질긴 껍질	deep	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
MARBLED_SOLE	문치가자미	15	35	80	1.00	10	0.48	#7a6a52	B	108	Pseudopleuronectes yokohamae	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	15	35	f	t	f	남해 · 서해 봄 도다리로 팔리는 흔한 가자미	flat	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
BARTAIL_FLATHEAD	양태	25	60	80	1.00	10	0.50	#8a7a5a	B	109	Platycephalus indicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	25	60	f	t	f	위아래로 납작한 넓은 머리, 모래에 숨는 물고기	goby	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
GOLDEN_THREADFIN_BREAM	실꼬리돔	20	35	75	1.00	10	0.48	#e08a8a	B	111	Nemipterus virgatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	75	10	20	35	f	t	f	분홍 몸에 노란 세로줄, 꼬리 위 끝이 실처럼 길다	deep	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
RED_GOATFISH	노랑촉수	12	20	75	1.00	10	0.46	#d88a6a	B	112	Upeneus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	75	10	12	20	f	t	f	턱 밑 노란 수염 두 가닥으로 모래 속 먹이를 더듬는다	stream	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
REDLIP_MULLET	가숭어	30	70	75	1.00	10	0.50	#8a96a0	B	113	Planiliza haematocheilus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	75	10	30	70	f	t	f	숭어보다 입술이 붉고 눈이 노란 서해 숭어	stout	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
RAVEN_SCULPIN	삼세기	20	40	70	1.00	10	0.50	#8a6a4a	B	119	Hemitripterus villosus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	20	40	f	t	f	울퉁불퉁 머리에 돌기가 난 동해 겨울 물고기 (삼식이)	stout	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
INSHORE_HAGFISH	먹장어	40	60	70	1.00	10	0.46	#a07a7a	B	120	Eptatretus burgeri	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	40	60	f	t	f	눈이 피부에 묻힌 분홍빛 긴 몸, 꼼장어	eel	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
MOTTLED_SPINEFOOT	독가시치	15	30	70	1.00	10	0.48	#7a7a5a	B	121	Siganus fuscescens	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	15	30	f	t	t	흰 점이 흩어진 올리브빛 몸, 지느러미 가시에 독	deep	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
WHITE_CROAKER	보구치	20	35	70	1.00	10	0.46	#c0c0b8	B	122	Pennahia argentata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	20	35	f	t	f	은백색 몸, 아가미 뚜껑 위 검은 점, 백조기	stout	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
SMOOTH_LUMPSUCKER	도치	20	40	70	1.00	10	0.44	#5a6a5a	B	123	Aptocyclus ventricosus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	20	40	f	t	f	공처럼 둥근 몸, 배에 빨판이 있는 동해 겨울 물고기	round	NIFS,NIBR	{"seasons":{"WINTER":2},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
ROCK_SOLE_TONGUE	참서대	15	25	60	1.00	10	0.44	#a08a62	B	138	Cynoglossus joyneri	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	60	10	15	25	f	t	f	혀처럼 길쭉한 몸, 등 · 뒷지느러미가 꼬리와 이어진다	flat	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
CLOUDY_CATSHARK	두툽상어	30	50	40	1.00	10	0.35	#8a7a5a	C	148	Scyliorhinus torazame	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	40	10	30	50	f	t	f	갈색 안장 무늬의 작은 바닥 상어, 고양이 같은 눈	shark	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
BEARDED_CLOWNFISH	흰동가리	8	15	35	1.00	10	0.30	#e8822a	C	149	Amphiprion clarkii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	35	10	8	15	f	t	f	주황 몸에 흰 띠 둘, 제주 말미잘 사이에 산다	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
STRIPEY	범돔	10	16	35	1.00	10	0.30	#e0c84a	C	150	Microcanthus strigatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	35	10	10	16	f	t	f	노란 몸에 검은 줄이 비스듬히 달리는 작은 물고기	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
SURFPERCH	망상어	15	25	35	1.00	10	0.28	#7a8a9a	C	151	Ditrema temminckii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	35	10	15	25	f	t	f	새끼를 배 속에서 낳는 방파제 물고기, 푸르스름한 몸	deep	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
SPOTTY_BELLY_GREENLING	노래미	15	30	35	1.00	10	0.30	#7a6a4a	C	152	Hexagrammos agrammus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	35	10	15	30	f	t	f	쥐노래미보다 작고 옆줄이 하나, 갈색 얼룩 몸	stream	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
BLACKFIN_FLOUNDER	기름가자미	15	30	35	1.00	10	0.30	#8a7a62	C	153	Glyptocephalus stelleri	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	35	10	15	30	f	t	f	기름기 많고 부드러운 동해 가자미, 지느러미가 검다	flat	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
SPINYHEAD_CROAKER	강달이	10	18	30	1.00	10	0.26	#d0c090	C	163	Collichthys lucidus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	10	18	f	t	f	머리에 단단한 돌기가 있는 작은 황금빛 조기	stout	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
MULTICOLORFIN_WRASSE	용치놀래기	12	25	30	1.00	10	0.28	#7aa06a	C	164	Halichoeres poecilopterus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	12	25	f	t	f	수컷은 초록, 암컷은 붉은 색이 도는 갯바위 놀래기	slender	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
STRIPED_EEL_CATFISH	쏠종개	10	25	30	1.00	10	0.30	#5a4a3a	C	165	Plotosus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	10	25	f	t	t	노란 세로줄 두 개가 난 바다 메기, 가시에 독	catfish	NIFS,NIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
JAVELIN_GOBY	풀망둑	20	50	30	1.00	10	0.30	#9a8a6a	C	166	Synechogobius hasta	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	20	50	f	t	f	서해 갯벌의 큰 망둑, 가을 낚시 손님	goby	NIFS,NIBR	{"seasons":{"AUTUMN":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
MUDSKIPPER	짱뚱어	10	20	25	1.00	10	0.26	#6a7a6a	C	172	Boleophthalmus pectinirostris	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	25	10	10	20	f	t	f	머리 위로 튀어나온 눈, 갯벌 위를 뛰어다니는 물고기	goby	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
SCALED_SARDINE	밴댕이	10	15	20	1.00	10	0.20	#9ab0c0	C	188	Sardinella zunasi	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	10	15	f	t	f	납작하고 은빛 나는 작은 청어류, 속이 좁다는 그 밴댕이	slender	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
REDFIN_VELVETFISH	미역치	6	12	20	1.00	10	0.24	#b05a4a	C	189	Hypodytes rubripinnis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	6	12	f	t	t	해초처럼 흔들리는 붉은 등지느러미, 가시에 쏘이면 아프다	stout	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_BULLHEAD	눈동자개	15	30	135	1.00	10	0.62	#9a7a3a	A	73	Pseudobagrus koreanus	FRESH	HAN_RIVER	SHORE	135	10	15	30	f	t	f	한국 고유종, 동자개보다 길쭉하고 눈이 또렷한 노란 메기	catfish	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
GRENADIER_ANCHOVY	웅어	20	35	130	1.00	10	0.60	#c8ccd0	A	80	Coilia nasus	FRESH	HAN_RIVER	SHORE	130	10	20	35	f	t	f	봄에 강을 오르는 은빛 칼 모양 멸치, 꼬리로 갈수록 가늘다	ribbon	NIBR,NNIBR	{"seasons":{"SPRING":2},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
BIGHEAD_CARP	대두어	50	120	120	1.00	10	0.66	#7a8a8a	A	87	Hypophthalmichthys nobilis	FRESH	HAN_RIVER	SHORE	120	10	50	120	f	t	f	몸의 삼분의 일이 머리, 아래로 처진 눈의 큰 잉어	carp	NIBR,NNIBR	{"seasons":{"SUMMER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
GRASS_CARP	초어	50	120	115	1.00	10	0.64	#8a8a62	A	88	Ctenopharyngodon idella	FRESH	HAN_RIVER	SHORE	115	10	50	120	f	t	f	풀을 뜯어 먹는 길쭉한 대형 잉어, 굵은 비늘	carp	NIBR,NNIBR	{"seasons":{"SUMMER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
SILVER_CARP	백련어	40	100	110	1.00	10	0.62	#b8c0c4	A	91	Hypophthalmichthys molitrix	FRESH	HAN_RIVER	SHORE	110	10	40	100	f	t	f	물 위로 뛰어오르는 은빛 대형 잉어, 낮게 붙은 눈	carp	NIBR,NNIBR	{"seasons":{"SUMMER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_SLENDER_CATFISH	미유기	15	30	70	1.00	10	0.50	#6a6a4a	B	124	Silurus microdorsalis	FRESH	HAN_RIVER	SHORE	70	10	15	30	f	t	f	한국 고유종 산메기, 등지느러미가 아주 작다	catfish	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
LONGNOSE_BARBEL	참마자	15	25	65	1.00	10	0.48	#a0a08a	B	128	Hemibarbus longirostris	FRESH	HAN_RIVER	SHORE	65	10	15	25	f	t	f	긴 주둥이와 옆구리 검은 점줄, 맑은 여울 물고기	carp	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
USSURI_BULLHEAD	대농갱이	20	40	65	1.00	10	0.50	#8a7a50	B	129	Leiocassis ussuriensis	FRESH	HAN_RIVER	SHORE	65	10	20	40	f	t	f	길쭉한 노란 갈색 동자개류, 큰 강 바닥에 산다	catfish	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_DARK_SLEEPER	동사리	10	20	60	1.00	10	0.48	#6a5a3a	B	139	Odontobutis platycephala	FRESH	HAN_RIVER	SHORE	60	10	10	20	f	t	f	한국 고유종, 머리가 넓적하고 얼룩진 바닥 물고기 (뚝지)	goby	NIBR,NNIBR	{"night":1.3,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_GUDGEON	모래무지	10	25	60	1.00	10	0.46	#b0a07a	B	140	Pseudogobio esocinus	FRESH	HAN_RIVER	SHORE	60	10	10	25	f	t	f	모래 속에 숨는 긴 주둥이 물고기, 옆구리 검은 점	slender	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_TORRENT_CATFISH	퉁가리	8	15	60	1.00	10	0.46	#a07a4a	B	141	Liobagrus andersoni	FRESH	HAN_RIVER	SHORE	60	10	8	15	f	t	t	한국 고유종, 주황 갈색의 작은 계곡 메기, 가슴 가시에 독	catfish	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
DARK_CHUB	참갈겨니	10	18	30	1.00	10	0.26	#8a9a7a	C	167	Zacco koreanus	FRESH	HAN_RIVER	SHORE	30	10	10	18	f	t	f	한국 고유종, 굵은 검은 세로띠와 붉은 배지느러미	slender	NIBR,NNIBR	{"seasons":{"SUMMER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
DEEPBODY_CRUCIAN	떡붕어	15	40	30	1.00	10	0.30	#a0a090	C	168	Carassius cuvieri	FRESH	HAN_RIVER	SHORE	30	10	15	40	f	t	f	붕어보다 몸이 높고 은빛이 도는 낚시터 단골	carp	NIBR,NNIBR	{"seasons":{"SPRING":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
STRIPED_SHINER	돌고기	8	15	30	1.00	10	0.24	#8a7a5a	C	169	Pungtungia herzi	FRESH	HAN_RIVER	SHORE	30	10	8	15	f	t	f	주둥이부터 꼬리까지 굵은 검은 띠, 돌 틈 물고기	slender	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
ZACCO_CHUB	갈겨니	10	18	25	1.00	10	0.24	#9aa08a	C	173	Zacco temminckii	FRESH	HAN_RIVER	SHORE	25	10	10	18	f	t	f	큰 눈과 검푸른 세로띠, 맑은 하천 물고기	slender	NIBR,NNIBR	{"seasons":{"SUMMER":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
SLENDER_BITTERLING	납자루	6	12	25	1.00	10	0.22	#8a9aa0	C	174	Acheilognathus lanceolatus	FRESH	HAN_RIVER	SHORE	25	10	6	12	f	t	f	조개 속에 알을 낳는 작은 물고기, 꼬리자루 푸른 줄	deep	NIBR,NNIBR	{"seasons":{"SPRING":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
SHARPBELLY	치리	10	20	25	1.00	10	0.22	#c0c8cc	C	175	Hemiculter leucisculus	FRESH	HAN_RIVER	SHORE	25	10	10	20	f	t	f	배 가장자리가 칼날 같은 납작한 은빛 물고기	slender	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_SHARPBELLY	살치	12	22	25	1.00	10	0.24	#b8c0c4	C	176	Hemiculter eigenmanni	FRESH	HAN_RIVER	SHORE	25	10	12	22	f	t	f	치리보다 길쭉한 은빛 몸, 강 상층을 떼 지어 다닌다	slender	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_SPINED_LOACH	참종개	6	12	25	1.00	10	0.24	#c0a070	C	177	Iksookimia koreensis	FRESH	HAN_RIVER	SHORE	25	10	6	12	f	t	f	한국 고유종, 옆구리에 세로 무늬가 줄지은 모래 미꾸리	eel	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_ROSY_BITTERLING	각시붕어	4	7	20	1.00	10	0.20	#a0b0b8	C	190	Rhodeus uyekii	FRESH	HAN_RIVER	SHORE	20	10	4	7	f	t	f	한국 고유종, 수컷은 혼인색으로 분홍빛이 도는 작은 붕어	deep	NIBR,NNIBR	{"seasons":{"SPRING":1.3},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_SPINED_LOACH_SMALL	기름종개	6	12	20	1.00	10	0.20	#c8b080	C	191	Cobitis hankugensis	FRESH	HAN_RIVER	SHORE	20	10	6	12	f	t	f	모래 바닥에 숨는 가는 몸, 옆구리 점줄	eel	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
DARK_SLEEPER_GOBY	민물검정망둑	5	10	20	1.00	10	0.20	#4a4a3a	C	192	Tridentiger brevispinis	FRESH	HAN_RIVER	SHORE	20	10	5	10	f	t	f	검은 몸에 둥근 머리, 하천 하류의 작은 망둑	goby	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
COMMON_FRESHWATER_GOBY	밀어	4	8	15	1.00	10	0.18	#8a7a5a	C	196	Rhinogobius brunneus	FRESH	HAN_RIVER	SHORE	15	10	4	8	f	t	f	배지느러미가 빨판인 작은 망둑, 돌에 붙어 산다	goby	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
RED_SNOW_CRAB	홍게	8	14	160	1.00	10	0.64	#d0402a	A	56	Chionoecetes japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	8	14	f	t	f	대게를 닮은 온몸이 새빨간 깊은 바다 게	crab	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
SWIMMING_CRAB	꽃게	10	20	140	1.00	10	0.62	#6a7a8a	A	71	Portunus trituberculatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	10	20	f	t	f	양옆이 뾰족한 등딱지와 노 같은 뒷다리로 헤엄치는 게	crab	NIFS,NIBR	{"seasons":{"SPRING":1.5,"AUTUMN":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
FLESHY_PRAWN	대하	15	25	130	1.00	10	0.60	#c8c0a8	A	81	Fenneropenaeus chinensis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	15	25	f	t	f	가을 서해의 큰 회색빛 새우, 긴 더듬이	shrimp	NIFS,NIBR	{"seasons":{"AUTUMN":2},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
MANTIS_SHRIMP	갯가재	10	20	90	1.00	10	0.55	#a09a6a	B	99	Oratosquilla oratoria	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	10	20	f	t	f	사마귀 같은 앞다리로 먹이를 낚아채는 납작한 갑각류	shrimp	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
NORTHERN_PINK_SHRIMP	북쪽분홍새우	8	12	75	1.00	10	0.50	#f0908a	B	114	Pandalus eous	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	75	10	8	12	f	t	f	달콤한 맛의 분홍 단새우, 동해 깊은 곳에 산다	shrimp	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
STONE_CRAB	민꽃게	7	10	70	1.00	10	0.50	#5a6a3a	B	125	Charybdis japonica	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	7	10	f	t	f	갯바위에 사는 짙은 녹갈색 게, 간장게장 돌게	crab	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
SOUTHERN_ROUGH_SHRIMP	꽃새우	6	10	55	1.00	10	0.44	#d0a080	B	142	Trachysalambria curvirostris	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	55	10	6	10	f	t	f	울퉁불퉁한 껍질에 붉은 꽃무늬, 서해 작은 새우	shrimp	NIFS,NIBR	{"seasons":{"AUTUMN":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
MUD_SHRIMP	쏙	8	12	30	1.00	10	0.30	#a08a7a	C	170	Upogebia major	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	8	12	f	t	f	갯벌에 구멍을 파고 사는 털 많은 새우	shrimp	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
SENTINEL_CRAB	칠게	3	5	20	1.00	10	0.24	#8a8a6a	C	193	Macrophthalmus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	3	5	f	t	f	갯벌에서 긴 눈자루를 세우고 망보는 납작한 게	crab	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
ASIAN_SHORE_CRAB	풀게	2	4	15	1.00	10	0.20	#6a6a4a	C	197	Hemigrapsus penicillatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	15	10	2	4	f	t	f	바위 해안 돌 밑에 흔한 작은 게, 집게에 털 뭉치	crab	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
AKIAMI_PASTE_SHRIMP	젓새우	2	4	10	1.00	10	0.15	#f0e0d8	C	200	Acetes japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	10	10	2	4	f	t	f	새우젓이 되는 투명한 아주 작은 새우	shrimp	NIFS,NIBR	{"seasons":{"SUMMER":1.5},"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
ORIENTAL_RIVER_PRAWN	징거미새우	6	12	65	1.00	10	0.50	#6a7a5a	B	130	Macrobrachium nipponense	FRESH	HAN_RIVER	SHORE	65	10	6	12	f	t	f	몸보다 긴 두 번째 다리 집게를 가진 민물 새우	shrimp	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
KOREAN_CRAYFISH	가재	5	10	70	1.00	10	0.52	#7a5a3a	B	126	Cambaroides similis	FRESH	HAN_RIVER	SHORE	70	10	5	10	f	t	f	맑은 계곡 돌 밑에 사는 토종 가재, 큰 집게 한 쌍	shrimp	NIBR,NNIBR	{"night":1.3,"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
MITTEN_CRAB	참게	5	10	130	1.00	10	0.62	#5a5a3a	A	82	Eriocheir sinensis	FRESH	HAN_RIVER	SHORE	130	10	5	10	f	t	f	집게에 털 장갑을 낀 민물 게, 가을에 바다로 내려간다	crab	NIBR,NNIBR	{"seasons":{"AUTUMN":2},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
RIVER_SHRIMP	줄새우	3	6	25	1.00	10	0.20	#c8d0c0	C	178	Palaemon paucidens	FRESH	HAN_RIVER	SHORE	25	10	3	6	f	t	f	투명한 몸에 갈색 줄이 비치는 민물 새우	shrimp	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
FRESHWATER_SHRIMP	새뱅이	2	3	20	1.00	10	0.15	#8a9a7a	C	194	Neocaridina denticulata	FRESH	HAN_RIVER	SHORE	20	10	2	3	f	t	f	논도랑 · 개울 물풀 사이의 아주 작은 토하	shrimp	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	CRUSTACEAN
SWORDTIP_SQUID	한치	15	40	150	1.00	10	0.64	#e0a090	A	63	Uroteuthis edulis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	15	40	f	t	f	다리가 한 치밖에 안 된다는 길쭉한 창오징어, 여름 제주 밤바다	squid	NIFS,NIBR	{"seasons":{"SUMMER":2},"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
LONGARM_OCTOPUS	낙지	20	60	150	1.00	10	0.62	#c0907a	A	64	Octopus minor	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	20	60	f	t	f	갯벌 구멍에 사는 가늘고 긴 팔의 문어	octopus	NIFS,NIBR	{"seasons":{"AUTUMN":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
GOLDEN_CUTTLEFISH	갑오징어	12	25	140	1.00	10	0.62	#a08a6a	A	72	Sepia esculenta	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	12	25	f	t	f	몸속에 단단한 뼈(갑)가 있는 통통한 오징어, 등에 줄무늬	squid	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
JAPANESE_FLYING_SQUID	살오징어	20	35	80	1.00	10	0.52	#c88a6a	B	110	Todarodes pacificus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	20	35	f	t	f	동해 오징어잡이 배의 주인공, 마름모꼴 꼬리 지느러미	squid	NIFS,NIBR	{"seasons":{"SUMMER":1.5,"AUTUMN":1.5},"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
WEBFOOT_OCTOPUS	주꾸미	10	25	70	1.00	10	0.50	#a0805a	B	127	Amphioctopus fangsiao	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	10	25	f	t	f	팔 사이에 금빛 동그라미 무늬가 있는 작은 문어	octopus	NIFS,NIBR	{"seasons":{"SPRING":2},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
SPEAR_SQUID	화살꼴뚜기	15	35	65	1.00	10	0.48	#d8b0a0	B	131	Heterololigo bleekeri	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	65	10	15	35	f	t	f	화살처럼 가늘고 긴 몸, 겨울 동해 · 남해 오징어	squid	NIFS,NIBR	{"seasons":{"WINTER":1.5},"night":1.3,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
FIREFLY_SQUID	반딧불오징어	4	7	30	1.00	10	0.24	#5a6aa0	C	171	Watasenia scintillans	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	4	7	f	t	f	몸에서 파란 빛을 내는 손가락만 한 오징어	squid	NIFS,NIBR	{"seasons":{"SPRING":1.5},"night":2,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
BEKA_SQUID	꼴뚜기	4	10	25	1.00	10	0.22	#d8c0b0	C	179	Loliolus beka	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	25	10	4	10	f	t	f	서해 젓갈로 담그는 작은 오징어	squid	NIFS,NIBR	{"seasons":{"SPRING":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
BOBTAIL_SQUID	귀오징어	2	5	20	1.00	10	0.20	#c0a08a	C	195	Euprymna morsei	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	2	5	f	t	f	귀처럼 둥근 지느러미 한 쌍이 달린 동글동글한 꼬마 오징어	squid	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	CEPHALOPOD
REDFIN_CULTER	강준치	40	80	16	1.00	14	0.56	#b9c2c8	B	115	Chanodichthys erythropterus	FRESH	HAN_RIVER	SHORE	70	10	40	80	f	t	f	위로 향한 입과 은백색 납작한 몸	stream	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
CARP	잉어	30	70	6	1.00	13	0.45	#a88a4a	C	156	Cyprinus carpio	FRESH	HAN_RIVER	SHORE	30	10	30	70	f	t	f	큰 비늘과 수염	carp	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
PISCIVOROUS_CHUB	끄리	20	35	6	1.00	14	0.38	#7f95a0	C	157	Opsariichthys uncirostris amurensis	FRESH	HAN_RIVER	SHORE	30	10	20	35	f	t	f	ㅅ자로 굽은 큰 입, 은청색 몸	stream	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
RED_GURNARD	성대	20	40	6	1.00	13	0.30	#c96a4f	C	158	Chelidonichthys spinosus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	20	40	f	t	f	큰 머리, 푸른 날개 같은 가슴지느러미	stout	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
CRUCIAN_CARP	붕어	10	30	5	1.00	15	0.25	#9a8a5a	C	180	Carassius auratus	FRESH	HAN_RIVER	SHORE	20	10	10	30	f	t	f	둥근 체형과 큰 비늘	carp	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
STEED_BARBEL	누치	20	50	5	1.00	14	0.32	#a8a38c	C	181	Hemibarbus labeo	FRESH	HAN_RIVER	SHORE	20	10	20	50	f	t	f	길쭉한 주둥이와 한 쌍 수염	carp	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
SILVER_POMFRET	병어	15	30	160	1.00	10	0.60	#c6ccd6	A	52	Pampus argenteus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	15	30	f	t	f	마름모꼴 납작한 은빛 몸, 깊게 갈라진 꼬리	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
ANGLERFISH	아귀	30	80	150	1.00	10	0.70	#7a5a42	A	57	Lophiomus setigerus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	150	10	30	80	f	t	f	몸보다 큰 머리와 넓은 입, 머리 위 낚싯대 가시	stout	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.21706+09	FISH
ATKA_MACKEREL	임연수어	25	50	140	1.00	10	0.62	#9a9068	A	67	Pleurogrammus azonus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	140	10	25	50	f	t	f	노르스름한 몸에 흐린 검은 세로 띠, 긴 등지느러미 하나	stream	NIFS,NIBR	{"seasons":{"WINTER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
CHINESE_HERRING	준치	30	50	130	1.00	10	0.60	#b4bcc8	A	75	Ilisha elongata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	130	10	30	50	f	t	f	납작하고 넓은 은빛 몸, 위로 향한 입	stream	NIFS,NIBR	{"seasons":{"SPRING":1.5}}	2026-11-18 11:16:14.21706+09	FISH
SWEETFISH	은어	15	30	130	1.00	10	0.60	#8f9a6a	A	76	Plecoglossus altivelis	FRESH	HAN_RIVER	SHORE	130	10	15	30	f	t	f	올리브빛 등, 가슴 옆 노란 점, 수박 향이 나는 맑은 물 물고기	stream	NIBR,NNIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
SNAILFISH	꼼치(물메기)	30	60	120	1.00	10	0.58	#d69a92	A	84	Liparis tanakae	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	120	10	30	60	f	t	f	비늘 없는 흐물흐물한 몸, 둥근 머리와 꼬리까지 이어진 지느러미	goby	NIFS,NIBR	{"seasons":{"WINTER":2}}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_SHINER	쉬리	8	14	120	1.00	10	0.56	#6f7f4a	A	85	Coreoleuciscus splendidus	FRESH	HAN_RIVER	SHORE	120	10	8	14	f	t	f	한국에만 사는 물고기, 검은 띠와 주황 띠가 나란한 옆구리	slender	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
FILEFISH	쥐치	15	30	90	1.00	10	0.50	#8a7c62	B	95	Stephanolepis cirrhifer	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	90	10	15	30	f	t	f	머리 위 긴 가시 하나, 까끌한 껍질의 납작한 몸	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.3}}	2026-11-18 11:16:14.21706+09	FISH
MARBLED_ROCKFISH	쏨뱅이	15	30	85	1.00	10	0.52	#b0503c	B	100	Sebastiscus marmoratus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	85	10	15	30	f	t	f	가시 많은 큰 머리, 붉은 갈색 몸에 흰 얼룩	stout	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
ALASKA_POLLOCK	명태	30	60	80	1.00	10	0.50	#8f8a72	B	105	Gadus chalcogrammus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	80	10	30	60	f	t	f	등지느러미 셋, 아래턱이 튀어나온 갈색 얼룩 몸	stream	NIFS,NIBR	{"seasons":{"WINTER":2.5,"SUMMER":0.5}}	2026-11-18 11:16:14.21706+09	FISH
SANDFISH	도루묵	15	25	70	1.00	10	0.46	#a8925c	B	117	Arctoscopus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	70	10	15	25	f	t	f	비늘 없는 몸, 위로 향한 입과 부채 같은 큰 가슴지느러미	stout	NIFS,NIBR	{"seasons":{"WINTER":2}}	2026-11-18 11:16:14.21706+09	FISH
RAINBOW_TROUT	무지개송어	25	60	70	1.00	10	0.54	#8a9a88	B	118	Oncorhynchus mykiss	FRESH	HAN_RIVER	SHORE	70	10	25	60	f	t	f	옆구리에 무지개 같은 분홍 띠와 검은 점	stream	NIBR,NNIBR	{"seasons":{"WINTER":1.3}}	2026-11-18 11:16:14.21706+09	FISH
JAPANESE_WHITING	보리멸	15	30	60	1.00	10	0.44	#d6c8a8	B	135	Sillago japonica	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	60	10	15	30	f	t	f	뾰족한 주둥이의 가늘고 긴 모래빛 몸	slender	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
KOREAN_AUCHA_PERCH	꺽지	10	20	60	1.00	10	0.50	#8a8a4a	B	136	Coreoperca herzi	FRESH	HAN_RIVER	SHORE	60	10	10	20	f	t	f	한국 고유종, 아가미 덮개에 노란 테 두른 검은 눈점	stout	NIBR,NNIBR	{"night":1.3}	2026-11-18 11:16:14.21706+09	FISH
LARGEMOUTH_BASS	배스	25	55	60	1.00	10	0.52	#6e8a4a	B	137	Micropterus salmoides	FRESH	HAN_RIVER	SHORE	60	10	25	55	f	t	f	눈 뒤까지 찢어진 큰 입, 옆구리 검은 들쭉날쭉 줄	stout	NIBR,NNIBR	{"seasons":{"SPRING":1.3}}	2026-11-18 11:16:14.21706+09	FISH
PEARL_CHROMIS	자리돔	8	15	40	1.00	10	0.30	#4a5670	C	147	Chromis notata	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	40	10	8	15	f	t	f	작고 짙은 몸, 등지느러미 뒤 끝 흰 점	deep	NIFS,NIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
PACIFIC_HERRING	청어	20	35	30	1.00	10	0.30	#4a7a96	C	159	Clupea pallasii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	20	35	f	t	f	푸른 등과 은빛 배, 매끈한 몸	slender	NIFS,NIBR	{"seasons":{"WINTER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
HALFBEAK	학꽁치	20	40	30	1.00	10	0.28	#7fa6b0	C	160	Hyporhamphus sajori	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	30	10	20	40	f	t	f	바늘처럼 길게 뻗은 아래턱, 가는 은빛 몸	slender	NIFS,NIBR	{"seasons":{"SPRING":1.3}}	2026-11-18 11:16:14.21706+09	FISH
BLUEGILL	블루길	10	25	30	1.00	10	0.30	#7a9a6a	C	161	Lepomis macrochirus	FRESH	HAN_RIVER	SHORE	30	10	10	25	f	t	f	둥글납작한 몸, 아가미 끝 검푸른 점과 주황 가슴	deep	NIBR,NNIBR	{"seasons":{"SUMMER":1.3}}	2026-11-18 11:16:14.21706+09	FISH
POND_SMELT	빙어	6	15	30	1.00	10	0.20	#c2ccd0	C	162	Hypomesus nipponensis	FRESH	HAN_RIVER	SHORE	30	10	6	15	f	t	f	투명한 듯한 가는 은빛 몸, 겨울 얼음낚시 물고기	slender	NIBR,NNIBR	{"seasons":{"WINTER":2.5,"SUMMER":0.5}}	2026-11-18 11:16:14.21706+09	FISH
SARDINE	정어리	15	25	20	1.00	10	0.22	#5a86a8	C	183	Sardinops melanostictus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	15	25	f	t	f	푸른 등, 옆구리에 한 줄로 늘어선 검은 점	slender	NIFS,NIBR	{}	2026-11-18 11:16:14.21706+09	FISH
SAND_LANCE	까나리	10	20	20	1.00	10	0.18	#9ab4c0	C	184	Ammodytes personatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	10	20	f	t	f	연필처럼 가늘고 긴 몸, 튀어나온 아래턱	slender	NIFS,NIBR	{"seasons":{"SPRING":1.5}}	2026-11-18 11:16:14.21706+09	FISH
CHINESE_MINNOW	버들치	6	15	20	1.00	10	0.18	#8a8456	C	186	Rhynchocypris oxycephalus	FRESH	HAN_RIVER	SHORE	20	10	6	15	f	t	f	작은 점이 흩뿌려진 올리브빛 가는 몸, 맑은 계곡 물고기	slender	NIBR,NNIBR	{}	2026-11-18 11:16:14.21706+09	FISH
POND_LOACH	미꾸라지	8	18	20	1.00	10	0.20	#9a7448	C	187	Misgurnus anguillicaudatus	FRESH	HAN_RIVER	SHORE	20	10	8	18	f	t	f	미끈하고 긴 몸, 입가 수염 다섯 쌍	eel	NIBR,NNIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
ROCKFISH	조피볼락(우럭)	20	40	150	0.10	6	0.64	#746d62	A	51	Sebastes schlegelii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	160	10	20	40	t	t	f	가시 등지느러미와 얼룩무늬	stout	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.21706+09	FISH
FLYING_FISH	날치	25	35	9	1.00	14	0.40	#4f7ea8	C	145	Cheilopogon agoo	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	40	10	25	35	f	t	f	날개처럼 큰 가슴지느러미, 푸른 등	slender	NIFS,NIBR	{"seasons":{"SUMMER":1.5}}	2026-11-18 11:16:14.21706+09	FISH
PACIFIC_SAURY	꽁치	25	35	8	1.00	12	0.30	#5878a0	C	146	Cololabis saira	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	40	10	25	35	f	t	f	가늘고 긴 청색 몸체	slender	NIFS,NIBR	{"seasons":{"AUTUMN":2}}	2026-11-18 11:16:14.21706+09	FISH
CATFISH	메기	30	70	7	1.00	13	0.40	#5a5348	C	154	Silurus asotus	FRESH	HAN_RIVER	SHORE	30	10	30	70	f	t	f	수염과 넓은 머리	catfish	NIBR,NNIBR	{"night":1.5,"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
MACKEREL	고등어	25	45	75	0.20	10	0.48	#4a7aa8	B	143	Scomber japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	50	10	25	45	t	t	f	푸른 등 물결무늬	stream	NIFS,NIBR	{}	2026-11-18 11:16:14.21706+09	FISH
JACK_MACKEREL	전갱이	18	30	30	0.20	16	0.32	#9baab0	C	144	Trachurus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	40	10	18	30	t	t	f	은색 몸과 노란 옆줄	stream	NIFS,NIBR	{}	2026-11-18 11:16:14.21706+09	FISH
GOBY	망둑어(문절망둑)	10	25	4	1.00	15	0.20	#a39a7c	C	182	Acanthogobius flavimanus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	20	10	10	25	f	t	f	큰 머리와 바닥 지느러미	goby	NIFS,NIBR	{"baits":["LUGWORM"]}	2026-11-18 11:16:14.21706+09	FISH
ANCHOVY	멸치	8	15	30	0.25	25	0.18	#b6c9d6	C	198	Engraulis japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	10	10	8	15	t	t	f	작고 반짝이는 은색 몸체	slender	NIFS,NIBR	{}	2026-11-18 11:16:14.21706+09	FISH
MINNOW	송사리	5	9	15	0.20	40	0.12	#a9c9d7	C	199	Oryzias sinensis	FRESH	HAN_RIVER	SHORE	10	10	3	5	t	t	f	작고 투명한 몸	slender	NIBR,NNIBR	{"baits":["DOUGH"]}	2026-11-18 11:16:14.21706+09	FISH
BULLHEAD_WRASSE	혹돔	40	100	300	1.00	10	0.83	#8a4a55	S	31	Semicossyphus reticulatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	300	10	40	100	f	t	f	어른이 되면 이마에 큰 혹이 솟는 붉은 놀래기	stout	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
RED_STINGRAY	노랑가오리	40	100	280	1.00	10	0.82	#9a7a4a	S	34	Hemitrygon akajei	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	280	10	40	100	f	t	t	배가 노란 둥근 가오리, 꼬리에 독가시	flat	NIFS,NIBR	{"seasons":{"SUMMER":1.3},"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
YELLOW_GROUPER	구문쟁이	25	60	180	1.00	10	0.75	#9a7a48	A	41	Epinephelus awoara	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	180	10	25	60	f	t	f	노르스름한 몸에 굵은 갈색 띠, 지느러미 끝 노란 테	grouper	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
SMALLSCALE_BLACKFISH	긴꼬리벵에돔	25	60	170	1.00	10	0.74	#3d4a52	A	46	Girella leonina	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	25	60	f	t	f	벵에돔보다 꼬리가 길고 아가미 끝이 검은 갯바위 물고기	deep	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
BLACKTIP_GROUPER	홍바리	20	40	170	1.00	10	0.72	#d0583e	A	47	Epinephelus fasciatus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	20	40	f	t	f	붉은 몸에 흐린 세로 띠, 등지느러미 끝이 검다	grouper	NIFS,NIBR	{"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
OBSCURE_PUFFER	황복	20	45	300	1.00	10	0.86	#c8a04a	S	32	Takifugu obscurus	FRESH	HAN_RIVER	SHORE	300	10	20	45	f	t	t	봄에 한강 · 임진강을 거슬러 오르는 노란 복어, 독이 있다	round	NIBR,NNIBR	{"seasons":{"SPRING":2},"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	FISH
JAPANESE_SPINY_LOBSTER	닭새우	20	35	420	1.00	10	0.86	#9a3a2a	S	20	Panulirus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	420	10	20	35	f	t	f	굵은 더듬이와 가시 돋친 붉은 갑옷, 집게 없는 바닷가재	shrimp	NIFS,NIBR	{"night":1.5,"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	CRUSTACEAN
SNOW_CRAB	대게	10	15	400	1.00	10	0.84	#c8783a	S	22	Chionoecetes opilio	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	400	10	10	15	f	t	f	대나무처럼 곧고 긴 다리, 동해 겨울 별미	crab	NIFS,NIBR	{"seasons":{"WINTER":2},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	CRUSTACEAN
BOTAN_SHRIMP	도화새우	12	20	190	1.00	10	0.68	#e07a6a	A	39	Pandalus hypsinotus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	190	10	12	20	f	t	f	복숭아꽃처럼 붉은 몸에 흰 점, 동해 깊은 바다 큰 새우	shrimp	NIFS,NIBR	{"seasons":{"WINTER":1.3},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	CRUSTACEAN
HAIRY_CRAB	털게	8	12	180	1.00	10	0.66	#b0603a	A	42	Erimacrus isenbeckii	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	180	10	8	12	f	t	f	온몸이 짧은 털로 덮인 동해 게, 짧고 굵은 다리	crab	NIFS,NIBR	{"seasons":{"SPRING":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	CRUSTACEAN
KURUMA_PRAWN	보리새우	12	25	170	1.00	10	0.64	#c8a07a	A	48	Penaeus japonicus	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	12	25	f	t	f	몸에 짙은 줄무늬가 감긴 큰 새우, 꼬리 끝 노랗고 파랗다	shrimp	NIFS,NIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	CRUSTACEAN
GIANT_PACIFIC_OCTOPUS	대문어	60	200	450	1.00	10	0.88	#b0503a	S	17	Enteroctopus dofleini	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	450	10	60	200	f	t	f	팔을 펴면 몇 미터가 되는 동해 큰 문어, 주름진 붉은 피부	octopus	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["SQUID"]}	2026-11-18 11:16:14.430699+09	CEPHALOPOD
COMMON_OCTOPUS	참문어	30	90	170	1.00	10	0.68	#a0704a	A	49	Octopus sinensis	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	30	90	f	t	f	남해 · 제주 갯바위의 돌문어, 색을 바꿔 숨는다	octopus	NIFS,NIBR	{"night":1.5,"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	CEPHALOPOD
BIGFIN_REEF_SQUID	흰오징어	20	45	170	1.00	10	0.66	#d8c8b0	A	50	Sepioteuthis lessoniana	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	20	45	f	t	f	몸 전체를 두른 넓은 지느러미, 제주 무늬오징어	squid	NIFS,NIBR	{"seasons":{"AUTUMN":1.5},"night":1.3,"baits":["SHRIMP"]}	2026-11-18 11:16:14.430699+09	CEPHALOPOD
MOTTLED_SKATE	홍어	50	120	380	1.00	10	0.82	#7d7350	S	23	Beringraja pulchra	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	380	10	50	120	f	t	f	마름모꼴 납작한 몸과 뾰족한 주둥이, 가는 꼬리	flat	NIFS,NIBR	{"seasons":{"WINTER":1.5},"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
AMUR_STURGEON	철갑상어	60	150	300	1.00	10	0.88	#7a7466	S	30	Acipenser schrenckii	FRESH	HAN_RIVER	SHORE	300	10	60	150	f	t	f	등과 옆구리에 갑옷 같은 뼈판 줄, 수염 네 가닥	shark	NIBR,NNIBR	{"night":1.5,"baits":["LUGWORM"]}	2026-11-18 11:16:14.430699+09	FISH
CHUM_SALMON	연어	50	90	180	1.00	10	0.72	#6f8aa3	A	40	Oncorhynchus keta	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	180	10	50	90	f	t	f	은빛 방추형 몸, 푸른 등과 굵은 꼬리자루	stream	NIFS,NIBR	{"seasons":{"AUTUMN":2}}	2026-11-18 11:16:14.430699+09	FISH
JOHN_DORY	달고기	25	50	170	1.00	10	0.66	#a8a888	A	45	Zeus faber	SEA	WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE	SHORE	170	10	25	50	f	t	f	옆구리 한가운데 동그란 검은 점, 실처럼 긴 등지느러미 가시	deep	NIFS,NIBR	{}	2026-11-18 11:16:14.430699+09	FISH
\.


--
-- Data for Name: fishing_boat_trips; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_boat_trips (id, player_id, boat_type, access, zone_code, fee, bait_left, status, started_at, expires_at, ended_at, end_reason) FROM stdin;
\.


--
-- Data for Name: fishing_flags; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_flags (code, enabled, updated_at, updated_by) FROM stdin;
FISHING_V2	t	2026-11-18 11:16:11.890114+09	\N
FISH_COLLECTION	t	2026-11-18 11:16:11.925484+09	\N
BOAT_FISHING	t	2026-11-18 11:16:11.950011+09	\N
\.


--
-- Data for Name: fishing_grade_mix; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_grade_mix (access, grade, percent) FROM stdin;
SHORE	C	27.500
SHORE	B	27.500
SHORE	A	35.000
SHORE	S	8.000
SHORE	S+	2.000
COASTAL_BOAT	C	27.500
COASTAL_BOAT	B	27.500
COASTAL_BOAT	A	35.000
COASTAL_BOAT	S	8.000
COASTAL_BOAT	S+	2.000
OFFSHORE_BOAT	C	27.500
OFFSHORE_BOAT	B	27.500
OFFSHORE_BOAT	A	35.000
OFFSHORE_BOAT	S	8.000
OFFSHORE_BOAT	S+	2.000
\.


--
-- Data for Name: fishing_pace_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_pace_events (id, player_id, kind, reasons, metrics, cooldown_until, created_at) FROM stdin;
\.


--
-- Data for Name: fishing_pace_state; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_pace_state (player_id, warned_at, warn_reasons, cooldown_until, cooldown_reasons, cooldown_count, last_cooldown_at, updated_at) FROM stdin;
\.


--
-- Data for Name: fishing_rod_attempt_receipts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.fishing_rod_attempt_receipts (player_id, request_key, created_at) FROM stdin;
\.


--
-- Data for Name: flower_gifts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.flower_gifts (id, sender_id, recipient_id, item_code, bond_gained, created_at) FROM stdin;
\.


--
-- Data for Name: flyway_schema_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.flyway_schema_history (installed_rank, version, description, type, script, checksum, installed_by, installed_on, execution_time, success) FROM stdin;
1	1	foundation	SQL	V1__foundation.sql	-68301154	seoulisland	2026-11-18 02:16:03.959643	88	t
2	2	legacy demo	SQL	V2__legacy_demo.sql	-1802572925	seoulisland	2026-11-18 02:16:04.122327	28	t
3	3	mvp2 quest schema	SQL	V3__mvp2_quest_schema.sql	1913981913	seoulisland	2026-11-18 02:16:04.175495	37	t
4	4	fruit quest content	SQL	V4__fruit_quest_content.sql	-700385063	seoulisland	2026-11-18 02:16:04.265979	6	t
5	5	gyeongdong fruit placement	SQL	V5__gyeongdong_fruit_placement.sql	1805023127	seoulisland	2026-11-18 02:16:04.305998	3	t
6	6	mvp3 generation	SQL	V6__mvp3_generation.sql	-2129757308	seoulisland	2026-11-18 02:16:04.343171	74	t
7	7	seed mvp3	SQL	V7__seed_mvp3.sql	-151609136	seoulisland	2026-11-18 02:16:04.461933	7	t
8	8	retention purge	SQL	V8__retention_purge.sql	1260934979	seoulisland	2026-11-18 02:16:04.510671	6	t
9	9	free vehicle save	SQL	V9__free_vehicle_save.sql	-1207409162	seoulisland	2026-11-18 02:16:04.554439	2	t
10	10	creation market	SQL	V10__creation_market.sql	-691642534	seoulisland	2026-11-18 02:16:04.578039	56	t
11	11	player profiles	SQL	V11__player_profiles.sql	-541793386	seoulisland	2026-11-18 02:16:04.67735	6	t
12	12	market previews	SQL	V12__market_previews.sql	300793886	seoulisland	2026-11-18 02:16:04.707998	3	t
13	13	generation retry backoff	SQL	V13__generation_retry_backoff.sql	-1462330127	seoulisland	2026-11-18 02:16:04.724051	2	t
14	15	property housing	SQL	V15__property_housing.sql	1071867234	seoulisland	2026-11-18 02:16:04.762461	25	t
15	16	quest chains	SQL	V16__quest_chains.sql	650487921	seoulisland	2026-11-18 02:16:04.800252	19	t
16	17	customization	SQL	V17__customization.sql	1144051207	seoulisland	2026-11-18 02:16:04.832148	7	t
17	19	generation charges	SQL	V19__generation_charges.sql	2134752280	seoulisland	2026-11-18 02:16:04.871308	17	t
18	20	vehicle market	SQL	V20__vehicle_market.sql	1840585420	seoulisland	2026-11-18 02:16:04.921288	20	t
19	21	analytics events	SQL	V21__analytics_events.sql	-175811368	seoulisland	2026-11-18 02:16:04.960823	11	t
20	22	bank lottery	SQL	V22__bank_lottery.sql	1374416914	seoulisland	2026-11-18 02:16:05.005332	18	t
21	23	worker heartbeats	SQL	V23__worker_heartbeats.sql	-423952584	seoulisland	2026-11-18 02:16:05.049319	5	t
22	24	bank loans	SQL	V24__bank_loans.sql	258120687	seoulisland	2026-11-18 02:16:05.066791	21	t
23	25	player properties	SQL	V25__player_properties.sql	913921728	seoulisland	2026-11-18 02:16:05.10566	10	t
24	26	daily repeat quests	SQL	V26__daily_repeat_quests.sql	154610747	seoulisland	2026-11-18 02:16:05.150237	6	t
25	27	daily quest pool	SQL	V27__daily_quest_pool.sql	-640817389	seoulisland	2026-11-18 02:16:05.170938	3	t
26	28	vehicle appearance	SQL	V28__vehicle_appearance.sql	-398924198	seoulisland	2026-11-18 02:16:05.196613	2	t
27	29	property economy	SQL	V29__property_economy.sql	-1651516052	seoulisland	2026-11-18 02:16:05.240193	20	t
28	30	daily quest bonus	SQL	V30__daily_quest_bonus.sql	-486681278	seoulisland	2026-11-18 02:16:05.291134	6	t
29	31	vehicle customization	SQL	V31__vehicle_customization.sql	-1091218079	seoulisland	2026-11-18 02:16:05.337949	49	t
30	32	landmark quest destinations	SQL	V32__landmark_quest_destinations.sql	2006337340	seoulisland	2026-11-18 02:16:05.406647	4	t
31	33	friends messages	SQL	V33__friends_messages.sql	-131501874	seoulisland	2026-11-18 02:16:05.450231	18	t
32	34	player mail	SQL	V34__player_mail.sql	103060448	seoulisland	2026-11-18 02:16:05.499258	10	t
33	35	player outfits	SQL	V35__player_outfits.sql	804417827	seoulisland	2026-11-18 02:16:05.557273	8	t
34	36	world scale 1 5	SQL	V36__world_scale_1_5.sql	1367197189	seoulisland	2026-11-18 02:16:05.601659	4	t
35	37	coop site progress	SQL	V37__coop_site_progress.sql	590982175	seoulisland	2026-11-18 02:16:05.632024	9	t
36	38	kart races	SQL	V38__kart_races.sql	-1002334296	seoulisland	2026-11-18 02:16:05.690769	15	t
37	39	gangwon casino	SQL	V39__gangwon_casino.sql	98220472	seoulisland	2026-11-18 02:16:05.716144	8	t
38	40	wide han river	SQL	V40__wide_han_river.sql	-573142653	seoulisland	2026-11-18 02:16:05.762953	5	t
39	41	vehicle models	SQL	V41__vehicle_models.sql	-630831675	seoulisland	2026-11-18 02:16:05.807173	24	t
40	42	drawn vehicles	SQL	V42__drawn_vehicles.sql	-1716396584	seoulisland	2026-11-18 02:16:05.847528	13	t
41	43	property development visits	SQL	V43__property_development_visits.sql	-1794107181	seoulisland	2026-11-18 02:16:05.883023	17	t
42	44	property market history	SQL	V44__property_market_history.sql	-1686185979	seoulisland	2026-11-18 02:16:05.935637	7	t
43	45	property minute income	SQL	V45__property_minute_income.sql	1976627705	seoulisland	2026-11-18 02:16:05.964403	2	t
44	46	customization chassis fit	SQL	V46__customization_chassis_fit.sql	173728591	seoulisland	2026-11-18 02:16:05.983164	2	t
45	47	fruit guide off real road	SQL	V47__fruit_guide_off_real_road.sql	686810179	seoulisland	2026-11-18 02:16:05.993829	1	t
46	48	kart tracks and modes	SQL	V48__kart_tracks_and_modes.sql	-1805206550	seoulisland	2026-11-18 02:16:06.023999	7	t
47	49	vehicle image consent	SQL	V49__vehicle_image_consent.sql	-463215393	seoulisland	2026-11-18 02:16:06.06518	1	t
48	50	property catalog and apartments	SQL	V50__property_catalog_and_apartments.sql	-789989693	seoulisland	2026-11-18 02:16:06.08123	9	t
49	51	retire property shops	SQL	V51__retire_property_shops.sql	-400840644	seoulisland	2026-11-18 02:16:06.122806	6	t
50	52	farmland catalog	SQL	V52__farmland_catalog.sql	-1420374542	seoulisland	2026-11-18 02:16:06.137269	5	t
51	53	farm	SQL	V53__farm.sql	-112081172	seoulisland	2026-11-18 02:16:06.176316	14	t
52	54	road races	SQL	V54__road_races.sql	-357827838	seoulisland	2026-11-18 02:16:06.213202	10	t
53	55	officetel catalog	SQL	V55__officetel_catalog.sql	1817614777	seoulisland	2026-11-18 02:16:06.256103	4	t
54	56	customization snapshots	SQL	V56__customization_snapshots.sql	-1224867438	seoulisland	2026-11-18 02:16:06.295233	8	t
55	57	design market	SQL	V57__design_market.sql	1799173508	seoulisland	2026-11-18 02:16:06.332704	13	t
56	58	farm island ownership	SQL	V58__farm_island_ownership.sql	1466472917	seoulisland	2026-11-18 02:16:06.365671	6	t
57	59	casino roulette	SQL	V59__casino_roulette.sql	1439908029	seoulisland	2026-11-18 02:16:06.384394	37	t
58	60	race boards and ghosts	SQL	V60__race_boards_and_ghosts.sql	-1331698412	seoulisland	2026-11-18 02:16:06.432418	14	t
59	61	kart room results	SQL	V61__kart_room_results.sql	-1304458386	seoulisland	2026-11-18 02:16:06.470816	9	t
60	63	songpa residences	SQL	V63__songpa_residences.sql	1896272423	seoulisland	2026-11-18 02:16:06.515981	4	t
61	64	race events and seasons	SQL	V64__race_events_and_seasons.sql	44248190	seoulisland	2026-11-18 02:16:06.561622	22	t
62	65	kart race tickets	SQL	V65__kart_race_tickets.sql	1689409543	seoulisland	2026-11-18 02:16:06.614667	5	t
63	66	npc memories	SQL	V66__npc_memories.sql	5510556	seoulisland	2026-11-18 02:16:06.653156	8	t
64	67	landmark real positions	SQL	V67__landmark_real_positions.sql	-1722839429	seoulisland	2026-11-18 02:16:06.694722	2	t
65	68	farm tower	SQL	V68__farm_tower.sql	-1546994466	seoulisland	2026-11-18 02:16:06.713732	6	t
66	69	player creations	SQL	V69__player_creations.sql	-1854959462	seoulisland	2026-11-18 02:16:06.749381	7	t
67	70	clinic face parts	SQL	V70__clinic_face_parts.sql	1179489383	seoulisland	2026-11-18 02:16:06.789878	2	t
68	71	residences start empty	SQL	V71__residences_start_empty.sql	651832901	seoulisland	2026-11-18 02:16:06.825833	3	t
69	72	supercar models	SQL	V72__supercar_models.sql	1468209258	seoulisland	2026-11-18 02:16:06.858905	1	t
70	20261023023045	fruit quest daily limit	SQL	V20261023023045__fruit_quest_daily_limit.sql	340548965	seoulisland	2026-11-18 02:16:06.876684	1	t
71	20261023023533	design listing fingerprint	SQL	V20261023023533__design_listing_fingerprint.sql	-1317269303	seoulisland	2026-11-18 02:16:06.885833	3	t
72	20261023023817	road race tickets reward cap	SQL	V20261023023817__road_race_tickets_reward_cap.sql	-1574442690	seoulisland	2026-11-18 02:16:06.905297	6	t
73	20261023033345	drawn gun battle	SQL	V20261023033345__drawn_gun_battle.sql	1465453691	seoulisland	2026-11-18 02:16:06.944913	11	t
74	20261023034722	casino roulette lobbies	SQL	V20261023034722__casino_roulette_lobbies.sql	1494901781	seoulisland	2026-11-18 02:16:06.973794	4	t
75	20261023043742	landmark gwanghwamun namsan	SQL	V20261023043742__landmark_gwanghwamun_namsan.sql	1821181898	seoulisland	2026-11-18 02:16:06.987945	2	t
76	20261023050549	customization artifact real model	SQL	V20261023050549__customization_artifact_real_model.sql	496412953	seoulisland	2026-11-18 02:16:07.012478	1	t
77	20261023053334	announcements maintenance	SQL	V20261023053334__announcements_maintenance.sql	-4634447	seoulisland	2026-11-18 02:16:07.026989	10	t
78	20261023055153	single supercar	SQL	V20261023055153__single_supercar.sql	-2041173362	seoulisland	2026-11-18 02:16:07.07486	4	t
79	20261023062901	sanctions and player reports	SQL	V20261023062901__sanctions_and_player_reports.sql	-1937944533	seoulisland	2026-11-18 02:16:07.117236	20	t
80	20261023070941	duckboat room results	SQL	V20261023070941__duckboat_room_results.sql	1430802897	seoulisland	2026-11-18 02:16:07.146196	8	t
81	20261023131111	admin actions	SQL	V20261023131111__admin_actions.sql	1690219733	seoulisland	2026-11-18 02:16:07.173323	10	t
82	20261023132907	play sessions	SQL	V20261023132907__play_sessions.sql	-2098925737	seoulisland	2026-11-18 02:16:07.193237	16	t
83	20261023134353	admin notice mail	SQL	V20261023134353__admin_notice_mail.sql	-2090289529	seoulisland	2026-11-18 02:16:07.220645	1	t
84	20261023143043	racing league records	SQL	V20261023143043__racing_league_records.sql	-1059919789	seoulisland	2026-11-18 02:16:07.245728	19	t
85	20261023144745	racing league rank	SQL	V20261023144745__racing_league_rank.sql	916271642	seoulisland	2026-11-18 02:16:07.300583	6	t
86	20261023150543	racing league rooms	SQL	V20261023150543__racing_league_rooms.sql	1021525669	seoulisland	2026-11-18 02:16:07.337803	3	t
87	20261023153001	racing league season rewards	SQL	V20261023153001__racing_league_season_rewards.sql	-132227119	seoulisland	2026-11-18 02:16:07.369636	18	t
88	20261023225247	racing f1 island look	SQL	V20261023225247__racing_f1_island_look.sql	678478497	seoulisland	2026-11-18 02:16:07.422443	2	t
89	20261024025525	npc bonds	SQL	V20261024025525__npc_bonds.sql	-1928632579	seoulisland	2026-11-18 02:16:07.463898	3	t
90	20261024050509	racing rewards seen	SQL	V20261024050509__racing_rewards_seen.sql	605386678	seoulisland	2026-11-18 02:16:07.486741	1	t
91	20261024050925	f1 grand prix progress	SQL	V20261024050925__f1_grand_prix_progress.sql	1116988575	seoulisland	2026-11-18 02:16:07.507232	7	t
92	20261024075851	npc bonds together	SQL	V20261024075851__npc_bonds_together.sql	-1376599675	seoulisland	2026-11-18 02:16:07.529013	1	t
93	20261024082755	npc known facts	SQL	V20261024082755__npc_known_facts.sql	90460114	seoulisland	2026-11-18 02:16:07.548488	4	t
94	20261024090055	npc requests	SQL	V20261024090055__npc_requests.sql	1925250148	seoulisland	2026-11-18 02:16:07.580475	10	t
95	20261024090056	npc reports	SQL	V20261024090056__npc_reports.sql	1886518553	seoulisland	2026-11-18 02:16:07.621053	8	t
96	20261024112813	npc looks	SQL	V20261024112813__npc_looks.sql	-876894174	seoulisland	2026-11-18 02:16:07.673225	5	t
97	20261024125022	drawn vehicle side source	SQL	V20261024125022__drawn_vehicle_side_source.sql	-1288549949	seoulisland	2026-11-18 02:16:07.712564	5	t
98	20261024132340	lotte world entrance	SQL	V20261024132340__lotte_world_entrance.sql	-980709328	seoulisland	2026-11-18 02:16:07.736963	1	t
99	20261024145417	feedback tickets	SQL	V20261024145417__feedback_tickets.sql	-1031305928	seoulisland	2026-11-18 02:16:07.763884	35	t
100	20261024151113	player report reasons	SQL	V20261024151113__player_report_reasons.sql	-1232818204	seoulisland	2026-11-18 02:16:07.842005	2	t
101	20261024151227	qa rewards	SQL	V20261024151227__qa_rewards.sql	14623314	seoulisland	2026-11-18 02:16:07.870185	4	t
102	20261024154355	coex bongeunsa entrance	SQL	V20261024154355__coex_bongeunsa_entrance.sql	-587171479	seoulisland	2026-11-18 02:16:07.882612	2	t
103	20261024160455	garage 201 gangdong	SQL	V20261024160455__garage_201_gangdong.sql	943832682	seoulisland	2026-11-18 02:16:07.933179	1	t
104	20261024162815	qa gitlab sync	SQL	V20261024162815__qa_gitlab_sync.sql	646554197	seoulisland	2026-11-18 02:16:07.945874	8	t
105	20261024164611	yeouido saetgang south	SQL	V20261024164611__yeouido_saetgang_south.sql	-1622391513	seoulisland	2026-11-18 02:16:07.985425	1	t
106	20261024173955	casino escrows	SQL	V20261024173955__casino_escrows.sql	-1748547788	seoulisland	2026-11-18 02:16:07.99617	9	t
107	20261024181735	minigame runs and f1 lap check	SQL	V20261024181735__minigame_runs_and_f1_lap_check.sql	1806930589	seoulisland	2026-11-18 02:16:08.036888	21	t
108	20261024194731	landmark gwanghwamun coex move	SQL	V20261024194731__landmark_gwanghwamun_coex_move.sql	575708599	seoulisland	2026-11-18 02:16:08.094459	2	t
109	20261024195426	admin dashboard campaigns readonly	SQL	V20261024195426__admin_dashboard_campaigns_readonly.sql	1676833481	seoulisland	2026-11-18 02:16:08.117291	27	t
110	20261025031430	racing results rank optional	SQL	V20261025031430__racing_results_rank_optional.sql	1665863720	seoulisland	2026-11-18 02:16:08.163264	2	t
111	20261026010834	rename garage workshop parcels	SQL	V20261026010834__rename_garage_workshop_parcels.sql	-1820234198	seoulisland	2026-11-18 02:16:08.193585	2	t
112	20261026012038	property no holding income	SQL	V20261026012038__property_no_holding_income.sql	1816955558	seoulisland	2026-11-18 02:16:08.223726	6	t
113	20261026021123	vehicle no capacity no parking	SQL	V20261026021123__vehicle_no_capacity_no_parking.sql	1699770396	seoulisland	2026-11-18 02:16:08.253071	2	t
114	20261026034258	racing xp	SQL	V20261026034258__racing_xp.sql	2081866504	seoulisland	2026-11-18 02:16:08.289108	7	t
115	20261026035429	npc report handling	SQL	V20261026035429__npc_report_handling.sql	1230242935	seoulisland	2026-11-18 02:16:08.339068	4	t
116	20261026041813	retire garage land parcels	SQL	V20261026041813__retire_garage_land_parcels.sql	345511141	seoulisland	2026-11-18 02:16:08.374758	1	t
117	20261026050937	sea fishing market	SQL	V20261026050937__sea_fishing_market.sql	1367255559	seoulisland	2026-11-18 02:16:08.386851	12	t
118	20261026072949	home placements	SQL	V20261026072949__home_placements.sql	540880298	seoulisland	2026-11-18 02:16:08.428419	4	t
119	20261026072951	retire songpa houses	SQL	V20261026072951__retire_songpa_houses.sql	544409817	seoulisland	2026-11-18 02:16:08.468478	5	t
120	20261026073556	vehicle grade prices and drawn save cost	SQL	V20261026073556__vehicle_grade_prices_and_drawn_save_cost.sql	-757470754	seoulisland	2026-11-18 02:16:08.501669	2	t
121	20261026080321	home placement bans	SQL	V20261026080321__home_placement_bans.sql	1491322063	seoulisland	2026-11-18 02:16:08.522918	5	t
122	20261027000257	roulette eight players	SQL	V20261027000257__roulette_eight_players.sql	1399550509	seoulisland	2026-11-18 02:16:08.553752	1	t
123	20261027003719	racing results arcade mode	SQL	V20261027003719__racing_results_arcade_mode.sql	269075525	seoulisland	2026-11-18 02:16:08.562299	1	t
124	20261027022009	player onboarding	SQL	V20261027022009__player_onboarding.sql	-1776257838	seoulisland	2026-11-18 02:16:08.592394	5	t
125	20261027022409	resident top equipment	SQL	V20261027022409__resident_top_equipment.sql	-447658662	seoulisland	2026-11-18 02:16:08.628933	8	t
126	20261027023059	wear slots layering	SQL	V20261027023059__wear_slots_layering.sql	-704256259	seoulisland	2026-11-18 02:16:08.643908	2	t
127	20261027041804	remove gate landmarks	SQL	V20261027041804__remove_gate_landmarks.sql	945580077	seoulisland	2026-11-18 02:16:08.676856	5	t
128	20261027050023	multicampus learning	SQL	V20261027050023__multicampus_learning.sql	-938981130	seoulisland	2026-11-18 02:16:08.695847	28	t
129	20261027051448	main story foundation	SQL	V20261027051448__main_story_foundation.sql	-1467533657	seoulisland	2026-11-18 02:16:08.757801	29	t
130	20261027053051	ddp north of cheonggye	SQL	V20261027053051__ddp_north_of_cheonggye.sql	1260540463	seoulisland	2026-11-18 02:16:08.79829	2	t
131	20261027061355	story discoverable places	SQL	V20261027061355__story_discoverable_places.sql	-1689508094	seoulisland	2026-11-18 02:16:08.843027	8	t
132	20261027062759	racing suit singleton	SQL	V20261027062759__racing_suit_singleton.sql	-939036038	seoulisland	2026-11-18 02:16:08.876591	1	t
133	20261027063324	diamond racing titles	SQL	V20261027063324__diamond_racing_titles.sql	-1581045690	seoulisland	2026-11-18 02:16:08.906831	4	t
134	20261027072429	expand story discoverable places	SQL	V20261027072429__expand_story_discoverable_places.sql	215593711	seoulisland	2026-11-18 02:16:08.926247	1	t
135	20261027073909	diamond f1 reward vehicle	SQL	V20261027073909__diamond_f1_reward_vehicle.sql	55311520	seoulisland	2026-11-18 02:16:08.941487	8	t
136	20261027084644	guided livelihood onboarding	SQL	V20261027084644__guided_livelihood_onboarding.sql	-239318422	seoulisland	2026-11-18 02:16:08.980217	3	t
137	20261027121441	player map exploration cells	SQL	V20261027121441__player_map_exploration_cells.sql	814120574	seoulisland	2026-11-18 02:16:09.01458	5	t
138	20261027133455	main story completion acknowledgements	SQL	V20261027133455__main_story_completion_acknowledgements.sql	-444415929	seoulisland	2026-11-18 02:16:09.041414	3	t
139	20261027135721	deepen main story gates	SQL	V20261027135721__deepen_main_story_gates.sql	184565788	seoulisland	2026-11-18 02:16:09.0647	2	t
140	20261027140343	record npc ai turns	SQL	V20261027140343__record_npc_ai_turns.sql	-101960825	seoulisland	2026-11-18 02:16:09.100795	5	t
141	20261027143757	overalls to bottom knit slot	SQL	V20261027143757__overalls_to_bottom_knit_slot.sql	1068394075	seoulisland	2026-11-18 02:16:09.126889	2	t
142	20261028000010	gangnam main story onboarding	SQL	V20261028000010__gangnam_main_story_onboarding.sql	2025793488	seoulisland	2026-11-18 02:16:09.14165	2	t
143	20261028001213	three vehicle tiers	SQL	V20261028001213__three_vehicle_tiers.sql	-2009523305	seoulisland	2026-11-18 02:16:09.161059	3	t
144	20261028002427	operator accounts	SQL	V20261028002427__operator_accounts.sql	-357621422	seoulisland	2026-11-18 02:16:09.187207	5	t
145	20261028002453	nickname change fee	SQL	V20261028002453__nickname_change_fee.sql	2008923021	seoulisland	2026-11-18 02:16:09.207615	2	t
146	20261028005030	player custom titles	SQL	V20261028005030__player_custom_titles.sql	1022812940	seoulisland	2026-11-18 02:16:09.242687	4	t
147	20261028005345	survival rankings rewards	SQL	V20261028005345__survival_rankings_rewards.sql	737760352	seoulisland	2026-11-18 02:16:09.271747	13	t
148	20261028010354	admin f1 entitlement	SQL	V20261028010354__admin_f1_entitlement.sql	1238342373	seoulisland	2026-11-18 02:16:09.316598	2	t
149	20261028011953	grant f1 to oh hyunmin account	SQL	V20261028011953__grant_f1_to_oh_hyunmin_account.sql	1461873177	seoulisland	2026-11-18 02:16:09.339871	3	t
150	20261028012415	coin reason property move	SQL	V20261028012415__coin_reason_property_move.sql	-56597595	seoulisland	2026-11-18 02:16:09.376394	1	t
151	20261028013936	grant f1 to all admin accounts	SQL	V20261028013936__grant_f1_to_all_admin_accounts.sql	139183281	seoulisland	2026-11-18 02:16:09.393995	2	t
152	20261028014125	allow name only titles	SQL	V20261028014125__allow_name_only_titles.sql	1889144025	seoulisland	2026-11-18 02:16:09.420747	1	t
153	20261028022625	hair design market	SQL	V20261028022625__hair_design_market.sql	-671167096	seoulisland	2026-11-18 02:16:09.448382	1	t
154	20261028022838	casino blackjack	SQL	V20261028022838__casino_blackjack.sql	-1780662314	seoulisland	2026-11-18 02:16:09.46835	28	t
155	20261028034620	automatic chat abuse reports	SQL	V20261028034620__automatic_chat_abuse_reports.sql	-2125255937	seoulisland	2026-11-18 02:16:09.530735	2	t
156	20261028040750	restore exploration first story	SQL	V20261028040750__restore_exploration_first_story.sql	-1999920564	seoulisland	2026-11-18 02:16:09.546405	3	t
157	20261028041721	move fruit guide to market stall	SQL	V20261028041721__move_fruit_guide_to_market_stall.sql	655603351	seoulisland	2026-11-18 02:16:09.569641	1	t
158	20261028060209	minigame input mode and story indexes	SQL	V20261028060209__minigame_input_mode_and_story_indexes.sql	-226682941	seoulisland	2026-11-18 02:16:09.590717	3	t
159	20261028063116	gyeongdong square fruit spots	SQL	V20261028063116__gyeongdong_square_fruit_spots.sql	1805153604	seoulisland	2026-11-18 02:16:09.608438	1	t
160	20261028063522	game xp mastery	SQL	V20261028063522__game_xp_mastery.sql	-739916920	seoulisland	2026-11-18 02:16:09.635877	9	t
161	20261028064739	player titles	SQL	V20261028064739__player_titles.sql	-1942665560	seoulisland	2026-11-18 02:16:09.658969	6	t
162	20261028065339	casino blackjack window presence	SQL	V20261028065339__casino_blackjack_window_presence.sql	938324464	seoulisland	2026-11-18 02:16:09.695468	2	t
163	20261028065915	game seasons	SQL	V20261028065915__game_seasons.sql	-2036908683	seoulisland	2026-11-18 02:16:09.719302	12	t
164	20261028070117	mail coin attachment	SQL	V20261028070117__mail_coin_attachment.sql	-1597660851	seoulisland	2026-11-18 02:16:09.760859	2	t
165	20261028080415	rename bell to nyang	SQL	V20261028080415__rename_bell_to_nyang.sql	-367321572	seoulisland	2026-11-18 02:16:09.783629	14	t
166	20261028081329	rename market salon boutique	SQL	V20261028081329__rename_market_salon_boutique.sql	-372126679	seoulisland	2026-11-18 02:16:09.805856	2	t
167	20261028083451	home house style	SQL	V20261028083451__home_house_style.sql	-44536500	seoulisland	2026-11-18 02:16:09.81917	2	t
168	20261028133830	casino blackjack solo bots	SQL	V20261028133830__casino_blackjack_solo_bots.sql	1980107006	seoulisland	2026-11-18 02:16:09.878829	7	t
169	20261028142802	market booths flower gifts	SQL	V20261028142802__market_booths_flower_gifts.sql	-1365152819	seoulisland	2026-11-18 02:16:09.918535	8	t
170	20261028144904	gyeongdong fruit spots around flowerbed	SQL	V20261028144904__gyeongdong_fruit_spots_around_flowerbed.sql	619562686	seoulisland	2026-11-18 02:16:09.948828	1	t
171	20261029002140	casino chip exchange	SQL	V20261029002140__casino_chip_exchange.sql	-475729206	seoulisland	2026-11-18 02:16:09.984611	2	t
172	20261029010911	game notices	SQL	V20261029010911__game_notices.sql	-1411998629	seoulisland	2026-11-18 02:16:10.027892	14	t
173	20261029012201	profanity rule auto reports	SQL	V20261029012201__profanity_rule_auto_reports.sql	-306093490	seoulisland	2026-11-18 02:16:10.068723	2	t
174	20261029021606	add custom title effect	SQL	V20261029021606__add_custom_title_effect.sql	-154467832	seoulisland	2026-11-18 02:16:10.089736	1	t
175	20261029023937	move itaewon festival site	SQL	V20261029023937__move_itaewon_festival_site.sql	2044434564	seoulisland	2026-11-18 02:16:10.108571	2	t
176	20261029041041	main story max reached chapter	SQL	V20261029041041__main_story_max_reached_chapter.sql	-1340481585	seoulisland	2026-11-18 02:16:10.128877	2	t
177	20261029044842	farm fertilizer	SQL	V20261029044842__farm_fertilizer.sql	-2046645962	seoulisland	2026-11-18 02:16:10.163232	2	t
178	20261029054614	remove myhome landmark	SQL	V20261029054614__remove_myhome_landmark.sql	-1382418764	seoulisland	2026-11-18 02:16:10.206862	1	t
179	20261029060529	lottery daily first bank claim	SQL	V20261029060529__lottery_daily_first_bank_claim.sql	-1634158188	seoulisland	2026-11-18 02:16:10.242544	4	t
180	20261029061028	officetel single price	SQL	V20261029061028__officetel_single_price.sql	-1358064725	seoulisland	2026-11-18 02:16:10.268098	2	t
181	20261029061234	player tutorial	SQL	V20261029061234__player_tutorial.sql	-1305564116	seoulisland	2026-11-18 02:16:10.291366	4	t
182	20261029061652	remove jongno sky apartment	SQL	V20261029061652__remove_jongno_sky_apartment.sql	597791737	seoulisland	2026-11-18 02:16:10.331262	2	t
183	20261029064456	home guestbook	SQL	V20261029064456__home_guestbook.sql	1504212098	seoulisland	2026-11-18 02:16:10.355438	9	t
184	20261029065116	racing arcade solo mode	SQL	V20261029065116__racing_arcade_solo_mode.sql	-1155586204	seoulisland	2026-11-18 02:16:10.394933	4	t
185	20261029065204	driving license tests	SQL	V20261029065204__driving_license_tests.sql	-241348493	seoulisland	2026-11-18 02:16:10.434116	6	t
186	20261029070842	game notice reads	SQL	V20261029070842__game_notice_reads.sql	1457793490	seoulisland	2026-11-18 02:16:10.461121	5	t
187	20261029072629	home expansion	SQL	V20261029072629__home_expansion.sql	-1739110401	seoulisland	2026-11-18 02:16:10.49504	3	t
188	20261029080043	loan reminder mail	SQL	V20261029080043__loan_reminder_mail.sql	1708317596	seoulisland	2026-11-18 02:16:10.526705	1	t
189	20261029080717	home wallpaper	SQL	V20261029080717__home_wallpaper.sql	769265335	seoulisland	2026-11-18 02:16:10.536964	1	t
190	20261029081906	player profiles story	SQL	V20261029081906__player_profiles_story.sql	-1818061253	seoulisland	2026-11-18 02:16:10.553148	1	t
191	20261029082256	home floor color	SQL	V20261029082256__home_floor_color.sql	283470475	seoulisland	2026-11-18 02:16:10.564379	1	t
192	20261029084457	content taste uses	SQL	V20261029084457__content_taste_uses.sql	-447906927	seoulisland	2026-11-18 02:16:10.586761	6	t
193	20261029084826	myeongdong info booth	SQL	V20261029084826__myeongdong_info_booth.sql	-1482945180	seoulisland	2026-11-18 02:16:10.620018	1	t
194	20261029091138	npc story profile recalls	SQL	V20261029091138__npc_story_profile_recalls.sql	1375496809	seoulisland	2026-11-18 02:16:10.63017	3	t
195	20261029112354	player play seconds	SQL	V20261029112354__player_play_seconds.sql	1832054849	seoulisland	2026-11-18 02:16:10.659351	3	t
196	20261029140150	map north redesign	SQL	V20261029140150__map_north_redesign.sql	-683917019	seoulisland	2026-11-18 02:16:10.677545	2	t
197	20261029153828	remove olympic park place	SQL	V20261029153828__remove_olympic_park_place.sql	1822188789	seoulisland	2026-11-18 02:16:10.693786	1	t
198	20261029160804	landmark gwanghwamun fountain plaza	SQL	V20261029160804__landmark_gwanghwamun_fountain_plaza.sql	-965036559	seoulisland	2026-11-18 02:16:10.709553	3	t
199	20261029190209	move hongdae discoverable places	SQL	V20261029190209__move_hongdae_discoverable_places.sql	-296911424	seoulisland	2026-11-18 02:16:10.736507	2	t
200	20261029200408	move gyeongdong market square	SQL	V20261029200408__move_gyeongdong_market_square.sql	1266843852	seoulisland	2026-11-18 02:16:10.769496	2	t
201	20261030011114	remove old furniture	SQL	V20261030011114__remove_old_furniture.sql	-316666678	seoulisland	2026-11-18 02:16:10.806701	4	t
202	20261030011249	move namsan south	SQL	V20261030011249__move_namsan_south.sql	857663980	seoulisland	2026-11-18 02:16:10.821261	1	t
203	20261030045939	casino shared roulette wheel	SQL	V20261030045939__casino_shared_roulette_wheel.sql	-1581316332	seoulisland	2026-11-18 02:16:10.844403	13	t
204	20261030054401	farm max plots 16	SQL	V20261030054401__farm_max_plots_16.sql	1484294186	seoulisland	2026-11-18 02:16:10.869335	2	t
205	20261030060014	roulette fifteen second cadence	SQL	V20261030060014__roulette_fifteen_second_cadence.sql	1693761547	seoulisland	2026-11-18 02:16:10.900121	2	t
206	20261030061219	casino chip slot spins	SQL	V20261030061219__casino_chip_slot_spins.sql	1533265448	seoulisland	2026-11-18 02:16:10.913709	8	t
207	20261030070145	casino lounge wallets rounds	SQL	V20261030070145__casino_lounge_wallets_rounds.sql	724644335	seoulisland	2026-11-18 02:16:10.950926	17	t
208	20261030082344	island chat archive	SQL	V20261030082344__island_chat_archive.sql	-1491412308	seoulisland	2026-11-18 02:16:10.974917	7	t
209	20261030091854	namsan cafe replaces museum	SQL	V20261030091854__namsan_cafe_replaces_museum.sql	-1906731976	seoulisland	2026-11-18 02:16:11.019576	1	t
210	20261030094804	retire bugak move night view to namsan	SQL	V20261030094804__retire_bugak_move_night_view_to_namsan.sql	318454014	seoulisland	2026-11-18 02:16:11.048564	1	t
211	20261031023140	skip removed ai story steps	SQL	V20261031023140__skip_removed_ai_story_steps.sql	-1587290176	seoulisland	2026-11-18 02:16:11.057855	2	t
212	20261031024440	soccer match results	SQL	V20261031024440__soccer_match_results.sql	-1709115243	seoulisland	2026-11-18 02:16:11.090738	8	t
213	20261031024923	game season rewards	SQL	V20261031024923__game_season_rewards.sql	-1774646630	seoulisland	2026-11-18 02:16:11.140858	10	t
214	20261031025336	game xp grant seconds	SQL	V20261031025336__game_xp_grant_seconds.sql	279626609	seoulisland	2026-11-18 02:16:11.166356	4	t
215	20261031032905	story acts content passport	SQL	V20261031032905__story_acts_content_passport.sql	837145553	seoulisland	2026-11-18 02:16:11.213449	10	t
216	20261031034951	income events and fatigue	SQL	V20261031034951__income_events_and_fatigue.sql	-1424143313	seoulisland	2026-11-18 02:16:11.252885	10	t
217	20261031042237	story home car racing growth	SQL	V20261031042237__story_home_car_racing_growth.sql	-278657810	seoulisland	2026-11-18 02:16:11.274264	9	t
218	20261031045954	story combat coop casino ledgers	SQL	V20261031045954__story_combat_coop_casino_ledgers.sql	1457807411	seoulisland	2026-11-18 02:16:11.308853	11	t
219	20261031051701	story business operation	SQL	V20261031051701__story_business_operation.sql	-880977735	seoulisland	2026-11-18 02:16:11.341157	14	t
220	20261031052502	cafe purchase reason	SQL	V20261031052502__cafe_purchase_reason.sql	1415161522	seoulisland	2026-11-18 02:16:11.385168	3	t
221	20261031053005	story finale activity days	SQL	V20261031053005__story_finale_activity_days.sql	746507493	seoulisland	2026-11-18 02:16:11.405207	11	t
222	20261031063821	move jamsil ballpark discoverable place	SQL	V20261031063821__move_jamsil_ballpark_discoverable_place.sql	1762350848	seoulisland	2026-11-18 02:16:11.462686	1	t
223	20261031070000	npc bonds streak	SQL	V20261031070000__npc_bonds_streak.sql	-2036417975	seoulisland	2026-11-18 02:16:11.512409	2	t
224	20261031113818	casino escrow lounge currency	SQL	V20261031113818__casino_escrow_lounge_currency.sql	1837630920	seoulisland	2026-11-18 02:16:11.529644	2	t
225	20261031124836	unify casino chip wallet	SQL	V20261031124836__unify_casino_chip_wallet.sql	-959312883	seoulisland	2026-11-18 02:16:11.543574	10	t
226	20261031130047	main story review modes	SQL	V20261031130047__main_story_review_modes.sql	-2073120237	seoulisland	2026-11-18 02:16:11.571289	6	t
227	20261031134456	f1 race results	SQL	V20261031134456__f1_race_results.sql	-1501064260	seoulisland	2026-11-18 02:16:11.591001	12	t
228	20261031134615	generation profiles	SQL	V20261031134615__generation_profiles.sql	-1016004199	seoulisland	2026-11-18 02:16:11.62855	10	t
229	20261031135758	fish generation assets	SQL	V20261031135758__fish_generation_assets.sql	554229523	seoulisland	2026-11-18 02:16:11.675644	16	t
230	20261031141026	generated asset disable	SQL	V20261031141026__generated_asset_disable.sql	-455725314	seoulisland	2026-11-18 02:16:11.730714	4	t
231	20261031142434	photo analysis common queue	SQL	V20261031142434__photo_analysis_common_queue.sql	1178129837	seoulisland	2026-11-18 02:16:11.744365	20	t
232	20261031145650	blackjack round currency	SQL	V20261031145650__blackjack_round_currency.sql	-797010983	seoulisland	2026-11-18 02:16:11.819989	3	t
233	20261031145857	fish catalog v2	SQL	V20261031145857__fish_catalog_v2.sql	-1325217395	seoulisland	2026-11-18 02:16:11.862617	20	t
234	20261031151537	fish collection	SQL	V20261031151537__fish_collection.sql	915238648	seoulisland	2026-11-18 02:16:11.912904	10	t
235	20261031152854	boat fishing	SQL	V20261031152854__boat_fishing.sql	128335258	seoulisland	2026-11-18 02:16:11.938307	8	t
236	20261101034334	story travel hongdae walk	SQL	V20261101034334__story_travel_hongdae_walk.sql	-2048754814	seoulisland	2026-11-18 02:16:11.960941	1	t
237	20261101035859	first car seven spot walk	SQL	V20261101035859__first_car_seven_spot_walk.sql	1380261133	seoulisland	2026-11-18 02:16:11.996881	1	t
238	20261101041040	admin actions request id	SQL	V20261101041040__admin_actions_request_id.sql	-1490895066	seoulisland	2026-11-18 02:16:12.007499	3	t
239	20261101054552	move ddp quest entrance	SQL	V20261101054552__move_ddp_quest_entrance.sql	-1457473819	seoulisland	2026-11-18 02:16:12.020616	1	t
240	20261101055020	maintenance auto end	SQL	V20261101055020__maintenance_auto_end.sql	-665264084	seoulisland	2026-11-18 02:16:12.033001	2	t
241	20261101055021	feature switches	SQL	V20261101055021__feature_switches.sql	1414716978	seoulisland	2026-11-18 02:16:12.053606	6	t
242	20261101064622	battle match summary	SQL	V20261101064622__battle_match_summary.sql	-225372261	seoulisland	2026-11-18 02:16:12.102364	4	t
243	20261101075635	flower daily limit best friend seven	SQL	V20261101075635__flower_daily_limit_best_friend_seven.sql	-1841404833	seoulisland	2026-11-18 02:16:12.128395	3	t
244	20261101082535	add season reward reason	SQL	V20261101082535__add_season_reward_reason.sql	1031140075	seoulisland	2026-11-18 02:16:12.144447	2	t
245	20261101084129	business settlement tax basis	SQL	V20261101084129__business_settlement_tax_basis.sql	-1745234612	seoulisland	2026-11-18 02:16:12.164546	2	t
246	20261101084822	casino slot rtp paytable	SQL	V20261101084822__casino_slot_rtp_paytable.sql	-605516540	seoulisland	2026-11-18 02:16:12.183131	2	t
247	20261101094553	economy daily snapshots	SQL	V20261101094553__economy_daily_snapshots.sql	-1165225723	seoulisland	2026-11-18 02:16:12.201445	5	t
248	20261101094554	economy anomalies	SQL	V20261101094554__economy_anomalies.sql	1493836208	seoulisland	2026-11-18 02:16:12.223985	12	t
249	20261101094651	business v2	SQL	V20261101094651__business_v2.sql	-1657585056	seoulisland	2026-11-18 02:16:12.270821	20	t
250	20261101111834	vehicle durability	SQL	V20261101111834__vehicle_durability.sql	328995958	seoulisland	2026-11-18 02:16:12.329419	8	t
251	20261102010716	home decor patterns	SQL	V20261102010716__home_decor_patterns.sql	975650876	seoulisland	2026-11-18 02:16:12.37326	3	t
252	20261102012456	rename dongle seoul	SQL	V20261102012456__rename_dongle_seoul.sql	-1720252298	seoulisland	2026-11-18 02:16:12.392994	9	t
253	20261102013114	grant clinic items for paid base faces	SQL	V20261102013114__grant_clinic_items_for_paid_base_faces.sql	-1584502445	seoulisland	2026-11-18 02:16:12.418681	3	t
254	20261102015252	position samples	SQL	V20261102015252__position_samples.sql	869022560	seoulisland	2026-11-18 02:16:12.473755	5	t
255	20261102020015	account email password reset	SQL	V20261102020015__account_email_password_reset.sql	1476518924	seoulisland	2026-11-18 02:16:12.496527	6	t
256	20261102021009	boat exclusive fish species	SQL	V20261102021009__boat_exclusive_fish_species.sql	-1618575726	seoulisland	2026-11-18 02:16:12.548256	3	t
257	20261102023106	farm single watering	SQL	V20261102023106__farm_single_watering.sql	-193765079	seoulisland	2026-11-18 02:16:12.58364	2	t
258	20261102054906	cityhall starter fund mail text	SQL	V20261102054906__cityhall_starter_fund_mail_text.sql	-148822324	seoulisland	2026-11-18 02:16:12.595515	1	t
259	20261102073701	placed asset shelf	SQL	V20261102073701__placed_asset_shelf.sql	1896587804	seoulisland	2026-11-18 02:16:12.618226	2	t
260	20261102125049	shark bukhang fish	SQL	V20261102125049__shark_bukhang_fish.sql	-1084398879	seoulisland	2026-11-18 02:16:12.660334	2	t
261	20261102133729	fish two tiers river sea	SQL	V20261102133729__fish_two_tiers_river_sea.sql	-1694570697	seoulisland	2026-11-18 02:16:12.700527	2	t
262	20261102141529	ai npc world reset replaced residents	SQL	V20261102141529__ai_npc_world_reset_replaced_residents.sql	2136913551	seoulisland	2026-11-18 02:16:12.744562	2	t
263	20261102144631	farm lots one per player compact	SQL	V20261102144631__farm_lots_one_per_player_compact.sql	-1342981258	seoulisland	2026-11-18 02:16:12.761768	6	t
264	20261102145133	passport style area	SQL	V20261102145133__passport_style_area.sql	-341808254	seoulisland	2026-11-18 02:16:12.781021	2	t
265	20261102150156	npc journal	SQL	V20261102150156__npc_journal.sql	1653521824	seoulisland	2026-11-18 02:16:12.824936	5	t
266	20261102151248	legacy farm steps back to chapter two	SQL	V20261102151248__legacy_farm_steps_back_to_chapter_two.sql	959646083	seoulisland	2026-11-18 02:16:12.856518	2	t
267	20261102225424	fish prices for 45 55 mix	SQL	V20261102225424__fish_prices_for_45_55_mix.sql	364649085	seoulisland	2026-11-18 02:16:12.872054	9	t
268	20261103021636	npc shared stories	SQL	V20261103021636__npc_shared_stories.sql	-229803702	seoulisland	2026-11-18 02:16:12.900964	7	t
269	20261103022412	npc voice settings	SQL	V20261103022412__npc_voice_settings.sql	-999412017	seoulisland	2026-11-18 02:16:12.930864	3	t
270	20261103022735	casino slot ten chip wager	SQL	V20261103022735__casino_slot_ten_chip_wager.sql	-1500828671	seoulisland	2026-11-18 02:16:12.956858	2	t
271	20261103040724	sea fish price x10	SQL	V20261103040724__sea_fish_price_x10.sql	-526762776	seoulisland	2026-11-18 02:16:12.969195	2	t
272	20261103134425	preserve legacy auto move unlock	SQL	V20261103134425__preserve_legacy_auto_move_unlock.sql	348217802	seoulisland	2026-11-18 02:16:12.986784	1	t
273	20261104004045	repair home site names	SQL	V20261104004045__repair_home_site_names.sql	-1388726882	seoulisland	2026-11-18 02:16:13.01248	1	t
274	20261104035107	npc voice reference	SQL	V20261104035107__npc_voice_reference.sql	-1350177253	seoulisland	2026-11-18 02:16:13.044925	3	t
275	20261104041759	expand npc voice settings catalog	SQL	V20261104041759__expand_npc_voice_settings_catalog.sql	-1195795249	seoulisland	2026-11-18 02:16:13.063354	1	t
276	20261105010952	drawn vehicle market asset type	SQL	V20261105010952__drawn_vehicle_market_asset_type.sql	1716738337	seoulisland	2026-11-18 02:16:13.087432	1	t
277	20261105060636	development income bonus	SQL	V20261105060636__development_income_bonus.sql	348835848	seoulisland	2026-11-18 02:16:13.125505	2	t
278	20261105080053	remove hwarangdae and starbucks	SQL	V20261105080053__remove_hwarangdae_and_starbucks.sql	2037958451	seoulisland	2026-11-18 02:16:13.136115	1	t
279	20261105131802	agent memory	SQL	V20261105131802__agent_memory.sql	1677601819	seoulisland	2026-11-18 02:16:13.154727	13	t
280	20261105175105	move bank discoverable place	SQL	V20261105175105__move_bank_discoverable_place.sql	726011647	seoulisland	2026-11-18 02:16:13.204911	2	t
281	20261105192242	npc letters	SQL	V20261105192242__npc_letters.sql	1850957009	seoulisland	2026-11-18 02:16:13.222809	6	t
282	20261106011732	home window style	SQL	V20261106011732__home_window_style.sql	354883486	seoulisland	2026-11-18 02:16:13.25921	1	t
283	20261106014454	move noryangjin east of bank hedge	SQL	V20261106014454__move_noryangjin_east_of_bank_hedge.sql	-306974180	seoulisland	2026-11-18 02:16:13.26854	2	t
284	20261106043044	agent runtime controls	SQL	V20261106043044__agent_runtime_controls.sql	-645340693	seoulisland	2026-11-18 02:16:13.304101	6	t
285	20261106045039	quest abandon status	SQL	V20261106045039__quest_abandon_status.sql	977235525	seoulisland	2026-11-18 02:16:13.318153	1	t
286	20261106063151	agent runtime controls more activities	SQL	V20261106063151__agent_runtime_controls_more_activities.sql	1474022004	seoulisland	2026-11-18 02:16:13.348933	1	t
287	20261106074716	agent runtime controls settings	SQL	V20261106074716__agent_runtime_controls_settings.sql	-1782156686	seoulisland	2026-11-18 02:16:13.374428	1	t
288	20261106081927	agent cards	SQL	V20261106081927__agent_cards.sql	-1675220663	seoulisland	2026-11-18 02:16:13.385514	7	t
289	20261106094148	agent control places	SQL	V20261106094148__agent_control_places.sql	945255915	seoulisland	2026-11-18 02:16:13.423146	1	t
290	20261106103640	agent chat feedback	SQL	V20261106103640__agent_chat_feedback.sql	-1831518030	seoulisland	2026-11-18 02:16:13.443067	7	t
291	20261106110219	seed soddandji agent	SQL	V20261106110219__seed_soddandji_agent.sql	1549986687	seoulisland	2026-11-18 02:16:13.48094	1	t
292	20261106123808	customization stock acquired at	SQL	V20261106123808__customization_stock_acquired_at.sql	1639822638	seoulisland	2026-11-18 02:16:13.518999	1	t
293	20261106143816	agent evaluation	SQL	V20261106143816__agent_evaluation.sql	1744078394	seoulisland	2026-11-18 02:16:13.561849	28	t
294	20261106144352	fish dex new species art	SQL	V20261106144352__fish_dex_new_species_art.sql	-1971878879	seoulisland	2026-11-18 02:16:13.597833	3	t
295	20261106145242	agent world state	SQL	V20261106145242__agent_world_state.sql	-2109215512	seoulisland	2026-11-18 02:16:13.635096	12	t
296	20261106150807	agent memories	SQL	V20261106150807__agent_memories.sql	1198037990	seoulisland	2026-11-18 02:16:13.678747	12	t
297	20261106151419	agent goals	SQL	V20261106151419__agent_goals.sql	-652652873	seoulisland	2026-11-18 02:16:13.715961	14	t
298	20261106152224	agent story execution	SQL	V20261106152224__agent_story_execution.sql	1315627793	seoulisland	2026-11-18 02:16:13.746726	12	t
299	20261106153320	agent relations	SQL	V20261106153320__agent_relations.sql	-1232250075	seoulisland	2026-11-18 02:16:13.778393	11	t
300	20261106153842	agent learned params	SQL	V20261106153842__agent_learned_params.sql	-1469734854	seoulisland	2026-11-18 02:16:13.800204	4	t
301	20261106154148	agent ai calls priority	SQL	V20261106154148__agent_ai_calls_priority.sql	-506713391	seoulisland	2026-11-18 02:16:13.841674	2	t
302	20261106160433	agent utterances	SQL	V20261106160433__agent_utterances.sql	1497130285	seoulisland	2026-11-18 02:16:13.859597	52	t
303	20261106161604	agent social plans spots	SQL	V20261106161604__agent_social_plans_spots.sql	2118443241	seoulisland	2026-11-18 02:16:13.954687	32	t
304	20261106163717	agent identity language	SQL	V20261106163717__agent_identity_language.sql	2125444640	seoulisland	2026-11-18 02:16:14.036211	12	t
305	20261106164658	agent population patterns	SQL	V20261106164658__agent_population_patterns.sql	-1809357920	seoulisland	2026-11-18 02:16:14.066695	7	t
306	20261107011441	agent user chat lines	SQL	V20261107011441__agent_user_chat_lines.sql	15737889	seoulisland	2026-11-18 02:16:14.086219	5	t
307	20261107013433	agent workforce	SQL	V20261107013433__agent_workforce.sql	2035939809	seoulisland	2026-11-18 02:16:14.105117	5	t
308	20261107015236	agent population target	SQL	V20261107015236__agent_population_target.sql	-1293804012	seoulisland	2026-11-18 02:16:14.136461	2	t
309	20261107061600	agent chat style profile	SQL	V20261107061600__agent_chat_style_profile.sql	443622457	seoulisland	2026-11-18 02:16:14.148581	12	t
310	20261107062055	aquatic catalog 200	SQL	V20261107062055__aquatic_catalog_200.sql	82196413	seoulisland	2026-11-18 02:16:14.182326	9	t
311	20261107064549	agent population runs	SQL	V20261107064549__agent_population_runs.sql	1790123273	seoulisland	2026-11-18 02:16:14.229053	4	t
312	20261107065804	agent decision explanations	SQL	V20261107065804__agent_decision_explanations.sql	-1158579487	seoulisland	2026-11-18 02:16:14.261512	9	t
313	20261107113331	agent core observability	SQL	V20261107113331__agent_core_observability.sql	-1292840573	seoulisland	2026-11-18 02:16:14.305914	9	t
314	20261107113352	account types agent admin dialogue	SQL	V20261107113352__account_types_agent_admin_dialogue.sql	21272309	seoulisland	2026-11-18 02:16:14.339576	9	t
315	20261107113913	agent indoor activity spots	SQL	V20261107113913__agent_indoor_activity_spots.sql	-1187654302	seoulisland	2026-11-18 02:16:14.356411	1	t
316	20261107124515	agent population 300	SQL	V20261107124515__agent_population_300.sql	-1032615635	seoulisland	2026-11-18 02:16:14.366057	1	t
317	20261107144036	agent population 150	SQL	V20261107144036__agent_population_150.sql	-1912025186	seoulisland	2026-11-18 02:16:14.385909	1	t
318	20261107144510	bukhang shark s plus rename	SQL	V20261107144510__bukhang_shark_s_plus_rename.sql	1320108953	seoulisland	2026-11-18 02:16:14.409648	2	t
319	20261108005432	agent sea fishing spots	SQL	V20261108005432__agent_sea_fishing_spots.sql	-892706124	seoulisland	2026-11-18 02:16:14.435137	1	t
320	20261108011954	agent heartbeat travel	SQL	V20261108011954__agent_heartbeat_travel.sql	223193872	seoulisland	2026-11-18 02:16:14.469677	2	t
321	20261108022107	admin preferences	SQL	V20261108022107__admin_preferences.sql	-1890654545	seoulisland	2026-11-18 02:16:14.481473	5	t
322	20261108022722	agent spot queue	SQL	V20261108022722__agent_spot_queue.sql	-1381795543	seoulisland	2026-11-18 02:16:14.512221	6	t
323	20261108033636	agent game skill	SQL	V20261108033636__agent_game_skill.sql	537416877	seoulisland	2026-11-18 02:16:14.525283	9	t
324	20261108041358	attendance rewards	SQL	V20261108041358__attendance_rewards.sql	878221360	seoulisland	2026-11-18 02:16:14.563336	5	t
325	20261109040525	vehicle market copy sales	SQL	V20261109040525__vehicle_market_copy_sales.sql	-1123037871	seoulisland	2026-11-18 02:16:14.577936	4	t
326	20261109044926	account withdrawal and design custody	SQL	V20261109044926__account_withdrawal_and_design_custody.sql	-1952501646	seoulisland	2026-11-18 02:16:14.588156	16	t
327	20261109084845	fishing pace guard	SQL	V20261109084845__fishing_pace_guard.sql	69536464	seoulisland	2026-11-18 02:16:14.611795	12	t
328	20261109093123	fishing live bite	SQL	V20261109093123__fishing_live_bite.sql	-1603326921	seoulisland	2026-11-18 02:16:14.652961	2	t
329	20261109125809	boat aquarium	SQL	V20261109125809__boat_aquarium.sql	2084758887	seoulisland	2026-11-18 02:16:14.682102	13	t
330	20261110040401	agent promise interaction outcomes	SQL	V20261110040401__agent_promise_interaction_outcomes.sql	492781419	seoulisland	2026-11-18 02:16:14.728466	2	t
331	20261110052500	clear stale fishing soft cooldowns	SQL	V20261110052500__clear_stale_fishing_soft_cooldowns.sql	-1181810209	seoulisland	2026-11-18 02:16:14.74811	1	t
332	20261110074234	fishing rod durability	SQL	V20261110074234__fishing_rod_durability.sql	-37300592	seoulisland	2026-11-18 02:16:14.775778	4	t
333	20261110084234	fishing rod thirty catches	SQL	V20261110084234__fishing_rod_thirty_catches.sql	2081887563	seoulisland	2026-11-18 02:16:14.804524	2	t
334	20261111004659	fishing rod repeat restrictions	SQL	V20261111004659__fishing_rod_repeat_restrictions.sql	1419694984	seoulisland	2026-11-18 02:16:14.839726	6	t
335	20261111005621	richest player title	SQL	V20261111005621__richest_player_title.sql	1666165996	seoulisland	2026-11-18 02:16:14.874468	5	t
336	20261111080347	poker coin dealer fee	SQL	V20261111080347__poker_coin_dealer_fee.sql	940683230	seoulisland	2026-11-18 02:16:14.893634	1	t
337	20261112011042	agent ai prod runs	SQL	V20261112011042__agent_ai_prod_runs.sql	-2085441235	seoulisland	2026-11-18 02:16:14.930403	5	t
338	20261112031018	racing agent drivers	SQL	V20261112031018__racing_agent_drivers.sql	-1628966665	seoulisland	2026-11-18 02:16:14.951886	4	t
339	20261112032609	battle matches simulated	SQL	V20261112032609__battle_matches_simulated.sql	-628492386	seoulisland	2026-11-18 02:16:14.967858	1	t
340	20261112033313	racing agent results	SQL	V20261112033313__racing_agent_results.sql	1660417563	seoulisland	2026-11-18 02:16:14.983894	8	t
341	20261112044257	add generation mode	SQL	V20261112044257__add_generation_mode.sql	-127283283	seoulisland	2026-11-18 02:16:15.013229	1	t
342	20261112061154	agent ai prod run stages	SQL	V20261112061154__agent_ai_prod_run_stages.sql	-2069351078	seoulisland	2026-11-18 02:16:15.029281	3	t
343	20261112080905	fish record aquarium	SQL	V20261112080905__fish_record_aquarium.sql	1088567061	seoulisland	2026-11-18 02:16:15.054094	3	t
344	20261112210445	agent home demolition	SQL	V20261112210445__agent_home_demolition.sql	-439097223	seoulisland	2026-11-18 02:16:15.065147	12	t
345	20261113002303	agent driving exams	SQL	V20261113002303__agent_driving_exams.sql	1535756487	seoulisland	2026-11-18 02:16:15.103694	10	t
346	20261113035806	move homes behind noryangjin	SQL	V20261113035806__move_homes_behind_noryangjin.sql	1736410240	seoulisland	2026-11-18 02:16:15.146471	2	t
347	20261113114543	agent heartbeat lease provenance	SQL	V20261113114543__agent_heartbeat_lease_provenance.sql	-1847546983	seoulisland	2026-11-18 02:16:15.154922	1	t
348	20261113132731	agent conversation interaction plans	SQL	V20261113132731__agent_conversation_interaction_plans.sql	1204485112	seoulisland	2026-11-18 02:16:15.161511	5	t
349	20261114023958	vehicle input corrections	SQL	V20261114023958__vehicle_input_corrections.sql	1734332127	seoulisland	2026-11-18 02:16:15.177654	8	t
350	20261114031013	vehicle input correction query indexes	SQL	V20261114031013__vehicle_input_correction_query_indexes.sql	181829157	seoulisland	2026-11-18 02:16:15.210262	4	t
351	20261114035124	vehicle input subject confirmation	SQL	V20261114035124__vehicle_input_subject_confirmation.sql	961841230	seoulisland	2026-11-18 02:16:15.229989	1	t
352	20261114052710	vehicle worker capabilities	SQL	V20261114052710__vehicle_worker_capabilities.sql	-132624563	seoulisland	2026-11-18 02:16:15.269458	4	t
\.


--
-- Data for Name: friendships; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.friendships (id, requester_id, addressee_id, status, created_at, accepted_at, bond_points, bond_day, best_friend_at) FROM stdin;
\.


--
-- Data for Name: game_notices; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_notices (id, kind, title, body, data, dedupe_key, created_at) FROM stdin;
\.


--
-- Data for Name: game_record; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_record (id, player_id, game_id, best_score, play_count, best_at) FROM stdin;
\.


--
-- Data for Name: game_season_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_season_results (season, game_id, player_id, rank, total, score, nickname, plays) FROM stdin;
\.


--
-- Data for Name: game_season_rewards; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_season_rewards (id, season, game_id, player_id, kind, status, coins, title_code, attempts, last_error, created_at, granted_at) FROM stdin;
\.


--
-- Data for Name: game_seasons; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_seasons (id, starts_at, ends_at, status, settled_at, rewards_done_at) FROM stdin;
1	2026-11-16 00:00:00+09	2026-12-14 00:00:00+09	ACTIVE	\N	\N
\.


--
-- Data for Name: game_xp_grants; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.game_xp_grants (id, source_type, source_id, player_id, game_id, xp, outcome, reason, created_at, seconds) FROM stdin;
\.


--
-- Data for Name: generated_assets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generated_assets (owned_asset_id, generation_job_id, generation_artifact_id, generation_metadata_json, created_at, disabled_at, disabled_by, disabled_reason) FROM stdin;
\.


--
-- Data for Name: generated_content_assets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generated_content_assets (id, profile_code, content_key, generation_job_id, status, source_file_id, source_kind, model_file_id, lod_file_id, thumbnail_file_id, model_sha256, lod_sha256, prompt, prompt_version, image_model, image_model_license, image_seed, model_name, model_version, display_length_m, requested_by, reviewed_by, reviewed_at, review_note, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: generation_artifacts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generation_artifacts (id, generation_job_id, model_file_id, thumbnail_file_id, validation_status, validation_report_json, polygon_count, file_size_bytes, width_m, height_m, length_m, created_at, expires_at) FROM stdin;
\.


--
-- Data for Name: generation_charges; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generation_charges (id, generation_job_id, player_id, charge_seq, amount, status, business_operation_id, debit_transaction_id, refund_transaction_id, settled_job_status, created_at, settled_at) FROM stdin;
\.


--
-- Data for Name: generation_job_inputs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generation_job_inputs (id, generation_job_id, uploaded_file_id, view_role, created_at) FROM stdin;
\.


--
-- Data for Name: generation_jobs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generation_jobs (id, requester_player_id, job_type, vehicle_template_id, style_profile_id, model_name, model_version, status, progress_percent, error_code, error_message, attempt_count, user_retry_count, cancel_requested_at, leased_by, lease_token_hash, lease_expires_at, heartbeat_at, request_operation_id, created_at, started_at, finished_at, next_attempt_at, profile_code, generation_mode, same_subject_confirmed, admission_protocol_version) FROM stdin;
\.


--
-- Data for Name: generation_profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.generation_profiles (code, kind, job_type, name, input_rules_json, output_kind, limit_config_json, vehicle_template_code, creator, price, daily_limit, enabled, created_at, updated_at) FROM stdin;
VEHICLE	VEHICLE	IMAGE_TO_VEHICLE	사진·그림 → 3D 차량	{"views": {"optional": ["BACK", "LEFT", "RIGHT"], "required": ["FRONT"]}, "maxImageBytes": 12582912, "maxImagePixels": 16000000, "minImageSidePx": 64}	GLB	\N	seoul-car	USER	\N	\N	t	2026-11-18 11:16:11.662678+09	2026-11-18 11:16:11.662678+09
FURNITURE	FURNITURE	IMAGE_TO_FURNITURE	사진 → 3D 가구	{}	GLB	{"bounds": {"widthM": {"max": 4.0, "min": 0.1}, "heightM": {"max": 3.0, "min": 0.05}, "lengthM": {"max": 4.0, "min": 0.1}}, "budget": {"maxPolygonCount": 50000, "maxFileSizeBytes": 3145728, "maxTextureDimensionPx": 1024}, "geometry": {"unit": "m", "upAxis": "Y", "frontAxis": "+Z", "floorToleranceM": 0.02, "originToleranceM": 0.05}}	\N	USER	\N	\N	f	2026-11-18 11:16:11.662678+09	2026-11-18 11:16:11.662678+09
COSMETIC	COSMETIC	IMAGE_TO_COSMETIC	사진 → 3D 치장 아이템	{}	GLB	{"bounds": {"widthM": {"max": 1.5, "min": 0.02}, "heightM": {"max": 1.5, "min": 0.02}, "lengthM": {"max": 1.5, "min": 0.02}}, "budget": {"maxPolygonCount": 15000, "maxFileSizeBytes": 1048576, "maxTextureDimensionPx": 1024}, "geometry": {"unit": "m", "upAxis": "Y", "frontAxis": "+Z", "floorToleranceM": 0.05, "originToleranceM": 0.1}}	\N	USER	\N	\N	f	2026-11-18 11:16:11.662678+09	2026-11-18 11:16:11.662678+09
FISH	FISH	IMAGE_TO_FISH	2D 기준 그림 → 3D 물고기 (운영자)	{"views": {"optional": ["LEFT", "RIGHT", "BACK"], "required": ["FRONT"]}, "contentKey": "fish_species.code", "realPhotoAllowed": false, "transparentBackground": true}	GLB	{"lod": {"count": 2, "worldMaxPolygonCount": 3000, "worldMaxFileSizeBytes": 512000}, "bounds": {"widthM": {"max": 3.0, "min": 0.05}, "heightM": {"max": 1.5, "min": 0.01}, "lengthM": {"max": 1.5, "min": 0.005}}, "budget": {"maxMeshCount": 4, "maxNodeCount": 8, "maxPolygonCount": 30000, "maxTextureCount": 4, "maxFileSizeBytes": 1572864, "maxMaterialCount": 4, "maxAnimationCount": 0, "maxTextureDimensionPx": 1024}, "checks": {"symmetry": {"axis": "Z", "maxAsymmetryRatio": 0.08}, "vehicleOnly": false}, "geometry": {"unit": "m", "upAxis": "Y", "headAxis": "+X", "floorToleranceM": 0.01, "originToleranceM": 0.02}}	\N	OPERATOR	0	\N	t	2026-11-18 11:16:11.662678+09	2026-11-18 11:16:11.711909+09
PHOTO_STYLE_ANALYSIS	PHOTO_ANALYSIS	PHOTO_STYLE_ANALYSIS	사진 → 차량 색 · 스타일 분석	{"contract": "shared/vehicle-customization/contract.v1.json#photoAnalysis", "stripMetadata": true, "rightsConfirmed": true}	JSON	{"maxAttempts": 3, "failurePolicy": "keepPreset", "maxCandidates": 5, "onLeaseExpiry": "TIMEOUT", "queuedTimeoutSeconds": 900}	\N	USER	0	\N	t	2026-11-18 11:16:11.796482+09	2026-11-18 11:16:11.796482+09
\.


--
-- Data for Name: home_guestbook; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.home_guestbook (id, property_asset_id, owner_player_id, author_player_id, author_name, body, created_at, mailed_at) FROM stdin;
\.


--
-- Data for Name: home_placement_bans; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.home_placement_bans (player_id, until, reason, banned_by, created_at) FROM stdin;
\.


--
-- Data for Name: home_placements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.home_placements (property_asset_id, x, z, rot, roof_color, wall_color, x0, z0, x1, z1, revision, placed_at, updated_at, house_style) FROM stdin;
\.


--
-- Data for Name: income_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.income_events (id, player_id, content_key, base_amount, paid_amount, fatigue_bps, created_at) FROM stdin;
\.


--
-- Data for Name: inventory_stacks; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.inventory_stacks (player_id, item_definition_id, quantity, reserved_quantity, row_version) FROM stdin;
\.


--
-- Data for Name: island_chat_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.island_chat_history (seq, message_id, player_id, public_id, name, place, text, at) FROM stdin;
\.


--
-- Data for Name: item_definitions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.item_definitions (id, code, name, item_type, base_price, stackable, tradable, created_at) FROM stdin;
00000000-0000-0000-0000-000000000002	FRUIT	과일	RESOURCE	0	t	f	2026-11-18 11:16:04.296417+09
d895e95d-be7d-44f2-9c3f-e89ad7af8543	PROPERTY_BREAD	갓 구운 빵	CONSUMABLE	30	t	f	2026-11-18 11:16:06.110726+09
560fc401-f81a-4465-a378-bccd67d61512	PROPERTY_FLOWER	작은 꽃다발	CONSUMABLE	50	t	f	2026-11-18 11:16:06.110726+09
60096706-4dd6-4c25-9244-3675751dc215	PROPERTY_BOOK	동네 이야기책	CONSUMABLE	80	t	f	2026-11-18 11:16:06.110726+09
4c0e1023-8d3f-4975-8fd3-0edecb4fff70	FLOWER_BOUQUET	꽃다발	CONSUMABLE	150	t	f	2026-11-18 11:16:09.938064+09
4a8e679a-7568-4af2-a404-06b89f9d6b84	CASINO_CHIP	카지노 칩	RESOURCE	100	t	f	2026-11-18 11:16:10.023039+09
f3521bc8-e106-4090-8aa5-00d528c4b09e	VEHICLE_TEMPLATE_SEOUL_CAR	동글서울 자동차	VEHICLE_TEMPLATE	0	f	f	2026-11-18 11:16:04.500823+09
\.


--
-- Data for Name: item_transactions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.item_transactions (id, player_id, item_definition_id, quantity_delta, reason_type, reason_id, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: kart_ghosts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kart_ghosts (id, player_id, race_id, track_id, mode, sim_version, hz, seed, checksum, finish_tick, finish_time, request_hash, inputs, created_at) FROM stdin;
\.


--
-- Data for Name: kart_race_tickets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kart_race_tickets (race_id, player_id, track_id, mode, started_at, used_at) FROM stdin;
\.


--
-- Data for Name: kart_races; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kart_races (id, player_id, race_id, business_operation_id, request_hash, vehicle_id, difficulty, input_mode, dnf, finish_rank, finish_time, best_lap_time, completed_laps, checkpoint_count, drift_count, boost_count, offroad_time, awarded_coins, response_json, created_at, track_id, mode) FROM stdin;
\.


--
-- Data for Name: kart_room_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kart_room_results (id, room_id, player_id, business_operation_id, kind, track_id, rank, finish_time, dnf, awarded_coins, created_at) FROM stdin;
\.


--
-- Data for Name: learning_sessions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.learning_sessions (id, player_id, duration_minutes, base_xp, reward_xp, reward_period_start, status, started_at, completes_at, completed_at, claimed_at, start_operation_id, claim_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: loans; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.loans (id, player_id, kind, collateral_asset_id, principal, principal_left, interest_left, interest_paid, daily_rate_bps, accrued_until, due_at, foreclose_at, status, business_operation_id, created_at, closed_at) FROM stdin;
\.


--
-- Data for Name: lottery_rounds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.lottery_rounds (id, round_no, draw_at, status, ticket_price, seed, seed_hash, carryover, sales, winning_numbers, prizes_json, bank_cut, leftover, created_at, drawn_at, picked_ticket_index) FROM stdin;
\.


--
-- Data for Name: lottery_tickets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.lottery_tickets (id, round_id, player_id, numbers, price, business_operation_id, match_count, prize, created_at, claimed_at) FROM stdin;
\.


--
-- Data for Name: main_story_campaign; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_campaign (player_id, act, epilogue_challenge, started_at, act_started_at, updated_at) FROM stdin;
\.


--
-- Data for Name: main_story_completion_acknowledgements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_completion_acknowledgements (player_id, story_version, chapter, acknowledged_at) FROM stdin;
\.


--
-- Data for Name: main_story_finale; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_finale (player_id, completed_at, reward_coins, snapshot, ending_status, ending_viewed_at, view_count, business_operation_id) FROM stdin;
\.


--
-- Data for Name: main_story_progress; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_progress (player_id, story_version, enrollment_type, status, current_chapter, current_step, consecutive_failures, assist_level, started_at, completed_at, updated_at, max_reached_chapter) FROM stdin;
\.


--
-- Data for Name: main_story_review_modes; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_review_modes (player_id, enabled, enabled_by, enabled_at, reason, updated_by, updated_at) FROM stdin;
\.


--
-- Data for Name: main_story_reward_claims; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_reward_claims (id, player_id, reward_code, reward_type, owned_asset_id, business_operation_id, claimed_at) FROM stdin;
\.


--
-- Data for Name: main_story_step_completions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.main_story_step_completions (id, player_id, story_version, chapter, step_code, evidence_json, completed_at) FROM stdin;
\.


--
-- Data for Name: maintenance_windows; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.maintenance_windows (id, starts_at, ends_at, message, warned_until, began_at, ended_at, created_by, ended_by, created_at, auto_end, end_reason) FROM stdin;
\.


--
-- Data for Name: market_listings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.market_listings (id, design_version_id, seller_player_id, price, listing_version, status, created_at, cancelled_at) FROM stdin;
\.


--
-- Data for Name: market_trades; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.market_trades (id, listing_id, design_version_id, buyer_player_id, seller_player_id, listing_version, price, creator_earnings, platform_fee, fee_bps, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: minigame_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.minigame_runs (id, player_id, game_id, seed, started_at, status, submitted_at, score, awarded_coins, reject_reason, input_mode) FROM stdin;
\.


--
-- Data for Name: npc_ai_turns; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_ai_turns (id, player_id, npc_code, response_hash, created_at) FROM stdin;
\.


--
-- Data for Name: npc_bonds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_bonds (player_id, npc_code, score, met_count, last_met_at, talk_day, gain_date, gain_today, together_count, streak_days, streak_date, recall_date) FROM stdin;
\.


--
-- Data for Name: npc_definitions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_definitions (id, code, name, "position", content_version_id) FROM stdin;
16000000-0000-0000-0000-000000000001	SEOUL_GUIDE	해치 안내원	{"x": 9.9, "y": 0, "z": -4}	00000000-0000-0000-0000-000000000016
00000000-0000-0000-0000-000000000003	FRUIT_GUIDE	청과상 보리	{"x": 53.6, "y": 0, "z": -24.9}	00000000-0000-0000-0000-000000000001
16000000-0000-0000-0000-000000000002	HANGANG_GUIDE	한강 지킴이 물결	{"x": -53.65, "y": 0, "z": 81.7}	00000000-0000-0000-0000-000000000016
\.


--
-- Data for Name: npc_gifts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_gifts (player_id, npc_code, item_code, given_at) FROM stdin;
\.


--
-- Data for Name: npc_journal; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_journal (id, npc_code, player_id, kind, subject, created_at) FROM stdin;
\.


--
-- Data for Name: npc_known_facts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_known_facts (player_id, npc_code, fact_id, learned_at) FROM stdin;
\.


--
-- Data for Name: npc_letters; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_letters (player_id, code, sent_at, done_at, reward_coins) FROM stdin;
\.


--
-- Data for Name: npc_looks; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_looks (player_id, npc_code, vehicle_id, nickname, named_at, updated_at) FROM stdin;
\.


--
-- Data for Name: npc_memories; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_memories (player_id, npc_code, facts, talks, last_talked_at) FROM stdin;
\.


--
-- Data for Name: npc_reports; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_reports (id, player_id, npc_code, mode, note_id, speech, reason, created_at, handled_at, handled_by, resolution) FROM stdin;
\.


--
-- Data for Name: npc_requests; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_requests (id, player_id, npc_code, island_day, request_id, kind, goal, state, bells, asked_at, done_at) FROM stdin;
\.


--
-- Data for Name: npc_shared_stories; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_shared_stories (id, npc_code, player_id, topic, subject, consent, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: npc_story_profile_recalls; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_story_profile_recalls (player_id, npc_code, profile_field, last_recalled_at) FROM stdin;
\.


--
-- Data for Name: npc_voice_settings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.npc_voice_settings (npc_code, gender, age, tone, style, speed, seed, revision, reference_wav, reference_text) FROM stdin;
\.


--
-- Data for Name: outbox_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.outbox_events (id, business_operation_id, event_type, aggregate_type, aggregate_id, payload_json, status, attempt_count, available_at, processed_at, last_error, created_at) FROM stdin;
\.


--
-- Data for Name: owned_assets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.owned_assets (id, asset_type, template_item_id, creator_player_id, owner_player_id, lifecycle_status, tradable, row_version, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: photo_analysis_jobs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.photo_analysis_jobs (job_id, vehicle_asset_id, source_file_id, template_code, template_version, retryable, error_reason, queued_at, updated_at, rights_confirmed_at, source_metadata_stripped, moved_from_legacy) FROM stdin;
\.


--
-- Data for Name: photo_analysis_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.photo_analysis_results (job_id, candidates_json, analysis_json, created_at) FROM stdin;
\.


--
-- Data for Name: place_visits; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.place_visits (id, session_id, player_id, place_kind, place_ref, entered_at, left_at) FROM stdin;
\.


--
-- Data for Name: placed_assets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.placed_assets (id, space_id, owned_asset_id, item_code, position_x, position_z, rotation_quarter, sort_order, created_at, floor, shelf) FROM stdin;
\.


--
-- Data for Name: platform_fee_transactions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.platform_fee_transactions (id, trade_id, amount, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: play_sessions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.play_sessions (id, instance_id, player_id, guest_key, started_at, last_seen_at, ended_at, end_reason) FROM stdin;
\.


--
-- Data for Name: player; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player (id, nickname, look_json, coins, dex_json, stamps_json, house_json, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: player_active_boats; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_active_boats (player_id, drawn_vehicle_id, pier_code, aboard, launched_at, updated_at) FROM stdin;
\.


--
-- Data for Name: player_activity_days; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_activity_days (player_id, activity_day, first_source, recorded_at) FROM stdin;
\.


--
-- Data for Name: player_attendance; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_attendance (player_id, streak, last_date, updated_at) FROM stdin;
\.


--
-- Data for Name: player_boat_selections; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_boat_selections (player_id, drawn_vehicle_id, updated_at) FROM stdin;
\.


--
-- Data for Name: player_collect_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_collect_events (id, player_id, spawn_id, spawn_cycle_key, quest_run_id, collected_at) FROM stdin;
\.


--
-- Data for Name: player_creations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_creations (player_id, kind, slot, name, data, updated_at) FROM stdin;
\.


--
-- Data for Name: player_custom_titles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_custom_titles (player_id, title_text, color, color_target, granted_by, updated_at, effect) FROM stdin;
\.


--
-- Data for Name: player_customization; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_customization (player_id, base_look, equipped, house, revision, updated_at) FROM stdin;
\.


--
-- Data for Name: player_drawn_vehicle_selections; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_drawn_vehicle_selections (player_id, drawn_vehicle_id, updated_at) FROM stdin;
\.


--
-- Data for Name: player_driving_licenses; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_driving_licenses (player_id, license_type, issued_at, qualifying_race_id) FROM stdin;
\.


--
-- Data for Name: player_fishing_rods; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_fishing_rods (player_id, durability, repair_id, repair_ready_at, depleted_warning_at, depleted_attempts, restriction_level, last_restricted_at, restricted_until) FROM stdin;
\.


--
-- Data for Name: player_game_xp; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_game_xp (player_id, game_id, xp, plays, wins, best_score, updated_at) FROM stdin;
\.


--
-- Data for Name: player_item; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_item (id, player_id, item_id, count) FROM stdin;
\.


--
-- Data for Name: player_mail; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_mail (id, player_id, kind, title, body, data, dedupe_key, created_at, read_at, attachment_coins, attachment_reason, attachment_operation_id, claimed_at) FROM stdin;
\.


--
-- Data for Name: player_map_exploration_cells; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_map_exploration_cells (player_id, cell_x, cell_z, discovered_at) FROM stdin;
\.


--
-- Data for Name: player_notice_cursors; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_notice_cursors (player_id, seen_id, updated_at) FROM stdin;
\.


--
-- Data for Name: player_notice_reads; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_notice_reads (player_id, notice_id, read_at) FROM stdin;
\.


--
-- Data for Name: player_onboarding; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_onboarding (player_id, version, control_state, started_at, completed_at, completed_race_id, completed_vehicle_asset_id, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: player_outfits; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_outfits (id, player_id, name, outfit, created_at) FROM stdin;
\.


--
-- Data for Name: player_passport_entries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_passport_entries (player_id, item_code, evidence_type, evidence_id, completed_at) FROM stdin;
\.


--
-- Data for Name: player_place_discoveries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_place_discoveries (player_id, place_code, discovery_source, source_ref, discovered_at) FROM stdin;
\.


--
-- Data for Name: player_profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_profiles (player_id, look, best_scores, dex, house, settings, updated_at, story) FROM stdin;
\.


--
-- Data for Name: player_property; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_property (id, player_id, property_id, layout_json) FROM stdin;
\.


--
-- Data for Name: player_race_badges; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_race_badges (player_id, badge_code, season_id, label, emoji, granted_at) FROM stdin;
\.


--
-- Data for Name: player_reports; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_reports (id, reporter_player_id, target_player_id, type, description, evidence, place, status, handled_by, handled_at, handle_note, created_at, resolution_sanction_id, repeat_count, updated_at, source) FROM stdin;
\.


--
-- Data for Name: player_representative_title; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_representative_title (player_id, code, updated_at) FROM stdin;
\.


--
-- Data for Name: player_space_presence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_space_presence (player_id, space_id, return_position, entered_at) FROM stdin;
\.


--
-- Data for Name: player_titles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_titles (player_id, code, game_id, kind, season, label, color, granted_at) FROM stdin;
\.


--
-- Data for Name: player_treasures; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_treasures (player_id, treasure_code, story_chapter, awarded_at, business_operation_id) FROM stdin;
\.


--
-- Data for Name: player_tutorial; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_tutorial (player_id, status, step, started_at, completed_at, updated_at) FROM stdin;
\.


--
-- Data for Name: player_vehicle_models; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_vehicle_models (player_id, model_code, price_paid, business_operation_id, purchased_at) FROM stdin;
\.


--
-- Data for Name: player_vehicle_selections; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.player_vehicle_selections (id, player_id, world_id, vehicle_asset_id, updated_at) FROM stdin;
\.


--
-- Data for Name: players; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.players (id, account_id, nickname, coin_balance, last_position, row_version, created_at, updated_at, beta_tester, play_seconds, play_credited_at) FROM stdin;
\.


--
-- Data for Name: position_samples; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.position_samples (id, at, x, z) FROM stdin;
\.


--
-- Data for Name: presence_snapshots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.presence_snapshots (at, online, members, guests, by_place) FROM stdin;
\.


--
-- Data for Name: property_building_templates; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_building_templates (code, name, property_class, exterior_style, build_cost, furniture_allowance) FROM stdin;
COTTAGE	정원 주택	HOME	COTTAGE	1800	{"bed_pink": 1, "plant_pot": 2, "chair_wood": 2, "table_round": 1}
HANOK	한옥 주택	HOME	HANOK	2200	{"bed_pink": 1, "chair_wood": 2, "lamp_floor": 1, "table_round": 1}
GARAGE	작은 차고	SMALL_GARAGE	GARAGE	1500	{"chair_wood": 1, "lamp_floor": 1}
WORKSHOP	정비소	WORKSHOP	WORKSHOP	3000	{"chair_wood": 2, "lamp_floor": 1, "table_round": 1}
SHOP	동네 상점	SHOP	SHOP	5000	{"chair_wood": 2, "shelf_book": 1, "table_round": 1}
\.


--
-- Data for Name: property_class_configs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_class_configs (property_class, display_name, garage_slots, income_per_minute, maintenance_per_minute, sell_rate_bp, sell_fee_bp, offline_cap_minutes) FROM stdin;
SMALL_GARAGE	작은 차고	2	0	0	9000	500	24
WORKSHOP	정비소	4	0	0	9000	500	24
LAND	빈 토지	0	0	0	9000	500	24
HOME	주택	0	0	0	9000	500	24
APARTMENT	아파트	1	0	0	9000	500	24
SHOP	상점	0	0	0	9000	500	24
FARMLAND	농지	0	0	0	9000	500	24
OFFICETEL	오피스텔	0	0	0	9000	500	24
FARM	텃밭	0	0	0	9000	500	24
\.


--
-- Data for Name: property_farm_retirements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_farm_retirements (property_asset_id, player_id, purchase_refund, income_refund, cultivation_refund, retired_at) FROM stdin;
\.


--
-- Data for Name: property_home_retirements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_home_retirements (property_asset_id, player_id, purchase_refund, retired_at) FROM stdin;
\.


--
-- Data for Name: property_instances; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_instances (owned_asset_id, parcel_id, property_type, purchase_price, created_at, released_at, income_calculated_at) FROM stdin;
\.


--
-- Data for Name: property_parcels; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_parcels (id, parcel_code, name, district, property_type, base_price, sale_status, furniture_allowance, sort_order, created_at, property_class, development_stage, exterior_style, income_per_minute, maintenance_per_minute, building_code, unit_label, description, area_m2, soil_type, water_supply) FROM stdin;
50000000-0000-0000-0000-000000000401	BUKCHON-LAND	북촌 빈 토지	종로구	STUDIO	700	DISABLED	{}	6	2026-11-18 11:16:05.914563+09	LAND	LAND	LAND	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000402	SEONGSU-LAND	성수 빈 토지	성동구	DELUXE	1100	DISABLED	{}	7	2026-11-18 11:16:05.914563+09	LAND	LAND	LAND	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000501	BUKCHON-HOME	북촌 기와 주택	종로구	STUDIO	3200	DISABLED	{}	2	2026-11-18 11:16:06.110726+09	HOME	BUILT	HANOK	0	0	\N	\N	기와지붕과 나무 기둥이 어우러진 한옥이에요. 조용한 마당을 품은 생활 공간이에요.	\N	\N	\N
50000000-0000-0000-0000-000000000404	SEONGSU-GARAGE	성수 차고	성동구	STUDIO	2200	DISABLED	{}	9	2026-11-18 11:16:05.914563+09	SMALL_GARAGE	BUILT	GARAGE	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000405	SEONGSU-SHOP	성수 골목 상점	성동구	DELUXE	6500	DISABLED	{}	7	2026-11-18 11:16:05.914563+09	SHOP	BUILT	SHOP	0	0	\N	\N	분홍 차양이 반기는 성수의 골목 상점이에요. 상품을 매입하고 보유 상품을 판매할 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000507	MAPO-BOOKSHOP	마포 작은 책방	마포구	DELUXE	7200	DISABLED	{}	10	2026-11-18 11:16:06.110726+09	SHOP	BUILT	BOOKSHOP	0	0	\N	\N	푸른 지붕과 책 진열창이 있는 동네 책방이에요. 상품 거래와 운영 수익을 확인해 보세요.	\N	\N	\N
50000000-0000-0000-0000-000000000502	HANNAM-HOME	한남 테라스 주택	용산구	DELUXE	4600	DISABLED	{}	3	2026-11-18 11:16:06.110726+09	HOME	BUILT	LOFT	0	0	\N	\N	큰 창과 옥상 테라스를 갖춘 주택이에요. 녹음이 있는 넓은 외관이 특징이에요.	\N	\N	\N
50000000-0000-0000-0000-000000000801	FARMISLAND-F01	농장섬 1번 텃밭	농장섬	STUDIO	500	DISABLED	{}	21	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000802	FARMISLAND-F02	농장섬 2번 텃밭	농장섬	STUDIO	500	DISABLED	{}	22	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000803	FARMISLAND-F03	농장섬 3번 텃밭	농장섬	STUDIO	500	DISABLED	{}	23	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000804	FARMISLAND-F04	농장섬 4번 텃밭	농장섬	STUDIO	500	DISABLED	{}	24	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000805	FARMISLAND-F05	농장섬 5번 텃밭	농장섬	STUDIO	500	DISABLED	{}	25	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000806	FARMISLAND-F06	농장섬 6번 텃밭	농장섬	STUDIO	500	DISABLED	{}	26	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000807	FARMISLAND-F07	농장섬 7번 텃밭	농장섬	STUDIO	500	DISABLED	{}	27	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000808	FARMISLAND-F08	농장섬 8번 텃밭	농장섬	STUDIO	500	DISABLED	{}	28	2026-11-18 11:16:06.191695+09	FARM	BUILT	FARM	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000101	JONGNO-101	종로 차고 101호	종로구	STUDIO	1500	DISABLED	{}	1	2026-11-18 11:16:04.772764+09	SMALL_GARAGE	BUILT	GARAGE	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000102	JONGNO-102	종로 차고 102호	종로구	STUDIO	1500	DISABLED	{}	2	2026-11-18 11:16:04.772764+09	SMALL_GARAGE	BUILT	GARAGE	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000701	GANGNAM-OFFICE-601	강남 리프 오피스텔 601호	강남구	STUDIO	5000	DISABLED	{}	11	2026-11-18 11:16:06.288395+09	OFFICETEL	BUILT	OFFICE_601	0	0	GANGNAM-LEAF	601호	청록빛 유리창과 옥상 정원이 있는 오피스텔 6층의 아늑한 호실이에요. 주거와 작업을 함께하는 공간을 호수별로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000201	JONGNO-201	강동 정비소 201호	강동구	DELUXE	3000	DISABLED	{}	3	2026-11-18 11:16:04.772764+09	WORKSHOP	BUILT	WORKSHOP	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000202	JONGNO-202	종로 정비소 202호	종로구	DELUXE	3000	DISABLED	{}	4	2026-11-18 11:16:04.772764+09	WORKSHOP	BUILT	WORKSHOP	0	0	\N	\N	\N	\N	\N	\N
50000000-0000-0000-0000-000000000904	SONGPA-APT1-101	송파 햇살아파트 101호	송파구	DELUXE	7000	AVAILABLE	{}	34	2026-11-18 11:16:06.553962+09	APARTMENT	BUILT	APT_SONGPA	0	0	SONGPA-APT1	101호	송파 햇살아파트 1층 집이에요. 빈 집으로 입주해 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000900	FARMISLAND	농장섬	동쪽 바다	DELUXE	12000	DISABLED	{}	9	2026-11-18 11:16:06.375747+09	FARM	BUILT	FARM_ISLAND	0	0	\N	\N	동쪽 바다에 있는 농장섬 전체를 소유해요. 기존 선착장·광장·밭 8구역을 포함한 섬 하나가 거래 단위예요. 농사 칸은 4칸부터 12칸까지 넓힐 수 있어요.	280	기존 농장섬 밭 8구역	섬 공용 급수
50000000-0000-0000-0000-000000000702	GANGNAM-OFFICE-602	강남 리프 오피스텔 602호	강남구	DELUXE	5000	DISABLED	{}	12	2026-11-18 11:16:06.288395+09	OFFICETEL	BUILT	OFFICE_602	0	0	GANGNAM-LEAF	602호	같은 리프 오피스텔의 넉넉한 이웃 호실이에요. 601호와 별도의 소유권과 실내 공간을 가지며, 큰 창 앞에 나만의 작업 공간을 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000901	SONGPA-H1-101	송파 단독주택 1	송파구	STUDIO	3200	DISABLED	{}	31	2026-11-18 11:16:06.553962+09	HOME	BUILT	COTTAGE	0	0	SONGPA-H1	\N	송파 주거단지 길가의 아담한 단독주택이에요. 빈 집으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000505	YEONNAM-BAKERY	연남 빵집	마포구	STUDIO	3900	DISABLED	{}	8	2026-11-18 11:16:06.110726+09	SHOP	BUILT	BAKERY	0	0	\N	\N	둥근 간판과 따뜻한 벽돌색 지붕이 있는 빵집이에요. 상품 매입·판매와 분당 운영 수익을 함께 관리해 보세요.	\N	\N	\N
50000000-0000-0000-0000-000000000506	SEOCHON-FLORIST	서촌 꽃가게	종로구	STUDIO	5400	DISABLED	{}	9	2026-11-18 11:16:06.110726+09	SHOP	BUILT	FLORIST	0	0	\N	\N	초록 차양 아래 화분이 늘어선 꽃가게예요. 주인이 보유한 상품을 사고팔 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000601	NODEUL-FARM	노들 작은 텃밭	용산구	STUDIO	1200	DISABLED	{}	7	2026-11-18 11:16:06.168891+09	FARMLAND	LAND	FARM_GARDEN	0	0	\N	\N	작은 울타리 안에 가지런한 두둑이 놓인 입문용 농지예요. 24㎡의 경작지를 직접 소유할 수 있어요.	24	부드러운 양토	공용 급수대
50000000-0000-0000-0000-000000000602	YANGJAE-FARM	양재 물길 농지	서초구	STUDIO	1800	DISABLED	{}	8	2026-11-18 11:16:06.168891+09	FARMLAND	LAND	FARM_RIVER	0	0	\N	\N	물길을 따라 길게 펼쳐진 48㎡ 농지예요. 파란 관개 수로와 초록 경작 줄이 특징이에요.	48	촉촉한 식양토	관개 수로
50000000-0000-0000-0000-000000000403	GARDEN-HOME	정원 주택	종로구	STUDIO	2500	DISABLED	{}	1	2026-11-18 11:16:05.914563+09	HOME	BUILT	COTTAGE	0	0	\N	\N	낮은 담장과 작은 정원이 있는 주택이에요. 나만의 가구로 꾸며 보세요.	\N	\N	\N
50000000-0000-0000-0000-000000000918	SONGPA-OFT1-602	송파 별빛오피스텔 602호	송파구	DELUXE	5000	AVAILABLE	{}	48	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	602호	송파 별빛오피스텔 6층의 넉넉한 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000603	GANGDONG-FARM	강동 너른 밭	강동구	DELUXE	3600	DISABLED	{}	9	2026-11-18 11:16:06.168891+09	FARMLAND	LAND	FARM_FIELD	0	0	\N	\N	햇살을 넉넉히 받는 96㎡의 넓은 농지예요. 여러 줄의 두둑과 농기구 보관대가 있어요.	96	비옥한 사양토	개별 급수
50000000-0000-0000-0000-000000000604	MAGOK-FARM	마곡 과수 농지	강서구	DELUXE	5800	DISABLED	{}	10	2026-11-18 11:16:06.168891+09	FARMLAND	LAND	FARM_ORCHARD	0	0	\N	\N	과수 줄과 관수 시설을 갖춘 160㎡ 농지예요. 둥근 나무 수관이 늘어선 경작지예요.	160	배수 좋은 양토	점적 관수
50000000-0000-0000-0000-000000000905	SONGPA-APT1-201	송파 햇살아파트 201호	송파구	DELUXE	7400	AVAILABLE	{}	35	2026-11-18 11:16:06.553962+09	APARTMENT	BUILT	APT_SONGPA	0	0	SONGPA-APT1	201호	송파 햇살아파트 2층 집이에요. 빈 집으로 입주해 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000906	SONGPA-APT1-301	송파 햇살아파트 301호	송파구	DELUXE	7800	AVAILABLE	{}	36	2026-11-18 11:16:06.553962+09	APARTMENT	BUILT	APT_SONGPA	0	0	SONGPA-APT1	301호	송파 햇살아파트 3층 집이에요. 빈 집으로 입주해 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000907	SONGPA-APT1-401	송파 햇살아파트 401호	송파구	DELUXE	8200	AVAILABLE	{}	37	2026-11-18 11:16:06.553962+09	APARTMENT	BUILT	APT_SONGPA	0	0	SONGPA-APT1	401호	송파 햇살아파트 4층 집이에요. 빈 집으로 입주해 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000908	SONGPA-APT1-501	송파 햇살아파트 501호	송파구	PENTHOUSE	8800	AVAILABLE	{}	38	2026-11-18 11:16:06.553962+09	APARTMENT	BUILT	APT_SONGPA	0	0	SONGPA-APT1	501호	송파 햇살아파트 5층 집이에요. 빈 집으로 입주해 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000910	SONGPA-OFT1-202	송파 별빛오피스텔 202호	송파구	DELUXE	5000	AVAILABLE	{}	40	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	202호	송파 별빛오피스텔 2층의 넉넉한 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000909	SONGPA-OFT1-201	송파 별빛오피스텔 201호	송파구	STUDIO	5000	AVAILABLE	{}	39	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	201호	송파 별빛오피스텔 2층의 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000911	SONGPA-OFT1-301	송파 별빛오피스텔 301호	송파구	STUDIO	5000	AVAILABLE	{}	41	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	301호	송파 별빛오피스텔 3층의 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000912	SONGPA-OFT1-302	송파 별빛오피스텔 302호	송파구	DELUXE	5000	AVAILABLE	{}	42	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	302호	송파 별빛오피스텔 3층의 넉넉한 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000913	SONGPA-OFT1-401	송파 별빛오피스텔 401호	송파구	STUDIO	5000	AVAILABLE	{}	43	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	401호	송파 별빛오피스텔 4층의 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000914	SONGPA-OFT1-402	송파 별빛오피스텔 402호	송파구	DELUXE	5000	AVAILABLE	{}	44	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	402호	송파 별빛오피스텔 4층의 넉넉한 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000915	SONGPA-OFT1-501	송파 별빛오피스텔 501호	송파구	STUDIO	5000	AVAILABLE	{}	45	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	501호	송파 별빛오피스텔 5층의 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000902	SONGPA-H2-101	송파 단독주택 2	송파구	STUDIO	3400	DISABLED	{}	32	2026-11-18 11:16:06.553962+09	HOME	BUILT	COTTAGE	0	0	SONGPA-H2	\N	송파 주거단지 길가의 아담한 단독주택이에요. 빈 집으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000903	SONGPA-H3-101	송파 단독주택 3	송파구	STUDIO	3600	DISABLED	{}	33	2026-11-18 11:16:06.553962+09	HOME	BUILT	COTTAGE	0	0	SONGPA-H3	\N	송파 주거단지 길가의 아담한 단독주택이에요. 빈 집으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000916	SONGPA-OFT1-502	송파 별빛오피스텔 502호	송파구	DELUXE	5000	AVAILABLE	{}	46	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	502호	송파 별빛오피스텔 5층의 넉넉한 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
50000000-0000-0000-0000-000000000917	SONGPA-OFT1-601	송파 별빛오피스텔 601호	송파구	STUDIO	5000	AVAILABLE	{}	47	2026-11-18 11:16:06.553962+09	OFFICETEL	BUILT	OFFICE_SONGPA	0	0	SONGPA-OFT1	601호	송파 별빛오피스텔 6층의 호실이에요. 빈 방으로 입주해 직접 골라 꾸밀 수 있어요.	\N	\N	\N
\.


--
-- Data for Name: property_price_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_price_history (id, parcel_id, price, recorded_at) FROM stdin;
1	50000000-0000-0000-0000-000000000101	1500	2026-11-18 11:16:05.960441+09
2	50000000-0000-0000-0000-000000000102	1500	2026-11-18 11:16:05.9606+09
3	50000000-0000-0000-0000-000000000201	3000	2026-11-18 11:16:05.960606+09
4	50000000-0000-0000-0000-000000000202	3000	2026-11-18 11:16:05.960608+09
6	50000000-0000-0000-0000-000000000401	700	2026-11-18 11:16:05.96061+09
7	50000000-0000-0000-0000-000000000402	1100	2026-11-18 11:16:05.960611+09
8	50000000-0000-0000-0000-000000000403	2500	2026-11-18 11:16:05.960612+09
9	50000000-0000-0000-0000-000000000404	2200	2026-11-18 11:16:05.960613+09
10	50000000-0000-0000-0000-000000000405	6500	2026-11-18 11:16:05.960615+09
11	50000000-0000-0000-0000-000000000501	3200	2026-11-18 11:16:06.119161+09
12	50000000-0000-0000-0000-000000000502	4600	2026-11-18 11:16:06.11928+09
15	50000000-0000-0000-0000-000000000505	3900	2026-11-18 11:16:06.119399+09
16	50000000-0000-0000-0000-000000000506	5400	2026-11-18 11:16:06.119428+09
17	50000000-0000-0000-0000-000000000507	7200	2026-11-18 11:16:06.119451+09
18	50000000-0000-0000-0000-000000000601	1200	2026-11-18 11:16:06.173587+09
19	50000000-0000-0000-0000-000000000602	1800	2026-11-18 11:16:06.173662+09
20	50000000-0000-0000-0000-000000000603	3600	2026-11-18 11:16:06.173698+09
21	50000000-0000-0000-0000-000000000604	5800	2026-11-18 11:16:06.173729+09
22	50000000-0000-0000-0000-000000000801	500	2026-11-18 11:16:06.194817+09
23	50000000-0000-0000-0000-000000000802	500	2026-11-18 11:16:06.194895+09
24	50000000-0000-0000-0000-000000000803	500	2026-11-18 11:16:06.194934+09
25	50000000-0000-0000-0000-000000000804	500	2026-11-18 11:16:06.194967+09
26	50000000-0000-0000-0000-000000000805	500	2026-11-18 11:16:06.194999+09
27	50000000-0000-0000-0000-000000000806	500	2026-11-18 11:16:06.195033+09
28	50000000-0000-0000-0000-000000000807	500	2026-11-18 11:16:06.195059+09
29	50000000-0000-0000-0000-000000000808	500	2026-11-18 11:16:06.195074+09
30	50000000-0000-0000-0000-000000000701	5200	2026-11-18 11:16:06.292656+09
31	50000000-0000-0000-0000-000000000702	6800	2026-11-18 11:16:06.292731+09
32	50000000-0000-0000-0000-000000000900	12000	2026-11-18 11:16:06.382233+09
33	50000000-0000-0000-0000-000000000901	3200	2026-11-18 11:16:06.557782+09
34	50000000-0000-0000-0000-000000000902	3400	2026-11-18 11:16:06.557888+09
35	50000000-0000-0000-0000-000000000903	3600	2026-11-18 11:16:06.557925+09
36	50000000-0000-0000-0000-000000000904	7000	2026-11-18 11:16:06.557957+09
37	50000000-0000-0000-0000-000000000905	7400	2026-11-18 11:16:06.55799+09
38	50000000-0000-0000-0000-000000000906	7800	2026-11-18 11:16:06.558014+09
39	50000000-0000-0000-0000-000000000907	8200	2026-11-18 11:16:06.558037+09
40	50000000-0000-0000-0000-000000000908	8800	2026-11-18 11:16:06.558051+09
41	50000000-0000-0000-0000-000000000909	4600	2026-11-18 11:16:06.558065+09
42	50000000-0000-0000-0000-000000000910	5000	2026-11-18 11:16:06.558078+09
43	50000000-0000-0000-0000-000000000911	4900	2026-11-18 11:16:06.558091+09
44	50000000-0000-0000-0000-000000000912	5300	2026-11-18 11:16:06.558105+09
45	50000000-0000-0000-0000-000000000913	5200	2026-11-18 11:16:06.558118+09
46	50000000-0000-0000-0000-000000000914	5600	2026-11-18 11:16:06.558131+09
47	50000000-0000-0000-0000-000000000915	5500	2026-11-18 11:16:06.558143+09
48	50000000-0000-0000-0000-000000000916	5900	2026-11-18 11:16:06.558176+09
49	50000000-0000-0000-0000-000000000917	5800	2026-11-18 11:16:06.558207+09
50	50000000-0000-0000-0000-000000000918	6200	2026-11-18 11:16:06.558223+09
51	50000000-0000-0000-0000-000000000701	5000	2026-11-18 11:16:10.288655+09
52	50000000-0000-0000-0000-000000000909	5000	2026-11-18 11:16:10.28876+09
53	50000000-0000-0000-0000-000000000702	5000	2026-11-18 11:16:10.288793+09
54	50000000-0000-0000-0000-000000000911	5000	2026-11-18 11:16:10.288821+09
55	50000000-0000-0000-0000-000000000912	5000	2026-11-18 11:16:10.288847+09
56	50000000-0000-0000-0000-000000000913	5000	2026-11-18 11:16:10.28887+09
57	50000000-0000-0000-0000-000000000914	5000	2026-11-18 11:16:10.288892+09
58	50000000-0000-0000-0000-000000000915	5000	2026-11-18 11:16:10.288903+09
59	50000000-0000-0000-0000-000000000916	5000	2026-11-18 11:16:10.288914+09
60	50000000-0000-0000-0000-000000000917	5000	2026-11-18 11:16:10.288924+09
61	50000000-0000-0000-0000-000000000918	5000	2026-11-18 11:16:10.288933+09
\.


--
-- Data for Name: property_shop_retirements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.property_shop_retirements (property_asset_id, player_id, purchase_refund, income_refund, retired_at) FROM stdin;
\.


--
-- Data for Name: qa_checklist_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.qa_checklist_results (release_tag, item_id, status, memo, ticket_id, updated_by, updated_at) FROM stdin;
\.


--
-- Data for Name: qa_todo_reports; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.qa_todo_reports (day, markdown, committed, created_at) FROM stdin;
\.


--
-- Data for Name: quest_checkpoints; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quest_checkpoints (id, quest_definition_id, code, label, "position", radius, night_only, sort_order, landmark_id, active) FROM stdin;
f4546901-b252-4d1b-bcc7-88d67c0dba26	16000000-0000-0000-0000-000000000102	DDP	DDP 입구	{"x": 30.05, "y": 0, "z": -4.05}	3.00	f	3	ddp	t
484540f5-472d-4a77-98e4-21c75fae4012	16000000-0000-0000-0000-000000000102	HEUNGINJIMUN	흥인지문 입구	{"x": 27, "y": 0, "z": -11.4}	3.00	f	2	heunginjimun	f
81685e52-64a1-475e-93d9-ed8740d351c3	16000000-0000-0000-0000-000000000102	SUNGNYEMUN	숭례문 입구	{"x": -0.5, "y": 0, "z": 6.4}	3.00	f	1	sungnyemun	f
357e16ea-a9da-4c32-bc9a-ef37d4357c4c	16000000-0000-0000-0000-000000000101	GYEONGBOK	경복궁 입구	{"x": 1, "y": 0, "z": -23.5}	3.00	f	1	gyeongbok	t
1a143bc5-9cd9-4925-b866-b56f45c3518d	16000000-0000-0000-0000-000000000101	GWANGHWAMUN	광화문광장 입구	{"x": 1, "y": 0, "z": -2.5}	3.00	f	2	gwanghwamun	t
1c5e9c60-6cae-418d-9a1e-f98469ddb97e	16000000-0000-0000-0000-000000000103	MYEONGDONG	광장 안내소	{"x": 8.5, "y": 0, "z": -10.5}	3.00	f	1	myeongdong	t
514c17ec-15cd-4e09-9ba8-0a174c88a5df	16000000-0000-0000-0000-000000000103	NAMSAN	N서울타워 입구	{"x": -2, "y": 0, "z": 24}	3.00	f	2	namsan	t
696b2994-f372-4bc6-a721-25d3085c2ff3	16000000-0000-0000-0000-000000000201	ASSEMBLY	국회의사당 입구	{"x": -46.6, "y": 0, "z": 63.9}	3.00	f	1	assembly	t
dff47dd7-cacb-4e15-8bf3-ea3dcfbbcb13	16000000-0000-0000-0000-000000000201	B63	63빌딩 입구	{"x": -37.2, "y": 0, "z": 74.5}	3.00	f	2	b63	t
a888dcfe-550b-402e-bf44-0d7f8009f7b1	c81e8c81-15b2-4352-aa4e-7133af0361bf	ASSEMBLY	국회의사당 입구	{"x": -46.6, "y": 0, "z": 63.9}	3.00	f	1	assembly	t
529bf052-9abe-462c-b2ff-e2a23a22cb57	16000000-0000-0000-0000-000000000202	COEX	코엑스 입구	{"x": 63.9, "y": 0, "z": 91.5}	3.00	f	3	coex	t
d04f4f89-8012-450c-bdce-4efaae11567d	16000000-0000-0000-0000-000000000103	ITAEWON	이태원 입구	{"x": 22.5, "y": 0, "z": 27.3}	3.00	f	3	itaewon	t
1081bb2d-019d-4a6a-8354-34d5a0f071be	4e105a3d-c606-43c4-a79d-6d284774b15d	GYEONGBOK	경복궁 입구	{"x": 1, "y": 0, "z": -23.5}	3.00	f	1	gyeongbok	t
725f0ff4-f41e-4fca-bcdf-7d58c312b583	4e105a3d-c606-43c4-a79d-6d284774b15d	GWANGHWAMUN	광화문광장 입구	{"x": 1, "y": 0, "z": -2.5}	3.00	f	2	gwanghwamun	t
95304e1d-5bcc-480c-b196-b423db37001b	16000000-0000-0000-0000-000000000104	BUGAK_NIGHT	남산타워 야경	{"x": -2, "y": 0, "z": 24}	4.00	t	1	bugak	t
d1e99632-30df-41fd-b834-20af63aecc82	b6f29df2-e385-489f-8bd7-7b47dfc3d426	DDP	DDP 입구	{"x": 30.05, "y": 0, "z": -4.05}	3.00	f	3	ddp	t
eb52a1c7-ec17-4f26-93f2-541e7d597ede	16000000-0000-0000-0000-000000000201	NORYANGJIN	노량진수산시장 입구	{"x": -32, "y": 0, "z": 92}	3.00	f	3	noryangjin	t
1146ecbb-787d-4009-91f6-2ffe5f1b36c3	16000000-0000-0000-0000-000000000202	GANGNAM	강남역 입구	{"x": 46.5, "y": 0, "z": 100.2}	3.00	f	1	gangnamstn	t
46a4c44a-87a5-4131-8ccc-feb8784bbfee	16000000-0000-0000-0000-000000000202	LOTTE	롯데월드타워 입구	{"x": 118, "y": 0, "z": 85.2}	3.00	f	4	lotte	t
2c68b8dd-70f4-46a0-a875-88dd9fb5eec0	16000000-0000-0000-0000-000000000202	BONGEUNSA	봉은사 입구	{"x": 63.8, "y": 0, "z": 78}	3.00	f	2	bongeunsa	t
67989602-d6e4-4622-9d28-b19d410d79b8	5c71f8f7-741a-4dc9-a4b6-77f41a23d3ce	ITAEWON	이태원 입구	{"x": 22.5, "y": 0, "z": 27.3}	3.00	f	3	itaewon	t
84df7eb5-2d2a-42ed-854f-d1c7b8a09efc	2d2d2845-28ed-4440-bdaf-7d4cdfdcb4f9	LOTTE	롯데월드타워 입구	{"x": 118, "y": 0, "z": 85.2}	3.00	f	4	lotte	t
f8615ecb-59f3-4443-8053-0f653b8bcb3b	badfccc6-d332-4357-915d-394deaf931d1	BONGEUNSA	봉은사 입구	{"x": 63.8, "y": 0, "z": 78}	3.00	f	2	bongeunsa	t
e0ff88cb-5fd6-4b8a-bade-e33fd8c89ab0	c81e8c81-15b2-4352-aa4e-7133af0361bf	B63	63빌딩 입구	{"x": -37.2, "y": 0, "z": 74.5}	3.00	f	2	b63	t
248895c0-b295-400d-ac41-a28e57d16779	15dad9aa-dc19-447e-93c2-3dbe8c474c42	ASSEMBLY	국회의사당 입구	{"x": -46.6, "y": 0, "z": 63.9}	3.00	f	1	assembly	t
a5a7a4fc-fa8d-4b20-8b40-3553bc018412	15dad9aa-dc19-447e-93c2-3dbe8c474c42	B63	63빌딩 입구	{"x": -37.2, "y": 0, "z": 74.5}	3.00	f	2	b63	t
a441b843-e77a-47b8-8efa-fb9b79127b31	e112a8fc-386b-4657-b193-86e3466d4b44	ASSEMBLY	국회의사당 입구	{"x": -46.6, "y": 0, "z": 63.9}	3.00	f	1	assembly	t
bebf68f2-e60f-4cda-898c-b9d11316eaba	e3680c58-9ac1-4791-8459-d54fa7a4aa8b	COEX	코엑스 입구	{"x": 63.9, "y": 0, "z": 91.5}	3.00	f	3	coex	t
46d568b1-b811-4eaf-aaa7-2fa615cffeca	badfccc6-d332-4357-915d-394deaf931d1	COEX	코엑스 입구	{"x": 63.9, "y": 0, "z": 91.5}	3.00	f	3	coex	t
0a363878-a91a-4204-bdf8-ea6067b09f84	b6f29df2-e385-489f-8bd7-7b47dfc3d426	SUNGNYEMUN	숭례문 입구	{"x": -0.5, "y": 0, "z": 6.4}	3.00	f	1	sungnyemun	f
2e52a62d-aadf-460b-8e46-04491a6f9c09	a606a436-d3b3-472a-be0a-cfee53e5331d	SUNGNYEMUN	숭례문 입구	{"x": -0.5, "y": 0, "z": 6.4}	3.00	f	1	sungnyemun	f
c27d7d2a-0c7a-4e22-9f49-32cc970cafbe	b6f29df2-e385-489f-8bd7-7b47dfc3d426	HEUNGINJIMUN	흥인지문 입구	{"x": 27, "y": 0, "z": -11.4}	3.00	f	2	heunginjimun	f
d4d61a1d-3723-466c-955b-6c669d0b2c31	a606a436-d3b3-472a-be0a-cfee53e5331d	HEUNGINJIMUN	흥인지문 입구	{"x": 27, "y": 0, "z": -11.4}	3.00	f	2	heunginjimun	f
85c3d9a3-42fb-486c-8d00-f77301a27a34	0e4c0713-d8b2-4489-a824-b678e93296e8	MYEONGDONG	광장 안내소	{"x": 8.5, "y": 0, "z": -10.5}	3.00	f	1	myeongdong	t
311437d1-d55d-4e0b-b610-15b54bcee49d	0e4c0713-d8b2-4489-a824-b678e93296e8	NAMSAN	N서울타워 입구	{"x": -2, "y": 0, "z": 24}	3.00	f	2	namsan	t
7fd37105-6620-45d5-ab87-d93f965d6a46	7b4783dd-c93a-4a5a-85a3-0b175aac7cbb	BUGAK_NIGHT	남산타워 야경	{"x": -2, "y": 0, "z": 24}	4.00	t	1	bugak	t
1d3a435b-137c-4aa8-b203-32ec58092a24	2625a062-532d-4ab0-aef0-ef6534271548	DDP	DDP 입구	{"x": 30.05, "y": 0, "z": -4.05}	3.00	f	3	ddp	t
c7d5e3a2-ebda-4426-accb-a622d05c17fc	c81e8c81-15b2-4352-aa4e-7133af0361bf	NORYANGJIN	노량진수산시장 입구	{"x": -32, "y": 0, "z": 92}	3.00	f	3	noryangjin	t
30c32087-d2dc-4145-90bf-939ecd4d594d	15dad9aa-dc19-447e-93c2-3dbe8c474c42	NORYANGJIN	노량진수산시장 입구	{"x": -32, "y": 0, "z": 92}	3.00	f	3	noryangjin	t
8f93ff5c-62d8-4f38-8aac-b593ba7a8d67	f5b8bb2b-d782-463c-be77-b4efc8c56b76	NORYANGJIN	노량진수산시장 입구	{"x": -32, "y": 0, "z": 92}	3.00	f	3	noryangjin	t
2273215f-d51f-45e5-b5ae-7896dc4afe91	e3680c58-9ac1-4791-8459-d54fa7a4aa8b	GANGNAM	강남역 입구	{"x": 46.5, "y": 0, "z": 100.2}	3.00	f	1	gangnamstn	t
\.


--
-- Data for Name: quest_definitions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quest_definitions (id, code, title, npc_id, repeat_type, objective_config, reward_coins, content_version_id, status, description, chain_code, chain_step, prerequisite_quest_id, dialog, sort_order) FROM stdin;
16000000-0000-0000-0000-000000000103	SEOUL_FIRST_3	남산 가는 길	16000000-0000-0000-0000-000000000001	ONCE	{"type": "VISIT", "targetCount": 3}	80	00000000-0000-0000-0000-000000000016	ACTIVE	광장 안내소를 지나 N서울타워, 이태원 안내판까지 걸어 보기	SEOUL_FIRST	3	16000000-0000-0000-0000-000000000102	{"offer": ["이번엔 청계광장 광장 안내소에 들렀다가 남쪽 남산 N서울타워,", "그리고 이태원까지 다녀와 줘."], "complete": ["남산까지 다녀왔구나! 마지막으로 보여 주고 싶은 게 있어."], "progress": ["광장 안내소 → N서울타워 → 이태원 순서로 가면 편해."]}	30
16000000-0000-0000-0000-000000000101	SEOUL_FIRST_1	광화문 첫 산책	16000000-0000-0000-0000-000000000001	ONCE	{"type": "VISIT", "targetCount": 2}	30	00000000-0000-0000-0000-000000000016	ACTIVE	경복궁과 광화문광장 건물 입구을 찾아가 읽어 보기	SEOUL_FIRST	1	\N	{"offer": ["동글서울에 처음 왔구나! 나는 광화문을 지키는 해치야.", "먼저 바로 뒤 경복궁 건물 입구과\\n광화문광장 건물 입구을 둘러보고 와 줄래?"], "complete": ["잘 다녀왔네! 이제 동글서울 걷는 법은 다 익혔어.", "다음엔 동쪽 DDP에 가 보자. 다시 말 걸어 줘!"], "progress": ["건물 입구 앞에 서면 수첩에 도장이 찍혀.\\nQ를 누르면 남은 곳을 볼 수 있어!"]}	10
e112a8fc-386b-4657-b193-86e3466d4b44	DAILY_ASSEMBLY	국회의사당 둘러보기	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 1}	60	00000000-0000-0000-0000-000000000027	ACTIVE	국회의사당 건물 입구까지 산책해 주세요.	\N	\N	\N	{"offer": ["국회의사당 건물 입구까지 산책해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	180
00000000-0000-0000-0000-000000000004	FRUIT_DELIVERY_001	과일 10개 가져오기	00000000-0000-0000-0000-000000000003	UNLIMITED	{"type": "COLLECT_AND_DELIVER", "itemCode": "FRUIT", "dailyLimit": 5, "targetCount": 10, "consumeOnClaim": true, "cooldownSeconds": 120}	100	00000000-0000-0000-0000-000000000001	ACTIVE	농부의마켓 광장 분수 둘레에서 과일 10개를 주워 청과상 보리에게 가져다주기 (하루 5회, 완료 후 2분 간격)	\N	\N	\N	{}	0
16000000-0000-0000-0000-000000000102	SEOUL_FIRST_2	DDP 찾아가기	16000000-0000-0000-0000-000000000001	ONCE	{"type": "VISIT", "targetCount": 1}	60	00000000-0000-0000-0000-000000000016	ACTIVE	동쪽 DDP 안내판 찾아가기	SEOUL_FIRST	2	16000000-0000-0000-0000-000000000101	{"offer": ["이번엔 동쪽으로 가 보자!", "은빛 건물 DDP까지!\\n지도(M)를 보면서 찾아가 봐."], "complete": ["DDP까지 찾았구나! 그 북쪽 농부의마켓의 보리도\\n과일 심부름꾼을 찾고 있대."], "progress": ["DDP는 동쪽이야.\\n멀면 택시(T)를 불러도 돼!"]}	20
16000000-0000-0000-0000-000000000202	HANGANG_2	강남 나들이	16000000-0000-0000-0000-000000000002	ONCE	{"type": "VISIT", "targetCount": 4}	150	00000000-0000-0000-0000-000000000016	ACTIVE	강남역, 봉은사, 코엑스, 롯데월드타워 건물 입구 찾아가기	HANGANG	2	16000000-0000-0000-0000-000000000201	{"offer": ["한강 남쪽 강남으로 가 보자!", "강남역, 봉은사, 코엑스, 그리고 제일 높은 롯데월드타워까지.\\n좀 멀어서 차나 택시를 타는 게 좋아."], "complete": ["강남까지 정복! 동글서울 구석구석 다 아는구나.", "다음 소식도 기대해 줘!"], "progress": ["봉은사와 코엑스는 바로 붙어 있어.\\n롯데월드타워는 더 동쪽이야."]}	60
16000000-0000-0000-0000-000000000201	HANGANG_1	여의도 한 바퀴	16000000-0000-0000-0000-000000000002	ONCE	{"type": "VISIT", "targetCount": 3}	80	00000000-0000-0000-0000-000000000016	ACTIVE	국회의사당, 63빌딩, 노량진수산시장 건물 입구 찾아가기	HANGANG	1	16000000-0000-0000-0000-000000000101	{"offer": ["안녕! 한강을 지키는 물결이야.", "여의도의 국회의사당과 63빌딩,\\n강 건너 노량진수산시장까지 둘러봐 줄래?"], "complete": ["여의도 한 바퀴 완료! 강남 쪽도 궁금하지 않아?"], "progress": ["노량진은 63빌딩 남쪽 강가에 있어.\\n수산시장 앞 부두에선 낚시도 할 수 있어!"]}	50
4e105a3d-c606-43c4-a79d-6d284774b15d	DAILY_SEOUL_WALK	서울 아침 산책	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 2}	80	00000000-0000-0000-0000-000000000026	ACTIVE	광화문과 경복궁 건물 입구을 방문해 주세요. 매일 오전 5시에 초기화돼요.	\N	\N	\N	{"offer": ["광화문과 경복궁 건물 입구을 방문해 주세요. 매일 오전 5시에 초기화돼요."], "complete": ["잘 다녀왔구나! 고마워."], "progress": ["수첩에서 남은 장소를 확인해 줘!"]}	100
c81e8c81-15b2-4352-aa4e-7133af0361bf	DAILY_HANGANG_WALK	한강 둘러보기	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 3}	100	00000000-0000-0000-0000-000000000026	ACTIVE	국회의사당·63빌딩·노량진 건물 입구을 둘러봐 주세요. 하루 한 번 보상받아요.	\N	\N	\N	{"offer": ["국회의사당·63빌딩·노량진 건물 입구을 둘러봐 주세요. 하루 한 번 보상받아요."], "complete": ["잘 다녀왔구나! 고마워."], "progress": ["수첩에서 남은 장소를 확인해 줘!"]}	110
15dad9aa-dc19-447e-93c2-3dbe8c474c42	REPEAT_RIVER_DELIVERY	한강 안부 배달	16000000-0000-0000-0000-000000000002	UNLIMITED	{"type": "VISIT", "dailyLimit": 5, "targetCount": 3, "cooldownSeconds": 120}	30	00000000-0000-0000-0000-000000000026	ACTIVE	한강 명소 세 곳의 건물 입구을 확인하고 안부를 전해 주세요. 하루 5회, 완료 후 2분 간격이에요.	\N	\N	\N	{"offer": ["한강 명소 세 곳의 건물 입구을 확인하고 안부를 전해 주세요. 하루 5회, 완료 후 2분 간격이에요."], "complete": ["잘 다녀왔구나! 고마워."], "progress": ["수첩에서 남은 장소를 확인해 줘!"]}	130
f5b8bb2b-d782-463c-be77-b4efc8c56b76	DAILY_NORYANGJIN	노량진 시장 나들이	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 1}	70	00000000-0000-0000-0000-000000000027	ACTIVE	노량진수산시장 건물 입구을 방문해 주세요.	\N	\N	\N	{"offer": ["노량진수산시장 건물 입구을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	190
e3680c58-9ac1-4791-8459-d54fa7a4aa8b	DAILY_GANGNAM	강남 거리 산책	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 2}	80	00000000-0000-0000-0000-000000000027	ACTIVE	강남역과 코엑스 건물 입구을 방문해 주세요.	\N	\N	\N	{"offer": ["강남역과 코엑스 건물 입구을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	200
badfccc6-d332-4357-915d-394deaf931d1	DAILY_BONGEUNSA	봉은사의 여유	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 2}	70	00000000-0000-0000-0000-000000000027	ACTIVE	봉은사와 코엑스 건물 입구을 방문해 주세요.	\N	\N	\N	{"offer": ["봉은사와 코엑스 건물 입구을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	210
b6f29df2-e385-489f-8bd7-7b47dfc3d426	REPEAT_GATE_PATROL	성문 순찰	16000000-0000-0000-0000-000000000001	UNLIMITED	{"type": "VISIT", "dailyLimit": 5, "targetCount": 1, "cooldownSeconds": 120}	30	00000000-0000-0000-0000-000000000026	RETIRED	숭례문·흥인지문·DDP 건물 입구을 순찰해 주세요. 하루 5회, 완료 후 2분 간격이에요.	\N	\N	\N	{"offer": ["숭례문·흥인지문·DDP 건물 입구을 순찰해 주세요. 하루 5회, 완료 후 2분 간격이에요."], "complete": ["잘 다녀왔구나! 고마워."], "progress": ["수첩에서 남은 장소를 확인해 줘!"]}	120
2625a062-532d-4ab0-aef0-ef6534271548	DAILY_DDP	DDP 디자인 산책	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 1}	60	00000000-0000-0000-0000-000000000027	ACTIVE	DDP 건물 입구을 방문해 오늘의 디자인 영감을 찾아보세요.	\N	\N	\N	{"offer": ["DDP 건물 입구을 방문해 오늘의 디자인 영감을 찾아보세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	150
16000000-0000-0000-0000-000000000104	SEOUL_FIRST_4	남산타워 야경	16000000-0000-0000-0000-000000000001	ONCE	{"type": "VISIT", "targetCount": 1}	100	00000000-0000-0000-0000-000000000016	ACTIVE	해가 진 뒤 남산서울타워 전망대에서 서울섬 야경 보기	SEOUL_FIRST	4	16000000-0000-0000-0000-000000000103	{"offer": ["남산서울타워 서쪽에 전망대 엘리베이터가 있는 거 알지?", "해가 진 뒤(저녁 8시~새벽 5시)에 올라가 보면\\n섬 전체가 반짝반짝해!"], "complete": ["야경 정말 예쁘지? 이제 너도 서울섬 안내원이야!", "한강 쪽의 물결도 너를 기다리고 있을 거야."], "progress": ["남산타워 야경은 밤에만 기록돼.\\n오른쪽 위 시계가 저녁 8시를 넘기면 가 봐!"]}	40
5c71f8f7-741a-4dc9-a4b6-77f41a23d3ce	DAILY_ITAEWON	이태원 안부 전하기	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 1}	70	00000000-0000-0000-0000-000000000027	ACTIVE	이태원 건물 입구을 찾아가 동네 소식을 확인해 주세요.	\N	\N	\N	{"offer": ["이태원 건물 입구을 찾아가 동네 소식을 확인해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	170
2d2d2845-28ed-4440-bdaf-7d4cdfdcb4f9	DAILY_LOTTE	서울의 높은 건물	16000000-0000-0000-0000-000000000002	DAILY	{"type": "VISIT", "targetCount": 1}	90	00000000-0000-0000-0000-000000000027	ACTIVE	롯데월드타워 건물 입구을 방문해 주세요.	\N	\N	\N	{"offer": ["롯데월드타워 건물 입구을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	220
a606a436-d3b3-472a-be0a-cfee53e5331d	DAILY_GATES	서울 성문 나들이	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 0}	90	00000000-0000-0000-0000-000000000027	RETIRED	숭례문과 흥인지문 건물 입구을 방문해 주세요.	\N	\N	\N	{"offer": ["숭례문과 흥인지문 건물 입구을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	140
0e4c0713-d8b2-4489-a824-b678e93296e8	DAILY_NAMSAN	남산 오르는 날	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 2}	90	00000000-0000-0000-0000-000000000027	ACTIVE	광장 안내소와 N서울타워 안내판을 방문해 주세요.	\N	\N	\N	{"offer": ["광장 안내소와 N서울타워 안내판을 방문해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	160
7b4783dd-c93a-4a5a-85a3-0b175aac7cbb	DAILY_NIGHT_VIEW	남산타워 야경 산책	16000000-0000-0000-0000-000000000001	DAILY	{"type": "VISIT", "targetCount": 1}	100	00000000-0000-0000-0000-000000000027	ACTIVE	섬 시각 저녁 8시~새벽 5시에 남산타워 야경을 확인해 주세요.	\N	\N	\N	{"offer": ["섬 시각 저녁 8시~새벽 5시에 남산타워 야경을 확인해 주세요."], "complete": ["오늘도 동글서울을 둘러봐 줘서 고마워!"], "progress": ["남은 목표는 수첩과 지도에서 확인해 줘!"]}	230
\.


--
-- Data for Name: quest_run_checkpoints; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quest_run_checkpoints (quest_run_id, checkpoint_id, reached_at) FROM stdin;
\.


--
-- Data for Name: quest_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.quest_runs (id, player_id, quest_definition_id, attempt_no, status, current_count, target_count, reward_coins_snapshot, content_version_id, accepted_at, claimed_at) FROM stdin;
\.


--
-- Data for Name: race_cup_claims; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.race_cup_claims (id, cup_key, player_id, business_operation_id, rank, best_time, awarded_coins, created_at) FROM stdin;
\.


--
-- Data for Name: race_season_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.race_season_results (season_id, player_id, rank, nickname, best_time, track_id) FROM stdin;
\.


--
-- Data for Name: race_seasons; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.race_seasons (id, code, name, status, tracks, badge_code, badge_label, badge_emoji, reward_top, started_at, ended_at, created_at) FROM stdin;
\.


--
-- Data for Name: racing_agent_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_agent_results (id, player_id, race_id, source, tier, map_id, laps, place, field, finished, finish_time, simulated, xp_points, created_at) FROM stdin;
\.


--
-- Data for Name: racing_agent_turns; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_agent_turns (player_id, holder_id, leased_until, cooldown_until, updated_at) FROM stdin;
\.


--
-- Data for Name: racing_car_builds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_car_builds (player_id, tier, car_key, stats, source, updated_at) FROM stdin;
\.


--
-- Data for Name: racing_daily_settlements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_daily_settlements (day, tier, winner_id, settled_at) FROM stdin;
\.


--
-- Data for Name: racing_profiles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_profiles (player_id, season, tier, rp, series, series_games, series_wins, peak_tier, ranked_games, updated_at) FROM stdin;
\.


--
-- Data for Name: racing_race_tickets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_race_tickets (race_id, player_id, tier, car_id, car_key, stats, map_id, laps, ai_count, started_at, used_at, mode, ai_field) FROM stdin;
\.


--
-- Data for Name: racing_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_results (id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats, map_id, laps, ai_count, dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at, mode, rank_change, room_id, xp_points) FROM stdin;
\.


--
-- Data for Name: racing_reward_vehicles; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_reward_vehicles (player_id, reward_code, owned_asset_id, created_at) FROM stdin;
\.


--
-- Data for Name: racing_rewards; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_rewards (player_id, code, kind, ref, label, season, coins, expires_at, granted_at, seen_at) FROM stdin;
\.


--
-- Data for Name: racing_season_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_season_results (season, player_id, tier, rank, rp, nickname) FROM stdin;
\.


--
-- Data for Name: racing_seasons; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_seasons (id, starts_at, ends_at, status, settled_at, badge_season_id) FROM stdin;
1	2026-10-23 00:00:00+09	2026-12-04 00:00:00+09	ACTIVE	\N	\N
\.


--
-- Data for Name: racing_xp; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.racing_xp (player_id, xp, races, wins, updated_at) FROM stdin;
\.


--
-- Data for Name: retired_design_custody; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.retired_design_custody (resource_kind, resource_id, original_player_id, custodian_player_id, design_sha256, transferred_at) FROM stdin;
\.


--
-- Data for Name: reward_campaigns; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.reward_campaigns (id, title, mail_body, amount, target, target_spec, reason, status, created_by, run_by, frozen_at, recipients, paid, skipped, paid_total, created_at, finished_at) FROM stdin;
\.


--
-- Data for Name: richest_title; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.richest_title (id, player_id, title_text, color, color_target, effect, updated_at) FROM stdin;
1	\N	동글서울 1등부자	#C9A227	TITLE	SHINE	2026-11-18 11:16:14.885732+09
\.


--
-- Data for Name: road_race_tickets; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.road_race_tickets (race_id, player_id, course_id, started_at, used_at) FROM stdin;
\.


--
-- Data for Name: road_races; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.road_races (id, player_id, race_id, business_operation_id, request_hash, course_id, vehicle_model_code, finished, finish_time, checkpoint_count, splits, returns, off_course_time, awarded_coins, response_json, created_at) FROM stdin;
\.


--
-- Data for Name: sanctions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.sanctions (id, player_id, type, starts_at, ends_at, reason, public_reason, report_id, issued_by, revoked_by, revoked_at, revoke_reason, created_at) FROM stdin;
\.


--
-- Data for Name: sea_fish_catches; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.sea_fish_catches (id, player_id, species_code, length_cm, status, cast_at, caught_at, sold_at, sold_price, grade, size_class, sale_price, zone_code, access, bait, rule_version, table_version, bite_at, trip_id, bait_refunded, challenge_hash, hook_presses, hook_ms, claim_delay_ms, live_bite, nibble_ms, hooked_at, hook_delay_ms, spooked_at, spook_reason, aquarium_space_id, aquarium_at) FROM stdin;
\.


--
-- Data for Name: server_design_custodian; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.server_design_custodian (singleton, account_id, player_id) FROM stdin;
\.


--
-- Data for Name: shop_items_seen; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.shop_items_seen (source, code, seen_at) FROM stdin;
\.


--
-- Data for Name: site_contributions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.site_contributions (session_id, site_id, delta, created_at) FROM stdin;
\.


--
-- Data for Name: site_progress; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.site_progress (site_id, progress, max_progress, stage, updated_at) FROM stdin;
gwanghwa-site	0	300	0	2026-11-18 11:16:05.678728+09
\.


--
-- Data for Name: soccer_match_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.soccer_match_results (match_id, player_id, team, result, goals, tackles, team_score, other_score, humans, seconds, season_score, created_at) FROM stdin;
\.


--
-- Data for Name: space_instances; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.space_instances (id, property_asset_id, space_type, layout_version, created_at, updated_at, home_level, wallpaper_color, floor_color, wallpaper_pattern, floor_pattern, door_style, stairs_style, window_style) FROM stdin;
\.


--
-- Data for Name: space_invitations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.space_invitations (id, space_id, code_hash, expires_at, revoked_at, created_at) FROM stdin;
\.


--
-- Data for Name: space_visit_grants; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.space_visit_grants (space_id, player_id, invitation_id) FROM stdin;
\.


--
-- Data for Name: spring_session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.spring_session (primary_id, session_id, creation_time, last_access_time, max_inactive_interval, expiry_time, principal_name) FROM stdin;
\.


--
-- Data for Name: spring_session_attributes; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.spring_session_attributes (session_primary_id, attribute_name, attribute_bytes) FROM stdin;
\.


--
-- Data for Name: story_discoverable_places; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.story_discoverable_places (place_code, display_name, center_x, center_z, discovery_radius) FROM stdin;
license	운전면허시험장	54	-120	10
cardealer	자동차 매장	60	-91.5	10
ddp	동대문디자인플라자	30.5	-6	11.5
seoulforest	서울숲	74	13.5	14.5
seongsu	성수동 카페거리	89.5	29.5	9.5
childrenpark	서울어린이대공원	94.5	17.5	13.5
rosepark	서울장미축제	112	-50	14
changpowon	서울창포원	61.5	-141.5	10.5
coopsite	서울아레나	83	-111	12
botanic	서울식물원	-127.5	15.5	9.5
gimpo	김포공항	-160.5	28.5	15.5
mokdong	목동	-88.5	62	9.5
gocheok	고척스카이돔	-102	97	10
gasan	가산디지털단지	-79.5	112.5	8.5
assembly	국회의사당	-51.5	61.5	9.5
b63	63빌딩	-34.5	74.5	7.5
artscenter	예술의전당	36	121	10
coex	코엑스	70	91.5	11
bongeunsa	봉은사	69	78	10
gangnamstn	강남역	46.5	97.5	7.5
clinic	강남 성형외과	47	89.5	9
furniture	강남 가구거리	46	80.5	9
lotte	롯데월드타워	118	79.5	11
seokchon	석촌호수	118	96	15
amsa	암사동 선사유적지	139	27.5	10
nodeul	노들섬	-20.99	63	12
sebitseom	세빛섬	11	83.5	7
boutique	성수 옷가게	98	29	8
itaewon	이태원	22.5	23	9
gyeongbok	경복궁	1	-35	13
worldcup	서울월드컵경기장	-47	-40	12
gwanghwamun	광화문광장	1	-10.5	12
cheonggye	청계광장	13	-10.5	8
hongdaepark	홍대 놀이터	-44.5	13	8.5
karaoke	홍대 코인노래방	-37.5	14	7.5
clawshop	홍대 인형뽑기	-31.5	14	7
salon	홍대 미용실	-40	-8.5	9
gyeongdong	농부의마켓	59	-30	10
namsan	남산	4.5	24	12
namsan_cafe	남산 카페	4	43.5	11
ballpark	잠실야구장	134.5	70	10
bank	동글서울 은행	-49	88	10
noryangjin	노량진수산시장	-32	89	11
\.


--
-- Data for Name: survival_daily_bonus; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.survival_daily_bonus (player_id, period_start, run_id) FROM stdin;
\.


--
-- Data for Name: survival_run_players; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.survival_run_players (run_id, player_id, eligible, active_seconds, boss_contributions, revives, time_coins, boss_coins, daily_bonus, requested_coins, awarded_coins) FROM stdin;
\.


--
-- Data for Name: survival_runs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.survival_runs (id, mode, participants, team_key, elapsed_seconds, kills, boss_kills, score, ranked, finished_at) FROM stdin;
\.


--
-- Data for Name: ticket_notes; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.ticket_notes (id, ticket_id, author_player_id, public, body, created_at) FROM stdin;
\.


--
-- Data for Name: upkeep_settlements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.upkeep_settlements (id, player_id, week_start, home_amount, vehicle_amount, total_amount, homes, vehicles, premium_apartment, balance_after, business_operation_id, created_at) FROM stdin;
\.


--
-- Data for Name: uploaded_files; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.uploaded_files (id, uploader_player_id, purpose, storage_key, mime_type, size_bytes, checksum, width_px, height_px, scan_status, reject_reason, created_at, finalized_at, expires_at, purged_at) FROM stdin;
\.


--
-- Data for Name: vehicle_body_classes; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_body_classes (code, display_name, role, base_physics, bonus_order, locked_stat, sort_order) FROM stdin;
OPEN	오픈카	기본 차 · 고르게 무난해요	{"accel": 1.2, "brake": 20, "coast": 0.6, "plaza": 1.0, "steer": 1.9, "offroad": 0.5, "reverse": 4, "maxSpeed": 11, "boostSpeed": 16, "durability": 100}	["speed", "accel", "steer"]	brake	1
KEI	경차	좁은 길 · 쉬운 조향	{"accel": 1.5, "brake": 22, "coast": 0.7, "plaza": 1.0, "steer": 2.4, "offroad": 0.55, "reverse": 4.5, "maxSpeed": 10.5, "boostSpeed": 15, "durability": 85}	["accel", "steer", "brake"]	speed	2
SEDAN	세단	균형형 · 일반 주행에서 가장 빨라요	{"accel": 1.2, "brake": 20, "coast": 0.5, "plaza": 1.0, "steer": 1.8, "offroad": 0.5, "reverse": 4, "maxSpeed": 11.5, "boostSpeed": 16.5, "durability": 110}	["speed", "brake", "accel"]	steer	3
SUV	SUV	안정 · 비포장에서 가장 빨라요	{"accel": 1.0, "brake": 18, "coast": 0.7, "plaza": 1.0, "steer": 1.7, "offroad": 0.8, "reverse": 4.5, "maxSpeed": 10.3, "boostSpeed": 15, "durability": 130}	["speed", "brake", "steer"]	accel	4
SPORTS	스포츠카	고속 · 직선 도로에서 가장 빨라요	{"accel": 1.5, "brake": 22, "coast": 0.45, "plaza": 0.8, "steer": 1.7, "offroad": 0.35, "reverse": 3.5, "maxSpeed": 12.5, "boostSpeed": 18, "durability": 90}	["speed", "accel", "brake"]	steer	5
\.


--
-- Data for Name: vehicle_customization_artifacts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_customization_artifacts (customization_id, side, template_version, customization_version, raw_rgba_sha256, file_id, created_at, body_class, real_model) FROM stdin;
\.


--
-- Data for Name: vehicle_customization_decals; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_customization_decals (customization_id, decal_file_id, owner_player_id) FROM stdin;
\.


--
-- Data for Name: vehicle_customization_snapshots; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_customization_snapshots (id, customization_id, vehicle_asset_id, owner_player_id, version, name, template_code, template_version, data_json, data_sha256, source, body_class, grade_code, model_code, photo_job_id, photo_candidate_id, photo_style, created_at) FROM stdin;
\.


--
-- Data for Name: vehicle_customizations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_customizations (id, vehicle_asset_id, owner_player_id, name, template_code, template_version, data_json, source, version, created_at, updated_at, compatible_body_classes, license_id) FROM stdin;
\.


--
-- Data for Name: vehicle_durability; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_durability (owned_asset_id, durability, races_since_wear, updated_at) FROM stdin;
\.


--
-- Data for Name: vehicle_grades; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_grades (code, display_name, price, bonus_budget, appearance_tier, color, sort_order) FROM stdin;
RARE	희귀	9600	[6, 4, 2]	3	#c3a6ff	3
COMMON	기본	2400	[]	1	#e6e6e6	1
PREMIUM	고급	4800	[4, 2]	2	#9fd3ff	2
ELITE	F1 보상	19200	[9, 6, 3]	4	#ffd36b	3
\.


--
-- Data for Name: vehicle_image_job_results; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_image_job_results (job_id, candidates_json, analysis_json, created_at) FROM stdin;
\.


--
-- Data for Name: vehicle_image_jobs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_image_jobs (id, requester_player_id, vehicle_asset_id, source_file_id, template_code, template_version, status, progress_percent, attempt, retryable, error_code, error_message, error_reason, leased_by, lease_token_hash, lease_expires_at, heartbeat_at, cancel_requested_at, request_operation_id, created_at, queued_at, started_at, updated_at, finished_at, rights_confirmed_at, source_metadata_stripped) FROM stdin;
\.


--
-- Data for Name: vehicle_input_corrections; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_input_corrections (id, player_id, source_file_id, output_file_id, status, worker_id, lease_token, request_key, created_at, deadline, error_code, version) FROM stdin;
\.


--
-- Data for Name: vehicle_input_workers; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_input_workers (worker_id, version, seen_at) FROM stdin;
\.


--
-- Data for Name: vehicle_instances; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_instances (owned_asset_id, vehicle_template_id, appearance_config_json, created_at, appearance_revision, appearance_capability_json, parked_property_asset_id, row_version, appearance_kind, active_customization_id, procedural_creator_player_id, model_code) FROM stdin;
\.


--
-- Data for Name: vehicle_listings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_listings (id, vehicle_asset_id, seller_player_id, price, listing_version, status, created_at, sold_at, cancelled_at) FROM stdin;
\.


--
-- Data for Name: vehicle_models; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, status, sort_order, created_at) FROM stdin;
open-common	OPEN	COMMON	기본 카트	{}	{"parts": [], "hubShapes": ["disc"], "hubCapColor": "#e6e6e6", "lightShapes": ["round"], "maxExtraMeshes": 2}	t	ACTIVE	1	2026-11-18 11:16:05.820859+09
super-italia	SPORTS	PREMIUM	이탈리아 V8	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "realModel": "italia", "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	ACTIVE	30	2026-11-18 11:16:07.109587+09
kei-common	KEI	COMMON	경차 일반	{}	{"parts": [], "hubShapes": ["disc"], "hubCapColor": "#e6e6e6", "lightShapes": ["round"], "maxExtraMeshes": 2}	f	RETIRED	2	2026-11-18 11:16:05.820859+09
sedan-common	SEDAN	COMMON	세단 일반	{}	{"parts": [], "hubShapes": ["disc"], "hubCapColor": "#e6e6e6", "lightShapes": ["round"], "maxExtraMeshes": 2}	f	RETIRED	3	2026-11-18 11:16:05.820859+09
suv-common	SUV	COMMON	SUV 일반	{}	{"parts": [], "hubShapes": ["disc"], "hubCapColor": "#e6e6e6", "lightShapes": ["round"], "maxExtraMeshes": 2}	f	RETIRED	4	2026-11-18 11:16:05.820859+09
sports-common	SPORTS	COMMON	스포츠카 일반	{}	{"parts": [], "hubShapes": ["disc"], "hubCapColor": "#e6e6e6", "lightShapes": ["round"], "maxExtraMeshes": 2}	f	RETIRED	5	2026-11-18 11:16:05.820859+09
open-premium	OPEN	PREMIUM	오픈카 고급	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#9fd3ff", "lightShapes": ["round", "square"], "maxExtraMeshes": 2}	f	RETIRED	6	2026-11-18 11:16:05.820859+09
kei-premium	KEI	PREMIUM	경차 고급	{"accel": 4, "steer": 2}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#9fd3ff", "lightShapes": ["round", "square"], "maxExtraMeshes": 2}	f	RETIRED	7	2026-11-18 11:16:05.820859+09
sedan-premium	SEDAN	PREMIUM	세단 고급	{"brake": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#9fd3ff", "lightShapes": ["round", "square"], "maxExtraMeshes": 2}	f	RETIRED	8	2026-11-18 11:16:05.820859+09
suv-premium	SUV	PREMIUM	SUV 고급	{"brake": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#9fd3ff", "lightShapes": ["round", "square"], "maxExtraMeshes": 2}	f	RETIRED	9	2026-11-18 11:16:05.820859+09
sports-premium	SPORTS	PREMIUM	스포츠카 고급	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#9fd3ff", "lightShapes": ["round", "square"], "maxExtraMeshes": 2}	f	RETIRED	10	2026-11-18 11:16:05.820859+09
open-elite	OPEN	PREMIUM	오픈카 최상급	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	16	2026-11-18 11:16:05.820859+09
open-rare	OPEN	PREMIUM	오픈카 희귀	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#c3a6ff", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	11	2026-11-18 11:16:05.820859+09
kei-elite	KEI	PREMIUM	경차 최상급	{"accel": 4, "steer": 2}	{"parts": ["twoToneRoof"], "hubShapes": ["disc", "spoke5", "star"], "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	17	2026-11-18 11:16:05.820859+09
kei-rare	KEI	PREMIUM	경차 희귀	{"accel": 4, "steer": 2}	{"parts": ["twoToneRoof"], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#c3a6ff", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	12	2026-11-18 11:16:05.820859+09
sedan-elite	SEDAN	PREMIUM	세단 최상급	{"brake": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	18	2026-11-18 11:16:05.820859+09
sedan-rare	SEDAN	PREMIUM	세단 희귀	{"brake": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#c3a6ff", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	13	2026-11-18 11:16:05.820859+09
suv-elite	SUV	PREMIUM	SUV 최상급	{"brake": 2, "speed": 4}	{"parts": ["roofRack"], "hubShapes": ["disc", "spoke5", "star"], "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	19	2026-11-18 11:16:05.820859+09
suv-rare	SUV	PREMIUM	SUV 희귀	{"brake": 2, "speed": 4}	{"parts": ["roofRack"], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#c3a6ff", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	14	2026-11-18 11:16:05.820859+09
super-volt-wedge	SPORTS	PREMIUM	볼트 웨지	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "realModel": "volt-wedge", "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	23	2026-11-18 11:16:06.871947+09
super-rosso-v12	SPORTS	PREMIUM	로쏘 V12	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "realModel": "rosso-v12", "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	22	2026-11-18 11:16:06.871947+09
super-silver-gt	SPORTS	PREMIUM	실버 GT	{"accel": 2, "speed": 4}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "realModel": "silver-gt", "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	21	2026-11-18 11:16:06.871947+09
sports-elite	SPORTS	PREMIUM	스포츠카 최상급	{"accel": 2, "speed": 4}	{"parts": ["spoiler"], "hubShapes": ["disc", "spoke5", "star"], "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	20	2026-11-18 11:16:05.820859+09
sports-rare	SPORTS	PREMIUM	스포츠카 희귀	{"accel": 2, "speed": 4}	{"parts": ["spoiler"], "hubShapes": ["disc", "spoke5"], "hubCapColor": "#c3a6ff", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	RETIRED	15	2026-11-18 11:16:05.820859+09
racing-f1	SPORTS	ELITE	레이싱 완주 F1	{"accel": 8, "speed": 10}	{"parts": [], "hubShapes": ["disc", "spoke5", "star"], "realModel": "f1", "hubCapColor": "#ffd36b", "lightShapes": ["round", "square", "bar"], "maxExtraMeshes": 2}	f	HIDDEN	100	2026-11-18 11:16:07.400615+09
\.


--
-- Data for Name: vehicle_templates; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_templates (id, template_item_id, code, version, physics_config_json, attachment_config_json, limit_config_json, status, created_at) FROM stdin;
b4e2fd61-741a-44df-90b0-fb97c0813708	f3521bc8-e106-4090-8aa5-00d528c4b09e	seoul-car	1	{"accel": 1.2, "brake": 20, "coast": 0.6, "steer": 1.9, "offroad": 0.5, "reverse": 4, "maxSpeed": 11, "boostSpeed": 16}	{"seat": [0, 0.32, -0.2], "wheels": [[-0.72, 0.85], [0.72, 0.85], [-0.72, -0.85], [0.72, -0.85]], "wheelRadius": 0.28, "collisionSize": {"widthM": 1.5, "lengthM": 2.6}}	{"bounds": {"widthM": {"max": 2.8, "min": 1.0}, "heightM": {"max": 2.8, "min": 0.6}, "lengthM": {"max": 6.5, "min": 2.0}}, "budget": {"maxMeshCount": 64, "maxNodeCount": 256, "maxPolygonCount": 80000, "maxTextureCount": 8, "maxFileSizeBytes": 20971520, "maxMaterialCount": 16, "maxAnimationCount": 0, "maxTextureDimensionPx": 2048}, "geometry": {"unit": "m", "upAxis": "Y", "frontAxis": "+Z", "floorToleranceM": 0.02, "originToleranceM": 0.05}}	ACTIVE	2026-11-18 11:16:04.500823+09
\.


--
-- Data for Name: vehicle_trades; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_trades (id, listing_id, vehicle_asset_id, buyer_player_id, seller_player_id, listing_version, price, seller_earnings, platform_fee, fee_bps, business_operation_id, created_at, purchased_vehicle_asset_id) FROM stdin;
\.


--
-- Data for Name: vehicle_wear_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_wear_events (player_id, race_key, owned_asset_id, created_at) FROM stdin;
\.


--
-- Data for Name: vehicle_worker_capabilities; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.vehicle_worker_capabilities (worker_id, protocol_version, worker_version, ready_modes, last_seen_at) FROM stdin;
\.


--
-- Data for Name: worker_heartbeats; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.worker_heartbeats (worker_id, first_seen_at, last_seen_at, last_action, current_job_id) FROM stdin;
\.


--
-- Data for Name: world_spot_reservations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.world_spot_reservations (spot_id, player_id, activity, lease_until, correlation_id, created_at) FROM stdin;
\.


--
-- Data for Name: worlds; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.worlds (id, content_version_id, code, name, status, created_at) FROM stdin;
fe61c187-e31d-4854-afc1-e7a81a78bd44	d66185e1-517f-4909-a47b-58601794e4bd	seoul-island	동글서울	ACTIVE	2026-11-18 11:16:04.500823+09
\.


--
-- Name: agent_action_runs_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_action_runs_id_seq', 1, false);


--
-- Name: agent_ai_calls_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_ai_calls_id_seq', 1, false);


--
-- Name: agent_chat_feedback_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_chat_feedback_id_seq', 1, false);


--
-- Name: agent_decision_explanations_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_decision_explanations_id_seq', 1, false);


--
-- Name: agent_decisions_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_decisions_id_seq', 1, false);


--
-- Name: agent_eval_snapshots_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_eval_snapshots_id_seq', 1, false);


--
-- Name: agent_game_skill_history_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_game_skill_history_id_seq', 1, false);


--
-- Name: agent_goal_failures_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_goal_failures_id_seq', 1, false);


--
-- Name: agent_heartbeats_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_heartbeats_id_seq', 1, false);


--
-- Name: agent_interactions_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_interactions_id_seq', 1, false);


--
-- Name: agent_journal_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_journal_id_seq', 1, false);


--
-- Name: agent_memories_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_memories_id_seq', 1, false);


--
-- Name: agent_population_runs_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_population_runs_id_seq', 1, false);


--
-- Name: agent_story_events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_story_events_id_seq', 1, false);


--
-- Name: agent_utterance_usage_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.agent_utterance_usage_id_seq', 1, false);


--
-- Name: boat_aquarium_events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.boat_aquarium_events_id_seq', 1, false);


--
-- Name: casino_blackjack_members_join_order_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.casino_blackjack_members_join_order_seq', 1, false);


--
-- Name: casino_roulette_members_join_order_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.casino_roulette_members_join_order_seq', 1, false);


--
-- Name: direct_messages_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.direct_messages_id_seq', 1, false);


--
-- Name: fishing_pace_events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.fishing_pace_events_id_seq', 1, false);


--
-- Name: game_notices_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.game_notices_id_seq', 1, false);


--
-- Name: game_record_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.game_record_id_seq', 1, false);


--
-- Name: home_guestbook_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.home_guestbook_id_seq', 1, false);


--
-- Name: island_chat_history_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.island_chat_history_seq_seq', 1, false);


--
-- Name: npc_journal_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.npc_journal_id_seq', 1, false);


--
-- Name: place_visits_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.place_visits_id_seq', 1, false);


--
-- Name: player_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.player_id_seq', 1, false);


--
-- Name: player_item_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.player_item_id_seq', 1, false);


--
-- Name: player_mail_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.player_mail_id_seq', 1, false);


--
-- Name: player_property_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.player_property_id_seq', 1, false);


--
-- Name: position_samples_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.position_samples_id_seq', 1, false);


--
-- Name: property_price_history_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.property_price_history_id_seq', 61, true);


--
-- Name: account_withdrawals account_withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_withdrawals
    ADD CONSTRAINT account_withdrawals_pkey PRIMARY KEY (account_id);


--
-- Name: account_withdrawals account_withdrawals_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_withdrawals
    ADD CONSTRAINT account_withdrawals_player_id_key UNIQUE (player_id);


--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);


--
-- Name: activity_spots activity_spots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activity_spots
    ADD CONSTRAINT activity_spots_pkey PRIMARY KEY (id);


--
-- Name: admin_actions admin_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_actions
    ADD CONSTRAINT admin_actions_pkey PRIMARY KEY (id);


--
-- Name: admin_preferences admin_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_preferences
    ADD CONSTRAINT admin_preferences_pkey PRIMARY KEY (admin_player_id);


--
-- Name: agent_action_runs agent_action_runs_action_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_action_runs
    ADD CONSTRAINT agent_action_runs_action_key_key UNIQUE (action_key);


--
-- Name: agent_action_runs agent_action_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_action_runs
    ADD CONSTRAINT agent_action_runs_pkey PRIMARY KEY (id);


--
-- Name: agent_ai_calls agent_ai_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_calls
    ADD CONSTRAINT agent_ai_calls_pkey PRIMARY KEY (id);


--
-- Name: agent_ai_prod_runs agent_ai_prod_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_prod_runs
    ADD CONSTRAINT agent_ai_prod_runs_pkey PRIMARY KEY (run_id);


--
-- Name: agent_cards agent_cards_nickname_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cards
    ADD CONSTRAINT agent_cards_nickname_key UNIQUE (nickname);


--
-- Name: agent_cards agent_cards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cards
    ADD CONSTRAINT agent_cards_pkey PRIMARY KEY (login_id);


--
-- Name: agent_chat_claims agent_chat_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_claims
    ADD CONSTRAINT agent_chat_claims_pkey PRIMARY KEY (message_key);


--
-- Name: agent_chat_feedback agent_chat_feedback_agent_player_id_text_created_by_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_feedback
    ADD CONSTRAINT agent_chat_feedback_agent_player_id_text_created_by_key UNIQUE (agent_player_id, text, created_by);


--
-- Name: agent_chat_feedback agent_chat_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_feedback
    ADD CONSTRAINT agent_chat_feedback_pkey PRIMARY KEY (id);


--
-- Name: agent_chat_style_profile agent_chat_style_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_style_profile
    ADD CONSTRAINT agent_chat_style_profile_pkey PRIMARY KEY (scope);


--
-- Name: agent_conversation_state agent_conversation_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_conversation_state
    ADD CONSTRAINT agent_conversation_state_pkey PRIMARY KEY (agent_player_id, counterpart_player_id);


--
-- Name: agent_decision_explanations agent_decision_explanations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decision_explanations
    ADD CONSTRAINT agent_decision_explanations_pkey PRIMARY KEY (id);


--
-- Name: agent_decisions agent_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decisions
    ADD CONSTRAINT agent_decisions_pkey PRIMARY KEY (id);


--
-- Name: agent_driving_skills agent_driving_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_driving_skills
    ADD CONSTRAINT agent_driving_skills_pkey PRIMARY KEY (player_id);


--
-- Name: agent_duty_acks agent_duty_acks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_duty_acks
    ADD CONSTRAINT agent_duty_acks_pkey PRIMARY KEY (player_id);


--
-- Name: agent_eval_snapshots agent_eval_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_eval_snapshots
    ADD CONSTRAINT agent_eval_snapshots_pkey PRIMARY KEY (id);


--
-- Name: agent_events agent_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_pkey PRIMARY KEY (event_id);


--
-- Name: agent_game_skill_history agent_game_skill_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_game_skill_history
    ADD CONSTRAINT agent_game_skill_history_pkey PRIMARY KEY (id);


--
-- Name: agent_game_skill agent_game_skill_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_game_skill
    ADD CONSTRAINT agent_game_skill_pkey PRIMARY KEY (player_id, game);


--
-- Name: agent_goal_failures agent_goal_failures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goal_failures
    ADD CONSTRAINT agent_goal_failures_pkey PRIMARY KEY (id);


--
-- Name: agent_goals agent_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goals
    ADD CONSTRAINT agent_goals_pkey PRIMARY KEY (id);


--
-- Name: agent_heartbeats agent_heartbeats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_heartbeats
    ADD CONSTRAINT agent_heartbeats_pkey PRIMARY KEY (id);


--
-- Name: agent_home_demolition_items agent_home_demolition_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_items
    ADD CONSTRAINT agent_home_demolition_items_pkey PRIMARY KEY (run_id, property_asset_id);


--
-- Name: agent_home_demolition_runs agent_home_demolition_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_runs
    ADD CONSTRAINT agent_home_demolition_runs_pkey PRIMARY KEY (id);


--
-- Name: agent_interactions agent_interactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_interactions
    ADD CONSTRAINT agent_interactions_pkey PRIMARY KEY (id);


--
-- Name: agent_journal agent_journal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_journal
    ADD CONSTRAINT agent_journal_pkey PRIMARY KEY (id);


--
-- Name: agent_learned_params agent_learned_params_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_learned_params
    ADD CONSTRAINT agent_learned_params_pkey PRIMARY KEY (player_id, param_key);


--
-- Name: agent_leases agent_leases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_leases
    ADD CONSTRAINT agent_leases_pkey PRIMARY KEY (player_id);


--
-- Name: agent_memories agent_memories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_pkey PRIMARY KEY (id);


--
-- Name: agent_population_patterns agent_population_patterns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_population_patterns
    ADD CONSTRAINT agent_population_patterns_pkey PRIMARY KEY (week_start);


--
-- Name: agent_population_runs agent_population_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_population_runs
    ADD CONSTRAINT agent_population_runs_pkey PRIMARY KEY (id);


--
-- Name: agent_runtime_controls agent_runtime_controls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_runtime_controls
    ADD CONSTRAINT agent_runtime_controls_pkey PRIMARY KEY (player_id);


--
-- Name: agent_runtime_state agent_runtime_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_runtime_state
    ADD CONSTRAINT agent_runtime_state_pkey PRIMARY KEY (player_id);


--
-- Name: agent_showroom_purchases agent_showroom_purchases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_showroom_purchases
    ADD CONSTRAINT agent_showroom_purchases_pkey PRIMARY KEY (player_id, model_code);


--
-- Name: agent_social_plan_members agent_social_plan_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plan_members
    ADD CONSTRAINT agent_social_plan_members_pkey PRIMARY KEY (plan_id, player_id);


--
-- Name: agent_social_plans agent_social_plans_correlation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plans
    ADD CONSTRAINT agent_social_plans_correlation_id_key UNIQUE (correlation_id);


--
-- Name: agent_social_plans agent_social_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plans
    ADD CONSTRAINT agent_social_plans_pkey PRIMARY KEY (id);


--
-- Name: agent_spot_queue agent_spot_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_spot_queue
    ADD CONSTRAINT agent_spot_queue_pkey PRIMARY KEY (place, activity, player_id);


--
-- Name: agent_story_events agent_story_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_events
    ADD CONSTRAINT agent_story_events_pkey PRIMARY KEY (id);


--
-- Name: agent_story_execution agent_story_execution_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_execution
    ADD CONSTRAINT agent_story_execution_pkey PRIMARY KEY (player_id);


--
-- Name: agent_utterance_generation_batches agent_utterance_generation_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_generation_batches
    ADD CONSTRAINT agent_utterance_generation_batches_pkey PRIMARY KEY (id);


--
-- Name: agent_utterance_templates agent_utterance_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_templates
    ADD CONSTRAINT agent_utterance_templates_pkey PRIMARY KEY (id);


--
-- Name: agent_utterance_templates agent_utterance_templates_text_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_templates
    ADD CONSTRAINT agent_utterance_templates_text_hash_key UNIQUE (text_hash);


--
-- Name: agent_utterance_usage agent_utterance_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_usage
    ADD CONSTRAINT agent_utterance_usage_pkey PRIMARY KEY (id);


--
-- Name: agent_workforce agent_workforce_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_workforce
    ADD CONSTRAINT agent_workforce_pkey PRIMARY KEY (id);


--
-- Name: analytics_events analytics_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_pkey PRIMARY KEY (event_id);


--
-- Name: announcements announcements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);


--
-- Name: asset_files asset_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_files
    ADD CONSTRAINT asset_files_pkey PRIMARY KEY (id);


--
-- Name: asset_licenses asset_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_licenses
    ADD CONSTRAINT asset_licenses_pkey PRIMARY KEY (id);


--
-- Name: asset_licenses asset_licenses_player_id_design_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_licenses
    ADD CONSTRAINT asset_licenses_player_id_design_version_id_key UNIQUE (player_id, design_version_id);


--
-- Name: asset_licenses asset_licenses_trade_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_licenses
    ADD CONSTRAINT asset_licenses_trade_id_key UNIQUE (trade_id);


--
-- Name: asset_style_profiles asset_style_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_style_profiles
    ADD CONSTRAINT asset_style_profiles_pkey PRIMARY KEY (id);


--
-- Name: asset_transfers asset_transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_transfers
    ADD CONSTRAINT asset_transfers_pkey PRIMARY KEY (id);


--
-- Name: attendance_claims attendance_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_claims
    ADD CONSTRAINT attendance_claims_pkey PRIMARY KEY (player_id, claim_date);


--
-- Name: auth_identities auth_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT auth_identities_pkey PRIMARY KEY (id);


--
-- Name: battle_artworks battle_artworks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_artworks
    ADD CONSTRAINT battle_artworks_pkey PRIMARY KEY (player_id, category_id);


--
-- Name: battle_matches battle_matches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_matches
    ADD CONSTRAINT battle_matches_pkey PRIMARY KEY (id);


--
-- Name: battle_practice_results battle_practice_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_practice_results
    ADD CONSTRAINT battle_practice_results_pkey PRIMARY KEY (match_id, player_id);


--
-- Name: battle_results battle_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_results
    ADD CONSTRAINT battle_results_pkey PRIMARY KEY (match_id, player_id);


--
-- Name: boat_aquarium_events boat_aquarium_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boat_aquarium_events
    ADD CONSTRAINT boat_aquarium_events_pkey PRIMARY KEY (id);


--
-- Name: business_missions business_missions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_missions
    ADD CONSTRAINT business_missions_pkey PRIMARY KEY (business_id, week_start, code);


--
-- Name: business_operations business_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_operations
    ADD CONSTRAINT business_operations_pkey PRIMARY KEY (id);


--
-- Name: business_profiles business_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_profiles
    ADD CONSTRAINT business_profiles_pkey PRIMARY KEY (id);


--
-- Name: business_reputation_events business_reputation_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_reputation_events
    ADD CONSTRAINT business_reputation_events_pkey PRIMARY KEY (id);


--
-- Name: business_settlements business_settlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_settlements
    ADD CONSTRAINT business_settlements_pkey PRIMARY KEY (id);


--
-- Name: business_stock business_stock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_stock
    ADD CONSTRAINT business_stock_pkey PRIMARY KEY (id);


--
-- Name: campaign_recipients campaign_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_recipients
    ADD CONSTRAINT campaign_recipients_pkey PRIMARY KEY (campaign_id, player_id);


--
-- Name: casino_blackjack_members casino_blackjack_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_members
    ADD CONSTRAINT casino_blackjack_members_pkey PRIMARY KEY (room_id, player_id);


--
-- Name: casino_blackjack_members casino_blackjack_members_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_members
    ADD CONSTRAINT casino_blackjack_members_player_id_key UNIQUE (player_id);


--
-- Name: casino_blackjack_members casino_blackjack_members_room_id_seat_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_members
    ADD CONSTRAINT casino_blackjack_members_room_id_seat_no_key UNIQUE (room_id, seat_no);


--
-- Name: casino_blackjack_rooms casino_blackjack_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_rooms
    ADD CONSTRAINT casino_blackjack_rooms_pkey PRIMARY KEY (id);


--
-- Name: casino_blackjack_round_bots casino_blackjack_round_bots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_bots
    ADD CONSTRAINT casino_blackjack_round_bots_pkey PRIMARY KEY (round_id, seat_no);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_bet_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_bet_operation_id_key UNIQUE (bet_operation_id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_pkey PRIMARY KEY (round_id, player_id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_settlement_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_settlement_operation_id_key UNIQUE (settlement_operation_id);


--
-- Name: casino_blackjack_rounds casino_blackjack_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_rounds
    ADD CONSTRAINT casino_blackjack_rounds_pkey PRIMARY KEY (id);


--
-- Name: casino_blackjack_rounds casino_blackjack_rounds_room_id_round_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_rounds
    ADD CONSTRAINT casino_blackjack_rounds_room_id_round_no_key UNIQUE (room_id, round_no);


--
-- Name: casino_chip_spins casino_chip_spins_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_chip_spins
    ADD CONSTRAINT casino_chip_spins_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: casino_chip_spins casino_chip_spins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_chip_spins
    ADD CONSTRAINT casino_chip_spins_pkey PRIMARY KEY (id);


--
-- Name: casino_escrows casino_escrows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_escrows
    ADD CONSTRAINT casino_escrows_pkey PRIMARY KEY (id);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_pkey PRIMARY KEY (id);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_player_id_grant_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_player_id_grant_date_key UNIQUE (player_id, grant_date);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_round_id_reason_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_round_id_reason_key UNIQUE (round_id, reason);


--
-- Name: casino_lounge_rounds casino_lounge_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_rounds
    ADD CONSTRAINT casino_lounge_rounds_pkey PRIMARY KEY (id);


--
-- Name: casino_lounge_wallets casino_lounge_wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_wallets
    ADD CONSTRAINT casino_lounge_wallets_pkey PRIMARY KEY (player_id);


--
-- Name: casino_roulette_members casino_roulette_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT casino_roulette_members_pkey PRIMARY KEY (room_id, player_id);


--
-- Name: casino_roulette_presence casino_roulette_presence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_presence
    ADD CONSTRAINT casino_roulette_presence_pkey PRIMARY KEY (player_id);


--
-- Name: casino_roulette_presence casino_roulette_presence_seat_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_presence
    ADD CONSTRAINT casino_roulette_presence_seat_no_key UNIQUE (seat_no);


--
-- Name: casino_roulette_rooms casino_roulette_rooms_machine_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_rooms
    ADD CONSTRAINT casino_roulette_rooms_machine_code_key UNIQUE (machine_code);


--
-- Name: casino_roulette_rooms casino_roulette_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_rooms
    ADD CONSTRAINT casino_roulette_rooms_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_bet_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_bet_operation_id_key UNIQUE (bet_operation_id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_settlement_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_settlement_operation_id_key UNIQUE (settlement_operation_id);


--
-- Name: casino_roulette_rounds casino_roulette_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_rounds
    ADD CONSTRAINT casino_roulette_rounds_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_warnings casino_roulette_warnings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_warnings
    ADD CONSTRAINT casino_roulette_warnings_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_wheel_bets casino_roulette_wheel_bets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_bets
    ADD CONSTRAINT casino_roulette_wheel_bets_pkey PRIMARY KEY (round_id, player_id);


--
-- Name: casino_roulette_wheel casino_roulette_wheel_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel
    ADD CONSTRAINT casino_roulette_wheel_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_wheel_rounds casino_roulette_wheel_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_rounds
    ADD CONSTRAINT casino_roulette_wheel_rounds_pkey PRIMARY KEY (id);


--
-- Name: casino_roulette_wheel_rounds casino_roulette_wheel_rounds_round_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_rounds
    ADD CONSTRAINT casino_roulette_wheel_rounds_round_no_key UNIQUE (round_no);


--
-- Name: casino_spins casino_spins_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_spins
    ADD CONSTRAINT casino_spins_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: casino_spins casino_spins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_spins
    ADD CONSTRAINT casino_spins_pkey PRIMARY KEY (id);


--
-- Name: casino_wallet_migrations casino_wallet_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_wallet_migrations
    ADD CONSTRAINT casino_wallet_migrations_pkey PRIMARY KEY (player_id);


--
-- Name: coin_transactions coin_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coin_transactions
    ADD CONSTRAINT coin_transactions_pkey PRIMARY KEY (id);


--
-- Name: collectible_spawns collectible_spawns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collectible_spawns
    ADD CONSTRAINT collectible_spawns_pkey PRIMARY KEY (id);


--
-- Name: collectible_spawns collectible_spawns_spawn_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collectible_spawns
    ADD CONSTRAINT collectible_spawns_spawn_code_key UNIQUE (spawn_code);


--
-- Name: content_passport_items content_passport_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_passport_items
    ADD CONSTRAINT content_passport_items_pkey PRIMARY KEY (code);


--
-- Name: content_reports content_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_reports
    ADD CONSTRAINT content_reports_pkey PRIMARY KEY (id);


--
-- Name: content_taste_uses content_taste_uses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_taste_uses
    ADD CONSTRAINT content_taste_uses_pkey PRIMARY KEY (player_id, content_key, taste_day);


--
-- Name: content_versions content_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_versions
    ADD CONSTRAINT content_versions_pkey PRIMARY KEY (id);


--
-- Name: coop_session_results coop_session_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_session_results
    ADD CONSTRAINT coop_session_results_pkey PRIMARY KEY (session_id, player_id);


--
-- Name: customization_decal_files customization_decal_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT customization_decal_files_pkey PRIMARY KEY (file_id);


--
-- Name: customization_stock customization_stock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_stock
    ADD CONSTRAINT customization_stock_pkey PRIMARY KEY (player_id, item_code);


--
-- Name: daily_metrics daily_metrics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_metrics
    ADD CONSTRAINT daily_metrics_pkey PRIMARY KEY (day);


--
-- Name: daily_quest_bonus_claims daily_quest_bonus_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_quest_bonus_claims
    ADD CONSTRAINT daily_quest_bonus_claims_pkey PRIMARY KEY (id);


--
-- Name: daily_quest_bonus_claims daily_quest_bonus_claims_player_id_period_start_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_quest_bonus_claims
    ADD CONSTRAINT daily_quest_bonus_claims_player_id_period_start_key UNIQUE (player_id, period_start);


--
-- Name: design_applications design_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_applications
    ADD CONSTRAINT design_applications_pkey PRIMARY KEY (target_id);


--
-- Name: design_licenses design_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_pkey PRIMARY KEY (id);


--
-- Name: design_listings design_listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_listings
    ADD CONSTRAINT design_listings_pkey PRIMARY KEY (id);


--
-- Name: design_moderations design_moderations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_moderations
    ADD CONSTRAINT design_moderations_pkey PRIMARY KEY (id);


--
-- Name: design_targets design_targets_id_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_targets
    ADD CONSTRAINT design_targets_id_player_id_key UNIQUE (id, player_id);


--
-- Name: design_targets design_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_targets
    ADD CONSTRAINT design_targets_pkey PRIMARY KEY (id);


--
-- Name: design_templates design_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_templates
    ADD CONSTRAINT design_templates_pkey PRIMARY KEY (id);


--
-- Name: design_versions design_versions_design_id_version_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_versions
    ADD CONSTRAINT design_versions_design_id_version_no_key UNIQUE (design_id, version_no);


--
-- Name: design_versions design_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_versions
    ADD CONSTRAINT design_versions_pkey PRIMARY KEY (id);


--
-- Name: designs designs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.designs
    ADD CONSTRAINT designs_pkey PRIMARY KEY (id);


--
-- Name: development_xp_accounts development_xp_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_accounts
    ADD CONSTRAINT development_xp_accounts_pkey PRIMARY KEY (player_id);


--
-- Name: development_xp_transactions development_xp_transactions_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: development_xp_transactions development_xp_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_pkey PRIMARY KEY (id);


--
-- Name: development_xp_transactions development_xp_transactions_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_session_id_key UNIQUE (session_id);


--
-- Name: direct_messages direct_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.direct_messages
    ADD CONSTRAINT direct_messages_pkey PRIMARY KEY (id);


--
-- Name: drawn_vehicles drawn_vehicles_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: drawn_vehicles drawn_vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_pkey PRIMARY KEY (id);


--
-- Name: driving_license_tests driving_license_tests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driving_license_tests
    ADD CONSTRAINT driving_license_tests_pkey PRIMARY KEY (id);


--
-- Name: duckboat_room_results duckboat_room_results_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duckboat_room_results
    ADD CONSTRAINT duckboat_room_results_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: duckboat_room_results duckboat_room_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duckboat_room_results
    ADD CONSTRAINT duckboat_room_results_pkey PRIMARY KEY (id);


--
-- Name: economy_anomalies economy_anomalies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.economy_anomalies
    ADD CONSTRAINT economy_anomalies_pkey PRIMARY KEY (id);


--
-- Name: home_placements ex_home_footprint; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placements
    ADD CONSTRAINT ex_home_footprint EXCLUDE USING gist (box(point(x0, z0), point(x1, z1)) WITH &&);


--
-- Name: f1_best_laps f1_best_laps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_best_laps
    ADD CONSTRAINT f1_best_laps_pkey PRIMARY KEY (player_id, lap_key);


--
-- Name: f1_race_entries f1_race_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_entries
    ADD CONSTRAINT f1_race_entries_pkey PRIMARY KEY (race_id, peer_id);


--
-- Name: f1_race_laps f1_race_laps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_laps
    ADD CONSTRAINT f1_race_laps_pkey PRIMARY KEY (id);


--
-- Name: f1_races f1_races_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_races
    ADD CONSTRAINT f1_races_pkey PRIMARY KEY (id);


--
-- Name: f1_seasons f1_seasons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_seasons
    ADD CONSTRAINT f1_seasons_pkey PRIMARY KEY (player_id);


--
-- Name: farm_instances farm_instances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_instances
    ADD CONSTRAINT farm_instances_pkey PRIMARY KEY (owned_asset_id);


--
-- Name: farm_lot_dedupe_refunds farm_lot_dedupe_refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lot_dedupe_refunds
    ADD CONSTRAINT farm_lot_dedupe_refunds_pkey PRIMARY KEY (property_asset_id);


--
-- Name: farm_lots farm_lots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lots
    ADD CONSTRAINT farm_lots_pkey PRIMARY KEY (lot_no);


--
-- Name: farm_plots farm_plots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_plots
    ADD CONSTRAINT farm_plots_pkey PRIMARY KEY (property_asset_id, slot_index);


--
-- Name: feature_switches feature_switches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_switches
    ADD CONSTRAINT feature_switches_pkey PRIMARY KEY (code);


--
-- Name: feedback_screenshots feedback_screenshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_screenshots
    ADD CONSTRAINT feedback_screenshots_pkey PRIMARY KEY (id);


--
-- Name: feedback_screenshots feedback_screenshots_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_screenshots
    ADD CONSTRAINT feedback_screenshots_storage_key_key UNIQUE (storage_key);


--
-- Name: feedback_tickets feedback_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_tickets
    ADD CONSTRAINT feedback_tickets_pkey PRIMARY KEY (id);


--
-- Name: fish_collection fish_collection_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_collection
    ADD CONSTRAINT fish_collection_pkey PRIMARY KEY (player_id, species_code);


--
-- Name: fish_collection_rewards fish_collection_rewards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_collection_rewards
    ADD CONSTRAINT fish_collection_rewards_pkey PRIMARY KEY (player_id, reward_code);


--
-- Name: fish_species fish_species_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_species
    ADD CONSTRAINT fish_species_pkey PRIMARY KEY (code);


--
-- Name: fishing_boat_trips fishing_boat_trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_boat_trips
    ADD CONSTRAINT fishing_boat_trips_pkey PRIMARY KEY (id);


--
-- Name: fishing_flags fishing_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_flags
    ADD CONSTRAINT fishing_flags_pkey PRIMARY KEY (code);


--
-- Name: fishing_grade_mix fishing_grade_mix_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_grade_mix
    ADD CONSTRAINT fishing_grade_mix_pkey PRIMARY KEY (access, grade);


--
-- Name: fishing_pace_events fishing_pace_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_pace_events
    ADD CONSTRAINT fishing_pace_events_pkey PRIMARY KEY (id);


--
-- Name: fishing_pace_state fishing_pace_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_pace_state
    ADD CONSTRAINT fishing_pace_state_pkey PRIMARY KEY (player_id);


--
-- Name: fishing_rod_attempt_receipts fishing_rod_attempt_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_rod_attempt_receipts
    ADD CONSTRAINT fishing_rod_attempt_receipts_pkey PRIMARY KEY (player_id, request_key);


--
-- Name: flower_gifts flower_gifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.flower_gifts
    ADD CONSTRAINT flower_gifts_pkey PRIMARY KEY (id);


--
-- Name: flyway_schema_history flyway_schema_history_pk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.flyway_schema_history
    ADD CONSTRAINT flyway_schema_history_pk PRIMARY KEY (installed_rank);


--
-- Name: friendships friendships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_pkey PRIMARY KEY (id);


--
-- Name: game_notices game_notices_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_notices
    ADD CONSTRAINT game_notices_dedupe_key_key UNIQUE (dedupe_key);


--
-- Name: game_notices game_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_notices
    ADD CONSTRAINT game_notices_pkey PRIMARY KEY (id);


--
-- Name: game_record game_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_record
    ADD CONSTRAINT game_record_pkey PRIMARY KEY (id);


--
-- Name: game_season_results game_season_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_results
    ADD CONSTRAINT game_season_results_pkey PRIMARY KEY (season, game_id, player_id);


--
-- Name: game_season_rewards game_season_rewards_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_rewards
    ADD CONSTRAINT game_season_rewards_id_key UNIQUE (id);


--
-- Name: game_season_rewards game_season_rewards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_rewards
    ADD CONSTRAINT game_season_rewards_pkey PRIMARY KEY (season, game_id, player_id, kind);


--
-- Name: game_seasons game_seasons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_seasons
    ADD CONSTRAINT game_seasons_pkey PRIMARY KEY (id);


--
-- Name: game_xp_grants game_xp_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_xp_grants
    ADD CONSTRAINT game_xp_grants_pkey PRIMARY KEY (id);


--
-- Name: game_xp_grants game_xp_grants_source_type_source_id_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_xp_grants
    ADD CONSTRAINT game_xp_grants_source_type_source_id_player_id_key UNIQUE (source_type, source_id, player_id);


--
-- Name: generated_assets generated_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT generated_assets_pkey PRIMARY KEY (owned_asset_id);


--
-- Name: generated_content_assets generated_content_assets_generation_job_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_generation_job_id_key UNIQUE (generation_job_id);


--
-- Name: generated_content_assets generated_content_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_pkey PRIMARY KEY (id);


--
-- Name: generation_artifacts generation_artifacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_artifacts
    ADD CONSTRAINT generation_artifacts_pkey PRIMARY KEY (id);


--
-- Name: generation_charges generation_charges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_pkey PRIMARY KEY (id);


--
-- Name: generation_job_inputs generation_job_inputs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_job_inputs
    ADD CONSTRAINT generation_job_inputs_pkey PRIMARY KEY (id);


--
-- Name: generation_jobs generation_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_pkey PRIMARY KEY (id);


--
-- Name: generation_profiles generation_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_profiles
    ADD CONSTRAINT generation_profiles_pkey PRIMARY KEY (code);


--
-- Name: home_guestbook home_guestbook_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_guestbook
    ADD CONSTRAINT home_guestbook_pkey PRIMARY KEY (id);


--
-- Name: home_placement_bans home_placement_bans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placement_bans
    ADD CONSTRAINT home_placement_bans_pkey PRIMARY KEY (player_id);


--
-- Name: home_placements home_placements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placements
    ADD CONSTRAINT home_placements_pkey PRIMARY KEY (property_asset_id);


--
-- Name: income_events income_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.income_events
    ADD CONSTRAINT income_events_pkey PRIMARY KEY (id);


--
-- Name: inventory_stacks inventory_stacks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_stacks
    ADD CONSTRAINT inventory_stacks_pkey PRIMARY KEY (player_id, item_definition_id);


--
-- Name: island_chat_history island_chat_history_message_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.island_chat_history
    ADD CONSTRAINT island_chat_history_message_id_key UNIQUE (message_id);


--
-- Name: island_chat_history island_chat_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.island_chat_history
    ADD CONSTRAINT island_chat_history_pkey PRIMARY KEY (seq);


--
-- Name: item_definitions item_definitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_definitions
    ADD CONSTRAINT item_definitions_pkey PRIMARY KEY (id);


--
-- Name: item_transactions item_transactions_business_operation_id_player_id_item_defi_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_transactions
    ADD CONSTRAINT item_transactions_business_operation_id_player_id_item_defi_key UNIQUE (business_operation_id, player_id, item_definition_id, reason_type);


--
-- Name: item_transactions item_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_transactions
    ADD CONSTRAINT item_transactions_pkey PRIMARY KEY (id);


--
-- Name: kart_ghosts kart_ghosts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_ghosts
    ADD CONSTRAINT kart_ghosts_pkey PRIMARY KEY (id);


--
-- Name: kart_race_tickets kart_race_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_race_tickets
    ADD CONSTRAINT kart_race_tickets_pkey PRIMARY KEY (race_id);


--
-- Name: kart_races kart_races_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_races
    ADD CONSTRAINT kart_races_pkey PRIMARY KEY (id);


--
-- Name: kart_room_results kart_room_results_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_room_results
    ADD CONSTRAINT kart_room_results_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: kart_room_results kart_room_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_room_results
    ADD CONSTRAINT kart_room_results_pkey PRIMARY KEY (id);


--
-- Name: learning_sessions learning_sessions_claim_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_claim_operation_id_key UNIQUE (claim_operation_id);


--
-- Name: learning_sessions learning_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_pkey PRIMARY KEY (id);


--
-- Name: learning_sessions learning_sessions_start_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_start_operation_id_key UNIQUE (start_operation_id);


--
-- Name: loans loans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_pkey PRIMARY KEY (id);


--
-- Name: lottery_rounds lottery_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_rounds
    ADD CONSTRAINT lottery_rounds_pkey PRIMARY KEY (id);


--
-- Name: lottery_tickets lottery_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_tickets
    ADD CONSTRAINT lottery_tickets_pkey PRIMARY KEY (id);


--
-- Name: main_story_campaign main_story_campaign_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_campaign
    ADD CONSTRAINT main_story_campaign_pkey PRIMARY KEY (player_id);


--
-- Name: main_story_completion_acknowledgements main_story_completion_acknowledgements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_completion_acknowledgements
    ADD CONSTRAINT main_story_completion_acknowledgements_pkey PRIMARY KEY (player_id, story_version, chapter);


--
-- Name: main_story_finale main_story_finale_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_finale
    ADD CONSTRAINT main_story_finale_pkey PRIMARY KEY (player_id);


--
-- Name: main_story_progress main_story_progress_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_progress
    ADD CONSTRAINT main_story_progress_pkey PRIMARY KEY (player_id);


--
-- Name: main_story_review_modes main_story_review_modes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_review_modes
    ADD CONSTRAINT main_story_review_modes_pkey PRIMARY KEY (player_id);


--
-- Name: main_story_reward_claims main_story_reward_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT main_story_reward_claims_pkey PRIMARY KEY (id);


--
-- Name: main_story_step_completions main_story_step_completions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_step_completions
    ADD CONSTRAINT main_story_step_completions_pkey PRIMARY KEY (id);


--
-- Name: maintenance_windows maintenance_windows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_windows
    ADD CONSTRAINT maintenance_windows_pkey PRIMARY KEY (id);


--
-- Name: market_listings market_listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_listings
    ADD CONSTRAINT market_listings_pkey PRIMARY KEY (id);


--
-- Name: market_trades market_trades_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: market_trades market_trades_buyer_player_id_design_version_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_buyer_player_id_design_version_id_key UNIQUE (buyer_player_id, design_version_id);


--
-- Name: market_trades market_trades_id_design_version_id_buyer_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_id_design_version_id_buyer_player_id_key UNIQUE (id, design_version_id, buyer_player_id);


--
-- Name: market_trades market_trades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_pkey PRIMARY KEY (id);


--
-- Name: minigame_runs minigame_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.minigame_runs
    ADD CONSTRAINT minigame_runs_pkey PRIMARY KEY (id);


--
-- Name: npc_ai_turns npc_ai_turns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_ai_turns
    ADD CONSTRAINT npc_ai_turns_pkey PRIMARY KEY (id);


--
-- Name: npc_bonds npc_bonds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_bonds
    ADD CONSTRAINT npc_bonds_pkey PRIMARY KEY (player_id, npc_code);


--
-- Name: npc_definitions npc_definitions_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_definitions
    ADD CONSTRAINT npc_definitions_code_key UNIQUE (code);


--
-- Name: npc_definitions npc_definitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_definitions
    ADD CONSTRAINT npc_definitions_pkey PRIMARY KEY (id);


--
-- Name: npc_gifts npc_gifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_gifts
    ADD CONSTRAINT npc_gifts_pkey PRIMARY KEY (player_id, npc_code);


--
-- Name: npc_journal npc_journal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_journal
    ADD CONSTRAINT npc_journal_pkey PRIMARY KEY (id);


--
-- Name: npc_known_facts npc_known_facts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_known_facts
    ADD CONSTRAINT npc_known_facts_pkey PRIMARY KEY (player_id, npc_code, fact_id);


--
-- Name: npc_letters npc_letters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_letters
    ADD CONSTRAINT npc_letters_pkey PRIMARY KEY (player_id, code);


--
-- Name: npc_looks npc_looks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_looks
    ADD CONSTRAINT npc_looks_pkey PRIMARY KEY (player_id, npc_code);


--
-- Name: npc_memories npc_memories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_memories
    ADD CONSTRAINT npc_memories_pkey PRIMARY KEY (player_id, npc_code);


--
-- Name: npc_reports npc_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_reports
    ADD CONSTRAINT npc_reports_pkey PRIMARY KEY (id);


--
-- Name: npc_requests npc_requests_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_requests
    ADD CONSTRAINT npc_requests_id_key UNIQUE (id);


--
-- Name: npc_requests npc_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_requests
    ADD CONSTRAINT npc_requests_pkey PRIMARY KEY (player_id, npc_code, island_day);


--
-- Name: npc_shared_stories npc_shared_stories_npc_code_player_id_topic_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_shared_stories
    ADD CONSTRAINT npc_shared_stories_npc_code_player_id_topic_key UNIQUE (npc_code, player_id, topic);


--
-- Name: npc_shared_stories npc_shared_stories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_shared_stories
    ADD CONSTRAINT npc_shared_stories_pkey PRIMARY KEY (id);


--
-- Name: npc_story_profile_recalls npc_story_profile_recalls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_story_profile_recalls
    ADD CONSTRAINT npc_story_profile_recalls_pkey PRIMARY KEY (player_id, npc_code, profile_field);


--
-- Name: npc_voice_settings npc_voice_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_voice_settings
    ADD CONSTRAINT npc_voice_settings_pkey PRIMARY KEY (npc_code);


--
-- Name: outbox_events outbox_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT outbox_events_pkey PRIMARY KEY (id);


--
-- Name: owned_assets owned_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owned_assets
    ADD CONSTRAINT owned_assets_pkey PRIMARY KEY (id);


--
-- Name: photo_analysis_jobs photo_analysis_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_jobs
    ADD CONSTRAINT photo_analysis_jobs_pkey PRIMARY KEY (job_id);


--
-- Name: photo_analysis_results photo_analysis_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_results
    ADD CONSTRAINT photo_analysis_results_pkey PRIMARY KEY (job_id);


--
-- Name: economy_daily_snapshots pk_economy_daily_snapshots; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.economy_daily_snapshots
    ADD CONSTRAINT pk_economy_daily_snapshots PRIMARY KEY (day, metric, dim);


--
-- Name: place_visits place_visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_visits
    ADD CONSTRAINT place_visits_pkey PRIMARY KEY (id);


--
-- Name: placed_assets placed_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placed_assets
    ADD CONSTRAINT placed_assets_pkey PRIMARY KEY (id);


--
-- Name: platform_fee_transactions platform_fee_transactions_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fee_transactions
    ADD CONSTRAINT platform_fee_transactions_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: platform_fee_transactions platform_fee_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fee_transactions
    ADD CONSTRAINT platform_fee_transactions_pkey PRIMARY KEY (id);


--
-- Name: platform_fee_transactions platform_fee_transactions_trade_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fee_transactions
    ADD CONSTRAINT platform_fee_transactions_trade_id_key UNIQUE (trade_id);


--
-- Name: play_sessions play_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.play_sessions
    ADD CONSTRAINT play_sessions_pkey PRIMARY KEY (id);


--
-- Name: player_active_boats player_active_boats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_active_boats
    ADD CONSTRAINT player_active_boats_pkey PRIMARY KEY (player_id);


--
-- Name: player_activity_days player_activity_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_activity_days
    ADD CONSTRAINT player_activity_days_pkey PRIMARY KEY (player_id, activity_day);


--
-- Name: player_attendance player_attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_attendance
    ADD CONSTRAINT player_attendance_pkey PRIMARY KEY (player_id);


--
-- Name: player_boat_selections player_boat_selections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_boat_selections
    ADD CONSTRAINT player_boat_selections_pkey PRIMARY KEY (player_id);


--
-- Name: player_collect_events player_collect_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_collect_events
    ADD CONSTRAINT player_collect_events_pkey PRIMARY KEY (id);


--
-- Name: player_collect_events player_collect_events_player_id_spawn_id_spawn_cycle_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_collect_events
    ADD CONSTRAINT player_collect_events_player_id_spawn_id_spawn_cycle_key_key UNIQUE (player_id, spawn_id, spawn_cycle_key);


--
-- Name: player_creations player_creations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_creations
    ADD CONSTRAINT player_creations_pkey PRIMARY KEY (player_id, kind, slot);


--
-- Name: player_custom_titles player_custom_titles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_custom_titles
    ADD CONSTRAINT player_custom_titles_pkey PRIMARY KEY (player_id);


--
-- Name: player_customization player_customization_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_customization
    ADD CONSTRAINT player_customization_pkey PRIMARY KEY (player_id);


--
-- Name: player_drawn_vehicle_selections player_drawn_vehicle_selections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_drawn_vehicle_selections
    ADD CONSTRAINT player_drawn_vehicle_selections_pkey PRIMARY KEY (player_id);


--
-- Name: player_driving_licenses player_driving_licenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_driving_licenses
    ADD CONSTRAINT player_driving_licenses_pkey PRIMARY KEY (player_id);


--
-- Name: player_fishing_rods player_fishing_rods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_fishing_rods
    ADD CONSTRAINT player_fishing_rods_pkey PRIMARY KEY (player_id);


--
-- Name: player_game_xp player_game_xp_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_game_xp
    ADD CONSTRAINT player_game_xp_pkey PRIMARY KEY (player_id, game_id);


--
-- Name: player_item player_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_item
    ADD CONSTRAINT player_item_pkey PRIMARY KEY (id);


--
-- Name: player_mail player_mail_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_mail
    ADD CONSTRAINT player_mail_pkey PRIMARY KEY (id);


--
-- Name: player_map_exploration_cells player_map_exploration_cells_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_map_exploration_cells
    ADD CONSTRAINT player_map_exploration_cells_pkey PRIMARY KEY (player_id, cell_x, cell_z);


--
-- Name: player_notice_cursors player_notice_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_notice_cursors
    ADD CONSTRAINT player_notice_cursors_pkey PRIMARY KEY (player_id);


--
-- Name: player_notice_reads player_notice_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_notice_reads
    ADD CONSTRAINT player_notice_reads_pkey PRIMARY KEY (player_id, notice_id);


--
-- Name: player_onboarding player_onboarding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_onboarding
    ADD CONSTRAINT player_onboarding_pkey PRIMARY KEY (player_id);


--
-- Name: player_outfits player_outfits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_outfits
    ADD CONSTRAINT player_outfits_pkey PRIMARY KEY (id);


--
-- Name: player_passport_entries player_passport_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_passport_entries
    ADD CONSTRAINT player_passport_entries_pkey PRIMARY KEY (player_id, item_code);


--
-- Name: player player_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player
    ADD CONSTRAINT player_pkey PRIMARY KEY (id);


--
-- Name: player_place_discoveries player_place_discoveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_place_discoveries
    ADD CONSTRAINT player_place_discoveries_pkey PRIMARY KEY (player_id, place_code);


--
-- Name: player_profiles player_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_profiles
    ADD CONSTRAINT player_profiles_pkey PRIMARY KEY (player_id);


--
-- Name: player_property player_property_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_property
    ADD CONSTRAINT player_property_pkey PRIMARY KEY (id);


--
-- Name: player_race_badges player_race_badges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_race_badges
    ADD CONSTRAINT player_race_badges_pkey PRIMARY KEY (player_id, badge_code);


--
-- Name: player_reports player_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_reports
    ADD CONSTRAINT player_reports_pkey PRIMARY KEY (id);


--
-- Name: player_representative_title player_representative_title_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_representative_title
    ADD CONSTRAINT player_representative_title_pkey PRIMARY KEY (player_id);


--
-- Name: player_space_presence player_space_presence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_space_presence
    ADD CONSTRAINT player_space_presence_pkey PRIMARY KEY (player_id);


--
-- Name: player_titles player_titles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_titles
    ADD CONSTRAINT player_titles_pkey PRIMARY KEY (player_id, code);


--
-- Name: player_treasures player_treasures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_treasures
    ADD CONSTRAINT player_treasures_pkey PRIMARY KEY (player_id, treasure_code);


--
-- Name: player_tutorial player_tutorial_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_tutorial
    ADD CONSTRAINT player_tutorial_pkey PRIMARY KEY (player_id);


--
-- Name: player_vehicle_models player_vehicle_models_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_models
    ADD CONSTRAINT player_vehicle_models_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: player_vehicle_models player_vehicle_models_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_models
    ADD CONSTRAINT player_vehicle_models_pkey PRIMARY KEY (player_id, model_code);


--
-- Name: player_vehicle_selections player_vehicle_selections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_selections
    ADD CONSTRAINT player_vehicle_selections_pkey PRIMARY KEY (id);


--
-- Name: players players_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.players
    ADD CONSTRAINT players_pkey PRIMARY KEY (id);


--
-- Name: position_samples position_samples_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_samples
    ADD CONSTRAINT position_samples_pkey PRIMARY KEY (id);


--
-- Name: presence_snapshots presence_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.presence_snapshots
    ADD CONSTRAINT presence_snapshots_pkey PRIMARY KEY (at);


--
-- Name: property_building_templates property_building_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_building_templates
    ADD CONSTRAINT property_building_templates_pkey PRIMARY KEY (code);


--
-- Name: property_class_configs property_class_configs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_class_configs
    ADD CONSTRAINT property_class_configs_pkey PRIMARY KEY (property_class);


--
-- Name: property_farm_retirements property_farm_retirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_farm_retirements
    ADD CONSTRAINT property_farm_retirements_pkey PRIMARY KEY (property_asset_id);


--
-- Name: property_home_retirements property_home_retirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_home_retirements
    ADD CONSTRAINT property_home_retirements_pkey PRIMARY KEY (property_asset_id);


--
-- Name: property_instances property_instances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_instances
    ADD CONSTRAINT property_instances_pkey PRIMARY KEY (owned_asset_id);


--
-- Name: property_parcels property_parcels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_parcels
    ADD CONSTRAINT property_parcels_pkey PRIMARY KEY (id);


--
-- Name: property_price_history property_price_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_price_history
    ADD CONSTRAINT property_price_history_pkey PRIMARY KEY (id);


--
-- Name: property_shop_retirements property_shop_retirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_shop_retirements
    ADD CONSTRAINT property_shop_retirements_pkey PRIMARY KEY (property_asset_id);


--
-- Name: qa_checklist_results qa_checklist_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_checklist_results
    ADD CONSTRAINT qa_checklist_results_pkey PRIMARY KEY (release_tag, item_id);


--
-- Name: qa_todo_reports qa_todo_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_todo_reports
    ADD CONSTRAINT qa_todo_reports_pkey PRIMARY KEY (day);


--
-- Name: quest_checkpoints quest_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_checkpoints
    ADD CONSTRAINT quest_checkpoints_pkey PRIMARY KEY (id);


--
-- Name: quest_checkpoints quest_checkpoints_quest_definition_id_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_checkpoints
    ADD CONSTRAINT quest_checkpoints_quest_definition_id_code_key UNIQUE (quest_definition_id, code);


--
-- Name: quest_checkpoints quest_checkpoints_quest_definition_id_sort_order_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_checkpoints
    ADD CONSTRAINT quest_checkpoints_quest_definition_id_sort_order_key UNIQUE (quest_definition_id, sort_order);


--
-- Name: quest_definitions quest_definitions_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT quest_definitions_code_key UNIQUE (code);


--
-- Name: quest_definitions quest_definitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT quest_definitions_pkey PRIMARY KEY (id);


--
-- Name: quest_run_checkpoints quest_run_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_run_checkpoints
    ADD CONSTRAINT quest_run_checkpoints_pkey PRIMARY KEY (quest_run_id, checkpoint_id);


--
-- Name: quest_runs quest_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_runs
    ADD CONSTRAINT quest_runs_pkey PRIMARY KEY (id);


--
-- Name: quest_runs quest_runs_player_id_quest_definition_id_attempt_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_runs
    ADD CONSTRAINT quest_runs_player_id_quest_definition_id_attempt_no_key UNIQUE (player_id, quest_definition_id, attempt_no);


--
-- Name: race_cup_claims race_cup_claims_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_cup_claims
    ADD CONSTRAINT race_cup_claims_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: race_cup_claims race_cup_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_cup_claims
    ADD CONSTRAINT race_cup_claims_pkey PRIMARY KEY (id);


--
-- Name: race_season_results race_season_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_season_results
    ADD CONSTRAINT race_season_results_pkey PRIMARY KEY (season_id, player_id);


--
-- Name: race_seasons race_seasons_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_seasons
    ADD CONSTRAINT race_seasons_code_key UNIQUE (code);


--
-- Name: race_seasons race_seasons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_seasons
    ADD CONSTRAINT race_seasons_pkey PRIMARY KEY (id);


--
-- Name: racing_agent_results racing_agent_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_results
    ADD CONSTRAINT racing_agent_results_pkey PRIMARY KEY (id);


--
-- Name: racing_agent_turns racing_agent_turns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_turns
    ADD CONSTRAINT racing_agent_turns_pkey PRIMARY KEY (player_id);


--
-- Name: racing_car_builds racing_car_builds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_car_builds
    ADD CONSTRAINT racing_car_builds_pkey PRIMARY KEY (player_id, tier, car_key);


--
-- Name: racing_daily_settlements racing_daily_settlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_daily_settlements
    ADD CONSTRAINT racing_daily_settlements_pkey PRIMARY KEY (day, tier);


--
-- Name: racing_profiles racing_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_profiles
    ADD CONSTRAINT racing_profiles_pkey PRIMARY KEY (player_id);


--
-- Name: racing_race_tickets racing_race_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_race_tickets
    ADD CONSTRAINT racing_race_tickets_pkey PRIMARY KEY (race_id);


--
-- Name: racing_results racing_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_results
    ADD CONSTRAINT racing_results_pkey PRIMARY KEY (id);


--
-- Name: racing_results racing_results_player_id_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_results
    ADD CONSTRAINT racing_results_player_id_idempotency_key_key UNIQUE (player_id, idempotency_key);


--
-- Name: racing_results racing_results_race_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_results
    ADD CONSTRAINT racing_results_race_id_key UNIQUE (race_id);


--
-- Name: racing_reward_vehicles racing_reward_vehicles_owned_asset_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_reward_vehicles
    ADD CONSTRAINT racing_reward_vehicles_owned_asset_id_key UNIQUE (owned_asset_id);


--
-- Name: racing_reward_vehicles racing_reward_vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_reward_vehicles
    ADD CONSTRAINT racing_reward_vehicles_pkey PRIMARY KEY (player_id, reward_code);


--
-- Name: racing_rewards racing_rewards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_rewards
    ADD CONSTRAINT racing_rewards_pkey PRIMARY KEY (player_id, code);


--
-- Name: racing_season_results racing_season_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_season_results
    ADD CONSTRAINT racing_season_results_pkey PRIMARY KEY (season, player_id);


--
-- Name: racing_seasons racing_seasons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_seasons
    ADD CONSTRAINT racing_seasons_pkey PRIMARY KEY (id);


--
-- Name: racing_xp racing_xp_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_xp
    ADD CONSTRAINT racing_xp_pkey PRIMARY KEY (player_id);


--
-- Name: retired_design_custody retired_design_custody_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retired_design_custody
    ADD CONSTRAINT retired_design_custody_pkey PRIMARY KEY (resource_kind, resource_id);


--
-- Name: reward_campaigns reward_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reward_campaigns
    ADD CONSTRAINT reward_campaigns_pkey PRIMARY KEY (id);


--
-- Name: richest_title richest_title_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.richest_title
    ADD CONSTRAINT richest_title_pkey PRIMARY KEY (id);


--
-- Name: road_race_tickets road_race_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_race_tickets
    ADD CONSTRAINT road_race_tickets_pkey PRIMARY KEY (race_id);


--
-- Name: road_races road_races_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_races
    ADD CONSTRAINT road_races_pkey PRIMARY KEY (id);


--
-- Name: sanctions sanctions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_pkey PRIMARY KEY (id);


--
-- Name: sea_fish_catches sea_fish_catches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sea_fish_catches
    ADD CONSTRAINT sea_fish_catches_pkey PRIMARY KEY (id);


--
-- Name: server_design_custodian server_design_custodian_account_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_design_custodian
    ADD CONSTRAINT server_design_custodian_account_id_key UNIQUE (account_id);


--
-- Name: server_design_custodian server_design_custodian_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_design_custodian
    ADD CONSTRAINT server_design_custodian_pkey PRIMARY KEY (singleton);


--
-- Name: server_design_custodian server_design_custodian_player_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_design_custodian
    ADD CONSTRAINT server_design_custodian_player_id_key UNIQUE (player_id);


--
-- Name: shop_items_seen shop_items_seen_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_items_seen
    ADD CONSTRAINT shop_items_seen_pkey PRIMARY KEY (source, code);


--
-- Name: site_contributions site_contributions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_contributions
    ADD CONSTRAINT site_contributions_pkey PRIMARY KEY (session_id);


--
-- Name: site_progress site_progress_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_progress
    ADD CONSTRAINT site_progress_pkey PRIMARY KEY (site_id);


--
-- Name: soccer_match_results soccer_match_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.soccer_match_results
    ADD CONSTRAINT soccer_match_results_pkey PRIMARY KEY (match_id, player_id);


--
-- Name: space_instances space_instances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_instances
    ADD CONSTRAINT space_instances_pkey PRIMARY KEY (id);


--
-- Name: space_invitations space_invitations_code_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_invitations
    ADD CONSTRAINT space_invitations_code_hash_key UNIQUE (code_hash);


--
-- Name: space_invitations space_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_invitations
    ADD CONSTRAINT space_invitations_pkey PRIMARY KEY (id);


--
-- Name: space_visit_grants space_visit_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_visit_grants
    ADD CONSTRAINT space_visit_grants_pkey PRIMARY KEY (space_id, player_id);


--
-- Name: spring_session_attributes spring_session_attributes_pk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spring_session_attributes
    ADD CONSTRAINT spring_session_attributes_pk PRIMARY KEY (session_primary_id, attribute_name);


--
-- Name: spring_session spring_session_pk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spring_session
    ADD CONSTRAINT spring_session_pk PRIMARY KEY (primary_id);


--
-- Name: story_discoverable_places story_discoverable_places_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.story_discoverable_places
    ADD CONSTRAINT story_discoverable_places_pkey PRIMARY KEY (place_code);


--
-- Name: survival_daily_bonus survival_daily_bonus_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_daily_bonus
    ADD CONSTRAINT survival_daily_bonus_pkey PRIMARY KEY (player_id, period_start);


--
-- Name: survival_run_players survival_run_players_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_run_players
    ADD CONSTRAINT survival_run_players_pkey PRIMARY KEY (run_id, player_id);


--
-- Name: survival_runs survival_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_runs
    ADD CONSTRAINT survival_runs_pkey PRIMARY KEY (id);


--
-- Name: ticket_notes ticket_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_notes
    ADD CONSTRAINT ticket_notes_pkey PRIMARY KEY (id);


--
-- Name: upkeep_settlements upkeep_settlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upkeep_settlements
    ADD CONSTRAINT upkeep_settlements_pkey PRIMARY KEY (id);


--
-- Name: uploaded_files uploaded_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploaded_files
    ADD CONSTRAINT uploaded_files_pkey PRIMARY KEY (id);


--
-- Name: accounts uq_account_email; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT uq_account_email UNIQUE (email);


--
-- Name: agent_goals uq_agent_goal_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goals
    ADD CONSTRAINT uq_agent_goal_key UNIQUE (player_id, goal_key);


--
-- Name: agent_story_events uq_agent_story_event; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_events
    ADD CONSTRAINT uq_agent_story_event UNIQUE (player_id, correlation_id, event_type);


--
-- Name: analytics_events uq_analytics_event_client_event; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT uq_analytics_event_client_event UNIQUE (client_event_id);


--
-- Name: analytics_events uq_analytics_event_dedup; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT uq_analytics_event_dedup UNIQUE (dedup_key);


--
-- Name: asset_files uq_asset_file_role; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_files
    ADD CONSTRAINT uq_asset_file_role UNIQUE (asset_id, file_role);


--
-- Name: auth_identities uq_auth_identity_provider_subject; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT uq_auth_identity_provider_subject UNIQUE (provider, provider_subject);


--
-- Name: business_operations uq_business_operation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_operations
    ADD CONSTRAINT uq_business_operation_key UNIQUE (actor_player_id, operation_type, idempotency_key);


--
-- Name: business_settlements uq_business_settlement_week; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_settlements
    ADD CONSTRAINT uq_business_settlement_week UNIQUE (business_id, week_start);


--
-- Name: casino_escrows uq_casino_escrow_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_escrows
    ADD CONSTRAINT uq_casino_escrow_key UNIQUE (idempotency_key);


--
-- Name: casino_roulette_members uq_casino_roulette_member_order; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT uq_casino_roulette_member_order UNIQUE (join_order);


--
-- Name: casino_roulette_members uq_casino_roulette_member_player; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT uq_casino_roulette_member_player UNIQUE (player_id);


--
-- Name: casino_roulette_members uq_casino_roulette_member_seat; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT uq_casino_roulette_member_seat UNIQUE (room_id, seat_no);


--
-- Name: casino_roulette_rounds uq_casino_roulette_round_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_rounds
    ADD CONSTRAINT uq_casino_roulette_round_no UNIQUE (room_id, round_no);


--
-- Name: casino_roulette_round_players uq_casino_roulette_round_player; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT uq_casino_roulette_round_player UNIQUE (round_id, player_id);


--
-- Name: casino_roulette_warnings uq_casino_roulette_warning_round_player; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_warnings
    ADD CONSTRAINT uq_casino_roulette_warning_round_player UNIQUE (round_id, player_id);


--
-- Name: content_versions uq_content_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_versions
    ADD CONSTRAINT uq_content_version UNIQUE (version);


--
-- Name: vehicle_customization_artifacts uq_customization_artifact_file; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_artifacts
    ADD CONSTRAINT uq_customization_artifact_file UNIQUE (file_id);


--
-- Name: customization_decal_files uq_customization_decal_owner; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT uq_customization_decal_owner UNIQUE (file_id, owner_player_id);


--
-- Name: customization_decal_files uq_customization_decal_source; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT uq_customization_decal_source UNIQUE (owner_player_id, source_file_id);


--
-- Name: duckboat_room_results uq_duckboat_room_result; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duckboat_room_results
    ADD CONSTRAINT uq_duckboat_room_result UNIQUE (room_id, player_id);


--
-- Name: economy_anomalies uq_economy_anomaly; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.economy_anomalies
    ADD CONSTRAINT uq_economy_anomaly UNIQUE (day, rule, player_id, dim_key);


--
-- Name: f1_race_results uq_f1_race_results; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_results
    ADD CONSTRAINT uq_f1_race_results UNIQUE (race_id, player_id);


--
-- Name: farm_lots uq_farm_lot_parcel; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lots
    ADD CONSTRAINT uq_farm_lot_parcel UNIQUE (parcel_id);


--
-- Name: game_record uq_game_record; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_record
    ADD CONSTRAINT uq_game_record UNIQUE (player_id, game_id);


--
-- Name: generated_assets uq_generated_asset_artifact; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT uq_generated_asset_artifact UNIQUE (generation_artifact_id);


--
-- Name: generated_assets uq_generated_asset_job; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT uq_generated_asset_job UNIQUE (generation_job_id);


--
-- Name: generation_artifacts uq_generation_artifact_job; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_artifacts
    ADD CONSTRAINT uq_generation_artifact_job UNIQUE (generation_job_id);


--
-- Name: generation_charges uq_generation_charge_debit; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT uq_generation_charge_debit UNIQUE (debit_transaction_id);


--
-- Name: generation_charges uq_generation_charge_refund; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT uq_generation_charge_refund UNIQUE (refund_transaction_id);


--
-- Name: generation_charges uq_generation_charge_seq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT uq_generation_charge_seq UNIQUE (generation_job_id, charge_seq);


--
-- Name: generation_job_inputs uq_generation_job_input_file; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_job_inputs
    ADD CONSTRAINT uq_generation_job_input_file UNIQUE (generation_job_id, uploaded_file_id);


--
-- Name: generation_job_inputs uq_generation_job_input_view; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_job_inputs
    ADD CONSTRAINT uq_generation_job_input_view UNIQUE (generation_job_id, view_role);


--
-- Name: item_definitions uq_item_definition_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_definitions
    ADD CONSTRAINT uq_item_definition_code UNIQUE (code);


--
-- Name: kart_ghosts uq_kart_ghost_race; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_ghosts
    ADD CONSTRAINT uq_kart_ghost_race UNIQUE (player_id, race_id);


--
-- Name: kart_races uq_kart_race_operation; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_races
    ADD CONSTRAINT uq_kart_race_operation UNIQUE (business_operation_id);


--
-- Name: kart_races uq_kart_race_player_race; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_races
    ADD CONSTRAINT uq_kart_race_player_race UNIQUE (player_id, race_id);


--
-- Name: kart_room_results uq_kart_room_result; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_room_results
    ADD CONSTRAINT uq_kart_room_result UNIQUE (room_id, player_id);


--
-- Name: loans uq_loan_operation; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT uq_loan_operation UNIQUE (business_operation_id);


--
-- Name: lottery_rounds uq_lottery_round_draw_at; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_rounds
    ADD CONSTRAINT uq_lottery_round_draw_at UNIQUE (draw_at);


--
-- Name: lottery_rounds uq_lottery_round_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_rounds
    ADD CONSTRAINT uq_lottery_round_no UNIQUE (round_no);


--
-- Name: lottery_tickets uq_lottery_ticket_operation; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_tickets
    ADD CONSTRAINT uq_lottery_ticket_operation UNIQUE (business_operation_id);


--
-- Name: player_mail uq_mail_dedupe; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_mail
    ADD CONSTRAINT uq_mail_dedupe UNIQUE (player_id, dedupe_key);


--
-- Name: main_story_reward_claims uq_main_story_reward; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT uq_main_story_reward UNIQUE (player_id, reward_code);


--
-- Name: main_story_reward_claims uq_main_story_reward_operation; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT uq_main_story_reward_operation UNIQUE (business_operation_id);


--
-- Name: main_story_step_completions uq_main_story_step; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_step_completions
    ADD CONSTRAINT uq_main_story_step UNIQUE (player_id, story_version, step_code);


--
-- Name: players uq_player_account; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.players
    ADD CONSTRAINT uq_player_account UNIQUE (account_id);


--
-- Name: player_item uq_player_item; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_item
    ADD CONSTRAINT uq_player_item UNIQUE (player_id, item_id);


--
-- Name: players uq_player_nickname; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.players
    ADD CONSTRAINT uq_player_nickname UNIQUE (nickname);


--
-- Name: player uq_player_nickname_legacy; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player
    ADD CONSTRAINT uq_player_nickname_legacy UNIQUE (nickname);


--
-- Name: player_property uq_player_property; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_property
    ADD CONSTRAINT uq_player_property UNIQUE (player_id, property_id);


--
-- Name: player_vehicle_selections uq_player_vehicle_selection; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_selections
    ADD CONSTRAINT uq_player_vehicle_selection UNIQUE (player_id, world_id);


--
-- Name: property_parcels uq_property_parcel_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_parcels
    ADD CONSTRAINT uq_property_parcel_code UNIQUE (parcel_code);


--
-- Name: quest_definitions uq_quest_chain_step; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT uq_quest_chain_step UNIQUE (chain_code, chain_step);


--
-- Name: race_cup_claims uq_race_cup_claim; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_cup_claims
    ADD CONSTRAINT uq_race_cup_claim UNIQUE (cup_key, player_id);


--
-- Name: racing_agent_results uq_racing_agent_results; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_results
    ADD CONSTRAINT uq_racing_agent_results UNIQUE (race_id, player_id);


--
-- Name: road_races uq_road_race_operation; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_races
    ADD CONSTRAINT uq_road_race_operation UNIQUE (business_operation_id);


--
-- Name: road_races uq_road_race_player_race; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_races
    ADD CONSTRAINT uq_road_race_player_race UNIQUE (player_id, race_id);


--
-- Name: space_instances uq_space_instance_property; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_instances
    ADD CONSTRAINT uq_space_instance_property UNIQUE (property_asset_id);


--
-- Name: asset_style_profiles uq_style_profile_code_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_style_profiles
    ADD CONSTRAINT uq_style_profile_code_version UNIQUE (code, version);


--
-- Name: upkeep_settlements uq_upkeep_settlement_week; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upkeep_settlements
    ADD CONSTRAINT uq_upkeep_settlement_week UNIQUE (player_id, week_start);


--
-- Name: uploaded_files uq_uploaded_file_storage_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploaded_files
    ADD CONSTRAINT uq_uploaded_file_storage_key UNIQUE (storage_key);


--
-- Name: vehicle_customizations uq_vehicle_customization_owner; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT uq_vehicle_customization_owner UNIQUE (id, owner_player_id);


--
-- Name: vehicle_customizations uq_vehicle_customization_vehicle; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT uq_vehicle_customization_vehicle UNIQUE (id, vehicle_asset_id);


--
-- Name: vehicle_templates uq_vehicle_template_code_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_templates
    ADD CONSTRAINT uq_vehicle_template_code_version UNIQUE (code, version);


--
-- Name: worlds uq_world_version_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worlds
    ADD CONSTRAINT uq_world_version_code UNIQUE (content_version_id, code);


--
-- Name: vehicle_body_classes vehicle_body_classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_body_classes
    ADD CONSTRAINT vehicle_body_classes_pkey PRIMARY KEY (code);


--
-- Name: vehicle_customization_artifacts vehicle_customization_artifacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_artifacts
    ADD CONSTRAINT vehicle_customization_artifacts_pkey PRIMARY KEY (customization_id, side);


--
-- Name: vehicle_customization_decals vehicle_customization_decals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_decals
    ADD CONSTRAINT vehicle_customization_decals_pkey PRIMARY KEY (customization_id, decal_file_id);


--
-- Name: vehicle_customization_snapshots vehicle_customization_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_snapshots
    ADD CONSTRAINT vehicle_customization_snapshots_pkey PRIMARY KEY (id);


--
-- Name: vehicle_customizations vehicle_customizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT vehicle_customizations_pkey PRIMARY KEY (id);


--
-- Name: vehicle_durability vehicle_durability_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_durability
    ADD CONSTRAINT vehicle_durability_pkey PRIMARY KEY (owned_asset_id);


--
-- Name: vehicle_grades vehicle_grades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_grades
    ADD CONSTRAINT vehicle_grades_pkey PRIMARY KEY (code);


--
-- Name: vehicle_image_job_results vehicle_image_job_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_job_results
    ADD CONSTRAINT vehicle_image_job_results_pkey PRIMARY KEY (job_id);


--
-- Name: vehicle_image_jobs vehicle_image_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_jobs
    ADD CONSTRAINT vehicle_image_jobs_pkey PRIMARY KEY (id);


--
-- Name: vehicle_input_corrections vehicle_input_corrections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_corrections
    ADD CONSTRAINT vehicle_input_corrections_pkey PRIMARY KEY (id);


--
-- Name: vehicle_input_corrections vehicle_input_corrections_player_id_request_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_corrections
    ADD CONSTRAINT vehicle_input_corrections_player_id_request_key_key UNIQUE (player_id, request_key);


--
-- Name: vehicle_input_workers vehicle_input_workers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_workers
    ADD CONSTRAINT vehicle_input_workers_pkey PRIMARY KEY (worker_id);


--
-- Name: vehicle_instances vehicle_instances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT vehicle_instances_pkey PRIMARY KEY (owned_asset_id);


--
-- Name: vehicle_listings vehicle_listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_listings
    ADD CONSTRAINT vehicle_listings_pkey PRIMARY KEY (id);


--
-- Name: vehicle_models vehicle_models_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_models
    ADD CONSTRAINT vehicle_models_pkey PRIMARY KEY (model_code);


--
-- Name: vehicle_templates vehicle_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_templates
    ADD CONSTRAINT vehicle_templates_pkey PRIMARY KEY (id);


--
-- Name: vehicle_trades vehicle_trades_business_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_business_operation_id_key UNIQUE (business_operation_id);


--
-- Name: vehicle_trades vehicle_trades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_pkey PRIMARY KEY (id);


--
-- Name: vehicle_wear_events vehicle_wear_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_wear_events
    ADD CONSTRAINT vehicle_wear_events_pkey PRIMARY KEY (player_id, race_key);


--
-- Name: vehicle_worker_capabilities vehicle_worker_capabilities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_worker_capabilities
    ADD CONSTRAINT vehicle_worker_capabilities_pkey PRIMARY KEY (worker_id);


--
-- Name: worker_heartbeats worker_heartbeats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worker_heartbeats
    ADD CONSTRAINT worker_heartbeats_pkey PRIMARY KEY (worker_id);


--
-- Name: world_spot_reservations world_spot_reservations_correlation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.world_spot_reservations
    ADD CONSTRAINT world_spot_reservations_correlation_id_key UNIQUE (correlation_id);


--
-- Name: world_spot_reservations world_spot_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.world_spot_reservations
    ADD CONSTRAINT world_spot_reservations_pkey PRIMARY KEY (spot_id);


--
-- Name: worlds worlds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worlds
    ADD CONSTRAINT worlds_pkey PRIMARY KEY (id);


--
-- Name: casino_lounge_history; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX casino_lounge_history ON public.casino_lounge_rounds USING btree (player_id, created_at DESC);


--
-- Name: casino_lounge_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX casino_lounge_one_active ON public.casino_lounge_rounds USING btree (player_id) WHERE ((state)::text = 'PLAYING'::text);


--
-- Name: flyway_schema_history_s_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX flyway_schema_history_s_idx ON public.flyway_schema_history USING btree (success);


--
-- Name: idx_admin_actions_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_actions_admin ON public.admin_actions USING btree (admin_player_id, created_at DESC);


--
-- Name: idx_admin_actions_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_actions_created ON public.admin_actions USING btree (created_at DESC);


--
-- Name: idx_admin_actions_request; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_actions_request ON public.admin_actions USING btree (request_id) WHERE (request_id IS NOT NULL);


--
-- Name: idx_admin_actions_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_actions_target ON public.admin_actions USING btree (target_type, target_id, created_at DESC);


--
-- Name: idx_agent_ai_prod_runs_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_ai_prod_runs_player ON public.agent_ai_prod_runs USING btree (player_id);


--
-- Name: idx_agent_chat_feedback_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_chat_feedback_recent ON public.agent_chat_feedback USING btree (agent_player_id, created_at DESC);


--
-- Name: idx_announcements_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_announcements_recent ON public.announcements USING btree (created_at DESC);


--
-- Name: idx_campaign_recipients_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_recipients_pending ON public.campaign_recipients USING btree (campaign_id) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: idx_collect_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_collect_player_time ON public.player_collect_events USING btree (player_id, collected_at DESC);


--
-- Name: idx_design_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_design_creator ON public.designs USING btree (creator_player_id, created_at DESC, id DESC);


--
-- Name: idx_dm_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_pair ON public.direct_messages USING btree (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), id DESC);


--
-- Name: idx_dm_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_unread ON public.direct_messages USING btree (recipient_id, sender_id) WHERE (read_at IS NULL);


--
-- Name: idx_driving_license_tests_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_driving_license_tests_open ON public.driving_license_tests USING btree (player_id) WHERE ((status)::text = 'OPEN'::text);


--
-- Name: idx_economy_anomalies_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_economy_anomalies_day ON public.economy_anomalies USING btree (day DESC, rule);


--
-- Name: idx_economy_anomalies_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_economy_anomalies_open ON public.economy_anomalies USING btree (day DESC) WHERE (acknowledged_at IS NULL);


--
-- Name: idx_economy_snapshots_metric_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_economy_snapshots_metric_day ON public.economy_daily_snapshots USING btree (metric, day);


--
-- Name: idx_f1_race_laps_peer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_f1_race_laps_peer ON public.f1_race_laps USING btree (race_id, peer_id, source);


--
-- Name: idx_f1_race_laps_verified; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_f1_race_laps_verified ON public.f1_race_laps USING btree (lap_key, lap_time) WHERE (verified AND ((source)::text = 'SELF'::text));


--
-- Name: idx_f1_race_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_f1_race_results_player ON public.f1_race_results USING btree (player_id, created_at DESC);


--
-- Name: idx_f1_races_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_f1_races_created ON public.f1_races USING btree (created_at);


--
-- Name: idx_feedback_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feedback_player_created ON public.feedback_tickets USING btree (player_id, created_at DESC);


--
-- Name: idx_feedback_shots_orphan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feedback_shots_orphan ON public.feedback_screenshots USING btree (created_at) WHERE (attached_at IS NULL);


--
-- Name: idx_feedback_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feedback_status ON public.feedback_tickets USING btree (status, created_at DESC);


--
-- Name: idx_flower_gifts_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_flower_gifts_recipient ON public.flower_gifts USING btree (recipient_id, created_at DESC);


--
-- Name: idx_flower_gifts_sender; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_flower_gifts_sender ON public.flower_gifts USING btree (sender_id, recipient_id, created_at DESC);


--
-- Name: idx_friendship_addressee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_friendship_addressee ON public.friendships USING btree (addressee_id);


--
-- Name: idx_friendship_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_friendship_requester ON public.friendships USING btree (requester_id);


--
-- Name: idx_game_notices_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_notices_recent ON public.game_notices USING btree (created_at DESC);


--
-- Name: idx_game_season_results_rank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_season_results_rank ON public.game_season_results USING btree (season, game_id, rank);


--
-- Name: idx_game_season_rewards_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_season_rewards_pending ON public.game_season_rewards USING btree (season) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: idx_game_xp_grants_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_xp_grants_created ON public.game_xp_grants USING btree (created_at);


--
-- Name: idx_game_xp_grants_player_game; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_xp_grants_player_game ON public.game_xp_grants USING btree (player_id, game_id, created_at DESC);


--
-- Name: idx_guestbook_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guestbook_author ON public.home_guestbook USING btree (author_player_id, property_asset_id, created_at);


--
-- Name: idx_guestbook_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guestbook_owner ON public.home_guestbook USING btree (owner_player_id, id DESC);


--
-- Name: idx_guestbook_unmailed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guestbook_unmailed ON public.home_guestbook USING btree (owner_player_id) WHERE (mailed_at IS NULL);


--
-- Name: idx_item_transactions_story_farm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_item_transactions_story_farm ON public.item_transactions USING btree (player_id, reason_type, item_definition_id, created_at) WHERE ((reason_type)::text = ANY ((ARRAY['FARM_HARVEST'::character varying, 'FARM_CROP_SELL'::character varying])::text[]));


--
-- Name: idx_license_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_license_player ON public.asset_licenses USING btree (player_id, created_at DESC, id DESC);


--
-- Name: idx_listing_cursor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_listing_cursor ON public.market_listings USING btree (created_at DESC, id DESC) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: idx_mail_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_player ON public.player_mail USING btree (player_id, id DESC);


--
-- Name: idx_mail_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_unread ON public.player_mail USING btree (player_id) WHERE (read_at IS NULL);


--
-- Name: idx_minigame_runs_game_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_minigame_runs_game_score ON public.minigame_runs USING btree (game_id, score) WHERE ((status)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'LEGACY'::character varying])::text[]));


--
-- Name: idx_minigame_runs_player_game; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_minigame_runs_player_game ON public.minigame_runs USING btree (player_id, game_id, score);


--
-- Name: idx_minigame_runs_player_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_minigame_runs_player_open ON public.minigame_runs USING btree (player_id) WHERE ((status)::text = 'OPEN'::text);


--
-- Name: idx_minigame_runs_submitted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_minigame_runs_submitted ON public.minigame_runs USING btree (submitted_at) WHERE (submitted_at IS NOT NULL);


--
-- Name: idx_npc_letters_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_npc_letters_open ON public.npc_letters USING btree (player_id) WHERE (done_at IS NULL);


--
-- Name: idx_npc_shared_stories_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_npc_shared_stories_lookup ON public.npc_shared_stories USING btree (npc_code, updated_at DESC) WHERE ((consent)::text = 'ALLOWED'::text);


--
-- Name: idx_outfit_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outfit_player ON public.player_outfits USING btree (player_id, created_at);


--
-- Name: idx_place_visits_entered; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_place_visits_entered ON public.place_visits USING btree (entered_at);


--
-- Name: idx_place_visits_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_place_visits_open ON public.place_visits USING btree (session_id) WHERE (left_at IS NULL);


--
-- Name: idx_play_sessions_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_play_sessions_open ON public.play_sessions USING btree (instance_id) WHERE (ended_at IS NULL);


--
-- Name: idx_play_sessions_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_play_sessions_player ON public.play_sessions USING btree (player_id, started_at DESC) WHERE (player_id IS NOT NULL);


--
-- Name: idx_play_sessions_started; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_play_sessions_started ON public.play_sessions USING btree (started_at);


--
-- Name: idx_player_notice_reads_notice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_player_notice_reads_notice ON public.player_notice_reads USING btree (notice_id);


--
-- Name: idx_player_property_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_player_property_player ON public.player_property USING btree (player_id);


--
-- Name: idx_player_reports_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_player_reports_open ON public.player_reports USING btree (status, created_at DESC);


--
-- Name: idx_player_reports_reporter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_player_reports_reporter ON public.player_reports USING btree (reporter_player_id, created_at DESC);


--
-- Name: idx_player_reports_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_player_reports_target ON public.player_reports USING btree (target_player_id, created_at DESC);


--
-- Name: idx_position_samples_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_position_samples_at ON public.position_samples USING btree (at);


--
-- Name: idx_racing_agent_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_racing_agent_results_player ON public.racing_agent_results USING btree (player_id, created_at DESC);


--
-- Name: idx_racing_agent_results_virtual; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_racing_agent_results_virtual ON public.racing_agent_results USING btree (created_at DESC) WHERE simulated;


--
-- Name: idx_record_game_best; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_record_game_best ON public.game_record USING btree (game_id, best_score);


--
-- Name: idx_reward_campaigns_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reward_campaigns_created ON public.reward_campaigns USING btree (created_at DESC);


--
-- Name: idx_sanctions_live; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sanctions_live ON public.sanctions USING btree (type, player_id) WHERE (revoked_at IS NULL);


--
-- Name: idx_sanctions_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sanctions_player ON public.sanctions USING btree (player_id, created_at DESC);


--
-- Name: idx_site_contribution_site; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_site_contribution_site ON public.site_contributions USING btree (site_id, created_at);


--
-- Name: idx_ticket_notes_ticket; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ticket_notes_ticket ON public.ticket_notes USING btree (ticket_id, created_at);


--
-- Name: idx_trade_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_trade_buyer ON public.market_trades USING btree (buyer_player_id, created_at DESC, id DESC);


--
-- Name: idx_trade_seller; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_trade_seller ON public.market_trades USING btree (seller_player_id, created_at DESC, id DESC);


--
-- Name: idx_vehicle_listing_cursor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_listing_cursor ON public.vehicle_listings USING btree (created_at DESC, id DESC) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: idx_vehicle_listing_seller; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_listing_seller ON public.vehicle_listings USING btree (seller_player_id, created_at DESC, id DESC);


--
-- Name: idx_vehicle_trade_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_trade_asset ON public.vehicle_trades USING btree (vehicle_asset_id, created_at DESC);


--
-- Name: idx_vehicle_trade_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_trade_buyer ON public.vehicle_trades USING btree (buyer_player_id, created_at DESC, id DESC);


--
-- Name: idx_vehicle_trade_seller; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_trade_seller ON public.vehicle_trades USING btree (seller_player_id, created_at DESC, id DESC);


--
-- Name: ix_accounts_type_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_accounts_type_status ON public.accounts USING btree (account_type, status);


--
-- Name: ix_activity_spots_activity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_activity_spots_activity ON public.activity_spots USING btree (activity) WHERE enabled;


--
-- Name: ix_agent_action_runs_decision; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_action_runs_decision ON public.agent_action_runs USING btree (decision_id) WHERE (decision_id IS NOT NULL);


--
-- Name: ix_agent_action_runs_dedupe; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_action_runs_dedupe ON public.agent_action_runs USING btree (player_id, dedupe_key, status) WHERE (dedupe_key IS NOT NULL);


--
-- Name: ix_agent_action_runs_failures; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_action_runs_failures ON public.agent_action_runs USING btree (player_id, failure_class, selected_at DESC) WHERE ((status)::text = 'FAILED'::text);


--
-- Name: ix_agent_action_runs_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_action_runs_player_time ON public.agent_action_runs USING btree (player_id, selected_at DESC);


--
-- Name: ix_agent_ai_calls_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_ai_calls_player_time ON public.agent_ai_calls USING btree (player_id, created_at DESC);


--
-- Name: ix_agent_ai_calls_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_ai_calls_time ON public.agent_ai_calls USING btree (created_at DESC);


--
-- Name: ix_agent_chat_claims_agent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_chat_claims_agent ON public.agent_chat_claims USING btree (agent_player_id, kind, claimed_at DESC);


--
-- Name: ix_agent_chat_claims_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_chat_claims_time ON public.agent_chat_claims USING btree (claimed_at);


--
-- Name: ix_agent_decision_explanations_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_decision_explanations_player ON public.agent_decision_explanations USING btree (player_id, id DESC);


--
-- Name: ix_agent_decision_explanations_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_decision_explanations_time ON public.agent_decision_explanations USING btree (created_at);


--
-- Name: ix_agent_decisions_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_decisions_player_time ON public.agent_decisions USING btree (player_id, created_at DESC);


--
-- Name: ix_agent_decisions_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_decisions_time ON public.agent_decisions USING btree (created_at DESC);


--
-- Name: ix_agent_eval_snapshots_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_eval_snapshots_time ON public.agent_eval_snapshots USING btree (created_at DESC);


--
-- Name: ix_agent_events_correlation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_events_correlation ON public.agent_events USING btree (correlation_id) WHERE (correlation_id IS NOT NULL);


--
-- Name: ix_agent_events_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_events_player_time ON public.agent_events USING btree (player_id, occurred_at DESC);


--
-- Name: ix_agent_game_skill_history_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_game_skill_history_player ON public.agent_game_skill_history USING btree (player_id, game, at DESC);


--
-- Name: ix_agent_goal_failures_goal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_goal_failures_goal ON public.agent_goal_failures USING btree (goal_id, created_at DESC);


--
-- Name: ix_agent_goals_player_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_goals_player_status ON public.agent_goals USING btree (player_id, status, priority DESC);


--
-- Name: ix_agent_heartbeats_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_heartbeats_player_time ON public.agent_heartbeats USING btree (player_id, at DESC);


--
-- Name: ix_agent_interactions_agent_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_interactions_agent_time ON public.agent_interactions USING btree (agent_id, created_at DESC);


--
-- Name: ix_agent_interactions_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_interactions_pair ON public.agent_interactions USING btree (agent_id, other_id, created_at DESC);


--
-- Name: ix_agent_journal_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_journal_player_time ON public.agent_journal USING btree (player_id, created_at DESC);


--
-- Name: ix_agent_leases_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_leases_expires ON public.agent_leases USING btree (expires_at);


--
-- Name: ix_agent_memories_counterpart; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_memories_counterpart ON public.agent_memories USING btree (player_id, counterpart_id) WHERE (counterpart_id IS NOT NULL);


--
-- Name: ix_agent_memories_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_memories_expiry ON public.agent_memories USING btree (expires_at) WHERE (expires_at IS NOT NULL);


--
-- Name: ix_agent_memories_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_memories_player_time ON public.agent_memories USING btree (player_id, created_at DESC);


--
-- Name: ix_agent_population_runs_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_population_runs_at ON public.agent_population_runs USING btree (at DESC);


--
-- Name: ix_agent_social_plan_members_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_social_plan_members_player ON public.agent_social_plan_members USING btree (player_id);


--
-- Name: ix_agent_social_plans_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_social_plans_creator ON public.agent_social_plans USING btree (creator_player_id, created_at DESC);


--
-- Name: ix_agent_spot_queue_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_spot_queue_order ON public.agent_spot_queue USING btree (place, activity, joined_at);


--
-- Name: ix_agent_spot_queue_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_spot_queue_player ON public.agent_spot_queue USING btree (player_id);


--
-- Name: ix_agent_story_events_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_story_events_player_time ON public.agent_story_events USING btree (player_id, created_at DESC);


--
-- Name: ix_agent_utt_pick; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_pick ON public.agent_utterance_templates USING btree (intent, meaning_group, speech_style) WHERE (enabled AND ((review_status)::text = 'approved'::text));


--
-- Name: ix_agent_utt_pick_lang; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_pick_lang ON public.agent_utterance_templates USING btree (language, intent, speech_style) WHERE (enabled AND ((review_status)::text = 'approved'::text));


--
-- Name: ix_agent_utt_review; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_review ON public.agent_utterance_templates USING btree (review_status, created_at DESC);


--
-- Name: ix_agent_utt_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_source ON public.agent_utterance_templates USING btree (source, created_at DESC);


--
-- Name: ix_agent_utt_usage_agent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_usage_agent ON public.agent_utterance_usage USING btree (agent_player_id, used_at DESC);


--
-- Name: ix_agent_utt_usage_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_agent_utt_usage_pair ON public.agent_utterance_usage USING btree (agent_player_id, counterpart_player_id, used_at DESC);


--
-- Name: ix_analytics_events_job; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_analytics_events_job ON public.analytics_events USING btree (job_id) WHERE (job_id IS NOT NULL);


--
-- Name: ix_analytics_events_name_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_analytics_events_name_time ON public.analytics_events USING btree (event_name, occurred_at);


--
-- Name: ix_asset_transfers_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_asset_transfers_asset ON public.asset_transfers USING btree (asset_id, created_at DESC, id DESC);


--
-- Name: ix_asset_transfers_from_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_asset_transfers_from_player ON public.asset_transfers USING btree (from_player_id, created_at DESC) WHERE (from_player_id IS NOT NULL);


--
-- Name: ix_asset_transfers_to_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_asset_transfers_to_player ON public.asset_transfers USING btree (to_player_id, created_at DESC) WHERE (to_player_id IS NOT NULL);


--
-- Name: ix_auth_identities_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_auth_identities_account ON public.auth_identities USING btree (account_id);


--
-- Name: ix_battle_matches_finished_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_battle_matches_finished_at ON public.battle_matches USING btree (finished_at DESC) WHERE (finished_at IS NOT NULL);


--
-- Name: ix_battle_practice_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_battle_practice_results_player ON public.battle_practice_results USING btree (player_id, finished_at);


--
-- Name: ix_battle_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_battle_results_player ON public.battle_results USING btree (player_id, match_id);


--
-- Name: ix_blackjack_member_host; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_blackjack_member_host ON public.casino_blackjack_members USING btree (room_id, join_order);


--
-- Name: ix_blackjack_player_round; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_blackjack_player_round ON public.casino_blackjack_round_players USING btree (player_id, round_id);


--
-- Name: ix_blackjack_round_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_blackjack_round_due ON public.casino_blackjack_rounds USING btree (deadline_at) WHERE ((phase)::text = ANY ((ARRAY['BETTING'::character varying, 'PLAYING'::character varying])::text[]));


--
-- Name: ix_blackjack_round_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_blackjack_round_recent ON public.casino_blackjack_rounds USING btree (room_id, round_no DESC);


--
-- Name: ix_boat_aquarium_events_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_boat_aquarium_events_time ON public.boat_aquarium_events USING btree (created_at DESC);


--
-- Name: ix_business_profiles_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_business_profiles_player ON public.business_profiles USING btree (player_id, registered_at DESC);


--
-- Name: ix_business_reputation_events; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_business_reputation_events ON public.business_reputation_events USING btree (business_id, created_at DESC);


--
-- Name: ix_business_settlements_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_business_settlements_player ON public.business_settlements USING btree (player_id, created_at DESC);


--
-- Name: ix_business_stock_business; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_business_stock_business ON public.business_stock USING btree (business_id, delivered_at);


--
-- Name: ix_casino_chip_spins_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_chip_spins_player_created ON public.casino_chip_spins USING btree (player_id, created_at DESC, id DESC);


--
-- Name: ix_casino_escrows_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_escrows_open ON public.casino_escrows USING btree (instance, created_at) WHERE ((status)::text = 'OPEN'::text);


--
-- Name: ix_casino_escrows_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_escrows_player ON public.casino_escrows USING btree (player_id, created_at DESC);


--
-- Name: ix_casino_roulette_members_host; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_members_host ON public.casino_roulette_members USING btree (room_id, join_order);


--
-- Name: ix_casino_roulette_rooms_lobby; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_rooms_lobby ON public.casino_roulette_rooms USING btree (active, created_at) WHERE (active = true);


--
-- Name: ix_casino_roulette_round_players_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_round_players_player ON public.casino_roulette_round_players USING btree (player_id, round_id);


--
-- Name: ix_casino_roulette_rounds_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_rounds_recent ON public.casino_roulette_rounds USING btree (room_id, round_no DESC);


--
-- Name: ix_casino_roulette_warnings_block; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_warnings_block ON public.casino_roulette_warnings USING btree (player_id, blocked_until DESC) WHERE (blocked_until IS NOT NULL);


--
-- Name: ix_casino_roulette_warnings_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_roulette_warnings_player_time ON public.casino_roulette_warnings USING btree (player_id, warned_at DESC);


--
-- Name: ix_casino_spins_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_casino_spins_player_created ON public.casino_spins USING btree (player_id, created_at DESC);


--
-- Name: ix_coin_transactions_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_coin_transactions_player_created ON public.coin_transactions USING btree (player_id, created_at DESC, id DESC);


--
-- Name: ix_content_assets_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_content_assets_key ON public.generated_content_assets USING btree (profile_code, content_key, created_at DESC);


--
-- Name: ix_content_assets_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_content_assets_status ON public.generated_content_assets USING btree (status, created_at DESC);


--
-- Name: ix_coop_session_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_coop_session_results_player ON public.coop_session_results USING btree (player_id, created_at);


--
-- Name: ix_customization_snapshot_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customization_snapshot_owner ON public.vehicle_customization_snapshots USING btree (owner_player_id, created_at DESC);


--
-- Name: ix_design_license_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_design_license_buyer ON public.design_licenses USING btree (buyer_player_id, created_at DESC);


--
-- Name: ix_design_listing_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_design_listing_active ON public.design_listings USING btree (created_at DESC, id DESC) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: ix_design_listing_design_sha256; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_design_listing_design_sha256 ON public.design_listings USING btree (design_sha256);


--
-- Name: ix_design_version_checksum; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_design_version_checksum ON public.design_versions USING btree (checksum);


--
-- Name: ix_development_xp_transactions_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_development_xp_transactions_player_created ON public.development_xp_transactions USING btree (player_id, created_at DESC);


--
-- Name: ix_drawn_vehicles_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_drawn_vehicles_owner ON public.drawn_vehicles USING btree (owner_player_id, created_at DESC) WHERE (deleted_at IS NULL);


--
-- Name: ix_drawn_vehicles_owner_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_drawn_vehicles_owner_type ON public.drawn_vehicles USING btree (owner_player_id, vehicle_type) WHERE (deleted_at IS NULL);


--
-- Name: ix_duckboat_room_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_duckboat_room_results_player ON public.duckboat_room_results USING btree (player_id, created_at DESC);


--
-- Name: ix_fish_collection_species_best; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fish_collection_species_best ON public.fish_collection USING btree (species_code, best_cm DESC);


--
-- Name: ix_fishing_pace_events_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fishing_pace_events_created ON public.fishing_pace_events USING btree (created_at DESC);


--
-- Name: ix_fishing_pace_events_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fishing_pace_events_player ON public.fishing_pace_events USING btree (player_id, created_at DESC);


--
-- Name: ix_fishing_rod_attempt_receipts_age; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fishing_rod_attempt_receipts_age ON public.fishing_rod_attempt_receipts USING btree (player_id, created_at);


--
-- Name: ix_generation_artifacts_expiring; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_artifacts_expiring ON public.generation_artifacts USING btree (expires_at) WHERE (expires_at IS NOT NULL);


--
-- Name: ix_generation_charges_held_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_charges_held_created ON public.generation_charges USING btree (created_at) WHERE ((status)::text = 'HELD'::text);


--
-- Name: ix_generation_charges_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_charges_player_created ON public.generation_charges USING btree (player_id, created_at DESC, id DESC);


--
-- Name: ix_generation_jobs_lease_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_jobs_lease_expiry ON public.generation_jobs USING btree (lease_expires_at) WHERE ((status)::text = ANY ((ARRAY['PREPROCESSING'::character varying, 'GENERATING'::character varying, 'STYLING'::character varying, 'OPTIMIZING'::character varying, 'VALIDATING'::character varying])::text[]));


--
-- Name: ix_generation_jobs_profile; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_jobs_profile ON public.generation_jobs USING btree (profile_code, created_at DESC);


--
-- Name: ix_generation_jobs_queued; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_jobs_queued ON public.generation_jobs USING btree (created_at, id) WHERE ((status)::text = 'QUEUED'::text);


--
-- Name: ix_generation_jobs_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_jobs_requester ON public.generation_jobs USING btree (requester_player_id, created_at DESC, id DESC);


--
-- Name: ix_generation_jobs_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_generation_jobs_status_created ON public.generation_jobs USING btree (status, created_at DESC);


--
-- Name: ix_income_events_content_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_income_events_content_time ON public.income_events USING btree (content_key, created_at);


--
-- Name: ix_income_events_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_income_events_player_time ON public.income_events USING btree (player_id, created_at DESC);


--
-- Name: ix_island_chat_history_at_seq; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_island_chat_history_at_seq ON public.island_chat_history USING btree (at, seq DESC);


--
-- Name: ix_island_chat_history_public_seq; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_island_chat_history_public_seq ON public.island_chat_history USING btree (seq DESC) WHERE ((place)::text !~~ 'space:%'::text);


--
-- Name: ix_kart_ghosts_board; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kart_ghosts_board ON public.kart_ghosts USING btree (track_id, mode, finish_time, created_at);


--
-- Name: ix_kart_races_best_finish; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kart_races_best_finish ON public.kart_races USING btree (player_id, track_id, mode, finish_time, created_at, race_id) WHERE (NOT dnf);


--
-- Name: ix_kart_races_best_lap; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kart_races_best_lap ON public.kart_races USING btree (player_id, track_id, mode, best_lap_time, created_at, race_id) WHERE ((NOT dnf) AND (best_lap_time IS NOT NULL));


--
-- Name: ix_kart_races_board; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kart_races_board ON public.kart_races USING btree (track_id, mode, finish_time, created_at, race_id) WHERE (NOT dnf);


--
-- Name: ix_kart_room_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kart_room_results_player ON public.kart_room_results USING btree (player_id, created_at DESC);


--
-- Name: ix_learning_sessions_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_sessions_player_created ON public.learning_sessions USING btree (player_id, created_at DESC);


--
-- Name: ix_learning_sessions_reward_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_sessions_reward_period ON public.learning_sessions USING btree (player_id, reward_period_start);


--
-- Name: ix_loans_active_collateral; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_loans_active_collateral ON public.loans USING btree (collateral_asset_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: ix_loans_active_foreclose; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_loans_active_foreclose ON public.loans USING btree (foreclose_at) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: ix_loans_player_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_loans_player_status ON public.loans USING btree (player_id, status, created_at DESC);


--
-- Name: ix_lottery_rounds_open_draw; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lottery_rounds_open_draw ON public.lottery_rounds USING btree (draw_at) WHERE ((status)::text = 'OPEN'::text);


--
-- Name: ix_lottery_tickets_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lottery_tickets_player_created ON public.lottery_tickets USING btree (player_id, created_at DESC);


--
-- Name: ix_lottery_tickets_round_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lottery_tickets_round_player ON public.lottery_tickets USING btree (round_id, player_id);


--
-- Name: ix_lottery_tickets_unclaimed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lottery_tickets_unclaimed ON public.lottery_tickets USING btree (player_id) WHERE ((prize > 0) AND (claimed_at IS NULL));


--
-- Name: ix_main_story_steps_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_main_story_steps_player_time ON public.main_story_step_completions USING btree (player_id, completed_at DESC);


--
-- Name: ix_npc_ai_turns_player_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_ai_turns_player_created ON public.npc_ai_turns USING btree (player_id, created_at DESC);


--
-- Name: ix_npc_journal_npc_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_journal_npc_at ON public.npc_journal USING btree (npc_code, created_at DESC);


--
-- Name: ix_npc_memories_last_talked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_memories_last_talked ON public.npc_memories USING btree (last_talked_at);


--
-- Name: ix_npc_reports_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_reports_open ON public.npc_reports USING btree (created_at DESC) WHERE (handled_at IS NULL);


--
-- Name: ix_npc_reports_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_reports_recent ON public.npc_reports USING btree (created_at DESC);


--
-- Name: ix_npc_requests_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_npc_requests_open ON public.npc_requests USING btree (player_id, kind, goal) WHERE ((state)::text = 'open'::text);


--
-- Name: ix_outbox_events_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_outbox_events_pending ON public.outbox_events USING btree (available_at, id) WHERE ((status)::text = ANY ((ARRAY['PENDING'::character varying, 'PROCESSING'::character varying])::text[]));


--
-- Name: ix_owned_assets_owner_live; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_owned_assets_owner_live ON public.owned_assets USING btree (owner_player_id, asset_type, lifecycle_status) WHERE ((lifecycle_status)::text <> 'BURNED'::text);


--
-- Name: ix_owned_assets_owner_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_owned_assets_owner_type ON public.owned_assets USING btree (owner_player_id, asset_type, created_at DESC, id DESC);


--
-- Name: ix_photo_analysis_jobs_queued; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_photo_analysis_jobs_queued ON public.photo_analysis_jobs USING btree (queued_at, job_id);


--
-- Name: ix_photo_analysis_jobs_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_photo_analysis_jobs_source ON public.photo_analysis_jobs USING btree (source_file_id);


--
-- Name: ix_placed_assets_space; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_placed_assets_space ON public.placed_assets USING btree (space_id, sort_order);


--
-- Name: ix_player_creations_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_player_creations_recent ON public.player_creations USING btree (player_id, kind, updated_at DESC);


--
-- Name: ix_player_map_exploration_cells_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_player_map_exploration_cells_time ON public.player_map_exploration_cells USING btree (player_id, discovered_at DESC);


--
-- Name: ix_player_vehicle_selections_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_player_vehicle_selections_asset ON public.player_vehicle_selections USING btree (vehicle_asset_id);


--
-- Name: ix_property_instances_held; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_property_instances_held ON public.property_instances USING btree (owned_asset_id) WHERE (released_at IS NULL);


--
-- Name: ix_property_price_history_parcel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_property_price_history_parcel ON public.property_price_history USING btree (parcel_id, recorded_at DESC, id DESC);


--
-- Name: ix_quest_runs_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quest_runs_period ON public.quest_runs USING btree (player_id, quest_definition_id, accepted_at);


--
-- Name: ix_retired_design_fingerprint; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_retired_design_fingerprint ON public.retired_design_custody USING btree (design_sha256) WHERE ((resource_kind)::text = 'CUSTOMIZATION'::text);


--
-- Name: ix_road_races_best; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_road_races_best ON public.road_races USING btree (player_id, course_id, finish_time, created_at, race_id) WHERE finished;


--
-- Name: ix_road_races_board; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_road_races_board ON public.road_races USING btree (course_id, finish_time, created_at, race_id) WHERE finished;


--
-- Name: ix_roulette_wheel_bets_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_roulette_wheel_bets_pending ON public.casino_roulette_wheel_bets USING btree (player_id) WHERE (payout IS NULL);


--
-- Name: ix_sea_fish_aquarium; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sea_fish_aquarium ON public.sea_fish_catches USING btree (aquarium_space_id) WHERE ((status)::text = 'AQUARIUM'::text);


--
-- Name: ix_sea_fish_player_cast; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sea_fish_player_cast ON public.sea_fish_catches USING btree (player_id, cast_at DESC);


--
-- Name: ix_sea_fish_player_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sea_fish_player_status ON public.sea_fish_catches USING btree (player_id, status, caught_at DESC);


--
-- Name: ix_sea_fish_record_aquarium; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sea_fish_record_aquarium ON public.sea_fish_catches USING btree (aquarium_space_id) WHERE (((status)::text = 'SOLD'::text) AND (aquarium_space_id IS NOT NULL));


--
-- Name: ix_soccer_match_results_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_soccer_match_results_created ON public.soccer_match_results USING btree (created_at);


--
-- Name: ix_soccer_match_results_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_soccer_match_results_player ON public.soccer_match_results USING btree (player_id, created_at DESC);


--
-- Name: ix_space_invitations_space; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_space_invitations_space ON public.space_invitations USING btree (space_id);


--
-- Name: ix_upkeep_settlements_player_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_upkeep_settlements_player_time ON public.upkeep_settlements USING btree (player_id, created_at DESC);


--
-- Name: ix_uploaded_files_expiring; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_uploaded_files_expiring ON public.uploaded_files USING btree (expires_at) WHERE (expires_at IS NOT NULL);


--
-- Name: ix_uploaded_files_purgeable; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_uploaded_files_purgeable ON public.uploaded_files USING btree (expires_at) WHERE ((expires_at IS NOT NULL) AND (purged_at IS NULL));


--
-- Name: ix_uploaded_files_uploader; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_uploaded_files_uploader ON public.uploaded_files USING btree (uploader_player_id, created_at DESC, id DESC);


--
-- Name: ix_vehicle_customization_decals_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_customization_decals_file ON public.vehicle_customization_decals USING btree (decal_file_id);


--
-- Name: ix_vehicle_customizations_cursor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_customizations_cursor ON public.vehicle_customizations USING btree (vehicle_asset_id, created_at DESC, id DESC);


--
-- Name: ix_vehicle_image_jobs_lease_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_image_jobs_lease_expiry ON public.vehicle_image_jobs USING btree (lease_expires_at) WHERE ((status)::text = ANY ((ARRAY['ANALYZING'::character varying, 'REMOVING_BACKGROUND'::character varying, 'EXTRACTING_STYLE'::character varying, 'GENERATING'::character varying])::text[]));


--
-- Name: ix_vehicle_image_jobs_queued; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_image_jobs_queued ON public.vehicle_image_jobs USING btree (queued_at, id) WHERE ((status)::text = 'QUEUED'::text);


--
-- Name: ix_vehicle_image_jobs_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_image_jobs_requester ON public.vehicle_image_jobs USING btree (requester_player_id, created_at DESC, id DESC);


--
-- Name: ix_vehicle_instances_parked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_vehicle_instances_parked ON public.vehicle_instances USING btree (parked_property_asset_id) WHERE (parked_property_asset_id IS NOT NULL);


--
-- Name: ix_world_spot_reservations_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_world_spot_reservations_player ON public.world_spot_reservations USING btree (player_id);


--
-- Name: kart_race_tickets_player_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kart_race_tickets_player_idx ON public.kart_race_tickets USING btree (player_id) WHERE (used_at IS NULL);


--
-- Name: racing_profiles_board_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_profiles_board_idx ON public.racing_profiles USING btree (season, tier, rp DESC, updated_at);


--
-- Name: racing_race_tickets_player_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_race_tickets_player_idx ON public.racing_race_tickets USING btree (player_id) WHERE (used_at IS NULL);


--
-- Name: racing_results_map_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_results_map_idx ON public.racing_results USING btree (tier, map_id, best_lap_time) WHERE (NOT dnf);


--
-- Name: racing_results_player_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_results_player_created_idx ON public.racing_results USING btree (player_id, created_at);


--
-- Name: racing_results_player_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_results_player_idx ON public.racing_results USING btree (player_id, created_at DESC);


--
-- Name: racing_results_room_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_results_room_idx ON public.racing_results USING btree (room_id) WHERE (room_id IS NOT NULL);


--
-- Name: racing_rewards_one_diamond_title_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX racing_rewards_one_diamond_title_idx ON public.racing_rewards USING btree (player_id) WHERE ((code)::text ~~ 'promo:diamond:title:%'::text);


--
-- Name: racing_rewards_titles_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_rewards_titles_idx ON public.racing_rewards USING btree (expires_at) WHERE ((kind)::text = 'title'::text);


--
-- Name: racing_season_results_board_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX racing_season_results_board_idx ON public.racing_season_results USING btree (season, tier, rank);


--
-- Name: racing_seasons_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX racing_seasons_active_idx ON public.racing_seasons USING btree (status) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: road_race_tickets_player_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX road_race_tickets_player_idx ON public.road_race_tickets USING btree (player_id) WHERE (used_at IS NULL);


--
-- Name: spring_session_ix1; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX spring_session_ix1 ON public.spring_session USING btree (session_id);


--
-- Name: spring_session_ix2; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX spring_session_ix2 ON public.spring_session USING btree (expiry_time);


--
-- Name: spring_session_ix3; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX spring_session_ix3 ON public.spring_session USING btree (principal_name);


--
-- Name: survival_run_players_player; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX survival_run_players_player ON public.survival_run_players USING btree (player_id, run_id);


--
-- Name: survival_runs_leaderboard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX survival_runs_leaderboard ON public.survival_runs USING btree (mode, participants, finished_at, score DESC) WHERE ranked;


--
-- Name: uq_account_password_reset_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_account_password_reset_hash ON public.accounts USING btree (password_reset_hash);


--
-- Name: uq_active_quest_run; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_active_quest_run ON public.quest_runs USING btree (player_id, quest_definition_id) WHERE ((status)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'IN_PROGRESS'::character varying, 'READY_TO_CLAIM'::character varying])::text[]));


--
-- Name: uq_active_version_listing; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_active_version_listing ON public.market_listings USING btree (design_version_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: uq_agent_home_demolition_done; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_agent_home_demolition_done ON public.agent_home_demolition_items USING btree (property_asset_id) WHERE ((status)::text = 'DONE'::text);


--
-- Name: uq_agent_home_demolition_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_agent_home_demolition_open ON public.agent_home_demolition_runs USING btree ((true)) WHERE (finished_at IS NULL);


--
-- Name: uq_agent_open_conversation_interaction; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_agent_open_conversation_interaction ON public.agent_social_plans USING btree (((interaction ->> 'agentId'::text))) WHERE ((interaction IS NOT NULL) AND ((status)::text = ANY ((ARRAY['PROPOSED'::character varying, 'ACCEPTED'::character varying, 'MEETING'::character varying, 'ACTIVE'::character varying])::text[])));


--
-- Name: uq_apartment_building_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_apartment_building_unit ON public.property_parcels USING btree (building_code, unit_label) WHERE (unit_label IS NOT NULL);


--
-- Name: uq_blackjack_active_round; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_blackjack_active_round ON public.casino_blackjack_rounds USING btree (room_id) WHERE ((phase)::text = ANY ((ARRAY['BETTING'::character varying, 'PLAYING'::character varying])::text[]));


--
-- Name: uq_business_profile_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_business_profile_active ON public.business_profiles USING btree (player_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: uq_business_stock_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_business_stock_source ON public.business_stock USING btree (source_id) WHERE (source_id IS NOT NULL);


--
-- Name: uq_casino_roulette_active_round; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_casino_roulette_active_round ON public.casino_roulette_rounds USING btree (room_id) WHERE ((phase)::text = 'BETTING'::text);


--
-- Name: uq_coin_transaction_operation_leg; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_coin_transaction_operation_leg ON public.coin_transactions USING btree (business_operation_id, leg_type, player_id) WHERE (business_operation_id IS NOT NULL);


--
-- Name: uq_content_asset_approved; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_content_asset_approved ON public.generated_content_assets USING btree (profile_code, content_key) WHERE ((status)::text = 'APPROVED'::text);


--
-- Name: uq_content_taste_uses_run; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_content_taste_uses_run ON public.content_taste_uses USING btree (run_id) WHERE (run_id IS NOT NULL);


--
-- Name: uq_customization_snapshot_version; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_customization_snapshot_version ON public.vehicle_customization_snapshots USING btree (customization_id, version) WHERE (customization_id IS NOT NULL);


--
-- Name: uq_design_target_resident_slot; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_design_target_resident_slot ON public.design_targets USING btree (player_id, slot) WHERE ((slot)::text = ANY ((ARRAY['TOP'::character varying, 'BOTTOM'::character varying, 'FACE'::character varying, 'HAIR'::character varying, 'FUR'::character varying, 'HEAD'::character varying, 'FACE_ACC'::character varying, 'BACK'::character varying])::text[]));


--
-- Name: uq_drawn_vehicle_side_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_drawn_vehicle_side_source ON public.drawn_vehicles USING btree (side_source_file_id) WHERE (side_source_file_id IS NOT NULL);


--
-- Name: uq_drawn_vehicle_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_drawn_vehicle_source ON public.drawn_vehicles USING btree (source_file_id) WHERE (source_file_id IS NOT NULL);


--
-- Name: uq_feedback_gitlab_issue; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_feedback_gitlab_issue ON public.feedback_tickets USING btree (gitlab_issue_iid) WHERE (gitlab_issue_iid IS NOT NULL);


--
-- Name: uq_friendship_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_friendship_pair ON public.friendships USING btree (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));


--
-- Name: uq_game_seasons_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_game_seasons_active ON public.game_seasons USING btree (status) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: uq_generation_charge_held; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_generation_charge_held ON public.generation_charges USING btree (generation_job_id) WHERE ((status)::text = 'HELD'::text);


--
-- Name: uq_generation_job_active_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_generation_job_active_requester ON public.generation_jobs USING btree (requester_player_id, job_type) WHERE (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'PREPROCESSING'::character varying, 'GENERATING'::character varying, 'STYLING'::character varying, 'OPTIMIZING'::character varying, 'VALIDATING'::character varying])::text[])) AND ((job_type)::text <> 'IMAGE_TO_FISH'::text));


--
-- Name: uq_learning_sessions_player_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_learning_sessions_player_open ON public.learning_sessions USING btree (player_id) WHERE ((status)::text = ANY ((ARRAY['STARTED'::character varying, 'COMPLETED'::character varying])::text[]));


--
-- Name: uq_maintenance_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_maintenance_open ON public.maintenance_windows USING btree ((true)) WHERE (ended_at IS NULL);


--
-- Name: uq_placed_assets_owned_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_placed_assets_owned_asset ON public.placed_assets USING btree (owned_asset_id) WHERE (owned_asset_id IS NOT NULL);


--
-- Name: uq_property_instance_parcel_held; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_property_instance_parcel_held ON public.property_instances USING btree (parcel_id) WHERE (released_at IS NULL);


--
-- Name: uq_vehicle_copy_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_copy_asset ON public.vehicle_trades USING btree (purchased_vehicle_asset_id) WHERE (purchased_vehicle_asset_id IS NOT NULL);


--
-- Name: uq_vehicle_copy_listing_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_copy_listing_buyer ON public.vehicle_trades USING btree (listing_id, buyer_player_id) WHERE (purchased_vehicle_asset_id IS NOT NULL);


--
-- Name: uq_vehicle_image_job_active_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_image_job_active_requester ON public.vehicle_image_jobs USING btree (requester_player_id) WHERE ((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'ANALYZING'::character varying, 'REMOVING_BACKGROUND'::character varying, 'EXTRACTING_STYLE'::character varying, 'GENERATING'::character varying])::text[]));


--
-- Name: uq_vehicle_instance_procedural_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_instance_procedural_creator ON public.vehicle_instances USING btree (procedural_creator_player_id) WHERE (procedural_creator_player_id IS NOT NULL);


--
-- Name: uq_vehicle_listing_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_listing_active ON public.vehicle_listings USING btree (vehicle_asset_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: uq_vehicle_model_starter; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_vehicle_model_starter ON public.vehicle_models USING btree (starter) WHERE starter;


--
-- Name: ux_agent_decision_explanations_decision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_agent_decision_explanations_decision ON public.agent_decision_explanations USING btree (decision_id) WHERE (decision_id IS NOT NULL);


--
-- Name: ux_agent_memories_event; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_agent_memories_event ON public.agent_memories USING btree (player_id, source_event_id) WHERE (source_event_id IS NOT NULL);


--
-- Name: ux_agent_utt_usage_message; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_agent_utt_usage_message ON public.agent_utterance_usage USING btree (agent_player_id, message_id) WHERE (message_id IS NOT NULL);


--
-- Name: ux_design_license_buyer_snapshot; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_design_license_buyer_snapshot ON public.design_licenses USING btree (snapshot_id, buyer_player_id);


--
-- Name: ux_design_listing_active_snapshot; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_design_listing_active_snapshot ON public.design_listings USING btree (snapshot_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: ux_f1_race_entries_player; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_f1_race_entries_player ON public.f1_race_entries USING btree (race_id, player_id) WHERE (player_id IS NOT NULL);


--
-- Name: ux_fish_species_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_fish_species_name ON public.fish_species USING btree (name);


--
-- Name: ux_fishing_boat_trips_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_fishing_boat_trips_active ON public.fishing_boat_trips USING btree (player_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: ux_race_season_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_race_season_active ON public.race_seasons USING btree (status) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: vehicle_input_corrections_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX vehicle_input_corrections_deadline ON public.vehicle_input_corrections USING btree (deadline) WHERE ((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'RUNNING'::character varying])::text[]));


--
-- Name: vehicle_input_corrections_player_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX vehicle_input_corrections_player_recent ON public.vehicle_input_corrections USING btree (player_id, created_at DESC);


--
-- Name: vehicle_input_corrections_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX vehicle_input_corrections_queue ON public.vehicle_input_corrections USING btree (created_at) WHERE ((status)::text = 'QUEUED'::text);


--
-- Name: property_parcels property_price_recorded; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER property_price_recorded AFTER INSERT OR UPDATE OF base_price ON public.property_parcels FOR EACH ROW EXECUTE FUNCTION public.record_property_price();


--
-- Name: vehicle_image_job_results tr_vehicle_image_job_results_read_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tr_vehicle_image_job_results_read_only BEFORE INSERT OR UPDATE ON public.vehicle_image_job_results FOR EACH ROW EXECUTE FUNCTION public.reject_legacy_photo_analysis_write();


--
-- Name: vehicle_image_jobs tr_vehicle_image_jobs_read_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tr_vehicle_image_jobs_read_only BEFORE INSERT OR UPDATE ON public.vehicle_image_jobs FOR EACH ROW EXECUTE FUNCTION public.reject_legacy_photo_analysis_write();


--
-- Name: agent_cards trg_account_type_from_agent_card; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_account_type_from_agent_card AFTER INSERT ON public.agent_cards FOR EACH ROW EXECUTE FUNCTION public.account_type_from_agent_card();


--
-- Name: auth_identities trg_account_type_from_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_account_type_from_identity AFTER INSERT ON public.auth_identities FOR EACH ROW EXECUTE FUNCTION public.account_type_from_identity();


--
-- Name: accounts trg_account_type_from_role; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_account_type_from_role BEFORE INSERT OR UPDATE OF role ON public.accounts FOR EACH ROW EXECUTE FUNCTION public.account_type_from_role();


--
-- Name: admin_actions trg_admin_actions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_admin_actions_append_only BEFORE DELETE OR UPDATE ON public.admin_actions FOR EACH ROW EXECUTE FUNCTION public.admin_actions_append_only();


--
-- Name: account_withdrawals account_withdrawals_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_withdrawals
    ADD CONSTRAINT account_withdrawals_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);


--
-- Name: account_withdrawals account_withdrawals_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_withdrawals
    ADD CONSTRAINT account_withdrawals_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: admin_actions admin_actions_admin_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_actions
    ADD CONSTRAINT admin_actions_admin_player_id_fkey FOREIGN KEY (admin_player_id) REFERENCES public.players(id);


--
-- Name: admin_actions admin_actions_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_actions
    ADD CONSTRAINT admin_actions_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: admin_preferences admin_preferences_admin_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_preferences
    ADD CONSTRAINT admin_preferences_admin_player_id_fkey FOREIGN KEY (admin_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_action_runs agent_action_runs_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_action_runs
    ADD CONSTRAINT agent_action_runs_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_ai_calls agent_ai_calls_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_calls
    ADD CONSTRAINT agent_ai_calls_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_ai_prod_runs agent_ai_prod_runs_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_prod_runs
    ADD CONSTRAINT agent_ai_prod_runs_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: agent_chat_claims agent_chat_claims_agent_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_claims
    ADD CONSTRAINT agent_chat_claims_agent_player_id_fkey FOREIGN KEY (agent_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_chat_claims agent_chat_claims_counterpart_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_claims
    ADD CONSTRAINT agent_chat_claims_counterpart_player_id_fkey FOREIGN KEY (counterpart_player_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: agent_chat_feedback agent_chat_feedback_agent_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_feedback
    ADD CONSTRAINT agent_chat_feedback_agent_player_id_fkey FOREIGN KEY (agent_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_chat_feedback agent_chat_feedback_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_chat_feedback
    ADD CONSTRAINT agent_chat_feedback_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_conversation_state agent_conversation_state_agent_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_conversation_state
    ADD CONSTRAINT agent_conversation_state_agent_player_id_fkey FOREIGN KEY (agent_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_conversation_state agent_conversation_state_counterpart_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_conversation_state
    ADD CONSTRAINT agent_conversation_state_counterpart_player_id_fkey FOREIGN KEY (counterpart_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_decision_explanations agent_decision_explanations_decision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decision_explanations
    ADD CONSTRAINT agent_decision_explanations_decision_id_fkey FOREIGN KEY (decision_id) REFERENCES public.agent_decisions(id) ON DELETE CASCADE;


--
-- Name: agent_decision_explanations agent_decision_explanations_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decision_explanations
    ADD CONSTRAINT agent_decision_explanations_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_decisions agent_decisions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_decisions
    ADD CONSTRAINT agent_decisions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: agent_driving_skills agent_driving_skills_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_driving_skills
    ADD CONSTRAINT agent_driving_skills_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_duty_acks agent_duty_acks_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_duty_acks
    ADD CONSTRAINT agent_duty_acks_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_eval_snapshots agent_eval_snapshots_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_eval_snapshots
    ADD CONSTRAINT agent_eval_snapshots_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: agent_events agent_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_events
    ADD CONSTRAINT agent_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_game_skill_history agent_game_skill_history_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_game_skill_history
    ADD CONSTRAINT agent_game_skill_history_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_game_skill agent_game_skill_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_game_skill
    ADD CONSTRAINT agent_game_skill_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_goal_failures agent_goal_failures_goal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goal_failures
    ADD CONSTRAINT agent_goal_failures_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES public.agent_goals(id) ON DELETE CASCADE;


--
-- Name: agent_goals agent_goals_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_goals
    ADD CONSTRAINT agent_goals_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_heartbeats agent_heartbeats_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_heartbeats
    ADD CONSTRAINT agent_heartbeats_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_home_demolition_items agent_home_demolition_items_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_items
    ADD CONSTRAINT agent_home_demolition_items_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: agent_home_demolition_items agent_home_demolition_items_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_items
    ADD CONSTRAINT agent_home_demolition_items_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: agent_home_demolition_items agent_home_demolition_items_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_items
    ADD CONSTRAINT agent_home_demolition_items_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_home_demolition_runs(id);


--
-- Name: agent_home_demolition_runs agent_home_demolition_runs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_home_demolition_runs
    ADD CONSTRAINT agent_home_demolition_runs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id);


--
-- Name: agent_interactions agent_interactions_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_interactions
    ADD CONSTRAINT agent_interactions_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_interactions agent_interactions_other_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_interactions
    ADD CONSTRAINT agent_interactions_other_id_fkey FOREIGN KEY (other_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_journal agent_journal_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_journal
    ADD CONSTRAINT agent_journal_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: agent_learned_params agent_learned_params_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_learned_params
    ADD CONSTRAINT agent_learned_params_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_leases agent_leases_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_leases
    ADD CONSTRAINT agent_leases_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_memories agent_memories_counterpart_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_counterpart_id_fkey FOREIGN KEY (counterpart_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_memories agent_memories_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_runtime_controls agent_runtime_controls_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_runtime_controls
    ADD CONSTRAINT agent_runtime_controls_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_runtime_state agent_runtime_state_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_runtime_state
    ADD CONSTRAINT agent_runtime_state_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_showroom_purchases agent_showroom_purchases_model_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_showroom_purchases
    ADD CONSTRAINT agent_showroom_purchases_model_code_fkey FOREIGN KEY (model_code) REFERENCES public.vehicle_models(model_code);


--
-- Name: agent_showroom_purchases agent_showroom_purchases_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_showroom_purchases
    ADD CONSTRAINT agent_showroom_purchases_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_showroom_purchases agent_showroom_purchases_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_showroom_purchases
    ADD CONSTRAINT agent_showroom_purchases_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: agent_social_plan_members agent_social_plan_members_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plan_members
    ADD CONSTRAINT agent_social_plan_members_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.agent_social_plans(id) ON DELETE CASCADE;


--
-- Name: agent_social_plan_members agent_social_plan_members_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plan_members
    ADD CONSTRAINT agent_social_plan_members_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_social_plans agent_social_plans_creator_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_social_plans
    ADD CONSTRAINT agent_social_plans_creator_player_id_fkey FOREIGN KEY (creator_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_spot_queue agent_spot_queue_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_spot_queue
    ADD CONSTRAINT agent_spot_queue_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_story_events agent_story_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_events
    ADD CONSTRAINT agent_story_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_story_execution agent_story_execution_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_story_execution
    ADD CONSTRAINT agent_story_execution_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_utterance_generation_batches agent_utterance_generation_batches_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_generation_batches
    ADD CONSTRAINT agent_utterance_generation_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: agent_utterance_templates agent_utterance_templates_generation_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_templates
    ADD CONSTRAINT agent_utterance_templates_generation_batch_id_fkey FOREIGN KEY (generation_batch_id) REFERENCES public.agent_utterance_generation_batches(id) ON DELETE SET NULL;


--
-- Name: agent_utterance_usage agent_utterance_usage_agent_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_usage
    ADD CONSTRAINT agent_utterance_usage_agent_player_id_fkey FOREIGN KEY (agent_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: agent_utterance_usage agent_utterance_usage_counterpart_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_usage
    ADD CONSTRAINT agent_utterance_usage_counterpart_player_id_fkey FOREIGN KEY (counterpart_player_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: agent_utterance_usage agent_utterance_usage_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_utterance_usage
    ADD CONSTRAINT agent_utterance_usage_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.agent_utterance_templates(id) ON DELETE SET NULL;


--
-- Name: agent_workforce agent_workforce_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_workforce
    ADD CONSTRAINT agent_workforce_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: announcements announcements_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.announcements
    ADD CONSTRAINT announcements_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id);


--
-- Name: asset_files asset_files_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_files
    ADD CONSTRAINT asset_files_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.owned_assets(id);


--
-- Name: asset_files asset_files_uploaded_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_files
    ADD CONSTRAINT asset_files_uploaded_file_id_fkey FOREIGN KEY (uploaded_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: asset_licenses asset_licenses_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_licenses
    ADD CONSTRAINT asset_licenses_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: asset_licenses asset_licenses_trade_id_design_version_id_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_licenses
    ADD CONSTRAINT asset_licenses_trade_id_design_version_id_player_id_fkey FOREIGN KEY (trade_id, design_version_id, player_id) REFERENCES public.market_trades(id, design_version_id, buyer_player_id);


--
-- Name: asset_transfers asset_transfers_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_transfers
    ADD CONSTRAINT asset_transfers_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.owned_assets(id);


--
-- Name: asset_transfers asset_transfers_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_transfers
    ADD CONSTRAINT asset_transfers_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: asset_transfers asset_transfers_from_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_transfers
    ADD CONSTRAINT asset_transfers_from_player_id_fkey FOREIGN KEY (from_player_id) REFERENCES public.players(id);


--
-- Name: asset_transfers asset_transfers_to_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_transfers
    ADD CONSTRAINT asset_transfers_to_player_id_fkey FOREIGN KEY (to_player_id) REFERENCES public.players(id);


--
-- Name: attendance_claims attendance_claims_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_claims
    ADD CONSTRAINT attendance_claims_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: auth_identities auth_identities_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_identities
    ADD CONSTRAINT auth_identities_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);


--
-- Name: battle_artworks battle_artworks_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_artworks
    ADD CONSTRAINT battle_artworks_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: battle_matches battle_matches_ended_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_matches
    ADD CONSTRAINT battle_matches_ended_by_fkey FOREIGN KEY (ended_by) REFERENCES public.players(id);


--
-- Name: battle_practice_results battle_practice_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_practice_results
    ADD CONSTRAINT battle_practice_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: battle_results battle_results_match_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_results
    ADD CONSTRAINT battle_results_match_id_fkey FOREIGN KEY (match_id) REFERENCES public.battle_matches(id);


--
-- Name: battle_results battle_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.battle_results
    ADD CONSTRAINT battle_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: boat_aquarium_events boat_aquarium_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boat_aquarium_events
    ADD CONSTRAINT boat_aquarium_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: business_missions business_missions_business_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_missions
    ADD CONSTRAINT business_missions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.business_profiles(id);


--
-- Name: business_operations business_operations_actor_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_operations
    ADD CONSTRAINT business_operations_actor_player_id_fkey FOREIGN KEY (actor_player_id) REFERENCES public.players(id);


--
-- Name: business_profiles business_profiles_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_profiles
    ADD CONSTRAINT business_profiles_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: business_profiles business_profiles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_profiles
    ADD CONSTRAINT business_profiles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: business_reputation_events business_reputation_events_business_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_reputation_events
    ADD CONSTRAINT business_reputation_events_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.business_profiles(id);


--
-- Name: business_reputation_events business_reputation_events_settlement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_reputation_events
    ADD CONSTRAINT business_reputation_events_settlement_id_fkey FOREIGN KEY (settlement_id) REFERENCES public.business_settlements(id);


--
-- Name: business_settlements business_settlements_business_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_settlements
    ADD CONSTRAINT business_settlements_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.business_profiles(id);


--
-- Name: business_settlements business_settlements_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_settlements
    ADD CONSTRAINT business_settlements_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: business_settlements business_settlements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_settlements
    ADD CONSTRAINT business_settlements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: business_stock business_stock_business_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_stock
    ADD CONSTRAINT business_stock_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.business_profiles(id);


--
-- Name: business_stock business_stock_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_stock
    ADD CONSTRAINT business_stock_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: business_stock business_stock_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_stock
    ADD CONSTRAINT business_stock_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: campaign_recipients campaign_recipients_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_recipients
    ADD CONSTRAINT campaign_recipients_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.reward_campaigns(id);


--
-- Name: campaign_recipients campaign_recipients_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_recipients
    ADD CONSTRAINT campaign_recipients_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_blackjack_members casino_blackjack_members_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_members
    ADD CONSTRAINT casino_blackjack_members_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_blackjack_members casino_blackjack_members_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_members
    ADD CONSTRAINT casino_blackjack_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.casino_blackjack_rooms(id);


--
-- Name: casino_blackjack_round_bots casino_blackjack_round_bots_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_bots
    ADD CONSTRAINT casino_blackjack_round_bots_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.casino_blackjack_rounds(id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_bet_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_bet_operation_id_fkey FOREIGN KEY (bet_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.casino_blackjack_rounds(id);


--
-- Name: casino_blackjack_round_players casino_blackjack_round_players_settlement_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_settlement_operation_id_fkey FOREIGN KEY (settlement_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_blackjack_rounds casino_blackjack_rounds_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_rounds
    ADD CONSTRAINT casino_blackjack_rounds_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.casino_blackjack_rooms(id);


--
-- Name: casino_blackjack_rounds casino_blackjack_rounds_turn_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_blackjack_rounds
    ADD CONSTRAINT casino_blackjack_rounds_turn_player_id_fkey FOREIGN KEY (turn_player_id) REFERENCES public.players(id);


--
-- Name: casino_chip_spins casino_chip_spins_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_chip_spins
    ADD CONSTRAINT casino_chip_spins_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_chip_spins casino_chip_spins_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_chip_spins
    ADD CONSTRAINT casino_chip_spins_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_escrows casino_escrows_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_escrows
    ADD CONSTRAINT casino_escrows_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_lounge_ledger casino_lounge_ledger_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_ledger
    ADD CONSTRAINT casino_lounge_ledger_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.casino_lounge_rounds(id);


--
-- Name: casino_lounge_rounds casino_lounge_rounds_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_rounds
    ADD CONSTRAINT casino_lounge_rounds_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_lounge_wallets casino_lounge_wallets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_lounge_wallets
    ADD CONSTRAINT casino_lounge_wallets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_roulette_members casino_roulette_members_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT casino_roulette_members_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_roulette_members casino_roulette_members_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_members
    ADD CONSTRAINT casino_roulette_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.casino_roulette_rooms(id);


--
-- Name: casino_roulette_presence casino_roulette_presence_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_presence
    ADD CONSTRAINT casino_roulette_presence_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_bet_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_bet_operation_id_fkey FOREIGN KEY (bet_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.casino_roulette_rounds(id);


--
-- Name: casino_roulette_round_players casino_roulette_round_players_settlement_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_round_players
    ADD CONSTRAINT casino_roulette_round_players_settlement_operation_id_fkey FOREIGN KEY (settlement_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_roulette_rounds casino_roulette_rounds_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_rounds
    ADD CONSTRAINT casino_roulette_rounds_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.casino_roulette_rooms(id);


--
-- Name: casino_roulette_wheel_bets casino_roulette_wheel_bets_bet_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_bets
    ADD CONSTRAINT casino_roulette_wheel_bets_bet_operation_id_fkey FOREIGN KEY (bet_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_roulette_wheel_bets casino_roulette_wheel_bets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_bets
    ADD CONSTRAINT casino_roulette_wheel_bets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_roulette_wheel_bets casino_roulette_wheel_bets_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_bets
    ADD CONSTRAINT casino_roulette_wheel_bets_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.casino_roulette_wheel_rounds(id);


--
-- Name: casino_roulette_wheel_bets casino_roulette_wheel_bets_settlement_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_wheel_bets
    ADD CONSTRAINT casino_roulette_wheel_bets_settlement_operation_id_fkey FOREIGN KEY (settlement_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_spins casino_spins_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_spins
    ADD CONSTRAINT casino_spins_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: casino_spins casino_spins_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_spins
    ADD CONSTRAINT casino_spins_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: casino_wallet_migrations casino_wallet_migrations_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_wallet_migrations
    ADD CONSTRAINT casino_wallet_migrations_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: coin_transactions coin_transactions_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coin_transactions
    ADD CONSTRAINT coin_transactions_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: coin_transactions coin_transactions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coin_transactions
    ADD CONSTRAINT coin_transactions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: collectible_spawns collectible_spawns_item_definition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collectible_spawns
    ADD CONSTRAINT collectible_spawns_item_definition_id_fkey FOREIGN KEY (item_definition_id) REFERENCES public.item_definitions(id);


--
-- Name: content_reports content_reports_design_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_reports
    ADD CONSTRAINT content_reports_design_version_id_fkey FOREIGN KEY (design_version_id) REFERENCES public.design_versions(id);


--
-- Name: content_reports content_reports_reporter_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_reports
    ADD CONSTRAINT content_reports_reporter_player_id_fkey FOREIGN KEY (reporter_player_id) REFERENCES public.players(id);


--
-- Name: content_taste_uses content_taste_uses_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_taste_uses
    ADD CONSTRAINT content_taste_uses_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: coop_session_results coop_session_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_session_results
    ADD CONSTRAINT coop_session_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: customization_decal_files customization_decal_files_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT customization_decal_files_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.uploaded_files(id);


--
-- Name: customization_decal_files customization_decal_files_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT customization_decal_files_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: customization_decal_files customization_decal_files_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_decal_files
    ADD CONSTRAINT customization_decal_files_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: customization_stock customization_stock_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customization_stock
    ADD CONSTRAINT customization_stock_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: daily_quest_bonus_claims daily_quest_bonus_claims_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_quest_bonus_claims
    ADD CONSTRAINT daily_quest_bonus_claims_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: design_applications design_applications_design_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_applications
    ADD CONSTRAINT design_applications_design_version_id_fkey FOREIGN KEY (design_version_id) REFERENCES public.design_versions(id);


--
-- Name: design_applications design_applications_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_applications
    ADD CONSTRAINT design_applications_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: design_applications design_applications_target_id_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_applications
    ADD CONSTRAINT design_applications_target_id_player_id_fkey FOREIGN KEY (target_id, player_id) REFERENCES public.design_targets(id, player_id);


--
-- Name: design_licenses design_licenses_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: design_licenses design_licenses_buyer_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_buyer_player_id_fkey FOREIGN KEY (buyer_player_id) REFERENCES public.players(id);


--
-- Name: design_licenses design_licenses_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.design_listings(id);


--
-- Name: design_licenses design_licenses_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: design_licenses design_licenses_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_licenses
    ADD CONSTRAINT design_licenses_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.vehicle_customization_snapshots(id);


--
-- Name: design_listings design_listings_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_listings
    ADD CONSTRAINT design_listings_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: design_listings design_listings_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_listings
    ADD CONSTRAINT design_listings_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.vehicle_customization_snapshots(id);


--
-- Name: design_moderations design_moderations_design_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_moderations
    ADD CONSTRAINT design_moderations_design_version_id_fkey FOREIGN KEY (design_version_id) REFERENCES public.design_versions(id);


--
-- Name: design_moderations design_moderations_moderator_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_moderations
    ADD CONSTRAINT design_moderations_moderator_player_id_fkey FOREIGN KEY (moderator_player_id) REFERENCES public.players(id);


--
-- Name: design_moderations design_moderations_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_moderations
    ADD CONSTRAINT design_moderations_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.content_reports(id);


--
-- Name: design_targets design_targets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_targets
    ADD CONSTRAINT design_targets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: design_targets design_targets_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_targets
    ADD CONSTRAINT design_targets_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.design_templates(id);


--
-- Name: design_versions design_versions_design_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_versions
    ADD CONSTRAINT design_versions_design_id_fkey FOREIGN KEY (design_id) REFERENCES public.designs(id);


--
-- Name: design_versions design_versions_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.design_versions
    ADD CONSTRAINT design_versions_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.design_templates(id);


--
-- Name: designs designs_creator_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.designs
    ADD CONSTRAINT designs_creator_player_id_fkey FOREIGN KEY (creator_player_id) REFERENCES public.players(id);


--
-- Name: development_xp_accounts development_xp_accounts_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_accounts
    ADD CONSTRAINT development_xp_accounts_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: development_xp_transactions development_xp_transactions_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: development_xp_transactions development_xp_transactions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: development_xp_transactions development_xp_transactions_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.development_xp_transactions
    ADD CONSTRAINT development_xp_transactions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.learning_sessions(id);


--
-- Name: direct_messages direct_messages_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.direct_messages
    ADD CONSTRAINT direct_messages_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: direct_messages direct_messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.direct_messages
    ADD CONSTRAINT direct_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: drawn_vehicles drawn_vehicles_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: drawn_vehicles drawn_vehicles_hidden_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_hidden_by_fkey FOREIGN KEY (hidden_by) REFERENCES public.players(id);


--
-- Name: drawn_vehicles drawn_vehicles_model_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_model_code_fkey FOREIGN KEY (model_code) REFERENCES public.vehicle_models(model_code);


--
-- Name: drawn_vehicles drawn_vehicles_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: drawn_vehicles drawn_vehicles_side_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_side_source_file_id_fkey FOREIGN KEY (side_source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: drawn_vehicles drawn_vehicles_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drawn_vehicles
    ADD CONSTRAINT drawn_vehicles_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: driving_license_tests driving_license_tests_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.driving_license_tests
    ADD CONSTRAINT driving_license_tests_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: duckboat_room_results duckboat_room_results_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duckboat_room_results
    ADD CONSTRAINT duckboat_room_results_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: duckboat_room_results duckboat_room_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.duckboat_room_results
    ADD CONSTRAINT duckboat_room_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: economy_anomalies economy_anomalies_acknowledged_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.economy_anomalies
    ADD CONSTRAINT economy_anomalies_acknowledged_by_fkey FOREIGN KEY (acknowledged_by) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: economy_anomalies economy_anomalies_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.economy_anomalies
    ADD CONSTRAINT economy_anomalies_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_best_laps f1_best_laps_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_best_laps
    ADD CONSTRAINT f1_best_laps_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_race_entries f1_race_entries_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_entries
    ADD CONSTRAINT f1_race_entries_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_race_entries f1_race_entries_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_entries
    ADD CONSTRAINT f1_race_entries_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.f1_races(id) ON DELETE CASCADE;


--
-- Name: f1_race_laps f1_race_laps_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_laps
    ADD CONSTRAINT f1_race_laps_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.f1_races(id) ON DELETE CASCADE;


--
-- Name: f1_race_laps f1_race_laps_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_laps
    ADD CONSTRAINT f1_race_laps_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_race_results f1_race_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_results
    ADD CONSTRAINT f1_race_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_race_results f1_race_results_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_race_results
    ADD CONSTRAINT f1_race_results_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.f1_races(id) ON DELETE CASCADE;


--
-- Name: f1_races f1_races_host_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_races
    ADD CONSTRAINT f1_races_host_player_id_fkey FOREIGN KEY (host_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: f1_seasons f1_seasons_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.f1_seasons
    ADD CONSTRAINT f1_seasons_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: farm_instances farm_instances_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_instances
    ADD CONSTRAINT farm_instances_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: farm_lot_dedupe_refunds farm_lot_dedupe_refunds_kept_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lot_dedupe_refunds
    ADD CONSTRAINT farm_lot_dedupe_refunds_kept_asset_id_fkey FOREIGN KEY (kept_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: farm_lot_dedupe_refunds farm_lot_dedupe_refunds_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lot_dedupe_refunds
    ADD CONSTRAINT farm_lot_dedupe_refunds_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: farm_lot_dedupe_refunds farm_lot_dedupe_refunds_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lot_dedupe_refunds
    ADD CONSTRAINT farm_lot_dedupe_refunds_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: farm_lots farm_lots_parcel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_lots
    ADD CONSTRAINT farm_lots_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.property_parcels(id);


--
-- Name: farm_plots farm_plots_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.farm_plots
    ADD CONSTRAINT farm_plots_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.farm_instances(owned_asset_id);


--
-- Name: feature_switches feature_switches_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_switches
    ADD CONSTRAINT feature_switches_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.players(id);


--
-- Name: feedback_screenshots feedback_screenshots_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_screenshots
    ADD CONSTRAINT feedback_screenshots_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: feedback_tickets feedback_tickets_assignee_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_tickets
    ADD CONSTRAINT feedback_tickets_assignee_player_id_fkey FOREIGN KEY (assignee_player_id) REFERENCES public.players(id);


--
-- Name: feedback_tickets feedback_tickets_duplicate_of_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_tickets
    ADD CONSTRAINT feedback_tickets_duplicate_of_fkey FOREIGN KEY (duplicate_of) REFERENCES public.feedback_tickets(id);


--
-- Name: feedback_tickets feedback_tickets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_tickets
    ADD CONSTRAINT feedback_tickets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: feedback_tickets feedback_tickets_screenshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_tickets
    ADD CONSTRAINT feedback_tickets_screenshot_id_fkey FOREIGN KEY (screenshot_id) REFERENCES public.feedback_screenshots(id);


--
-- Name: fish_collection fish_collection_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_collection
    ADD CONSTRAINT fish_collection_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: fish_collection_rewards fish_collection_rewards_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_collection_rewards
    ADD CONSTRAINT fish_collection_rewards_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: fish_collection fish_collection_species_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fish_collection
    ADD CONSTRAINT fish_collection_species_code_fkey FOREIGN KEY (species_code) REFERENCES public.fish_species(code);


--
-- Name: fishing_boat_trips fishing_boat_trips_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_boat_trips
    ADD CONSTRAINT fishing_boat_trips_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: fishing_pace_events fishing_pace_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_pace_events
    ADD CONSTRAINT fishing_pace_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: fishing_pace_state fishing_pace_state_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_pace_state
    ADD CONSTRAINT fishing_pace_state_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: fishing_rod_attempt_receipts fishing_rod_attempt_receipts_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fishing_rod_attempt_receipts
    ADD CONSTRAINT fishing_rod_attempt_receipts_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: casino_roulette_warnings fk_casino_roulette_warning_participant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_roulette_warnings
    ADD CONSTRAINT fk_casino_roulette_warning_participant FOREIGN KEY (round_id, player_id) REFERENCES public.casino_roulette_round_players(round_id, player_id);


--
-- Name: vehicle_customization_decals fk_customization_decal_file; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_decals
    ADD CONSTRAINT fk_customization_decal_file FOREIGN KEY (decal_file_id, owner_player_id) REFERENCES public.customization_decal_files(file_id, owner_player_id);


--
-- Name: vehicle_customization_decals fk_customization_decal_preset; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_decals
    ADD CONSTRAINT fk_customization_decal_preset FOREIGN KEY (customization_id, owner_player_id) REFERENCES public.vehicle_customizations(id, owner_player_id) ON DELETE CASCADE;


--
-- Name: kart_ghosts fk_kart_ghost_race; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_ghosts
    ADD CONSTRAINT fk_kart_ghost_race FOREIGN KEY (player_id, race_id) REFERENCES public.kart_races(player_id, race_id);


--
-- Name: property_parcels fk_property_parcel_class; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_parcels
    ADD CONSTRAINT fk_property_parcel_class FOREIGN KEY (property_class) REFERENCES public.property_class_configs(property_class);


--
-- Name: vehicle_instances fk_vehicle_instance_active_customization; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT fk_vehicle_instance_active_customization FOREIGN KEY (active_customization_id, owned_asset_id) REFERENCES public.vehicle_customizations(id, vehicle_asset_id);


--
-- Name: vehicle_instances fk_vehicle_instance_parked_property; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT fk_vehicle_instance_parked_property FOREIGN KEY (parked_property_asset_id) REFERENCES public.property_instances(owned_asset_id) ON DELETE RESTRICT;


--
-- Name: flower_gifts flower_gifts_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.flower_gifts
    ADD CONSTRAINT flower_gifts_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: flower_gifts flower_gifts_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.flower_gifts
    ADD CONSTRAINT flower_gifts_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: friendships friendships_addressee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_addressee_id_fkey FOREIGN KEY (addressee_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: friendships friendships_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: game_record game_record_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_record
    ADD CONSTRAINT game_record_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.player(id);


--
-- Name: game_season_results game_season_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_results
    ADD CONSTRAINT game_season_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: game_season_results game_season_results_season_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_results
    ADD CONSTRAINT game_season_results_season_fkey FOREIGN KEY (season) REFERENCES public.game_seasons(id);


--
-- Name: game_season_rewards game_season_rewards_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_rewards
    ADD CONSTRAINT game_season_rewards_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: game_season_rewards game_season_rewards_season_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_season_rewards
    ADD CONSTRAINT game_season_rewards_season_fkey FOREIGN KEY (season) REFERENCES public.game_seasons(id);


--
-- Name: game_xp_grants game_xp_grants_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_xp_grants
    ADD CONSTRAINT game_xp_grants_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: generated_assets generated_assets_disabled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT generated_assets_disabled_by_fkey FOREIGN KEY (disabled_by) REFERENCES public.players(id);


--
-- Name: generated_assets generated_assets_generation_artifact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT generated_assets_generation_artifact_id_fkey FOREIGN KEY (generation_artifact_id) REFERENCES public.generation_artifacts(id);


--
-- Name: generated_assets generated_assets_generation_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT generated_assets_generation_job_id_fkey FOREIGN KEY (generation_job_id) REFERENCES public.generation_jobs(id);


--
-- Name: generated_assets generated_assets_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_assets
    ADD CONSTRAINT generated_assets_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: generated_content_assets generated_content_assets_generation_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_generation_job_id_fkey FOREIGN KEY (generation_job_id) REFERENCES public.generation_jobs(id);


--
-- Name: generated_content_assets generated_content_assets_lod_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_lod_file_id_fkey FOREIGN KEY (lod_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generated_content_assets generated_content_assets_model_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_model_file_id_fkey FOREIGN KEY (model_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generated_content_assets generated_content_assets_profile_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_profile_code_fkey FOREIGN KEY (profile_code) REFERENCES public.generation_profiles(code);


--
-- Name: generated_content_assets generated_content_assets_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.players(id);


--
-- Name: generated_content_assets generated_content_assets_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.players(id);


--
-- Name: generated_content_assets generated_content_assets_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generated_content_assets generated_content_assets_thumbnail_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generated_content_assets
    ADD CONSTRAINT generated_content_assets_thumbnail_file_id_fkey FOREIGN KEY (thumbnail_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generation_artifacts generation_artifacts_generation_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_artifacts
    ADD CONSTRAINT generation_artifacts_generation_job_id_fkey FOREIGN KEY (generation_job_id) REFERENCES public.generation_jobs(id);


--
-- Name: generation_artifacts generation_artifacts_model_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_artifacts
    ADD CONSTRAINT generation_artifacts_model_file_id_fkey FOREIGN KEY (model_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generation_artifacts generation_artifacts_thumbnail_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_artifacts
    ADD CONSTRAINT generation_artifacts_thumbnail_file_id_fkey FOREIGN KEY (thumbnail_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generation_charges generation_charges_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: generation_charges generation_charges_debit_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_debit_transaction_id_fkey FOREIGN KEY (debit_transaction_id) REFERENCES public.coin_transactions(id);


--
-- Name: generation_charges generation_charges_generation_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_generation_job_id_fkey FOREIGN KEY (generation_job_id) REFERENCES public.generation_jobs(id);


--
-- Name: generation_charges generation_charges_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: generation_charges generation_charges_refund_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_charges
    ADD CONSTRAINT generation_charges_refund_transaction_id_fkey FOREIGN KEY (refund_transaction_id) REFERENCES public.coin_transactions(id);


--
-- Name: generation_job_inputs generation_job_inputs_generation_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_job_inputs
    ADD CONSTRAINT generation_job_inputs_generation_job_id_fkey FOREIGN KEY (generation_job_id) REFERENCES public.generation_jobs(id);


--
-- Name: generation_job_inputs generation_job_inputs_uploaded_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_job_inputs
    ADD CONSTRAINT generation_job_inputs_uploaded_file_id_fkey FOREIGN KEY (uploaded_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: generation_jobs generation_jobs_profile_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_profile_code_fkey FOREIGN KEY (profile_code) REFERENCES public.generation_profiles(code);


--
-- Name: generation_jobs generation_jobs_request_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES public.business_operations(id);


--
-- Name: generation_jobs generation_jobs_requester_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_requester_player_id_fkey FOREIGN KEY (requester_player_id) REFERENCES public.players(id);


--
-- Name: generation_jobs generation_jobs_style_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_style_profile_id_fkey FOREIGN KEY (style_profile_id) REFERENCES public.asset_style_profiles(id);


--
-- Name: generation_jobs generation_jobs_vehicle_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.generation_jobs
    ADD CONSTRAINT generation_jobs_vehicle_template_id_fkey FOREIGN KEY (vehicle_template_id) REFERENCES public.vehicle_templates(id);


--
-- Name: home_guestbook home_guestbook_author_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_guestbook
    ADD CONSTRAINT home_guestbook_author_player_id_fkey FOREIGN KEY (author_player_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: home_guestbook home_guestbook_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_guestbook
    ADD CONSTRAINT home_guestbook_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: home_guestbook home_guestbook_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_guestbook
    ADD CONSTRAINT home_guestbook_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.owned_assets(id) ON DELETE CASCADE;


--
-- Name: home_placement_bans home_placement_bans_banned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placement_bans
    ADD CONSTRAINT home_placement_bans_banned_by_fkey FOREIGN KEY (banned_by) REFERENCES public.players(id);


--
-- Name: home_placement_bans home_placement_bans_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placement_bans
    ADD CONSTRAINT home_placement_bans_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: home_placements home_placements_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_placements
    ADD CONSTRAINT home_placements_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: income_events income_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.income_events
    ADD CONSTRAINT income_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: inventory_stacks inventory_stacks_item_definition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_stacks
    ADD CONSTRAINT inventory_stacks_item_definition_id_fkey FOREIGN KEY (item_definition_id) REFERENCES public.item_definitions(id);


--
-- Name: inventory_stacks inventory_stacks_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_stacks
    ADD CONSTRAINT inventory_stacks_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: item_transactions item_transactions_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_transactions
    ADD CONSTRAINT item_transactions_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: item_transactions item_transactions_item_definition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_transactions
    ADD CONSTRAINT item_transactions_item_definition_id_fkey FOREIGN KEY (item_definition_id) REFERENCES public.item_definitions(id);


--
-- Name: item_transactions item_transactions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_transactions
    ADD CONSTRAINT item_transactions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: kart_ghosts kart_ghosts_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_ghosts
    ADD CONSTRAINT kart_ghosts_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: kart_race_tickets kart_race_tickets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_race_tickets
    ADD CONSTRAINT kart_race_tickets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: kart_races kart_races_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_races
    ADD CONSTRAINT kart_races_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: kart_races kart_races_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_races
    ADD CONSTRAINT kart_races_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: kart_room_results kart_room_results_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_room_results
    ADD CONSTRAINT kart_room_results_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: kart_room_results kart_room_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kart_room_results
    ADD CONSTRAINT kart_room_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: learning_sessions learning_sessions_claim_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_claim_operation_id_fkey FOREIGN KEY (claim_operation_id) REFERENCES public.business_operations(id);


--
-- Name: learning_sessions learning_sessions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: learning_sessions learning_sessions_start_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_sessions
    ADD CONSTRAINT learning_sessions_start_operation_id_fkey FOREIGN KEY (start_operation_id) REFERENCES public.business_operations(id);


--
-- Name: loans loans_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: loans loans_collateral_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_collateral_asset_id_fkey FOREIGN KEY (collateral_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: loans loans_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: lottery_tickets lottery_tickets_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_tickets
    ADD CONSTRAINT lottery_tickets_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: lottery_tickets lottery_tickets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_tickets
    ADD CONSTRAINT lottery_tickets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: lottery_tickets lottery_tickets_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lottery_tickets
    ADD CONSTRAINT lottery_tickets_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.lottery_rounds(id);


--
-- Name: main_story_campaign main_story_campaign_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_campaign
    ADD CONSTRAINT main_story_campaign_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_completion_acknowledgements main_story_completion_acknowledgements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_completion_acknowledgements
    ADD CONSTRAINT main_story_completion_acknowledgements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_finale main_story_finale_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_finale
    ADD CONSTRAINT main_story_finale_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: main_story_finale main_story_finale_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_finale
    ADD CONSTRAINT main_story_finale_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_progress main_story_progress_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_progress
    ADD CONSTRAINT main_story_progress_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_review_modes main_story_review_modes_enabled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_review_modes
    ADD CONSTRAINT main_story_review_modes_enabled_by_fkey FOREIGN KEY (enabled_by) REFERENCES public.players(id);


--
-- Name: main_story_review_modes main_story_review_modes_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_review_modes
    ADD CONSTRAINT main_story_review_modes_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_review_modes main_story_review_modes_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_review_modes
    ADD CONSTRAINT main_story_review_modes_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.players(id);


--
-- Name: main_story_reward_claims main_story_reward_claims_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT main_story_reward_claims_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: main_story_reward_claims main_story_reward_claims_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT main_story_reward_claims_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: main_story_reward_claims main_story_reward_claims_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_reward_claims
    ADD CONSTRAINT main_story_reward_claims_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: main_story_step_completions main_story_step_completions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.main_story_step_completions
    ADD CONSTRAINT main_story_step_completions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: maintenance_windows maintenance_windows_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_windows
    ADD CONSTRAINT maintenance_windows_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id);


--
-- Name: maintenance_windows maintenance_windows_ended_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_windows
    ADD CONSTRAINT maintenance_windows_ended_by_fkey FOREIGN KEY (ended_by) REFERENCES public.players(id);


--
-- Name: market_listings market_listings_design_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_listings
    ADD CONSTRAINT market_listings_design_version_id_fkey FOREIGN KEY (design_version_id) REFERENCES public.design_versions(id);


--
-- Name: market_listings market_listings_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_listings
    ADD CONSTRAINT market_listings_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: market_trades market_trades_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: market_trades market_trades_buyer_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_buyer_player_id_fkey FOREIGN KEY (buyer_player_id) REFERENCES public.players(id);


--
-- Name: market_trades market_trades_design_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_design_version_id_fkey FOREIGN KEY (design_version_id) REFERENCES public.design_versions(id);


--
-- Name: market_trades market_trades_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.market_listings(id);


--
-- Name: market_trades market_trades_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.market_trades
    ADD CONSTRAINT market_trades_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: minigame_runs minigame_runs_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.minigame_runs
    ADD CONSTRAINT minigame_runs_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: npc_ai_turns npc_ai_turns_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_ai_turns
    ADD CONSTRAINT npc_ai_turns_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: npc_bonds npc_bonds_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_bonds
    ADD CONSTRAINT npc_bonds_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_definitions npc_definitions_content_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_definitions
    ADD CONSTRAINT npc_definitions_content_version_id_fkey FOREIGN KEY (content_version_id) REFERENCES public.content_versions(id);


--
-- Name: npc_gifts npc_gifts_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_gifts
    ADD CONSTRAINT npc_gifts_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_journal npc_journal_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_journal
    ADD CONSTRAINT npc_journal_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: npc_known_facts npc_known_facts_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_known_facts
    ADD CONSTRAINT npc_known_facts_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_letters npc_letters_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_letters
    ADD CONSTRAINT npc_letters_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: npc_looks npc_looks_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_looks
    ADD CONSTRAINT npc_looks_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_looks npc_looks_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_looks
    ADD CONSTRAINT npc_looks_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.drawn_vehicles(id) ON DELETE SET NULL;


--
-- Name: npc_memories npc_memories_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_memories
    ADD CONSTRAINT npc_memories_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_reports npc_reports_handled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_reports
    ADD CONSTRAINT npc_reports_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.players(id);


--
-- Name: npc_reports npc_reports_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_reports
    ADD CONSTRAINT npc_reports_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_requests npc_requests_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_requests
    ADD CONSTRAINT npc_requests_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: npc_shared_stories npc_shared_stories_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_shared_stories
    ADD CONSTRAINT npc_shared_stories_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: npc_story_profile_recalls npc_story_profile_recalls_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.npc_story_profile_recalls
    ADD CONSTRAINT npc_story_profile_recalls_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: outbox_events outbox_events_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox_events
    ADD CONSTRAINT outbox_events_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: owned_assets owned_assets_creator_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owned_assets
    ADD CONSTRAINT owned_assets_creator_player_id_fkey FOREIGN KEY (creator_player_id) REFERENCES public.players(id);


--
-- Name: owned_assets owned_assets_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owned_assets
    ADD CONSTRAINT owned_assets_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: owned_assets owned_assets_template_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owned_assets
    ADD CONSTRAINT owned_assets_template_item_id_fkey FOREIGN KEY (template_item_id) REFERENCES public.item_definitions(id);


--
-- Name: photo_analysis_jobs photo_analysis_jobs_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_jobs
    ADD CONSTRAINT photo_analysis_jobs_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.generation_jobs(id);


--
-- Name: photo_analysis_jobs photo_analysis_jobs_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_jobs
    ADD CONSTRAINT photo_analysis_jobs_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: photo_analysis_jobs photo_analysis_jobs_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_jobs
    ADD CONSTRAINT photo_analysis_jobs_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: photo_analysis_results photo_analysis_results_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photo_analysis_results
    ADD CONSTRAINT photo_analysis_results_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.generation_jobs(id) ON DELETE CASCADE;


--
-- Name: place_visits place_visits_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_visits
    ADD CONSTRAINT place_visits_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.play_sessions(id) ON DELETE CASCADE;


--
-- Name: placed_assets placed_assets_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placed_assets
    ADD CONSTRAINT placed_assets_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: placed_assets placed_assets_space_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placed_assets
    ADD CONSTRAINT placed_assets_space_id_fkey FOREIGN KEY (space_id) REFERENCES public.space_instances(id);


--
-- Name: platform_fee_transactions platform_fee_transactions_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fee_transactions
    ADD CONSTRAINT platform_fee_transactions_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: platform_fee_transactions platform_fee_transactions_trade_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fee_transactions
    ADD CONSTRAINT platform_fee_transactions_trade_id_fkey FOREIGN KEY (trade_id) REFERENCES public.market_trades(id);


--
-- Name: play_sessions play_sessions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.play_sessions
    ADD CONSTRAINT play_sessions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_active_boats player_active_boats_drawn_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_active_boats
    ADD CONSTRAINT player_active_boats_drawn_vehicle_id_fkey FOREIGN KEY (drawn_vehicle_id) REFERENCES public.drawn_vehicles(id);


--
-- Name: player_active_boats player_active_boats_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_active_boats
    ADD CONSTRAINT player_active_boats_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_activity_days player_activity_days_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_activity_days
    ADD CONSTRAINT player_activity_days_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_attendance player_attendance_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_attendance
    ADD CONSTRAINT player_attendance_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_boat_selections player_boat_selections_drawn_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_boat_selections
    ADD CONSTRAINT player_boat_selections_drawn_vehicle_id_fkey FOREIGN KEY (drawn_vehicle_id) REFERENCES public.drawn_vehicles(id);


--
-- Name: player_boat_selections player_boat_selections_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_boat_selections
    ADD CONSTRAINT player_boat_selections_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_collect_events player_collect_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_collect_events
    ADD CONSTRAINT player_collect_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_collect_events player_collect_events_quest_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_collect_events
    ADD CONSTRAINT player_collect_events_quest_run_id_fkey FOREIGN KEY (quest_run_id) REFERENCES public.quest_runs(id);


--
-- Name: player_collect_events player_collect_events_spawn_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_collect_events
    ADD CONSTRAINT player_collect_events_spawn_id_fkey FOREIGN KEY (spawn_id) REFERENCES public.collectible_spawns(id);


--
-- Name: player_creations player_creations_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_creations
    ADD CONSTRAINT player_creations_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_custom_titles player_custom_titles_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_custom_titles
    ADD CONSTRAINT player_custom_titles_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: player_custom_titles player_custom_titles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_custom_titles
    ADD CONSTRAINT player_custom_titles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_customization player_customization_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_customization
    ADD CONSTRAINT player_customization_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_drawn_vehicle_selections player_drawn_vehicle_selections_drawn_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_drawn_vehicle_selections
    ADD CONSTRAINT player_drawn_vehicle_selections_drawn_vehicle_id_fkey FOREIGN KEY (drawn_vehicle_id) REFERENCES public.drawn_vehicles(id);


--
-- Name: player_drawn_vehicle_selections player_drawn_vehicle_selections_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_drawn_vehicle_selections
    ADD CONSTRAINT player_drawn_vehicle_selections_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_driving_licenses player_driving_licenses_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_driving_licenses
    ADD CONSTRAINT player_driving_licenses_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_driving_licenses player_driving_licenses_qualifying_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_driving_licenses
    ADD CONSTRAINT player_driving_licenses_qualifying_race_id_fkey FOREIGN KEY (qualifying_race_id) REFERENCES public.racing_results(race_id);


--
-- Name: player_fishing_rods player_fishing_rods_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_fishing_rods
    ADD CONSTRAINT player_fishing_rods_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_game_xp player_game_xp_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_game_xp
    ADD CONSTRAINT player_game_xp_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_item player_item_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_item
    ADD CONSTRAINT player_item_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.player(id);


--
-- Name: player_mail player_mail_attachment_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_mail
    ADD CONSTRAINT player_mail_attachment_operation_id_fkey FOREIGN KEY (attachment_operation_id) REFERENCES public.business_operations(id);


--
-- Name: player_mail player_mail_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_mail
    ADD CONSTRAINT player_mail_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_map_exploration_cells player_map_exploration_cells_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_map_exploration_cells
    ADD CONSTRAINT player_map_exploration_cells_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_notice_cursors player_notice_cursors_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_notice_cursors
    ADD CONSTRAINT player_notice_cursors_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_notice_reads player_notice_reads_notice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_notice_reads
    ADD CONSTRAINT player_notice_reads_notice_id_fkey FOREIGN KEY (notice_id) REFERENCES public.game_notices(id) ON DELETE CASCADE;


--
-- Name: player_notice_reads player_notice_reads_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_notice_reads
    ADD CONSTRAINT player_notice_reads_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_onboarding player_onboarding_completed_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_onboarding
    ADD CONSTRAINT player_onboarding_completed_race_id_fkey FOREIGN KEY (completed_race_id) REFERENCES public.racing_results(race_id);


--
-- Name: player_onboarding player_onboarding_completed_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_onboarding
    ADD CONSTRAINT player_onboarding_completed_vehicle_asset_id_fkey FOREIGN KEY (completed_vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: player_onboarding player_onboarding_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_onboarding
    ADD CONSTRAINT player_onboarding_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_outfits player_outfits_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_outfits
    ADD CONSTRAINT player_outfits_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_passport_entries player_passport_entries_item_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_passport_entries
    ADD CONSTRAINT player_passport_entries_item_code_fkey FOREIGN KEY (item_code) REFERENCES public.content_passport_items(code);


--
-- Name: player_passport_entries player_passport_entries_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_passport_entries
    ADD CONSTRAINT player_passport_entries_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_place_discoveries player_place_discoveries_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_place_discoveries
    ADD CONSTRAINT player_place_discoveries_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_profiles player_profiles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_profiles
    ADD CONSTRAINT player_profiles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_property player_property_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_property
    ADD CONSTRAINT player_property_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.player(id);


--
-- Name: player_race_badges player_race_badges_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_race_badges
    ADD CONSTRAINT player_race_badges_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_race_badges player_race_badges_season_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_race_badges
    ADD CONSTRAINT player_race_badges_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.race_seasons(id);


--
-- Name: player_reports player_reports_handled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_reports
    ADD CONSTRAINT player_reports_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.players(id);


--
-- Name: player_reports player_reports_reporter_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_reports
    ADD CONSTRAINT player_reports_reporter_player_id_fkey FOREIGN KEY (reporter_player_id) REFERENCES public.players(id);


--
-- Name: player_reports player_reports_resolution_sanction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_reports
    ADD CONSTRAINT player_reports_resolution_sanction_id_fkey FOREIGN KEY (resolution_sanction_id) REFERENCES public.sanctions(id);


--
-- Name: player_reports player_reports_target_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_reports
    ADD CONSTRAINT player_reports_target_player_id_fkey FOREIGN KEY (target_player_id) REFERENCES public.players(id);


--
-- Name: player_representative_title player_representative_title_player_id_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_representative_title
    ADD CONSTRAINT player_representative_title_player_id_code_fkey FOREIGN KEY (player_id, code) REFERENCES public.player_titles(player_id, code) ON DELETE CASCADE;


--
-- Name: player_representative_title player_representative_title_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_representative_title
    ADD CONSTRAINT player_representative_title_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_space_presence player_space_presence_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_space_presence
    ADD CONSTRAINT player_space_presence_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_space_presence player_space_presence_space_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_space_presence
    ADD CONSTRAINT player_space_presence_space_id_fkey FOREIGN KEY (space_id) REFERENCES public.space_instances(id);


--
-- Name: player_titles player_titles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_titles
    ADD CONSTRAINT player_titles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_treasures player_treasures_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_treasures
    ADD CONSTRAINT player_treasures_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: player_treasures player_treasures_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_treasures
    ADD CONSTRAINT player_treasures_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_tutorial player_tutorial_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_tutorial
    ADD CONSTRAINT player_tutorial_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: player_vehicle_models player_vehicle_models_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_models
    ADD CONSTRAINT player_vehicle_models_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: player_vehicle_models player_vehicle_models_model_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_models
    ADD CONSTRAINT player_vehicle_models_model_code_fkey FOREIGN KEY (model_code) REFERENCES public.vehicle_models(model_code);


--
-- Name: player_vehicle_models player_vehicle_models_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_models
    ADD CONSTRAINT player_vehicle_models_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_vehicle_selections player_vehicle_selections_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_selections
    ADD CONSTRAINT player_vehicle_selections_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: player_vehicle_selections player_vehicle_selections_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_selections
    ADD CONSTRAINT player_vehicle_selections_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: player_vehicle_selections player_vehicle_selections_world_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.player_vehicle_selections
    ADD CONSTRAINT player_vehicle_selections_world_id_fkey FOREIGN KEY (world_id) REFERENCES public.worlds(id);


--
-- Name: players players_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.players
    ADD CONSTRAINT players_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);


--
-- Name: property_building_templates property_building_templates_property_class_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_building_templates
    ADD CONSTRAINT property_building_templates_property_class_fkey FOREIGN KEY (property_class) REFERENCES public.property_class_configs(property_class);


--
-- Name: property_farm_retirements property_farm_retirements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_farm_retirements
    ADD CONSTRAINT property_farm_retirements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: property_farm_retirements property_farm_retirements_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_farm_retirements
    ADD CONSTRAINT property_farm_retirements_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: property_home_retirements property_home_retirements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_home_retirements
    ADD CONSTRAINT property_home_retirements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: property_home_retirements property_home_retirements_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_home_retirements
    ADD CONSTRAINT property_home_retirements_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: property_instances property_instances_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_instances
    ADD CONSTRAINT property_instances_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: property_instances property_instances_parcel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_instances
    ADD CONSTRAINT property_instances_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.property_parcels(id);


--
-- Name: property_price_history property_price_history_parcel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_price_history
    ADD CONSTRAINT property_price_history_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.property_parcels(id) ON DELETE CASCADE;


--
-- Name: property_shop_retirements property_shop_retirements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_shop_retirements
    ADD CONSTRAINT property_shop_retirements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: property_shop_retirements property_shop_retirements_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.property_shop_retirements
    ADD CONSTRAINT property_shop_retirements_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.property_instances(owned_asset_id);


--
-- Name: qa_checklist_results qa_checklist_results_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_checklist_results
    ADD CONSTRAINT qa_checklist_results_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.feedback_tickets(id);


--
-- Name: qa_checklist_results qa_checklist_results_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_checklist_results
    ADD CONSTRAINT qa_checklist_results_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.players(id);


--
-- Name: quest_checkpoints quest_checkpoints_quest_definition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_checkpoints
    ADD CONSTRAINT quest_checkpoints_quest_definition_id_fkey FOREIGN KEY (quest_definition_id) REFERENCES public.quest_definitions(id);


--
-- Name: quest_definitions quest_definitions_content_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT quest_definitions_content_version_id_fkey FOREIGN KEY (content_version_id) REFERENCES public.content_versions(id);


--
-- Name: quest_definitions quest_definitions_npc_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT quest_definitions_npc_id_fkey FOREIGN KEY (npc_id) REFERENCES public.npc_definitions(id);


--
-- Name: quest_definitions quest_definitions_prerequisite_quest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_definitions
    ADD CONSTRAINT quest_definitions_prerequisite_quest_id_fkey FOREIGN KEY (prerequisite_quest_id) REFERENCES public.quest_definitions(id);


--
-- Name: quest_run_checkpoints quest_run_checkpoints_checkpoint_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_run_checkpoints
    ADD CONSTRAINT quest_run_checkpoints_checkpoint_id_fkey FOREIGN KEY (checkpoint_id) REFERENCES public.quest_checkpoints(id);


--
-- Name: quest_run_checkpoints quest_run_checkpoints_quest_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_run_checkpoints
    ADD CONSTRAINT quest_run_checkpoints_quest_run_id_fkey FOREIGN KEY (quest_run_id) REFERENCES public.quest_runs(id);


--
-- Name: quest_runs quest_runs_content_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_runs
    ADD CONSTRAINT quest_runs_content_version_id_fkey FOREIGN KEY (content_version_id) REFERENCES public.content_versions(id);


--
-- Name: quest_runs quest_runs_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_runs
    ADD CONSTRAINT quest_runs_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: quest_runs quest_runs_quest_definition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quest_runs
    ADD CONSTRAINT quest_runs_quest_definition_id_fkey FOREIGN KEY (quest_definition_id) REFERENCES public.quest_definitions(id);


--
-- Name: race_cup_claims race_cup_claims_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_cup_claims
    ADD CONSTRAINT race_cup_claims_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: race_cup_claims race_cup_claims_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_cup_claims
    ADD CONSTRAINT race_cup_claims_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: race_season_results race_season_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_season_results
    ADD CONSTRAINT race_season_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: race_season_results race_season_results_season_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_season_results
    ADD CONSTRAINT race_season_results_season_id_fkey FOREIGN KEY (season_id) REFERENCES public.race_seasons(id);


--
-- Name: racing_agent_results racing_agent_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_results
    ADD CONSTRAINT racing_agent_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_agent_turns racing_agent_turns_holder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_turns
    ADD CONSTRAINT racing_agent_turns_holder_id_fkey FOREIGN KEY (holder_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: racing_agent_turns racing_agent_turns_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_agent_turns
    ADD CONSTRAINT racing_agent_turns_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_car_builds racing_car_builds_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_car_builds
    ADD CONSTRAINT racing_car_builds_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_daily_settlements racing_daily_settlements_winner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_daily_settlements
    ADD CONSTRAINT racing_daily_settlements_winner_id_fkey FOREIGN KEY (winner_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: racing_profiles racing_profiles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_profiles
    ADD CONSTRAINT racing_profiles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_race_tickets racing_race_tickets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_race_tickets
    ADD CONSTRAINT racing_race_tickets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_results racing_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_results
    ADD CONSTRAINT racing_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_reward_vehicles racing_reward_vehicles_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_reward_vehicles
    ADD CONSTRAINT racing_reward_vehicles_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: racing_reward_vehicles racing_reward_vehicles_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_reward_vehicles
    ADD CONSTRAINT racing_reward_vehicles_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_reward_vehicles racing_reward_vehicles_player_id_reward_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_reward_vehicles
    ADD CONSTRAINT racing_reward_vehicles_player_id_reward_code_fkey FOREIGN KEY (player_id, reward_code) REFERENCES public.racing_rewards(player_id, code) ON DELETE CASCADE;


--
-- Name: racing_rewards racing_rewards_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_rewards
    ADD CONSTRAINT racing_rewards_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_season_results racing_season_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_season_results
    ADD CONSTRAINT racing_season_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: racing_season_results racing_season_results_season_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_season_results
    ADD CONSTRAINT racing_season_results_season_fkey FOREIGN KEY (season) REFERENCES public.racing_seasons(id);


--
-- Name: racing_seasons racing_seasons_badge_season_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_seasons
    ADD CONSTRAINT racing_seasons_badge_season_id_fkey FOREIGN KEY (badge_season_id) REFERENCES public.race_seasons(id);


--
-- Name: racing_xp racing_xp_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.racing_xp
    ADD CONSTRAINT racing_xp_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: retired_design_custody retired_design_custody_custodian_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retired_design_custody
    ADD CONSTRAINT retired_design_custody_custodian_player_id_fkey FOREIGN KEY (custodian_player_id) REFERENCES public.players(id);


--
-- Name: retired_design_custody retired_design_custody_original_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.retired_design_custody
    ADD CONSTRAINT retired_design_custody_original_player_id_fkey FOREIGN KEY (original_player_id) REFERENCES public.players(id);


--
-- Name: reward_campaigns reward_campaigns_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reward_campaigns
    ADD CONSTRAINT reward_campaigns_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.players(id);


--
-- Name: reward_campaigns reward_campaigns_run_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reward_campaigns
    ADD CONSTRAINT reward_campaigns_run_by_fkey FOREIGN KEY (run_by) REFERENCES public.players(id);


--
-- Name: richest_title richest_title_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.richest_title
    ADD CONSTRAINT richest_title_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE SET NULL;


--
-- Name: road_race_tickets road_race_tickets_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_race_tickets
    ADD CONSTRAINT road_race_tickets_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: road_races road_races_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_races
    ADD CONSTRAINT road_races_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: road_races road_races_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.road_races
    ADD CONSTRAINT road_races_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: sanctions sanctions_issued_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES public.players(id);


--
-- Name: sanctions sanctions_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: sanctions sanctions_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.player_reports(id);


--
-- Name: sanctions sanctions_revoked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanctions
    ADD CONSTRAINT sanctions_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES public.players(id);


--
-- Name: sea_fish_catches sea_fish_catches_aquarium_space_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sea_fish_catches
    ADD CONSTRAINT sea_fish_catches_aquarium_space_id_fkey FOREIGN KEY (aquarium_space_id) REFERENCES public.space_instances(id);


--
-- Name: sea_fish_catches sea_fish_catches_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sea_fish_catches
    ADD CONSTRAINT sea_fish_catches_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: sea_fish_catches sea_fish_catches_species_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sea_fish_catches
    ADD CONSTRAINT sea_fish_catches_species_code_fkey FOREIGN KEY (species_code) REFERENCES public.fish_species(code);


--
-- Name: sea_fish_catches sea_fish_catches_trip_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sea_fish_catches
    ADD CONSTRAINT sea_fish_catches_trip_id_fkey FOREIGN KEY (trip_id) REFERENCES public.fishing_boat_trips(id);


--
-- Name: server_design_custodian server_design_custodian_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_design_custodian
    ADD CONSTRAINT server_design_custodian_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);


--
-- Name: server_design_custodian server_design_custodian_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_design_custodian
    ADD CONSTRAINT server_design_custodian_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: site_contributions site_contributions_site_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_contributions
    ADD CONSTRAINT site_contributions_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.site_progress(site_id);


--
-- Name: soccer_match_results soccer_match_results_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.soccer_match_results
    ADD CONSTRAINT soccer_match_results_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: space_instances space_instances_property_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_instances
    ADD CONSTRAINT space_instances_property_asset_id_fkey FOREIGN KEY (property_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: space_invitations space_invitations_space_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_invitations
    ADD CONSTRAINT space_invitations_space_id_fkey FOREIGN KEY (space_id) REFERENCES public.space_instances(id);


--
-- Name: space_visit_grants space_visit_grants_invitation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_visit_grants
    ADD CONSTRAINT space_visit_grants_invitation_id_fkey FOREIGN KEY (invitation_id) REFERENCES public.space_invitations(id);


--
-- Name: space_visit_grants space_visit_grants_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_visit_grants
    ADD CONSTRAINT space_visit_grants_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: space_visit_grants space_visit_grants_space_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.space_visit_grants
    ADD CONSTRAINT space_visit_grants_space_id_fkey FOREIGN KEY (space_id) REFERENCES public.space_instances(id);


--
-- Name: spring_session_attributes spring_session_attributes_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spring_session_attributes
    ADD CONSTRAINT spring_session_attributes_fk FOREIGN KEY (session_primary_id) REFERENCES public.spring_session(primary_id) ON DELETE CASCADE;


--
-- Name: survival_daily_bonus survival_daily_bonus_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_daily_bonus
    ADD CONSTRAINT survival_daily_bonus_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: survival_daily_bonus survival_daily_bonus_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_daily_bonus
    ADD CONSTRAINT survival_daily_bonus_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.survival_runs(id);


--
-- Name: survival_run_players survival_run_players_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_run_players
    ADD CONSTRAINT survival_run_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: survival_run_players survival_run_players_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.survival_run_players
    ADD CONSTRAINT survival_run_players_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.survival_runs(id);


--
-- Name: ticket_notes ticket_notes_author_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_notes
    ADD CONSTRAINT ticket_notes_author_player_id_fkey FOREIGN KEY (author_player_id) REFERENCES public.players(id);


--
-- Name: ticket_notes ticket_notes_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_notes
    ADD CONSTRAINT ticket_notes_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.feedback_tickets(id);


--
-- Name: upkeep_settlements upkeep_settlements_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upkeep_settlements
    ADD CONSTRAINT upkeep_settlements_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: upkeep_settlements upkeep_settlements_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upkeep_settlements
    ADD CONSTRAINT upkeep_settlements_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: uploaded_files uploaded_files_uploader_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploaded_files
    ADD CONSTRAINT uploaded_files_uploader_player_id_fkey FOREIGN KEY (uploader_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_customization_artifacts vehicle_customization_artifacts_customization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_artifacts
    ADD CONSTRAINT vehicle_customization_artifacts_customization_id_fkey FOREIGN KEY (customization_id) REFERENCES public.vehicle_customizations(id) ON DELETE CASCADE;


--
-- Name: vehicle_customization_artifacts vehicle_customization_artifacts_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_artifacts
    ADD CONSTRAINT vehicle_customization_artifacts_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.uploaded_files(id);


--
-- Name: vehicle_customization_snapshots vehicle_customization_snapshots_customization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_snapshots
    ADD CONSTRAINT vehicle_customization_snapshots_customization_id_fkey FOREIGN KEY (customization_id) REFERENCES public.vehicle_customizations(id) ON DELETE SET NULL;


--
-- Name: vehicle_customization_snapshots vehicle_customization_snapshots_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customization_snapshots
    ADD CONSTRAINT vehicle_customization_snapshots_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_customizations vehicle_customizations_license_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT vehicle_customizations_license_id_fkey FOREIGN KEY (license_id) REFERENCES public.design_licenses(id);


--
-- Name: vehicle_customizations vehicle_customizations_owner_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT vehicle_customizations_owner_player_id_fkey FOREIGN KEY (owner_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_customizations vehicle_customizations_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_customizations
    ADD CONSTRAINT vehicle_customizations_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id) ON DELETE CASCADE;


--
-- Name: vehicle_durability vehicle_durability_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_durability
    ADD CONSTRAINT vehicle_durability_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id) ON DELETE CASCADE;


--
-- Name: vehicle_image_job_results vehicle_image_job_results_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_job_results
    ADD CONSTRAINT vehicle_image_job_results_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.vehicle_image_jobs(id) ON DELETE CASCADE;


--
-- Name: vehicle_image_jobs vehicle_image_jobs_request_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_jobs
    ADD CONSTRAINT vehicle_image_jobs_request_operation_id_fkey FOREIGN KEY (request_operation_id) REFERENCES public.business_operations(id);


--
-- Name: vehicle_image_jobs vehicle_image_jobs_requester_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_jobs
    ADD CONSTRAINT vehicle_image_jobs_requester_player_id_fkey FOREIGN KEY (requester_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_image_jobs vehicle_image_jobs_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_jobs
    ADD CONSTRAINT vehicle_image_jobs_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: vehicle_image_jobs vehicle_image_jobs_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_image_jobs
    ADD CONSTRAINT vehicle_image_jobs_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: vehicle_input_corrections vehicle_input_corrections_output_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_corrections
    ADD CONSTRAINT vehicle_input_corrections_output_file_id_fkey FOREIGN KEY (output_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: vehicle_input_corrections vehicle_input_corrections_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_corrections
    ADD CONSTRAINT vehicle_input_corrections_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id);


--
-- Name: vehicle_input_corrections vehicle_input_corrections_source_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_input_corrections
    ADD CONSTRAINT vehicle_input_corrections_source_file_id_fkey FOREIGN KEY (source_file_id) REFERENCES public.uploaded_files(id);


--
-- Name: vehicle_instances vehicle_instances_model_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT vehicle_instances_model_code_fkey FOREIGN KEY (model_code) REFERENCES public.vehicle_models(model_code);


--
-- Name: vehicle_instances vehicle_instances_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT vehicle_instances_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: vehicle_instances vehicle_instances_procedural_creator_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT vehicle_instances_procedural_creator_player_id_fkey FOREIGN KEY (procedural_creator_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_instances vehicle_instances_vehicle_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_instances
    ADD CONSTRAINT vehicle_instances_vehicle_template_id_fkey FOREIGN KEY (vehicle_template_id) REFERENCES public.vehicle_templates(id);


--
-- Name: vehicle_listings vehicle_listings_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_listings
    ADD CONSTRAINT vehicle_listings_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_listings vehicle_listings_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_listings
    ADD CONSTRAINT vehicle_listings_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: vehicle_models vehicle_models_body_class_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_models
    ADD CONSTRAINT vehicle_models_body_class_fkey FOREIGN KEY (body_class) REFERENCES public.vehicle_body_classes(code);


--
-- Name: vehicle_models vehicle_models_grade_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_models
    ADD CONSTRAINT vehicle_models_grade_code_fkey FOREIGN KEY (grade_code) REFERENCES public.vehicle_grades(code);


--
-- Name: vehicle_templates vehicle_templates_template_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_templates
    ADD CONSTRAINT vehicle_templates_template_item_id_fkey FOREIGN KEY (template_item_id) REFERENCES public.item_definitions(id);


--
-- Name: vehicle_trades vehicle_trades_business_operation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_business_operation_id_fkey FOREIGN KEY (business_operation_id) REFERENCES public.business_operations(id);


--
-- Name: vehicle_trades vehicle_trades_buyer_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_buyer_player_id_fkey FOREIGN KEY (buyer_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_trades vehicle_trades_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.vehicle_listings(id);


--
-- Name: vehicle_trades vehicle_trades_purchased_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_purchased_vehicle_asset_id_fkey FOREIGN KEY (purchased_vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: vehicle_trades vehicle_trades_seller_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES public.players(id);


--
-- Name: vehicle_trades vehicle_trades_vehicle_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_trades
    ADD CONSTRAINT vehicle_trades_vehicle_asset_id_fkey FOREIGN KEY (vehicle_asset_id) REFERENCES public.owned_assets(id);


--
-- Name: vehicle_wear_events vehicle_wear_events_owned_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_wear_events
    ADD CONSTRAINT vehicle_wear_events_owned_asset_id_fkey FOREIGN KEY (owned_asset_id) REFERENCES public.owned_assets(id) ON DELETE SET NULL;


--
-- Name: vehicle_wear_events vehicle_wear_events_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_wear_events
    ADD CONSTRAINT vehicle_wear_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: world_spot_reservations world_spot_reservations_player_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.world_spot_reservations
    ADD CONSTRAINT world_spot_reservations_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;


--
-- Name: world_spot_reservations world_spot_reservations_spot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.world_spot_reservations
    ADD CONSTRAINT world_spot_reservations_spot_id_fkey FOREIGN KEY (spot_id) REFERENCES public.activity_spots(id) ON DELETE CASCADE;


--
-- Name: worlds worlds_content_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worlds
    ADD CONSTRAINT worlds_content_version_id_fkey FOREIGN KEY (content_version_id) REFERENCES public.content_versions(id);


--
-- Name: SCHEMA admin_ro; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA admin_ro TO admin_readonly;


--
-- Name: TABLE accounts; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.accounts TO admin_readonly;


--
-- Name: TABLE admin_actions; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.admin_actions TO admin_readonly;


--
-- Name: TABLE auth_identities; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.auth_identities TO admin_readonly;


--
-- Name: TABLE business_operations; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.business_operations TO admin_readonly;


--
-- Name: TABLE campaign_recipients; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.campaign_recipients TO admin_readonly;


--
-- Name: TABLE coin_transactions; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.coin_transactions TO admin_readonly;


--
-- Name: TABLE content_reports; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.content_reports TO admin_readonly;


--
-- Name: TABLE daily_metrics; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.daily_metrics TO admin_readonly;


--
-- Name: TABLE drawn_vehicles; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.drawn_vehicles TO admin_readonly;


--
-- Name: TABLE feedback_tickets; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.feedback_tickets TO admin_readonly;


--
-- Name: TABLE generation_jobs; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.generation_jobs TO admin_readonly;


--
-- Name: TABLE minigame_runs; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.minigame_runs TO admin_readonly;


--
-- Name: TABLE npc_reports; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.npc_reports TO admin_readonly;


--
-- Name: TABLE place_visits; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.place_visits TO admin_readonly;


--
-- Name: TABLE play_sessions; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.play_sessions TO admin_readonly;


--
-- Name: TABLE player_reports; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.player_reports TO admin_readonly;


--
-- Name: TABLE players; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.players TO admin_readonly;


--
-- Name: TABLE presence_snapshots; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.presence_snapshots TO admin_readonly;


--
-- Name: TABLE reward_campaigns; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.reward_campaigns TO admin_readonly;


--
-- Name: TABLE sanctions; Type: ACL; Schema: admin_ro; Owner: -
--

GRANT SELECT ON TABLE admin_ro.sanctions TO admin_readonly;


--
-- PostgreSQL database dump complete
--

\unrestrict zP5EoqsjOGUWNNGXRRmKz13vbQJTgKFbFOBuooz8lDmIitXPEAYZ6ZzUnkorzwz

