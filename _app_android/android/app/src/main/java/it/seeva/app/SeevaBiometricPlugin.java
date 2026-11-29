package it.seeva.app;

import android.os.Build;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Impronta / volto per riaprire l'app (2026-11-29), come
   SeevaBiometricPlugin.swift dell'iPhone. La impostazione nel Profilo e'
   SPENTA di base (la decide ios-nativo.js; qui c'e' solo il pezzo nativo).
   Si accetta biometria "debole" (impronta o volto) OPPURE il codice/sequenza
   del telefono, cosi' nessuno resta chiuso fuori (come .deviceOwnerAuthentication).
   Stessa interfaccia JS:
     SeevaBiometric.isAvailable() -> { available, type: 'biometric'|'passcode'|'none' }
     SeevaBiometric.authenticate({ reason, cancelTitle }) -> { success: true } oppure errore
       (code "UNAVAILABLE" se il telefono non ha blocco schermo/biometria, "FAILED" se annullato o sbagliato)
   Permessi: nessuno da aggiungere a mano (USE_BIOMETRIC lo dichiara da sola
   la libreria androidx.biometric, e' un permesso "normale", senza richiesta all'utente).
   Dipendenza: androidx.biometric:biometric (build.gradle).
   Per togliere la funzione: cancellare questo file, la riga registerPlugin in
   MainActivity.java e la dipendenza in build.gradle. */
@CapacitorPlugin(name = "SeevaBiometric")
public class SeevaBiometricPlugin extends Plugin {

    private static final int WEAK_OR_CREDENTIAL =
        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    private BiometricPrompt prompt;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            BiometricManager bm = BiometricManager.from(getContext());
            boolean ok = bm.canAuthenticate(WEAK_OR_CREDENTIAL) == BiometricManager.BIOMETRIC_SUCCESS;
            String type = "none";
            if (ok) {
                boolean bio = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS;
                type = bio ? "biometric" : "passcode";
            }
            ret.put("available", ok);
            ret.put("type", type);
        } catch (Exception e) {
            ret.put("available", false);
            ret.put("type", "none");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(final PluginCall call) {
        final String reason = call.getString("reason", "Sblocca seeva");
        if (!(getActivity() instanceof FragmentActivity)) {
            call.reject("Sblocco non disponibile su questo telefono", "UNAVAILABLE");
            return;
        }
        final FragmentActivity activity = (FragmentActivity) getActivity();
        try {
            if (BiometricManager.from(getContext()).canAuthenticate(WEAK_OR_CREDENTIAL) != BiometricManager.BIOMETRIC_SUCCESS) {
                call.reject("Sblocco non disponibile su questo telefono", "UNAVAILABLE");
                return;
            }
        } catch (Exception e) {
            call.reject("Sblocco non disponibile su questo telefono", "UNAVAILABLE");
            return;
        }
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    BiometricPrompt.AuthenticationCallback cb = new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            JSObject ok = new JSObject();
                            ok.put("success", true);
                            call.resolve(ok);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            boolean unavailable = errorCode == BiometricPrompt.ERROR_HW_NOT_PRESENT
                                || errorCode == BiometricPrompt.ERROR_HW_UNAVAILABLE
                                || errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS
                                || errorCode == BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL
                                || errorCode == BiometricPrompt.ERROR_SECURITY_UPDATE_REQUIRED
                                || errorCode == BiometricPrompt.ERROR_UNABLE_TO_PROCESS;
                            call.reject(String.valueOf(errString), unavailable ? "UNAVAILABLE" : "FAILED");
                        }
                        // onAuthenticationFailed (dito non riconosciuto): il prompt resta aperto e fa riprovare
                    };
                    prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), cb);
                    BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle("seeva")
                        .setSubtitle(reason)
                        .setAllowedAuthenticators(WEAK_OR_CREDENTIAL)
                        .build();
                    prompt.authenticate(info);
                } catch (Exception e) {
                    call.reject("Sblocco non riuscito", "FAILED");
                }
            }
        });
    }
}
