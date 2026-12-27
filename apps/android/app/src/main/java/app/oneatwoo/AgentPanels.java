package app.oneatwoo;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/** Immutable per-WebView asset snapshot. A new build is published only after all
 * of its changed files are present and verified. HTML and permissions stay in the APK. */
final class AgentPanels {
    private static final int MAX_FILE = 8 * 1024 * 1024;
    private static final int MAX_TOTAL = 32 * 1024 * 1024;
    private final AssetManager assets;
    private final File directory;
    private final SharedPreferences index;
    private final Map<String,String> overrides = new HashMap<>();
    private final Set<String> packaged = new HashSet<>();
    private PublicKey key;
    private JSONObject base, revision;

    private AgentPanels(Context context) {
        assets = context.getAssets();
        directory = new File(context.getNoBackupFilesDir(), "agent-panels");
        index = context.getSharedPreferences("agent-panels", Context.MODE_PRIVATE);
    }

    static AgentPanels open(Context context) {
        AgentPanels panel = new AgentPanels(context);
        try {
            byte[] der = bytes(panel.assets.open("panel-key.der"), 1024);
            panel.key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(der));
            panel.base = new JSONObject(new String(bytes(panel.assets.open("agents/revision.json"), 256000),
                    StandardCharsets.UTF_8));
            panel.revision = panel.base;
            JSONObject entries = panel.base.getJSONObject("files");
            for (Iterator<String> i=entries.keys(); i.hasNext();) panel.packaged.add(entries.getString(i.next()));
        } catch (Exception noPersonalKey) {
            return new AgentPanels(context);
        }
        try {
            String saved = panel.index.getString("release","");
            if (saved == null || saved.isEmpty()) return panel;
            JSONObject signed = panel.verify(new JSONObject(saved));
            if (signed.getLong("created") <= panel.base.getLong("created")) {
                panel.discard();
                return panel;
            }
            JSONObject files = signed.getJSONObject("files");
            for (Iterator<String> i=files.keys(); i.hasNext();) {
                String name=i.next(), hash=files.getString(name);
                if (!hash.equals(entriesHash(panel.base,name))) {
                    if (!new File(panel.directory,hash).isFile()) throw new IOException("Incomplete panel");
                    panel.overrides.put(name,hash);
                }
            }
            panel.revision=signed;
        } catch (Exception invalid) {
            panel.discard();
        }
        return panel;
    }

    private static String entriesHash(JSONObject snapshot, String path) throws Exception {
        return snapshot.getJSONObject("files").optString(path);
    }

    boolean updated() { return revision!=base; }

    JSONObject state() throws Exception {
        if (revision==null) return null;
        Set<String> available = new HashSet<>(packaged);
        available.addAll(overrides.values());
        JSONObject current = new JSONObject();
        for (String name : new String[]{"id","api","shell","created"}) current.put(name,revision.get(name));
        return new JSONObject().put("current",current).put("have",new JSONArray(available));
    }

    InputStream open(String path) throws IOException {
        if ("index.html".equals(path) || !updated()) return assets.open("agents/"+path);
        if (!revision.optJSONObject("files").has(path)) throw new IOException("Unknown panel file");
        String hash=overrides.get(path);
        if (hash==null) return assets.open("agents/"+path);
        return new ByteArrayInputStream(readVerified(hash));
    }

    private JSONObject verify(JSONObject release) throws Exception {
        String manifest = release.getString("manifest");
        if (key==null || manifest.length()>256000) throw new IOException("Unknown panel key");
        Signature verifier=Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(key);
        verifier.update(manifest.getBytes(StandardCharsets.UTF_8));
        if (!verifier.verify(Base64.decode(release.getString("signature"),Base64.NO_WRAP)))
            throw new IOException("Invalid panel signature");
        JSONObject next=new JSONObject(manifest);
        if (next.getInt("api")!=1 || !next.getString("shell").equals(base.getString("shell"))
                || !next.getString("id").matches("[a-f0-9]{64}")) throw new IOException("Incompatible panel");
        JSONObject files=next.getJSONObject("files");
        if (!files.has("app.js") || !files.has("app.css") || files.length()>1800)
            throw new IOException("Invalid panel manifest");
        for (Iterator<String> iterator=files.keys();iterator.hasNext();) {
            String path=iterator.next();
            if (!("app.js".equals(path) || "app.css".equals(path) || "notices.txt".equals(path)
                    || AgentsActivity.ASSET.matcher(path).matches()) ||
                    !files.getString(path).matches("[a-f0-9]{64}")) throw new IOException("Invalid panel resource");
        }
        return next;
    }

    boolean install(JSONObject release) throws Exception {
        if (key==null) return false;
        JSONObject next=verify(release);
        long created=next.getLong("created");
        if (created<=Math.max(revision.getLong("created"),index.getLong("latest",0))) return false;
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("No panel storage");
        JSONObject files=next.getJSONObject("files"), changed=release.getJSONObject("files");
        int remaining=MAX_TOTAL;
        for (Iterator<String> iterator=files.keys();iterator.hasNext();) {
            String path=iterator.next(), hash=files.getString(path);
            if (hash.equals(entriesHash(base,path))) continue;
            if (!changed.has(hash)) {
                // Some hashes may already be in the installed APK under another name.
                if (new File(directory,hash).isFile()) { readVerified(hash); continue; }
                JSONObject embedded=base.getJSONObject("files");
                for (Iterator<String> keys=embedded.keys();keys.hasNext();) {
                    String file=keys.next();
                    if (hash.equals(embedded.getString(file))) {
                        write(hash,bytes(assets.open("agents/"+file),MAX_FILE));
                        break;
                    }
                }
                if (!new File(directory,hash).isFile()) throw new IOException("Missing panel bytes");
                continue;
            }
            byte[] gzip=Base64.decode(changed.getString(hash),Base64.NO_WRAP);
            byte[] raw=bytes(new GZIPInputStream(new ByteArrayInputStream(gzip)),Math.min(remaining,MAX_FILE));
            remaining-=raw.length;
            write(hash,raw);
        }
        release.remove("files");
        if (!index.edit().putString("release",release.toString()).putLong("latest",created).commit())
            throw new IOException("Could not save panel state");
        android.util.Log.i("1a2o","Verified the signed Agents panel update ("+changed.length()+" changed resources).");
        return true;
    }

    private void write(String hash, byte[] raw) throws IOException {
        if (!hash.equals(sha(raw))) throw new IOException("Invalid panel resource");
        AtomicFile file=new AtomicFile(new File(directory,hash));
        FileOutputStream stream=file.startWrite();
        try { stream.write(raw); file.finishWrite(stream); }
        catch(IOException failure){file.failWrite(stream);throw failure;}
    }

    private byte[] readVerified(String hash) throws IOException {
        byte[] raw=bytes(new AtomicFile(new File(directory,hash)).openRead(),MAX_FILE);
        if (!hash.equals(sha(raw))) throw new IOException("Damaged panel resource");
        return raw;
    }

    private static String sha(byte[] data) throws IOException {
        try {
            byte[] digest=MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder result=new StringBuilder();
            for (byte b:digest) result.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
            return result.toString();
        } catch(java.security.NoSuchAlgorithmException failure) {throw new IOException(failure);}
    }

    private static byte[] bytes(InputStream stream,int limit) throws IOException {
        try (InputStream in=stream; ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            byte[] buffer=new byte[16384];
            int count;
            while((count=in.read(buffer))!=-1) {
                if (out.size()+count>limit) throw new IOException("Resource too large");
                out.write(buffer,0,count);
            }
            return out.toByteArray();
        }
    }

    void ready() {
        if (revision==null || index.getLong("latest",0)>revision.optLong("created")) return;
        if (updated()) android.util.Log.i("1a2o","Updated Agents panel ready.");
        File[] files=directory.listFiles();
        if (files==null) return;
        Set<String> keep=new HashSet<>(overrides.values());
        for(File file:files) {
            if (file.getName().matches("[a-f0-9]{64}") && !keep.contains(file.getName()))
                new AtomicFile(file).delete();
        }
    }

    void discard() {
        index.edit().remove("release").apply();
        revision=base;
        overrides.clear();
    }
}
