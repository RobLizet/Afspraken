package nl.roblizet.onzeagenda;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.util.TypedValue;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;

public class AgendaWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(),
                intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID));
    }

    static final class Row {
        final String day;        // != null → dagkop
        final JSONObject item;
        final boolean past;
        Row(String day, JSONObject item, boolean past) { this.day = day; this.item = item; this.past = past; }
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context ctx;
        private final int widgetId;
        private final List<Row> rows = new ArrayList<>();

        Factory(Context ctx, int widgetId) { this.ctx = ctx; this.widgetId = widgetId; }

        @Override public void onCreate() {}
        @Override public void onDestroy() { rows.clear(); }
        @Override public int getCount() { return rows.size(); }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int pos) { return pos; }
        @Override public boolean hasStableIds() { return false; }

        @Override
        public void onDataSetChanged() {
            String body = null, footer;
            boolean unlinked = false;
            try {
                body = Api.fetch(ctx);
                footer = "Bijgewerkt " + hm(System.currentTimeMillis());
            } catch (Api.NotLinkedException e) {
                unlinked = true;
                footer = "";
            } catch (Exception e) {
                body = Api.cache(ctx);
                long at = Api.cacheAt(ctx);
                footer = at > 0 ? "Offline · laatst " + hm(at) : "Offline";
            }
            rows.clear();
            if (body != null && !unlinked) parse(body);

            RemoteViews part = new RemoteViews(ctx.getPackageName(), R.layout.widget);
            part.setTextViewText(R.id.updated, footer);
            if (unlinked) part.setTextViewText(R.id.empty, ctx.getString(R.string.empty_unlinked));
            AppWidgetManager.getInstance(ctx).partiallyUpdateAppWidget(widgetId, part);
        }

        private static String hm(long t) {
            return new SimpleDateFormat("HH:mm", AgendaWidget.NL).format(new Date(t));
        }

        private void parse(String body) {
            try {
                JSONObject o = new JSONObject(body);
                String today = o.optString("today");
                String nowHm = o.optString("now", "00:00");
                String tomorrow = addDay(today);
                JSONArray items = o.optJSONArray("items");
                if (items == null) return;
                String lastDay = null;
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    String d = it.optString("date");
                    if (!d.equals(lastDay)) {
                        rows.add(new Row(dayLabel(d, today, tomorrow), null, false));
                        lastDay = d;
                    }
                    String t = it.optString("time");
                    boolean past = d.equals(today) && !t.isEmpty() && t.compareTo(nowHm) < 0;
                    rows.add(new Row(null, it, past));
                }
            } catch (Exception ignored) {
                rows.clear();
            }
        }

        private static String addDay(String ymd) {
            try {
                SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", AgendaWidget.NL);
                Calendar c = Calendar.getInstance();
                c.setTime(f.parse(ymd));
                c.add(Calendar.DAY_OF_MONTH, 1);
                return f.format(c.getTime());
            } catch (Exception e) { return ""; }
        }

        private static String dayLabel(String d, String today, String tomorrow) {
            if (d.equals(today)) return "Vandaag";
            if (d.equals(tomorrow)) return "Morgen";
            try {
                Date dt = new SimpleDateFormat("yyyy-MM-dd", AgendaWidget.NL).parse(d);
                return new SimpleDateFormat("EEEE d MMM", AgendaWidget.NL).format(dt).replace(".", "");
            } catch (Exception e) { return d; }
        }

        @Override
        public RemoteViews getViewAt(int pos) {
            if (pos < 0 || pos >= rows.size()) return null;
            Row r = rows.get(pos);
            if (r.day != null) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_day);
                v.setTextViewText(R.id.day, r.day);
                return v;
            }
            JSONObject it = r.item;
            String type = it.optString("type");
            String who = it.optString("who", "samen");
            String time = it.optString("time");
            String sub = it.optString("sub");

            int color;
            String timeTxt, whoTxt;
            switch (who) {
                case "rob": whoTxt = "Rob"; color = R.color.c_rob; break;
                case "lizet": whoTxt = "Lizet"; color = R.color.c_lizet; break;
                default: whoTxt = "Samen"; color = R.color.c_samen;
            }
            if ("birthday".equals(type)) {
                color = R.color.c_bday; whoTxt = "Verjaardag"; timeTxt = "🎂";
            } else if ("memory".equals(type)) {
                color = R.color.c_memo; timeTxt = time.isEmpty() ? "📝" : time;
            } else {
                timeTxt = time.isEmpty() ? "Hele dag" : time;
            }

            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_item);
            v.setInt(R.id.bar, "setColorFilter", ctx.getColor(color));
            v.setTextViewText(R.id.time, timeTxt);
            v.setTextViewTextSize(R.id.time, TypedValue.COMPLEX_UNIT_SP, "Hele dag".equals(timeTxt) ? 10f : 13f);
            v.setTextViewText(R.id.title, it.optString("title"));
            v.setTextViewText(R.id.sub, sub.isEmpty() ? whoTxt : whoTxt + " · " + sub);
            if (r.past) {   // al geweest vandaag → gedimd
                int muted = ctx.getColor(R.color.w_sub);
                v.setTextColor(R.id.title, muted);
                v.setTextColor(R.id.time, muted);
            }
            v.setOnClickFillInIntent(R.id.row, new Intent());
            return v;
        }
    }
}
