package nl.roblizet.onzeagenda;

import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.activity_main);

        findViewById(R.id.btn_pin).setOnClickListener(v -> pinWidget());
        findViewById(R.id.btn_open).setOnClickListener(v -> openPwa());
        findViewById(R.id.btn_paste).setOnClickListener(v -> pasteKey());
        handleLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLink(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        render();
    }

    private void handleLink(Intent intent) {
        Uri u = intent == null ? null : intent.getData();
        if (u == null || !"onzeagenda".equals(u.getScheme())) return;
        String k = u.getQueryParameter("k");
        if (Api.validKey(k)) link(k.trim());
        else Toast.makeText(this, "Ongeldige koppelcode", Toast.LENGTH_LONG).show();
    }

    private void link(String k) {
        Api.setKey(this, k);
        AgendaWidget.refreshAll(this, true);
        Toast.makeText(this, "Gekoppeld ✓", Toast.LENGTH_SHORT).show();
        render();
        if (AgendaWidget.widgetCount(this) == 0) pinWidget();
    }

    private void render() {
        boolean linked = Api.validKey(Api.key(this));
        int n = AgendaWidget.widgetCount(this);
        TextView status = findViewById(R.id.status);
        TextView help = findViewById(R.id.help);
        Button paste = findViewById(R.id.btn_paste);
        if (!linked) {
            status.setText("🔗 Nog niet gekoppeld");
            help.setText("Open Onze Agenda → Instellingen → Homescreen-widget en tik op ‘Koppelen’. "
                    + "Je komt dan vanzelf hier terug.");
            paste.setText("Koppelcode plakken");
        } else if (n == 0) {
            status.setText("✅ Gekoppeld");
            help.setText("Zet de widget op je homescreen met de knop hieronder, of houd je homescreen ingedrukt → Widgets → Onze Agenda.");
            paste.setText("Opnieuw koppelen (code plakken)");
        } else {
            status.setText("✅ Gekoppeld · widget actief");
            help.setText("De widget ververst elk half uur, of tik op ⟳ in de widget. Tik op een afspraak of + om de app te openen.");
            paste.setText("Opnieuw koppelen (code plakken)");
        }
    }

    private void pinWidget() {
        AppWidgetManager mgr = getSystemService(AppWidgetManager.class);
        if (mgr != null && mgr.isRequestPinAppWidgetSupported()) {
            PendingIntent cb = PendingIntent.getActivity(this, 1,
                    new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            mgr.requestPinAppWidget(new ComponentName(this, AgendaWidget.class), null, cb);
        } else {
            Toast.makeText(this, "Houd je homescreen ingedrukt → Widgets → Onze Agenda", Toast.LENGTH_LONG).show();
        }
    }

    private void openPwa() {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Api.PWA_URL)));
    }

    private void pasteKey() {
        ClipboardManager cm = getSystemService(ClipboardManager.class);
        ClipData clip = cm == null ? null : cm.getPrimaryClip();
        String k = clip != null && clip.getItemCount() > 0 && clip.getItemAt(0).getText() != null
                ? clip.getItemAt(0).getText().toString().trim() : "";
        if (k.startsWith("onzeagenda://")) k = Uri.parse(k).getQueryParameter("k");
        if (Api.validKey(k)) link(k.trim());
        else Toast.makeText(this, "Geen geldige koppelcode op het klembord", Toast.LENGTH_LONG).show();
    }
}
