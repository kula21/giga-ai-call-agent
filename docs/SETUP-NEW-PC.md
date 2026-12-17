# Pokretanje projekta na drugom računaru

Ovo uputstvo vodi od praznog Windows računara do radnog AI CALL AGENT sistema.
Sve komande su tačne za ovaj projekat (provjereno na Windows 11 + WSL2 Ubuntu 26.04).

---

## 0. Kratak odgovor na „GitHub + Vercel?"

| Dio | GitHub | Vercel |
|---|---|---|
| **Kod (repo)** | **Da** — privatni repo, da imaš kopiju i istoriju | — |
| **Dashboard (Next.js)** | da | **Ne** — vidi dolje |
| **Gateway (Node + ARI)** | da | **Ne, nikako** |
| **Asterisk (SIP/RTP)** | da (samo konfiguracija) | **Ne, nemoguće** |

**Zašto Vercel ne može:**

1. **Asterisk ne može na Vercel.** Vercel izvršava kratkotrajne HTTP funkcije. Asterisku treba
   stalno pokrenut proces, **UDP port 5160** (SIP) i **UDP 12000–12199** (RTP audio). Vercel ne
   prima UDP i ne drži proces živ.
2. **Gateway je stalni proces sa WebSocketom** prema Asterisk ARI i prema Gemini Live — nije
   „jedan zahtjev → jedan odgovor". Serverless model to ne podržava.
3. **SQLite baza** (`data/giga-voice.db`) traži disk koji ostaje između poziva. Vercel je bez stanja.
4. **Dashboard priča sa gateway-om** na `http://127.0.0.1:4001` i koristi sesije u memoriji.
   Da bi radio na Vercelu, gateway bi morao biti javno dostupan preko HTTPS-a sa autentifikacijom
   — to je nova sigurnosna površina za interni panel.

**Zaključak:** sve tri stvari idu zajedno na **jedan Linux host** (WSL2 na Windowsu ili VPS).
GitHub koristi samo kao skladište koda i rezervnu kopiju.

---

## 1. Šta putuje sa repoom, a šta ne

**`.env` je od 17.12.2026. u privatnom repou** (`.gitignore` ima `!.env`), pa ga novi PC dobija
sa `git clone` — nema USB-a ni šifrovanja.

| Fajl | U gitu? | Napomena |
|---|---|---|
| `.env` | **da** | Gemini ključ, ARI lozinka, šifra dashboarda |
| `data/knowledge.json` | da | tekstovi o dostavi, reklamacijama, kontaktu |
| `data/giga-voice.db` | **ne** | baza: narudžbe, pozivi, pravila. Pravi se na novom PC-u (§5.4) ili prekopira ako želiš staru istoriju |
| `firebase-service-account.json` | ne | samo ako je Firebase uključen (`FIREBASE_ENABLED=1`) |
| `.runtime/recordings/` | ne | snimke poziva, ako ih želiš zadržati |

> Zbog `.env` u repou: drži repo **privatan**, uključi **2FA** na GitHub nalogu, i povremeno
> rotiraj Gemini ključ (novi se pravi u Google AI Studio za minut).

> Napomena: katalog od 3706 proizvoda se ne prenosi — povlači se sa giga.ba jednom komandom
> (`bash scripts/sync-catalog.sh`).

**Nikad ne stavljaj `.env` ni `firebase-service-account.json` na GitHub.** `.gitignore` ih već
izbacuje; provjeri prije prvog push-a.

### 1.3 Prenos bez USB-a — tri načina (preporuka: B)

**A) `.env` direktno u privatni repo** — radi, ali nije preporuka.
Privatni repo nije sef: svako kome daš pristup vidi ključeve, a ako repo ikad postane javan
(greška, promjena plana, hakovan nalog) ključ je javan. Git pamti sve zauvijek — čak i ako
obrišeš fajl, ostaje u istoriji. Baza je još osjetljivija: sadrži imena, telefone i adrese kupaca.

**B) Šifrovan paket u privatnom repou** — *preporučeno*.
Jedan fajl, jedna lozinka, bez USB-a:

```bash
bash scripts/secrets-pack.sh
# -> secrets/backup-2026-12-17-1200.tar.gz.enc   (~5,6 MB)
git add secrets/*.enc
git commit -m "Sifrovana kopija podesavanja"
git push
```

Paket sadrži `.env` + `data/giga-voice.db` + `data/knowledge.json`, šifrovano **AES-256**
(PBKDF2, 200 000 iteracija). Bez lozinke je beskoristan — provjereno: pogrešna lozinka se odbija.

