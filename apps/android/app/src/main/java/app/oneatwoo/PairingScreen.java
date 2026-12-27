package app.oneatwoo;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.google.zxing.BarcodeFormat;
import com.journeyapps.barcodescanner.BarcodeView;
import com.journeyapps.barcodescanner.CameraPreview;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;
import java.net.URI;
import java.util.Collections;

/** Pairing is a temporary view. The current workspace stays intact until exchange succeeds. */
@android.annotation.SuppressLint("ViewConstructor") // Built only in code with a connection listener.
final class PairingScreen extends ScrollView {
    static final int CAMERA_REQUEST = 44;
    interface Listener {
        void connect(URI server, String code, boolean notifications);
        void agents(Uri link);
        void cancel();
    }
    private static final int TEXT = 0xffeeeeee, MUTED = 0xffbababa, PANEL = 0xff2b2b2b;
    private final Activity activity;
    private final Listener listener;
    private final String saved;
    private final boolean notify;
    private final boolean agentsOnly;
    private final LinearLayout body;
    private final TextView status;
    private BarcodeView scanner;
    private Button connect;
    private boolean home, busy, paused;

    PairingScreen(Activity activity, Listener listener, String saved, boolean notify, Uri link) {
        this(activity,listener,saved,notify,link,false);
    }

