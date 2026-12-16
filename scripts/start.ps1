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
    Write-Host "      Dashboard ne radi - pokrecem ga (produkcijski rezim)..." -ForegroundColor Yellow
    Start-Process -FilePath "cmd.exe" -ArgumentList '/c cd /d E:\giga-ai-voice\dashboard && npm run serve > E:\giga-ai-voice\.runtime\dashboard.log 2>&1' -WindowStyle Hidden
    Start-Sleep -Seconds 8
    Start-Process "http://127.0.0.1:3007"
}

Write-Host ""
Write-Host "=== Telefon (u browseru) ===" -ForegroundColor Cyan
Write-Host "  Otvori Live test -> panel 'Telefon' -> upisi 600 -> Pozovi" -ForegroundColor Gray
Write-Host "  Transport  : SIP preko WebSocketa (ws://127.0.0.1:8090/ws)"
Write-Host ""
Write-Host "  Test telefonije : 601" -ForegroundColor Gray
Write-Host "  AI asistentica  : 600" -ForegroundColor Gray
Write-Host "  Snimak          : 602" -ForegroundColor Gray
Write-Host ""
