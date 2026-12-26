# Trading Notes – drei Vorschläge zum Ausprobieren

Hallo Lean

Mich interessiert bei einer guten Zahl immer, wie sie zustande kam. Die [Karten vorher](bilder/vorher.png) und [nachher](bilder/nachher.png) zeigen dieselben erfundenen Ideen. Du entscheidest, welche Änderungen dir helfen.

**1. Sicher speichern.** Alte, unbekannte Blöcke bleiben beim Speichern erhalten und erscheinen schreibgeschützt. Neue fehlerhafte Blöcke weist der Server ab. Bei «privat» steht jetzt, dass der Admin mitlesen und bearbeiten kann.

Zehn falsche Passwörter sperren kein einzelnes Konto mehr. Nach 15 schnellen Fehlversuchen am selben Anschluss müssen auch Freunde hinter dem Proxy kurz warten. Alle zehn Sekunden wird ein Versuch frei. Für Registrierungen gilt ein eigenes Limit.

**2. Zahlen automatisch nachtragen.** Unter «Access key» kannst du einen persönlichen Schlüssel erstellen und widerrufen. Du siehst ihn einmal. Der Server speichert nur den Prüfwert. Dein Bot darf deine eigenen Ideen und Seiten lesen und bearbeiten, auch private. Er braucht kein Passwort und erhält keine Adminrechte.

**3. Ergebnisse einordnen.** Ergänze auf Wunsch Idee, Rückrechnung (Backtest), Papierhandel (Paper Trading) oder echtes Geld, dazu Zeitraum, Anzahl Trades und Kosten. Bei 8 % Rendite gegenüber 5 % durch blosses Halten derselben Anlage im selben Zeitraum trägst du +3 Prozentpunkte ein. Unbekanntes bleibt leer.

## Lokal testen und zurückwechseln

1. Stoppe den Server und sichere `data/`. Später geht das auch im Betrieb, siehe [Anleitung](README.md). Checke deine eigenen Dateien `index.html`, `app.js` und `style.css` unter `public/` ein. Sie fehlen im Repository.
2. Lege Jorgas `Trading-Notes.bundle` neben den Projektordner. Erstelle mit `git switch -c notes-test` einen Testzweig. Hole die Serveränderungen mit `git pull --no-rebase --no-edit ../Trading-Notes.bundle HEAD`. Prüfe die Oberfläche mit `git apply --check oberflaeche.patch` und übernimm sie mit `git apply oberflaeche.patch`.
3. Ersetze den veröffentlichten Einladungscode. Setze den neuen `INVITE_CODE` privat in `.env`. Ohne ihn startet der Server nicht. Nur neue Registrierungen brauchen ihn. Konten und laufende Sitzungen bleiben gültig. Baue den Container mit `docker compose up -d --build` neu.
4. Für den Rückweg auf dem unveränderten Teststand nutze `git apply -R oberflaeche.patch` und `git restore --source=08d64ca -- server.js`. Baue den Container erneut. Der alte Server ignoriert die Zusatzfelder. Der neue Einladungscode bleibt aktiv.

Ergebnis: `Trading-Notes.bundle` mit Serverstand 19a6928 und `oberflaeche.patch`\
Nachweis: 11 Tests bestanden, 5 von 5 Blöcken nach automatischem Speichern bytegleich\
Offen: 1 Prüfung – Sicherung mit Node 22, lokal mit Node 26 getestet
