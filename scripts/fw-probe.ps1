# Provjera da li UDP od WSL-a stize na Windows (isto kao RTP zvuk iz Asteriska).
# U "mirrored" rezimu WSL i Windows dijele 127.0.0.1, pa testiramo preko loopbacka.
# PowerShell 5.1: fajl je namjerno cist ASCII.

$ErrorActionPreference = 'Stop'

$listener = New-Object System.Net.Sockets.UdpClient((New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)))
$port = $listener.Client.LocalEndPoint.Port
$listener.Client.ReceiveTimeout = 6000
Write-Host "Windows slusa na UDP 127.0.0.1:$port" -ForegroundColor Cyan

$wslRoot = (& wsl wslpath -u (Split-Path -Parent $PSScriptRoot)).Trim()
$pyScript = "$wslRoot/.runtime/udp-send.py"
Start-Process -FilePath "wsl" -ArgumentList @("python3", $pyScript, "$port") -NoNewWindow -Wait

$remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
try {
    $data = $listener.Receive([ref]$remote)
    $text = [System.Text.Encoding]::ASCII.GetString($data)
    Write-Host "PRIMLJENO od $($remote.Address):$($remote.Port) -> '$text'" -ForegroundColor Green
    Write-Host ""
    Write-Host "OK: zvuk iz WSL-a prolazi do Windowsa. RTP bi trebao raditi." -ForegroundColor Green
    exit 0
}
catch {
    Write-Host "NISTA NIJE STIGLO na UDP portu $port" -ForegroundColor Red
    Write-Host ""
    Write-Host "Firewall i dalje blokira UDP iz WSL-a." -ForegroundColor Yellow
    Write-Host "Pokreni PowerShell kao administrator i dozvoli UDP iz WSL podmreze." -ForegroundColor Yellow
    exit 1
}
finally {
    $listener.Close()
}
