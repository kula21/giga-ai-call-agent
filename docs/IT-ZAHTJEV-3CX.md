# Zahtjev za 3CX — tehnički list (predati kolegi koji radi na centrali)

Datum: 20.12.2026. · Podnosilac: AI Call Agent tim · Kontakt: ______________________

---

## 1. Šta tražimo (jedna rečenica)

Jednu **SIP ekstenziju** u 3CX-u za AI agenta, sa podacima za registraciju.
Ekstenzija **ostaje van svih ruta** dok test ne prođe.

---

## 2. Podaci koje nam trebate poslati

| # | Podatak | Primjer | Napomena |
|---|---|---|---|
| 1 | Broj ekstenzije | `9001` | bilo koji slobodan |
| 2 | Auth ID | `9001` | ako je drugačiji od broja, navedite |
| 3 | Lozinka (SIP auth) | — | pošaljite nam je sigurnim kanalom |
| 4 | FQDN centrale | `giga.3cx.hr` | adresa koju koristi Web Client |
| 5 | SIP port | `5060` (UDP/TCP) ili `5061` (TLS) | navedite koji koristimo |
| 6 | Je li TLS/SRTP obavezan za tu ekstenziju | da / ne | ako jeste, javite odmah |
| 7 | Broj reda / ring grupe za transfer | `800` | tu AI prebacuje poziv kad kupac traži čovjeka |
| 8 | Vaše javne IP adrese | npr. `x.x.x.x/32` | za našu allowlistu |

---

## 3. Kako napraviti ekstenziju (3CX Admin Console)

Nazivi se mogu malo razlikovati u zavisnosti od verzije (v18 / v20):

1. **Admin Console → Users → Add User**
2. Opcija: **Create new extension** (korisnik ne mora imati email).
3. **Extension Number:** `9001` (ili po dogovoru)
4. **First name:** `AI`, **Last name:** `Agent`
5. **Authentication:** postaviti **Auth ID** i **Password** — oba nam trebaju.
   *Ako je Auth ID jednak broju ekstenzije, samo potvrdite da lozinka ostaje ta.*
6. **Phone / Provisioning:** **ne treba** provisionovati telefon.
   Ekstenzija se koristi kao **Generic SIP Phone** (mi unosimo podatke ručno).
7. **Options** (ako postoje u vašoj verziji):
   - **Disable video** — uključiti
   - **Disable SRTP / audio encryption** — javite nam koje je stanje, prilagođavamo se
   - **Allow only local (LAN) connections** — mora biti **isključeno** (naš server nije u LAN-u)
8. **Ne dodavati** ekstenziju u: ring grupe, IVR, inbound rute, forwarding pravila.
9. Po potrebi: **Extension → Forwarding Rules** — sve na „ring my extension".

---

## 4. Šta NE treba raditi (da ne bi uticalo na rad call centra)

- Ne mijenjati **BH Telecom SIP trunk**.
- Ne mijenjati **inbound rute** ni **radno vrijeme**.
- Ne dodavati `9001` u postojeći red.
- Ne uključivati snimanje za tu ekstenziju (snimamo mi, na svojoj strani).

---

## 5. Mreža

Nam treba da 3CX može doći do našeg servera na:

| Protokol | Port | Namjena |
|---|---|---|
| UDP ili TCP | `5160` | SIP signalizacija (naša strana) |
| UDP | `12000–12199` | RTP audio |

**Preporučena varijanta:** VPN tunel (WireGuard) između 3CX-a i našeg servera — tada nijedan port
nije javno otvoren, a SIP i RTP idu kroz tunel.

**Alternativa:** prosljeđivanje gore navedenih portova na naš server + allowlista samo za vaše IP adrese.

> Napomena: naš server trenutno nije na javnoj IP adresi. Ako VPN nije moguć, javite nam i dogovorićemo
> javnu adresu ili VPS.

---

## 6. Test (bez uticaja na prave pozive)

| # | Akcija | Ko | Efekat na pozive kupaca |
|---|---|---|---|
| 1 | ekstenzija postoji, nije u rutama | 3CX admin | nema |
| 2 | poziv sa interne ekstenzije na `9001` | AI tim | nema |
| 3 | provjera zvuka, cijene iz kataloga, prekidanja govorom | AI tim + 3CX admin | nema |
| 4 | „želim s čovjekom" → transfer na broj reda | AI tim | nema |
| 5 | noćna ruta (van radnog vremena) | 3CX admin | samo noćni pozivi |
| 6 | IVR prva opcija na glavnom broju | 3CX admin, uz odobrenje | svi pozivi |

**Rollback:** uklanjanje rute vraća sistem u prethodno stanje za manje od minute.

---

## 7. Kontrolna lista prije nego što nam pošaljete podatke

- [ ] Ekstenzija napravljena i **nije** u nijednoj ruti
- [ ] Znamo **broj ekstenzije**, **Auth ID**, **lozinku**
- [ ] Znamo **FQDN** i **SIP port**
- [ ] Znamo da li je **TLS/SRTP** obavezan
- [ ] Znamo **broj reda** za transfer
- [ ] Dogovorena mreža (VPN ili portovi + allowlista)

---

## 8. Šta dobijate sa naše strane nakon testa

- AI prima pozive na `9001` i razgovara bosanskim jezikom.
- Cijene i dostupnost iz baze (3.706 proizvoda, osvježavanje svakih 60 min).
- Zapisane narudžbe (ime, prezime, telefon, adresa, poštanski broj, artikli).
- Transfer na red call centra na zahtjev kupca.
- Transkript i snimka svakog poziva (dvije staze: kupac i agent).
- Dnevni pregled potrošnje modela u dashboardu.
