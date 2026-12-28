namespace Dcim.DeviceSimulator;

/// <summary>
/// Every simulated reading, computed from the clock so all three protocol servers agree.
/// Layout matches the demo data (DcimSeed_pg.sql, then DcimDemoFloor_pg.sql): 200 racks (r = 1–10 is A01–A10, 11–20 is B01–B10, the
/// rest count on along the rows), hot spots A04 and B07, rack PDU n = 2r−1 (feed A) and 2r (feed B), 40 racks to a pair of floor PDUs,
/// B05's B feed wired to floor PDU 1, four UPS, two generators, twelve CRACs.
/// The register / OID map is documented in docs/SIMULATOR.md.
/// </summary>
public sealed class World(TimeProvider clock)
{
    public const int Racks = 200;
    public const int FloorPdus = 10;
    public const int Upses = 4;
    public const int Cracs = 12;
    private const int RacksPerPduPair = 40;
    public const double UpsCapacityKw = 200;          // 200 kVA at pf 1, the rating of the demo UPS
    public const int OutageCycleS = 30 * 60;          // utility fails every 30 minutes ...
    public const int OutageStartS = 10 * 60;          // ... at minute 10 and 40 of the hour
    public const int OutageLengthS = 240;             // ... for 4 minutes
    public const int GeneratorStartDelayS = 10;
    public const int TransferS = 100;                 // the ATS moves the load to the generator (longer than a real one: long enough to see the battery alarm)
    public const int GeneratorCooldownS = 60;

    /// <summary>Forces an outage on or off (for tests); null = follow the schedule.</summary>
    public bool? OutageOverride { get; set; }

    private double Seconds => clock.GetUtcNow().ToUnixTimeMilliseconds() / 1000.0;

    private static bool IsHot(int r) => r is 4 or 17;   // A04, B07

    // ---- outage schedule ----
    /// <summary>Seconds into the current 30-minute cycle.</summary>
    private double CycleS => ((Seconds % OutageCycleS) + OutageCycleS) % OutageCycleS;

    /// <summary>The mains is out.</summary>
    private bool Outage => OutageOverride ?? (CycleS >= OutageStartS && CycleS < OutageStartS + OutageLengthS);

    /// <summary>The mains is out and the generator has taken over. A forced outage stays on battery.</summary>
    public bool OnGenerator => OutageOverride is null && Outage && OutageElapsedS >= TransferS;

    public bool OnBattery => Outage && !OnGenerator;

    /// <summary>Seconds since the outage started (0 when there is none).</summary>
    private double OutageElapsedS => OutageOverride == true ? 60 : Outage ? CycleS - OutageStartS : 0;

    /// <summary>Seconds since the UPS last came off battery (large when not in this cycle yet).</summary>
    private double SinceBatteryS => OnGenerator ? OutageElapsedS - TransferS : SinceOutageEndS + OutageLengthS - TransferS;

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
        (Outage && OutageElapsedS >= GeneratorStartDelayS) || (!Outage && SinceOutageEndS < GeneratorCooldownS);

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
    /// <summary>Average load of one rack PDU in kW: the first 20 racks are the busy ones, the rest run light.</summary>
    private static double RackAverageKw(int r) => IsHot(r) ? 3.3 : r <= 20 ? 1.0 + ((r * 37) % 13) / 10.0 : 0.4 + ((r * 37) % 13) / 20.0;

    /// <summary>Rack PDU power in kW for rack r (1–200), feed A or B.</summary>
    public double RackPduKw(int r, char feed)
    {
        var perPdu = RackAverageKw(r);
        var share = feed == 'A' ? 1.04 : 0.96;
        var key = RackKey(100, 2 * r + (feed == 'A' ? 0 : 1));
        return Math.Max(0.05, perPdu * share * (1 + 0.04 * Drift(key) + 0.015 * Noise(key)));
    }

    public double RackPduVolts(int r, char feed)
    {
        var key = RackKey(200, 2 * r + (feed == 'A' ? 0 : 1));
        return 230 + 2.5 * Drift(key) + 0.4 * Noise(key);
    }

    /// <summary>Movement key for a rack value: racks beyond the first 20 get their own range, so no two values move together.</summary>
    private static int RackKey(int table, int n) => n <= 41 ? table + n : table * 1000 + n;

    public double RackPduAmps(int r, char feed) => RackPduKw(r, feed) * 1000 / RackPduVolts(r, feed);

    /// <summary>Energy counter in kWh: a fixed start plus the average power since 1-Jan-2026.</summary>
    public double RackPduKwh(int r, char feed)
    {
        var hours = (Seconds - new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds()) / 3600.0;
        return 1000 + r * 50 + RackAverageKw(r) * (feed == 'A' ? 1.04 : 0.96) * hours;
    }

