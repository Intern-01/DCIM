-- =====================================================================
-- DCIM database schema (PostgreSQL 18). Source of truth: DCIM_Build_Plan.md section 3.
-- Loaded by scripts/reset-db.ps1 into `dcim` and `dcim_test`; the test project
-- loads it into `dcim_test` itself. No EF migrations: change the schema here.
-- Conventions: snake_case; id bigint identity; created_at/updated_at timestamptz;
-- enums are text + CHECK.
-- =====================================================================

-- ---------- Locations and users ----------
CREATE TABLE locations (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code                   text NOT NULL,
  name                   text NOT NULL UNIQUE,
  level                  text NOT NULL CHECK (level IN ('site','building','floor','room')),
  parent_id              bigint REFERENCES locations(id),
  space_type             text NOT NULL DEFAULT 'other' CHECK (space_type IN ('white','grey','other')),
  can_contain_assets     boolean NOT NULL DEFAULT false,
  timezone               text NOT NULL DEFAULT 'Asia/Singapore',
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  country                text,
  street                 text,
  city                   text,
  state                  text,
  postal_code            text,
  latitude               double precision,
  longitude              double precision,
  area_m2                double precision,
  length_m               double precision,
  width_m                double precision,
  raised_floor_height_m  double precision,
  power_capacity_kw      double precision,
  cooling_capacity_kw    double precision,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz,
  UNIQUE NULLS NOT DISTINCT (parent_id, code)
);
CREATE INDEX ix_locations_parent ON locations(parent_id);

CREATE TABLE users (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username       text NOT NULL UNIQUE,
  full_name      text,
  email          text,
  mobile         text,
  password_hash  text,
  role           text NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','editor','viewer')),
  is_active      boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  must_change_password boolean NOT NULL DEFAULT false,
  failed_logins  integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  password_changed_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz
);

-- No rows for a user = access to all sites.
CREATE TABLE user_location_scopes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id  bigint NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz,
  UNIQUE (user_id, location_id)
);

CREATE TABLE rows (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id     bigint NOT NULL REFERENCES locations(id),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz,
  UNIQUE (room_id, name)
);

-- ---------- Models library ----------
CREATE TABLE makes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz
);

CREATE TABLE models (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  make_id              bigint NOT NULL REFERENCES makes(id),
  name                 text NOT NULL,
  part_number          text,
  item_class           text NOT NULL CHECK (item_class IN ('cabinet','server','network','storage','rack_pdu','floor_pdu','ups','generator','crac','sensor','passive')),
  mounting             text NOT NULL DEFAULT 'none' CHECK (mounting IN ('rackable','zero_u','shelf','free_standing','none')),
  ru_height            integer CHECK (ru_height IS NULL OR ru_height BETWEEN 0 AND 60),
  full_depth           boolean NOT NULL DEFAULT false,
  height_mm            double precision,
  width_mm             double precision,
  depth_mm             double precision,
  weight_kg            double precision,
  nameplate_w          double precision,
  typical_w            double precision,
  psu_count            integer,
  total_u              integer,
  end_of_life          date,
  front_image_path     text,
  rear_image_path      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz,
  UNIQUE (make_id, name)
);

CREATE TABLE model_point_templates (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model_id          bigint NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  name              text NOT NULL,
  role              text NOT NULL DEFAULT 'other',
  address           text NOT NULL,
  data_type         text NOT NULL CHECK (data_type IN ('int16','uint16','int32','uint32','float32','counter','gauge','real','enum')),
  scale             double precision NOT NULL DEFAULT 1,
  "offset"          double precision NOT NULL DEFAULT 0,
  unit              text,
  default_low       double precision,
  default_high      double precision,
  default_severity  text CHECK (default_severity IS NULL OR default_severity IN ('critical','warning')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz
);
CREATE INDEX ix_model_point_templates_model ON model_point_templates(model_id);

CREATE TABLE model_power_port_templates (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model_id    bigint NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  name        text NOT NULL,
  port_index  integer NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('inlet','outlet')),
  connector   text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz
);
CREATE INDEX ix_model_power_port_templates_model ON model_power_port_templates(model_id);

