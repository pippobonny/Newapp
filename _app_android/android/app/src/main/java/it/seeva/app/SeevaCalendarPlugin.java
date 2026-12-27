package it.seeva.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.TimeZone;

/* "Aggiungi al calendario" nell'app Android (Fil, 2026-10-31: "da seeva
   app apk non potevo aggiungere al calendario"). Nella WebView il download
   del file .ics non fa niente, quindi si apre direttamente la schermata
   "nuovo evento" dell'app calendario del telefono (Google Calendar,
   Samsung Calendar...), già compilata: la persona tocca solo "Salva".
   Non servono permessi: è il calendario a salvare, non seeva.

   Sincronizzazione (2026-12-27, ramo "calendario", NON ancora pubblicata):
   con il permesso del calendario (chiesto solo quando la persona accende
   "Sincronizza calendario" in Profilo) seeva elenca i calendari scrivibili
   (Google, Samsung, Outlook...: sono tutti nello stesso archivio di Android),
   crea/aggiorna/toglie SOLO gli eventi che ha creato lei (li riconosce per
   l'id che salva il JS). Non legge mai gli altri eventi del calendario. */
@CapacitorPlugin(
    name = "SeevaCalendar",
    permissions = {
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR })
    }
)
public class SeevaCalendarPlugin extends Plugin {

    @PluginMethod
    public void addEvent(PluginCall call) {
        Long begin = call.getLong("begin");
        Long end = call.getLong("end");
        if (begin == null || end == null) {
            call.reject("Data mancante");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, call.getBoolean("allDay", false).booleanValue())
            .putExtra(CalendarContract.Events.TITLE, call.getString("title", ""))
            .putExtra(CalendarContract.Events.DESCRIPTION, call.getString("description", ""))
            .putExtra(CalendarContract.Events.EVENT_LOCATION, call.getString("location", ""));
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Nessuna app calendario sul telefono");
        }
    }

    private boolean hasAccess() {
        return getPermissionState("calendar") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void calendarAccess(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", hasAccess());
        call.resolve(r);
    }

    @PluginMethod
    public void requestCalendarAccess(PluginCall call) {
        if (hasAccess()) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
            return;
        }
        requestPermissionForAlias("calendar", call, "calendarAccessCallback");
    }

    @PermissionCallback
    private void calendarAccessCallback(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", hasAccess());
        call.resolve(r);
    }

    /* Calendari su cui si puo' scrivere (non quelli solo in lettura, es. festivita'). */
    @PluginMethod
    public void listCalendars(PluginCall call) {
        if (!hasAccess()) { call.reject("Permesso calendario mancante"); return; }
        String[] proj = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.IS_PRIMARY
        };
        String sel = CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL + " >= ?";
        String[] args = { String.valueOf(CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) };
        JSArray list = new JSArray();
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, proj, sel, args,
                CalendarContract.Calendars.ACCOUNT_NAME + " ASC, " + CalendarContract.Calendars.CALENDAR_DISPLAY_NAME + " ASC");
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", c.getString(1));
                o.put("account", c.getString(2));
                o.put("color", String.format("#%06X", 0xFFFFFF & c.getInt(3)));
                o.put("primary", c.getInt(4) == 1);
                list.put(o);
            }
        } catch (Exception e) {
            call.reject("Non riesco a leggere i calendari");
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject r = new JSObject();
        r.put("calendars", list);
        call.resolve(r);
    }

    private boolean eventExists(long id) {
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id),
                new String[] { CalendarContract.Events._ID },
                CalendarContract.Events.DELETED + " = 0", null, null);
            return c != null && c.moveToFirst();
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.close();
        }
    }

    /* Crea (senza "id") o aggiorna (con "id") un evento di seeva. Se l'evento
       con quell'id non c'e' piu' (la persona l'ha tolto a mano dal calendario)
       risponde {missing:true} e NON lo ricrea: sta al JS rispettare la scelta. */
    @PluginMethod
    public void saveEvent(PluginCall call) {
        if (!hasAccess()) { call.reject("Permesso calendario mancante"); return; }
        Long begin = call.getLong("begin");
        Long end = call.getLong("end");
        String calId = call.getString("calendarId");
        if (begin == null || end == null || calId == null) { call.reject("Dati mancanti"); return; }
        boolean allDay = call.getBoolean("allDay", false).booleanValue();
        boolean tentative = call.getBoolean("tentative", false).booleanValue();
        ContentValues v = new ContentValues();
        v.put(CalendarContract.Events.TITLE, call.getString("title", ""));
        v.put(CalendarContract.Events.DESCRIPTION, call.getString("description", ""));
        v.put(CalendarContract.Events.EVENT_LOCATION, call.getString("location", ""));
        v.put(CalendarContract.Events.DTSTART, begin.longValue());
        v.put(CalendarContract.Events.DTEND, end.longValue());
        v.put(CalendarContract.Events.ALL_DAY, allDay ? 1 : 0);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, allDay ? "UTC" : TimeZone.getDefault().getID());
        v.put(CalendarContract.Events.STATUS, tentative ? CalendarContract.Events.STATUS_TENTATIVE : CalendarContract.Events.STATUS_CONFIRMED);
        v.put(CalendarContract.Events.AVAILABILITY, tentative ? CalendarContract.Events.AVAILABILITY_FREE : CalendarContract.Events.AVAILABILITY_BUSY);
        ContentResolver cr = getContext().getContentResolver();
        try {
            String existing = call.getString("id");
            JSObject r = new JSObject();
            if (existing != null && !existing.isEmpty()) {
                long id = Long.parseLong(existing);
                if (!eventExists(id)) { r.put("missing", true); call.resolve(r); return; }
                cr.update(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), v, null, null);
                r.put("id", existing);
            } else {
                v.put(CalendarContract.Events.CALENDAR_ID, Long.parseLong(calId));
                Uri uri = cr.insert(CalendarContract.Events.CONTENT_URI, v);
                if (uri == null) { call.reject("Il calendario non ha salvato l'evento"); return; }
                r.put("id", String.valueOf(ContentUris.parseId(uri)));
            }
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Non riesco a salvare nel calendario");
        }
    }

    @PluginMethod
    public void deleteEvent(PluginCall call) {
        if (!hasAccess()) { call.reject("Permesso calendario mancante"); return; }
        String existing = call.getString("id");
        if (existing == null || existing.isEmpty()) { call.resolve(); return; }
        try {
            getContext().getContentResolver().delete(
                ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, Long.parseLong(existing)), null, null);
            call.resolve();
        } catch (Exception e) {
            call.reject("Non riesco a togliere l'evento dal calendario");
        }
    }
}
