package app.oneatwoo;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.Executor;

// Only the private, sideloaded build is an installer. Never accept a URL,
// file name, package ID or signing key from the page.
public final class AppUpdate {
    static final int PERMISSION_REQUEST = 44;
    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private static final boolean ENABLED = "personal".equals(BuildConfig.BUILD_TYPE);
    private final Activity activity;
    private URI endpoint;
    private String digest;
    private boolean busy;

    AppUpdate(Activity activity) { this.activity = activity; }

    static String userAgent() {
        return ENABLED ? " 1a2o-Updates/" + BuildConfig.VERSION_CODE : "";
    }

    void begin(URI workspace, String hash, Executor executor) {
        if (!ENABLED || busy || hash == null || !hash.matches("[a-f0-9]{64}")) return;
        endpoint = workspace.resolve("/api/mobile/update?download=" + hash);
        digest = hash;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            try {
                activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())), PERMISSION_REQUEST);
            } catch (RuntimeException unavailable) {
                notice(activity, "Android couldn’t open the app update permission.");
            }
            return;
        }
        resume(executor);
    }

    void resume(Executor executor) {
        if (!ENABLED || busy || endpoint == null) return;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            notice(activity, "Allow updates from 1a2o to continue.");
            return;
        }
        URI source = endpoint;
        String expected = digest;
        endpoint = null;
        String cookie = CookieManager.getInstance().getCookie(source.toString());
        if (cookie == null || cookie.isEmpty()) {
            notice(activity, "Reconnect to your workspace to update.");
            return;
        }
        busy = true;
        notice(activity, "Downloading update…");
        executor.execute(() -> {
            File file = null;
            try {
                file = File.createTempFile("upgrade-", ".apk", activity.getCacheDir());
                download(source, cookie, expected, file);
                verify(file);
                if (activity.isFinishing() || activity.isDestroyed()) return;
                commit(file);
            } catch (Exception error) {
                activity.runOnUiThread(() -> notice(activity, "Couldn’t update 1a2o. Reconnect and try again."));
            } finally {
                if (file != null && file.exists()) file.delete();
                activity.runOnUiThread(() -> busy = false);
            }
        });
    }

    private static void download(URI source, String cookie, String expected, File file) throws Exception {
        // Reuse the paired WebView's loopback transport and session. Never
        // forward that session to a redirect or fetch a third-party URL.
        HttpURLConnection http = (HttpURLConnection) source.toURL().openConnection();
        try {
            http.setInstanceFollowRedirects(false);
            http.setConnectTimeout(10000);
            http.setReadTimeout(30000);
            http.setUseCaches(false);
            http.setRequestProperty("Cookie", cookie);
            http.setRequestProperty("Accept-Encoding", "identity");
            if (http.getResponseCode() != 200 || http.getContentLengthLong() > MAX_BYTES)
                throw new IOException("Update unavailable");
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            int size = 0;
            try (InputStream in = http.getInputStream(); OutputStream out = new FileOutputStream(file)) {
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1;) {
                    size += n;
                    if (size > MAX_BYTES) throw new IOException("Oversized update");
                    sha.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                }
            }
            byte[] wanted = new byte[32];
            for (int i = 0; i < wanted.length; i++)
                wanted[i] = (byte)Integer.parseInt(expected.substring(i * 2, i * 2 + 2), 16);
            if (!MessageDigest.isEqual(wanted, sha.digest())) throw new IOException("Incorrect update");
        } finally {
            http.disconnect();
        }
    }

    @SuppressWarnings("deprecation")
    private void verify(File file) throws Exception {
        PackageManager pm = activity.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ?
                PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo self = pm.getPackageInfo(activity.getPackageName(), flags);
        PackageInfo next = pm.getPackageArchiveInfo(file.getPath(), flags);
        if (next == null || !self.packageName.equals(next.packageName))
            throw new IOException("Wrong package");
        boolean newer, same;
        if (Build.VERSION.SDK_INT >= 28) {
            newer = next.getLongVersionCode() > self.getLongVersionCode();
            same = self.signingInfo != null && next.signingInfo != null &&
                    self.signingInfo.getApkContentsSigners().length > 0 &&
                    Arrays.equals(self.signingInfo.getApkContentsSigners(), next.signingInfo.getApkContentsSigners());
        } else {
            newer = next.versionCode > self.versionCode;
            same = self.signatures != null && self.signatures.length > 0 &&
                    Arrays.equals(self.signatures, next.signatures);
        }
        if (!newer || !same) throw new IOException("Wrong version or signer");
    }

    private void commit(File file) throws IOException {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        params.setSize(file.length());
        if (Build.VERSION.SDK_INT >= 31)
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        int id = installer.createSession(params);
        boolean submitted = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(file);
                 OutputStream out = session.openWrite("base.apk", 0, file.length())) {
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1;) out.write(buffer, 0, n);
                session.fsync(out);
            }
            // Android fills the status and its confirmation intent into this
            // private, explicit callback. API 35 requires a mutable callback.
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent result = PendingIntent.getBroadcast(activity, id, new Intent(activity, Result.class), flags);
            session.commit(result.getIntentSender());
            submitted = true;
        } finally {
            if (!submitted) installer.abandonSession(id);
        }
    }

    private static void notice(Context context, String text) {
        Toast.makeText(context, text, Toast.LENGTH_LONG).show();
    }

    public static final class Result extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent result) {
            int status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = result.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null && MainActivity.foreground) {
                    try {
                        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        return;
                    } catch (RuntimeException ignored) { }
                }
                int id = result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
                if (id >= 0) {
                    try { context.getPackageManager().getPackageInstaller().abandonSession(id); }
                    catch (RuntimeException ignored) { }
                }
                notice(context, "Return to 1a2o and tap Update available again.");
            } else if (status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_ABORTED) {
                notice(context, "Android couldn’t install the update. Try again.");
            }
        }
    }
}
