package app.oneatwoo;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.speech.RecognizerIntent;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.function.Consumer;

/** Device features for the bundled editor. No general file or microphone access. */
final class AgentBrowser extends WebChromeClient {
    static final int AUDIO = 71, FILES = 72, SPEECH = 73;
    private final Activity activity;
    private final WebView web;
    private final Consumer<String> speech;
    private PermissionRequest audio;
    private ValueCallback<Uri[]> picker;
    private boolean disposed;

    AgentBrowser(Activity activity, WebView web, Consumer<String> speech) {
        this.activity = activity;
        this.web = web;
        this.speech = speech;
    }

    @Override public boolean onJsConfirm(WebView source, String url, String message, JsResult result) {
        if (disposed || source != web || !AgentsActivity.PAGE.equals(url)) {
            result.cancel();
            return true;
        }
        new AlertDialog.Builder(activity).setTitle("Close agent?").setMessage(message)
            .setPositiveButton("Close agent",(dialog, which)->result.confirm())
            .setNegativeButton("Cancel",(dialog, which)->result.cancel())
            .setOnCancelListener(dialog->result.cancel()).show();
        return true;
    }

    @Override public boolean onShowFileChooser(WebView source, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (disposed || source != web || !AgentsActivity.PAGE.equals(web.getUrl())) return false;
        if (picker != null) picker.onReceiveValue(null);
        picker = callback;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        try { activity.startActivityForResult(intent, FILES); }
        catch (ActivityNotFoundException ex) {
            picker.onReceiveValue(null);
            picker = null;
            Toast.makeText(activity,"No file picker is available.",Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    @Override public void onPermissionRequest(PermissionRequest request) {
        if (disposed || audio != null || !AgentsActivity.PAGE.equals(web.getUrl()) ||
                !AgentsActivity.ORIGIN.equals(request.getOrigin().toString().replaceFirst("/$", "")) ||
                !java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
            request.deny();
            return;
        }
        audio = request;
        if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            audioResult(true);
        else activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO);
    }
    @Override public void onPermissionRequestCanceled(PermissionRequest request) {
        if (request == audio) audio = null;
    }
    void audioResult(boolean approved) {
        if (audio == null) return;
        if (approved && !disposed && AgentsActivity.PAGE.equals(web.getUrl()))
            audio.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else audio.deny();
        audio = null;
    }
    void dictate() {
        if (disposed || !AgentsActivity.PAGE.equals(web.getUrl())) return;
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        try { activity.startActivityForResult(intent,SPEECH); }
        catch (ActivityNotFoundException ex) {
            speech.accept("");
            Toast.makeText(activity,"Use voice typing on your keyboard.",Toast.LENGTH_SHORT).show();
        }
    }
    void result(int request, int status, Intent data) {
        if (disposed) return;
        boolean ok = status==Activity.RESULT_OK && data!=null;
        if (request==SPEECH) {
            ArrayList<String> text=ok?data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS):null;
            speech.accept(text!=null&&!text.isEmpty()?text.get(0):"");
        } else if (request==FILES && picker!=null) {
            ArrayList<Uri> results=new ArrayList<>();
            if (ok) {
                ClipData clips=data.getClipData();
                if (clips!=null) {
                    for (int i=0;i<clips.getItemCount();i++) addContent(results,clips.getItemAt(i).getUri());
                } else addContent(results,data.getData());
            }
            picker.onReceiveValue(results.isEmpty()?null:results.toArray(new Uri[0]));
            picker=null;
        }
    }
    private static void addContent(ArrayList<Uri> list, Uri uri) {
        if (uri!=null && "content".equals(uri.getScheme())) list.add(uri);
    }
    void dispose() {
        disposed=true;
        audioResult(false);
        if (picker!=null) picker.onReceiveValue(null);
        picker=null;
    }
}