    PairingScreen(Activity activity, Listener listener, String saved, boolean notify, Uri link, boolean agentsOnly) {
        super(activity);
        this.activity = activity;
        this.listener = listener;
        this.saved = saved;
        this.notify = notify;
        this.agentsOnly = agentsOnly;
        setFillViewport(true);
        setBackgroundColor(0xff171717);
        setOverScrollMode(OVER_SCROLL_IF_CONTENT_SCROLLS);
        body = new LinearLayout(activity);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(24), dp(24), dp(24), dp(24));
        body.setFocusableInTouchMode(true);
        addView(body, new LayoutParams(-1, -2));
        status = label("", 14, MUTED);
        status.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        if (link == null) welcome();
        else review(link);
    }

    private void reset() {
        stopCamera();
        dismissKeyboard();
        home = false;
        connect = null;
        body.removeAllViews();
        body.requestFocus();
        status.setText("");
        status.setVisibility(GONE);
        scrollTo(0, 0);
    }

    private void header(String title) {
        ImageView icon = new ImageView(activity);
        icon.setImageResource(R.mipmap.ic_launcher);
        body.addView(icon, new LinearLayout.LayoutParams(dp(52), dp(52)));
        add(label(title, 25, TEXT), 14);
    }

    private void welcome() {
        reset();
        home = true;
        if (agentsOnly) {
            header("Agents");
            add(label("Open conversations, run agents and manage their schedules from your phone. Keep 1a2o running on your PC.", 16, MUTED), 10);
            add(label("Scan the code on your computer. If it doesn’t appear, open Settings → Agents → Pair phone on the PC.", 15, TEXT), 22);
            boolean camera = activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY);
            if (camera) action("Scan QR code", true, this::requestScan);
            action("Paste pairing link", !camera, this::paste);
            action("Back", false, listener::cancel);
            add(status, 10);
            return;
        }
        header("Connect to 1a2o");
        add(label("Use your existing accounts and data on this phone.", 16, MUTED), 8);
        TextView instructions = label("On your computer, open 1a2o and go to Settings → General → Android. Choose Create pairing code.", 15, TEXT);
        instructions.setBackground(shape(0xff242424));
        instructions.setPadding(dp(16), dp(14), dp(16), dp(14));
        add(instructions, 20);
        boolean camera = activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY);
        if (camera) action("Scan QR code", true, this::requestScan);
        action("Paste pairing link", !camera, this::paste);
        action("Enter address and code", false, () -> details(null, null));
        add(status, 12);
        add(label("For workspace access, use the same trusted Wi-Fi, a private VPN or an HTTPS server.", 13, MUTED), 12);
        add(label("Agents can connect separately over the internet.", 15, TEXT), 22);
        action("Open Agents", false, () -> listener.agents(null));
        if (!saved.isEmpty()) action("Cancel", false, listener::cancel);
    }

    private void paste() {
        ClipboardManager clipboard = activity.getSystemService(ClipboardManager.class);
        ClipData clip = clipboard.getPrimaryClip();
        CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
        if (text == null) {
            error("Copy a pairing link from 1a2o on your computer first.");
            return;
        }
        review(Uri.parse(text.toString().trim()));
    }

    static boolean isPairingLink(Uri link) {
        return link != null && "onea2o".equals(link.getScheme()) && "pair".equals(link.getEncodedAuthority());
    }

    private void review(Uri link) {
        if ("onea2o".equals(link.getScheme()) && "agents".equals(link.getEncodedAuthority())
                && link.getFragment()!=null && link.toString().length()<1800) {
            welcome();
            listener.agents(link);
            return;
        }
        if (agentsOnly) {
            welcome();
            error("Use the QR code or link from Settings → Agents on your PC.");
            return;
        }
        if (isPairingLink(link)) {
            String address = link.getQueryParameter("server"), code = link.getQueryParameter("code");
            if (address != null && ServerAddress.validPairingCode(code)) {
                try {
                    details(ServerAddress.parse(address), code);
                    return;
                } catch (IllegalArgumentException ignored) {
                    welcome();
                    error("Check the server address on your computer and create a new pairing link.");
                    return;
                }
            }
        }
        welcome();
        error("Use a complete 1a2o pairing link or QR code from Settings → General → Android.");
    }

    private void details(URI origin, String token) {
        reset();
        boolean manual = origin == null;
        header(manual ? "Enter pairing details" : "Connect to this server?");
        EditText address = field("Server address", "https://your-server.example", false);
        EditText code = field("One-time pairing code", "Paste code", true);
        if (manual) {
            address.setText(saved);
            address.setImeOptions(EditorInfo.IME_ACTION_NEXT);
            add(label("Server address", 14, MUTED), 18);
            add(address, 6);
            add(label("One-time pairing code", 14, MUTED), 16);
            add(code, 6);
            code.setImeOptions(EditorInfo.IME_ACTION_DONE);
            code.setOnEditorActionListener((view, action, event) -> {
                if (action != EditorInfo.IME_ACTION_DONE) return false;
                connect.performClick();
                return true;
            });
        } else {
            TextView server = label(origin.toString(), 17, TEXT);
            server.setBackground(shape(PANEL));
            server.setPadding(dp(14), dp(14), dp(14), dp(14));
            add(server, 16);
            add(label("Check that this address matches the one on your computer.", 14, MUTED), 10);
        }
        if (!saved.isEmpty()) add(label("Connecting replaces the current connection. Sync pending edits before switching accounts.", 14, MUTED), 12);
        if (manual || "http".equals(origin.getScheme())) {
            add(label("HTTP is unencrypted. Only use it on a trusted connection.", 13, MUTED), 10);
        }
        CheckBox notifications = new CheckBox(activity);
        notifications.setText(R.string.background_notifications);
        notifications.setTextSize(15);
        notifications.setTextColor(TEXT);
        notifications.setChecked(notify);
        notifications.setMinHeight(dp(48));
        add(notifications, 10);
        add(label("Check mail, messages and reminders while closed. Android shows a persistent notification.", 13, MUTED), 0);
        add(status, 12);
        connect = action("Connect", true, () -> {
            if (busy) return;
            URI chosen;
            try { chosen = manual ? ServerAddress.parse(address.getText().toString()) : origin; }
            catch (IllegalArgumentException invalid) {
                address.requestFocus();
                address.setError(invalid.getMessage());
                return;
            }
            String value = manual ? code.getText().toString().trim() : token;
            if (!ServerAddress.validPairingCode(value)) {
                code.requestFocus();
                code.setError("Paste the full 43-character pairing code from your computer.");
                return;
            }
            dismissKeyboard();
            progress(true);
            status.setTextColor(MUTED);
            status.setText(R.string.connecting);
            status.setVisibility(VISIBLE);
            listener.connect(chosen, value, notifications.isChecked());
        });
        action("Back", false, this::welcome);
    }

    private void progress(boolean pending) {
        busy = pending;
        for (int i = 0; i < body.getChildCount(); i++) body.getChildAt(i).setEnabled(!pending);
    }

    void error(String explanation) {
        progress(false);
        status.setTextColor(0xffffad89);
        status.setText(explanation);
        status.setVisibility(VISIBLE);
        status.post(() -> reveal(status));
    }

    boolean back() {
        if (busy) return true;
        if (!home) welcome();
        else if (!saved.isEmpty()) listener.cancel();
        else return false;
        return true;
    }

    private void requestScan() {
        if (activity.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera();
        else activity.requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
    }

    void cameraPermission(boolean granted) {
        if (granted) openCamera();
        else error("Camera access is optional. Paste the pairing link or enter the address and code instead.");
    }

    private void openCamera() {
        reset();
        add(label("Scan the 1a2o QR code", 20, TEXT), 0);
        TextView hint = label("Asking your PC to show the code…", 15, MUTED);
        if (agentsOnly) add(hint, 10);
        BarcodeView view = new BarcodeView(activity);
        scanner = view;
        view.setDecoderFactory(new DefaultDecoderFactory(Collections.singleton(BarcodeFormat.QR_CODE)));
        view.addStateListener(new CameraPreview.StateListener() {
            public void previewSized() {}
            private boolean requested;
            public void previewStarted() {
                if (!agentsOnly || scanner != view || requested) return;
                requested = true;
                AgentScanner.request(activity, accepted -> {
                    if (scanner == view) hint.setText(accepted
                        ? "Look for a code on your PC. You can also open Settings → Agents → Pair phone."
                        : "Open Settings → Agents → Pair phone on your PC to show the code.");
                });
            }
            public void previewStopped() {}
            public void cameraClosed() {}
            public void cameraError(Exception failure) {
                if (scanner != view) return;
                welcome();
                error("Could not open the camera. Try pasting the pairing link.");
            }
        });
        LinearLayout.LayoutParams preview = new LinearLayout.LayoutParams(-1, dp(180), 1);
        preview.topMargin = dp(12);
        body.addView(view, preview);
        action("Cancel", false, this::welcome);
        view.decodeSingle(result -> {
            if (scanner == view) review(Uri.parse(result.getText()));
        });
        if (!paused) view.resume();
    }

    void pause() {
        paused = true;
        if (scanner != null) scanner.pause();
    }

    void resume() {
        if (!paused) return;
        paused = false;
        if (scanner != null) scanner.resume();
    }
    void stopCamera() {
        BarcodeView view = scanner;
        scanner = null;
        if (view != null) {
            view.stopDecoding();
            view.pause();
        }
    }

    private void dismissKeyboard() {
        if (getWindowToken() != null) activity.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(getWindowToken(), 0);
    }

    @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        super.onSizeChanged(w, h, oldW, oldH);
        if (h < oldH) post(() -> {
            View focused = findFocus();
            if (focused instanceof EditText) reveal(focused);
        });
    }

    private void reveal(View view) {
        view.requestRectangleOnScreen(new Rect(0, -dp(28), view.getWidth(), view.getHeight() + dp(16)), true);
    }

    private EditText field(String name, String hint, boolean password) {
        EditText view = new EditText(activity);
        view.setContentDescription(name);
        view.setSingleLine(true);
        view.setInputType(InputType.TYPE_CLASS_TEXT | (password ? InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_TEXT_VARIATION_URI));
        view.setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO);
        view.setSaveEnabled(false);
        view.setHint(hint);
        view.setTextSize(15);
        view.setTextColor(TEXT);
        view.setHintTextColor(MUTED);
        view.setMinHeight(dp(50));
        view.setBackground(shape(PANEL));
        view.setPadding(dp(14), dp(8), dp(14), dp(8));
        return view;
    }

    private Button action(String name, boolean primary, Runnable onClick) {
        return ConnectionUi.addAction(body, name, primary, onClick);
    }

    private TextView label(String value, int size, int color) {
        TextView text = new TextView(activity);
        text.setText(value);
        text.setTextColor(color);
        text.setTextSize(size);
        text.setLineSpacing(dp(2), 1);
        return text;
    }

    private GradientDrawable shape(int color) {
        return ConnectionUi.rounded(color, dp(12));
    }

    private void add(View view, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(top);
        body.addView(view, params);
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
