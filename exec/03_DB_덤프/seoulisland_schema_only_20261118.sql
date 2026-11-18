--
-- PostgreSQL database dump
--

\restrict fRRjbEtmLNqGrvFbDqKtR9nkRS05uTIhJz6aTyjfMctZdOUS05Y09yd10BJkEev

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

\unrestrict fRRjbEtmLNqGrvFbDqKtR9nkRS05uTIhJz6aTyjfMctZdOUS05Y09yd10BJkEev

