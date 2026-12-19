package org.prayerarmy.gate;

final class GateRules {
    private GateRules() {}

    static String phone(String raw) {
        String p = raw.trim();
        if (!p.matches("\\+?[0-9 ()-]+")) throw new IllegalArgumentException("Enter a valid phone number.");
        p = p.replaceAll("[ ()-]", "");
        if (!(p.matches("0[0-9]{9}") || p.matches("(?:\\+)?233[0-9]{9}") || (!p.startsWith("+233") && p.matches("\\+[1-9][0-9]{8,14}"))))
            throw new IllegalArgumentException("Use a 10-digit Ghana number or a number with its country code.");
        return p;
    }

    static String name(String raw) {
        String n = raw.trim();
        if (n.length() < 2 || n.length() > 160 || !n.matches("(?s).*\\p{L}.*") || n.matches("(?s).*[\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069].*"))
            throw new IllegalArgumentException("Enter your full name.");
        return n;
    }

    static int group(String raw) {
        if (!raw.matches("[0-9]{1,2}")) throw new IllegalArgumentException("Enter a group size from 1 to 20.");
        int n = Integer.parseInt(raw);
        if (n < 1 || n > 20) throw new IllegalArgumentException("Enter a group size from 1 to 20.");
        return n;
    }

    static String code(String raw) {
        String c = raw.trim();
        if (!c.matches("[A-Za-z0-9_-]{43}"))
            throw new IllegalArgumentException("Enter the complete setup code from the attendance console.");
        return c;
    }

    static boolean stale(long stated, long current) {
        return stated <= 0 || current < stated || current - stated > 30L * 60L * 1000L;
    }

    static String checkInAction(int status) {
        if (status == 400 || status == 422) return "edit";
        if (status == 401 || status == 403 || status == 409) return "pair";
        return "retry";
    }
}
