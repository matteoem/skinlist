# Skinlist (valorant-wishlist)

Web app statica per tenere la wishlist delle skin di Valorant e vedere quelle degli amici.
HTML + JS puro (moduli ES), niente build. Interfaccia in inglese. Hosting: GitHub Pages.
Bozza scritta da Claude senza intervista: da rifinire con `project-setup`.

## Comandi
| Cosa | Comando | Durata |
|---|---|---|
| Verifica veloce (logica pura: catalogo, import, wishlist) | `npm test` | < 1 s |
| Regole di sicurezza Firestore (emulatore, serve Java) | `npm run test:rules` | ~30 s |
| App in locale | `npm run serve` → http://127.0.0.1:5173 | |
| App con Firebase finto | `npm run emulators` + http://127.0.0.1:5173/?emulator | |

Prima di dire "finito": `npm test`, e `npm run test:rules` se hai toccato `firestore.rules` o `js/cloud.js`.

## Dove sta cosa
- `js/catalog.js`: dati da valorant-api.com (gratuita, senza chiave), normalizzati e messi in cache 24h.
- `js/match.js`: abbinamento delle righe di testo libero alle skin (import). Niente AI.
- `js/wishlist.js`: formato della wishlist e operazioni pure (merge, sanitize, backup).
- `js/cloud.js`: Firebase (login Google, sync, amici). Layout di Firestore nel commento in testa.
- `js/app.js`: interfaccia. `firestore.rules`: chi legge e scrive cosa.
- `SETUP.md`: i passi manuali (progetto Firebase, GitHub Pages).

## Dati da non perdere
- Formato wishlist `{ skinId: { p: 0..3, o: bool } }`: uguale in localStorage (`skinlist.wishlist.v1`),
  nei file di backup (`version: 1`) e in Firestore (`wishlists/{uid}.items`). Se cambia: nuova
  versione + migrazione, mai cambiarlo in silenzio.
- Restore e import **uniscono** alla lista (merge), non la sostituiscono: un file sbagliato non deve cancellare niente.
- Al logout la lista locale si svuota (resta nell'account): scelta voluta per i dispositivi condivisi.

## Regole
- Tutto ciò che arriva da fuori (API, file di backup, Firestore, nickname di altri) passa da
  `sanitizeItems` o `esc()` prima di finire nel DOM o nello stato.
- Una modifica alle regole Firestore va con il suo test in `tests/rules/`, sia il caso permesso sia quello negato.
  *Perché:* un helper rotto nelle regole nega tutto, e i test "deve fallire" passano lo stesso.
  Successo davvero durante lo sviluppo (helper `path()` che non costruiva il percorso).
- I prezzi VP sono indicativi per fascia di rarità (l'API non ha prezzi). Exclusive e melee: "varies".

## Mai
- Committare credenziali diverse dalla config web di Firebase (che è pubblica per design).
- Usare repo GitHub di "skin changer" o API del negozio Riot con il login dell'utente.
- Commit o push senza che Matteo lo chieda.
