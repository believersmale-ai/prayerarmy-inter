package org.prayerarmy.gate;

final class GateBreakdown {
    final int adultMen, adultWomen, children, unspecified;

    private GateBreakdown(int adultMen,int adultWomen,int children,int unspecified) {
        this.adultMen=adultMen;
        this.adultWomen=adultWomen;
        this.children=children;
        this.unspecified=unspecified;
    }

    static GateBreakdown group(int total,String men,String women,String childCount) {
        if (total<1 || total>20) throw new IllegalArgumentException("Use a group size from 1 to 20.");
        int m=count(men),w=count(women),c=count(childCount);
        int remaining=total-m-w-c;
        if (remaining<0) throw new IllegalArgumentException("Headcounts can’t add up to more than the group size.");
        return new GateBreakdown(m,w,c,remaining);
    }

    static GateBreakdown solo(int selection) {
        switch(selection) {
            case 1: return new GateBreakdown(1,0,0,0);
            case 2: return new GateBreakdown(0,1,0,0);
            case 3: return new GateBreakdown(0,0,1,0);
            default: return new GateBreakdown(0,0,0,1);
        }
    }

    private static int count(String raw) {
        String n=raw==null?"":raw.trim();
        if(n.isEmpty())return 0;
        if(!n.matches("[0-9]{1,2}") || Integer.parseInt(n)>20)
            throw new IllegalArgumentException("Use whole headcounts from 0 to 20.");
        return Integer.parseInt(n);
    }
}
