# =============================================================================
# AI CALL AGENT - pali sve (Asterisk + gateway) i otvara dashboard.
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1
# Radi bez obzira gdje je projekat (C:, D:, E: ...) - putanje se racunaju same.
# Fajl je namjerno cist ASCII (PowerShell 5.1).
# =============================================================================

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Write-Host ""
Write-Host "=== AI CALL AGENT - pokretanje ===" -ForegroundColor Cyan

# Windows putanja -> WSL putanja (E:\giga-ai-voice -> /mnt/e/giga-ai-voice)
$wslRoot = ($root -replace '\\', '/')
if ($wslRoot -match '^([A-Za-z]):/(.*)$') {
    $wslRoot = "/mnt/" + $matches[1].ToLower() + "/" + $matches[2]
} else {
    Write-Host "GRESKA: ne mogu prepoznati putanju projekta: $root" -ForegroundColor Red
    exit 1
}
Write-Host "      Projekat: $root  ->  $wslRoot" -ForegroundColor Gray

Write-Host "[1/3] Asterisk + gateway (u WSL-u)..." -ForegroundColor Gray
& wsl bash -lc "cd '$wslRoot' && bash scripts/dev.sh" | Select-Object -Last 12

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
else { Write-Host "      Gateway NE RADI - provjeri: wsl bash -lc 'tail -20 $wslRoot/.runtime/gateway.log'" -ForegroundColor Red }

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
    Write-Host "      Dashboard ne radi - pokrecem ga (produkcijski rezim)..." -ForegroundColor Yellow
    $cmd = "cd /d `"$root\dashboard`" && npm run serve > `"$root\.runtime\dashboard.log`" 2>&1"
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c $cmd" -WindowStyle Hidden
    Start-Sleep -Seconds 8
    Start-Process "http://127.0.0.1:3007"
}

Write-Host ""
Write-Host "Gotovo. Sifra za panel: ona iz .env (DASHBOARD_PASSWORD), default 8730." -ForegroundColor Cyan