-- ---------- Assets ----------
CREATE TABLE items (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text NOT NULL,
  alias            text,
  item_class       text NOT NULL CHECK (item_class IN ('cabinet','server','network','storage','rack_pdu','floor_pdu','ups','generator','crac','sensor','passive')),
  model_id         bigint REFERENCES models(id),
  location_id      bigint NOT NULL REFERENCES locations(id),
  cabinet_id       bigint REFERENCES items(id),
  u_position       integer CHECK (u_position IS NULL OR u_position >= 1),
  face             text CHECK (face IS NULL OR face IN ('front','back')),
  rails            text CHECK (rails IS NULL OR rails IN ('front','back','both')),
  zero_u_side      text CHECK (zero_u_side IS NULL OR zero_u_side IN ('left','right')),
  sensor_position  text CHECK (sensor_position IS NULL OR sensor_position IN ('front_top','front_mid','front_bottom','rear_top','rear_mid','rear_bottom','room')),
  grid_col         double precision CHECK (grid_col IS NULL OR grid_col >= 0),   -- top-left corner in tiles; not always a whole tile
  grid_row         double precision CHECK (grid_row IS NULL OR grid_row >= 0),
  width_mm         double precision CHECK (width_mm IS NULL OR width_mm > 0),    -- own size; null = the model's
  depth_mm         double precision CHECK (depth_mm IS NULL OR depth_mm > 0),
  height_mm        double precision CHECK (height_mm IS NULL OR height_mm > 0),
  rotation_deg     integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0,90,180,270)),
  serial_no        text,
  asset_tag        text,
  function         text,
  owner            text,
  department       text,
  customer         text,
  hostname         text,
  mgmt_ip          text,
  budgeted_w       double precision,
  status           text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','installed','powered_off','storage','archived')),
  po_no            text,
  purchase_date    date,
  install_date     date,
  warranty_expiry  date,
  vendor           text,
  notes            text,
  custom_fields    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz,
  CHECK (cabinet_id IS NULL OR cabinet_id <> id)
);
CREATE INDEX ix_items_location   ON items(location_id);
CREATE INDEX ix_items_cabinet    ON items(cabinet_id);
CREATE INDEX ix_items_status     ON items(status);
CREATE INDEX ix_items_item_class ON items(item_class);
CREATE INDEX ix_items_name       ON items(name);
CREATE INDEX ix_items_model      ON items(model_id);
CREATE UNIQUE INDEX ux_items_asset_tag ON items(lower(asset_tag));

CREATE TABLE cabinet_details (
  item_id         bigint PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  total_u         integer NOT NULL DEFAULT 42 CHECK (total_u BETWEEN 1 AND 60),
  max_weight_kg   double precision,
  power_limit_kw  double precision,
  row_id          bigint REFERENCES rows(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz
);

CREATE TABLE power_equipment_details (
  item_id           bigint PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  rating_kva        double precision,
  rating_kw         double precision,
  input_voltage     double precision,
  output_voltage    double precision,
  phase             integer CHECK (phase IS NULL OR phase IN (1,3)),
  redundancy_group  text,
  fuel_tank_l       double precision,
  fuel_use_l_per_kwh double precision CHECK (fuel_use_l_per_kwh IS NULL OR fuel_use_l_per_kwh > 0),   -- empty = the usual 0.27
  rating_a          double precision,
  metered           boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz
);

CREATE TABLE power_ports (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id     bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  name        text NOT NULL,
  port_index  integer NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('inlet','outlet')),
  connector   text,
  budgeted_w  double precision,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz,
  UNIQUE (item_id, kind, port_index)
);

