-- ============================================================================
-- 2026-12-12 — Record status & state-transition workflow
-- ============================================================================
-- Adds a dedicated `record_status` enum lifecycle next to the legacy text
-- `status` columns (which keep their existing semantics for older consumers):
--
--   pending_posting  -> pending_archive -> archived <-> borrowed
--
-- Transition rules (enforced by trigger, mirrored in API JS):
--   pending_posting -> pending_archive            (post)
--   pending_posting -> archived                   (only when a BIN is assigned)
--   pending_archive -> archived                   (STRICT: BIN required)
--   archived        -> borrowed                   (pull-out)
--   borrowed        -> archived                   (return; BIN required)
--
-- Every insert / status change is audited into `record_status_logs`, which is
-- also the only table in this project that enables Row Level Security.
-- ============================================================================

-- ------------------------------------------------------------ enum type -----
DO $$
BEGIN
  CREATE TYPE record_status AS ENUM ('pending_posting', 'pending_archive', 'archived', 'borrowed');
EXCEPTION
  WHEN duplicate_object THEN NULL; -- already exists (re-run safety)
END $$;

-- --------------------------------------------------------- new columns ------
ALTER TABLE records
  ADD COLUMN IF NOT EXISTS record_status record_status NOT NULL DEFAULT 'pending_posting',
  ADD COLUMN IF NOT EXISTS status_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS status_updated_by text;

ALTER TABLE log_entries
  ADD COLUMN IF NOT EXISTS record_status record_status NOT NULL DEFAULT 'pending_posting',
  ADD COLUMN IF NOT EXISTS status_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS status_updated_by text;

-- ------------------------------------------------------------- backfill -----
-- One-shot (and re-run safe: only touches rows still sitting on the default)
-- mapping of the legacy statuses onto the new lifecycle so existing data starts
-- in the correct stage:
--   log_entries: Pre-Print -> pending_posting, Posted -> pending_archive, Archived -> archived
--   records:     Borrowed/physically out -> borrowed, Archived -> archived, else pending_archive
UPDATE log_entries SET record_status = 'archived'::record_status, status_updated_at = now()
WHERE status = 'Archived' AND record_status = 'pending_posting';

UPDATE log_entries SET record_status = 'pending_archive'::record_status, status_updated_at = now()
WHERE status = 'Posted' AND record_status = 'pending_posting';

UPDATE records SET record_status = 'borrowed'::record_status, status_updated_at = now()
WHERE (physical_status = 'Borrowed' OR status = 'Borrowed') AND record_status = 'pending_posting';

UPDATE records SET record_status = 'archived'::record_status, status_updated_at = now()
WHERE archive_status = 'Archived' AND physical_status <> 'Borrowed' AND status <> 'Borrowed'
  AND record_status = 'pending_posting';

UPDATE records SET record_status = 'pending_archive'::record_status, status_updated_at = now()
WHERE COALESCE(archive_status, '') <> 'Archived' AND physical_status <> 'Borrowed' AND status <> 'Borrowed'
  AND record_status = 'pending_posting';

-- -------------------------------------------------------------- indexes -----
CREATE INDEX IF NOT EXISTS records_record_status_idx ON records (record_status, created_at DESC);
CREATE INDEX IF NOT EXISTS log_entries_record_status_idx ON log_entries (record_status, created_at DESC);

-- ------------------------------------------------------- audit log table ----
CREATE TABLE IF NOT EXISTS record_status_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id text NOT NULL,
  unique_code text NOT NULL DEFAULT '',
  old_status record_status,
  new_status record_status NOT NULL,
  bin_id text,
  changed_by text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS record_status_logs_record_idx ON record_status_logs (record_id, created_at DESC);

-- ------------------------------------------------------- trigger functions --
-- True when a designated storage BIN is assigned on the NEW row. Handles both
-- tables (records: location_id/location_code, log_entries: storage_location_id)
-- and also honours a legacy free-text bin code column when present.
CREATE OR REPLACE FUNCTION arms_record_bin_assigned() RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF TG_TABLE_NAME = 'records' THEN
    RETURN NEW.location_id IS NOT NULL
      OR COALESCE(NEW.location_code, '') <> ''
      OR (EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = TG_TABLE_SCHEMA AND table_name = 'records' AND column_name = 'bin_code')
          AND COALESCE(NEW.bin_code, '') <> '');
  END IF;
  RETURN NEW.storage_location_id IS NOT NULL
    OR (EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = TG_TABLE_SCHEMA AND table_name = 'log_entries' AND column_name = 'bin_code')
        AND COALESCE(NEW.bin_code, '') <> '');
END;
$$;

