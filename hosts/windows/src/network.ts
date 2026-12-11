import os from "node:os";
import QRCode from "qrcode";

export interface NetworkEndpoint {
  interfaceName: string;
  ip: string;
  url: string;
  kind: "wifi-lan" | "windows-hotspot" | "apple-hotspot-usb" | "other";
  label: string;
}

function classifyInterface(name: string, ip: string): { kind: NetworkEndpoint["kind"]; label: string } {
  if (ip.startsWith("192.168.137.")) {
    return { kind: "windows-hotspot", label: "Windows Mobile Hotspot" };
  }
  if (ip.startsWith("172.20.10.")) {
    return { kind: "apple-hotspot-usb", label: "iPad / iPhone Hotspot or USB" };
  }
  if (/wi-fi|wifi|wlan|ethernet/i.test(name)) {
    return { kind: "wifi-lan", label: "Wi-Fi / LAN" };
  }
  return { kind: "other", label: name };
}

export function getReachableEndpoints(port: number): NetworkEndpoint[] {
  const ifaces = os.networkInterfaces();
  const endpoints: NetworkEndpoint[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue; // APIPA link-local
      if (/vEthernet|WSL|Loopback|VirtualBox|VMware|Hyper-V/i.test(name)) continue;

      const { kind, label } = classifyInterface(name, entry.address);
      endpoints.push({
        interfaceName: name,
        ip: entry.address,
        url: `http://${entry.address}:${port}`,
        kind,
        label,
      });
    }
  }

  const rank: Record<NetworkEndpoint["kind"], number> = {
    "wifi-lan": 0,
    "windows-hotspot": 1,
    "apple-hotspot-usb": 2,
    other: 3,
  };
  endpoints.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return endpoints;
}

export async function renderQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: "svg",
    margin: 1,
    width: 200,
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}

export async function renderQrTerminal(url: string): Promise<string> {
  return QRCode.toString(url, { type: "terminal", small: true });
}
