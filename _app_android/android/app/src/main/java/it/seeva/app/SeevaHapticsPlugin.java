package it.seeva.app;

import android.os.Build;
import android.view.HapticFeedbackConstants;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Vibrazione leggera (2026-11-29): il "tic" sui tocchi principali, come
   SeevaHapticsPlugin.swift dell'iPhone. Stessa interfaccia JS:
     SeevaHaptics.impact({ style: 'light'|'medium'|'heavy' })
     SeevaHaptics.notification({ type: 'success'|'warning'|'error' })
     SeevaHaptics.selection()
   Usa performHapticFeedback della WebView: NESSUN permesso (niente VIBRATE)
   e rispetta l'impostazione "vibrazione al tocco" del telefono (se e' spenta
   non vibra, ed e' giusto cosi'). Senza vibrazione / senza WebView risponde
   "UNAVAILABLE" (il JS ignora l'errore).
   Per togliere la funzione: cancellare questo file e la riga registerPlugin
   in MainActivity.java. */
@CapacitorPlugin(name = "SeevaHaptics")
public class SeevaHapticsPlugin extends Plugin {

    private void buzz(final PluginCall call, final int constant) {
        if (getActivity() == null || getBridge() == null || getBridge().getWebView() == null) {
            call.reject("Vibrazione non disponibile", "UNAVAILABLE");
            return;
        }
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    View v = getBridge().getWebView();
                    boolean ok = v.performHapticFeedback(constant);
                    if (ok) {
                        call.resolve();
                    } else {
                        call.reject("Vibrazione non disponibile", "UNAVAILABLE");
                    }
                } catch (Exception e) {
                    call.reject("Vibrazione non disponibile", "UNAVAILABLE");
                }
            }
        });
    }

    @PluginMethod
    public void impact(PluginCall call) {
        String style = call.getString("style", "light");
        int c;
        if ("heavy".equals(style)) {
            c = HapticFeedbackConstants.LONG_PRESS;
        } else if ("medium".equals(style)) {
            c = HapticFeedbackConstants.VIRTUAL_KEY;
        } else {
            c = HapticFeedbackConstants.CLOCK_TICK;
        }
        buzz(call, c);
    }

    @PluginMethod
    public void notification(PluginCall call) {
        String type = call.getString("type", "success");
        int c;
        if ("error".equals(type)) {
            c = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
        } else if ("warning".equals(type)) {
            c = HapticFeedbackConstants.LONG_PRESS;
        } else {
            c = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
        }
        buzz(call, c);
    }

    @PluginMethod
    public void selection(PluginCall call) {
        buzz(call, HapticFeedbackConstants.CLOCK_TICK);
    }
}
