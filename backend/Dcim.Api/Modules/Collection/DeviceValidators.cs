using System.Net;
using Dcim.Api.Modules.Collection.Drivers;
using FluentValidation;

namespace Dcim.Api.Modules.Collection;

public sealed class DeviceWriteValidator : AbstractValidator<DeviceWriteDto>
{
    private static readonly string[] SnmpVersions = ["v1", "v2c", "v3"];
    private static readonly string[] AuthProtocols = ["MD5", "SHA", "SHA1", "SHA256", "SHA384", "SHA512"];
    private static readonly string[] PrivProtocols = ["DES", "AES", "AES128", "AES192", "AES256"];

    public DeviceWriteValidator()
    {
        RuleFor(x => x.ItemId).GreaterThan(0);
        RuleFor(x => x.Protocol).Must(p => Protocols.All.Contains(p)).WithMessage("Protocol must be snmp, modbus or bacnet.");
        RuleFor(x => x.Host).NotEmpty().MaximumLength(253);
        RuleFor(x => x.Host).Must(IsAddress).When(x => !string.IsNullOrWhiteSpace(x.Host)).WithMessage("Not a valid IP address or name.");
        RuleFor(x => x.Port).InclusiveBetween(1, 65535);
        RuleFor(x => x.PollIntervalS).InclusiveBetween(1, 86400);
        RuleFor(x => x.TimeoutMs).InclusiveBetween(100, 60000);
        RuleFor(x => x.Retries).InclusiveBetween(0, 5);

        When(x => x.Protocol == Protocols.Snmp, () =>
        {
            RuleFor(x => x.SnmpVersion).Must(v => v is not null && SnmpVersions.Contains(v)).WithMessage("SNMP version must be v1, v2c or v3.");
            RuleFor(x => x.V3User).NotEmpty().When(x => x.SnmpVersion == "v3").WithMessage("SNMPv3 needs a user.");
            RuleFor(x => x.V3AuthProto).Must(p => p is null || AuthProtocols.Contains(p.ToUpperInvariant()))
                .WithMessage("Authentication protocol must be MD5, SHA, SHA256, SHA384 or SHA512.");
            RuleFor(x => x.V3PrivProto).Must(p => p is null || PrivProtocols.Contains(p.ToUpperInvariant()))
                .WithMessage("Privacy protocol must be DES, AES, AES192 or AES256.");
        });
        RuleFor(x => x.ModbusUnitId).NotNull().InclusiveBetween(0, 255).When(x => x.Protocol == Protocols.Modbus)
            .WithMessage("Modbus needs a unit id of 0–255.");
        RuleFor(x => x.BacnetDeviceInstance).NotNull().InclusiveBetween(0, 4194302).When(x => x.Protocol == Protocols.Bacnet)
            .WithMessage("BACnet needs a device instance of 0–4194302.");
    }

    /// <summary>
    /// An IP address or a host name that can exist. Digits and dots only is always meant as IPv4, so 10.0.0.300 and 10.0.5 are typing mistakes;
    /// 010.0.0.5 too, which would be read as octal.
    /// </summary>
    public static bool IsAddress(string host)
    {
        host = host.Trim();
        if (host.All(c => char.IsAsciiDigit(c) || c == '.')) return IPAddress.TryParse(host, out var ip) && ip.ToString() == host;
        return host.Contains(':') ? IPAddress.TryParse(host, out _) : Uri.CheckHostName(host) == UriHostNameType.Dns;
    }
}

public sealed class PointWriteValidator : AbstractValidator<PointWriteDto>
{
    public PointWriteValidator()
    {
        RuleFor(x => x.DeviceConnectionId).GreaterThan(0);
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Role).NotEmpty().MaximumLength(50);
        RuleFor(x => x.Address).NotEmpty().MaximumLength(200);
        RuleFor(x => x.DataType).Must(t => DataTypes.All.Contains(t)).WithMessage("Unknown data type.");
        RuleFor(x => x.Scale).NotEqual(0);
        RuleFor(x => x.LogIntervalS).InclusiveBetween(1, 86400);
    }
}
