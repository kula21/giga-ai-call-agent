# 3CX integracija — šta nam treba od vlasnika 3CX

Ažurirano: 20.12.2026.

Ovo je checklist za slučaj kada **3CX nije naš** (vlasnik je firma / njihov IT). Cilj: dobiti
**samo ono što je potrebno** za jedan testni poziv, bez admin pristupa i bez podataka drugih korisnika.

---

## 1. Prvo pitanje vlasniku 3CX (jedno, najvažnije)

> **Gdje je 3CX hostovan — u cloudu (3CX Hosted) ili na serveru u firmi?**
> I: **koji je FQDN** (npr. `giga.3cx.hr`)?

Od toga zavisi da li nam treba javna IP adresa ili VPN.

---

## 2. Dvije moguće postavke — biramo jednu

### A) SIP trunk: 3CX poziva NAS (preporučeno)

3CX dobija „SIP trunk" koji pokazuje na naš Asterisk. Kada neko pozove broj firme, 3CX prosljeđuje
poziv nama, a naš AI razgovara sa kupcem.

**Šta njihov administrator treba da uradi (5–10 minuta):**

1. Admin konzola → **SIP Trunks → Add SIP Trunk**
2. **Provider / Country:** Generic
3. **Main Trunk No:** naš broj ili bilo koji (koristi se samo kao oznaka)
4. **Registrar / Host:** naša adresa (IP ili hostname) i port **5160**
5. **Transport:** UDP
6. **Authentication:** *Do not require* (autentikacija ide po IP adresi) — ili nam pošalju
   username/lozinku ako više vole registraciju
7. **Inbound routes:** dolazni poziv na broj firme → **route to → ovaj trunk**
8. Pošalju nam: **javne IP adrese 3CX izlaza** (za allowlistu)

**Šta mi radimo na našoj strani:** dodamo `endpoint` + `identify` za 3CX u `asterisk/pjsip.conf`,
kontekst `from-3cx` → `Stasis(giga-voice)`. Kod gateway-a se **ne mijenja ništa**.

### B) Naš Asterisk se registruje kao ekstenzija u 3CX

3CX nam da jednu ekstenziju (npr. `9001`), mi se na nju registrujemo, a 3CX prosljeđuje pozive na nju.

**Šta nam treba od njih:** samo **jedna ekstenzija** — broj, auth ID, lozinka, FQDN 3CX-a i port.
**Ne treba** admin pristup, ne treba pristup drugim ekstenzijama.

**Nedostatak:** 3CX mora dozvoliti registraciju sa naše IP adrese; transfer na čovjeka je ograničen.

---

## 3. Šta nam treba sa naše strane (naš posao)

| Stavka | Stanje | Napomena |
|---|---|---|
| Asterisk SIP port | UDP **5160** | već radi |
| RTP opseg | **12000–12199** | `asterisk/rtp.conf` |
| ARI | 8090, **samo lokalno** | ne izlaže se |
| Javna dostupnost | ❌ još nema | vidi tačku 4 |
| `pjsip.conf`: endpoint + identify za 3CX | ❌ još nema | ~20 min koda |
| Transfer na čovjeka | ⚠️ sada samo evidentira | Faza 2: ARI `originate` na 3CX trunk |

---

## 4. Mreža — bez ovoga ne može (odabrati jedno)

| Opcija | Šta treba | Kada je bolja |
|---|---|---|
| **Javna statička IP + port forward** | UDP 5160 i UDP 12000–12199 proslijeđeni na naš server | ako 3CX ne dozvoljava VPN |
| **WireGuard / Tailscale** | 3CX strana instalira klijent ili nam da pristup | najsigurnije, ne otvara portove |
| **VPS sa javnom IP** | naš gateway preselimo na VPS | ako računar u firmi nije stalno uključen |

**Najsigurnija varijanta:** VPN između 3CX i nas, pa SIP ide tunelom. Tada nijedan port nije javan.

---

## 5. Tekst koji možeš poslati administratoru 3CX

> Zdravo,
> uvodimo AI telefonskog agenta za dolazne pozive. Potrebno nam je da 3CX prosljeđuje dolazne
> pozive na naš server. Molim te za sljedeće:
>
> 1. Da li je 3CX u cloudu ili na serveru u firmi, i koji je FQDN?
> 2. Napravi **SIP trunk (Generic)** sa hostom: `<NAŠA IP ILI HOSTNAME>`, port `5160`, transport `UDP`,
>    autentikacija po IP adresi (bez registracije).
> 3. Proslijedi dolazne pozive na broj firme na taj trunk (route to trunk).
> 4. Pošalji mi javne IP adrese sa kojih 3CX izlazi, da ih stavim na allowlistu.
> 5. Ako 3CX ne dozvoljava trunk bez registracije: daj mi **jednu ekstenziju** (broj, auth ID, lozinka).
>
> Ne treba mi admin pristup 3CX-u niti podaci drugih korisnika.
>
> Za snimanje poziva: potrebna nam je potvrda da je snimanje dozvoljeno i ko ga čuva.

---

## 6. Šta NE treba tražiti (i zašto)

- **Admin lozinku 3CX-a** — nepotrebna; trunk se pravi jednom.
- **Lozinke drugih ekstenzija** — zakonski i praktično nepotrebno.
- **Pristup snimcima razgovora** drugih ljudi — za AI nam treba samo naš tok poziva.
- **Preusmjeravanje cijele centrale** — dovoljan je testni broj/DID.

---

## 7. Plan testa (pola sata, bez rizika po produkciju)

1. Trunk i ruta postoje, ali **samo za testni broj**.
2. Pozovemo testni broj sa mobilnog → javi se AI.
3. Provjerimo: čuje se obostrano, AI daje cijenu iz kataloga, prekida se na prekid govora.
4. Zatim dodamo **transfer na kolegu** (ARI `originate` nazad kroz 3CX).
5. Tek kad to prođe, ruta se pušta na glavni broj firme.

---

## 8. Procjena

| Korak | Ko | Vrijeme |
|---|---|---|
| Odgovori na 1–4 iz tačke 5 | njihov IT | 10 min |
| `pjsip.conf` endpoint + identify | mi | 20 min |
| Mreža (VPN ili port forward) | mi + njihov IT | 15–60 min |
| Testni poziv | mi | 10 min |
| Transfer na čovjeka | mi | 1–2 h |
| **Ukupno do prvog 3CX poziva** | | **~1 h** |
