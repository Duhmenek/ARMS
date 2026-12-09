-- ============================================================================
-- ARMS — Supabase / PostgreSQL schema (project nneceskakslzcqqtzpyn)
-- Generated for migration from local SQLite (data/arms.db).
-- Idempotent: safe to re-run (CREATE IF NOT EXISTS + ON CONFLICT DO NOTHING).
-- All timestamps are TEXT in SQLite's UTC format 'YYYY-MM-DD HH:MM:SS' to
-- preserve exact behavior of the application.
-- ============================================================================

-- ---------------------------------------------------------------- users -----
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  username text NOT NULL UNIQUE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('management','custodian','encoder','admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','approved','inactive','pending')),
  role_title text NOT NULL,
  department text NOT NULL DEFAULT '',
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- ------------------------------------------------------------- sessions -----
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at text NOT NULL,
  last_seen_at text NOT NULL DEFAULT '1970-01-01 00:00:00'
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

-- ----------------------------------------------------- storage_locations ----
CREATE TABLE IF NOT EXISTS storage_locations (
  id text PRIMARY KEY,
  zone text NOT NULL,
  shelf text NOT NULL,
  folder text NOT NULL,
  max_capacity integer NOT NULL DEFAULT 1 CHECK (max_capacity > 0),
  track_type text NOT NULL DEFAULT 'Inbound' CHECK (track_type IN ('Inbound','Outbound')),
  UNIQUE (zone, shelf, folder)
);