-- BEFORE UPDATE: validate the lifecycle transition and stamp status_updated_at.
CREATE OR REPLACE FUNCTION enforce_record_status_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  from_status record_status;
  to_status   record_status;
  bin_assigned boolean;
BEGIN
  from_status := COALESCE(OLD.record_status, 'pending_posting');
  to_status   := COALESCE(NEW.record_status, from_status);
  NEW.record_status := to_status;

  -- No lifecycle change: leave the row untouched (cheap path for every
  -- ordinary column update such as borrow flags, remarks, heartbeats...).
  IF to_status = from_status THEN
    RETURN NEW;
  END IF;

  bin_assigned := arms_record_bin_assigned();

  IF from_status = 'pending_posting' THEN
    IF to_status = 'pending_archive' THEN
      NULL; -- post: allowed
    ELSIF to_status = 'archived' THEN
      IF NOT bin_assigned THEN
        RAISE EXCEPTION 'Cannot archive file: please assign a designated storage BIN first.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid status transition: % -> %', from_status, to_status;
    END IF;
  ELSIF from_status = 'pending_archive' THEN
    IF to_status = 'archived' THEN
      IF NOT bin_assigned THEN
        RAISE EXCEPTION 'Cannot archive file: please assign a designated storage BIN first.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid status transition: % -> %', from_status, to_status;
    END IF;
  ELSIF from_status = 'archived' THEN
    IF to_status = 'borrowed' THEN
      NULL; -- pull-out: allowed
    ELSE
      RAISE EXCEPTION 'Invalid status transition: % -> %', from_status, to_status;
    END IF;
  ELSIF from_status = 'borrowed' THEN
    IF to_status = 'archived' THEN
      IF NOT bin_assigned THEN
        RAISE EXCEPTION 'Cannot archive file: please assign a designated storage BIN first.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid status transition: % -> %', from_status, to_status;
    END IF;
  END IF;

  NEW.status_updated_at := now();
  RETURN NEW;
END;
$$;

-- AFTER INSERT OR UPDATE: audit every insert and every record_status change.
-- (On INSERT, OLD is a null row so OLD.record_status IS DISTINCT FROM
--  NEW.record_status evaluates TRUE — one WHEN clause covers both events.)
CREATE OR REPLACE FUNCTION log_record_status_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  src_unique text;
  src_bin    text;
BEGIN
  IF TG_TABLE_NAME = 'records' THEN
    src_unique := NEW.arms_ref;
    src_bin    := NEW.location_id;
  ELSE
    src_unique := NEW.unique_code;
    src_bin    := NEW.storage_location_id;
  END IF;

  INSERT INTO record_status_logs (record_id, unique_code, old_status, new_status, bin_id, changed_by)
  VALUES (
    NEW.id,
    COALESCE(src_unique, ''),
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.record_status END,
    NEW.record_status,
    src_bin,
    NEW.status_updated_by
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS records_enforce_record_status_transition ON records;
CREATE TRIGGER records_enforce_record_status_transition
  BEFORE UPDATE ON records
  FOR EACH ROW EXECUTE FUNCTION enforce_record_status_transition();

DROP TRIGGER IF EXISTS records_log_record_status ON records;
CREATE TRIGGER records_log_record_status
  AFTER INSERT OR UPDATE ON records
  FOR EACH ROW
  WHEN (OLD.record_status IS DISTINCT FROM NEW.record_status)
  EXECUTE FUNCTION log_record_status_change();

DROP TRIGGER IF EXISTS log_entries_enforce_record_status_transition ON log_entries;
CREATE TRIGGER log_entries_enforce_record_status_transition
  BEFORE UPDATE ON log_entries
  FOR EACH ROW EXECUTE FUNCTION enforce_record_status_transition();

DROP TRIGGER IF EXISTS log_entries_log_record_status ON log_entries;
CREATE TRIGGER log_entries_log_record_status
  AFTER INSERT OR UPDATE ON log_entries
  FOR EACH ROW
  WHEN (OLD.record_status IS DISTINCT FROM NEW.record_status)
  EXECUTE FUNCTION log_record_status_change();

-- ------------------------------------------------------------------- RLS ----
-- The only RLS-enabled table in the project (service role still bypasses RLS
-- for the API; policies cover direct authenticated client access).
ALTER TABLE record_status_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS record_status_logs_select ON record_status_logs;
CREATE POLICY record_status_logs_select ON record_status_logs
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS record_status_logs_insert ON record_status_logs;
CREATE POLICY record_status_logs_insert ON record_status_logs
  FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS record_status_logs_update ON record_status_logs;
CREATE POLICY record_status_logs_update ON record_status_logs
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (new_status IN ('pending_posting', 'pending_archive', 'archived', 'borrowed'));
