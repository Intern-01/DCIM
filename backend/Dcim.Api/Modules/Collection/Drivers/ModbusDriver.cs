using System.Net.Sockets;
using NModbus;

namespace Dcim.Api.Modules.Collection.Drivers;

/// <summary>
/// Modbus TCP. Address = 4xxxx (holding) or 3xxxx (input), 1-based, e.g. 40001; six digits (400001) also work.
/// 32-bit types read two registers, high word first; add ":lw" for low word first (e.g. 40005:lw).
/// Contiguous registers of the same table are read in one request (max 125).
/// </summary>
public sealed class ModbusDriver : IProtocolDriver
{
    public const int MaxRegistersPerRequest = 125;
    public string Protocol => Protocols.Modbus;

    public sealed record Register(bool Input, ushort Start, int Count, bool LowWordFirst);

    public static Register? Parse(string address, string dataType)
    {
        var text = address.Trim();
        var low = text.EndsWith(":lw", StringComparison.OrdinalIgnoreCase);
        if (low) text = text[..^3];
        if (text.Length is not (5 or 6) || !int.TryParse(text, out _) || text[0] is not ('3' or '4')) return null;
        var offset = int.Parse(text[1..]) - 1;
        if (offset is < 0 or > ushort.MaxValue) return null;
        var count = dataType switch { "int16" or "uint16" or "enum" => 1, "int32" or "uint32" or "float32" => 2, _ => 0 };
        return count == 0 ? null : new Register(text[0] == '3', (ushort)offset, count, low);
    }

    public string? ValidateAddress(string address, string dataType)
    {
        if (dataType is not ("int16" or "uint16" or "enum" or "int32" or "uint32" or "float32"))
            return $"Data type {dataType} does not apply to Modbus (use int16, uint16, int32, uint32, float32 or enum).";
        return Parse(address, dataType) is null ? $"'{address}' is not a Modbus register (e.g. 40001, 30001, 40005:lw)." : null;
    }

    public static double Decode(ReadOnlySpan<ushort> words, string dataType, bool lowWordFirst)
    {
        if (words.Length == 1)
            return dataType == "int16" ? (short)words[0] : words[0];
        uint value = lowWordFirst ? ((uint)words[1] << 16) | words[0] : ((uint)words[0] << 16) | words[1];
        return dataType switch
        {
            "int32" => (int)value,
            "float32" => BitConverter.Int32BitsToSingle((int)value),
            _ => value,
        };
    }

    public async Task<IReadOnlyList<RawReading>> ReadAsync(DeviceTarget target, IReadOnlyList<PointAddress> points, CancellationToken ct)
    {
        var results = new List<RawReading>(points.Count);
        var parsed = new List<(PointAddress Point, Register Reg)>();
        foreach (var p in points)
        {
            var reg = Parse(p.Address, p.DataType);
            if (reg is null) results.Add(RawReading.Fail(p.PointId, $"'{p.Address}' is not a Modbus register."));
            else parsed.Add((p, reg));
        }
        if (parsed.Count == 0) return results;

        using var tcp = new TcpClient();
        try
        {
            using var connect = CancellationTokenSource.CreateLinkedTokenSource(ct);
            connect.CancelAfter(target.TimeoutMs);
            await tcp.ConnectAsync(target.Host, target.Port, connect.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new DeviceUnreachableException($"No connection to {target.Host}:{target.Port} within {target.TimeoutMs} ms.");
        }
        catch (SocketException e) { throw new DeviceUnreachableException($"{target.Host}:{target.Port}: {e.Message}", e); }

        using var master = new ModbusFactory().CreateMaster(tcp);
        master.Transport.ReadTimeout = target.TimeoutMs;
        master.Transport.WriteTimeout = target.TimeoutMs;
        master.Transport.Retries = target.Retries;
        var unit = (byte)(target.ModbusUnitId ?? 1);

        foreach (var block in Blocks(parsed))
        {
            ushort[] words;
            try
            {
                var read = block.Input
                    ? master.ReadInputRegistersAsync(unit, block.Start, (ushort)block.Count)
                    : master.ReadHoldingRegistersAsync(unit, block.Start, (ushort)block.Count);
                words = await read.WaitAsync(TimeSpan.FromMilliseconds(target.TimeoutMs * (target.Retries + 1) + 500), ct);
            }
            catch (SlaveException e)
            {
                foreach (var (p, _) in block.Points) results.Add(RawReading.Fail(p.PointId, $"Modbus exception {e.SlaveExceptionCode}."));
                continue;
            }
            catch (Exception e) when (e is IOException or TimeoutException or SocketException or ObjectDisposedException)
            {
                throw new DeviceUnreachableException($"No answer from {target.Host}:{target.Port} unit {unit}: {e.Message}", e);
            }

            foreach (var (p, reg) in block.Points)
                results.Add(RawReading.Ok(p.PointId, Decode(words.AsSpan(reg.Start - block.Start, reg.Count), p.DataType, reg.LowWordFirst)));
        }
        return results;
    }

    private sealed record Block(bool Input, ushort Start, int Count, List<(PointAddress, Register)> Points);

    /// <summary>Groups registers into contiguous (or overlapping) runs of at most 125 per table.</summary>
    private static IEnumerable<Block> Blocks(List<(PointAddress Point, Register Reg)> items)
    {
        foreach (var table in items.GroupBy(i => i.Reg.Input))
        {
            Block? current = null;
            foreach (var item in table.OrderBy(i => i.Reg.Start))
            {
                var end = item.Reg.Start + item.Reg.Count;
                if (current is not null && item.Reg.Start <= current.Start + current.Count &&
                    Math.Max(end, current.Start + current.Count) - current.Start <= MaxRegistersPerRequest)
                {
                    current = current with { Count = Math.Max(end, current.Start + current.Count) - current.Start };
                    current.Points.Add(item);
                    continue;
                }
                if (current is not null) yield return current;
                current = new Block(table.Key, item.Reg.Start, item.Reg.Count, [item]);
            }
            if (current is not null) yield return current;
        }
    }
}
