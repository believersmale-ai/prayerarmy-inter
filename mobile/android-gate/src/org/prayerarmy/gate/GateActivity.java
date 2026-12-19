package org.prayerarmy.gate;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.Context;
import android.content.RestrictionsManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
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
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class GateActivity extends Activity {
    private static final int INK=0xff25201c, TEXT=0xff4f463b, CANVAS=0xfffbf9f4, GOLD=0xff674c22,
        OUTLINE=0xffded5c4, WHITE=Color.WHITE, WASH=0xfff1eadb;
    private static final String BASE="/api/church-gate";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private LocalVault vault;
    private final ExecutorService pollIo = Executors.newSingleThreadExecutor();
    private GateWindow active;
    private String configuredCredential;
    private String rejectedCredential;
    private String deviceNote="";
    private static final String VAULT_SLOT="managed_pending";
    private GateWindow formWindow;
    private boolean foreground;
    private boolean unavailable;
    private boolean storageLocked;
    private boolean pollInFlight;
    private int foregroundEpoch;
    private long currentSince;
    private String notice="";
    private final Runnable poll = () -> refresh();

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

    @Override protected void onResume() {
        super.onResume();
        foreground=true;
        foregroundEpoch++;
        active=null;
        currentSince=0;
        if (!storageLocked && !busy) idle("Checking whether attendance is open…");
        schedule(0);
    }

    @Override protected void onPause() {
        foreground=false;
        foregroundEpoch++;
        active=null;
        currentSince=0;
        ui.removeCallbacks(poll);
        if (!storageLocked && !busy) {
            hideKeyboard();
            idle("");
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        open=false;
        ui.removeCallbacksAndMessages(null);
        pollIo.shutdown();
        io.shutdown();
        super.onDestroy();
    }

    private void loadState() {
        try {
            // Remove legacy credential / request storage from any earlier local build.
            vault.delete("device","pending","window_pending");
            String saved=vault.read(VAULT_SLOT);
            pending=saved==null?null:new JSONObject(saved);
            if (pending!=null) {
                pendingWindow();
                if (GateRules.stale(pending.optLong("time"),System.currentTimeMillis())) {
                    clearPending();
                    notice="A previous check-in expired without confirmation. Ask the usher to verify it.";
                }
            }
            idle("Checking whether attendance is open…");
        } catch (Exception e) {
            locked();
        }
    }

    private void clearPending() throws Exception { vault.delete(VAULT_SLOT); pending=null; }

    private GateWindow pendingWindow() throws Exception {
        JSONObject p=pending.getJSONObject("payload");
        return new GateWindow(p.getString("session_id"),p.getString("window_id"));
    }

    private void schedule(long wait) {
        ui.removeCallbacks(poll);
        if (foreground && open && !storageLocked) ui.postDelayed(poll,wait);
    }

    private String managedCredential() {
        if (BuildConfig.LOCAL_FIXTURE) return BuildConfig.FIXTURE_CREDENTIAL;
        try {
            RestrictionsManager manager=(RestrictionsManager)getSystemService(Context.RESTRICTIONS_SERVICE);
            Bundle policy=manager==null?null:manager.getApplicationRestrictions();
            String value=policy==null?null:policy.getString("gate_device_token");
            return value!=null && value.matches("[A-Za-z0-9_-]{43}") ? value : null;
        } catch(RuntimeException e) {return null;}
    }

    private static String deviceMark(String credential) throws Exception {
        return android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256")
            .digest(credential.getBytes(StandardCharsets.UTF_8)),android.util.Base64.NO_WRAP);
    }

    private boolean sameDevice(String credential) throws Exception {
        return credential!=null && deviceMark(credential).equals(pending.optString("device",""));
    }

    private void refresh() {
        if (!foreground || storageLocked) return;
        if (pending!=null && !busy && GateRules.stale(pending.optLong("time"),System.currentTimeMillis())) {
            try {
                clearPending();
                notice="A previous check-in expired without confirmation. Ask the usher to verify it.";
                renderReady();
            } catch(Exception e){locked();return;}
        }
        final String supplied=managedCredential();
        boolean changed=!java.util.Objects.equals(configuredCredential,supplied);
        if (changed) {
            configuredCredential=supplied;
            rejectedCredential=null;
            active=null; currentSince=0;
            if (!busy && ("form".equals(screen)||"choose".equals(screen))) {
                hideKeyboard();
                notice="The device configuration changed. Start a fresh check-in.";
            }
        }
        if (supplied==null || supplied.equals(rejectedCredential)) {
            active=null; currentSince=0;
            deviceNote=supplied==null
                ? "This tablet hasn’t been configured for church attendance. Ask the administrator to set up this device."
                : "This tablet is no longer authorized. Ask the administrator to refresh its access.";
            if (!busy && (!"waiting".equals(screen)||!deviceNote.equals(idleMessage))) {
                hideKeyboard(); idle(deviceNote);
            }
            schedule(5000);
            return;
        }
        if (changed && !busy) idle("Checking whether attendance is open…");
        deviceNote="";
        if (pollInFlight) { schedule(1000); return; }
        pollInFlight=true;
        final int epoch=foregroundEpoch;
        pollIo.execute(()-> {
            GateWindow result=null;
            boolean failed=false, unauthorized=false;
            try {
                JSONObject r=Transport.request("GET",BASE+"/current",supplied,null);
                if (!(r.opt("active") instanceof Boolean)) throw new IllegalStateException("Malformed attendance status");
                if (r.getBoolean("active")) result=new GateWindow(r.getString("session_id"),r.getString("window_id"));
            } catch (Transport.Rejected e) {
                failed=true; unauthorized=e.status==401;
            } catch (Exception e) { failed=true; }
            final GateWindow window=result;
            final boolean networkFailed=failed;
            final boolean disallowed=unauthorized;
            ui.post(()->{
                pollInFlight=false;
                if (!open || !foreground || storageLocked) return;
                if (epoch!=foregroundEpoch || !supplied.equals(managedCredential())) {schedule(0);return;}
                if (disallowed) {rejectedCredential=supplied;schedule(0);return;}
                applyStatus(window,networkFailed);
                schedule(5000);
            });
        });
    }

    private boolean fresh() {
        return foreground && active!=null && configuredCredential!=null
            && !configuredCredential.equals(rejectedCredential) && configuredCredential.equals(managedCredential())
            && !unavailable && SystemClock.elapsedRealtime()-currentSince<=15000;
    }

    private void applyStatus(GateWindow window, boolean failed) {
        GateWindow previous=active;
        boolean wasUnavailable=unavailable;
        active=window;
        unavailable=failed;
        currentSince=SystemClock.elapsedRealtime();
        if (busy || "success".equals(screen)) return;
        if (pending!=null) {
            try {
                if (!sameDevice(configuredCredential) || GateRules.stale(pending.optLong("time"),System.currentTimeMillis())
                    || (!failed && !pendingWindow().equals(window))) {
                    clearPending();
                    notice="A previous check-in wasn't confirmed. Ask the usher to check the register before entering it again.";
                    renderReady();
                    return;
                }
                if (!"retry".equals(screen) || wasUnavailable!=failed || !java.util.Objects.equals(previous,window)) retryScreen();
                return;
            } catch (Exception e) {locked();return;}
        }
        if ("choose".equals(screen)||"form".equals(screen)) {
            if (!fresh() || !window.equals(formWindow)) {
                hideKeyboard();
                notice="Attendance changed before this entry was sent. Re-enter your details when check-in is open.";
                renderReady();
            }
            return;
        }
        if (fresh() && !"home".equals(screen)) home();
        else if (!fresh() && (!"waiting".equals(screen) || wasUnavailable!=failed)) idle("");
        else if (!fresh() && "Checking whether attendance is open…".equals(idleMessage)) idle("");
    }

    private void renderReady() {
        if (fresh()) home(); else idle("");
    }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        if ("form".equals(screen)) startFormTimeout();
    }
    @Override public void onBackPressed() {
        if (busy || "retry".equals(screen)) return;
        if ("form".equals(screen)) { hideKeyboard(); choose(); }
        else if ("choose".equals(screen)||"success".equals(screen)) renderReady();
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

    private String idleMessage="";
    private void idle(String status) {
        if (status.isEmpty() && !deviceNote.isEmpty()) status=deviceNote;
        idleMessage=status;
        layout("waiting");
        heading("Welcome to Prayer Army");
        body(status.isEmpty() ? (unavailable
            ? "Attendance status unavailable. Check the internet connection or ask an usher. Check-in is off until the system responds."
            : "Check-in isn’t open yet. This screen will update when church staff open attendance.") : status);
        body("We’re glad you’re here.");
        mount(); message(notice);
    }

    private void home() {
        if (!fresh()) {idle("");return;}
        layout("home");
        heading("Welcome to Prayer Army");
        body("Church attendance is open.");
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
        button("Check in",true,()->{
            if (!fresh()) {idle("");schedule(0);return;}
            notice="";
            formWindow=active;
            choose();
        });
        ActivityManager am=(ActivityManager)getSystemService(Context.ACTIVITY_SERVICE);
        if (am.getLockTaskModeState()==ActivityManager.LOCK_TASK_MODE_NONE)
            button("Pin to this screen",false,()->{
                try { startLockTask(); }
                catch (RuntimeException e) { message("Staff can enable screen pinning in the tablet’s settings."); }
            });
        mount(); message(notice);
    }

    private void choose() {
        if (!fresh() || !active.equals(formWindow)) {idle("");schedule(0);return;}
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
        if (!fresh() || !active.equals(formWindow)) {idle("");schedule(0);return;}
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
            if (!fresh() || !active.equals(formWindow)) {
                notice="Attendance is no longer available. This entry wasn't sent.";
                idle(""); schedule(0); return;
            }
            final JSONObject next;
            try {
                JSONObject payload=new JSONObject().put("request_id",UUID.randomUUID().toString())
                    .put("session_id",formWindow.session).put("window_id",formWindow.opening)
                    .put("kind",category).put("name",n).put("phone",p).put("group_size",size);
                next=new JSONObject().put("time",System.currentTimeMillis()).put("payload",payload)
                    .put("device",deviceMark(configuredCredential));
                vault.write(VAULT_SLOT,next.toString());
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
        if (pending==null) return;
        try {
            if (GateRules.stale(pending.optLong("time"),System.currentTimeMillis())) {
                clearPending();
                notice="A previous check-in expired without confirmation. Ask the usher to verify it.";
                renderReady();
                return;
            }
            if (!fresh() || !sameDevice(configuredCredential) || !pendingWindow().equals(active)) { retryScreen(); schedule(0); return; }
        } catch (Exception e) { locked(); return; }
        layout("sending"); heading("Sending check-in");
        body("Please wait for confirmation before leaving the device.");
        mount();
        busy=true;
        final JSONObject item=pending;
        final String credential=configuredCredential;
        io.execute(()->{
            try {
                JSONObject receipt=Transport.request("POST",BASE+"/managed-arrivals",credential,item.getJSONObject("payload"));
                if (!"Check-in received. Welcome!".equals(receipt.optString("message")))
                    throw new IllegalStateException("Unconfirmed receipt");
                go(()->{
                    try { clearPending(); }
                    catch (Exception e) {locked();return;}
                    if (foreground) success();
                });
            } catch (Transport.Rejected e) {
                String next=GateRules.checkInAction(e.status);
                go(()->{
                    if ("retry".equals(next)) {
                        if (foreground) retryScreen();
                        schedule(0);
                        return;
                    }
                    try {
                        GateWindow submitted=pendingWindow();
                        if (category==null) category=item.getJSONObject("payload").optString("kind","visitor");
                        clearPending();
                        if ("expired".equals(next)) {
                            active=null;
                            if (e.status==401 && credential.equals(configuredCredential)) rejectedCredential=credential;
                            notice=e.status==401
                                ? "Device access ended. This entry wasn't confirmed. Ask the usher to check the register."
                                : "The service changed or closed. This entry wasn't confirmed. Ask the usher to check the register.";
                            if (foreground) idle("");
                            schedule(0);
                        } else if (foreground && fresh() && submitted.equals(active)) {
                            formWindow=submitted;
                            form(true);
                        } else if (foreground) {
                            notice="This entry wasn't saved.";
                            renderReady();
                        }
                    } catch (Exception problem) { locked(); }
                });
            } catch (Exception e) {
                go(()->{if (foreground) retryScreen(); schedule(0);});
            }
        });
    }

    private void retryScreen() {
        layout("retry"); heading("Check-in not confirmed");
        boolean ready=false;
        try {ready=fresh() && sameDevice(configuredCredential) && pendingWindow().equals(active);}
        catch(Exception e){ locked();return; }
        body(ready
            ? "Ask the usher to retry this same entry. The system won't count it twice if the first attempt was saved."
            : "Waiting for the original attendance window. This entry won’t be sent to a different service.");
        if (ready) button("Retry same check-in",true,this::send);
        else button("Check connection",false,()->schedule(0));
        mount();
    }
    private void success() {
        layout("success"); heading("You’re checked in");
        body("Thank you. Enjoy the service.");
        button("Next check-in",true,this::home); mount();
        reset=()->{if("success".equals(screen))renderReady();};
        ui.postDelayed(reset,8000);
    }
    private void locked() {
        storageLocked=true;
        ui.removeCallbacks(poll);
        layout("locked"); heading("Usher help needed"); body("Secure storage could not be updated.");
        button("Reset this device",false,()->new AlertDialog.Builder(this)
            .setMessage("This clears any unconfirmed local entry. Check the attendance register first.")
            .setNegativeButton("Cancel",null).setPositiveButton("Reset device",(d,w)->{
                try {clearPending(); storageLocked=false; active=null; idle("Checking whether attendance is open…"); schedule(0);}
                catch(Exception e){message("Reset failed. Ask staff to clear this app’s data from Android settings.");}
            }).show());
        mount();
    }
}
