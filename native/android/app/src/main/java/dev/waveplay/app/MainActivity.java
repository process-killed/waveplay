package dev.waveplay.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * WavePlay Android shell.
 *
 * The only thing this changes from a stock Capacitor app is the file picker:
 *  - it opens Android's own document picker (no storage permission is requested),
 *  - it allows choosing several files at once,
 *  - it takes a PERSISTABLE read permission on every picked document, so the
 *    app can keep using those files after a restart instead of asking again.
 *
 * Nothing else is intercepted: audio, downloads and the web app behave exactly
 * as they do in the browser.
 */
public class MainActivity extends BridgeActivity {

    private static final int PICK_AUDIO = 0x51;
    private ValueCallback<Uri[]> pendingCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge().getWebView();
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    WebChromeClient.FileChooserParams params) {

                if (pendingCallback != null) {
                    pendingCallback.onReceiveValue(null);
                    pendingCallback = null;
                }
                pendingCallback = callback;

                Intent intent;
                try {
                    intent = params.createIntent();
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("audio/*");
                }
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);

                try {
                    startActivityForResult(intent, PICK_AUDIO);
                } catch (Exception e) {
                    pendingCallback = null;
                    return false;
                }
                return true;
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK_AUDIO) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }

        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{ data.getData() };
            }
            if (results != null) {
                for (Uri uri : results) {
                    try {
                        // keeps the grant across app restarts: no repeated "choose file"
                        getContentResolver().takePersistableUriPermission(
                                uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored) {
                        // some providers only grant for the session — the web layer
                        // still caches the file itself in IndexedDB
                    }
                }
            }
        }

        if (pendingCallback != null) {
            pendingCallback.onReceiveValue(results);
            pendingCallback = null;
        }
    }
}
