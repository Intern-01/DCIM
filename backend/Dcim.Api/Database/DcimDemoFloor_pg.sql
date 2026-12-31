-- =====================================================================================
-- DCIM demo floor: one complete data centre floor with 200 racks. Loaded by scripts/reset-db.ps1 after DcimSeed_pg.sql; it also
-- works on a demo database that has been used since. Runs once: it stops if "Data Centre Floor" exists.
--
--   HQ Data Centre › Main › L1 › Data Centre Floor   33.0 × 26.4 m (55 × 44 tiles of 0.6 m)
--     Data hall        16.8 × 26.4 m: rows A–H, J, K of 20 racks, front to front over a 1.2 m cold aisle and back to back over a 1.2 m
--                      hot aisle; 12 CRACs at the ends of the hot aisles; 10 floor PDUs at the ends of the cold aisles
--     Corridor         1.8 m
--     UPS room         6.6 × 13.2 m: UPS-1 … UPS-4, their battery cabinets, the switchboard
--     Generator yard   7.8 × 13.2 m: GEN-1, GEN-2, two fuel tanks
--     Entrance         14.4 × 1.8 m, between the outside and the corridor
--     Network room     6.6 × 4.8 m: fibre frames of the lines from outside
--     Operations room  7.8 × 4.8 m: four desks and a video wall
--     Staging, store   6.6 × 6.6 m; Loading bay 7.8 × 6.6 m: the way of new equipment to the hall
--   Battery cabinets, desks, shelves and the like are no assets: they are the `fittings` of an area, drawn only.
--
--   "Data Hall 1" becomes this floor (so everything that points at it keeps working). The contents of Data Hall 2, UPS Room and
--   Generator Yard move in and those three empty rooms are removed. Other rooms are not touched.
--
--   Racks 1–20 on the simulator are A01–A10 and B01–B10 of the seed. The other 180 count on from 21: A11–A20, B11–B20, C01 … K20.
--   Racks 40(k−1)+1 … 40k stand on floor PDUs 2k−1 (feed A, left wall) and 2k (feed B, right wall).
--   GEN-1 → UPS-1 (FPDU-1, 5), UPS-2 (FPDU-2, 6);  GEN-2 → UPS-3 (FPDU-3, 7, 9), UPS-4 (FPDU-4, 8, 10).
--   Simulator addresses: docs/SIMULATOR.md.
-- =====================================================================================

