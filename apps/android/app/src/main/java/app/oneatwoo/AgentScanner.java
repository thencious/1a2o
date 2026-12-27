package app.oneatwoo;

import android.app.Activity;
import android.content.Context;
import android.webkit.CookieManager;
import java.io.BufferedReader;
import java.io.FileNotFoundException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Requests a QR on the PC. The only way to receive it is through the camera. */
final class AgentScanner {
    private AgentScanner() {}

    static void request(Activity owner, Consumer<Boolean> done) {
        Context context = owner.getApplicationContext();
        String saved = context.getSharedPreferences("connection", Context.MODE_PRIVATE)
                .getString("server", "");
        URI workspace = workspace(saved);
        String cookie = workspace == null ? null : CookieManager.getInstance().getCookie(workspace.toString());
        new Thread(() -> {
            boolean sent = false;
            try {
                JSONObject shortcut = displayShortcut(context);
                if (shortcut != null) {
                    sent = requestShortcut(shortcut);
                } else if (workspace != null && cookie != null && !cookie.isEmpty()) {
                    sent = post(workspace.resolve("/api/mobile/pair/display"), cookie, null, null);
                }
            } catch (Exception ignored) {
                // Scanning the code from PC settings works even without this shortcut.
            }
            boolean accepted = sent;
            owner.runOnUiThread(() -> {
                if (!owner.isDestroyed() && !owner.isFinishing()) done.accept(accepted);
            });
        }, "agent-scanner").start();
    }

    private static URI workspace(String saved) {
        if (saved == null || saved.isEmpty()) return null;
        try { return ServerAddress.parse(saved); }
        catch (IllegalArgumentException invalid) { return null; }
    }

    private static JSONObject displayShortcut(Context context) throws Exception {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(
                context.getAssets().open("display.json"), StandardCharsets.UTF_8))) {
            return new JSONObject(in.readLine());
        } catch (FileNotFoundException missing) {
            return null;
        }
    }

    private static boolean requestShortcut(JSONObject target) throws Exception {
        String value = target.getString("endpoint");
        String channel = target.getString("channel");
        String signature = target.getString("display");
        if (!value.matches("https://[a-zA-Z0-9.-]+\\.workers\\.dev/v1/[A-Za-z0-9_-]{43}/display")
                || !channel.matches("[a-f0-9]{64}") || !signature.matches("[a-f0-9]{64}")) return false;
        return post(new URI(value), null, channel, signature);
    }

    private static boolean post(URI endpoint, String cookie, String channel, String signature)
            throws Exception {
        HttpURLConnection http = (HttpURLConnection) endpoint.toURL().openConnection();
        try {
            http.setInstanceFollowRedirects(false);
            http.setRequestMethod("POST");
            http.setConnectTimeout(4000);
            http.setReadTimeout(4000);
            http.setUseCaches(false);
            if (cookie != null) {
                http.setRequestProperty("Cookie", cookie);
                http.setRequestProperty("X-1a2o-Scanner", "agents");
            } else {
                http.setRequestProperty("X-Device", channel);
                http.setRequestProperty("Authorization", "Bearer " + signature);
            }
            http.setDoOutput(true);
            http.setFixedLengthStreamingMode(0);
            http.getOutputStream().close();
            return http.getResponseCode() == (cookie != null ? 202 : 204);
        } finally {
            http.disconnect();
        }
    }
}
