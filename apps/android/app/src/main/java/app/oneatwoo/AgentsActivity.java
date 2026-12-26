package app.oneatwoo;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** A packaged chat client. The workspace page never receives the device key. */
public final class AgentsActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String ROOT = ORIGIN + "/agents/";
    private static final String PAGE = ROOT + "index.html";
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private FrameLayout frame;
    private AgentStore store;
    private PairingScreen pairing;
    private WebView web;
    private WebMessagePort port;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        store = new AgentStore(this);
        frame = new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((view,insets)->{
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets;
        });
        setContentView(frame);
        Uri invite = getIntent().getData();
        getIntent().setData(null);
        disk.execute(()->{
            try {
                JSONObject saved = store.state();
                runOnUiThread(()->{
                    if (isDestroyed() || isFinishing()) return;
                    if (saved.has("device") || saved.has("revoked")) showChat(saved);
                    else if (invite != null) confirm(invite);
                    else setup();
                });
            } catch (Exception error) {
                runOnUiThread(()->forget("The phone could not open its saved pairing. Pair with the PC again?"));
            }
        });
    }

    private void setup() {
        disposeChat();
        pairing = new PairingScreen(this, new PairingScreen.Listener() {
            @Override public void connect(URI server, String code, boolean notify) { }
            @Override public void cancel() { finish(); }
            @Override public void agents(Uri link) { if (link != null) confirm(link); }
        }, "", false, null, true);
        frame.removeAllViews();
        frame.addView(pairing);
    }

    private void confirm(Uri link) {
        new AlertDialog.Builder(this).setTitle("Pair with this PC?")
            .setMessage("Use a code you created in 1a2o on your own computer. This phone will be able to read open agent chats and send instructions to Codex.")
            .setPositiveButton("Pair", (dialog,which)->{
                JSONObject initial = new JSONObject();
                try { initial.put("invite", link.toString()); }
                catch (Exception invalid) { setup(); return; }
                showChat(initial);
            }).setNegativeButton("Cancel", (dialog,which)->setup())
            .setOnCancelListener(dialog->setup()).show();
    }

    private void forget(String message) {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this).setTitle("Forget PC?").setMessage(message)
            .setPositiveButton("Forget", (dialog,which)->{
                disposeChat();
                disk.execute(()->{store.clear(); runOnUiThread(()->{if(!isDestroyed())setup();});});
            }).setNegativeButton("Cancel", (dialog,which)->{if(web==null)finish();})
            .setOnCancelListener(dialog->{if(web==null)finish();}).show();
    }

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private void showChat(JSONObject initial) {
        if (pairing!=null) pairing.stopCamera();
        pairing = null;
        frame.removeAllViews();
        web = new WebView(this);
        web.setBackgroundColor(0xff171717);
        web.setImportantForAutofill(WebView.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setSaveEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target=request.getUrl();
                if (request.hasGesture() && request.isForMainFrame() && "https".equals(target.getScheme())
                        && target.getHost()!=null && target.getUserInfo()==null && !ORIGIN.equals("https://"+target.getHost())) {
                    new AlertDialog.Builder(AgentsActivity.this).setTitle("Open "+target.getHost()+"?")
                            .setMessage("This link will open in your browser.")
                            .setPositiveButton("Open", (dialog, which)->{
                                try { startActivity(new Intent(Intent.ACTION_VIEW,target).addCategory(Intent.CATEGORY_BROWSABLE)); }
                                catch (android.content.ActivityNotFoundException ignored) { }
                            }).setNegativeButton("Cancel",null).show();
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                String mime = PAGE.equals(url)?"text/html":(ROOT+"app.js").equals(url)?"text/javascript":
                        (ROOT+"app.css").equals(url)?"text/css":null;
                if (mime!=null) {
                    try {
                        return new WebResourceResponse(mime, "utf-8", 200, "OK",
                                Collections.singletonMap("Cache-Control","no-store"),
                                getAssets().open(url.substring(ORIGIN.length()+1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", Collections.emptyMap(),
                        new ByteArrayInputStream(new byte[0]));
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (view != web || !PAGE.equals(url) || !PAGE.equals(view.getUrl()) || port != null) return;
                WebMessagePort[] channel = view.createWebMessageChannel();
                port = channel[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                    @Override public void onMessage(WebMessagePort source, WebMessage message) {
                        if (source==port && PAGE.equals(view.getUrl())) handle(message.getData());
                    }
                });
                try { initial.put("name", Build.MODEL); } catch(Exception ignored) { }
                view.postWebMessage(new WebMessage(initial.toString(), new WebMessagePort[]{channel[1]}), Uri.parse(ORIGIN));
            }
        });
        frame.addView(web);
        web.loadUrl(PAGE);
    }

    private void handle(String data) {
        try {
            JSONObject message = new JSONObject(data);
            switch (message.getString("type")) {
                case "close": finish(); return;
                case "revoked": save("revoked", "true"); return;
                case "setup": setup(); return;
                case "forget":
                    forget("This clears the connection and unsent agent drafts on this phone. You can also revoke access in Settings → Agents on the PC.");
                    return;
                case "device":
                    save("device", message.getJSONObject("device").toString());
                    return;
                case "draft":
                    String id = message.getString("thread"), text = message.getString("text");
                    if (id.matches("[A-Za-z0-9_-]{1,128}") && text.length()<=32000) save("draft."+id, text);
                    break;
            }
        } catch (Exception ignored) { }
    }

    private void save(String key, String value) {
        WebMessagePort current = port;
        disk.execute(()->{
            try {
                store.put(key,value);
                if ("device".equals(key)) runOnUiThread(()->{if(port==current)post("saved");});
            } catch (Exception error) {
                runOnUiThread(()->{if(port==current)post("storageError");});
            }
        });
    }

    private void post(String type) {
        if (port!=null) port.postMessage(new WebMessage(type));
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (pairing!=null && code==PairingScreen.CAMERA_REQUEST)
            pairing.cameraPermission(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED);
    }

    @Override public void onBackPressed() {
        if (pairing!=null && pairing.back()) return;
        if (port!=null) post("back"); else finish();
    }
    @Override protected void onPause() {
        if (pairing!=null) pairing.pause();
        if (web!=null) web.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (pairing!=null) pairing.resume();
        if (web!=null) web.onResume();
    }
    private void disposeChat() {
        if (port!=null) { port.close(); port=null; }
        if (web!=null) { frame.removeView(web); web.destroy(); web=null; }
    }
    @Override protected void onDestroy() {
        if (pairing!=null) pairing.stopCamera();
        disposeChat();
        disk.shutdown();
        super.onDestroy();
    }
}
