// Builds backend/Dcim.Api/Database/catalogue.tsv, the model catalogue behind Settings > Models > Import from catalogue.
// Source: https://github.com/netbox-community/devicetype-library (CC0 1.0). Only names and figures are taken, no pictures.
//
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/netbox-community/devicetype-library.git <folder>
//   git -C <folder> sparse-checkout set device-types rack-types
//   node scripts/build-catalogue.mjs <folder>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) throw new Error("Usage: node scripts/build-catalogue.mjs <folder of devicetype-library>");
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "backend", "Dcim.Api", "Database", "catalogue.tsv");

const TO_KG = { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 };
const TO_MM = { mm: 1, in: 25.4 };

/** The files are flat: single values at the start of a line, and lists of parts under a heading. */
function read(text) {
  const values = {};
  const parts = {};
  let list = null;
  for (const line of text.split(/\r?\n/)) {
    const top = /^([a-z_-]+):\s*(.*)$/.exec(line);
    if (top) {
      list = null;
      const quoted = /^(['"])(.*)\1\s*(?:#.*)?$/.exec(top[2]);
      const value = quoted ? (quoted[1] === "'" ? quoted[2].replaceAll("''", "'") : quoted[2].replaceAll('\\"', '"')) : top[2].replace(/\s+#.*$/, "").trim();
      if (value && value !== "|" && value !== ">" && value !== "|-" && value !== ">-") values[top[1]] = value;
      else parts[(list = top[1])] = [];
    } else if (list && /^\s*- /.test(line)) parts[list].push(line);
    else if (list && parts[list].length) parts[list][parts[list].length - 1] += `\n${line}`;
  }
  return { values, parts };
}

const number = (v) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);
const round = (v, digits) => (v === null ? null : Number(v.toFixed(digits)));
const clean = (v) => (v ?? "").replace(/\s+/g, " ").trim();

const UPS = /\bups(\b|\d)|smart-ups|smart\d+crm|^(smt|smx|srt|surt|sua|smc|su)[\d-]|symmetra|liebert (gxt|psi|its)|\b(5|9)px/i;
const STORAGE_MAKES = /^(netapp|synology|qnap|vast data|exagrid|pure storage|quantum|overland-tandberg|ugreen|truenas|ixsystems|infinidat|nimble)/i;
const STORAGE = /powervault|powerstore|unity|\bmsa\b|3par|primera|alletra|nimble|storeonce|storeeasy|storwize|flashsystem|dorado|oceanstor|\bjbod\b|disk shelf|equallogic|compellent|isilon|data ?domain|thinksystem d[em]|eternus|p2000/i;
const SERVER_MAKES = /^(supermicro|xfusion|intel|apple|asus|asrockrack|gigabyte|tyan|quanta|inspur|oracle|nvidia|hp|ibm|lenovo|fujitsu)$/i;
const SERVER = /poweredge|proliant|primergy|thinksystem s|thinkserver|system x|synergy|apollo|fusionserver|ucsc|ucs c\d|vxrail|2288h|hyperflex|\bdgx\b|precision/i;
const PASSIVE = /patch|panel|blank|cable (manag|organ)|shelf|fib(er|re)|cassette|drawer|brush|filler/i;

/** The library does not say what a model is: a first guess from its parts and name. It can be changed before the import. */
function classOf(make, model, u, parts) {
  const name = `${make} ${model}`;
  const ports = parts.interfaces?.length ?? 0;
  if (UPS.test(model) && ports < 8) return "ups";
  if (parts["power-outlets"]) return "rack_pdu";
  if (STORAGE_MAKES.test(make) || STORAGE.test(name)) return "storage";
  if (SERVER.test(name)) return "server";
  if (!ports && !parts["power-ports"] && !parts["module-bays"]) return "passive";
  if (!ports && PASSIVE.test(name)) return "passive";
  return SERVER_MAKES.test(make) && ports < 12 ? "server" : "network";
}

const rows = [];
const seen = new Set();
const makes = new Map();
function add(row) {
  // one spelling for a make that appears as "NETGEAR" and "Netgear"
  const make = row[1].toLowerCase();
  row[1] = makes.get(make) ?? row[1];
  makes.set(make, row[1]);
  const key = `${row[1]}\t${row[2]}`.toLowerCase();
  if (!row[1] || !row[2] || seen.has(key)) return;
  seen.add(key);
  rows.push(row.map((v) => (v === null ? "" : String(v))));
}

function files(folder) {
  return readdirSync(join(source, folder)).sort().flatMap((make) => readdirSync(join(source, folder, make)).sort().filter((f) => /\.ya?ml$/.test(f)).map((f) => readFileSync(join(source, folder, make, f), "utf8")));
}

for (const text of files("device-types")) {
  const { values: v, parts } = read(text);
  const height = number(v.u_height) ?? 0;
  // racks and what goes in them: no cameras, phones or parts of a chassis; of the 0U models only power strips
  if (v.subdevice_role === "child" || (height === 0 && !parts["power-outlets"]) || height > 60) continue;
  const inlets = parts["power-ports"] ?? [];
  const draw = Math.max(0, ...inlets.map((p) => number(/maximum_draw: *(\d+)/.exec(p)?.[1]) ?? 0));
  const itemClass = classOf(v.manufacturer, v.model, height, parts);
  if (height === 0 && itemClass !== "rack_pdu") continue;
  const weight = number(v.weight);
  add([
    itemClass, clean(v.manufacturer), clean(v.model), clean(v.part_number), Math.ceil(height), v.is_full_depth === "true" ? 1 : 0,
    round(weight && weight * (TO_KG[v.weight_unit] ?? 1), 2) || null, null, null, null,
    itemClass === "rack_pdu" || itemClass === "ups" ? null : draw || null, inlets.length && inlets.length <= 16 ? inlets.length : null, "",
  ]);
}
for (const text of files("rack-types")) {
  const { values: v } = read(text);
  const mm = (key) => round(number(v[key]) && number(v[key]) * (TO_MM[v.outer_unit] ?? 1), 0) || null;
  const weight = number(v.weight);
  add([
    "cabinet", clean(v.manufacturer), clean(v.model), "", number(v.u_height), 0, round(weight && weight * (TO_KG[v.weight_unit] ?? 1), 2) || null,
    mm("outer_width"), mm("outer_depth"), mm("outer_height"), null, null, clean(v.description),
  ]);
}

rows.sort((a, b) => a[1].localeCompare(b[1], "en", { sensitivity: "base" }) || a[2].localeCompare(b[2], "en", { numeric: true, sensitivity: "base" }));
const head = ["class", "make", "model", "part_number", "u", "full_depth", "weight_kg", "width_mm", "depth_mm", "height_mm", "nameplate_w", "psu_count", "description"];
writeFileSync(target, [head, ...rows].map((r) => r.join("\t")).join("\n") + "\n");
console.log(`${rows.length} models → ${target}`);
