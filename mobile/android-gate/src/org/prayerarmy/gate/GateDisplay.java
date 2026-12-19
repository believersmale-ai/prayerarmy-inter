package org.prayerarmy.gate;

import java.util.Objects;

/** Optional church copy. Never represents enrollment, attendance state, or a receipt. */
final class GateDisplay {
    static final String DEFAULT_TITLE = "Welcome to Prayer Army";
    static final String DEFAULT_MESSAGE = "We’re glad you’re here.";
    static final GateDisplay DEFAULT = new GateDisplay(null, null, null);

    final String title;
    final String message;
    final String notice;

    GateDisplay(Object title, Object message, Object notice) {
        this.title = safe(title, 60, DEFAULT_TITLE);
        this.message = safe(message, 160, DEFAULT_MESSAGE);
        this.notice = safe(notice, 100, "");
    }

    private static String safe(Object raw, int limit, String fallback) {
        if (!(raw instanceof String)) return fallback;
        String input=(String)raw;
        if (input.length()>limit) return fallback;
        for (int i=0; i<input.length(); ) {
            int cp=input.codePointAt(i);
            if (Character.isISOControl(cp) || cp=='<' || cp=='>' || cp==0x061c
                || cp==0x200e || cp==0x200f || (cp>=0x2028 && cp<=0x202e)
                || (cp>=0x2066 && cp<=0x2069) || (cp>=0xd800 && cp<=0xdfff))
                return fallback;
            i+=Character.charCount(cp);
        }
        String t=input.trim();
        return t.isEmpty()?fallback:t;
    }

    @Override public boolean equals(Object o) {
        if (!(o instanceof GateDisplay)) return false;
        GateDisplay d=(GateDisplay)o;
        return title.equals(d.title)&&message.equals(d.message)&&notice.equals(d.notice);
    }
    @Override public int hashCode() { return Objects.hash(title,message,notice); }
}
