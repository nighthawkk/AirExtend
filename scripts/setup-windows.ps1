<#
.SYNOPSIS
    Guided setup helper for AirExtend Windows 10/11 Host dependencies.
.DESCRIPTION
    Checks and optionally installs:
      1. Gyan.FFmpeg (via winget) for ddagrab + NVENC / libx264 + Opus streaming
      2. VirtualDrivers.Virtual-Display-Driver (signed IddCx virtual monitor driver via winget)
      3. PyAudioWPatch (via pip) for WASAPI loopback system audio streaming
#>
param(
    [switch]$InstallFFmpeg,
    [switch]$InstallVDD,
    [switch]$InstallAudio,
    [switch]$All
)

$ErrorActionPreference = "Continue"

if ($All) {
    $InstallFFmpeg = $true
    $InstallVDD = $true
    $InstallAudio = $true
}

function Test-FFmpegInstalled {
    if (Get-Command ffmpeg -ErrorAction SilentlyContinue) { return $true }
    $pkgRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
    if (Test-Path $pkgRoot) {
        $found = Get-ChildItem -Path $pkgRoot -Filter "ffmpeg.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return $true }
    }
    return $false
}

function Test-VddInstalled {
    $gpus = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name
    foreach ($name in $gpus) {
        if ($name -match "Virtual|Idd|SudoVDA|Parsec|Meta Virtual") {
            return $name
        }
    }
    return $null
}

function Test-PyAudioWPatchInstalled {
    $py = Get-Command python -ErrorAction SilentlyContinue
    if (-not $py) { return $false }
    cmd /c "python -c `"import pyaudiowpatch`" >nul 2>nul"
    return ($LASTEXITCODE -eq 0)
}

Write-Host "`n=== AirExtend Windows Host Dependency Check ===" -ForegroundColor Cyan

$hasFfmpeg = Test-FFmpegInstalled
$vddName = Test-VddInstalled
$hasAudio = Test-PyAudioWPatchInstalled
$hasWinget = [bool](Get-Command winget -ErrorAction SilentlyContinue)

Write-Host ("  [1] FFmpeg (Capture/Encode)     : " + $(if ($hasFfmpeg) { "INSTALLED" } else { "MISSING" }))
Write-Host ("  [2] Virtual Display Driver      : " + $(if ($vddName) { "INSTALLED ($vddName)" } else { "NOT DETECTED" }))
Write-Host ("  [3] PyAudioWPatch (System Audio): " + $(if ($hasAudio) { "INSTALLED" } else { "MISSING" }))
Write-Host ""

if (-not ($InstallFFmpeg -or $InstallVDD -or $InstallAudio)) {
    Write-Host "Run with flags to install missing items:" -ForegroundColor Yellow
    Write-Host "  .\scripts\setup-windows.ps1 -All"
    Write-Host "  .\scripts\setup-windows.ps1 -InstallFFmpeg -InstallVDD -InstallAudio`n"
    exit 0
}

if ($InstallFFmpeg) {
    if ($hasFfmpeg) {
        Write-Host "[FFmpeg] Already installed." -ForegroundColor Green
    } elseif (-not $hasWinget) {
        Write-Warning "winget not found. Install FFmpeg manually from https://www.gyan.dev/ffmpeg/builds/"
    } else {
        Write-Host "[FFmpeg] Installing Gyan.FFmpeg via winget..." -ForegroundColor Cyan
        winget install --id=Gyan.FFmpeg -e --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "winget exited with code $LASTEXITCODE while installing FFmpeg."
        }
    }
}

if ($InstallVDD) {
    if (-not $hasWinget) {
        Write-Warning "winget not found. Download VirtualDrivers.Virtual-Display-Driver from GitHub."
    } else {
        Write-Host "[VDD] Installing VirtualDrivers.Virtual-Display-Driver via winget..." -ForegroundColor Cyan
        winget install --id=VirtualDrivers.Virtual-Display-Driver -e --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "winget exited with code $LASTEXITCODE while installing Virtual Display Driver."
        }
        Write-Host "[VDD] After installation, use Virtual Driver Control or Windows Display Settings -> Extend these displays." -ForegroundColor Yellow
    }
}

if ($InstallAudio) {
    $reqPath = Join-Path $PSScriptRoot "..\hosts\windows\audio\requirements.txt"
    if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
        Write-Warning "Python not found on PATH. Install Python 3.10+ first."
    } else {
        Write-Host "[Audio] Installing PyAudioWPatch..." -ForegroundColor Cyan
        python -m pip install -r $reqPath
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "pip exited with code $LASTEXITCODE while installing PyAudioWPatch."
        }
    }
}

Write-Host "`nSetup script finished. Start the host with: npm run start:windows" -ForegroundColor Green
