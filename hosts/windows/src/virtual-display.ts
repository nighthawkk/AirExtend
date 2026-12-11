import { execFileSync } from "node:child_process";

export interface VirtualDisplayStatus {
  installed: boolean;
  drivers: string[];
  hasActiveVirtualMonitor: boolean;
  installCommand: string;
}

export function detectVirtualDisplayDrivers(activeMonitorNames: string[] = []): VirtualDisplayStatus {
  const drivers: string[] = [];

  if (process.platform === "win32") {
    try {
      const script =
        "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress";
      const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
        encoding: "utf8",
        timeout: 5000,
      }).trim();
      if (out) {
        const parsed = JSON.parse(out) as unknown;
        const names = Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
        for (const name of names) {
          if (/virtual|idd|sudovda|parsec|meta virtual|spacedesk/i.test(name)) {
            drivers.push(name);
          }
        }
      }
    } catch {
      // Ignore CIM query failures
    }
  }

  const hasActiveVirtualMonitor = activeMonitorNames.some((n) =>
    /virtual|idd|sudovda|parsec|meta|spacedesk|dummy/i.test(n)
  );

  return {
    installed: drivers.length > 0,
    drivers,
    hasActiveVirtualMonitor,
    installCommand: "winget install --id=VirtualDrivers.Virtual-Display-Driver -e",
  };
}