CREATE FUNCTION pg_temp.fitem(p_name text, p_class text, p_model text, p_room bigint, p_cabinet bigint DEFAULT NULL,
                              p_u integer DEFAULT NULL, p_face text DEFAULT NULL, p_zside text DEFAULT NULL, p_sensor text DEFAULT NULL,
                              p_col double precision DEFAULT NULL, p_row double precision DEFAULT NULL, p_rot integer DEFAULT 0,
                              p_customer text DEFAULT NULL, p_serial text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_id bigint; v_model bigint;
BEGIN
  SELECT id INTO STRICT v_model FROM models WHERE name = p_model;
  INSERT INTO items (name, item_class, model_id, location_id, cabinet_id, u_position, face, zero_u_side, sensor_position,
                     grid_col, grid_row, rotation_deg, status, customer, serial_no, install_date)
  VALUES (p_name, p_class, v_model, p_room, p_cabinet, p_u, p_face, p_zside, p_sensor, p_col, p_row, p_rot, 'installed', p_customer,
          p_serial, DATE '2025-06-01')
  RETURNING id INTO v_id;
  INSERT INTO power_ports (item_id, name, port_index, kind, connector)
  SELECT v_id, t.name, t.port_index, t.kind, t.connector FROM model_power_port_templates t WHERE t.model_id = v_model;
  RETURN v_id;
END $$;

CREATE FUNCTION pg_temp.fport(p_item bigint, p_kind text, p_index integer) RETURNS bigint
LANGUAGE sql AS $$ SELECT id FROM power_ports WHERE item_id = p_item AND kind = p_kind AND port_index = p_index $$;

CREATE FUNCTION pg_temp.flink(p_source bigint, p_outlet integer, p_load bigint, p_inlet integer, p_feed text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO power_links (source_item_id, source_port_id, load_item_id, load_port_id, feed)
  VALUES (p_source, pg_temp.fport(p_source, 'outlet', p_outlet), p_load, pg_temp.fport(p_load, 'inlet', p_inlet), p_feed)
$$;

CREATE FUNCTION pg_temp.fdevice(p_item bigint, p_protocol text, p_port integer, p_n integer, p_unit integer DEFAULT NULL,
                                p_interval integer DEFAULT 30) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_dev bigint;
BEGIN
  INSERT INTO device_connections (item_id, protocol, host, port, snmp_version, modbus_unit_id, poll_interval_s)
  VALUES (p_item, p_protocol, '127.0.0.1', p_port, CASE WHEN p_protocol = 'snmp' THEN 'v2c' END, p_unit, p_interval) RETURNING id INTO v_dev;
  INSERT INTO points (device_connection_id, item_id, name, role, address, data_type, scale, "offset", unit)
  SELECT v_dev, p_item, t.name, t.role, replace(t.address, '{n}', p_n::text), t.data_type, t.scale, t."offset", t.unit
  FROM model_point_templates t JOIN items i ON i.model_id = t.model_id WHERE i.id = p_item ORDER BY t.id;
END $$;

-- What stands in an area and is no asset: `p_n` of a kind side by side, `p_step` metres apart from the first one.
CREATE FUNCTION pg_temp.ffit(p_kind text, p_n integer, p_across numeric, p_down numeric, p_step numeric DEFAULT 0, p_rot integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT jsonb_agg(jsonb_build_object('kind', p_kind, 'acrossM', round(p_across + k * p_step, 3), 'downM', p_down, 'rotationDeg', p_rot) ORDER BY k)
  FROM generate_series(0, p_n - 1) AS k
$$;

DO $$
DECLARE
  c_rack  constant text := 'NetShelter SX 42U AR3300';
  c_th    constant text := 'DPX2-T1H1 Temp/Humidity';
  c_rpdu  constant text := 'PX3-5190R Metered';
  c_fpdu  constant text := 'Galaxy PDU 150 kVA';
  c_ups   constant text := 'Liebert EXL S1 200 kVA';
  c_crac  constant text := 'CyberAir 3PRO DX 50 kW';
  v_rows  constant text[] := ARRAY['A','B','C','D','E','F','G','H','J','K'];
  v_cust  constant text[] := ARRAY['Group IT','Finance','Retail Banking','HR','Group IT'];
  v_srv   constant text[] := ARRAY['PowerEdge R750','PowerEdge R650','ProLiant DL380 Gen11'];
  v_hall bigint; v_old bigint[]; v_plan bigint; v_first_point bigint;
  v_row bigint; v_rack bigint; v_a bigint; v_b bigint; v_it bigint; v_id bigint; v_new boolean; v_fitted boolean; v_planned integer;
  v_fpdu bigint[] := ARRAY[]::bigint[]; v_ups bigint[] := ARRAY[]::bigint[]; v_gen bigint[] := ARRAY[]::bigint[];
  i integer; k integer; n integer := 20; r integer; u integer; v_out integer; v_pair integer; v_count integer;
  v_name text; v_customer text; v_model text; v_load record;
BEGIN
  IF EXISTS (SELECT 1 FROM locations WHERE name = 'Data Centre Floor') THEN RAISE EXCEPTION 'Data Centre Floor exists already'; END IF;
  SELECT id INTO STRICT v_hall FROM locations WHERE name = 'Data Hall 1' AND level = 'room';
  SELECT array_agg(id) INTO v_old FROM locations WHERE level = 'room' AND name IN ('Data Hall 2', 'UPS Room', 'Generator Yard');
  SELECT COALESCE(max(id), 0) INTO v_first_point FROM points;

  -- ===================== one location =====================
  UPDATE locations SET code = 'DCF', name = 'Data Centre Floor', length_m = 33, width_m = 26.4, area_m2 = 871.2,
                       power_capacity_kw = 400, cooling_capacity_kw = 600, updated_at = now() WHERE id = v_hall;
  UPDATE locations SET cooling_capacity_kw = 600, updated_at = now() WHERE level = 'site' AND name = 'HQ Data Centre' AND cooling_capacity_kw = 300;
  UPDATE floor_plans SET length_m = 33, width_m = 26.4, tile_size_m = 0.6, updated_at = now() WHERE room_id = v_hall RETURNING id INTO STRICT v_plan;
  INSERT INTO floor_areas (floor_plan_id, name, left_m, top_m, length_m, width_m, boundary, doors, fittings) VALUES
    (v_plan, 'Data hall',         0,    0,    16.8, 26.4, 'wall',  '[{"side":"right","atM":9.35,"widthM":1,"opens":"in"},{"side":"right","atM":23.82,"widthM":1.2,"opens":"in"}]', '[]'),
    (v_plan, 'Corridor',          16.8, 0,    1.8,  26.4, 'wall',  '[]', '[]'),
    (v_plan, 'UPS room',          18.6, 0,    6.6,  13.2, 'wall',  '[{"side":"left","atM":9.35,"widthM":1,"opens":"in"}]',
      pg_temp.ffit('battery_cabinet', 8, 0.675, 2.15, 0.75) || pg_temp.ffit('switchboard', 5, 1.7, 12.8, 0.8, 180)),
    (v_plan, 'Generator yard',    25.2, 0,    7.8,  13.2, 'fence', '[{"side":"right","atM":8.7,"widthM":3,"opens":"in"}]', pg_temp.ffit('fuel_tank', 2, 2.4, 3.2, 3.2)),
    (v_plan, 'Entrance',          18.6, 13.2, 14.4, 1.8,  'wall',  '[{"side":"left","atM":0.9,"widthM":1.2,"opens":"in"},{"side":"right","atM":0.9,"widthM":1.2,"opens":"in"}]', '[]'),
    (v_plan, 'Network room',      18.6, 15,   6.6,  4.8,  'wall',  '[{"side":"top","atM":5.4,"widthM":1,"opens":"in"}]', pg_temp.ffit('fibre_frame', 6, 1.55, 3.6, 0.7)),
    (v_plan, 'Operations room',   25.2, 15,   7.8,  4.8,  'wall',  '[{"side":"top","atM":1.2,"widthM":1,"opens":"in"}]',
      pg_temp.ffit('desk', 4, 1.5, 2.75, 1.6, 180) || pg_temp.ffit('video_wall', 1, 3.9, 4.5, 0, 180)),
    (v_plan, 'Staging and store', 18.6, 19.8, 6.6,  6.6,  'wall',  '[{"side":"left","atM":4.02,"widthM":1.8,"opens":"in"},{"side":"right","atM":4.02,"widthM":1.8,"opens":"in"}]',
      pg_temp.ffit('shelf', 5, 0.9, 6.25, 1.2, 180) || pg_temp.ffit('workbench', 2, 1.5, 2.3, 1.9) || pg_temp.ffit('trolley', 1, 5.4, 2.3)),
    (v_plan, 'Loading bay',       25.2, 19.8, 7.8,  6.6,  'wall',  '[{"side":"right","atM":4.02,"widthM":3,"opens":"in"}]',
      pg_temp.ffit('pallet', 3, 1, 5.95, 1.5) || pg_temp.ffit('pallet', 2, 1, 2.1, 1.5) || pg_temp.ffit('pallet_jack', 1, 4.7, 2.1, 0, 90));

  -- floor vents fill the five cold aisles, where the rack fronts face each other: A–B, C–D, E–F, G–H, J–K
  UPDATE floor_plans SET vent_tiles = (
    SELECT array_agg(v.n ORDER BY r.y, c.x, v.k) FROM unnest(ARRAY[5,6, 13,14, 21,22, 29,30, 37,38]) AS r(y)
    CROSS JOIN generate_series(4, 23) AS c(x) CROSS JOIN LATERAL (VALUES (1, c.x), (2, r.y)) AS v(k, n)) WHERE id = v_plan;

  -- planned racks take the last places of row K; names stay unique on the floor
  v_planned := 0;
  FOR v_id IN SELECT id FROM items WHERE location_id = v_hall AND item_class = 'cabinet' AND status = 'planned' ORDER BY name DESC LOOP
    UPDATE items SET name = 'K' || (20 - v_planned), updated_at = now() WHERE id = v_id;
    v_planned := v_planned + 1;
  END LOOP;

  UPDATE items SET location_id = v_hall, updated_at = now() WHERE location_id = ANY (v_old);
  UPDATE items SET grid_col = NULL, grid_row = NULL WHERE location_id = v_hall;
  UPDATE items SET name = replace(name, 'DH1-TH-', 'HALL-TH-') WHERE location_id = v_hall AND name LIKE 'DH1-TH-%';

  -- ===================== UPS room, generator yard, network room =====================
  FOR k IN 1..2 LOOP
    SELECT id INTO v_id FROM items WHERE location_id = v_hall AND name = 'GEN-' || k;
    IF v_id IS NULL THEN
      v_id := pg_temp.fitem('GEN-' || k, 'generator', 'C15 500 kVA', v_hall, p_serial => 'CAT-C15-000' || k);
      INSERT INTO power_equipment_details (item_id, rating_kva, rating_kw, output_voltage, phase, fuel_tank_l, metered)
      VALUES (v_id, 500, 400, 400, 3, 1000, true);
      PERFORM pg_temp.fdevice(v_id, 'modbus', 1502, 7, 7);
    END IF;
    UPDATE items SET grid_col = 44.8333, grid_row = CASE k WHEN 1 THEN 8 ELSE 18 END, rotation_deg = 0 WHERE id = v_id;
    v_gen := v_gen || v_id;
  END LOOP;

  FOR k IN 1..4 LOOP
    SELECT id INTO v_id FROM items WHERE location_id = v_hall AND name = 'UPS-' || k;
    IF v_id IS NULL THEN
      v_id := pg_temp.fitem('UPS-' || k, 'ups', c_ups, v_hall, p_serial => 'VRT-EXL-100' || k);
      INSERT INTO power_equipment_details (item_id, rating_kva, rating_kw, input_voltage, output_voltage, phase, redundancy_group, metered)
      VALUES (v_id, 200, 200, 400, 400, 3, CASE WHEN k % 2 = 1 THEN 'UPS A' ELSE 'UPS B' END, true);
      PERFORM pg_temp.fdevice(v_id, 'modbus', 1502, k + 2, k + 2);
      PERFORM pg_temp.flink(v_gen[2], k - 2, v_id, 1, CASE WHEN k % 2 = 1 THEN 'A' ELSE 'B' END);
    END IF;
    UPDATE items SET grid_col = CASE WHEN k % 2 = 1 THEN 33.5 ELSE 37.5 END, grid_row = CASE WHEN k <= 2 THEN 7 ELSE 13 END, rotation_deg = 0 WHERE id = v_id;
    v_ups := v_ups || v_id;
  END LOOP;
  UPDATE items SET grid_col = 36, grid_row = 17 WHERE location_id = v_hall AND name = 'UPS-RM-TH';
  v_id := pg_temp.fitem('NET-RM-TH', 'sensor', c_th, v_hall, p_sensor => 'room', p_col => 32, p_row => 31);
  PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, 26);

  -- ===================== data hall: PDUs, CRACs, room sensors =====================
  FOR k IN 1..10 LOOP
    v_pair := (k + 1) / 2;
    SELECT id INTO v_id FROM items WHERE location_id = v_hall AND name = 'FPDU-' || k;
    IF v_id IS NULL THEN
      v_id := pg_temp.fitem('FPDU-' || k, 'floor_pdu', c_fpdu, v_hall);
      INSERT INTO power_equipment_details (item_id, rating_kva, input_voltage, output_voltage, phase, rating_a, redundancy_group, metered)
      VALUES (v_id, 150, 400, 230, 3, 216, CASE WHEN k % 2 = 1 THEN 'A' ELSE 'B' END, true);
      PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, k);
      PERFORM pg_temp.flink(v_ups[CASE WHEN v_pair IN (1, 3) THEN 1 ELSE 3 END + (k + 1) % 2],
                            CASE v_pair WHEN 3 THEN 2 WHEN 2 THEN 1 ELSE v_pair - 2 END, v_id, 1, CASE WHEN k % 2 = 1 THEN 'A' ELSE 'B' END);
    END IF;
    -- 40 racks a PDU: 42 ways instead of the 24 of the model
    INSERT INTO power_ports (item_id, name, port_index, kind, connector)
    SELECT v_id, 'Breaker ' || x, x, 'outlet', 'IEC 60309 32A' FROM generate_series(1, 42) x
    ON CONFLICT (item_id, kind, port_index) DO NOTHING;
    UPDATE items SET grid_col = CASE WHEN k % 2 = 1 THEN 0.25 ELSE 26.25 END, grid_row = 5.3333 + (v_pair - 1) * 8,
                     rotation_deg = CASE WHEN k % 2 = 1 THEN 270 ELSE 90 END WHERE id = v_id;
    v_fpdu := v_fpdu || v_id;
  END LOOP;

  FOR k IN 1..12 LOOP
    SELECT id INTO v_id FROM items WHERE location_id = v_hall AND name = 'CRAC-' || k;
    IF v_id IS NULL THEN
      v_id := pg_temp.fitem('CRAC-' || k, 'crac', c_crac, v_hall, p_serial => 'STZ-3PRO-' || lpad(k::text, 4, '0'));
      INSERT INTO power_equipment_details (item_id, rating_kw) VALUES (v_id, 50);   -- cooling capacity
      PERFORM pg_temp.fdevice(v_id, 'modbus', 1502, k, 10 + k);
    END IF;
    i := (k - 1) / 2;   -- pairs from the top wall down: corner, four hot aisles, corner
    UPDATE items SET grid_col = CASE WHEN k % 2 = 1 THEN 0.25 ELSE 26.25 END,
                     grid_row = CASE i WHEN 0 THEN 0.25 WHEN 5 THEN 40.75 ELSE 8.5 + (i - 1) * 8 END,
                     rotation_deg = CASE WHEN k % 2 = 1 THEN 270 ELSE 90 END WHERE id = v_id;
  END LOOP;

  -- in the walkways by the walls, at the ends of the first and the last cold aisle
  UPDATE items SET grid_col = CASE WHEN right(name, 1) IN ('1', '3') THEN 2 ELSE 25 END,
                   grid_row = CASE WHEN right(name, 1) IN ('1', '2') THEN 5 ELSE 37 END
  WHERE location_id = v_hall AND name LIKE 'HALL-TH-%';

  -- ===================== rows and racks =====================
  UPDATE cabinet_details SET row_id = NULL WHERE item_id IN (SELECT id FROM items WHERE location_id = v_hall);
  FOR i IN 1..10 LOOP
    INSERT INTO rows (room_id, name) VALUES (v_hall, v_rows[i])
    ON CONFLICT (room_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_row;
    FOR k IN 1..20 LOOP
      v_name := v_rows[i] || lpad(k::text, 2, '0');
      SELECT id INTO v_rack FROM items WHERE location_id = v_hall AND item_class = 'cabinet' AND name = v_name;
      v_new := v_rack IS NULL;
      IF i <= 2 AND k <= 10 THEN r := (i - 1) * 10 + k; ELSE n := n + 1; r := n; END IF;
      v_customer := v_cust[(r % 5) + 1];
      IF v_new THEN
        v_rack := pg_temp.fitem(v_name, 'cabinet', c_rack, v_hall, p_customer => v_customer);
        INSERT INTO cabinet_details (item_id, total_u, max_weight_kg, power_limit_kw) VALUES (v_rack, 42, 1000, 6);
      END IF;
      UPDATE cabinet_details SET row_id = v_row WHERE item_id = v_rack;
      UPDATE items SET grid_col = 3 + k, grid_row = 3 + (i - 1) * 4, rotation_deg = CASE WHEN i % 2 = 1 THEN 0 ELSE 180 END WHERE id = v_rack;

      CONTINUE WHEN (SELECT status FROM items WHERE id = v_rack) = 'planned';
      SELECT EXISTS (SELECT 1 FROM items WHERE cabinet_id = v_rack AND item_class = 'rack_pdu') INTO v_fitted;
      CONTINUE WHEN v_fitted;

      -- two metered rack PDUs and a front sensor; every fifth rack is measured at three heights
      v_a := pg_temp.fitem(v_name || '-PDU-A', 'rack_pdu', c_rpdu, v_hall, v_rack, p_zside => 'left');
      v_b := pg_temp.fitem(v_name || '-PDU-B', 'rack_pdu', c_rpdu, v_hall, v_rack, p_zside => 'right');
      INSERT INTO power_equipment_details (item_id, input_voltage, output_voltage, phase, rating_a, metered)
      VALUES (v_a, 230, 230, 1, 32, true), (v_b, 230, 230, 1, 32, true);
      PERFORM pg_temp.fdevice(v_a, 'snmp', 16100, 2 * r - 1);
      PERFORM pg_temp.fdevice(v_b, 'snmp', 16100, 2 * r);
      v_pair := (r - 1) / 40;
      v_out := r - v_pair * 40 + CASE WHEN v_pair = 0 THEN 1 ELSE 0 END;    -- FPDU-1 breaker 21 feeds B05-PDU-B
      PERFORM pg_temp.flink(v_fpdu[v_pair * 2 + 1], v_out, v_a, 1, 'A');
      PERFORM pg_temp.flink(v_fpdu[v_pair * 2 + 2], v_out, v_b, 1, 'B');
      v_id := pg_temp.fitem(v_name || '-TH', 'sensor', c_th, v_hall, v_rack, p_sensor => 'front_mid');
      PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, 1000 + r);
      IF r % 5 = 2 THEN
        v_id := pg_temp.fitem(v_name || '-TH-BTM', 'sensor', c_th, v_hall, v_rack, p_sensor => 'front_bottom');
        PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, 2000 + r);
        v_id := pg_temp.fitem(v_name || '-TH-TOP', 'sensor', c_th, v_hall, v_rack, p_sensor => 'front_top');
        PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, 3000 + r);
      END IF;

      IF v_new AND k = 20 THEN                                       -- end of row: network rack
        FOR u IN 0..3 LOOP
          PERFORM pg_temp.fitem('SW-' || v_name || '-' || (u + 1), 'network', CASE WHEN u < 2 THEN 'Nexus 93180YC-FX' ELSE 'Catalyst 9300-48P' END,
                                v_hall, v_rack, 42 - 3 * u, 'front', p_customer => v_customer, p_serial => 'FDO' || lpad((90000 + r * 10 + u)::text, 8, '0'));
          PERFORM pg_temp.fitem('PP-' || v_name || '-' || (u + 1), 'passive', 'Patch Panel 48-port Cat6A', v_hall, v_rack, 41 - 3 * u, 'front');
          PERFORM pg_temp.fitem('CM-' || v_name || '-' || (u + 1), 'passive', 'Cable Manager 1U', v_hall, v_rack, 40 - 3 * u, 'front');
        END LOOP;
      ELSIF v_new THEN
        PERFORM pg_temp.fitem('SW-' || v_name, 'network', CASE WHEN r % 2 = 0 THEN 'Nexus 93180YC-FX' ELSE 'Catalyst 9300-48P' END, v_hall, v_rack, 42, 'front',
                              p_customer => v_customer, p_serial => 'FDO' || lpad((90000 + r * 10)::text, 8, '0'));
        PERFORM pg_temp.fitem('PP-' || v_name, 'passive', 'Patch Panel 48-port Cat6A', v_hall, v_rack, 41, 'front');
        PERFORM pg_temp.fitem('CM-' || v_name, 'passive', 'Cable Manager 1U', v_hall, v_rack, 40, 'front');
        u := 4 + (r % 3) * 2;
        IF k = 10 THEN                                               -- middle of the row: storage rack
          FOR v_count IN 1..3 LOOP
            PERFORM pg_temp.fitem('STG-' || v_name || '-' || v_count, 'storage', 'AFF A400', v_hall, v_rack, u, 'front', p_customer => v_customer,
                                  p_serial => 'NA' || lpad((r * 10 + v_count)::text, 8, '0'));
            u := u + 4;
          END LOOP;
          v_count := 1;
        ELSE                                                         -- rows J and K are still filling up
          v_count := CASE WHEN i >= 9 THEN 1 + r % 4 ELSE 3 + (r * 7) % 8 END;
        END IF;
        PERFORM pg_temp.fitem('BP-' || v_name || '-1', 'passive', 'Blanking Panel 1U', v_hall, v_rack, u, 'front');
        u := u + 1;
        FOR v_out IN 1..v_count LOOP
          v_model := v_srv[(r + v_out) % 3 + 1];
          v_id := pg_temp.fitem('SRV-' || v_name || '-' || lpad(v_out::text, 2, '0'), 'server', v_model, v_hall, v_rack, u, 'front',
                                p_customer => v_customer, p_serial => 'SN' || lpad((r * 100 + v_out)::text, 7, '0'));
          PERFORM pg_temp.fdevice(v_id, 'snmp', 16100, r * 100 + v_out, p_interval => 60);
          u := u + CASE WHEN v_model = 'PowerEdge R650' THEN 1 ELSE 2 END;
        END LOOP;
        PERFORM pg_temp.fitem('BP-' || v_name || '-2', 'passive', 'Blanking Panel 1U', v_hall, v_rack, u, 'front');
      END IF;

      -- power: PSU1 → PDU-A, PSU2 → PDU-B for everything in the rack that has no feed yet
      v_out := 1;
      FOR v_load IN SELECT x.id FROM items x WHERE x.cabinet_id = v_rack AND x.item_class IN ('server', 'network', 'storage')
                      AND NOT EXISTS (SELECT 1 FROM power_links l WHERE l.load_item_id = x.id) ORDER BY x.u_position DESC LOOP
        PERFORM pg_temp.flink(v_a, v_out, v_load.id, 1, 'A');
        PERFORM pg_temp.flink(v_b, v_out, v_load.id, 2, 'B');
        v_out := v_out + 1;
      END LOOP;
    END LOOP;
  END LOOP;

  -- ===================== rear sensors: five along each hot aisle, at the top of the rear door =====================
  -- the aisles between two rows take them from both sides in turn; row K ends in planned racks, so its last one is K17
  FOR v_id, v_name, r IN
    SELECT x.id, x.name, CASE WHEN g.i <= 2 AND g.k <= 10 THEN (g.i - 1) * 10 + g.k
                              WHEN g.i <= 2 THEN 10 * g.i + g.k ELSE (g.i - 1) * 20 + g.k END
    FROM (SELECT s.i, s.k FROM (VALUES (1,2),(1,6),(1,10),(1,14),(1,18), (2,2),(3,6),(2,10),(3,14),(2,18), (4,2),(5,6),(4,10),(5,14),(4,18),
                                       (6,2),(7,6),(6,10),(7,14),(6,18), (8,2),(9,6),(8,10),(9,14),(8,18), (10,2),(10,6),(10,10),(10,14),(10,17)) AS s(i, k)) g
    JOIN items x ON x.location_id = v_hall AND x.item_class = 'cabinet' AND x.name = v_rows[g.i] || lpad(g.k::text, 2, '0')
    ORDER BY g.i, g.k
  LOOP
    v_it := pg_temp.fitem(v_name || '-TH-REAR', 'sensor', c_th, v_hall, v_id, p_sensor => 'rear_top');
    PERFORM pg_temp.fdevice(v_it, 'snmp', 16100, 4000 + r);
  END LOOP;

  -- ===================== remove the rooms that are empty now (their floor plans go with them) =====================
  IF v_old IS NOT NULL THEN
    DELETE FROM rows WHERE room_id = ANY (v_old);
    DELETE FROM locations WHERE id = ANY (v_old);
  END IF;

  -- ===================== alarm rules for the new points, as in the seed =====================
  WITH p AS (
    -- the back of a rack is meant to be hot: 40 / 45 °C there (Modules/Alarms/DefaultRules.cs)
    SELECT pt.id, pt.role, t.default_low, CASE WHEN pt.role = 'temperature' AND it.sensor_position LIKE 'rear%' THEN 40 ELSE t.default_high END AS default_high, COALESCE(t.default_severity, 'warning') AS sev
    FROM points pt JOIN items it ON it.id = pt.item_id
    LEFT JOIN model_point_templates t ON t.model_id = it.model_id AND t.role = pt.role AND lower(t.name) = lower(pt.name)
    WHERE pt.id > v_first_point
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
END $$;
