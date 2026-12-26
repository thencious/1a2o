package app.oneatwoo;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** No relay keys or prompts go into cookies, WebView storage or Android backups. */
final class AgentStore {
    private static final String ALIAS = "oneatwoo.agents.v1";
    private final SharedPreferences preferences;
    private SecretKey localKey;

    AgentStore(Context context) {
        preferences = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        if (localKey != null) return localKey;
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        localKey = (SecretKey) store.getKey(ALIAS, null);
        if (localKey != null) return localKey;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        localKey = generator.generateKey();
        return localKey;
    }

    void put(String id, String value) throws Exception {
        if (value.isEmpty()) {
            preferences.edit().remove(id).apply();
            return;
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        String sealed = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
                Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        SharedPreferences.Editor edit = preferences.edit().putString(id, sealed);
        if ("device".equals(id)) {
            if (!edit.commit()) throw new IllegalStateException("Pairing could not be saved.");
        } else edit.apply();
    }

    private String read(String id) throws Exception {
        String value = preferences.getString(id, "");
        if (value.isEmpty()) return "";
        String[] pieces = value.split("\\.", 2);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(pieces[0], Base64.NO_WRAP)));
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(pieces[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    JSONObject state() throws Exception {
        JSONObject state = new JSONObject();
        if ("true".equals(read("revoked"))) {
            state.put("revoked",true);
            return state;
        }
        String device = read("device");
        if (device.isEmpty()) return state;
        state.put("device", new JSONObject(device));
        JSONObject drafts = new JSONObject();
        for (String id : preferences.getAll().keySet()) {
            if (id.startsWith("draft.")) drafts.put(id.substring(6), read(id));
        }
        state.put("drafts", drafts);
        return state;
    }

    void clear() { preferences.edit().clear().apply(); }
}
