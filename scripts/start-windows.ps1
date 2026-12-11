<#
.SYNOPSIS
    Starts the AirExtend Windows Host and opens the interactive Host Dashboard.
#>
param(
    [int]$Port = 8787
)

$ErrorActionPreference = "Continue"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$hostEntry = Join-Path $repoRoot "hosts\windows\dist\index.js"
$clientIndex = Join-Path $repoRoot "packages\web-client\dist\index.html"

if (-not ((Test-Path $hostEntry) -and (Test-Path $clientIndex))) {
    Write-Host "[AirExtend] Building project first..." -ForegroundColor Cyan
    Push-Location $repoRoot
    try {
        if (-not (Test-Path (Join-Path $repoRoot "node_modules"))) {
            npm install
        }
        npm run build
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Build failed with exit code $LASTEXITCODE"
            exit $LASTEXITCODE
        }
    } finally {
        Pop-Location
    }
}

Write-Host "[AirExtend] Starting host on port $Port and opening dashboard..." -ForegroundColor Cyan

Start-Job -ScriptBlock {
    param($p)
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 350
        try {
            $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$p/api/status" -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                Start-Process "http://127.0.0.1:$p/host"
                break
            }
        } catch {
            # Wait until listener is ready
        }
    }
} -ArgumentList $Port | Out-Null

Push-Location $repoRoot
try {
    node $hostEntry --port $Port
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
