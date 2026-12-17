# Frontend arhitektura i dizajn 2026 — šta stvarno odgovara ovom projektu

Dokument je napisan za **AI CALL AGENT dashboard** (interni operativni panel za nadzor AI
receptorice u Giga.ba). Nije opšti pregled trendova — svaka preporuka ima razlog vezan za ovaj
proizvod: jedan operater, osam sati u panelu, desetine poziva dnevno, novac i narudžbe u igri.

Izvori su navedeni na kraju. Provjereno: 17.12.2026.

---

## 1. Šta ovaj panel zapravo je (i zašto to mijenja odluke)

Naša aplikacija nije „SaaS dashboard". Ona je **interfejs za nadzor AI agenta** — čovjek gleda šta
je AI rekla, šta je odlučila, šta je upisala i gdje nije znala. To je 2026. prepoznato kao zaseban
žanr: kod agenata koji *djeluju* (pišu narudžbe, obećavaju rokove), ekran mora odgovoriti na tri
pitanja u deset sekundi:

1. **Šta se desilo?** (poziv, transkript, alat, ishod)
2. **Zašto?** (koji podatak je AI dobila, šta je ponudila, šta je odbila)
3. **Šta ja sad treba da uradim?** (nove narudžbe, prebačeni pozivi, nedostupni artikli)

Iz toga slijedi hijerarhija: **transkript i ishod su glavni sadržaj**, statistika je sporedna.
Većina današnjih dashboard šablona radi obrnuto (KPI pločice gore, sadržaj negdje dolje) — zato
naš panel mora biti drugačiji, ne „ljepši".

---

## 2. Arhitektura frontenda — preporuka

### 2.1 Okvir: Next.js App Router, server-first (ostaje kako jeste)

Next.js 16 App Router sa React Server Components je danas najzastupljeniji izbor za ovakve panele
i tu smo već dobro pozicionirani. Pravila koja treba poštovati:

| Pravilo | Zašto |
|---|---|
| Ruta (`page.tsx`) samo sastavlja ekran — dohvati parametre, pozovi feature, renderuj | rutu koja sadrži logiku nije moguće ponovo upotrijebiti |
| Podaci se čitaju **na serveru** preko jednog sloja za pristup podacima (`shared/api/`) | jedan `fetch` klijent prema gateway-u, kolačić za prijavu ostaje server-side |
| Stanje tabele/filtera ide u **URL** (`searchParams`) | osvježiš stranicu i filter ostaje; link se može poslati kolegi |
| Klijentske komponente samo tamo gdje ima interakcije (telefon, live panel, forme) | manji bundle, manje „skakanje" ekrana |

### 2.2 Struktura foldera: Feature-Sliced Design *lite* (ne puni FSD)

FSD v2.1 eksplicitno kaže: *„počni jednostavno, izdvajaj kad treba"* i **ne pravi prazne slojeve**.
Puni FSD sa 6 slojeva je za timove od 10 ljudi; nama treba 4 sloja i jedno pravilo.

```
dashboard/src/
├── app/                    # rute (Next.js posjeduje ovaj folder)
│   ├── (app)/              # sve iza prijave: layout sa sidebarom
│   │   ├── page.tsx        # Pregled
│   │   ├── calls/…         # Pozivi + detalj
│   │   ├── orders/…        # Narudžbe
│   │   ├── rules/…         # Pravila
│   │   └── config/…        # Postavke
│   └── (auth)/login/…      # bez sidebar-a
├── features/               # korisničke cjeline sa stanjem
│   ├── live-call/          # SSE pretplata, nivoi, faze poziva
│   ├── order-review/       # pregled i promjena statusa narudžbe
│   └── rule-editor/        # unos pravila + provjera kodiranja
├── entities/               # modeli i njihov prikaz
│   ├── call/  ├── order/  ├── product/  └── rule/
└── shared/                 # ui kit, api klijent, formatiranje, tema
    ├── ui/  ├── api/  ├── lib/  └── config/
```

**Jedno pravilo koje sve drži:** import ide samo **naniže** (`app → features → entities → shared`).
Feature nikad ne uvozi drugi feature; `shared` ne zna ništa o domenu. To je jedina stvar koju
vrijedi automatski provjeravati (`eslint-plugin-boundaries` ili `dependency-cruiser`).

### 2.3 Podaci i realtime

| Potreba | Rješenje | Zašto ne drugačije |
|---|---|---|
| Liste (pozivi, narudžbe, proizvodi) | server-side čitanje + URL stanje | filteri dijeljeni linkom, nema klijentskog keša koji laže |
| Live poziv (nivoi, transkript u toku) | **jedan SSE kanal** prema gateway-u, proxy kroz Next route handler | 6 panela koji poll-uju svakih 2 s = 6 zahtjeva; SSE = 1 veza |
| Mutacije (status narudžbe, pravila) | Server Action → gateway REST → `revalidatePath` | nema ručnog osvježavanja ekrana |
| Klijentski keš | TanStack Query **samo** za realtime podatke | miješanje dva izvora istine pravi bagove |

