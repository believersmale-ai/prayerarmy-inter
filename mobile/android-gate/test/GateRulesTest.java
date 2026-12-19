package org.prayerarmy.gate;

public final class GateRulesTest {
    static int checks;
    static void equal(Object expected,Object actual) {
        checks++;
        if(!expected.equals(actual)) throw new AssertionError("Expected "+expected+", received "+actual);
    }
    static void reject(Runnable action) {
        checks++;
        try { action.run(); throw new AssertionError("Accepted an invalid input"); }
        catch(IllegalArgumentException expected) { }
    }
    public static void main(String... args) {
        equal("0500000000",GateRules.phone("050 000 0000"));
        equal("+233500000000",GateRules.phone("+233 (50) 000-0000"));
        equal("233500000000",GateRules.phone("233500000000"));
        equal("+12025550100",GateRules.phone("+1 202-555-0100"));
        reject(()->GateRules.phone("+2335000000"));
        reject(()->GateRules.phone("+91234567"));
        reject(()->GateRules.phone("0500000000 ext 1"));
        reject(()->GateRules.phone("++233500000000"));
        equal("Mawuena Mensah",GateRules.name("  Mawuena Mensah "));
        reject(()->GateRules.name("11"));
        reject(()->GateRules.name("Ma\nwuena"));
        reject(()->GateRules.name("Ma\u202ewuena"));
        equal(1,GateRules.group("1")); equal(20,GateRules.group("20"));
        reject(()->GateRules.group("21")); reject(()->GateRules.group("0"));
        String one="e75d2d10-24c8-4cf5-ad60-b2e81fd7b205";
        String two="e75d2d10-24c8-4cf5-ad60-b2e81fd7b206";
        String three="e75d2d10-24c8-4cf5-ad60-b2e81fd7b207";
        GateWindow initial=new GateWindow(one,two);
        equal(true,initial.equals(new GateWindow(one,two)));
        equal(false,initial.equals(new GateWindow(one,three)));
        equal(false,initial.equals(new GateWindow(two,three)));
        equal(false,initial.equals(null));
        reject(()->new GateWindow(one,""));
        equal(false,GateRules.stale(1,1000)); equal(true,GateRules.stale(1,1800002));
        equal(true,GateRules.stale(1000,1));
        equal("edit",GateRules.checkInAction(400)); equal("expired",GateRules.checkInAction(401)); equal("expired",GateRules.checkInAction(409));
        equal("retry",GateRules.checkInAction(429)); equal("retry",GateRules.checkInAction(503));
        System.out.println(checks+" gate validation and retry-policy checks passed");
    }
}