    /// <summary>Front inlet temperature of rack r in °C: 22–25 normally, hot spots above the 27 °C limit.</summary>
    public double RackInletC(int r)
    {
        var baseC = r switch { 4 => 28.2, 17 => 28.0, <= 20 => 22.0 + ((r * 17) % 30) / 10.0, _ => 22.0 + ((r * 17) % 30) / 18.0 };
        return baseC + 0.4 * Drift(RackKey(300, r)) + 0.08 * Noise(RackKey(300, r)) + 0.3 * Daily + (OnBattery ? 0.6 : 0);
    }

    /// <summary>Air leaving the back of rack r in °C, at the top of the rear door: about 10 °C over the inlet, more in a busy rack.</summary>
    public double RackOutletC(int r) => RackInletC(r) + 9 + 1.2 * RackAverageKw(r) + 0.4 * Drift(RackKey(1300, r));

    // ---- servers: n = 100 × rack + number in the rack. Together they draw what the PDUs of their rack measure, less switch and storage ----
    public const int ServersPerRack = 20;

    /// <summary>Servers the demo data puts in rack r (at least 1, so a server added by hand reads too).</summary>
    private static int ServersIn(int r)
    {
        if (r <= 20) return IsHot(r) ? 7 : 2 + r % 4;
        var place = r <= 40 ? 11 + (r - 21) % 10 : (r - 1) % 20 + 1;
        if (place is 10 or 20) return 1;                           // storage rack, network rack
        return r > 160 ? 1 + r % 4 : 3 + r * 7 % 8;                // rows J and K are still filling up
    }

    /// <summary>Power drawn by server k of rack r in W.</summary>
    public double ServerW(int r, int k)
    {
        var count = ServersIn(r);
        var storage = r <= 20 ? r % 5 == 0 : r > 40 && (r - 1) % 20 + 1 == 10;
        static double Weight(int k) => 1 + k * 7 % 5 / 10.0;       // some work harder than others
        var all = 0.0;
        for (var i = 1; i <= count; i++) all += Weight(i);
        var watts = (RackPduKw(r, 'A') + RackPduKw(r, 'B')) * 1000 * (storage ? 0.6 : 0.9) * Weight(k) / all;
        return Math.Clamp(watts * (1 + 0.03 * Drift(ServerKey(5, r, k))), 60, 950);
    }

    /// <summary>Air at the front of the server: the lower ones breathe the cooler air.</summary>
    public double ServerInletC(int r, int k) => RackInletC(r) - 1 + 0.2 * Math.Min(k, 10) + 0.3 * Drift(ServerKey(6, r, k));

    public double ServerCpuC(int r, int k) => ServerInletC(r, k) + 20 + 28 * Math.Min(1, ServerW(r, k) / 900) + 1.5 * Drift(ServerKey(7, r, k));

    public int ServerAlarm(int r, int k) => 0;

    private static int ServerKey(int table, int r, int k) => table * 1_000_000 + r * 100 + k;

    public double RackHumidity(int r) => 46 + 3 * Drift(RackKey(400, r)) + 0.3 * Noise(RackKey(400, r)) - 1.5 * Daily;

    // ---- the same rack front, low and high on the door: cold supply air reaches the foot first and warm exhaust curls back over
    //      the top, so the foot runs about 1.5 °C under the middle sensor and the top about 2 °C over it ----
    public double RackInletBottomC(int r) => RackInletC(r) - 1.5 + 0.1 * Drift(RackKey(1100, r));

    public double RackInletTopC(int r) => RackInletC(r) + 2.0 + 0.1 * Drift(RackKey(1200, r));

    /// <summary>Relative humidity follows the temperature the other way: damper at the cool foot, drier at the warm top.</summary>
    public double RackBottomHumidity(int r) => RackHumidity(r) + 3;

    public double RackTopHumidity(int r) => RackHumidity(r) - 4;

    /// <summary>The same moisture in much warmer air reads far drier.</summary>
    public double RackOutletHumidity(int r) => RackHumidity(r) * 0.6;

    // ---- room sensors: n = 21–24 data hall corners, 25 UPS room, 26 battery room ----
    public double RoomC(int n) => (n switch { 25 => 24.0, 26 => 22.0, _ => 22.4 + (n - 21) * 0.2 }) + 0.3 * Drift(500 + n) + 0.08 * Noise(500 + n) + 0.3 * Daily;

    public double RoomHumidity(int n) => (n >= 25 ? 41 : 47) + 2 * Drift(600 + n) + 0.3 * Noise(600 + n);

    // ---- floor PDUs: 2k−1 feeds the PDU-As and 2k the PDU-Bs of racks 40(k−1)+1 … 40k; B05's PDU-B hangs on 1 (mis-wired) ----
    public double FloorPduKw(int n)
    {
        var kw = 0.0;
        var pair = (n - 1) / 2;
        var feed = n % 2 == 1 ? 'A' : 'B';
        for (var r = pair * RacksPerPduPair + 1; r <= Math.Min(Racks, (pair + 1) * RacksPerPduPair); r++)
        {
            if (n == 1 && r == 15) kw += RackPduKw(r, 'B');
            if (n != 2 || r != 15) kw += RackPduKw(r, feed);
        }
        return kw;
    }