-- -------------------------------------------------------------- records -----
CREATE TABLE IF NOT EXISTS records (
  id text PRIMARY KEY,
  arms_ref text NOT NULL UNIQUE,
  transaction_type text NOT NULL,
  material_doc text NOT NULL DEFAULT '',
  delivery_po text NOT NULL DEFAULT '',
  gr_date text NOT NULL DEFAULT '',
  material_number text NOT NULL DEFAULT '',
  material_description text NOT NULL DEFAULT '',
  vendor_site_number text NOT NULL DEFAULT '',
  vam_number text NOT NULL DEFAULT '',
  freight_order text NOT NULL DEFAULT '',
  num_packages integer NOT NULL DEFAULT 0,
  operator text NOT NULL DEFAULT '',
  encoder text NOT NULL DEFAULT '',
  checker text NOT NULL DEFAULT '',
  plate_number text NOT NULL DEFAULT '',
  location_id text REFERENCES storage_locations(id),
  location_code text NOT NULL DEFAULT '',
  retention_date text NOT NULL DEFAULT '',
  retention_status text NOT NULL DEFAULT 'Active',
  remarks text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Available' CHECK (status IN ('Available','Borrowed','Pending')),
  archive_status text NOT NULL DEFAULT '',
  vendor_site_no text NOT NULL DEFAULT '',
  archive_year integer,
  archive_month integer,
  archive_week integer,
  file_sequence integer,
  month_bin_status text NOT NULL DEFAULT 'Open',
  physical_status text NOT NULL DEFAULT 'Stored',
  physical_staff_name text,
  physical_borrowed_at text,
  physical_returned_at text,
  physical_borrow_notes text NOT NULL DEFAULT '',
  assigned_custodian text NOT NULL DEFAULT '',
  custodian text NOT NULL DEFAULT '',
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS records_search ON records(arms_ref, transaction_type, status, gr_date);
CREATE UNIQUE INDEX IF NOT EXISTS records_bin_slot_unique
  ON records(location_id, archive_year, archive_month, archive_week, file_sequence)
  WHERE location_id IS NOT NULL AND archive_year IS NOT NULL AND archive_month IS NOT NULL
    AND archive_week IS NOT NULL AND file_sequence IS NOT NULL;

-- ---------------------------------------------------- month_bin_archives ----
CREATE TABLE IF NOT EXISTS month_bin_archives (
  location_id text NOT NULL REFERENCES storage_locations(id) ON DELETE CASCADE,
  archive_year integer NOT NULL,
  archive_month integer NOT NULL,
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Archived')),
  file_count integer NOT NULL DEFAULT 0,
  archived_at text,
  PRIMARY KEY (location_id, archive_year, archive_month)
);

-- ------------------------------------------------------- record_batches -----
CREATE TABLE IF NOT EXISTS record_batches (
  id text PRIMARY KEY,
  record_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  batch_code text NOT NULL DEFAULT '',
  prod_date text NOT NULL DEFAULT '',
  exp_date text NOT NULL DEFAULT '',
  quantity text NOT NULL DEFAULT '',
  block_side text NOT NULL DEFAULT '',
  row_number integer,
  sap text NOT NULL DEFAULT '',
  pl_coi text NOT NULL DEFAULT ''
);

-- ----------------------------------------------------------- log_counts -----
CREATE TABLE IF NOT EXISTS log_counts (
  id text PRIMARY KEY,
  date text NOT NULL,
  inbound integer NOT NULL DEFAULT 0,
  outbound integer NOT NULL DEFAULT 0,
  scrap integer NOT NULL DEFAULT 0,
  inventory integer NOT NULL DEFAULT 0,
  rh_temp integer NOT NULL DEFAULT 0,
  rack_inspections integer NOT NULL DEFAULT 0,
  mhe_pre_ops integer NOT NULL DEFAULT 0,
  submitted_by text NOT NULL,
  user_id text REFERENCES users(id),
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- ---------------------------------------------------------- log_entries -----
-- Includes all columns referenced by the application, including the Outbound
-- Activity Report fields (loading_time_s .. validated_by) that predate this
-- migration in server code.
CREATE TABLE IF NOT EXISTS log_entries (
  id text PRIMARY KEY,
  unique_code text NOT NULL UNIQUE,
  transaction_type text NOT NULL,
  material_document text NOT NULL DEFAULT '',
  po text NOT NULL DEFAULT '',
  material_number text NOT NULL DEFAULT '',
  operator text NOT NULL DEFAULT '',
  gr_date text NOT NULL DEFAULT '',
  vam_number text NOT NULL DEFAULT '',
  plate_number text NOT NULL DEFAULT '',
  material_description text NOT NULL DEFAULT '',
  dr_inv_number text NOT NULL DEFAULT '',
  pro_number text NOT NULL DEFAULT '',
  storage_location_id text REFERENCES storage_locations(id),
  inspection_material_condition text,
  inspection_truck_cv_condition text,
  inspection_no_infestation text,
  inspection_truck_cv_odor text,
  inspection_truck_cv_seal text,
  delivery_truck_gate_in text,
  delivery_truck_unloading_start text,
  delivery_truck_unloading_end text,
  delivery_truck_dwell_minutes integer,
  batch_details text NOT NULL DEFAULT '{"left":[],"right":[]}',
  breakdown_data text NOT NULL DEFAULT '{"left":{},"right":{}}',
  remarks text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Pre-Print',
  archived_at text,
  created_by text NOT NULL REFERENCES users(id),
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  outbound_to text NOT NULL DEFAULT '',
  trucker text NOT NULL DEFAULT '',
  driver text NOT NULL DEFAULT '',
  helper text NOT NULL DEFAULT '',
  si_number text NOT NULL DEFAULT '',
  seal_number text NOT NULL DEFAULT '',
  outbound_number text NOT NULL DEFAULT '',
  type_of_movement text NOT NULL DEFAULT 'OUTBOUND',
  starting_time text NOT NULL DEFAULT '',
  time_finished text NOT NULL DEFAULT '',
  cargo_type text NOT NULL DEFAULT '',
  checked_by text NOT NULL DEFAULT '',
  verified_by text NOT NULL DEFAULT '',
  received_by text NOT NULL DEFAULT '',
  item_rows text NOT NULL DEFAULT '[]',
  vendor_site_number text NOT NULL DEFAULT '',
  destination text NOT NULL DEFAULT '',
  shipping_line text NOT NULL DEFAULT '',
  van_plate_number text NOT NULL DEFAULT '',
  cy_location text NOT NULL DEFAULT '',
  van_type text NOT NULL DEFAULT 'WV',
  fo_number text NOT NULL DEFAULT '',
  activity_type text NOT NULL DEFAULT 'STRIPPING/UNLOADING',
  van_truck_before text NOT NULL DEFAULT '',
  van_truck_after text NOT NULL DEFAULT '',
  material_condition_check text NOT NULL DEFAULT '',
  pallet_truck_condition text NOT NULL DEFAULT '',
  corrective_action text NOT NULL DEFAULT '',
  loading_time_s text NOT NULL DEFAULT '',
  loading_time_f text NOT NULL DEFAULT '',
  trucker_rep text NOT NULL DEFAULT '',
  trucker_rep_date text NOT NULL DEFAULT '',
  trucker_rep_time text NOT NULL DEFAULT '',
  picked_by text NOT NULL DEFAULT '',
  counted_checked_by text NOT NULL DEFAULT '',
  loaded_by text NOT NULL DEFAULT '',
  validated_by text NOT NULL DEFAULT ''
);

-- ------------------------------------------------------- borrow_requests ----
CREATE TABLE IF NOT EXISTS borrow_requests (
  id text PRIMARY KEY,
  transaction_series text NOT NULL UNIQUE,
  arms_ref text NOT NULL,
  record_id text REFERENCES records(id) ON DELETE SET NULL,
  family_name text NOT NULL,
  given_name text NOT NULL,
  designation text NOT NULL,
  purpose text NOT NULL,
  request_date text NOT NULL,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected','Returned')),
  approved_by text,
  approved_by_id text REFERENCES users(id),
  approved_date text,
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- -------------------------------------------------------- notifications -----
CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  title text NOT NULL,
  message text NOT NULL,
  transaction_series text NOT NULL DEFAULT '',
  arms_ref text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Pending',
  is_read integer NOT NULL DEFAULT 0,
  is_starred integer NOT NULL DEFAULT 0,
  borrow_request_id text REFERENCES borrow_requests(id) ON DELETE CASCADE,
  borrower_name text,
  designation text,
  purpose text,
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- -------------------------------------------------------- activity_logs -----
CREATE TABLE IF NOT EXISTS activity_logs (
  id text PRIMARY KEY,
  type text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  arms_ref text,
  user_name text NOT NULL,
  user_email text,
  user_id text REFERENCES users(id),
  status_badge text,
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- ------------------------------------------------------ dropdown_options ----
CREATE TABLE IF NOT EXISTS dropdown_options (
  id text PRIMARY KEY,
  category text NOT NULL,
  value text NOT NULL,
  paired_value text NOT NULL DEFAULT '',
  created_at text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  UNIQUE (category, value)
);

-- ---------------------------------------------- unique_code_counters --------
CREATE TABLE IF NOT EXISTS unique_code_counters (
  code_year integer NOT NULL, code_month integer NOT NULL, code_week integer NOT NULL,
  counter integer NOT NULL DEFAULT 0 CHECK (counter BETWEEN 0 AND 99999),
  PRIMARY KEY (code_year, code_month, code_week)
);

CREATE TABLE IF NOT EXISTS log_code_counters (
  code_year integer NOT NULL, code_month integer NOT NULL, code_week integer NOT NULL,
  counter integer NOT NULL DEFAULT 0 CHECK (counter BETWEEN 0 AND 99999),
  PRIMARY KEY (code_year, code_month, code_week)
);

-- ------------------------------------------------------ material_master -----
CREATE TABLE IF NOT EXISTS material_master (
  material_number text PRIMARY KEY,
  material_description text NOT NULL
);

-- ============================================================================
-- Row Level Security: disabled on every table — the Vercel Serverless
-- Functions use the service role key and enforce authorization themselves.
-- ============================================================================
ALTER TABLE users DISABLE ROW LEVEL SECURITY;
ALTER TABLE sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE storage_locations DISABLE ROW LEVEL SECURITY;
ALTER TABLE records DISABLE ROW LEVEL SECURITY;
ALTER TABLE month_bin_archives DISABLE ROW LEVEL SECURITY;
ALTER TABLE record_batches DISABLE ROW LEVEL SECURITY;
ALTER TABLE log_counts DISABLE ROW LEVEL SECURITY;
ALTER TABLE log_entries DISABLE ROW LEVEL SECURITY;
ALTER TABLE borrow_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE notifications DISABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs DISABLE ROW LEVEL SECURITY;
ALTER TABLE dropdown_options DISABLE ROW LEVEL SECURITY;
ALTER TABLE unique_code_counters DISABLE ROW LEVEL SECURITY;
ALTER TABLE log_code_counters DISABLE ROW LEVEL SECURITY;
ALTER TABLE material_master DISABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Weekly/Monthly BIN capacity (2027 logic): 140 files per week folder,
-- 560 per month BIN, week 1-4, file slot 1-140. Matches the runtime logic
-- in server/index.js (getMaxFilesPerWeek / getMaxFilesPerMonth).
-- ============================================================================
CREATE OR REPLACE FUNCTION enforce_week_capacity() RETURNS trigger AS $$
DECLARE
  week_count integer;
  month_count integer;
BEGIN
  IF NEW.location_id IS NULL OR NEW.archive_year IS NULL OR NEW.archive_month IS NULL OR NEW.archive_week IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.location_id IS NOT DISTINCT FROM NEW.location_id
       AND OLD.archive_year IS NOT DISTINCT FROM NEW.archive_year
       AND OLD.archive_month IS NOT DISTINCT FROM NEW.archive_month
       AND OLD.archive_week IS NOT DISTINCT FROM NEW.archive_week
       AND OLD.file_sequence IS NOT DISTINCT FROM NEW.file_sequence THEN
      RETURN NEW;
    END IF;
    IF OLD.physical_status = 'Borrowed' THEN
      RAISE EXCEPTION 'A borrowed file is locked to its physical BIN slot until returned';
    END IF;
  END IF;
  IF NEW.archive_week < 1 OR NEW.archive_week > 4 THEN
    RAISE EXCEPTION 'Archive week must be between 1 and 4';
  END IF;
  IF NEW.file_sequence IS NOT NULL AND (NEW.file_sequence < 1 OR NEW.file_sequence > 140) THEN
    RAISE EXCEPTION 'File slot must be between 1 and 140';
  END IF;
  SELECT COUNT(*) INTO week_count FROM records
    WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year
      AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week
      AND (TG_OP = 'INSERT' OR id <> OLD.id);
  IF week_count >= 140 THEN
    RAISE EXCEPTION 'Week folder has reached the maximum capacity of 140 files';
  END IF;
  SELECT COUNT(*) INTO month_count FROM records
    WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year
      AND archive_month = NEW.archive_month
      AND (TG_OP = 'INSERT' OR id <> OLD.id);
  IF month_count >= 560 THEN
    RAISE EXCEPTION 'Month Year BIN is archived at 560/560 files';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS records_enforce_week_capacity_insert ON records;
CREATE TRIGGER records_enforce_week_capacity_insert
  BEFORE INSERT ON records
  FOR EACH ROW EXECUTE FUNCTION enforce_week_capacity();

DROP TRIGGER IF EXISTS records_enforce_week_capacity_update ON records;
CREATE TRIGGER records_enforce_week_capacity_update
  BEFORE UPDATE OF location_id, archive_year, archive_month, archive_week, file_sequence ON records
  FOR EACH ROW EXECUTE FUNCTION enforce_week_capacity();

-- ============================================================================
-- Atomic weekly unique-code counter (YYMMWWSSSSS series), ported from
-- nextLogUniqueCode() in server/index.js. Returns the next counter value.
-- ============================================================================
-- Port of nextLogUniqueCode() in server/index.js:
--   1. Seed both counter rows with the max existing series for this prefix
--      (INSERT OR IGNORE semantics -> DO NOTHING if the row already exists).
--   2. Advance the counter by 1, unless it has reached 99999 (the WHERE clause
--      makes the DO UPDATE a no-op and RETURNING yields no row -> error).
--   3. Mirror the same value into log_code_counters.
--   Returns the full 11-character unique code '<prefix><SSSSS>'.
CREATE OR REPLACE FUNCTION next_log_unique_code(p_year integer, p_month integer, p_week integer, p_prefix text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  result integer;
BEGIN
  INSERT INTO unique_code_counters(code_year, code_month, code_week, counter)
  SELECT p_year, p_month, p_week, COALESCE(MAX(s.series), 0) FROM (
    SELECT CAST(substr(unique_code, 7, 5) AS integer) AS series FROM log_entries
      WHERE substr(unique_code, 1, 6) = p_prefix AND length(unique_code) = 11
    UNION ALL
    SELECT CAST(substr(arms_ref, 7, 5) AS integer) AS series FROM records
      WHERE substr(arms_ref, 1, 6) = p_prefix AND length(arms_ref) = 11
  ) s
  ON CONFLICT (code_year, code_month, code_week) DO NOTHING;

  INSERT INTO log_code_counters(code_year, code_month, code_week, counter)
  SELECT p_year, p_month, p_week, COALESCE(MAX(s.series), 0) FROM (
    SELECT CAST(substr(unique_code, 7, 5) AS integer) AS series FROM log_entries
      WHERE substr(unique_code, 1, 6) = p_prefix AND length(unique_code) = 11
    UNION ALL
    SELECT CAST(substr(arms_ref, 7, 5) AS integer) AS series FROM records
      WHERE substr(arms_ref, 1, 6) = p_prefix AND length(arms_ref) = 11
  ) s
  ON CONFLICT (code_year, code_month, code_week) DO NOTHING;

  WITH adv AS (
    INSERT INTO unique_code_counters(code_year, code_month, code_week, counter)
    VALUES (p_year, p_month, p_week, 1)
    ON CONFLICT (code_year, code_month, code_week)
    DO UPDATE SET counter = unique_code_counters.counter + 1
      WHERE unique_code_counters.counter < 99999
    RETURNING counter
  )
  SELECT counter INTO result FROM adv;

  IF result IS NULL OR result > 99999 THEN
    RAISE EXCEPTION 'This year-month-week has reached the 99999 log-entry code limit.';
  END IF;

  UPDATE log_code_counters
    SET counter = result
    WHERE code_year = p_year AND code_month = p_month AND code_week = p_week;

  RETURN p_prefix || lpad(result::text, 5, '0');
END;
$$;