Na novom PC-u:

```bash
git clone <repo> giga-ai-voice && cd giga-ai-voice
bash scripts/secrets-unpack.sh secrets/backup-2026-12-17-1200.tar.gz.enc
```

Postojeći fajlovi se ne prepisuju — pravi se kopija `.pre-vracanja-<datum>`.

**C) Menadžer lozinki** (Bitwarden/1Password/KeePass) — sadržaj `.env` kao sigurnu bilješku,
bazu posebno. Bez dodatnih alata, ali ručno kopiranje.

> **Ako ipak staviš `.env` u repo:** uključi 2FA na GitHub nalogu, drži repo privatnim,
> ne dodavaj saradnike, i **rotiraj Gemini ključ** povremeno (novi ključ u Google AI Studio
> se pravi za 1 minutu). Rotacija je jedina prava zaštita ako nešto procuri.

---

## 2. Priprema novog Windows računara (30 minuta)

### 2.1 Programi koje treba instalirati

```powershell
# 1) Git
winget install --id Git.Git -e
# 2) Node.js 22 LTS (gateway traži >= 22.12 zbog ugrađenog node:sqlite)
winget install --id OpenJS.NodeJS.LTS -e
# 3) WSL2 + Ubuntu
wsl --install -d Ubuntu
```

Poslije instalacije **restartuj računar**, pa u PowerShellu provjeri:

```powershell
node -v      # mora biti v22.12 ili novije
git --version
wsl -l -v    # Ubuntu mora imati VERSION 2
```

### 2.2 WSL podešavanje (da softphone i browser telefon rade na 127.0.0.1)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\apply-wsl-config.ps1
wsl --shutdown
```

Skripta uključuje `networkingMode=mirrored` u `.wslconfig` i pravi rezervnu kopiju starog fajla.
Bez toga se SIP sa Windowsa ne vidi na `127.0.0.1:5160`.

### 2.3 Asterisk u Ubuntu-u

```bash
wsl -d Ubuntu
sudo apt update && sudo apt install -y asterisk
asterisk -V          # očekivano: Asterisk 22.x
exit
```

> Sistemski Asterisk na portu 5060 **ne smeta** — ovaj projekat diže svoju instancu na **5160**
> sa svojom konfiguracijom u `.runtime/`. Ne treba gasiti sistemski servis.

---

## 3. Kod sa GitHuba

### 3.1 Prvi push sa starog računara (radi se jednom)

Repo još nema remote. Napravi **privatan** repo na GitHubu (npr. `giga-ai-voice`), pa:

```bash
cd /e/giga-ai-voice
git remote add origin https://github.com/<tvoj-nalog>/giga-ai-voice.git
git push -u origin master
```

Provjeri prije push-a da tajne nisu ušle u repo:

```bash
git ls-files | grep -E "\.env|service-account" || echo "OK — nema tajni u gitu"
```

### 3.2 Kloniranje na novom računaru

```powershell
cd C:\
git clone https://github.com/<tvoj-nalog>/giga-ai-voice.git giga-ai-voice
```

Zatim **prekopiraj** `.env`, `data/giga-voice.db` i `data/knowledge.json` iz koraka 1 u
`C:\giga-ai-voice\`.

> Ako je projekat na `C:` a ne na `E:`, skripte rade isto — sve putanje su relativne.
> Izbjegavaj mrežne diskove (OneDrive, mrežni share): SQLite i `npm` na njima prave probleme.

---

## 4. Instalacija zavisnosti (5 minuta)

U WSL-u:

```bash
cd /mnt/c/giga-ai-voice        # ili gdje si klonirao
cd gateway && npm install && cd ..
cd dashboard && npm install && npm run build && cd ..
```

`npm run build` je obavezan — dashboard se u produkciji vrti iz build-a (dev mod je na Windowsu
pravio beskonačno osvježavanje).

---

## 5. Prvo pokretanje

### 5.1 Popuni `.env` (ako ga nisi prekopirao)

```bash
cp .env.example .env
```

Obavezno postavi:

| Varijabla | Vrijednost |
|---|---|
| `GEMINI_API_KEY` | tvoj ključ sa Google AI Studio |
| `ARI_PASSWORD` | bilo koja jaka lozinka (mora biti ista kao u `asterisk/ari.conf`) |
| `DASHBOARD_PASSWORD` | šifra za ulaz u panel (sada `8730`) |
| `FIREBASE_ENABLED` | `0` ako ne koristiš Firebase |

### 5.2 Digni sve

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

Skripta diže Asterisk + gateway u WSL-u, provjeri gateway i otvori dashboard.

Ručno, ako više voliš dva terminala:

```bash
# WSL terminal
bash scripts/dev.sh

