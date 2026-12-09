import fs from "node:fs";
import path from "node:path";

// 1. Add USE_BIOMETRIC permission to AndroidManifest.xml
const manifestPath = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, "utf8");
  if (!manifest.includes("android.permission.USE_BIOMETRIC")) {
    manifest = manifest.replace(
      "<application",
      '    <uses-permission android:name="android.permission.USE_BIOMETRIC" />\n    <application',
    );
    fs.writeFileSync(manifestPath, manifest, "utf8");
    console.log("BIOMETRIC_MANIFEST_OK");
  }
}

// 2. Add androidx.biometric dependency to android/app/build.gradle
const gradlePath = "android/app/build.gradle";
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, "utf8");
  if (!gradle.includes("androidx.biometric:biometric")) {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      'dependencies {\n    implementation "androidx.biometric:biometric:1.1.0"',
    );
    fs.writeFileSync(gradlePath, gradle, "utf8");
    console.log("BIOMETRIC_GRADLE_OK");
  }
}

// 3. Find MainActivity.java & write NativeBiometricPlugin.java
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
  console.error("MainActivity.java not found");
  process.exit(1);
}

let mainAct = fs.readFileSync(mainActPath, "utf8");
const pkgMatch = mainAct.match(/^package\s+([^;]+);/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : "com.telecloud.drive";
const pluginPath = path.join(path.dirname(mainActPath), "NativeBiometricPlugin.java");

const pluginJava = `package ${pkgName};

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.Executor;

@CapacitorPlugin(name = "NativeBiometric")
public class NativeBiometricPlugin extends Plugin {

    private static final int ALLOWED_AUTH =
        BiometricManager.Authenticators.BIOMETRIC_STRONG
        | BiometricManager.Authenticators.BIOMETRIC_WEAK
        | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BiometricManager manager = BiometricManager.from(getContext());
        int status = manager.canAuthenticate(ALLOWED_AUTH);
        JSObject ret = new JSObject();
        ret.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        ret.put("code", status);
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        String title = call.getString("title", "TeleCloud Drive আনলক করুন");
        String subtitle = call.getString("subtitle", "ফিঙ্গারপ্রিন্ট বা ফেস লক ব্যবহার করুন");

        FragmentActivity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            Executor executor = ContextCompat.getMainExecutor(activity);
            BiometricPrompt prompt = new BiometricPrompt(activity, executor, new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    super.onAuthenticationSucceeded(result);
                    JSObject ret = new JSObject();
                    ret.put("verified", true);
                    call.resolve(ret);
                }

                @Override
                public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                    super.onAuthenticationError(errorCode, errString);
                    JSObject ret = new JSObject();
                    ret.put("verified", false);
                    ret.put("error", errString.toString());
                    call.resolve(ret);
                }

                @Override
                public void onAuthenticationFailed() {
                    super.onAuthenticationFailed();
                }
            });

            BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setAllowedAuthenticators(ALLOWED_AUTH)
                .build();

            prompt.authenticate(promptInfo);
        });
    }
}
`;
fs.writeFileSync(pluginPath, pluginJava, "utf8");

if (!mainAct.includes("NativeBiometricPlugin.class")) {
  if (mainAct.includes("super.onCreate(savedInstanceState);")) {
    mainAct = mainAct.replace(
      "super.onCreate(savedInstanceState);",
      "registerPlugin(NativeBiometricPlugin.class);\n        super.onCreate(savedInstanceState);",
    );
  } else {
    if (!mainAct.includes("import android.os.Bundle;")) {
      mainAct = mainAct.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;",
      );
    }
    mainAct = mainAct.replace(
      /public class MainActivity extends BridgeActivity\s*\{/,
      `public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(NativeBiometricPlugin.class);\n        super.onCreate(savedInstanceState);\n    }`,
    );
  }
  fs.writeFileSync(mainActPath, mainAct, "utf8");
}
console.log("ANDROID_BIOMETRIC_PATCHED_OK");
