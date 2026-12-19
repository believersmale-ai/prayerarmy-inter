package org.prayerarmy.gate;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class LocalVault {
    private final SharedPreferences prefs;
    private final String alias;
    LocalVault(Context context) {
        prefs = context.getSharedPreferences("gate_vault", Context.MODE_PRIVATE);
        alias = context.getPackageName() + ".gate.v1";
    }

    private synchronized SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        KeyStore.Entry e = ks.getEntry(alias, null);
        if (e instanceof KeyStore.SecretKeyEntry) return ((KeyStore.SecretKeyEntry)e).getSecretKey();
        KeyGenerator k = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        k.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return k.generateKey();
    }

    String read(String slot) throws Exception {
        String encoded = prefs.getString(slot, null);
        if (encoded == null) return null;
        ByteBuffer data = ByteBuffer.wrap(Base64.decode(encoded, Base64.NO_WRAP));
        int n = data.get() & 0xff;
        if (n != 12 || data.remaining() < n + 16) throw new IllegalStateException("Stored state is invalid");
        byte[] iv = new byte[n]; byte[] payload = new byte[data.remaining() - n];
        data.get(iv); data.get(payload);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
        c.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
        return new String(c.doFinal(payload), StandardCharsets.UTF_8);
    }

    void write(String slot, String value) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        c.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] iv = c.getIV();
        ByteBuffer output = ByteBuffer.allocate(1 + iv.length + encrypted.length);
        output.put((byte)iv.length).put(iv).put(encrypted);
        if (!prefs.edit().putString(slot, Base64.encodeToString(output.array(),Base64.NO_WRAP)).commit())
            throw new IllegalStateException("Secure storage is unavailable");
    }

    void delete(String... slots) throws Exception {
        SharedPreferences.Editor e = prefs.edit();
        for (String slot : slots) e.remove(slot);
        if (!e.commit()) throw new IllegalStateException("Could not clear secure storage");
    }
}
