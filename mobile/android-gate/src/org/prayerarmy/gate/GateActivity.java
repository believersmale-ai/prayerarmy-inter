package org.prayerarmy.gate;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONObject;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class GateActivity extends Activity {
    private static final int INK=0xff25201c, TEXT=0xff4f463b, CANVAS=0xfffbf9f4, GOLD=0xff674c22,
        OUTLINE=0xffded5c4, WHITE=Color.WHITE, WASH=0xfff1eadb;
    private static final String BASE="/api/church-gate";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private LocalVault vault;
    private JSONObject credentials;
    private JSONObject pending;
    private boolean open = true;
    private boolean busy;
    private String screen;
    private String category;
    private LinearLayout page;
    private LinearLayout actions;
    private TextView liveMessage;
    private Runnable rotation;
    private Runnable reset;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_SECURE);
        vault = new LocalVault(this);
        loadState();
    }

    @Override protected void onDestroy() {
        open=false;
        ui.removeCallbacksAndMessages(null);
        io.shutdown();
        super.onDestroy();
    }

    private void loadState() {
        try {
            String a=vault.read("device"); String b=vault.read("pending");
            credentials=a==null?null:new JSONObject(a);
            pending=b==null?null:new JSONObject(b);
            if (credentials==null) {
                if (pending!=null) vault.delete("pending");
                pending=null;
                pairScreen("");
            } else if (pending!=null) {
                if (GateRules.stale(pending.optLong("time"),System.currentTimeMillis())) {
                    clearPending();
                    warning("Previous check-in not confirmed","Ask the usher to check the attendance register before trying again.");
                } else {
                    retryScreen("This device hasn’t confirmed the previous check-in. Please ask the usher to retry it before the next guest.");
                }
            } else home();
        } catch (Exception e) {
            locked("Secure storage could not be read. Ask the usher to reconnect this device.");
        }
    }

    private void clearPending() throws Exception { vault.delete("pending"); pending=null; }
    private void clearState() throws Exception { vault.delete("pending","device"); credentials=null; pending=null; }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        if ("form".equals(screen)) startFormTimeout();
    }
    @Override public void onBackPressed() {
        if (busy || "retry".equals(screen)) return;
        if ("form".equals(screen)) { hideKeyboard(); choose(); }
        else if ("choose".equals(screen)||"success".equals(screen)||"warning".equals(screen)) home();
    }

    private int dp(float x) { return Math.round(x*getResources().getDisplayMetrics().density); }

    private void layout(String state) {
        if (reset != null) ui.removeCallbacks(reset);
        if (rotation != null) ui.removeCallbacks(rotation);
        screen=state;
        ScrollView scroll=new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(CANVAS);
        LinearLayout frame=new LinearLayout(this);
        frame.setOrientation(LinearLayout.VERTICAL);
        frame.setGravity(Gravity.TOP|Gravity.CENTER_HORIZONTAL);
        frame.setPadding(dp(18),dp(12),dp(18),dp(24));
        scroll.addView(frame,new ScrollView.LayoutParams(-1,-1));
        scroll.setOnApplyWindowInsetsListener((v,insets)->{
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime=insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,Math.max(i.bottom,ime.bottom));
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        page=new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL); page.setPadding(dp(12),dp(16),dp(12),0);
        int screenWidth=getResources().getDisplayMetrics().widthPixels;
        frame.addView(page,new LinearLayout.LayoutParams(Math.min(screenWidth-dp(36),dp(600)), -2));
        page.setFocusableInTouchMode(true); page.requestFocus();
        ImageView logo=new ImageView(this); logo.setImageResource(R.drawable.gate_icon);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        page.addView(logo,new LinearLayout.LayoutParams(dp(54),dp(54)));
        label("PRAYER ARMY INTERNATIONAL" + (BuildConfig.INTERNAL ? "\nINTERNAL TEST BUILD" : ""), 13,GOLD,true,true);
        actions=new LinearLayout(this); actions.setOrientation(LinearLayout.VERTICAL);
        actions.setPadding(dp(4),dp(12),dp(4),dp(6));
        setContentView(scroll);
        scroll.requestApplyInsets();
    }

    private TextView label(String s,int sp,int color,boolean center,boolean bold) {
        TextView v=new TextView(this); v.setText(s); v.setTextSize(sp); v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        v.setGravity(center?Gravity.CENTER:Gravity.START);
        v.setPadding(0,dp(10),0,dp(5));
        page.addView(v,new LinearLayout.LayoutParams(-1,-2));
        return v;
    }

    private void heading(String s) {
        TextView v=label(s,34,INK,true,true);
        if (Build.VERSION.SDK_INT>=28) v.setAccessibilityHeading(true);
    }
    private void body(String s) { if (!s.isEmpty()) label(s,17,TEXT,true,false); }

    private void mount() {
        page.addView(actions,new LinearLayout.LayoutParams(-1,-2));
        liveMessage=label("",15,GOLD,true,true);
        liveMessage.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        liveMessage.setVisibility(View.GONE);
    }
    private void message(String s) {
        liveMessage.setVisibility(s.isEmpty()?View.GONE:View.VISIBLE);
        liveMessage.setText(s);
    }
    private GradientDrawable tile(int fill,int stroke) {
        GradientDrawable g=new GradientDrawable(); g.setCornerRadius(dp(14)); g.setColor(fill);
        if (stroke!=0) g.setStroke(dp(1),stroke);
        return g;
    }
    private Button button(String s,boolean strong,Runnable click) {
        Button b=new Button(this);
        b.setAllCaps(false); b.setText(s); b.setTextSize(18);
        b.setTextColor(strong?WHITE:INK); b.setMinHeight(dp(56));
        b.setPadding(dp(16),dp(10),dp(16),dp(10));
        android.content.res.ColorStateList ripple=android.content.res.ColorStateList.valueOf(strong?0x40ffffff:0x20000000);
        b.setBackground(new android.graphics.drawable.RippleDrawable(ripple,tile(strong?INK:WASH,strong?0:OUTLINE),null));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);
        p.topMargin=dp(8); p.bottomMargin=dp(4);
        actions.addView(b,p); b.setOnClickListener(v->{if (!busy) click.run();});
        return b;
    }
    private EditText field(String s,int type,int len) {
        TextView title=new TextView(this); title.setText(s); title.setTextColor(INK); title.setTextSize(17);
        title.setTypeface(Typeface.DEFAULT,Typeface.BOLD); title.setPadding(0,dp(12),0,dp(5));
        EditText e=new EditText(this); e.setId(View.generateViewId()); title.setLabelFor(e.getId());
        e.setTextColor(INK); e.setTextSize(18); e.setSingleLine(true); e.setInputType(type);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(len)});
        e.setBackground(tile(WHITE,OUTLINE)); e.setPadding(dp(15),dp(12),dp(15),dp(12));
        e.setMinHeight(dp(56)); e.setSaveEnabled(false);
        if (Build.VERSION.SDK_INT >= 26) e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        actions.addView(title,new LinearLayout.LayoutParams(-1,-2));
        actions.addView(e,new LinearLayout.LayoutParams(-1,-2));
        return e;
    }
    private void hideKeyboard() {
        View focus=getCurrentFocus();
        if (focus!=null) ((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(focus.getWindowToken(),0);
    }
    private void go(Runnable r) { ui.post(()->{if(open){busy=false;r.run();}}); }

    private void pairScreen(String note) {
        layout("pair");
        heading("Set up this entrance device");
        body("For church staff: use the one-time setup code from the attendance console. Do not enter your staff password.");
        EditText setup=field("Device setup code",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS,100);
        button("Connect device",true,()->{
            final String code;
            try { code=GateRules.code(setup.getText().toString()); }
            catch(IllegalArgumentException e){message(e.getMessage());return;}
            hideKeyboard(); setup.setText(""); busy=true; message("Connecting device…");
            io.execute(()->{
                try {
                    JSONObject result=Transport.request("POST",BASE+"/pair",null,new JSONObject().put("setup_code",code));
                    String token=result.getString("device_token");
                    if (!token.matches("[A-Za-z0-9_-]{43}")) throw new IllegalStateException("Invalid credential");
                    JSONObject info=result.getJSONObject("service");
                    JSONObject device=new JSONObject().put("device_token",token)
                        .put("title",safe(info.optString("title","")))
                        .put("location",safe(info.isNull("location")?"":info.optString("location","")));
                    vault.write("device",device.toString());
                    go(()->{credentials=device;home();});
                } catch (Transport.Rejected e) {
                    go(()->message(e.status==400||e.status==401||e.status==403||e.status==409||e.status==410 ?
                        "The setup code is invalid or expired. Ask staff for a new code." :
                        "Couldn’t connect. Ask staff to check this device and the service."));
                } catch (Exception e) { go(()->message("Connection not confirmed. If the code was used, generate a new one.")); }
            });
        });
        mount(); message(note);
    }

    private static String safe(String s) {
        String t=s.replaceAll("[\\p{Cntrl}]"," ").trim();
        return t.length()>140?t.substring(0,140):t;
    }

    private void home() {
        if (credentials == null) { pairScreen(""); return; }
        layout("home");
        heading("Welcome to Prayer Army");
        String title=credentials.optString("title",""); String place=credentials.optString("location","");
        body(title.isEmpty() ? "Church attendance" : title);
        if (!place.isEmpty()) body(place);
        TextView welcome=label("We’re glad you’re here.",17,TEXT,true,false);
        String[] lines={"We’re glad you’re here.","Checking in with family? Use one group check-in.","Need help? Please ask an usher."};
        rotation=new Runnable() {
            int i;
            public void run() { if ("home".equals(screen)) {
                if (!welcome.isAccessibilityFocused()) welcome.setText(lines[++i%lines.length]);
                ui.postDelayed(this,10000);
            } }
        };
        ui.postDelayed(rotation,10000);
        button("Check in",true,this::choose);
        ActivityManager am=(ActivityManager)getSystemService(Context.ACTIVITY_SERVICE);
        if (am.getLockTaskModeState()==ActivityManager.LOCK_TASK_MODE_NONE)
            button("Pin to this screen",false,()->{
                try { startLockTask(); }
                catch (RuntimeException e) { message("Staff can enable screen pinning in the tablet’s settings."); }
            });
        mount();
    }

    private void choose() {
        layout("choose");
        heading("How are you visiting?");
        body("Choose an option to check your attendance in. No account is needed.");
        button("I’m a member",true,()->{category="member";form(false);});
        button("I’m a visitor",false,()->{category="visitor";form(false);});
        button("Back to welcome",false,this::home);
        mount();
    }

    private void startFormTimeout() {
        if (reset!=null) ui.removeCallbacks(reset);
        reset=()->{if ("form".equals(screen) && !busy) {hideKeyboard();home();}};
        ui.postDelayed(reset,90000);
    }

    private void form(boolean invalid) {
        layout("form");
        heading("member".equals(category)?"Member check-in":"Visitor check-in");
        body("member".equals(category)?"Use the phone number registered with the church.":"Enter your details so the church can record your visit.");
        EditText name=field("Full name",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_WORDS|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS,160);
        EditText phone=field("Phone number",InputType.TYPE_CLASS_PHONE,25);
        CheckBox grouped=new CheckBox(this);
        grouped.setText("I’m checking in with family or a group");
        grouped.setTextColor(INK); grouped.setTextSize(17); grouped.setMinHeight(dp(52));
        actions.addView(grouped,new LinearLayout.LayoutParams(-1,-2));
        EditText count=field("People in your group, including you",InputType.TYPE_CLASS_NUMBER,2);
        View countLabel=actions.getChildAt(actions.getChildCount()-2);
        count.setText("1");
        count.setVisibility(View.GONE); countLabel.setVisibility(View.GONE);
        grouped.setOnCheckedChangeListener((button, selected)->{
            count.setVisibility(selected?View.VISIBLE:View.GONE);
            countLabel.setVisibility(selected?View.VISIBLE:View.GONE);
            if (!selected) count.setText("1");
        });
        button("Submit check-in",true,()->{
            final String n,p; final int size;
            try {
                n=GateRules.name(name.getText().toString());
                p=GateRules.phone(phone.getText().toString());
                size=GateRules.group(count.getText().toString().trim());
            } catch(IllegalArgumentException e){message(e.getMessage());return;}
            hideKeyboard();
            final JSONObject next;
            try {
                JSONObject payload=new JSONObject().put("request_id",UUID.randomUUID().toString())
                    .put("kind",category).put("name",n).put("phone",p).put("group_size",size);
                next=new JSONObject().put("time",System.currentTimeMillis()).put("payload",payload);
                vault.write("pending",next.toString());
            } catch (Exception e) {message("Couldn’t prepare check-in safely. Ask the usher for help.");return;}
            pending=next;
            name.setText(""); phone.setText(""); count.setText("");
            send();
        });
        button("Cancel",false,()->{hideKeyboard();home();});
        mount();
        if (invalid) message("This check-in was not saved. Please re-enter your details.");
        startFormTimeout();
    }

    private void send() {
        if (pending==null || credentials==null) return;
        if (GateRules.stale(pending.optLong("time"),System.currentTimeMillis())) {
            try {clearPending();warning("Previous check-in not confirmed","Ask the usher to check the attendance register before trying again.");}
            catch(Exception e){locked("The device couldn’t clear the previous entry. Ask the usher for help.");}
            return;
        }
        layout("sending"); heading("Sending check-in");
        body("Please wait for confirmation before leaving the device.");
        mount();
        busy=true;
        final JSONObject item=pending;
        final String token=credentials.optString("device_token","");
        io.execute(()->{
            try {
                JSONObject receipt=Transport.request("POST",BASE+"/arrivals",token,item.getJSONObject("payload"));
                if (!"Check-in received. Welcome!".equals(receipt.optString("message")))
                    throw new IllegalStateException("Unconfirmed receipt");
                clearPending();
                go(this::success);
            } catch (Transport.Rejected e) {
                String next=GateRules.checkInAction(e.status);
                go(()->{
                    if ("retry".equals(next)) {
                        retryScreen("Check-in couldn’t be confirmed. Ask the usher to retry. It won’t submit a duplicate if the first attempt was saved.");
                        return;
                    }
                    try {
                        if ("pair".equals(next)) {
                            clearState();
                            pairScreen("Connection ended before confirmation. Ask the usher to check the register and reconnect the device.");
                        } else {
                            if (category==null) category=item.getJSONObject("payload").optString("kind","visitor");
                            clearPending();
                            form(true);
                        }
                    } catch (Exception problem) { locked("Device storage could not be updated. Ask the usher for help."); }
                });
            } catch (Exception e) {
                go(()->retryScreen("Check-in couldn’t be confirmed. Ask the usher to retry. It won’t submit a duplicate if the first attempt was saved."));
            }
        });
    }

    private void retryScreen(String note) {
        layout("retry"); heading("Check-in not confirmed"); body(note);
        button("Retry same check-in",true,this::send); mount();
    }
    private void success() {
        layout("success"); heading("You’re checked in");
        body("Thank you. Enjoy the service.");
        button("Next check-in",true,this::home); mount();
        reset=()->{if("success".equals(screen))home();};
        ui.postDelayed(reset,8000);
    }
    private void warning(String title,String note) {
        layout("warning"); heading(title); body(note);
        button("Back to welcome",true,this::home); mount();
    }
    private void locked(String note) {
        layout("locked"); heading("Usher help needed"); body(note);
        button("Reset this device",false,()->new AlertDialog.Builder(this)
            .setMessage("For church staff only. This clears the device connection and any unconfirmed local entry. Check the attendance register before reconnecting.")
            .setNegativeButton("Cancel",null).setPositiveButton("Reset device",(d,w)->{
                try {clearState();pairScreen("");} catch(Exception e){message("Reset failed. Ask staff to clear this app’s data from Android settings.");}
            }).show());
        mount();
    }
}
