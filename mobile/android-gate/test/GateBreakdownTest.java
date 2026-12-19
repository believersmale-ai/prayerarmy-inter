package org.prayerarmy.gate;

public final class GateBreakdownTest {
    private static int checks;
    private static void expect(int m,int w,int c,int u,GateBreakdown actual) {
        checks++;
        if(m!=actual.adultMen||w!=actual.adultWomen||c!=actual.children||u!=actual.unspecified)
            throw new AssertionError("Unexpected aggregate counts");
    }
    private static void reject(Runnable f) {
        checks++;
        try { f.run(); throw new AssertionError("Invalid headcounts accepted"); }
        catch(IllegalArgumentException expected) { }
    }
    public static void main(String... args) {
        expect(0,0,0,1,GateBreakdown.solo(0)); expect(1,0,0,0,GateBreakdown.solo(1));
        expect(0,1,0,0,GateBreakdown.solo(2)); expect(0,0,1,0,GateBreakdown.solo(3));
        expect(0,0,0,1,GateBreakdown.solo(-1));
        expect(1,1,2,1,GateBreakdown.group(5,"1","1","2"));
        expect(0,0,0,6,GateBreakdown.group(6,"0",null,""));
        expect(0,0,20,0,GateBreakdown.group(20,"0","0","20"));
        expect(4,1,0,0,GateBreakdown.group(5," 04 ","1","0"));
        reject(()->GateBreakdown.group(3,"2","1","1"));
        reject(()->GateBreakdown.group(5,"-1","1","1"));
        reject(()->GateBreakdown.group(5,"1.5","1","1"));
        reject(()->GateBreakdown.group(20,"21","",""));
        reject(()->GateBreakdown.group(0,"","",""));
        reject(()->GateBreakdown.group(21,"","",""));
        System.out.println(checks+" headcount checks passed");
    }
}
