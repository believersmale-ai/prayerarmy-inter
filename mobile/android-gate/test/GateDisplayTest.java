package org.prayerarmy.gate;

public final class GateDisplayTest {
    private static int checks;
    private static void expect(Object wanted, Object actual) {
        checks++;
        if (!wanted.equals(actual)) throw new AssertionError("Expected "+wanted+" but received "+actual);
    }
    public static void main(String... args) {
        GateDisplay d=new GateDisplay(null,42,false);
        expect(GateDisplay.DEFAULT,d);
        expect("",d.notice);
        d=new GateDisplay("  Welcome, church family  ","The evening service starts at six.","  Use the east entrance  ");
        expect("Welcome, church family",d.title);
        expect("The evening service starts at six.",d.message);
        expect("Use the east entrance",d.notice);
        d=new GateDisplay("<b>Wrong</b>","😀 Welcome!","   ");
        expect(GateDisplay.DEFAULT_TITLE,d.title);
        expect("😀 Welcome!",d.message);
        expect("",d.notice);
        d=new GateDisplay("a".repeat(61),"a".repeat(161),"a".repeat(101));
        expect(GateDisplay.DEFAULT,d);
        d=new GateDisplay("a".repeat(60),"a".repeat(160),"a".repeat(100));
        expect(60,d.title.length()); expect(160,d.message.length()); expect(100,d.notice.length());
        d=new GateDisplay("Bad\u202e text","Bad\n text","Bad\u0000 text");
        expect(GateDisplay.DEFAULT,d);
        expect(GateDisplay.DEFAULT,new GateDisplay("","\u200f","\ud800"));
        System.out.println(checks+" display copy tests passed");
    }
}
