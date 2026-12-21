# Device simulator

`backend/Dcim.DeviceSimulator` plays every device in the demo seed on 127.0.0.1, so the API has something real to poll.

```powershell
dotnet run --project backend/Dcim.DeviceSimulator
dotnet run --project backend/Dcim.DeviceSimulator -- --outage on      # hold the utility failure on
dotnet run --project backend/Dcim.DeviceSimulator -- --outage off     # never fail
```

| Protocol | Listens on | Devices |
|---|---|---|
| Modbus TCP | 127.0.0.1:1502 | units 1–4 |
| SNMP v1 / v2c | 127.0.0.1:16100/udp | enterprise tree `1.3.6.1.4.1.55555` |
| BACnet/IP | 127.0.0.1:47809/udp | device 1002 |

Options: `--modbus-port`, `--snmp-port`, `--bacnet-port`. Any SNMP community is accepted. SNMPv3 is not simulated; the driver supports it for real devices.

## Behaviour

| Item | Value |
|---|---|
| Rack inlet | 22.0–24.9 °C by rack; A04 28.2 °C, B07 28.0 °C (above the 27 °C limit) |
| Movement | drift (7 / 23 / 61 min sines) + noise (new every 5 s) + daily cycle (warmest 15:00 UTC+8) |
| Rack PDU load | 1.0–2.2 kW per feed; A04 and B07 3.3 kW per feed; feed A 4 % above feed B |
| Utility failure | minute 10 and 40 of every hour, 2 minutes |
| During a failure | UPS mode 2, UPS alarm 1, input 0 V, battery −0.08 %/s, inlet +0.6 °C, CRAC return +0.8 °C |
| Generator | starts 10 s into a failure, runs until 60 s after it ends, about 42 kW |
| After a failure | battery recharges +0.01 %/s |
| Floor PDU 1 | every PDU-A plus B05-PDU-B (B05 is deliberately mis-wired) |
| Floor PDU 2 | every other PDU-B |
| UPS-1 / UPS-2 | floor PDU 1 / floor PDU 2 load ÷ 0.98 + 0.8 kW, 180 kW capacity |

## Enum codes

| Role | Codes |
|---|---|
| `ups_mode` | 1 Online · 2 On battery · 3 Bypass |
| `gen_status` | 0 Stopped · 1 Running |
| `gen_mode` | 0 Off · 1 Manual · 2 Auto |
| `crac_status` | 0 Off · 1 On |
| `*_alarm` | 0 Normal · 1 Alarm |

The API turns these into `last_text` (`Modules/Collection/DeviceReader.cs`, `EnumLabels`).

## Modbus TCP (port 1502)

Function 3 (holding) and 4 (input) return the same map. Addresses are 1-based, as stored on the points.

**Units 1 and 2: UPS-1, UPS-2**

| Register | Value | Type | Scale |
|---|---|---|---|
| 40001 | mode | enum | 1 |
| 40002 | load % | uint16 | 1 |
| 40003 | battery % | uint16 | 1 |
| 40004 | runtime min | uint16 | 1 |
| 40005 | input V | uint16 | 0.1 |
| 40006 | output V | uint16 | 0.1 |
| 40007 | output A | uint16 | 0.1 |
| 40008 | frequency Hz | uint16 | 0.01 |
| 40009 | output kW | uint16 | 0.1 |
| 40010 | alarm | enum | 1 |

**Unit 3: GEN-1**

| Register | Value | Type | Scale |
|---|---|---|---|
| 40001 | status | enum | 1 |
| 40002 | mode | enum | 1 |
| 40003 | fuel % | uint16 | 1 |
| 40004 | starter battery V | uint16 | 0.1 |
| 40005–40006 | run hours | uint32, high word first | 1 |
| 40007 | output V | uint16 | 0.1 |
| 40008 | output A | uint16 | 0.1 |
| 40009 | output kW | uint16 | 0.1 |
| 40010 | frequency Hz | uint16 | 0.01 |
| 40011 | engine °C | uint16 | 0.1 |
| 40012 | oil kPa | uint16 | 1 |
| 40013 | alarm | enum | 1 |

**Unit 4: CRAC-1**

| Register | Value | Type | Scale |
|---|---|---|---|
| 40001 | status | enum | 1 |
| 40002 | supply °C | int16 | 0.1 |
| 40003 | return °C | int16 | 0.1 |
| 40004 | humidity % | uint16 | 0.1 |
| 40005 | alarm | enum | 1 |

An unknown unit answers exception 11, a register past the end answers exception 2.

## SNMP (port 16100)

Root `1.3.6.1.4.1.55555`. GET only; an unknown OID gives `noSuchObject` (v2c) or `noSuchName` (v1).

| OID | Value | Type | Scale |
|---|---|---|---|
| `.1.n.1` | temperature °C | Integer32 | 0.1 |
| `.1.n.2` | humidity % | Integer32 | 0.1 |
| `.2.n.1` | rack PDU kW | Gauge32 | 0.01 |
| `.2.n.2` | rack PDU A | Gauge32 | 0.01 |
| `.2.n.3` | rack PDU V | Gauge32 | 0.1 |
| `.2.n.4` | rack PDU kWh | Counter32 | 0.1 |
| `.3.n.1–4` | floor PDU kW, A, V, kWh | as rack PDU | as rack PDU |

| Table | n |
|---|---|
| `.1` sensors | 1–10 A01–A10 · 11–20 B01–B10 · 21–24 data hall room sensors · 25 UPS room |
| `.2` rack PDUs | 2r−1 = rack r PDU-A · 2r = rack r PDU-B (r as above) |
| `.3` floor PDUs | 1 FPDU-1 · 2 FPDU-2 |

## BACnet/IP (port 47809, device 1002 = CRAC-2)

| Object | Value | Present-value type |
|---|---|---|
| binary-value:1 | status | enumerated |
| analog-value:1 | supply °C | real |
| analog-value:2 | return °C | real |
| analog-value:3 | humidity % | real |
| binary-value:2 | alarm | enumerated |

Answers Who-Is and ReadProperty (present-value, object-name, object-identifier).

## Point address formats (API)

| Protocol | Address | Data types |
|---|---|---|
| SNMP | numeric OID, leading dot optional | int32, gauge, counter, enum, … |
| Modbus | `4xxxx` holding / `3xxxx` input, six digits also accepted; `:lw` = low word first | int16, uint16, int32, uint32, float32, enum |
| BACnet | `analog-value:1`, `binary-input:3`, `multi-state-value:2`, … | real, enum |
