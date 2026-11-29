# Dove si cambia la versione di seeva

- **Versione (quella che vede la gente, es. 1.0.2)**: si cambia SOLO nel file `VERSION` nella radice
  (una riga, es. `1.0.1`). La leggono entrambi i workflow:
  - Android: `_app_android/android/app/build.gradle` -> versionName = "VERSION (numero run)".
  - iPhone: `.github/workflows/ios-testflight.yml` passa `MARKETING_VERSION` a xcodebuild
    (vale anche per il widget).
- **Numero di build (iPhone) / versionCode (Android)**: NON si tocca. E' il numero della run GitHub
  (`github.run_number`), cresce da solo a ogni build, come vogliono gli store.
- Nuova versione per Apple: prima di caricare, la versione in App Store Connect deve essere aperta/nuova
  (una versione gia' approvata e chiusa non accetta altre build: cambiare VERSION).
- Il valore `MARKETING_VERSION = 1.0.1` dentro `project.pbxproj` resta solo per le build locali in Xcode:
  in GitHub viene sovrascritto da VERSION.