### 2.4 Komponente i stilovi

- **shadcn/ui je od jula 2026. podrazumijevano na Base UI** i danas je najkorišćenija osnova
  (2,3 % svih novih sajtova, 9 od 10 sa Tailwind v4). Kod se kopira u projekat — nema zaključavanja.
- **Ali**: shadcn izgled „kako dođe" je upravo ono što daje generički izgled. Zato: uzimamo
  ponašanje (fokus, tastatura, pristupačnost) i **mijenjamo sve vizuelne tokene** (vidi §3).
- Tabele: **TanStack Table** + naše ćelije (brojevi desno poravnati, `font-variant-numeric: tabular-nums`).
- Forme: **react-hook-form + zod** (jedna šema, ista validacija na serveru).
- Animacije: vidi §4.

### 2.5 Šta NE uvoditi sada

| Ne | Zašto |
|---|---|
| Monorepo (Turborepo) | jedan app; dodati kad bude drugi (npr. landing) |
| Redux / Zustand kao globalni store | server state + URL pokriva 95 %; store postaje drugo mjesto gdje podaci mogu biti netačni |
| GraphQL / tRPC | gateway je već REST sa jasnim rutama |
| Puni FSD sa `widgets` slojem | FSD ga sam preporučuje izbjegavati za ovakav obim |
| Micro-frontendi | jedan tim, jedan deploy |

---

## 3. Dizajn: kako da ne izgleda kao AI generisano

Ključni nalaz iz istraživanja: **„AI izgled" nije stil, to je odsustvo odluka.** Model popunjava
svaku prazninu najčešćim odgovorom: Inter za sve, ljubičasti gradijent, kartice u tri kolone,
jednaka težina za sve elemente. Zato se ne branimo „ružnim", nego **dosljednim odlukama**.

### 3.1 Zabranjeno (crna lista projekta)

- gradijenti ljubičasto→plavo, obojeni „glow" iza panela, glassmorphism na radnim panelima
- sve u karticama: tabela je `<table>`, ne niz zaobljenih redova
- KPI pločice u 4 jednake kolone kao glavni sadržaj ekrana
- animacija koja nema značenje (parallax na tabeli, kursor spotlight, smooth-scroll preko cijelog app-a)
- brojevi u proporcionalnom fontu (izgledaju neuredno u koloni)

### 3.2 Odluke koje dajemo umjesto defaulta