# Windows terminal
cd dashboard && npm run serve
```

### 5.3 Provjeri da radi

```bash
bash scripts/status.sh
```

Očekivano: `Asterisk: RADI (22.x)`, `Gateway: RADI`, SIP ekstenzije `1001/1002/2001`,
katalog `3706 proizvoda`.

- Dashboard: <http://127.0.0.1:3007> (šifra `8730`)
- Gateway: <http://127.0.0.1:4001/api/status>

### 5.4 Napuni katalog (prvi put)

```bash
bash scripts/sync-catalog.sh        # ~25 s, 3706 proizvoda
bash scripts/seed-rules.sh          # pravila (adresa, popust, dostava...)
```

### 5.5 Prvi test poziv

1. U dashboardu: **Live test** → panel **Telefon** → upiši `600` → **Pozovi**
2. Reci: „Zanima me pulsar komoda, koja je cijena?"
3. Ako čuješ odgovor i vidiš transkript — sistem radi.

Provjera bez telefona: `bash scripts/test-latency.sh` (mjeri vrijeme do prvog glasa).

---

## 6. Ako želiš da radi 24/7 (ne samo na tvom PC-u)

WSL na radnom računaru staje kad se računar ugasi. Za stalni rad postoje dvije opcije:

### Opcija A — Linux VPS (preporučeno za Fazu 4)

Ubuntu 24.04/26.04 VPS (Hetzner, Contabo, DigitalOcean), 2 vCPU / 4 GB RAM.

```bash
sudo apt update && sudo apt install -y asterisk nodejs npm git
git clone <repo> /opt/giga-ai-voice && cd /opt/giga-ai-voice
cp .env.example .env && nano .env        # isti ključevi
cd gateway && npm ci && cd ../dashboard && npm ci && npm run build
cd .. && bash scripts/dev.sh             # ili systemd servisi
```

Otvori na firewall-u: **UDP 5160** (SIP), **UDP 12000–12199** (RTP), **TCP 3007** (panel,
najbolje samo preko VPN-a ili Cloudflare Tunnel-a).

Prednost: pravi javni IP → u Fazi 2 tu ide 3CX trunk. Sve ostalo je isto kao lokalno.

### Opcija B — ostaje kućni PC, panel dostupan spolja

Ne otvaraj port 3007 na internet. Koristi tunel:

```bash
cloudflared tunnel --url http://127.0.0.1:3007
```

Dobiješ `https://nešto.trycloudflare.com` sa HTTPS-om, a panel ostaje na lokalnom računaru.

---

## 7. Šta (još) ne treba raditi

| Ne | Zašto |
|---|---|
| Ne stavljaj gateway ili Asterisk na Vercel/Netlify | nemoguće, vidi §0 |
| Ne commituj `.env`, bazu, snimke poziva | tajne i privatni podaci kupaca |
| Ne pokreći dashboard u `npm run dev` na Windowsu | poznat problem sa beskonačnim osvježavanjem; koristi `npm run serve` |
| Ne diraj sistemski Asterisk na 5060 | projekat koristi svoj na 5160 |
| Ne prebacuj projekat na OneDrive/mrežni disk | SQLite i `npm` se kvare na mrežnom fajl sistemu |

---

## 8. Brza kontrolna lista

```
[ ] Git, Node 22+, WSL2 + Ubuntu instalirani
[ ] scripts\apply-wsl-config.ps1 pokrenut, wsl --shutdown
[ ] sudo apt install asterisk  (asterisk -V = 22.x)
[ ] repo kloniran
[ ] .env prekopiran i popunjen (GEMINI_API_KEY, ARI_PASSWORD, DASHBOARD_PASSWORD)
[ ] data/giga-voice.db i data/knowledge.json prekopirani
[ ] gateway: npm install | dashboard: npm install && npm run build
[ ] scripts\start.ps1
[ ] scripts/status.sh  -> Asterisk RADI, Gateway RADI, katalog 3706
[ ] bash scripts/sync-catalog.sh && bash scripts/seed-rules.sh
[ ] dashboard 3007 + poziv na 600 radi
```