CREATE TABLE power_links (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_item_id  bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  source_port_id  bigint REFERENCES power_ports(id) ON DELETE SET NULL,
  load_item_id    bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  load_port_id    bigint REFERENCES power_ports(id) ON DELETE SET NULL,
  feed            text NOT NULL DEFAULT 'A' CHECK (feed IN ('A','B')),
  status          text NOT NULL DEFAULT 'installed' CHECK (status IN ('planned','installed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz,
  CHECK (source_item_id <> load_item_id)
);
CREATE INDEX ix_power_links_source ON power_links(source_item_id);
CREATE INDEX ix_power_links_load   ON power_links(load_item_id);

CREATE TABLE reservations (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cabinet_id    bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  u_from        integer NOT NULL CHECK (u_from >= 1),
  u_to          integer NOT NULL,
  face          text NOT NULL DEFAULT 'front' CHECK (face IN ('front','back')),
  reserved_for  text,
  requested_by  text,
  expires_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz,
  CHECK (u_to >= u_from)
);
CREATE INDEX ix_reservations_cabinet ON reservations(cabinet_id);

CREATE TABLE attachments (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_type    text NOT NULL CHECK (owner_type IN ('item','location')),
  owner_id      bigint NOT NULL,
  file_name     text NOT NULL,
  stored_path   text NOT NULL,
  content_type  text,
  size_bytes    bigint,
  kind          text NOT NULL DEFAULT 'other' CHECK (kind IN ('photo','datasheet','manual','warranty','other')),
  description   text,
  uploaded_by   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz
);
CREATE INDEX ix_attachments_owner ON attachments(owner_type, owner_id);

-- ---------- Admin-defined fields ----------
CREATE TABLE custom_field_defs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  label          text NOT NULL,
  field_type     text NOT NULL CHECK (field_type IN ('text','textarea','number','date','checkbox','select','multiselect')),
  options        jsonb,
  item_classes   text[] NOT NULL DEFAULT '{}',
  is_required    boolean NOT NULL DEFAULT false,
  is_unique      boolean NOT NULL DEFAULT false,
  display_order  integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz
);

CREATE TABLE picklists (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  list_type   text NOT NULL,
  value       text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz,
  UNIQUE (list_type, value)
);

CREATE TABLE required_fields (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_class  text NOT NULL,
  field_name  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz,
  UNIQUE (item_class, field_name)
);

-- ---------- Floor plans ----------
CREATE TABLE floor_plans (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id              bigint NOT NULL UNIQUE REFERENCES locations(id) ON DELETE CASCADE,
  length_m             double precision NOT NULL,
  width_m              double precision NOT NULL,
  tile_size_m          double precision NOT NULL DEFAULT 0.6 CHECK (tile_size_m > 0),
  origin_corner        text NOT NULL DEFAULT 'top_left' CHECK (origin_corner IN ('top_left','top_right','bottom_left','bottom_right')),
  background_path      text,
  background_type      text CHECK (background_type IS NULL OR background_type IN ('png','jpg','pdf','dxf','dwg')),
  background_png_path  text,
  calib_x1             double precision,
  calib_y1             double precision,
  calib_x2             double precision,
  calib_y2             double precision,
  calib_distance_m     double precision,
  background_opacity   double precision NOT NULL DEFAULT 0.5 CHECK (background_opacity BETWEEN 0 AND 1),
  show_background      boolean NOT NULL DEFAULT true,
  vent_tiles           integer[] NOT NULL DEFAULT '{}',   -- floor vents as column, row pairs from the top-left corner
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz
);

-- Parts of a room on its floor plan (a hall, a UPS room, a yard), in metres from the top-left corner. The 2D and 3D views draw their
-- name and walls, and a heat map does not cross them.
CREATE TABLE floor_areas (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  floor_plan_id  bigint NOT NULL REFERENCES floor_plans(id) ON DELETE CASCADE,
  name           text NOT NULL,
  left_m         double precision NOT NULL CHECK (left_m >= 0),
  top_m          double precision NOT NULL CHECK (top_m >= 0),
  length_m       double precision NOT NULL CHECK (length_m > 0),
  width_m        double precision NOT NULL CHECK (width_m > 0),
  boundary       text NOT NULL DEFAULT 'wall' CHECK (boundary IN ('wall','fence','none')),
  rotation_deg   integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0,90,180,270)),   -- how far it was turned since it was drawn; length, width and doors are as they stand now
  doors          jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ side, atM, widthM, opens }]: atM = middle of the door along its side, from the left or top
  fittings       jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ kind, acrossM, downM, rotationDeg }]: what stands in the area and is no asset (desks, shelves, battery cabinets); drawn only, acrossM and downM = its middle from the left and top of the area
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz
);
CREATE INDEX ix_floor_areas_plan ON floor_areas(floor_plan_id);

-- ---------- Data collection ----------
CREATE TABLE device_connections (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id                 bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  protocol                text NOT NULL CHECK (protocol IN ('snmp','modbus','bacnet')),
  host                    text NOT NULL,
  port                    integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
  snmp_version            text CHECK (snmp_version IS NULL OR snmp_version IN ('v1','v2c','v3')),
  community               text,   -- encrypted (Data Protection)
  v3_user                 text,
  v3_auth_proto           text,
  v3_auth_secret          text,   -- encrypted
  v3_priv_proto           text,
  v3_priv_secret          text,   -- encrypted
  modbus_unit_id          integer,
  bacnet_device_instance  integer,
  poll_interval_s         integer NOT NULL DEFAULT 30 CHECK (poll_interval_s >= 1),
  timeout_ms              integer NOT NULL DEFAULT 3000,
  retries                 integer NOT NULL DEFAULT 1,
  enabled                 boolean NOT NULL DEFAULT true,
  comm_status             text NOT NULL DEFAULT 'unknown' CHECK (comm_status IN ('unknown','online','offline')),
  last_success_at         timestamptz,
  last_error              text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz
);
CREATE INDEX ix_device_connections_item ON device_connections(item_id);