| Oblast | Naša odluka |
|---|---|
| Boja | **crvena `#E9242E` ima jednu funkciju: primarna akcija i „živo" stanje.** Sve ostalo su neutralne; zelena/žuta samo za statuse |
| Tipografija | tri uloge: `Instrument Serif` samo za naslove ekrana, `Inter` za tekst, `JetBrains Mono` za brojeve, ID-eve, telefone. Tri veličine teksta, jasni skokovi |
| Gustina | red tabele **36 px**, ćelija 8/12 px, jedan `--radius: 6px`. Gusto, ali mirno („calm density") |
| Raspored | asimetrija je dozvoljena: jedan veliki broj (pozivi danas) + uska kolona sa „šta traži pažnju" |
| Prazna stanja | imenuju šta nedostaje i nude **jednu** akciju („Nema narudžbi danas — provjeri pozive") |
| Greške | ostaju na ekranu koji je pao, sa „Pokušaj ponovo"; nikad toast koji nestane |
| Pokret | samo Motion + CSS View Transitions; `prefers-reduced-motion` isključuje sve |

### 3.3 Ekran Pregled — kako treba da izgleda

```
┌ danas ────────────────────────────────┬ traži pažnju ──────────────┐
│  42 poziva   7 narudžbi   3:12        │ ! 2 narudžbe bez adrese   │
│  (veliki broj, mono, dole trend)      │ ! 1 poziv prebačen        │
│                                       │ ! 5 nedostupnih artikala  │
├ live poziv (ako ima) ─────────────────┴───────────────────────────┤
│ #1247 · 1001 · u toku 02:14 · faza: odgovara                      │
│ transkript u toku (zadnja 3 izmene, mono meta, čitljiv tekst)     │
├ zadnji pozivi (tabela) ────────────────────────────────────────────┤
│ vrijeme  broj   trajanje  ishod        narudžba   akcija          │
└───────────────────────────────────────────────────────────────────┘
```

Umjesto sadašnjih šest panela sa različitim oblicima, jedan veliki broj, jedna lista „traži pažnju",
jedan live panel i jedna tabela. To je cijeli ekran.

### 3.4 Ugovor koji se može provjeriti

Kratak `dashboard/UI_RULES.md` + `tokens.css` sa tokenima **po ulozi** (`--surface`, `--text-muted`,
`--accent-fill`, `--row-height`), ne po nijansi. Pravilo: nijedna komponenta ne smije imati
heksadecimalnu boju ni proizvoljan `border-radius`. Tako generički defaulti ne mogu ući nazad.

---

## 4. Animacije — koliko i gdje

Istraživanje je jasno: u 2026. cijeni se **„brand-driven motion"** (jedan prepoznatljiv potez), a ne
animacija na svemu. Naš potez je već izabran ranije: **vertikalne zavjese** pri prijavi.

| Gdje | Šta | Trajanje |
|---|---|---|
| Prijava → panel | zavjese (postojeće) | 700 ms |
| Prelaz stranice | sadržaj ulazi 8 px odozdo, bez blur-a | 220 ms |
| Live poziv | puls tačke koja govori + nivoi kao trake | kontinualno, diskretno |
| Tabela | novi red se pojavi (highlight 1 s), bez pomicanja ostalih | 180 ms |
| Brojevi na pregledu | broj „odbroji" pri prvom učitavanju | 400 ms, samo jednom |
| Obrisati | Lenis smooth scroll, kursor spotlight, parallax, blur glow | — |

Pravilo: **ako animacija ne prenosi informaciju (šta se promijenilo), nema je.**

---

## 5. Plan sređivanja — po redu

| # | Posao | Efekat | Trud |
|---|---|---|---|
| 1 | Ukloniti kursor spotlight, Lenis i glow/blur dekoracije | panel odmah izgleda namjerno | 1 h |
| 2 | `tokens.css` sa tokenima po ulozi; zabraniti hex u komponentama | sprečava vraćanje generike | 2 h |
| 3 | Pregled po §3.3 (jedan broj + „traži pažnju" + live + tabela) | glavni ekran konačno ima hijerarhiju | 4 h |
| 4 | Svaka ruta: `loading.tsx`, `error.tsx`, prazno stanje | nema više „praznog ekrana" | 2 h |
| 5 | Prelaz na strukturu iz §2.2 (`features/`, `entities/`, `shared/`) | kod prestaje da bude jedan `components/` folder | 1 dan |
| 6 | Jedan SSE kanal umjesto polling-a | manje zahtjeva, transkript „teče" | 4 h |
| 7 | `UI_RULES.md` + lint provjera importa (boundaries) | odluke ostaju zapisane | 2 h |

Redoslijed je namjeran: prvo vizuelno (vidi se odmah), pa struktura (ne vidi se, ali drži sve).

---

## 6. Izvori

- Feature-Sliced Design — Next.js App Router guide (23.01.2026): https://feature-sliced.design/blog/nextjs-app-router-guide
- FSD v2.1 skill: „počni jednostavno, izdvajaj kad treba", `widgets` sloj se izbjegava: https://github.com/feature-sliced/skills
- FSD u Next.js App Routeru, praktična mapa slojeva (22.07.2026): https://www.dladislav.com/blog/feature-sliced-design-in-nextjs-app-router
- React Server Components / App Router, arhitektonska analiza (28.01.2026): https://www.bitcot.com/new-architecture-of-react/
- Enterprise UI/UX trendovi 2026 — nadzor AI agenata, gusti a mirni paneli, „glassmorphism samo za marketing": https://www.marksandmethods.com/blog/enterprise-ui-ux-design-trends-2026
- SaaS UI trendovi 2026 — „calm density", inline AI, brand-driven motion: https://www.aydesign.ai/blog/saas-ui-design-trends-2026
- Zašto UI izgleda AI-generisano + 7 popravki: https://www.saasui.design/blog/saas-ui-looks-ai-generated
- 12 znakova „neodlučnog" ekrana: https://design-quest.park-labs.com/en/guide/ai-look
- UI ugovor za tabele i guste ekrane (`UI_RULES.md`, tokeni po ulozi): https://dev.to/aranshayan/stop-the-generic-ai-dashboard-a-checkable-ui-contract-for-data-heavy-interfaces-222n
- shadcn/ui stanje 2026 (Base UI od jula 2026, Tailwind v4, OKLCH): https://www.themes.dev/blog/shadcn-ui/
- shadcn/ui udio na novim sajtovima (2,3 %, #1): https://firstsited.com/tech/shadcn-ui
- Pokrivenost komponenti za admin konzole 2026: https://laoujin.github.io/Atlas/research/2026-07-14-decision-framework-which-react-ui-component-kit-should-itenium-forge-s-frontend-itenium-ui-adopt-in-2026-mui-shadcn-ui/admin-console-component-coverage-the-gap-list/
- Biblioteke komponenti po preuzimanjima (11.2026): https://better-design.com/blog/react-component-library
