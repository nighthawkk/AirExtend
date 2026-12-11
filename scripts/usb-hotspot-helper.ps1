<#
.SYNOPSIS
    Network, Hotspot, Firewall, and USB Tethering helper for AirExtend.
.DESCRIPTION
    Lists reachable LAN / Windows Mobile Hotspot / USB-tethered IPv4 addresses for your devices,
    checks Windows Firewall rules for port 8787, and optionally enables Android ADB reverse.
#>
param(
    [int]$Port = 8787,
    [switch]$AddFirewallRule,
    [switch]$AndroidAdbReverse
)

$ErrorActionPreference = "Stop"

Write-Host "`n=== AirExtend Network & Hotspot Diagnostics (Port $Port) ===" -ForegroundColor Cyan

$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -ne "127.0.0.1" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "vEthernet|WSL|Loopback|VirtualBox|VMware"
    }

if (-not $ips) {
    Write-Warning "No active LAN/Hotspot IPv4 interfaces found. Connect Wi-Fi or turn on Windows Mobile Hotspot."
} else {
    foreach ($entry in $ips) {
        $label = if ($entry.IPAddress -like "192.168.137.*") {
            "Windows Mobile Hotspot"
        } elseif ($entry.IPAddress -like "172.20.10.*") {
            "iPad / iPhone Hotspot or USB"
        } else {
            "Wi-Fi / LAN / USB Ethernet"
        }
        Write-Host ("  [{0}] {1} -> http://{2}:{3}" -f $label, $entry.InterfaceAlias, $entry.IPAddress, $Port)
    }
}

Write-Host "`n--- Windows Firewall Check ---" -ForegroundColor Cyan
$ruleName = "AirExtend Host TCP $Port"
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "  Firewall rule '$ruleName' already exists." -ForegroundColor Green
} else {
    Write-Host "  No explicit rule found for '$ruleName'." -ForegroundColor Yellow
    Write-Host "  If your iPad cannot reach the host over Wi-Fi/Hotspot, run an elevated PowerShell with:"
    Write-Host "    New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow"
    if ($AddFirewallRule) {
        New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
        Write-Host "  Added firewall rule '$ruleName'." -ForegroundColor Green
    }
}

Write-Host "`n--- On-the-Go (No Router) Tips ---" -ForegroundColor Cyan
Write-Host "  1. Windows -> iPad: Enable Windows Settings > Network & internet > Mobile hotspot, join from iPad, connect to 192.168.137.1:$Port."
Write-Host "  2. iPhone/iPad Cellular Hotspot -> Windows: Join hotspot on Windows, connect iPad to the 172.20.10.x URL."
Write-Host "  3. Android Host USB Tether / ADB: Run 'adb reverse tcp:$Port tcp:$Port' or turn on Android Portable Hotspot."

if ($AndroidAdbReverse) {
    if (Get-Command adb -ErrorAction SilentlyContinue) {
        Write-Host "`nRunning adb reverse tcp:$Port tcp:$Port ..." -ForegroundColor Cyan
        adb reverse "tcp:$Port" "tcp:$Port"
    } else {
        Write-Warning "adb not found on PATH."
    }
}
