package hk.leung.transiteta;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TransitWidget")
public class TransitWidgetPlugin extends Plugin {
    @PluginMethod
    public void syncWidget(PluginCall call) {
        String data = call.getString("data", "");
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(TransitEtaWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(TransitEtaWidgetProvider.KEY_SNAPSHOT, data).apply();
        TransitEtaWidgetProvider.updateAll(ctx);
        call.resolve();
    }
}