CREATE TABLE points (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_connection_id  bigint NOT NULL REFERENCES device_connections(id) ON DELETE CASCADE,
  item_id               bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  name                  text NOT NULL,
  role                  text NOT NULL DEFAULT 'other',
  address               text NOT NULL,
  data_type             text NOT NULL CHECK (data_type IN ('int16','uint16','int32','uint32','float32','counter','gauge','real','enum')),
  scale                 double precision NOT NULL DEFAULT 1,
  "offset"              double precision NOT NULL DEFAULT 0,
  unit                  text,
  log_interval_s        integer NOT NULL DEFAULT 60,
  enabled               boolean NOT NULL DEFAULT true,
  last_value            double precision,
  last_text             text,
  last_ts               timestamptz,
  quality               text NOT NULL DEFAULT 'stale' CHECK (quality IN ('good','bad','stale')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz
);
CREATE INDEX ix_points_device ON points(device_connection_id);
CREATE INDEX ix_points_item   ON points(item_id);
CREATE INDEX ix_points_role   ON points(role);

-- ---------- Alarms ----------
CREATE TABLE alarm_rules (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  point_id    bigint NOT NULL REFERENCES points(id) ON DELETE CASCADE,
  condition   text NOT NULL CHECK (condition IN ('above','below','equals','not_equals')),
  threshold   double precision NOT NULL,
  delay_s     integer NOT NULL DEFAULT 60 CHECK (delay_s >= 0),
  severity    text NOT NULL CHECK (severity IN ('critical','warning')),
  message     text,
  enabled     boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz
);
CREATE INDEX ix_alarm_rules_point ON alarm_rules(point_id);

CREATE TABLE alarms (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule_id               bigint REFERENCES alarm_rules(id) ON DELETE SET NULL,
  point_id              bigint REFERENCES points(id) ON DELETE SET NULL,
  device_connection_id  bigint REFERENCES device_connections(id) ON DELETE SET NULL,
  kind                  text NOT NULL CHECK (kind IN ('threshold','comm_loss')),
  severity              text NOT NULL CHECK (severity IN ('critical','warning')),
  message               text NOT NULL,
  value                 double precision,
  raised_at             timestamptz NOT NULL DEFAULT now(),
  acknowledged_at       timestamptz,
  acknowledged_by       text,
  cleared_at            timestamptz,
  state                 text NOT NULL DEFAULT 'active' CHECK (state IN ('active','cleared')),
  comment               text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz
);
CREATE INDEX ix_alarms_state     ON alarms(state);
CREATE INDEX ix_alarms_raised_at ON alarms(raised_at);

CREATE TABLE notification_recipients (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  location_id    bigint REFERENCES locations(id) ON DELETE CASCADE,
  name           text NOT NULL,
  email          text,
  mobile         text,
  min_severity   text NOT NULL DEFAULT 'critical' CHECK (min_severity IN ('critical','warning')),
  email_enabled  boolean NOT NULL DEFAULT true,
  sms_enabled    boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz
);

-- ---------- System ----------
CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz
);

CREATE TABLE audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts           timestamptz NOT NULL DEFAULT now(),
  user_id      bigint,
  username     text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    text,
  action       text NOT NULL CHECK (action IN ('create','update','delete','login')),
  field        text,
  old_value    text,
  new_value    text,
  ip           text
);
CREATE INDEX ix_audit_log_entity ON audit_log(entity_type, entity_id);
CREATE INDEX ix_audit_log_ts     ON audit_log(ts);

-- Default settings
INSERT INTO settings (key, value) VALUES
  ('retention_raw_days', '90'),
  ('threshold_inlet_temp_warn_c', '25'), ('threshold_inlet_temp_crit_c', '27'),
  ('threshold_power_pct_warn', '80'),    ('threshold_power_pct_crit', '95'),
  ('threshold_u_used_pct_warn', '70'),   ('threshold_u_used_pct_crit', '90');
