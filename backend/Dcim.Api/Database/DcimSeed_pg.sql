-- =====================================================================================
-- DCIM demo data (plan step 3.5). Loaded into the "dcim" database by scripts/reset-db.ps1
-- after DcimDb_pg.sql. Safe to run only on an empty schema.
--
--   HQ Data Centre › Main › L1
--     Data Hall 1    white, 12 × 9 m (20 × 15 tiles of 0.6 m)
--                    Row A (A01–A10, fronts face down) | cold aisle | Row B (B01–B10, fronts face up)
--                    2 CRACs on the left wall, 1 temperature/humidity sensor on each rack front, 4 room sensors,
--                    A02, A06, A09, B03, B06 and B10 also carry a sensor at the foot and at the top of the front door,
--                    2 planned cabinets C01/C02 not on the plan yet (for Edit layout)
--     UPS Room       grey, 6 × 6 m: UPS-1, UPS-2, FPDU-1, FPDU-2, 1 room sensor
--     Generator Yard grey, 8 × 5 m: GEN-1
--
--   Power: GEN-1 → UPS-1 → FPDU-1 → every rack PDU-A (feed A)
--          GEN-1 → UPS-2 → FPDU-2 → every rack PDU-B (feed B)
--          servers/switches/storage: PSU1 → PDU-A, PSU2 → PDU-B
--          Deliberately mis-wired: B05-PDU-B is fed from FPDU-1 (A and B on the same UPS).
--   Hot spots: A04 and B07 carry a high power budget.
--
--   Devices point at the device simulator (phase 4) on 127.0.0.1:
--     SNMP v2c :16100, community NULL = "public" (enterprise OID 1.3.6.1.4.1.55555, fictional)
--       rack/room sensors   .1.<n>.1 temperature (0.1 °C)   .1.<n>.2 humidity (0.1 %)    n = 1–20 racks, 21–24 hall, 25 UPS room,
--                                                                                        100 + r rack foot, 200 + r rack top
--       rack PDUs           .2.<n>.1 kW (0.01)  .2 A (0.01)  .3 V (0.1)  .4 kWh (0.1)      n = 2r−1 (PDU-A), 2r (PDU-B), r = 1–20
--       floor PDUs          .3.<n>.1 kW (0.01)  .2 A (0.01)  .3 V (0.1)  .4 kWh (0.1)      n = 1–2
--     Modbus TCP :1502 holding registers (4xxxx): unit 1 UPS-1, 2 UPS-2, 3 GEN-1, 4 CRAC-1 (map in the model templates below)
--     BACnet/IP :47809 device 1002: CRAC-2 (binary-value:1 status, analog-value:1 supply, :2 return, :3 humidity, binary-value:2 alarm)
-- =====================================================================================

-- ---------- helpers (pg_temp: gone when the session ends) ----------
CREATE FUNCTION pg_temp.loc(p_code text, p_name text, p_level text, p_parent bigint, p_space text, p_assets boolean,
                            p_len double precision DEFAULT NULL, p_wid double precision DEFAULT NULL) RETURNS bigint
LANGUAGE sql AS $$
  INSERT INTO locations (code, name, level, parent_id, space_type, can_contain_assets, length_m, width_m, area_m2)
  VALUES (p_code, p_name, p_level, p_parent, p_space, p_assets, p_len, p_wid, p_len * p_wid) RETURNING id
$$;

