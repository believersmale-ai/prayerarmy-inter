package org.prayerarmy.media;

import android.app.*;
import android.os.*;
import android.content.*;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.text.*;
import android.view.*;
import android.widget.*;

import org.json.*;
import java.io.*;
import java.text.*;
import java.util.*;
import java.util.concurrent.*;
import java.net.URL;
import java.util.regex.Pattern;

public final class MediaActivity extends Activity {
    private static final int PICK=71;
    private static final int PAPER=0xfff7f5ee, WHITE=Color.WHITE, INK=0xff12283b, QUIET=0xff50606d, GOLD=0xff826133;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final MediaApi api=new MediaApi(BuildConfig.ORIGIN);
    private LinearLayout root, body;
    private TextView feedback;
    private JSONObject me;
    private boolean busy=false;
    private long backgroundAt=0;
    interface Job<T>{T run() throws Exception;}
    interface Done<T>{void take(T value) throws Exception;}
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        login("");
    }
    @Override protected void onStop(){super.onStop();backgroundAt=SystemClock.elapsedRealtime();}
    @Override protected void onStart(){
        super.onStart();
        if(me!=null&&backgroundAt>0&&SystemClock.elapsedRealtime()-backgroundAt>5*60*1000){
            me=null; worker.execute(api::logout);login("Session locked after inactivity. Sign in again.");
        }
        backgroundAt=0;
    }
    @Override protected void onDestroy(){worker.shutdownNow();api.clear();super.onDestroy();}
    private int dp(float n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private TextView text(String value,int sp,int color,boolean bold){
        TextView t=new TextView(this);t.setText(value);t.setTextColor(color);t.setTextSize(sp);
        if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;
    }
    private LinearLayout column(){
        LinearLayout c=new LinearLayout(this);c.setOrientation(LinearLayout.VERTICAL);return c;
    }
    private void add(LinearLayout at,View v,int top){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(top);at.addView(v,lp);
    }
    private void shell(String title,String intro){
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(PAPER);
        root=column();root.setPadding(dp(20),dp(18),dp(20),dp(24));scroll.addView(root);
        LinearLayout band=new LinearLayout(this);band.setGravity(Gravity.CENTER_VERTICAL);
        ImageView mark=new ImageView(this);mark.setImageResource(R.drawable.church_mark);mark.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        band.addView(mark,new LinearLayout.LayoutParams(dp(48),dp(48)));
        TextView brand=text("PRAYER ARMY INTERNATIONAL\nMEDIA WORKSPACE",12,GOLD,true);brand.setPadding(dp(12),0,0,0);band.addView(brand);
        root.addView(band);
        add(root,text(title,29,INK,true),18);
        add(root,text(intro,15,QUIET,false),6);
        body=column();add(root,body,18);
        feedback=text("",14,QUIET,false);feedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(root,feedback,12);
        final LinearLayout frame=root;
        scroll.setOnApplyWindowInsetsListener((view,insets)->{
            frame.setPadding(dp(20)+insets.getSystemWindowInsetLeft(),dp(18)+insets.getSystemWindowInsetTop(),
                dp(20)+insets.getSystemWindowInsetRight(),dp(24)+insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(scroll);
        scroll.requestApplyInsets();
    }
    private EditText field(LinearLayout at,String label,String value,int max,int inputType){
        TextView name=text(label,14,INK,true);add(at,name,12);
        EditText e=new EditText(this);e.setId(View.generateViewId());name.setLabelFor(e.getId());
        e.setTextSize(16);e.setInputType(inputType);e.setText(value);e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        e.setSaveEnabled(false);e.setSelectAllOnFocus(false);e.setTextColor(INK);add(at,e,2);return e;
    }
    private String val(EditText e){return e.getText().toString().trim();}
    private Button button(LinearLayout at,String label,Runnable action){
        Button b=new Button(this);b.setAllCaps(false);b.setMinHeight(dp(48));b.setText(label);
        b.setOnClickListener(v->action.run());add(at,b,6);return b;
    }
    private void outcome(String message){if(feedback!=null)feedback.setText(message);}
    private void confirm(String title,String message,Runnable action){
        new AlertDialog.Builder(this).setTitle(title).setMessage(message).setNegativeButton("Cancel",null)
            .setPositiveButton("Confirm",(d,w)->action.run()).show();
    }
    private <T>void execute(String message,Job<T> task,Done<T> done){
        if(busy){outcome("Please wait for the current request.");return;}
        busy=true;outcome(message);
        worker.execute(()->{
            try{
                T result=task.run();
                runOnUiThread(()->{
                    busy=false;
                    if(isFinishing()||isDestroyed())return;
                    try{done.take(result);}catch(Exception e){outcome("The server response could not be displayed.");}
                });
            }catch(Exception e){
                runOnUiThread(()->{
                    busy=false;if(isFinishing()||isDestroyed())return;
                    if(e instanceof MediaApi.Failure &&((MediaApi.Failure)e).status==401 && me!=null){
                        me=null;login("Your staff session ended. Sign in again.");return;
                    }
                    outcome(e instanceof MediaApi.Failure ||e instanceof IOException ? e.getMessage() : "Unable to reach the church server. Check your connection.");
                });
            }
        });
    }
    private void login(String error){
        shell("Media sign-in","Use your named church Media account. Public members and the entrance kiosk are separate.");
        EditText email=field(body,"Email address","",254,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText password=field(body,"Password","",128,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        button(body,"Sign in",()->{
            String user=val(email),pass=password.getText().toString();password.setText("");
            if(user.isEmpty()||pass.isEmpty()){outcome("Enter your email and password.");return;}
            execute("Signing in…",()->api.login(user,pass),account->{me=account;home();});
        });
        outcome(error);
    }
    private void home(){
        shell("Media desk","Manage the church’s broadcast, recordings and published media.");
        button(body,"Broadcast control",this::broadcast);
        button(body,"Sermons and recordings",this::sermons);
        button(body,"Media library",this::library);
        button(body,"Upload a media file",this::pick);
        button(body,"Sign out",()->execute("Signing out…",()->{api.logout();return true;},unused->{me=null;login("Signed out.");}));
        outcome("Signed in as "+(me==null?"Media":me.optString("name","Media")));
    }
    private void backHome(){button(body,"Back to media desk",this::home);}
    private void broadcast(){
        shell("Broadcast control","Manage what the church website shows. This does not start your camera or streaming provider.");
        backHome();
        execute("Loading broadcast…",()->api.object("GET",MediaApi.BROADCAST,null),this::displayBroadcast);
    }
    private void displayBroadcast(JSONObject data){
        body.removeAllViews();
        JSONObject live=data.optJSONObject("broadcast");
        if(live==null){outcome("Broadcast data unavailable.");backHome();return;}
        long revision=data.optLong("revision");
        boolean on=live.optBoolean("isLiveNow");
        add(body,text(on?"LIVE ON WEBSITE":"OFFLINE",16,on?0xff93272d:GOLD,true),2);
        EditText title=field(body,"Service title",live.optString("title"),200,1);
        EditText url=field(body,"YouTube or church video URL",live.optString("url"),2000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText description=field(body,"Short description",live.optString("description"),1500,1);
        EditText status=field(body,"Status note",live.optString("statusNote"),250,1);
        EditText next=field(body,"Next service title",live.optString("nextTitle"),200,1);
        String when=live.optString("nextStart").replace("T"," ");
        if(when.length()>=16)when=when.substring(0,16);
        EditText start=field(body,"Next service (Ghana time, YYYY-MM-DD HH:MM)",when,16,1);
        button(body,"Save broadcast details",()->{
            String date=val(start);
            if(!date.isEmpty()&&!date.matches("\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}")){
                outcome("Enter the date and time as YYYY-MM-DD HH:MM.");return;
            }
            try {
                JSONObject edits=new JSONObject().put("title",val(title)).put("url",val(url)).put("description",val(description))
                    .put("statusNote",val(status)).put("nextTitle",val(next)).put("nextStart",date.isEmpty()?"":date.replace(" ","T")+":00Z");
                execute("Saving broadcast…",()->transmit("save",revision,edits,null),unused->broadcast());
            } catch(Exception e) { outcome("Could not save the broadcast form."); }
        });
        button(body,on?"End website broadcast":"Show as live on website",()->confirm(on?"End website broadcast?":"Set the website live?",
            on?"Visitors will see the offline state. Stop your streaming provider separately."
                :"Confirm the external stream is running. The website will show your saved source as live.",()->
            execute("Updating website status…",()->transmit(on?"stop":"start",revision,null,null),unused->broadcast())));
        if(on)button(body,"End and publish a replay",()->{
            EditText replay=new EditText(this);replay.setHint("Recording URL");
            replay.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
            new AlertDialog.Builder(this).setTitle("Publish replay and end live status")
                .setMessage("Use the recording URL, not the live channel page. The replay will appear in the public sermons.")
                .setView(replay).setNegativeButton("Cancel",null).setPositiveButton("Publish",(dialog,which)->{
                    String link=val(replay);
                    if(link.isEmpty()){outcome("Enter a recording URL.");return;}
                    execute("Publishing replay…",()->transmit("archive",revision,null,link),unused->broadcast());
                }).show();
        });
        button(body,"Reload latest settings",this::broadcast);
        backHome();outcome("");
    }
    private JSONObject transmit(String action,long revision,JSONObject edits,String recording) throws Exception{
        JSONObject body=new JSONObject().put("action",action).put("revision",revision);
        if(edits!=null)body.put("broadcast",edits);
        if(recording!=null)body.put("recording_url",recording);
        return api.object("PUT",MediaApi.BROADCAST,body);
    }
    private void sermons(){
        shell("Sermons & recordings","Add or manage messages shown on the public church site.");
        button(body,"New sermon",()->sermonEditor(new JSONObject()));
        backHome();
        execute("Loading published recordings…",()->(JSONArray)api.call("GET","/api/rest/v1/messages?order=created_at.desc&limit=100",null),rows->{
            if(rows.length()==0)add(body,text("No recordings published yet.",15,QUIET,false),12);
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.optJSONObject(i);if(row!=null)button(body,row.optString("title","Untitled sermon"),()->sermonEditor(row));
            }
            outcome("");
        });
    }
    private void sermonEditor(JSONObject row){
        boolean editing=row.has("id");
        shell(editing?"Edit a sermon":"Publish a sermon","Saved changes go straight to the church’s public archive.");
        EditText title=field(body,"Title",value(row,"title"),200,1);
        EditText speaker=field(body,"Speaker",value(row,"speaker"),120,1);
        EditText category=field(body,"Category",value(row,"category"),60,1);
        EditText description=field(body,"Description",value(row,"description"),4000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        EditText link=field(body,"Recording link",value(row,"link"),2000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText notes=field(body,"Notes link",value(row,"notes_url"),2000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText thumb=field(body,"Thumbnail link",value(row,"thumbnail_url"),2000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText media=field(body,"File URL (optional)",value(row,"media_url"),2000,InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText type=field(body,"File type (audio or video)",value(row,"media_type"),5,1);
        CheckBox feature=new CheckBox(this);feature.setText("Feature this sermon");feature.setChecked(row.optBoolean("is_featured"));add(body,feature,8);
        button(body,editing?"Save sermon changes":"Publish sermon",()->{
            if(val(title).isEmpty()){outcome("Add a title before publishing.");return;}
            if(!val(type).isEmpty()&&!"audio".equals(val(type))&&!"video".equals(val(type))){outcome("File type must be audio or video.");return;}
            confirm(editing?"Save these public changes?":"Publish to the website?",val(title),()->{
                try{
                    JSONObject p=new JSONObject().put("title",val(title)).put("description",val(description)).put("speaker",val(speaker))
                        .put("category",val(category)).put("link",val(link)).put("notes_url",val(notes)).put("thumbnail_url",val(thumb))
                        .put("media_url",val(media)).put("media_type",val(type)).put("is_featured",feature.isChecked());
                    if(editing)p.put("id",row.optString("id"));
                    execute("Saving sermon…",()->api.command(editing?"update_message":"create_message",p),unused->sermons());
                }catch(Exception e){outcome("Could not save the form.");}
            });
        });
        if(editing)button(body,"Delete this sermon",()->confirm("Delete this sermon?","The public archive entry and its comments will be removed.",()->
            execute("Removing sermon…",()->api.command("delete_message",new JSONObject().put("id",row.optString("id"))),unused->sermons())));
        if(editing)button(body,"Review public comments",()->comments(row));
        button(body,"Back to sermons",this::sermons);
    }
    private void comments(JSONObject sermon){
        shell("Sermon comments","Remove public comments only when moderation is needed.");
        button(body,"Back to sermon",()->sermonEditor(sermon));
        execute("Loading comments…",()->(JSONArray)api.call("GET","/api/rest/v1/message_comments?message_id=eq."+Uri.encode(sermon.optString("id"))+"&limit=100",null),rows->{
            if(rows.length()==0)add(body,text("No public comments on this sermon.",15,QUIET,false),9);
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.optJSONObject(i);if(row==null)continue;
                add(body,text(row.optString("name","Comment")+": "+row.optString("comment",""),15,INK,false),10);
                button(body,"Remove comment",()->confirm("Remove this comment?","This action cannot be undone.",()->
                    execute("Removing comment…",()->api.command("delete_comment",new JSONObject().put("id",row.optString("id"))),unused->comments(sermon))));
            }
            outcome("");
        });
    }
    private String value(JSONObject j,String key){return j.isNull(key)?"":j.optString(key,"");}
    private void library(){
        shell("Media library","Uploaded files can be public by URL. Only upload content cleared for publication.");
        button(body,"Upload a media file",this::pick);
        backHome();
        execute("Loading library…",()->{
            JSONObject list=api.object("GET","/api/media",null);
            JSONArray captions=api.object("GET","/api/admin/media-posts",null).optJSONArray("posts");
            JSONArray hidden=api.command("list_hidden_assets",new JSONObject()).optJSONArray("filenames");
            return list.put("posts",captions).put("hidden",hidden);
        },result->{
            JSONArray files=result.optJSONArray("media"),posts=result.optJSONArray("posts"),hidden=result.optJSONArray("hidden");
            int size=files==null?0:Math.min(150,files.length());
            if(size==0)add(body,text("No files found.",15,QUIET,false),9);
            for(int i=0;i<size;i++){
                JSONObject item=files.optJSONObject(i);if(item==null)continue;
                String name=item.optString("filename","");
                JSONObject meta=new JSONObject();
                if(posts!=null)for(int j=0;j<posts.length();j++){
                    JSONObject post=posts.optJSONObject(j);
                    if(post!=null&&name.equals(post.optString("filename"))){meta=post;break;}
                }
                boolean hide=false;
                if(hidden!=null)for(int j=0;j<hidden.length();j++)if(name.equals(hidden.optString(j))){hide=true;break;}
                JSONObject row=meta;boolean state=hide;
                button(body,name+(state?" · Hidden":""),()->mediaDetails(item,row,state));
            }
            outcome("");
        });
    }
    private void mediaDetails(JSONObject item,JSONObject post,boolean hidden) {
        String name=item.optString("filename");
        shell("Media details",name);
        if(item.optBoolean("isUpload")){
            EditText caption=field(body,"Caption",value(post,"caption"),500,1);
            EditText alt=field(body,"Alternative text",value(post,"alt_text"),255,1);
            CheckBox publish=new CheckBox(this);publish.setText("Show in public Media feed");
            publish.setChecked(post.optInt("published",0)==1||post.optBoolean("published"));add(body,publish,8);
            button(body,"Save media details",()->{
                String a=val(caption),b=val(alt);boolean p=publish.isChecked();
                Runnable update=()->execute("Saving…",()->api.object("PUT","/api/admin/media-posts/"+Uri.encode(name),
                    new JSONObject().put("caption",a).put("alt_text",b).put("published",p)),unused->library());
                if(p)confirm("Publish media details?","The caption and file will appear in the public Media feed.",update);else update.run();
            });
            button(body,"Delete uploaded file",()->confirm("Delete media file?","This can break public links and cannot be undone.",()->
                execute("Deleting…",()->api.object("DELETE","/api/media/"+Uri.encode(name),null),unused->library())));
        }
        button(body,hidden?"Unhide from website":"Hide from website",()->confirm(hidden?"Make this file visible again?":"Hide from lists?",
            "This changes website visibility, not access to an existing file URL.",()->
            execute("Updating visibility…",()->api.command(hidden?"unhide_asset":"hide_asset",new JSONObject().put("filename",name)),unused->library())));
        button(body,"Back to media library",this::library);
    }
    private void pick(){
        if(me==null)return;
        new AlertDialog.Builder(this).setTitle("Upload public church media")
            .setMessage("Upload only files that are approved for public viewing. A direct file link may be accessible immediately.")
            .setNegativeButton("Cancel",null).setPositiveButton("Choose file",(d,w)->{
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
                i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*","audio/*"});
                startActivityForResult(i,PICK);
            }).show();
    }
    @Override protected void onActivityResult(int code,int result, Intent data){
        super.onActivityResult(code,result,data);
        if(code!=PICK||result!=RESULT_OK||data==null||me==null)return;
        final Uri uri=data.getData();if(uri==null||!"content".equals(uri.getScheme())){outcome("Choose a media file.");return;}
        execute("Uploading. Keep the app open until it finishes…",()->{
            String name="";long size=-1;
            try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                if(c!=null&&c.moveToFirst()){name=c.getString(0);if(!c.isNull(1))size=c.getLong(1);}
            }
            if(name==null||name.trim().isEmpty())throw new IOException("The selected file has no name");
            name=name.replaceAll("[^A-Za-z0-9_.-]","_");
            String mime=getContentResolver().getType(uri);
            if(mime==null || !mime.matches("(image|video|audio)/[a-z0-9.+-]+"))throw new IOException("Select a supported image, video or audio file");
            try(InputStream in=getContentResolver().openInputStream(uri)){
                if(in==null)throw new IOException("Cannot read the selected file");
                return api.upload(in,name,mime,size);
            }
        },unused->library());
    }
}
