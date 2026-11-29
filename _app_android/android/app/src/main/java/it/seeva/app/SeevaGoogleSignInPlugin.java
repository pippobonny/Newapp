package it.seeva.app;

import android.content.Context;
import android.os.CancellationSignal;
import android.text.TextUtils;

import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/* "Continua con Google" NATIVO nell'app Android (2026-11-29).
   Dentro la WebView Google blocca il login web (errore disallowed_useragent),
   quindi qui si usa il Credential Manager di Android: si apre il riquadro di
   sistema con gli account Google del telefono e Google restituisce un
   "ID token" firmato. Il JS (data.js, signInWithGoogleNative) lo passa a
   Supabase con signInWithIdToken({ provider: 'google' }).

   Serve il "Client ID Web" di Google (lo stesso del provider Google su
   Supabase): arriva al momento della build dalla variabile GitHub
   GOOGLE_WEB_CLIENT_ID (build.gradle -> risorsa seeva_google_web_client_id).
   Se è vuoto, isAvailable risponde false e il tasto resta nascosto. */
@CapacitorPlugin(name = "SeevaGoogleSignIn")
public class SeevaGoogleSignInPlugin extends Plugin {

    private String webClientId() {
        Context ctx = getContext();
        int id = ctx.getResources().getIdentifier("seeva_google_web_client_id", "string", ctx.getPackageName());
        if (id == 0) return "";
        String v = ctx.getString(id);
        return v == null ? "" : v.trim();
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", !TextUtils.isEmpty(webClientId()));
        call.resolve(ret);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = webClientId();
        if (TextUtils.isEmpty(clientId)) {
            call.reject("Accesso con Google non ancora configurato nell'app.", "NOT_CONFIGURED");
            return;
        }
        GetSignInWithGoogleOption.Builder ob = new GetSignInWithGoogleOption.Builder(clientId);
        String nonce = call.getString("nonce");
        if (!TextUtils.isEmpty(nonce)) ob.setNonce(nonce);

        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(ob.build())
            .build();

        CredentialManager cm = CredentialManager.create(getContext());
        cm.getCredentialAsync(
            getActivity(),
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential cred = response.getCredential();
                    if (cred instanceof CustomCredential
                        && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(cred.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(((CustomCredential) cred).getData());
                            JSObject ret = new JSObject();
                            ret.put("idToken", g.getIdToken());
                            ret.put("email", g.getId());
                            ret.put("displayName", g.getDisplayName() == null ? "" : g.getDisplayName());
                            ret.put("givenName", g.getGivenName() == null ? "" : g.getGivenName());
                            ret.put("familyName", g.getFamilyName() == null ? "" : g.getFamilyName());
                            ret.put("photoUrl", g.getProfilePictureUri() == null ? "" : g.getProfilePictureUri().toString());
                            call.resolve(ret);
                        } catch (Exception e) {
                            call.reject("Risposta di Google non valida: " + e.getMessage(), "BAD_RESPONSE");
                        }
                    } else {
                        call.reject("Google ha risposto con un tipo di credenziale inatteso.", "BAD_RESPONSE");
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) {
                        call.reject("Accesso annullato", "CANCELED");
                    } else if (e instanceof NoCredentialException) {
                        call.reject("Nessun account Google sul telefono (o app non autorizzata da Google).", "NO_CREDENTIAL");
                    } else {
                        call.reject(e.getMessage() == null ? "Errore Google" : e.getMessage(), "GOOGLE_ERROR");
                    }
                }
            }
        );
    }

    /* All'uscita dall'account: Google dimentica la scelta automatica. */
    @PluginMethod
    public void signOut(PluginCall call) {
        try {
            androidx.credentials.ClearCredentialStateRequest req = new androidx.credentials.ClearCredentialStateRequest();
            CredentialManager.create(getContext()).clearCredentialStateAsync(
                req,
                new CancellationSignal(),
                ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<Void, androidx.credentials.exceptions.ClearCredentialException>() {
                    @Override public void onResult(Void r) { call.resolve(); }
                    @Override public void onError(androidx.credentials.exceptions.ClearCredentialException e) { call.resolve(); }
                }
            );
        } catch (Exception e) {
            call.resolve();
        }
    }
}