CREATE FUNCTION pg_temp.model(p_make text, p_name text, p_class text, p_mounting text, p_ru integer,
                              p_h double precision, p_w double precision, p_d double precision, p_kg double precision,
                              p_nameplate double precision, p_typical double precision, p_psu integer DEFAULT NULL,
                              p_total_u integer DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_make bigint; v_id bigint;
BEGIN
  INSERT INTO makes (name) VALUES (p_make) ON CONFLICT (name) DO NOTHING;
  SELECT id INTO v_make FROM makes WHERE name = p_make;
  INSERT INTO models (make_id, name, item_class, mounting, ru_height, height_mm, width_mm, depth_mm, weight_kg,
                      nameplate_w, typical_w, psu_count, total_u, full_depth)
  VALUES (v_make, p_name, p_class, p_mounting, p_ru, p_h, p_w, p_d, p_kg, p_nameplate, p_typical, p_psu, p_total_u,
          p_mounting = 'rackable' AND p_class IN ('server', 'network', 'storage'))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION pg_temp.ports(p_model bigint, p_kind text, p_count integer, p_prefix text, p_connector text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO model_power_port_templates (model_id, name, port_index, kind, connector)
  SELECT p_model, p_prefix || n, n, p_kind, p_connector FROM generate_series(1, p_count) n
$$;

CREATE FUNCTION pg_temp.tpl(p_model bigint, p_name text, p_role text, p_address text, p_type text, p_scale double precision,
                            p_unit text, p_low double precision DEFAULT NULL, p_high double precision DEFAULT NULL,
                            p_sev text DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO model_point_templates (model_id, name, role, address, data_type, scale, unit, default_low, default_high, default_severity)
  VALUES (p_model, p_name, p_role, p_address, p_type, p_scale, p_unit, p_low, p_high, p_sev)
$$;

-- Creates an item and copies its model's power-port templates (what the API does on create).
CREATE FUNCTION pg_temp.item(p_name text, p_class text, p_model bigint, p_room bigint, p_cabinet bigint DEFAULT NULL,
                             p_u integer DEFAULT NULL, p_face text DEFAULT NULL, p_zside text DEFAULT NULL, p_sensor text DEFAULT NULL,
                             p_col integer DEFAULT NULL, p_row integer DEFAULT NULL, p_rot integer DEFAULT 0,
                             p_status text DEFAULT 'installed', p_customer text DEFAULT NULL, p_budget double precision DEFAULT NULL,
                             p_serial text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO items (name, item_class, model_id, location_id, cabinet_id, u_position, face, zero_u_side, sensor_position,
                     grid_col, grid_row, rotation_deg, status, customer, budgeted_w, serial_no, install_date)
  VALUES (p_name, p_class, p_model, p_room, p_cabinet, p_u, p_face, p_zside, p_sensor, p_col, p_row, p_rot, p_status, p_customer,
          p_budget, p_serial, CASE WHEN p_status = 'installed' THEN DATE '2025-03-01' END)
  RETURNING id INTO v_id;
  INSERT INTO power_ports (item_id, name, port_index, kind, connector)
  SELECT v_id, t.name, t.port_index, t.kind, t.connector FROM model_power_port_templates t WHERE t.model_id = p_model;
  RETURN v_id;
END $$;

CREATE FUNCTION pg_temp.port(p_item bigint, p_kind text, p_index integer) RETURNS bigint
LANGUAGE sql AS $$ SELECT id FROM power_ports WHERE item_id = p_item AND kind = p_kind AND port_index = p_index $$;

-- Power link: source outlet → load inlet.
CREATE FUNCTION pg_temp.link(p_source bigint, p_outlet integer, p_load bigint, p_inlet integer, p_feed text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO power_links (source_item_id, source_port_id, load_item_id, load_port_id, feed)
  VALUES (p_source, pg_temp.port(p_source, 'outlet', p_outlet), p_load, pg_temp.port(p_load, 'inlet', p_inlet), p_feed)
$$;

-- Device on the simulator + its points copied from the model templates ({n} in an address = device index).
CREATE FUNCTION pg_temp.device(p_item bigint, p_protocol text, p_port integer, p_n integer, p_unit integer DEFAULT NULL,
                               p_bacnet integer DEFAULT NULL, p_interval integer DEFAULT 30) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_dev bigint;
BEGIN
  INSERT INTO device_connections (item_id, protocol, host, port, snmp_version, modbus_unit_id, bacnet_device_instance, poll_interval_s)
  VALUES (p_item, p_protocol, '127.0.0.1', p_port, CASE WHEN p_protocol = 'snmp' THEN 'v2c' END, p_unit, p_bacnet, p_interval)
  RETURNING id INTO v_dev;
  INSERT INTO points (device_connection_id, item_id, name, role, address, data_type, scale, "offset", unit)
  SELECT v_dev, p_item, t.name, t.role, replace(t.address, '{n}', p_n::text), t.data_type, t.scale, t."offset", t.unit
  FROM model_point_templates t JOIN items i ON i.model_id = t.model_id WHERE i.id = p_item ORDER BY t.id;
  RETURN v_dev;
END $$;

-- ---------- everything else ----------
DO $$
DECLARE
  -- locations
  v_site bigint; v_bld bigint; v_flr bigint; v_dh bigint; v_ups_room bigint; v_gen_yard bigint; v_row_a bigint; v_row_b bigint;
  -- models
  m_rack bigint; m_r750 bigint; m_r650 bigint; m_dl380 bigint; m_nexus bigint; m_cat bigint; m_netapp bigint;
  m_patch bigint; m_blank bigint; m_cable bigint; m_rpdu bigint; m_fpdu bigint; m_ups bigint; m_gen bigint; m_crac bigint; m_th bigint;
  -- items
  v_gen bigint; v_ups1 bigint; v_ups2 bigint; v_fpdu1 bigint; v_fpdu2 bigint; v_crac1 bigint; v_crac2 bigint; v_dev bigint;
  v_rack bigint; v_pdu_a bigint; v_pdu_b bigint; v_it bigint; v_sensor bigint;
  r integer; k integer; u integer; v_row_name text; v_name text; v_outlet integer; v_servers integer; v_hot boolean;
  v_customer text; v_models bigint[]; v_m bigint; v_h integer; v_cust text[] := ARRAY['Group IT','Finance','Retail Banking','HR','Group IT'];
BEGIN
  -- ===================== locations =====================
  v_site := pg_temp.loc('HQ', 'HQ Data Centre', 'site', NULL, 'other', false);
  UPDATE locations SET country = 'Singapore', city = 'Singapore', street = '1 Example Road', postal_code = '000001',
                       power_capacity_kw = 400, cooling_capacity_kw = 300 WHERE id = v_site;
  v_bld := pg_temp.loc('MAIN', 'Main', 'building', v_site, 'other', false);
  v_flr := pg_temp.loc('L1', 'L1', 'floor', v_bld, 'other', false);
  v_dh := pg_temp.loc('DH1', 'Data Hall 1', 'room', v_flr, 'white', true, 12, 9);
  UPDATE locations SET raised_floor_height_m = 0.6, power_capacity_kw = 160, cooling_capacity_kw = 180 WHERE id = v_dh;
  v_ups_room := pg_temp.loc('UPS', 'UPS Room', 'room', v_flr, 'grey', true, 6, 6);
  v_gen_yard := pg_temp.loc('GEN', 'Generator Yard', 'room', v_flr, 'grey', true, 8, 5);

  INSERT INTO rows (room_id, name, aisle_type) VALUES (v_dh, 'A', 'cold') RETURNING id INTO v_row_a;
  INSERT INTO rows (room_id, name, aisle_type) VALUES (v_dh, 'B', 'cold') RETURNING id INTO v_row_b;
  INSERT INTO rows (room_id, name, aisle_type) VALUES (v_dh, 'C', 'none');

  INSERT INTO floor_plans (room_id, length_m, width_m, tile_size_m) VALUES
    (v_dh, 12, 9, 0.6), (v_ups_room, 6, 6, 0.6), (v_gen_yard, 8, 5, 0.6);

  -- ===================== models (16) =====================
  m_rack   := pg_temp.model('APC', 'NetShelter SX 42U AR3300', 'cabinet', 'free_standing', NULL, 1991, 600, 1200, 160, NULL, NULL, NULL, 42);
  m_r750   := pg_temp.model('Dell', 'PowerEdge R750', 'server', 'rackable', 2, 86.8, 482, 758, 28, 1400, 450, 2);
  m_r650   := pg_temp.model('Dell', 'PowerEdge R650', 'server', 'rackable', 1, 42.8, 482, 751, 21, 1100, 350, 2);
  m_dl380  := pg_temp.model('HPE', 'ProLiant DL380 Gen11', 'server', 'rackable', 2, 87.3, 445, 734, 30, 1600, 500, 2);
  m_nexus  := pg_temp.model('Cisco', 'Nexus 93180YC-FX', 'network', 'rackable', 1, 44, 442, 559, 9, 650, 250, 2);
  m_cat    := pg_temp.model('Cisco', 'Catalyst 9300-48P', 'network', 'rackable', 1, 44, 445, 449, 8, 715, 200, 2);
  m_netapp := pg_temp.model('NetApp', 'AFF A400', 'storage', 'rackable', 4, 174, 447, 714, 54, 1800, 900, 2);
  m_patch  := pg_temp.model('Panduit', 'Patch Panel 48-port Cat6A', 'passive', 'rackable', 1, 44, 483, 120, 2, NULL, 0);
  m_blank  := pg_temp.model('Generic', 'Blanking Panel 1U', 'passive', 'rackable', 1, 44, 483, 20, 0.3, NULL, 0);
  m_cable  := pg_temp.model('Generic', 'Cable Manager 1U', 'passive', 'rackable', 1, 44, 483, 90, 1, NULL, 0);
  m_rpdu   := pg_temp.model('Raritan', 'PX3-5190R Metered', 'rack_pdu', 'zero_u', 0, 1778, 56, 51, 6, NULL, 15);
  m_fpdu   := pg_temp.model('Schneider Electric', 'Galaxy PDU 150 kVA', 'floor_pdu', 'free_standing', NULL, 1970, 800, 900, 450, NULL, 300);
  m_ups    := pg_temp.model('Vertiv', 'Liebert EXL S1 200 kVA', 'ups', 'free_standing', NULL, 1950, 1200, 850, 980, NULL, 6000);
  m_gen    := pg_temp.model('Caterpillar', 'C15 500 kVA', 'generator', 'free_standing', NULL, 2200, 5000, 1800, 4800, NULL, NULL);
  m_crac   := pg_temp.model('Stulz', 'CyberAir 3PRO DX 50 kW', 'crac', 'free_standing', NULL, 1950, 1800, 900, 600, 14000, 9000);
  m_th     := pg_temp.model('Raritan', 'DPX2-T1H1 Temp/Humidity', 'sensor', 'none', NULL, NULL, NULL, NULL, 0.1, NULL, 0);

  -- power ports
  PERFORM pg_temp.ports(m, 'inlet', 2, 'PSU', 'C14') FROM unnest(ARRAY[m_r750, m_r650, m_dl380, m_nexus, m_cat, m_netapp]) m;
  PERFORM pg_temp.ports(m_rpdu, 'inlet', 1, 'Inlet ', 'IEC 60309 32A');
  PERFORM pg_temp.ports(m_rpdu, 'outlet', 24, 'Outlet ', 'C13');
  PERFORM pg_temp.ports(m_fpdu, 'inlet', 1, 'Input ', NULL);
  PERFORM pg_temp.ports(m_fpdu, 'outlet', 24, 'Breaker ', 'IEC 60309 32A');
  PERFORM pg_temp.ports(m_ups, 'inlet', 1, 'Input ', NULL);
  PERFORM pg_temp.ports(m_ups, 'outlet', 4, 'Output ', NULL);
  PERFORM pg_temp.ports(m_gen, 'outlet', 4, 'Output ', NULL);
  PERFORM pg_temp.ports(m_crac, 'inlet', 1, 'Input ', NULL);

  -- point templates (address maps the simulator answers)
  PERFORM pg_temp.tpl(m_ups, 'Mode', 'ups_mode', '40001', 'enum', 1, NULL);
  PERFORM pg_temp.tpl(m_ups, 'Load', 'ups_load_pct', '40002', 'uint16', 1, '%', NULL, 80, 'warning');
  PERFORM pg_temp.tpl(m_ups, 'Battery charge', 'ups_battery_pct', '40003', 'uint16', 1, '%', 50, NULL, 'critical');
  PERFORM pg_temp.tpl(m_ups, 'Battery runtime', 'ups_runtime_min', '40004', 'uint16', 1, 'min', 10, NULL, 'critical');
  PERFORM pg_temp.tpl(m_ups, 'Input voltage', 'ups_input_v', '40005', 'uint16', 0.1, 'V');
  PERFORM pg_temp.tpl(m_ups, 'Output voltage', 'ups_output_v', '40006', 'uint16', 0.1, 'V');
  PERFORM pg_temp.tpl(m_ups, 'Output current', 'ups_output_a', '40007', 'uint16', 0.1, 'A');
  PERFORM pg_temp.tpl(m_ups, 'Frequency', 'ups_frequency', '40008', 'uint16', 0.01, 'Hz');
  PERFORM pg_temp.tpl(m_ups, 'Output power', 'ups_output_kw', '40009', 'uint16', 0.1, 'kW');
  PERFORM pg_temp.tpl(m_ups, 'Alarm', 'ups_alarm', '40010', 'enum', 1, NULL, NULL, 0.5, 'critical');
  PERFORM pg_temp.tpl(m_ups, 'Battery temperature', 'ups_battery_temp', '40011', 'int16', 0.1, '°C', NULL, 30, 'warning');

  PERFORM pg_temp.tpl(m_gen, 'Status', 'gen_status', '40001', 'enum', 1, NULL);
  PERFORM pg_temp.tpl(m_gen, 'Mode', 'gen_mode', '40002', 'enum', 1, NULL);
  PERFORM pg_temp.tpl(m_gen, 'Fuel level', 'gen_fuel_pct', '40003', 'uint16', 1, '%', 30, NULL, 'warning');
  PERFORM pg_temp.tpl(m_gen, 'Starter battery', 'gen_battery_v', '40004', 'uint16', 0.1, 'V', 23, NULL, 'warning');
  PERFORM pg_temp.tpl(m_gen, 'Run hours', 'gen_run_hours', '40005', 'uint32', 1, 'h');
  PERFORM pg_temp.tpl(m_gen, 'Output voltage', 'gen_output_v', '40007', 'uint16', 0.1, 'V');
  PERFORM pg_temp.tpl(m_gen, 'Output current', 'gen_output_a', '40008', 'uint16', 0.1, 'A');
  PERFORM pg_temp.tpl(m_gen, 'Output power', 'gen_output_kw', '40009', 'uint16', 0.1, 'kW');
  PERFORM pg_temp.tpl(m_gen, 'Frequency', 'gen_frequency', '40010', 'uint16', 0.01, 'Hz');
  PERFORM pg_temp.tpl(m_gen, 'Engine temperature', 'gen_engine_temp', '40011', 'uint16', 0.1, '°C', NULL, 95, 'warning');
  PERFORM pg_temp.tpl(m_gen, 'Oil pressure', 'gen_oil_pressure', '40012', 'uint16', 1, 'kPa');
  PERFORM pg_temp.tpl(m_gen, 'Alarm', 'gen_alarm', '40013', 'enum', 1, NULL, NULL, 0.5, 'critical');
  PERFORM pg_temp.tpl(m_gen, 'Power from', 'gen_ats_position', '40014', 'enum', 1, NULL);

  PERFORM pg_temp.tpl(m_crac, 'Status', 'crac_status', '40001', 'enum', 1, NULL);
  PERFORM pg_temp.tpl(m_crac, 'Supply air', 'crac_supply_temp', '40002', 'int16', 0.1, '°C', NULL, 24, 'warning');
  PERFORM pg_temp.tpl(m_crac, 'Return air', 'crac_return_temp', '40003', 'int16', 0.1, '°C', NULL, 35, 'warning');
  PERFORM pg_temp.tpl(m_crac, 'Humidity', 'humidity', '40004', 'uint16', 0.1, '%', 20, 70, 'warning');
  PERFORM pg_temp.tpl(m_crac, 'Alarm', 'crac_alarm', '40005', 'enum', 1, NULL, NULL, 0.5, 'critical');
  PERFORM pg_temp.tpl(m_crac, 'Fan speed', 'crac_fan_pct', '40006', 'uint16', 1, '%');
  PERFORM pg_temp.tpl(m_crac, 'Cooling output', 'crac_cooling_pct', '40007', 'uint16', 1, '%');

  PERFORM pg_temp.tpl(m_th, 'Temperature', 'temperature', '1.3.6.1.4.1.55555.1.{n}.1', 'int32', 0.1, '°C', NULL, 27, 'warning');
  PERFORM pg_temp.tpl(m_th, 'Humidity', 'humidity', '1.3.6.1.4.1.55555.1.{n}.2', 'int32', 0.1, '%', 20, 60, 'warning');

  PERFORM pg_temp.tpl(m_rpdu, 'Power', 'pdu_kw', '1.3.6.1.4.1.55555.2.{n}.1', 'gauge', 0.01, 'kW');
  PERFORM pg_temp.tpl(m_rpdu, 'Inlet current', 'pdu_inlet_a', '1.3.6.1.4.1.55555.2.{n}.2', 'gauge', 0.01, 'A', NULL, 25.6, 'warning');
  PERFORM pg_temp.tpl(m_rpdu, 'Voltage', 'pdu_voltage', '1.3.6.1.4.1.55555.2.{n}.3', 'gauge', 0.1, 'V');
  PERFORM pg_temp.tpl(m_rpdu, 'Energy', 'pdu_kwh', '1.3.6.1.4.1.55555.2.{n}.4', 'counter', 0.1, 'kWh');

  FOREACH v_m IN ARRAY ARRAY[m_r750, m_r650, m_dl380] LOOP
    PERFORM pg_temp.tpl(v_m, 'Inlet temperature', 'server_inlet_temp', '1.3.6.1.4.1.55555.4.{n}.1', 'int32', 0.1, '°C', NULL, 35, 'warning');
    PERFORM pg_temp.tpl(v_m, 'CPU temperature', 'server_cpu_temp', '1.3.6.1.4.1.55555.4.{n}.2', 'int32', 0.1, '°C', NULL, 85, 'warning');
    PERFORM pg_temp.tpl(v_m, 'Power', 'server_power_w', '1.3.6.1.4.1.55555.4.{n}.3', 'gauge', 1, 'W');
    PERFORM pg_temp.tpl(v_m, 'Alarm', 'server_alarm', '1.3.6.1.4.1.55555.4.{n}.4', 'enum', 1, NULL, NULL, 0.5, 'critical');
  END LOOP;

  PERFORM pg_temp.tpl(m_fpdu, 'Power', 'pdu_kw', '1.3.6.1.4.1.55555.3.{n}.1', 'gauge', 0.01, 'kW');
  PERFORM pg_temp.tpl(m_fpdu, 'Input current', 'pdu_inlet_a', '1.3.6.1.4.1.55555.3.{n}.2', 'gauge', 0.01, 'A', NULL, 172, 'warning');
  PERFORM pg_temp.tpl(m_fpdu, 'Voltage', 'pdu_voltage', '1.3.6.1.4.1.55555.3.{n}.3', 'gauge', 0.1, 'V');
  PERFORM pg_temp.tpl(m_fpdu, 'Energy', 'pdu_kwh', '1.3.6.1.4.1.55555.3.{n}.4', 'counter', 0.1, 'kWh');

  -- ===================== grey space =====================
  v_gen := pg_temp.item('GEN-1', 'generator', m_gen, v_gen_yard, p_col => 2, p_row => 3, p_serial => 'CAT-C15-0001');
  INSERT INTO power_equipment_details (item_id, rating_kva, rating_kw, output_voltage, phase, fuel_tank_l, metered)
  VALUES (v_gen, 500, 400, 400, 3, 1000, true);

  v_ups1 := pg_temp.item('UPS-1', 'ups', m_ups, v_ups_room, p_col => 1, p_row => 1, p_serial => 'VRT-EXL-1001');
  v_ups2 := pg_temp.item('UPS-2', 'ups', m_ups, v_ups_room, p_col => 4, p_row => 1, p_serial => 'VRT-EXL-1002');
  INSERT INTO power_equipment_details (item_id, rating_kva, rating_kw, input_voltage, output_voltage, phase, redundancy_group, metered)
  VALUES (v_ups1, 200, 200, 400, 400, 3, 'UPS A', true), (v_ups2, 200, 200, 400, 400, 3, 'UPS B', true);

  v_fpdu1 := pg_temp.item('FPDU-1', 'floor_pdu', m_fpdu, v_ups_room, p_col => 1, p_row => 6);
  v_fpdu2 := pg_temp.item('FPDU-2', 'floor_pdu', m_fpdu, v_ups_room, p_col => 4, p_row => 6);
  INSERT INTO power_equipment_details (item_id, rating_kva, input_voltage, output_voltage, phase, rating_a, redundancy_group, metered)
  VALUES (v_fpdu1, 150, 400, 230, 3, 216, 'A', true), (v_fpdu2, 150, 400, 230, 3, 216, 'B', true);

  v_sensor := pg_temp.item('UPS-RM-TH', 'sensor', m_th, v_ups_room, p_sensor => 'room', p_col => 8, p_row => 8);
  PERFORM pg_temp.device(v_sensor, 'snmp', 16100, 25);

  PERFORM pg_temp.link(v_gen, 1, v_ups1, 1, 'A');
  PERFORM pg_temp.link(v_gen, 2, v_ups2, 1, 'B');
  PERFORM pg_temp.link(v_ups1, 1, v_fpdu1, 1, 'A');
  PERFORM pg_temp.link(v_ups2, 1, v_fpdu2, 1, 'B');

  PERFORM pg_temp.device(v_ups1, 'modbus', 1502, 1, p_unit => 1);
  PERFORM pg_temp.device(v_ups2, 'modbus', 1502, 2, p_unit => 2);
  PERFORM pg_temp.device(v_gen, 'modbus', 1502, 3, p_unit => 3);
  PERFORM pg_temp.device(v_fpdu1, 'snmp', 16100, 1);
  PERFORM pg_temp.device(v_fpdu2, 'snmp', 16100, 2);

  -- ===================== Data Hall 1 =====================
  -- CRACs on the left wall, turned 90° (2 × 3 tiles)
  v_crac1 := pg_temp.item('CRAC-1', 'crac', m_crac, v_dh, p_col => 1, p_row => 2, p_rot => 90, p_serial => 'STZ-3PRO-0001');
  v_crac2 := pg_temp.item('CRAC-2', 'crac', m_crac, v_dh, p_col => 1, p_row => 7, p_rot => 90, p_serial => 'STZ-3PRO-0002');
  INSERT INTO power_equipment_details (item_id, rating_kw) VALUES (v_crac1, 50), (v_crac2, 50);   -- cooling capacity
  PERFORM pg_temp.device(v_crac1, 'modbus', 1502, 4, p_unit => 4);
  -- CRAC-2 talks BACnet/IP: its points are not the Modbus template
  INSERT INTO device_connections (item_id, protocol, host, port, bacnet_device_instance, poll_interval_s)
  VALUES (v_crac2, 'bacnet', '127.0.0.1', 47809, 1002, 30) RETURNING id INTO v_dev;
  INSERT INTO points (device_connection_id, item_id, name, role, address, data_type, scale, unit) VALUES
    (v_dev, v_crac2, 'Status', 'crac_status', 'binary-value:1', 'enum', 1, NULL),
    (v_dev, v_crac2, 'Supply air', 'crac_supply_temp', 'analog-value:1', 'real', 1, '°C'),
    (v_dev, v_crac2, 'Return air', 'crac_return_temp', 'analog-value:2', 'real', 1, '°C'),
    (v_dev, v_crac2, 'Humidity', 'humidity', 'analog-value:3', 'real', 1, '%'),
    (v_dev, v_crac2, 'Alarm', 'crac_alarm', 'binary-value:2', 'enum', 1, NULL),
    (v_dev, v_crac2, 'Fan speed', 'crac_fan_pct', 'analog-value:4', 'real', 1, '%'),
    (v_dev, v_crac2, 'Cooling output', 'crac_cooling_pct', 'analog-value:5', 'real', 1, '%');

  -- room sensors in the corners
  FOR k IN 1..4 LOOP
    v_sensor := pg_temp.item('DH1-TH-' || k, 'sensor', m_th, v_dh, p_sensor => 'room',
                             p_col => CASE WHEN k IN (1, 3) THEN 4 ELSE 17 END, p_row => CASE WHEN k <= 2 THEN 1 ELSE 13 END);
    PERFORM pg_temp.device(v_sensor, 'snmp', 16100, 20 + k);
  END LOOP;

  -- 20 racks: A01–A10 at rows 3–4 facing down, B01–B10 at rows 7–8 facing up; cold aisle = rows 5–6
  FOR r IN 1..20 LOOP
    v_row_name := CASE WHEN r <= 10 THEN 'A' ELSE 'B' END;
    v_name := v_row_name || lpad(((r - 1) % 10 + 1)::text, 2, '0');
    v_hot := v_name IN ('A04', 'B07');
    v_customer := v_cust[(r % 5) + 1];

    v_rack := pg_temp.item(v_name, 'cabinet', m_rack, v_dh, p_col => 5 + (r - 1) % 10, p_row => CASE WHEN r <= 10 THEN 3 ELSE 7 END,
                           p_rot => CASE WHEN r <= 10 THEN 0 ELSE 180 END, p_customer => v_customer);
    INSERT INTO cabinet_details (item_id, total_u, row_id, max_weight_kg, power_limit_kw)
    VALUES (v_rack, 42, CASE WHEN r <= 10 THEN v_row_a ELSE v_row_b END, 1000, CASE WHEN v_hot THEN 8 ELSE 6 END);

    -- metered rack PDUs (zero-U, left = A, right = B) and the front sensor
    v_pdu_a := pg_temp.item(v_name || '-PDU-A', 'rack_pdu', m_rpdu, v_dh, v_rack, p_zside => 'left');
    v_pdu_b := pg_temp.item(v_name || '-PDU-B', 'rack_pdu', m_rpdu, v_dh, v_rack, p_zside => 'right');
    INSERT INTO power_equipment_details (item_id, input_voltage, output_voltage, phase, rating_a, metered)
    VALUES (v_pdu_a, 230, 230, 1, 32, true), (v_pdu_b, 230, 230, 1, 32, true);
    PERFORM pg_temp.device(v_pdu_a, 'snmp', 16100, 2 * r - 1);
    PERFORM pg_temp.device(v_pdu_b, 'snmp', 16100, 2 * r);
    PERFORM pg_temp.link(v_fpdu1, r, v_pdu_a, 1, 'A');
    IF v_name = 'B05' THEN
      PERFORM pg_temp.link(v_fpdu1, 21, v_pdu_b, 1, 'B');        -- deliberately mis-wired: both feeds from UPS-1
    ELSE
      PERFORM pg_temp.link(v_fpdu2, r, v_pdu_b, 1, 'B');
    END IF;

    v_sensor := pg_temp.item(v_name || '-TH', 'sensor', m_th, v_dh, v_rack, p_sensor => 'front_mid');
    PERFORM pg_temp.device(v_sensor, 'snmp', 16100, r);
    -- six racks are measured at three heights, so the 3D heat map can grade them from foot to top
    IF v_name IN ('A02', 'A06', 'A09', 'B03', 'B06', 'B10') THEN
      v_sensor := pg_temp.item(v_name || '-TH-BTM', 'sensor', m_th, v_dh, v_rack, p_sensor => 'front_bottom');
      PERFORM pg_temp.device(v_sensor, 'snmp', 16100, 100 + r);
      v_sensor := pg_temp.item(v_name || '-TH-TOP', 'sensor', m_th, v_dh, v_rack, p_sensor => 'front_top');
      PERFORM pg_temp.device(v_sensor, 'snmp', 16100, 200 + r);
    END IF;

    -- top of rack: switch, patch panel, cable manager
    v_outlet := 1;
    v_it := pg_temp.item('SW-' || v_name, 'network', CASE WHEN r % 2 = 0 THEN m_nexus ELSE m_cat END, v_dh, v_rack, 42, 'front',
                         p_customer => v_customer, p_serial => 'FDO' || lpad((2400 + r)::text, 8, '0'));
    PERFORM pg_temp.link(v_pdu_a, v_outlet, v_it, 1, 'A');
    PERFORM pg_temp.link(v_pdu_b, v_outlet, v_it, 2, 'B');
    v_outlet := v_outlet + 1;
    PERFORM pg_temp.item('PP-' || v_name, 'passive', m_patch, v_dh, v_rack, 41, 'front');
    PERFORM pg_temp.item('CM-' || v_name, 'passive', m_cable, v_dh, v_rack, 40, 'front');

    -- servers from U10 upwards (2–5 per rack, more in the hot-spot racks), storage at U2 in every fifth rack
    v_servers := CASE WHEN v_hot THEN 7 ELSE 2 + r % 4 END;
    v_models := ARRAY[m_r750, m_r650, m_dl380];
    u := 10;
    FOR k IN 1..v_servers LOOP
      v_m := v_models[(r + k) % 3 + 1];
      v_h := CASE WHEN v_m = m_r650 THEN 1 ELSE 2 END;
      v_it := pg_temp.item('SRV-' || v_name || '-' || lpad(k::text, 2, '0'), 'server', v_m, v_dh, v_rack, u, 'front',
                           p_customer => v_customer, p_budget => CASE WHEN v_hot THEN 900 END,
                           p_serial => 'SN' || lpad((r * 100 + k)::text, 7, '0'));
      PERFORM pg_temp.link(v_pdu_a, v_outlet, v_it, 1, 'A');
      PERFORM pg_temp.link(v_pdu_b, v_outlet, v_it, 2, 'B');
      PERFORM pg_temp.device(v_it, 'snmp', 16100, r * 100 + k, p_interval => 60);
      v_outlet := v_outlet + 1;
      u := u + v_h;
    END LOOP;
    -- blanking panels: under the servers and right above them
    PERFORM pg_temp.item('BP-' || v_name || '-1', 'passive', m_blank, v_dh, v_rack, 9, 'front');
    PERFORM pg_temp.item('BP-' || v_name || '-2', 'passive', m_blank, v_dh, v_rack, u, 'front');
    IF r % 5 = 0 THEN
      v_it := pg_temp.item('STG-' || v_name, 'storage', m_netapp, v_dh, v_rack, 2, 'front', p_customer => v_customer,
                           p_serial => 'NA' || lpad(r::text, 8, '0'));
      PERFORM pg_temp.link(v_pdu_a, v_outlet, v_it, 1, 'A');
      PERFORM pg_temp.link(v_pdu_b, v_outlet, v_it, 2, 'B');
    END IF;
  END LOOP;

  -- two planned cabinets not on the floor plan yet (to try Edit layout › Cabinets not on plan)
  FOR k IN 1..2 LOOP
    v_rack := pg_temp.item('C0' || k, 'cabinet', m_rack, v_dh, p_status => 'planned', p_customer => 'Group IT');
    INSERT INTO cabinet_details (item_id, total_u, row_id, max_weight_kg, power_limit_kw)
    VALUES (v_rack, 42, (SELECT id FROM rows WHERE room_id = v_dh AND name = 'C'), 1000, 6);
  END LOOP;

  -- ===================== pick-lists =====================
  INSERT INTO picklists (list_type, value, sort_order) VALUES
    ('customer', 'Group IT', 1), ('customer', 'Finance', 2), ('customer', 'Retail Banking', 3), ('customer', 'HR', 4),
    ('department', 'Infrastructure', 1), ('department', 'Applications', 2), ('department', 'Network', 3),
    ('function', 'Production', 1), ('function', 'Development', 2), ('function', 'Backup', 3),
    ('vendor', 'Dell', 1), ('vendor', 'HPE', 2), ('vendor', 'Cisco', 3), ('vendor', 'NetApp', 4);
END $$;

-- ===================== default alarm rules =====================
-- What apply-template creates for a point (DefaultRules.cs, plan 14.1): template limits, temperature warning at the limit and
-- critical 5 °C above it, UPS on battery critical, generator not in Auto warning. Delay 60 s.
WITH p AS (
  SELECT pt.id, pt.role, t.default_low, t.default_high, COALESCE(t.default_severity, 'warning') AS sev
  FROM points pt
  JOIN items i ON i.id = pt.item_id
  LEFT JOIN model_point_templates t ON t.model_id = i.model_id AND t.role = pt.role AND lower(t.name) = lower(pt.name)
)
INSERT INTO alarm_rules (point_id, condition, threshold, delay_s, severity, message)
SELECT id, 'above', COALESCE(default_high, 27), 60, 'warning', NULL FROM p WHERE role = 'temperature'
UNION ALL SELECT id, 'above', COALESCE(default_high, 27) + 5, 60, 'critical', NULL FROM p WHERE role = 'temperature'
UNION ALL SELECT id, 'below', default_low, 60, sev, NULL FROM p WHERE role = 'temperature' AND default_low IS NOT NULL
UNION ALL SELECT id, 'equals', 2, 60, 'critical', 'On battery' FROM p WHERE role = 'ups_mode'
UNION ALL SELECT id, 'not_equals', 2, 60, 'warning', 'Not in Auto' FROM p WHERE role = 'gen_mode'
UNION ALL SELECT id, 'above', default_high, 60, sev, CASE WHEN role LIKE '%\_alarm' THEN 'Alarm' END FROM p
  WHERE role NOT IN ('temperature', 'ups_mode', 'gen_mode') AND default_high IS NOT NULL
UNION ALL SELECT id, 'below', default_low, 60, sev, NULL FROM p
  WHERE role NOT IN ('temperature', 'ups_mode', 'gen_mode') AND default_low IS NOT NULL;

-- ===================== demo users (phase 15) =====================
-- admin is created by the API on first start (password from DCIM_ADMIN_PASSWORD, default ChangeMe!123).
-- editor and viewer: password ChangeMe!123 (ASP.NET Core PasswordHasher v3), changed at the first sign-in.
INSERT INTO users (username, full_name, role, password_hash, must_change_password) VALUES
  ('editor', 'Demo editor', 'editor', 'AQAAAAIAAYagAAAAEO3te/y4HSYkd3DRim02nyVvgyUILh6e5mE4OO8AbRgVH0l6vgMNkadHfwKV5XoJ7Q==', true),
  ('viewer', 'Demo viewer', 'viewer', 'AQAAAAIAAYagAAAAEPA2yst6+q1CghqjiVgXoDGLX5x+THUZGDGItX+n5XVmcFHVo3g9IeBOtwX6opbiSQ==', true)
ON CONFLICT (username) DO NOTHING;
