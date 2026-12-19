package org.prayerarmy.media;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;

final class MediaApi {
    static final long MAX_UPLOAD = 100L * 1024 * 1024;
    static final String BROADCAST = "/api/admin/media/broadcast";
    private static final Pattern COOKIE = Pattern.compile("^(admin_session=[a-f0-9]{64})(?:;|$)");
    static final class Failure extends IOException {
        final int status;
        Failure(int status, String message) { super(message); this.status=status; }
    }
    private volatile String session="";
    private final String origin;
    MediaApi(String origin) { this.origin=origin; }
    boolean isSignedIn() { return !session.isEmpty(); }
    void clear() { session=""; }
    private HttpURLConnection connect(String method,String path) throws IOException {
        if(!path.startsWith("/api/") || path.startsWith("//") || path.contains("\\") || path.contains("\r") || path.contains("\n"))
            throw new IOException("Invalid media endpoint");
        HttpURLConnection c=(HttpURLConnection)new URL(origin+path).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(8000); c.setReadTimeout(25000); c.setInstanceFollowRedirects(false);
        c.setUseCaches(false); c.setRequestProperty("Accept","application/json");
        if(!method.equals("GET")) c.setRequestProperty("Origin",origin);
        if(!session.isEmpty()) c.setRequestProperty("Cookie",session);
        return c;
    }
    private Object read(HttpURLConnection c) throws Exception {
        int code=c.getResponseCode();
        InputStream body=code<300?c.getInputStream():c.getErrorStream();
        String text="";
        if(body!=null) try(InputStream in=body; ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192]; int n;
            while((n=in.read(buf))!=-1){
                if(out.size()+n>3*1024*1024)throw new IOException("Server response is too large");
                out.write(buf,0,n);
            }
            text=new String(out.toByteArray(),StandardCharsets.UTF_8);
        }
        if(code>=200&&code<300) {
            if(text.trim().startsWith("[")) return new JSONArray(text);
            return text.trim().isEmpty()?new JSONObject():new JSONObject(text);
        }
        if(code==401) clear();
        String message="Media request failed ("+code+")";
        try {message = new JSONObject(text).optString("error",message);} catch(Exception ignored){}
        throw new Failure(code,message);
    }
    Object call(String method,String route,JSONObject data) throws Exception {
        HttpURLConnection c=connect(method,route);
        try{
            if(data!=null){
                byte[] bytes=data.toString().getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);
                c.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=c.getOutputStream()){out.write(bytes);}
            }
            Object result=read(c);
            if(route.equals("/api/admin/login")){
                String candidate="";
                for(Map.Entry<String,List<String>> entry:c.getHeaderFields().entrySet())if("Set-Cookie".equalsIgnoreCase(entry.getKey()))
                    for(String value:entry.getValue()){
                        Matcher m=COOKIE.matcher(value);if(m.find())candidate=m.group(1);
                    }
                if(candidate.isEmpty())throw new Failure(401,"The server did not create a staff session");
                session=candidate;
            }
            return result;
        }finally{c.disconnect();}
    }
    JSONObject object(String method,String route,JSONObject data) throws Exception {return (JSONObject)call(method,route,data);}
    JSONObject login(String email,String password) throws Exception {
        JSONObject result=object("POST","/api/admin/login",new JSONObject().put("email",email).put("password",password));
        JSONObject user=result.optJSONObject("user");
        if(user==null || !"media".equals(user.optString("role")) || !"account".equals(user.optString("via"))){
            logout();
            throw new Failure(403,"Use your own Prayer Army Media account");
        }
        return user;
    }
    void logout(){try{if(isSignedIn())object("POST","/api/admin/logout",new JSONObject());}catch(Exception ignored){}finally{clear();}}
    JSONObject command(String name,JSONObject payload) throws Exception{
        return object("POST","/api/functions/v1/manage-content",new JSONObject().put("action",name).put("payload",payload));
    }
    JSONObject upload(InputStream in,String filename,String mime,long length) throws Exception {
        if(length<=0||length>MAX_UPLOAD)throw new IOException("Choose one media file up to 100 MB");
        if(!filename.matches("[A-Za-z0-9_.-]{1,120}") || !mime.matches("[a-z0-9/+.-]+"))throw new IOException("Unsupported media file name or type");
        String boundary="PrayerArmyMedia"+UUID.randomUUID().toString().replace("-","");
        byte[] prefix=("--"+boundary+"\r\nContent-Disposition: form-data; name=\"files\"; filename=\""+filename+"\"\r\n"+
            "Content-Type: "+mime+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
        byte[] suffix=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.US_ASCII);
        HttpURLConnection c=connect("POST","/api/upload");
        try {
            c.setDoOutput(true);c.setFixedLengthStreamingMode(prefix.length+length+suffix.length);
            c.setRequestProperty("Content-Type","multipart/form-data; boundary="+boundary);
            try(OutputStream out=c.getOutputStream()){
                out.write(prefix);
                int n;long total=0;byte[] buf=new byte[65536];
                while((n=in.read(buf))!=-1){
                    total+=n;if(total>length||total>MAX_UPLOAD)throw new IOException("File changed during upload");
                    out.write(buf,0,n);
                }
                if(total!=length)throw new IOException("File could not be read completely");
                out.write(suffix);
            }
            return (JSONObject)read(c);
        } finally { c.disconnect(); }
    }
}
