package it.seeva.app;

import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // "Aggiungi al calendario" nell'app (Fil, 2026-10-31): plugin nostro,
        // va registrato prima di super.onCreate.
        registerPlugin(SeevaCalendarPlugin.class);
        // "Continua con Google" nativo (2026-11-29), vedi SeevaGoogleSignInPlugin.
        registerPlugin(SeevaGoogleSignInPlugin.class);
        // Vibrazione leggera e impronta/volto (2026-11-29), come l'iPhone.
        registerPlugin(SeevaHapticsPlugin.class);
        registerPlugin(SeevaBiometricPlugin.class);
        // Rubrica: ricerca nei contatti con permesso (2026-12-28), stesso nome del plugin iPhone.
        registerPlugin(SeevaContactsPlugin.class);
        super.onCreate(savedInstanceState);
        // Sfondo del WebView = sfondo dell'app (chiaro/scuro come il telefono): niente lampo bianco tra la splash di sistema e la nostra animazione.
        try {
            boolean notte = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            getBridge().getWebView().setBackgroundColor(notte ? 0xFF101411 : 0xFFF5F5F3);
        } catch (Exception e) { /* se non riesce resta lo sfondo di prima */ }
    }
}
