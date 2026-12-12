# Setup: le cose da fare a mano

Finché `js/firebase-config.js` resta `null` l'app funziona in **modalità locale**: catalogo, filtri,
wishlist, import, backup. Login e amici compaiono solo dopo i passi 1-5.

## 1. Crea il progetto Firebase
1. <https://console.firebase.google.com> → **Add project** (Aggiungi progetto). Nome a scelta, es. `skinlist`.
2. Google Analytics: non serve, disattivalo.
3. Il piano resta **Spark** (gratuito, senza carta). Le soglie gratuite non le ho verificate: dai
   un'occhiata alla pagina "Usage and billing" del progetto.

## 2. Attiva il login con Google
**Build → Authentication → Get started → Sign-in method → Google → Enable**, scegli l'email di
supporto, salva.

## 3. Registra l'app web e copia la configurazione
**Project settings** (ingranaggio) → **Your apps** → icona `</>` → nome `skinlist-web`
(Firebase Hosting **non** serve: pubblichiamo su GitHub Pages). Copia l'oggetto `firebaseConfig`
che ti mostra e incollalo in `js/firebase-config.js` al posto di `null`:

```js
export const firebaseConfig = {
  apiKey: "...",
  authDomain: "....firebaseapp.com",
  projectId: "...",
  appId: "...",
};
```

Questi valori non sono segreti: possono stare nel repo pubblico. I dati li proteggono le regole
del passo 4.

## 4. Crea Firestore e pubblica le regole
1. **Build → Firestore Database → Create database**, in **production mode**, regione europea
   (es. `eur3`). La regione poi non si può cambiare.
2. Pubblica le regole del repo, **dalla cartella del progetto**:
   ```powershell
   npx firebase login
   ```
   ```powershell
   npx firebase deploy --only firestore:rules --project ID-DEL-TUO-PROGETTO
   ```
   (In alternativa: incolla il contenuto di `firestore.rules` nella scheda **Rules** della console e
   premi Publish.) Senza questo passo, con le regole di default, nessuno riesce a salvare niente.

## 5. Pubblica su GitHub Pages
1. Crea un repo su GitHub e fai push di questa cartella (commit e push li facciamo insieme).
2. Repo → **Settings → Pages** → Source **Deploy from a branch**, branch `main`, cartella `/ (root)`.
3. L'indirizzo sarà `https://TUO-UTENTE.github.io/NOME-REPO/`.
4. In Firebase: **Authentication → Settings → Authorized domains → Add domain** →
   `TUO-UTENTE.github.io`. Senza questo il login da GitHub Pages viene rifiutato.

## Sviluppo in locale (non serve il progetto vero)
- `npm install` una volta (serve Java per gli emulatori: c'è già, JDK 21).
- `npm run serve` → <http://127.0.0.1:5173> in modalità locale.
- `npm run emulators` in un altro terminale, poi <http://127.0.0.1:5173/?emulator>: login finto
  (chiede un nome utente) e database finto. Per provare due utenti insieme apri il secondo su
  <http://localhost:5173/?emulator>: è un'altra origine, quindi un'altra sessione.
