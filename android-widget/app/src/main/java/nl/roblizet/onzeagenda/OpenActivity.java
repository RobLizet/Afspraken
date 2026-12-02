package nl.roblizet.onzeagenda;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** Onzichtbaar tussenscherm: opent de PWA. Nodig omdat Android 14 geen
 *  veranderbare PendingIntent met een impliciete intent toestaat. */
public class OpenActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(Api.PWA_URL));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "Kan Onze Agenda niet openen", Toast.LENGTH_SHORT).show();
        }
        finish();
    }
}
