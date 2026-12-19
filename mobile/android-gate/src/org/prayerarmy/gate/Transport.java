package org.prayerarmy.gate;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

final class Transport {
    static final class Rejected extends Exception {
        final int status;
        Rejected(int status) { this.status = status; }
    }

    static JSONObject request(String method, String path, String token, JSONObject body) throws Exception {
        String origin=BuildConfig.ORIGIN;
        boolean valid=BuildConfig.LOCAL_FIXTURE ? "http://10.0.2.2:38745".equals(origin)
            : BuildConfig.INTERNAL ? origin.startsWith("https://")
            : "https://prayerarmyinternational.com".equals(origin);
        if (!valid) throw new IllegalStateException("Unexpected attendance server");
        HttpURLConnection c = (HttpURLConnection)new URL(BuildConfig.ORIGIN + path).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(method);
            c.setConnectTimeout(6000);
            c.setReadTimeout(8000);
            c.setUseCaches(false);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("Cache-Control", "no-store");
            if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                c.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = c.getOutputStream()) { out.write(bytes); }
            }
            int status = c.getResponseCode();
            if (status < 200 || status >= 300) throw new Rejected(status);
            String contentType = c.getContentType();
            if (contentType == null || !contentType.toLowerCase(java.util.Locale.ROOT).startsWith("application/json"))
                throw new IllegalStateException("Invalid attendance response");
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > 16384) throw new IllegalStateException("Oversized attendance response");
                    out.write(buffer, 0, n);
                }
                return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally { c.disconnect(); }
    }
}
