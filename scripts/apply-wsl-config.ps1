# =============================================================================
# Uključuje WSL2 "mirrored" networking da Linphone na Windowsu može da se
# registruje na 127.0.0.1:5160 (i da RTP ide preko loopback-a, bez firewall pravila).
#
# Ovo mijenja SAMO tvoj korisnički .wslconfig i pravi sigurnosnu kopiju.
# Za povratak: vrati .wslconfig.bak i pokreni `wsl --shutdown`.
#
# Pokreni u PowerShellu:  powershell -ExecutionPolicy Bypass -File scripts\apply-wsl-config.ps1
# =============================================================================
$ErrorActionPreference = 'Stop'
$wslConfig = Join-Path $env:USERPROFILE '.wslconfig'

Write-Host "WSL config: $wslConfig"

if (Test-Path $wslConfig) {
    $existing = Get-Content $wslConfig -Raw
    if ($existing -match 'networkingMode\s*=\s*mirrored') {
        Write-Host "Mirrored networking je već uključen." -ForegroundColor Green
        exit 0
    }
    Copy-Item $wslConfig "$wslConfig.bak" -Force
    Write-Host "Sigurnosna kopija: $wslConfig.bak" -ForegroundColor Yellow
    # ukloni postojeći [wsl2] blok i dopiši naš
    $new = $existing
    if ($existing -notmatch '\[wsl2\]') {
        $new = $existing.TrimEnd() + "`r`n`r`n[wsl2]`r`nnetworkingMode=mirrored`r`n"
    } else {
        $new = $existing -replace '(\[wsl2\][^\[]*)', "`$1`r`nnetworkingMode=mirrored`r`n"
    }
} else {
    $new = "[wsl2]`r`nnetworkingMode=mirrored`r`n"
}

Set-Content -Path $wslConfig -Value $new -Encoding ASCII
Write-Host "Upisano networkingMode=mirrored." -ForegroundColor Green

Write-Host ""
Write-Host "Sada restartuj WSL da se primijeni:" -ForegroundColor Cyan
Write-Host "  wsl --shutdown"
Write-Host ""
Write-Host "Napomena: mirrored režim traži Windows 11 22H2+ i može uticati na VPN." -ForegroundColor Yellow
Write-Host "Ako ne želiš mirrored, koristi NAT: pokreni 'bash scripts/wsl-net.sh' i upiši WSL IP u softphone." -ForegroundColor Yellow
