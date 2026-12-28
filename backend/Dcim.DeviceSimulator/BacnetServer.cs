using System.IO.BACnet;

namespace Dcim.DeviceSimulator;

/// <summary>
/// BACnet/IP device 1002 (CRAC-2). Answers Who-Is and ReadProperty present-value / object-name.
/// binary-value:1 status · analog-value:1 supply °C · analog-value:2 return °C · analog-value:3 humidity % ·
/// analog-value:4 fan speed % · analog-value:5 cooling output % · binary-value:2 alarm.
/// </summary>
public sealed class BacnetServer(World world, string bind, int port) : IDisposable
{
    public const uint DeviceInstance = 1002;
    private BacnetClient? _client;

    public void Start()
    {
        var transport = new BacnetIpUdpProtocolTransport(port, useExclusivePort: true, dontFragment: false, maxPayload: 1472, localEndpointIp: bind);
        _client = new BacnetClient(transport, 3000, 1);
        _client.OnWhoIs += (sender, address, low, high) =>
        {
            if ((low == -1 && high == -1) || (DeviceInstance >= low && DeviceInstance <= high))
                sender.Iam(DeviceInstance, BacnetSegmentations.SEGMENTATION_NONE, address);
        };
        _client.OnReadPropertyRequest += (sender, address, invokeId, objectId, property, maxSegments) =>
        {
            var values = Read(objectId, (BacnetPropertyIds)property.propertyIdentifier);
            if (values is null)
                sender.ErrorResponse(address, BacnetConfirmedServices.SERVICE_CONFIRMED_READ_PROPERTY, invokeId,
                    BacnetErrorClasses.ERROR_CLASS_OBJECT, BacnetErrorCodes.ERROR_CODE_UNKNOWN_OBJECT);
            else
                sender.ReadPropertyResponse(address, invokeId, sender.GetSegmentBuffer(maxSegments), objectId, property, values);
        };
        _client.Start();
    }

    /// <summary>Property value list, or null when the object or property does not exist.</summary>
    public IList<BacnetValue>? Read(BacnetObjectId id, BacnetPropertyIds property)
    {
        object? present = (id.type, id.instance) switch
        {
            (BacnetObjectTypes.OBJECT_DEVICE, DeviceInstance) => null,
            (BacnetObjectTypes.OBJECT_BINARY_VALUE, 1) => (uint)world.CracStatus(2),
            (BacnetObjectTypes.OBJECT_BINARY_VALUE, 2) => (uint)world.CracAlarm(2),
            (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 1) => (float)Math.Round(world.CracSupplyC(2), 2),
            (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 2) => (float)Math.Round(world.CracReturnC(2), 2),
            (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 3) => (float)Math.Round(world.CracHumidity(2), 2),
            (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 4) => (float)Math.Round(world.CracFanPct(2)),
            (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 5) => (float)Math.Round(world.CracCoolingPct(2)),
            _ => "missing",
        };
        if (present is "missing") return null;

        return property switch
        {
            BacnetPropertyIds.PROP_OBJECT_NAME => [new BacnetValue(BacnetApplicationTags.BACNET_APPLICATION_TAG_CHARACTER_STRING, Name(id))],
            BacnetPropertyIds.PROP_OBJECT_IDENTIFIER => [new BacnetValue(BacnetApplicationTags.BACNET_APPLICATION_TAG_OBJECT_ID, id)],
            BacnetPropertyIds.PROP_PRESENT_VALUE when present is float f => [new BacnetValue(BacnetApplicationTags.BACNET_APPLICATION_TAG_REAL, f)],
            BacnetPropertyIds.PROP_PRESENT_VALUE when present is uint u => [new BacnetValue(BacnetApplicationTags.BACNET_APPLICATION_TAG_ENUMERATED, u)],
            _ => null,
        };
    }

    private static string Name(BacnetObjectId id) => (id.type, id.instance) switch
    {
        (BacnetObjectTypes.OBJECT_DEVICE, _) => "CRAC-2",
        (BacnetObjectTypes.OBJECT_BINARY_VALUE, 1) => "Unit status",
        (BacnetObjectTypes.OBJECT_BINARY_VALUE, 2) => "Common alarm",
        (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 1) => "Supply air temperature",
        (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 2) => "Return air temperature",
        (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 4) => "Fan speed",
        (BacnetObjectTypes.OBJECT_ANALOG_VALUE, 5) => "Cooling output",
        _ => "Return air humidity",
    };

    public void Dispose() => _client?.Dispose();
}
