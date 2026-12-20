# Kratko tehničko objašnjenje (za razgovor od 2 minute)

## Arhitektura

```
3CX  --SIP-->  Asterisk 22 (WSL2)  --ARI-->  Gateway (Node)  -->  Gemini Live
                    |                            |
                 RTP audio                   SQLite + FTS5 (katalog, narudžbe)
                                                 |
                                            Panel (Next.js, 3007)
```

Četiri dijela: **Asterisk** (telefonija), **gateway** (audio + AI + logika), **SQLite** (katalog i
narudžbe), **panel** (uvid).

## Kako prolazi jedan poziv

1. 3CX šalje SIP INVITE na naš Asterisk (port 5160).
2. Dialplan vodi poziv u `Stasis(giga-voice)` — naš gateway preuzima kanal preko ARI.
3. Gateway otvara `externalMedia` kanal i dobija sirovi RTP (G.711 µ-law, 8 kHz, 20 ms frejmovi).
4. Audio: µ-law → PCM 8k → 16k prema Gemini-u; nazad 24k → 8k → µ-law → RTP ka 3CX-u.
5. Gemini vraća govor i traži alate (`pretrazi_proizvode`, `zapisi_narudzbu`…). Alati se izvršavaju
   **na serveru** — model dobija gotove podatke, ne pretražuje sam.
6. Transfer na čovjeka: ARI `redirect` na broj reda u 3CX-u.

## Četiri odluke koje su bitne

| Odluka | Zašto |
|---|---|
| `externalMedia` + ARI, ne AudioSocket/EAGI | zvaničan put, dobijamo dekodiran audio; isto radi i kad poziv dođe iz 3CX-a |
| G.711 µ-law 8 kHz | Asterisk ne prima `slin` preko tog RTP-a; µ-law je najkompatibilniji sa 3CX-om |
| `gemini-2.5-flash-native-audio-latest` | jedini model koji stabilno razumije bosanski; ostali se spoje ali daju nula audio |
| SQLite na Linux disku | `/mnt/e` (9p) kvari bazu — bili su `database disk image is malformed` |

## Šta je serverska logika, a šta model

Model **ne računa i ne pamti**. Server radi: pretragu kataloga (FTS5 + varijante + porodice +
korekcija brenda + filter cijene), obračun popusta, stanje narudžbe i provjere da model ne izmisli
naziv, cijenu ili potvrdu narudžbe. Model samo razgovara i poziva alate.

## Šta treba od 3CX-a

1. **Jedna ekstenzija** (Generic SIP Phone, npr. `9001`) + Auth ID, lozinka, FQDN, SIP port.
2. **Broj reda** u koji agent prebacuje poziv.

To je sve. Rute se ne diraju dok test ne prođe.

## Kako se testira

1. Ekstenzija postoji, **nije ni u jednoj ruti** → pravi pozivi ne prolaze kroz AI.
2. Poziv sa interne ekstenzije na `9001` → provjera zvuka, cijene, prekidanja govorom.
3. „Želim čovjeka" → poziv ide u red. Zatim (uz odobrenje) noćna ruta.

Rollback: `3cx-enable.sh disable` + uklanjanje rute — manje od minute.
