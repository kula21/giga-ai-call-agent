# =============================================================================
# SIP PROBE - provjerava da li Windows moze da prica sa Asteriskom u WSL-u.
# Salje jedan SIP OPTIONS paket na zadati host:port i ceka odgovor.
#
#   powershell -ExecutionPolicy Bypass -File scripts\sip-probe.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\sip-probe.ps1 -Server 127.0.0.1 -Port 5160
# =============================================================================
param(
    [string]$Server = "172.30.71.173",
    [int]$Port = 5160
)

$ErrorActionPreference = 'Stop'

Write-Host "Probe: $Server`:$Port (UDP)" -ForegroundColor Cyan

$client = New-Object System.Net.Sockets.UdpClient
try {
    $client.Client.ReceiveTimeout = 3000
    $client.Connect($Server, $Port)

    $msg = @(
        "OPTIONS sip:$Server SIP/2.0",
        "Via: SIP/2.0/UDP 0.0.0.0:5099;branch=z9hG4bK-probe$(Get-Random);rport",
        "Max-Forwards: 70",
        "From: <sip:probe@local>;tag=probe$(Get-Random)",
        "To: <sip:$Server>",
        "Call-ID: probe$(Get-Random)@local",
        "CSeq: 1 OPTIONS",
        "User-Agent: giga-sip-probe",
        "Content-Length: 0",
        "",
        ""
    ) -join "`r`n"

    $bytes = [System.Text.Encoding]::ASCII.GetBytes($msg)
    [void]$client.Send($bytes, $bytes.Length)

    $remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
    try {
        $reply = $client.Receive([ref]$remote)
        $text = [System.Text.Encoding]::ASCII.GetString($reply)
        $first = ($text -split "`r`n")[0]
        Write-Host "OK - Asterisk je odgovorio: $first" -ForegroundColor Green
        Write-Host ""
        Write-Host "Mreza radi. Ako se telefon ne registruje, problem je u kredencijalima" -ForegroundColor Green
        Write-Host "(username/login/password ili port u telefonu)." -ForegroundColor Green
        exit 0
    }
    catch {
        Write-Host "NEMA ODGOVORA od $Server`:$Port" -ForegroundColor Red
        Write-Host ""
        Write-Host "Moguci uzroci:" -ForegroundColor Yellow
        Write-Host "  1) Asterisk nije pokrenut (bash scripts/ast-start.sh u WSL-u)"
        Write-Host "  2) WSL IP se promijenio nakon reboota -> bash scripts/wsl-net.sh"
        Write-Host "  3) Windows Firewall blokira UDP -> ukljuci mirrored networking (Korak 2)"
        exit 1
    }
}
finally {
    $client.Close()
}
