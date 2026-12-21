using System.Threading.Channels;
using Npgsql;
using QuestDB;

namespace Dcim.Api.Modules.Telemetry;

/// <summary>
/// Buffers point values and writes them to QuestDB `point_values` over ILP/HTTP: every 5 s or every 1,000 rows,
/// whichever comes first. If QuestDB is down the rows stay buffered (up to 100,000) and are retried.
/// </summary>
public sealed class TelemetryWriter(IConfiguration config, ILogger<TelemetryWriter> log, TimeProvider clock) : BackgroundService
{
    public const string DefaultTable = "point_values";

    /// <summary>QuestDB table (Telemetry:Table; tests use their own so they never mix with dev data).</summary>
    public string Table { get; } = TableName(config["Telemetry:Table"]);
    public const int FlushRows = 1000;
    public static readonly TimeSpan FlushInterval = TimeSpan.FromSeconds(5);
    private const int MaxBuffered = 100_000;

    public static string TableName(string? configured)
    {
        var name = string.IsNullOrWhiteSpace(configured) ? DefaultTable : configured.Trim();
        return System.Text.RegularExpressions.Regex.IsMatch(name, "^[a-z_][a-z0-9_]{0,62}$")
            ? name : throw new InvalidOperationException($"Telemetry:Table '{name}' is not a plain lower-case table name.");
    }

    public static string CreateTableSql(string table) =>
        $"CREATE TABLE IF NOT EXISTS {table} (point_id INT, value DOUBLE, ts TIMESTAMP) TIMESTAMP(ts) PARTITION BY DAY WAL;";

    private readonly Channel<Sample> _queue = Channel.CreateBounded<Sample>(
        new BoundedChannelOptions(MaxBuffered) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

    private bool _tableReady;
    private DateTimeOffset _lastErrorLog = DateTimeOffset.MinValue;

    public long RowsWritten { get; private set; }
    public DateTime? LastFlushAt { get; private set; }
    public string? LastError { get; private set; }

    private readonly record struct Sample(long PointId, double Value, DateTime Ts);

    public void Enqueue(long pointId, double value, DateTime tsUtc) => _queue.Writer.TryWrite(new Sample(pointId, value, tsUtc));

    /// <summary>Creates `point_values` over PG wire (ILP auto-create is off on the server).</summary>
    public async Task EnsureTableAsync(CancellationToken ct)
    {
        if (_tableReady) return;
        await using var conn = new NpgsqlConnection(config.GetConnectionString("QuestDbPg"));
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand(CreateTableSql(Table), conn);
        await cmd.ExecuteNonQueryAsync(ct);
        _tableReady = true;
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var buffer = new List<Sample>();
        var nextFlush = clock.GetUtcNow() + FlushInterval;
        try
        {
            while (!stop.IsCancellationRequested)
            {
                var wait = nextFlush - clock.GetUtcNow();
                if (wait > TimeSpan.Zero)
                {
                    using var timer = CancellationTokenSource.CreateLinkedTokenSource(stop);
                    timer.CancelAfter(wait);
                    try { await _queue.Reader.WaitToReadAsync(timer.Token); }
                    catch (OperationCanceledException) when (!stop.IsCancellationRequested) { }
                }
                while (buffer.Count < MaxBuffered && _queue.Reader.TryRead(out var s)) buffer.Add(s);

                if (buffer.Count >= FlushRows || (clock.GetUtcNow() >= nextFlush && buffer.Count > 0))
                {
                    await FlushAsync(buffer, stop);
                    nextFlush = clock.GetUtcNow() + FlushInterval;
                }
                else if (clock.GetUtcNow() >= nextFlush) nextFlush = clock.GetUtcNow() + FlushInterval;
            }
        }
        catch (OperationCanceledException) { }

        // Last flush on shutdown, with a short deadline of its own.
        while (_queue.Reader.TryRead(out var s)) buffer.Add(s);
        if (buffer.Count > 0)
        {
            using var last = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await FlushAsync(buffer, last.Token);
        }
    }

    private async Task FlushAsync(List<Sample> buffer, CancellationToken ct)
    {
        try
        {
            await EnsureTableAsync(ct);
            using var sender = Sender.New(IlpConfig());
            foreach (var s in buffer)
                await sender.Table(Table).Column("point_id", s.PointId).Column("value", s.Value).AtAsync(s.Ts, ct);
            await sender.SendAsync(ct);
            RowsWritten += buffer.Count;
            LastFlushAt = clock.GetUtcNow().UtcDateTime;
            LastError = null;
            buffer.Clear();
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            LastError = e.Message;
            if (buffer.Count > MaxBuffered) buffer.RemoveRange(0, buffer.Count - MaxBuffered);
            if (clock.GetUtcNow() - _lastErrorLog > TimeSpan.FromMinutes(1))
            {
                log.LogWarning("QuestDB write failed ({Rows} rows kept for retry): {Error}", buffer.Count, e.Message);
                _lastErrorLog = clock.GetUtcNow();
            }
        }
    }

    private string IlpConfig()
    {
        var cs = config.GetConnectionString("QuestDbIlp") ?? throw new InvalidOperationException("ConnectionStrings:QuestDbIlp is not set");
        return cs.TrimEnd(';') + ";auto_flush=off;";
    }
}
