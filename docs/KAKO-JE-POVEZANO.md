# Kako je sve povezano — sada i poslije 3CX-a

Tehnički pregled veza: ko se s kim spaja, kojim protokolom, na kojim portovima.

---

## 1. Kako je povezano SADA (lokalno, test)

```
 [MicroSIP / Zoiper]                     (Windows)
        |  SIP UDP 5160  (registracija 1001)
        |  RTP UDP 12000-12199
        v
 +--------------------------------------------------+
 |  WSL2 (Ubuntu)                                   |
 |                                                  |
 |  Asterisk 22.5.2                                 |
 |   - pjsip: transport-udp 5160, transport-ws 8088 |
 |   - dialplan: 600 -> Stasis(giga-voice)          |
 |   - rtp.conf: 12000-12199                        |
 |   - ARI HTTP/WS: 127.0.0.1:8090                  |
 |           ^                    |                 |
 |           | ARI REST+WS        | externalMedia   |
 |           | (gigaai/gigaai...) | (UnicastRTP)    |
 |           v                    v                 |
 |  Gateway (Node 22, TS)                           |
 |   - HTTP API 4001                                |
 |   - RTP: prima/šalje audio                       |
 |   - SQLite: /home/<user>/giga-data/giga-voice.db |
 +-----------+------------------------+-------------+
             |                        |
             | HTTPS (Gemini API)     | HTTPS GET products.json
             v                        v
      generativelanguage.        giga.ba (javni katalog)
      googleapis.com

 [Browser] --HTTP 3007--> Dashboard (Next.js) --/api/gw--> Gateway 4001
```

### Tabela veza (sada)

| # | Od | Ka | Protokol / port | Kredencijal | Šta se prenosi |
|---|---|---|---|---|---|
| 1 | Softphone | Asterisk | SIP UDP **5160** | 1001 / lozinka | registracija, poziv |
| 2 | Softphone ↔ Asterisk | | RTP UDP **12000–12199** | — | zvuk (µ-law) |
| 3 | Asterisk | Gateway | ARI REST + WS **127.0.0.1:8090** | `ARI_USERNAME` / `ARI_PASSWORD` | komande, eventi |
| 4 | Asterisk → Gateway | | RTP (UnicastRTP, `externalMedia`) | — | audio poziva |
| 5 | Gateway | Google | HTTPS / **WSS** ka `generativelanguage.googleapis.com` | `GEMINI_API_KEY` | audio, tekst, alati |
| 6 | Gateway | SQLite | lokalni fajl (WAL) | — | katalog, pozivi, narudžbe |
| 7 | Gateway | giga.ba | HTTPS GET `/products.json` | — | katalog (svakih 60 min) |
| 8 | Browser | Dashboard | HTTP **3007** | lozinka panela | uvid |
| 9 | Dashboard | Gateway | HTTP `/api/gw/*` → **4001** | — | API |

Ključno: veze 3 i 4 su **lokalne** (ARI sluša samo `127.0.0.1`), a 1 i 2 su jedine izložene
prema mreži.

---

## 2. Šta se mijenja kada 3CX da ekstenziju

Mijenja se **samo jedna stvar**: Asterisk dobija novi "kanal" prema 3CX-u. Ništa se ne preuređuje —
gateway, katalog, baza i panel ostaju isti.

```
 [Interne ekstenzije / agenti u browseru]
        |
        v
 +----------------+   SIP trunk BH Telecom (ne diramo)
 |  3CX centrala  |<---------------------------------
 +-------+--------+
         |  SIP UDP/TCP 5060 (mi se REGISTRUJEMO kao 9001)
         |  RTP UDP (njihova media adresa)
         v
 +--------------------------------------------------+
 |  Asterisk 22 (isti kao sada)                     |
 |   + endpoint 3cx  (context=from-3cx)             |
 |   + registration 3cx -> sip:<FQDN>:<PORT>        |
 |   + identify 3cx  (njihove IP)                   |
 |   dialplan [from-3cx] -> Stasis(giga-voice,main) |
 +--------------------+-----------------------------+
                      |  ARI + externalMedia (nepromijenjeno)
                      v
                 Gateway (nepromijenjen)
```

### Nove veze

| # | Od | Ka | Protokol / port | Kredencijal | Napomena |
|---|---|---|---|---|---|
| 10 | Asterisk | 3CX | SIP **UDP/TCP 5060** (ili TLS 5061) | Auth ID + lozinka ekstenzije | **mi zovemo njih** (registracija), ne oni nas |
| 11 | 3CX ↔ Asterisk | | RTP UDP **12000–12199** (naša strana) | — | zvuk u oba smjera |
| 12 | Gateway → 3CX | | ARI `originate` kroz endpoint `3cx` | — | transfer na red (broj npr. 800) |

### Šta omogućava mreža (jedna od tri)

| Varijanta | Kako veza 10/11 prolazi |
|---|---|
| WireGuard tunel | kroz tunel, privatne IP (npr. `10.66.0.2`), ništa javno |
| Javna IP + port forward | UDP 5160 + 12000–12199 na naš server, allowlista njihovih IP |
| VPS | sve na javnoj IP servera |

---

## 3. Redoslijed spajanja (kad dobijemo podatke)

1. **Upis u `.env`:** `THREECX_HOST`, `THREECX_PORT`, `THREECX_EXT`, `THREECX_AUTHID`, `THREECX_PASS`.
2. **`scripts/3cx-enable.sh`:** pravi `asterisk/pjsip-3cx.conf`, dodaje `#include`, radi `pjsip reload`.
3. **Provjera:** `pjsip show registrations` → `3cx … Registered`; 3CX vidi "SIP device online".
4. **Mreža:** VPN ili portovi (korak iz tabele gore).
5. **Test:** poziv na `9001` sa interne ekstenzije → zvuk, cijena, prekidanje govorom.
6. **Transfer:** „želim čovjeka" → poziv ide na broj reda.
7. **Ruta:** noću ili prva IVR opcija (uz odobrenje).

---

## 4. Šta se kvari ako neka veza nije dobra

| Simptom | Veza koja ne radi | Provjera |
|---|---|---|
| 3CX: ekstenzija "not registered" | 10 (SIP ka 3CX) | naša strana: `pjsip show registrations`; njihova: Activity Log |
| Registracija prošla, poziv ne dolazi | 10 / ruta u 3CX-u | 3CX: inbound/forwarding; naša: `core show channels` |
| Poziv se spoji ali nema zvuka | 11 (RTP) | `rtpIn`/`rtpOut` u logu; ako su 0 → NAT/SDP |
| Zvuk samo u jednom smjeru | 11 + `external_media_address` | firewall, simetrični RTP |
| AI ne odgovara, poziv stoji | 3 (ARI) | `ari show status`, log gateway-a |
| AI odgovara ali nema cijene | 5/6 (Gemini/SQLite) | `check-key.sh`, `verify.sh` |
| Transfer ne radi | 12 + broj reda | log gateway-a `originate`, 3CX call log |

---

## 5. Jedna rečenica za objašnjenje

> „3CX nam daje jednu ekstenziju; naš Asterisk se na nju registruje kao običan SIP telefon i
> primljeni poziv prosljeđuje kroz `Stasis` u gateway, koji obrađuje audio i vodi razgovor. Kad
> kupac traži čovjeka, gateway poziva broj reda u 3CX-u. Ništa drugo se ne mijenja — gateway, baza
> i panel ostaju isti kao sada."
