namespace Dcim.DeviceSimulator;

/// <summary>
/// Every simulated reading, computed from the clock so all three protocol servers agree.
/// Layout matches the demo seed (DcimSeed_pg.sql): 20 racks (r = 1–10 row A, 11–20 row B), hot spots A04 and B07,
/// rack PDU n = 2r−1 (feed A) and 2r (feed B), B05's B feed wired to floor PDU 1, two UPS, one generator, two CRACs.
/// The register / OID map is documented in docs/SIMULATOR.md.
/// </summary>
public sealed class World(TimeProvider clock)
{
    public const int Racks = 20;
    public const double UpsCapacityKw = 180;          // 200 kVA at 0.9 pf
    public const int OutageCycleS = 30 * 60;          // utility fails every 30 minutes ...
    public const int OutageStartS = 10 * 60;          // ... at minute 10 and 40 of the hour
    public const int OutageLengthS = 120;             // ... for 2 minutes
    public const int GeneratorStartDelayS = 10;
    public const int GeneratorCooldownS = 60;

    /// <summary>Forces an outage on or off (for tests); null = follow the schedule.</summary>
    public bool? OutageOverride { get; set; }

    private double Seconds => clock.GetUtcNow().ToUnixTimeMilliseconds() / 1000.0;

    private static bool IsHot(int r) => r is 4 or 17;   // A04, B07

    // ---- outage schedule ----
    /// <summary>Seconds into the current 30-minute cycle.</summary>
    private double CycleS => ((Seconds % OutageCycleS) + OutageCycleS) % OutageCycleS;

    public bool OnBattery => OutageOverride ?? (CycleS >= OutageStartS && CycleS < OutageStartS + OutageLengthS);

    /// <summary>Seconds since the outage started (0 when there is none).</summary>
    private double OutageElapsedS => OutageOverride == true ? 60 : OnBattery ? CycleS - OutageStartS : 0;

    /// <summary>Seconds since the last outage ended (large when none in this cycle yet).</summary>
    private double SinceOutageEndS
    {
        get
        {
            if (OutageOverride is not null) return OutageOverride.Value ? 0 : 3600;
            var end = OutageStartS + OutageLengthS;
            return CycleS >= end ? CycleS - end : CycleS + OutageCycleS - end;
        }
    }

    public bool GeneratorRunning =>
        (OnBattery && OutageElapsedS >= GeneratorStartDelayS) || (!OnBattery && SinceOutageEndS < GeneratorCooldownS);

    // ---- smooth movement ----
    /// <summary>Slow drift in [-1, 1] that differs per key: three sines of 7, 23 and 61 minutes plus a little jitter.</summary>
    private double Drift(int key)
    {
        var t = Seconds;
        var p = key * 1.618;
        return 0.5 * Math.Sin(t / 420 + p) + 0.3 * Math.Sin(t / 1380 + 2 * p) + 0.2 * Math.Sin(t / 3660 + 3 * p);
    }

    /// <summary>Measurement noise in [-1, 1]: new for every 5-second slot, different per key, the same for every reader in that slot.</summary>
    private double Noise(int key)
    {
        unchecked
        {
            var h = (ulong)(long)Math.Floor(Seconds / 5) * 0x9E3779B97F4A7C15UL ^ (ulong)key * 0xBF58476D1CE4E5B9UL;
            h ^= h >> 31; h *= 0x94D049BB133111EBUL; h ^= h >> 29;
            return h % 20001 / 10000.0 - 1;
        }
    }

    /// <summary>Daily cycle in [-1, 1], warmest mid-afternoon (site time UTC+8).</summary>
    private double Daily => Math.Sin((Seconds / 86400.0 + 8 / 24.0 - 9 / 24.0) * 2 * Math.PI);

    // ---- racks ----
    /// <summary>Rack PDU power in kW for rack r (1–20), feed A or B.</summary>
    public double RackPduKw(int r, char feed)
    {
        var perPdu = IsHot(r) ? 3.3 : 1.0 + ((r * 37) % 13) / 10.0;
        var share = feed == 'A' ? 1.04 : 0.96;
        var key = 100 + 2 * r + (feed == 'A' ? 0 : 1);
        return Math.Max(0.05, perPdu * share * (1 + 0.04 * Drift(key) + 0.015 * Noise(key)));
    }

    public double RackPduVolts(int r, char feed) => 230 + 2.5 * Drift(200 + 2 * r + (feed == 'A' ? 0 : 1)) + 0.4 * Noise(200 + 2 * r + (feed == 'A' ? 0 : 1));

    public double RackPduAmps(int r, char feed) => RackPduKw(r, feed) * 1000 / RackPduVolts(r, feed);

    /// <summary>Energy counter in kWh: a fixed start plus the average power since 1-Jan-2026.</summary>
    public double RackPduKwh(int r, char feed)
    {
        var hours = (Seconds - new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds()) / 3600.0;
        var average = IsHot(r) ? 3.3 : 1.0 + ((r * 37) % 13) / 10.0;
        return 1000 + r * 50 + average * (feed == 'A' ? 1.04 : 0.96) * hours;
    }

    /// <summary>Front inlet temperature of rack r in °C: 22–25 normally, hot spots above the 27 °C limit.</summary>
    public double RackInletC(int r)
    {
        var baseC = r switch { 4 => 28.2, 17 => 28.0, _ => 22.0 + ((r * 17) % 30) / 10.0 };
        return baseC + 0.4 * Drift(300 + r) + 0.08 * Noise(300 + r) + 0.3 * Daily + (OnBattery ? 0.6 : 0);
    }

