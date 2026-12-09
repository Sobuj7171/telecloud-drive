import fs from "node:fs";
import path from "node:path";

const manifestPath = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, "utf8");
  const perms = [
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  ];
  for (const perm of perms) {
    const key = perm.match(/android:name="([^"]+)"/)?.[1] || "";
    if (key && !manifest.includes(key)) {
      manifest = manifest.replace("<application", `    ${perm}\n    <application`);
    }
  }
  fs.writeFileSync(manifestPath, manifest, "utf8");
  console.log("MANIFEST_UPDATED_OK");
}

function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === "MainActivity.java") {
      return full;
    }
  }
  return null;
}

const mainActPath = findMainActivity("android/app/src/main/java");
if (!mainActPath) {
  console.error("MainActivity.java not found under android/app/src/main/java");
  process.exit(1);
}

let mainAct = fs.readFileSync(mainActPath, "utf8");
const pkgMatch = mainAct.match(/^package\s+([^;]+);/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : "com.telecloud.drive";
const pluginPath = path.join(path.dirname(mainActPath), "NativeGalleryPlugin.java");

const pluginCode = `package ${pkgName};

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(
    name = "NativeGallery",
    permissions = {
        @Permission(alias = "images", strings = { Manifest.permission.READ_MEDIA_IMAGES }),
        @Permission(alias = "videos", strings = { Manifest.permission.READ_MEDIA_VIDEO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class NativeGalleryPlugin extends Plugin {
    private boolean hasMediaPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            return getPermissionState("images") == PermissionState.GRANTED
                && getPermissionState("videos") == PermissionState.GRANTED;
        }
        return getPermissionState("storage") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void requestMediaPermission(PluginCall call) {
        if (hasMediaPermission()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissionForAliases(new String[]{"images", "videos"}, call, "mediaPermsCallback");
        } else {
            requestPermissionForAlias("storage", call, "mediaPermsCallback");
        }
    }

    @PermissionCallback
    private void mediaPermsCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", hasMediaPermission());
        call.resolve(res);
    }

    @PluginMethod
    public void listRecentMedia(PluginCall call) {
        if (!hasMediaPermission()) {
            call.reject("Media permission not granted");
            return;
        }
        int limit = call.getInt("limit", 30);
        long since = call.getLong("since", 0L);

        List<JSObject> allItems = new ArrayList<>();
        queryCollection(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/jpeg", since, limit, allItems);
        queryCollection(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "video/mp4", since, limit, allItems);

        Collections.sort(allItems, (a, b) -> Long.compare(b.optLong("dateModified", 0), a.optLong("dateModified", 0)));
        if (allItems.size() > limit) allItems = allItems.subList(0, limit);

        JSArray arr = new JSArray();
        for (JSObject item : allItems) arr.put(item);

        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }

    private void queryCollection(Uri collection, String fallbackMime, long since, int limit, List<JSObject> out) {
        String[] projection = new String[]{
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED
        };
        String selection = since > 0 ? MediaStore.MediaColumns.DATE_MODIFIED + " > ?" : null;
        String[] selectionArgs = since > 0 ? new String[]{ String.valueOf(since) } : null;
        String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";

        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor cursor = resolver.query(collection, projection, selection, selectionArgs, sortOrder)) {
            if (cursor == null) return;
            int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME);
            int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE);
            int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE);
            int modCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED);

            int count = 0;
            while (cursor.moveToNext() && count < limit) {
                long id = cursor.getLong(idCol);
                String name = cursor.getString(nameCol);
                String mime = cursor.getString(mimeCol);
                long size = cursor.getLong(sizeCol);
                long mod = cursor.getLong(modCol);
                Uri contentUri = ContentUris.withAppendedId(collection, id);

                JSObject obj = new JSObject();
                obj.put("id", String.valueOf(id));
                obj.put("name", name != null ? name : ("media_" + id));
                obj.put("mimeType", mime != null ? mime : fallbackMime);
                obj.put("size", size);
                obj.put("dateModified", mod);
                obj.put("uri", contentUri.toString());
                out.add(obj);
                count++;
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void readMediaBase64(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uriStr));
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) {
                call.reject("Cannot open media stream");
                return;
            }
            byte[] buf = new byte[16384];
            int len;
            while ((len = in.read(buf)) != -1) out.write(buf, 0, len);
            JSObject res = new JSObject();
            res.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to read media: " + e.getMessage());
        }
    }
}
`;
fs.writeFileSync(pluginPath, pluginCode, "utf8");

if (!mainAct.includes("NativeGalleryPlugin.class")) {
  if (mainAct.includes("super.onCreate(savedInstanceState);")) {
    mainAct = mainAct.replace(
      "super.onCreate(savedInstanceState);",
      "registerPlugin(NativeGalleryPlugin.class);\n        super.onCreate(savedInstanceState);"
    );
  } else {
    if (!mainAct.includes("import android.os.Bundle;")) {
      mainAct = mainAct.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;"
      );
    }
    mainAct = mainAct.replace(
      /public class MainActivity extends BridgeActivity\s*\{/,
      `public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(NativeGalleryPlugin.class);\n        super.onCreate(savedInstanceState);\n    }`
    );
  }
  fs.writeFileSync(mainActPath, mainAct, "utf8");
}
console.log("ANDROID_GALLERY_PATCHED_OK");
