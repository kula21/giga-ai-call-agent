# =============================================================================
# GIGA AI VOICE - pali sve (Asterisk + gateway) i otvara dashboard.
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1
# Fajl je namjerno cist ASCII (PowerShell 5.1).
# =============================================================================

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Write-Host ""
Write-Host "=== GIGA AI VOICE - pokretanje ===" -ForegroundColor Cyan

Write-Host "[1/3] Asterisk + gateway (u WSL-u)..." -ForegroundColor Gray
& wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/dev.sh" | Select-Object -Last 12

Write-Host ""
Write-Host "[2/3] Provjera gateway-a..." -ForegroundColor Gray
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:4001/api/health" -TimeoutSec 2 -UseBasicParsing
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { Start-Sleep -Milliseconds 500 }
}
if ($ok) { Write-Host "      Gateway RADI (http://127.0.0.1:4001)" -ForegroundColor Green }
else { Write-Host "      Gateway NE RADI - provjeri: wsl bash -lc 'tail -20 /mnt/e/giga-ai-voice/.runtime/gateway.log'" -ForegroundColor Red }

Write-Host ""
Write-Host "[3/3] Dashboard..." -ForegroundColor Gray
$dash = $false
try {
    $d = Invoke-WebRequest -Uri "http://127.0.0.1:3007/" -TimeoutSec 2 -UseBasicParsing
    if ($d.StatusCode -eq 200) { $dash = $true }
} catch { }

if ($dash) {
    Write-Host "      Dashboard RADI -> otvaram http://127.0.0.1:3007" -ForegroundColor Green
    Start-Process "http://127.0.0.1:3007"
} else {
    Write-Host "      Dashboard ne radi. Pokreni u drugom prozoru:" -ForegroundColor Yellow
    Write-Host "        cd E:\giga-ai-voice\dashboard" -ForegroundColor Yellow
    Write-Host "        npm run dev" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "=== MicroSIP (mirrored mreza) ===" -ForegroundColor Cyan
Write-Host "  SIP Server : 127.0.0.1:5160"
Write-Host "  Domain     : 127.0.0.1"
Write-Host "  Username   : 1001"
Write-Host "  Login      : 1001"
Write-Host "  Password   : giga-dev-1001"
Write-Host "  Transport  : UDP"
Write-Host ""
Write-Host "  Test telefonije : 601" -ForegroundColor Gray
Write-Host "  AI asistentica  : 600" -ForegroundColor Gray
Write-Host "  Snimak          : 602" -ForegroundColor Gray
Write-Host ""
