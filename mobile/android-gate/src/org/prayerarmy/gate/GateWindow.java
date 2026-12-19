package org.prayerarmy.gate;

import java.util.Objects;

final class GateWindow {
    final String session;
    final String opening;

    GateWindow(String session, String opening) {
        if (!valid(session) || !valid(opening)) throw new IllegalArgumentException("Malformed attendance window");
        this.session=session;
        this.opening=opening;
    }

    private static boolean valid(String s) {
        return s!=null && s.matches("(?i)[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");
    }

    @Override public boolean equals(Object other) {
        if (!(other instanceof GateWindow)) return false;
        GateWindow w=(GateWindow)other;
        return session.equals(w.session) && opening.equals(w.opening);
    }
    @Override public int hashCode() { return Objects.hash(session,opening); }
}
