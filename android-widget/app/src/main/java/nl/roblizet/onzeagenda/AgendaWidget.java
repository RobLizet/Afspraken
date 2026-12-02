package nl.roblizet.onzeagenda;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class AgendaWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "nl.roblizet.onzeagenda.REFRESH";
    static final Locale NL = new Locale("nl", "NL");

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, build(ctx, id));
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) refreshAll(ctx, true);
    }

    /** Alle widgets opnieuw opbouwen en data laten herladen. */
    static void refreshAll(Context ctx, boolean showBusy) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, AgendaWidget.class));
        if (ids.length == 0) return;
        for (int id : ids) {
            RemoteViews rv = build(ctx, id);
            if (showBusy) rv.setTextViewText(R.id.updated, "Bijwerken…");
            mgr.updateAppWidget(id, rv);
        }
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    static int widgetCount(Context ctx) {
        return AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, AgendaWidget.class)).length;
    }

    static PendingIntent openPwa(Context ctx, int req, boolean mutable) {
        // Expliciete intent naar eigen tussenscherm (impliciet + MUTABLE crasht op Android 14)
        Intent i = new Intent(ctx, OpenActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                | (mutable && Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : PendingIntent.FLAG_IMMUTABLE);
        return PendingIntent.getActivity(ctx, req, i, flags);
    }

    static RemoteViews build(Context ctx, int id) {
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget);

        String date = new SimpleDateFormat("EEEE d MMMM", NL).format(new Date());
        rv.setTextViewText(R.id.date, Character.toUpperCase(date.charAt(0)) + date.substring(1));

        // Lijst via RemoteViewsService (unieke data-URI per widget)
        Intent svc = new Intent(ctx, AgendaWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.setData(Uri.parse("onzeagenda://widget/" + id));
        rv.setRemoteAdapter(R.id.list, svc);
        rv.setEmptyView(R.id.list, R.id.empty);
        rv.setPendingIntentTemplate(R.id.list, openPwa(ctx, 10, true));

        // Knoppen
        rv.setOnClickPendingIntent(R.id.header_click, openPwa(ctx, 11, false));
        rv.setOnClickPendingIntent(R.id.btn_add, openPwa(ctx, 12, false));
        Intent refresh = new Intent(ctx, AgendaWidget.class).setAction(ACTION_REFRESH);
        rv.setOnClickPendingIntent(R.id.btn_refresh,
                PendingIntent.getBroadcast(ctx, 13, refresh, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        if (Api.validKey(Api.key(ctx))) {
            rv.setTextViewText(R.id.empty, ctx.getString(R.string.empty_none));
            rv.setOnClickPendingIntent(R.id.empty, openPwa(ctx, 14, false));
        } else {
            rv.setTextViewText(R.id.empty, ctx.getString(R.string.empty_unlinked));
            Intent main = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            rv.setOnClickPendingIntent(R.id.empty,
                    PendingIntent.getActivity(ctx, 15, main, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return rv;
    }
}
