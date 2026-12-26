# Trading Notes – drei Vorschläge zum Ausprobieren

Hallo Lean

Auf deinen Karten sieht man schnell, woran jemand arbeitet. Mich würde beim Lesen noch interessieren, woher die Zahlen kommen. Hier sind drei Schritte, die du einzeln anschauen kannst.

**1. Den Alltag zuverlässiger machen.** Wenn ein Freund zehnmal das falsche Passwort eingibt, können sich die anderen über denselben Anschluss weiter anmelden. Für die Registrierung braucht es einen neuen, privaten Einladungscode, auch beim ersten Konto. Ohne Code startet der Server nicht. Ungültige Blöcke weist er ab, bevor sie eine Seite überschreiben. Bei «privat» steht jetzt dabei, dass der Admin mitlesen und bearbeiten kann.

Für eine Sicherung im laufenden Betrieb kopiert `node backup.js ../sicherung-01` die Datenbank samt letzten Änderungen, Anhängen und Sprüchen in einen neuen Ordner. Alternativ kannst du den Server vor dem Kopieren stoppen.

**2. Zahlen automatisch nachtragen.** Unter «Access key» kannst du einen persönlichen Schlüssel erstellen und widerrufen. Du siehst ihn einmal, der Server speichert nur den Prüfwert. Damit kann dein Bot deine Ideen und Seiten lesen und bearbeiten, auch private. Er braucht kein Passwort und bekommt keine Adminrechte.

**3. Ergebnisse einordnen.** Auf jeder Karte ist Platz für Idee, Rückrechnung, Papierhandel oder echtes Geld, dazu Zeitraum, Anzahl Trades und Kosten. Der Vergleich mit Halten gilt für dieselbe Anlage im selben Zeitraum. Bei 8 % statt 5 % trägst du +3 Prozentpunkte ein. Alte Angaben bleiben erhalten. Unbekanntes darf leer bleiben.

[Vorher](bilder/vorher.png) · [Nachher](bilder/nachher.png) · Beide Bilder zeigen erfundene Daten.

**Wenn du es testen möchtest**, sichere zuerst deine Daten. Im Repository fehlt `public/`. Bitte checke deine eigenen Dateien `index.html`, `app.js` und `style.css` dort ein. Prüfe dann im Projektordner mit `git apply --check oberflaeche.patch`, ob die Änderungen passen. Mit `git apply oberflaeche.patch` übernimmst du sie einmal. Ersetze den früher veröffentlichten Code und setze `INVITE_CODE` privat wie in der [Anleitung](README.md) beschrieben.

Ergebnis: a7966c3 und `oberflaeche.patch`\
Nachweis: 8 Tests mit `node --test` bestanden, beide Ansichten lokal im Browser geprüft\
Offen: 3 Schritte bei dir – eigene Oberfläche einchecken, Patch anwenden, neuen Einladungscode setzen
