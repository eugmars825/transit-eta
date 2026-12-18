package hk.leung.transiteta;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

public class TransitEtaWidgetProvider extends AppWidgetProvider {
    public static final String PREFS_NAME = "transit_eta_widget_prefs";
    public static final String KEY_SNAPSHOT = "snapshot_json";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        ComponentName cn = new ComponentName(context, TransitEtaWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        for (int id : ids) {
            updateSingleWidget(context, mgr, id);
        }
    }

    private static void updateSingleWidget(Context context, AppWidgetManager mgr, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_SNAPSHOT, "");

        String lang = "en";
        String theme = "light";
        StringBuilder body = new StringBuilder();
        try {
            if (!raw.isEmpty()) {
                JSONObject obj = new JSONObject(raw);
                lang = obj.optString("lang", "en");
                theme = obj.optString("theme", "light");
                JSONArray stops = obj.optJSONArray("pinnedStops");
                if (stops != null && stops.length() > 0) {
                    int count = Math.min(3, stops.length());
                    for (int i = 0; i < count; i++) {
                        JSONObject s = stops.getJSONObject(i);
                        String lbl = "tc".equals(lang)
                            ? s.optString("label_tc", s.optString("label_en", ""))
                            : s.optString("label_en", "");
                        if (i > 0) body.append("\n");
                        body.append("• ").append(lbl);
                    }
                }
            }
        } catch (Exception ignored) {
        }

        boolean dark = "dark".equals(theme);
        String title = "tc".equals(lang) ? "釘選車站班次" : "Pinned Departures";
        if (body.length() == 0) {
            body.append("tc".equals(lang) ? "在交通頁面釘選車站以顯示班次。" : "Pin any stop in Transit ETA HK.");
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.transit_widget);
        views.setInt(R.id.widget_root, "setBackgroundColor", Color.parseColor(dark ? "#1E1A18" : "#FBF7F0"));
        views.setTextColor(R.id.widget_title, Color.parseColor(dark ? "#F27D70" : "#B83227"));
        views.setTextColor(R.id.widget_body, Color.parseColor(dark ? "#F5EFE6" : "#1B1715"));
        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_body, body.toString());

        Intent intent = new Intent(context, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, pi);

        mgr.updateAppWidget(appWidgetId, views);
    }
}
