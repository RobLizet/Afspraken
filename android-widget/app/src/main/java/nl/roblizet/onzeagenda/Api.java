package nl.roblizet.onzeagenda;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Koppelcode + ophalen van de komende items via de Cloudflare-worker. */
final class Api {
    static final String PWA_URL = "https://roblizet.github.io/Afspraken/";
    private static final String WIDGET_URL = "https://onze-agenda-push.zweetzakken.workers.dev/widget?k=";
    private static final Pattern KEY_RE = Pattern.compile("^[A-Za-z0-9_-]{20,64}$");

    static final class NotLinkedException extends Exception {}

    private Api() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("onzeagenda", Context.MODE_PRIVATE);
    }

    static boolean validKey(String k) { return k != null && KEY_RE.matcher(k.trim()).matches(); }

    static String key(Context c) { return prefs(c).getString("key", null); }

    static void setKey(Context c, String k) {
        prefs(c).edit().putString("key", k).remove("cache").remove("cacheAt").apply();
    }

    static String cache(Context c) { return prefs(c).getString("cache", null); }

    static long cacheAt(Context c) { return prefs(c).getLong("cacheAt", 0); }

    /** Haalt JSON op en bewaart het als cache. Draait NIET op de main thread. */
    static String fetch(Context c) throws Exception {
        String k = key(c);
        if (!validKey(k)) throw new NotLinkedException();
        HttpURLConnection con = (HttpURLConnection) new URL(WIDGET_URL + URLEncoder.encode(k, "UTF-8")).openConnection();
        con.setConnectTimeout(10000);
        con.setReadTimeout(15000);
        con.setRequestProperty("Accept", "application/json");
        try {
            int code = con.getResponseCode();
            if (code == 403) throw new NotLinkedException();
            if (code != 200) throw new Exception("HTTP " + code);
            String body = read(con.getInputStream());
            prefs(c).edit().putString("cache", body).putLong("cacheAt", System.currentTimeMillis()).apply();
            return body;
        } finally {
            con.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream is = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