    public double RackHumidity(int r) => 46 + 3 * Drift(400 + r) + 0.3 * Noise(400 + r) - 1.5 * Daily;

    // ---- room sensors: n = 21–24 data hall corners, 25 UPS room ----
    public double RoomC(int n) => (n == 25 ? 24.0 : 22.4 + (n - 21) * 0.2) + 0.3 * Drift(500 + n) + 0.08 * Noise(500 + n) + 0.3 * Daily;

    public double RoomHumidity(int n) => (n == 25 ? 41 : 47) + 2 * Drift(600 + n) + 0.3 * Noise(600 + n);

    // ---- floor PDUs: 1 feeds every PDU-A plus B05's PDU-B (mis-wired), 2 feeds the other PDU-Bs ----
    public double FloorPduKw(int n)
    {
        var kw = 0.0;
        for (var r = 1; r <= Racks; r++)
        {
            if (n == 1) kw += RackPduKw(r, 'A') + (r == 15 ? RackPduKw(r, 'B') : 0);
            else if (r != 15) kw += RackPduKw(r, 'B');
        }
        return kw;
    }

    public double FloorPduVolts(int n) => 400 + 3 * Drift(700 + n) + 0.6 * Noise(700 + n);

    /// <summary>Line current of a three-phase 400 V feed.</summary>
    public double FloorPduAmps(int n) => FloorPduKw(n) * 1000 / (Math.Sqrt(3) * FloorPduVolts(n));

    public double FloorPduKwh(int n) => 50_000 + n * 7_000 + FloorPduKw(n) * 0.5;

    // ---- UPS: unit 1 feeds floor PDU 1, unit 2 feeds floor PDU 2 ----
    /// <summary>1 = online, 2 = on battery, 3 = bypass.</summary>
    public int UpsMode(int u) => OnBattery ? 2 : 1;

    public double UpsOutputKw(int u) => FloorPduKw(u) / 0.98 + 0.8;

    public double UpsLoadPct(int u) => UpsOutputKw(u) / UpsCapacityKw * 100;

    /// <summary>Drops 0.08 %/s on battery (about 90 % after 2 minutes), recharges 0.01 %/s afterwards.</summary>
    public double UpsBatteryPct(int u)
    {
        var low = 100 - OutageLengthS * 0.08;
        if (OnBattery) return Math.Max(0, 100 - OutageElapsedS * 0.08);
        return Math.Min(100, low + SinceOutageEndS * 0.01);
    }

    /// <summary>Remaining runtime in minutes for the present load and charge.</summary>
    public double UpsRuntimeMin(int u) => 25 * UpsBatteryPct(u) / 100 * 50 / Math.Max(10, UpsLoadPct(u));

    public double UpsInputVolts(int u) => OnBattery ? 0 : 400 + 3 * Drift(800 + u) + 0.6 * Noise(800 + u);

    public double UpsOutputVolts(int u) => 400 + 1 * Drift(810 + u) + 0.3 * Noise(810 + u);

    public double UpsOutputAmps(int u) => UpsOutputKw(u) * 1000 / (Math.Sqrt(3) * UpsOutputVolts(u));

    public double UpsFrequency(int u) => 50 + 0.02 * Drift(820 + u) + 0.01 * Noise(820 + u);

    public int UpsAlarm(int u) => OnBattery ? 1 : 0;

    // ---- generator ----
    /// <summary>0 = stopped, 1 = running.</summary>
    public int GenStatus => GeneratorRunning ? 1 : 0;

    /// <summary>0 = off, 1 = manual, 2 = auto.</summary>
    public int GenMode => 2;

    public double GenFuelPct => 82 - (GeneratorRunning ? 0.4 : 0) + 0.2 * Drift(900);

    public double GenBatteryVolts => GeneratorRunning ? 27.6 : 26.8 + 0.1 * Drift(901);

    public double GenRunHours => 412 + Math.Floor(Seconds / OutageCycleS) % 100 * 0.05;

    /// <summary>The generator carries the cooling while the UPS rides through on battery.</summary>
    public double GenOutputKw => GeneratorRunning ? 42 + 2 * Drift(902) + 0.5 * Noise(902) : 0;

    public double GenOutputVolts => GeneratorRunning ? 400 + 4 * Drift(903) + Noise(903) : 0;

    public double GenOutputAmps => GeneratorRunning ? GenOutputKw * 1000 / (Math.Sqrt(3) * GenOutputVolts) : 0;

    public double GenFrequency => GeneratorRunning ? 50 + 0.1 * Drift(904) + 0.03 * Noise(904) : 0;

    public double GenEngineC => GeneratorRunning ? 38 + Math.Min(40, (OnBattery ? OutageElapsedS : OutageLengthS) * 0.5) : 38 + Drift(905);

    public double GenOilKpa => GeneratorRunning ? 350 + 10 * Drift(906) : 0;

    public int GenAlarm => 0;

    // ---- CRACs: 1 on Modbus, 2 on BACnet ----
    /// <summary>0 = off, 1 = on.</summary>
    public int CracStatus(int c) => 1;

    public double CracSupplyC(int c) => (c == 1 ? 18.2 : 18.8) + 0.3 * Drift(1000 + c) + 0.1 * Noise(1000 + c);

    public double CracReturnC(int c) => (c == 1 ? 27.5 : 28.1) + 0.6 * Drift(1010 + c) + 0.1 * Noise(1010 + c) + (OnBattery ? 0.8 : 0);

    public double CracHumidity(int c) => (c == 1 ? 45 : 46) + 2 * Drift(1020 + c) + 0.3 * Noise(1020 + c);

    public int CracAlarm(int c) => 0;
}
