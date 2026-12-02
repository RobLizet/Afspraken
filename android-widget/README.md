# Onze Agenda — Android homescreen-widget

Kleine native app (Java, geen dependencies) met een homescreen-widget die de komende 30 dagen
toont (afspraken, verjaardagen, herinneringen). Data komt van `GET /widget?k=<code>` op de
worker `onze-agenda-push`; de code wordt in de PWA aangemaakt (Instellingen → Homescreen-widget →
Koppelen) en staat in Firebase onder `agenda/widget/keys`.

Build: `OA_KEYSTORE=… OA_STORE_PASS=… OA_KEY_PASS=… gradle assembleRelease`
→ kopieer `app/build/outputs/apk/release/app-release.apk` naar `/widget/onze-agenda-widget.apk`.
De keystore staat niet in de repo.
