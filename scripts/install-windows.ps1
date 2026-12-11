<#
.SYNOPSIS
    1-Click Guided Installer for AirExtend on Windows 10/11.
.DESCRIPTION
    Installs FFmpeg, Virtual Display Driver, PyAudioWPatch, adds the Windows Firewall
    rule for port 8787, builds AirExtend if needed, and creates a Desktop shortcut.
#>
param(
    [switch]$All,
    [switch]$ShortcutOnly,
    [switch]$SkipElevation
)

$ErrorActionPreference = "Continue"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

function New-AirExtendDesktopShortcut {
    $desktop = [Environment]::GetFolderPath("Desktop")
    if (-not $desktop) { $desktop = Join-Path $env:USERPROFILE "Desktop" }
    $shortcutPath = Join-Path $desktop "AirExtend.lnk"
    $targetBat = Join-Path $repoRoot "Start-AirExtend.bat"

    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($shortcutPath)
    $sc.TargetPath = $targetBat
    $sc.WorkingDirectory = $repoRoot
    $sc.Description = "Start AirExtend Wireless Secondary Monitor Host"
    $sc.IconLocation = "$env:SystemRoot\System32\shell32.dll,15"
    $sc.Save()
    Write-Host "[Shortcut] Created Desktop shortcut: $shortcutPath" -ForegroundColor Green
}

if ($ShortcutOnly) {
    New-AirExtendDesktopShortcut
    exit 0
}

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if ($All -and -not $SkipElevation -and -not (Test-IsAdmin)) {
    Write-Host "Requesting Administrator permission to install drivers and firewall rule..." -ForegroundColor Cyan
    $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"", "-All", "-SkipElevation")
    Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait
    exit $LASTEXITCODE
}

Write-Host "`n=============================================" -ForegroundColor Cyan
Write-Host "   AirExtend — 1-Click Windows Setup" -ForegroundColor Cyan
Write-Host "=============================================`n" -ForegroundColor Cyan

# 1. Install FFmpeg, Virtual Display Driver, and PyAudioWPatch
$setupScript = Join-Path $PSScriptRoot "setup-windows.ps1"
if (Test-Path $setupScript) {
    & $setupScript -All
}

# 2. Add Windows Firewall inbound rule for port 8787
$ruleName = "AirExtend Host TCP 8787"
$existingRule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existingRule) {
    Write-Host "[Firewall] Rule '$ruleName' already configured." -ForegroundColor Green
} elseif (Test-IsAdmin) {
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow | Out-Null
    Write-Host "[Firewall] Added inbound rule '$ruleName'." -ForegroundColor Green
} else {
    Write-Warning "[Firewall] Not running as Administrator; skipping firewall rule. Run Install-AirExtend.bat as Admin if devices cannot connect."
}

# 3. Build AirExtend workspace if dist artifacts are missing
$hostDist = Join-Path $repoRoot "hosts\windows\dist\index.js"
$clientDist = Join-Path $repoRoot "packages\web-client\dist\index.html"
if (-not ((Test-Path $hostDist) -and (Test-Path $clientDist))) {
    Write-Host "[Build] Installing npm dependencies and building AirExtend..." -ForegroundColor Cyan
    Push-Location $repoRoot
    try {
        npm install
        if ($LASTEXITCODE -eq 0) {
            npm run build
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[Build] AirExtend build artifacts already ready." -ForegroundColor Green
}

# 4. Create Desktop Shortcut
New-AirExtendDesktopShortcut

# 5. Check Virtual Display status & guide user
$screens = 0
try {
    Add-Type -AssemblyName System.Windows.Forms
    $screens = ([System.Windows.Forms.Screen]::AllScreens).Count
} catch {}

if ($screens -lt 2) {
    Write-Host "`n[Virtual Monitor] Only $screens display is currently active." -ForegroundColor Yellow
    $vddPkg = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages") -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "VirtualDrivers*" } | Select-Object -First 1
    if ($vddPkg) {
        $vddExe = Join-Path $vddPkg.FullName "VDD Control.exe"
        if (Test-Path $vddExe) {
            Write-Host "[Virtual Monitor] Launching VDD Control so you can add/enable a virtual display..." -ForegroundColor Cyan
            Start-Process -FilePath $vddExe -Verb RunAs
        }
    }
    Write-Host "[Virtual Monitor] Then press Win+P -> Extend (or use the 'Open Windows Display Settings' button on the AirExtend Dashboard)." -ForegroundColor Yellow
} else {
    Write-Host "[Virtual Monitor] $screens active displays detected — ready to extend!" -ForegroundColor Green
}

Write-Host "`n=== AirExtend Setup Complete! ===" -ForegroundColor Green
Write-Host "Double-click 'AirExtend' on your Desktop (or Start-AirExtend.bat) anytime to start.`n"
