package it.seeva.app;

import android.Manifest;
import android.database.Cursor;
import android.provider.ContactsContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/* Rubrica (2026-12-28, ramo "barra-unica", NON ancora pubblicata, NON compilata in locale):
   la persona scrive un nome nella barra di "Chi inviti" e seeva lo cerca tra i contatti del
   telefono. Il permesso READ_CONTACTS si chiede solo quando la persona tocca "Cerca anche nella
   rubrica". La ricerca avviene sul telefono: i contatti non vengono salvati ne' inviati
   (al massimo il codice cifrato delle email dei contatti mostrati, col consenso gia' esistente).
   Stessi nomi di plugin e metodi dell'iPhone (SeevaContactsPlugin.swift):
   access() -> { granted, status }, requestAccess() -> { granted, status },
   search({query}) -> { contacts: [{ name, phones: [], emails: [] }] } (max 12). */
@CapacitorPlugin(
    name = "SeevaContacts",
    permissions = {
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS })
    }
)
public class SeevaContactsPlugin extends Plugin {

    private boolean hasAccess() {
        return getPermissionState("contacts") == PermissionState.GRANTED;
    }

    private JSObject status() {
        JSObject r = new JSObject();
        boolean ok = hasAccess();
        r.put("granted", ok);
        r.put("status", ok ? "granted" : (getPermissionState("contacts") == PermissionState.DENIED ? "denied" : "notDetermined"));
        return r;
    }

    @PluginMethod
    public void access(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasAccess()) {
            call.resolve(status());
            return;
        }
        requestPermissionForAlias("contacts", call, "contactsAccessCallback");
    }

    @PermissionCallback
    private void contactsAccessCallback(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void search(PluginCall call) {
        String q = call.getString("query", "");
        q = q == null ? "" : q.trim();
        if (q.length() < 2) {
            JSObject empty = new JSObject();
            empty.put("contacts", new JSArray());
            call.resolve(empty);
            return;
        }
        if (!hasAccess()) {
            call.reject("Permesso rubrica mancante");
            return;
        }
        JSArray list = new JSArray();
        Cursor c = null;
        try {
            String like = "%" + q.replace("%", "").replace("_", "") + "%";
            c = getContext().getContentResolver().query(
                ContactsContract.Contacts.CONTENT_URI,
                new String[] { ContactsContract.Contacts._ID, ContactsContract.Contacts.DISPLAY_NAME_PRIMARY },
                ContactsContract.Contacts.DISPLAY_NAME_PRIMARY + " LIKE ?",
                new String[] { like },
                ContactsContract.Contacts.DISPLAY_NAME_PRIMARY + " ASC"
            );
            while (c != null && list.length() < 12 && c.moveToNext()) {
                String id = String.valueOf(c.getLong(0));
                JSObject o = new JSObject();
                o.put("name", c.getString(1));
                o.put("phones", column(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.CONTACT_ID, id));
                o.put("emails", column(ContactsContract.CommonDataKinds.Email.CONTENT_URI,
                    ContactsContract.CommonDataKinds.Email.ADDRESS, ContactsContract.CommonDataKinds.Email.CONTACT_ID, id));
                list.put(o);
            }
        } catch (Exception e) {
            call.reject("Non riesco a leggere la rubrica");
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject r = new JSObject();
        r.put("contacts", list);
        call.resolve(r);
    }

    /* Tutta la rubrica (solo contatti con almeno un numero), per "Trova i tuoi amici dalla rubrica".
       all() -> { contacts: [{ name, phones: [] }] }. Serve il permesso; i dati restano sul telefono:
       la pagina manda al server solo i numeri, per cercare chi ha seeva, e non li salva. */
    @PluginMethod
    public void all(PluginCall call) {
        if (!hasAccess()) {
            call.reject("Permesso rubrica mancante");
            return;
        }
        JSArray list = new JSArray();
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] {
                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null, null, ContactsContract.CommonDataKinds.Phone.CONTACT_ID + " ASC"
            );
            long last = -1;
            JSObject cur = null;
            JSArray phones = null;
            int n = 0;
            while (c != null && c.moveToNext() && n < 8000) {
                long id = c.getLong(0);
                if (id != last) {
                    if (cur != null) list.put(cur);
                    cur = new JSObject();
                    cur.put("name", c.getString(1));
                    phones = new JSArray();
                    cur.put("phones", phones);
                    last = id;
                }
                String num = c.getString(2);
                if (num != null && !num.isEmpty() && phones != null) phones.put(num);
                n++;
            }
            if (cur != null) list.put(cur);
        } catch (Exception e) {
            call.reject("Non riesco a leggere la rubrica");
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject r = new JSObject();
        r.put("contacts", list);
        call.resolve(r);
    }

    private JSArray column(android.net.Uri uri, String col, String idCol, String contactId) {
        JSArray out = new JSArray();
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(uri, new String[] { col }, idCol + " = ?", new String[] { contactId }, null);
            while (c != null && c.moveToNext()) {
                String v = c.getString(0);
                if (v != null && !v.isEmpty()) out.put(v);
            }
        } catch (Exception e) {
            // si lascia vuoto
        } finally {
            if (c != null) c.close();
        }
        return out;
    }
}