    public double FloorPduVolts(int n) => 400 + 3 * Drift(700 + n) + 0.6 * Noise(700 + n);

    /// <summary>Line current of a three-phase 400 V feed.</summary>
    public double FloorPduAmps(int n) => FloorPduKw(n) * 1000 / (Math.Sqrt(3) * FloorPduVolts(n));

    public double FloorPduKwh(int n) => 50_000 + n * 7_000 + FloorPduKw(n) * 0.5;

    // ---- UPS: 1 feeds floor PDUs 1 and 5, 2 feeds 2 and 6, 3 feeds 3, 7 and 9, 4 feeds 4, 8 and 10 ----
    private static readonly int[][] UpsFeeds = [[1, 5], [2, 6], [3, 7, 9], [4, 8, 10]];

    /// <summary>1 = online, 2 = on battery, 3 = bypass.</summary>
    public int UpsMode(int u) => OnBattery ? 2 : 1;

    public double UpsOutputKw(int u) => UpsFeeds[u - 1].Sum(FloorPduKw) / 0.98 + 0.8;

    public double UpsLoadPct(int u) => UpsOutputKw(u) / UpsCapacityKw * 100;

    /// <summary>Drops 0.08 %/s on battery (92 % when the generator takes over), recharges 0.01 %/s afterwards.</summary>
    public double UpsBatteryPct(int u)
    {
        var low = 100 - TransferS * 0.08;
        if (OnBattery) return Math.Max(0, 100 - OutageElapsedS * 0.08);
        return Math.Min(100, low + SinceBatteryS * 0.01);
    }

    /// <summary>Inside the battery cabinet: a little above the room; discharging warms it by up to 3 °C, which fades in 10 minutes.</summary>
    public double UpsBatteryC(int u)
    {
        var heat = OnBattery ? OutageElapsedS / TransferS : Math.Max(0, 1 - SinceBatteryS / 600.0);
        return 24.6 + (u - 1) * 0.3 + 3 * Math.Clamp(heat, 0, 1) + 0.2 * Drift(830 + u) + 0.05 * Noise(830 + u);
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

    /// <summary>Where the ATS takes the power from: 1 = mains, 2 = generator.</summary>
    public int GenAts => OnGenerator ? 2 : 1;

    /// <summary>Generator g carries UPS 2g−1 and 2g with their losses, once the ATS has moved the load.</summary>
    public double GenOutputKw(int g) => OnGenerator ? (UpsOutputKw(2 * g - 1) + UpsOutputKw(2 * g)) * 1.04 : 0;

    public double GenOutputVolts => GeneratorRunning ? 400 + 4 * Drift(903) + Noise(903) : 0;

    public double GenOutputAmps(int g) => GeneratorRunning ? GenOutputKw(g) * 1000 / (Math.Sqrt(3) * GenOutputVolts) : 0;

    public double GenFrequency => GeneratorRunning ? 50 + 0.1 * Drift(904) + 0.03 * Noise(904) : 0;

    public double GenEngineC => GeneratorRunning ? 38 + Math.Min(40, (Outage ? OutageElapsedS : OutageLengthS) * 0.5) : 38 + Drift(905);

    public double GenOilKpa => GeneratorRunning ? 350 + 10 * Drift(906) : 0;

    public int GenAlarm => 0;

    // ---- CRACs: 2 on BACnet, the others on Modbus ----
    /// <summary>0 = off, 1 = on.</summary>
    public int CracStatus(int c) => 1;

    public double CracSupplyC(int c) => (c == 1 ? 18.2 : c == 2 ? 18.8 : 18.0 + c * 7 % 10 / 10.0) + 0.3 * Drift(CracKey(1000, c)) + 0.1 * Noise(CracKey(1000, c));

    public double CracReturnC(int c) => (c == 1 ? 27.5 : c == 2 ? 28.1 : 27.0 + c * 7 % 10 / 8.0) + 0.6 * Drift(CracKey(1010, c)) + 0.1 * Noise(CracKey(1010, c)) + (OnBattery ? 0.8 : 0);

    public double CracHumidity(int c) => (c == 1 ? 45 : 46) + 2 * Drift(CracKey(1020, c)) + 0.3 * Noise(CracKey(1020, c));

    public double CracFanPct(int c) => 60 + c * 7 % 10 + 4 * Drift(CracKey(1030, c)) + (OnBattery ? 6 : 0);

    /// <summary>Share of the unit's cooling capacity in use: air moved × how much warmer it comes back (12 °C at full output).</summary>
    public double CracCoolingPct(int c) => Math.Clamp(CracFanPct(c) * (CracReturnC(c) - CracSupplyC(c)) / 12, 0, 100);

    private static int CracKey(int table, int c) => c <= 2 ? table + c : table * 1000 + c;

    public int CracAlarm(int c) => 0;
}
