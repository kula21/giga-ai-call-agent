# Testiranje sa drugog računara

Tri situacije, tri rješenja. Kreni od prve — u 95 % slučajeva je to ono što ti treba.

---

## A) Drugi PC je u istoj mreži (kuća / ured) — NAJBRŽE

Ovo radi već sada, bez Vercela i bez tunela. Potrebno je samo otvoriti portove.

### A1. Saznaj IP adresu računara na kojem radi sistem

U PowerShellu **na glavnom računaru**:

```powershell
ipconfig | Select-String "IPv4"
```

Traži adresu kao `192.168.1.9` (ne `127.0.0.1`, ne `172.x` od WSL-a).

### A2. Otvori portove (jednom, PowerShell **kao administrator**)

```powershell
New-NetFirewallRule -DisplayName "GIGA panel 3007" -Direction Inbound -Protocol TCP -LocalPort 3007 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "GIGA SIP 5160" -Direction Inbound -Protocol UDP -LocalPort 5160 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "GIGA RTP 12000-12199" -Direction Inbound -Protocol UDP -LocalPort 12000-12199 -Action Allow -Profile Private
```

`-Profile Private` znači: važi samo u privatnoj (kućnoj) mreži, ne u javnoj.
Brisanje ako zatreba: `Remove-NetFirewallRule -DisplayName "GIGA*"`

### A3. Na drugom računaru

**Panel:** otvori u browseru

```
http://192.168.1.9:3007        (tvoja IP iz koraka A1)
```

Šifra: **8730** (iz `.env`, `DASHBOARD_PASSWORD`).

Vidjet ćeš iste pozive, transkripte, narudžbe i pravila kao na glavnom računaru — jer browser
sada zove `/api/gw/...` na Next serveru, a Next prosljeđuje gateway-u na glavnom računaru.

**Telefon (MicroSIP) na drugom računaru:**

| Polje | Vrijednost |
|---|---|
| SIP server / domain | `192.168.1.9` |
| Port | `5160` |
| Username | `1001` |
| Password | `giga-dev-1001` |
| Broj za AI | `600` |

MicroSIP mora pokazati **zeleno** (registrovan). Zatim pozovi `600` i razgovaraj sa AI.

> Ako je i drugi računar prijavljen na isti Microsoft račun, Windows može tražiti potvrdu
> za firewall — dozvoli za **Private** mrežu.

### A4. Provjera da li radi prije nego što pređeš na drugi PC

Na glavnom računaru:

```powershell
curl "http://192.168.1.9:3007/api/gw/api/health"
```

Mora vratiti `{"ok":true,...}`. Ako vrati grešku — firewall ili gateway.

---

## B) Drugi PC je van mreže (drugi grad, mobilni internet)

Panel možeš izložiti preko tunela. **Pozivi ne mogu** preko tunela (SIP/RTP su UDP, Cloudflare
tunel prenosi samo HTTP).

### B1. Instaliraj Cloudflare Tunnel (na glavnom računaru)

```powershell
winget install --id Cloudflare.cloudflared -e
cloudflared tunnel --url http://127.0.0.1:3007
```

Dobiješ adresu tipa `https://nešto-nešto.trycloudflare.com` — otvori je na bilo kojem računaru
u svijetu. Veza je šifrovana (HTTPS), a gateway ostaje zatvoren (proxy ide kroz Next).

> Adresa je privremena (mijenja se kad ugasiš tunel). Za stalnu: Cloudflare nalog + ime domena
> + `cloudflared tunnel create`. Reci ako želiš da to podesim.

### B2. Šta kod poziva

SIP preko interneta traži javni IP ili SIP trunk (Faza 2 — 3CX/BH Telecom). Do tada:
pozive testiraj sa računara u istoj mreži (opcija A), a sa strane gledaj panel i transkripte.

**Sigurnost:** panel je izložen internetu — zato drži jaku `DASHBOARD_PASSWORD` u `.env`
(trenutno `8730`, promijeni je) i ne dijeli link javno.

---

## C) Vercel — šta može, a šta ne

Vercel je za **statične stranice i serverless funkcije**. Ovaj sistem to nije:

| Dio | Može na Vercel | Zašto |
|---|---|---|
| Asterisk (telefonija) | ❌ | treba stalno pokrenut proces + UDP 5160 i 12000–12199 |
| Gateway (AI mozak) | ❌ | drži WebSocket prema Asterisku i Gemini Live cijeli poziv |
| Baza (narudžbe, pravila) | ❌ | SQLite traži disk koji ostaje između zahtjeva |
| Dashboard | ⚠️ | može se prikazati, ali bez gateway-a nema podataka |

**Šta Vercel može u ovom projektu:** prezentacionu stranicu (opis sistema, screenshot, kontakt
forma). Ako to želiš, napravim ti mali Next projekat u folderu `site/` koji se na Vercelu
deploya u dva klika (Import repository → Deploy).

**Za stalni rad sistema van kuće:** Linux VPS (Hetzner/Contabo, ~5 €/mj, 2 vCPU / 4 GB) —
tamo ide sve: Asterisk, gateway, dashboard, baza. Detalji: `docs/SETUP-NEW-PC.md`, poglavlje 6.

---

## Šta je promijenjeno u kodu da ovo radi

| Prije | Sada |
|---|---|
| browser zvao `http://127.0.0.1:4001` direktno | browser zove `/api/gw/...` (isto porijeklo) |
| sa drugog PC-a panel bio prazan | radi sa bilo kog računara u mreži |
| gateway morao biti otvoren za spolja | gateway ostaje na lokalnom računaru |

Fajlovi: `dashboard/src/app/api/gw/[...path]/route.ts` (proxy) i `dashboard/src/lib/api.ts`
(`GATEWAY_URL = '/api/gw'`). Ako ikad želiš stari način:
`NEXT_PUBLIC_GATEWAY_URL=http://<host>:4001` u `.env` prije `npm run build`.
