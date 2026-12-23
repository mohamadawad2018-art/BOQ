import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

let appId = 'com.mohamadawad.boq';
let statusBarBgColor = '#0B1622';
let statusBarStyle = 'DARK';

const capConfigJsonPath = path.join(rootDir, 'capacitor.config.json');
const capConfigTsPath = path.join(rootDir, 'capacitor.config.ts');

if (fs.existsSync(capConfigJsonPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(capConfigJsonPath, 'utf8'));
    if (cfg && typeof cfg.appId === 'string' && cfg.appId.trim()) {
      appId = cfg.appId.trim();
    }
    const sb = cfg?.plugins?.StatusBar;
    if (sb && typeof sb.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(sb.backgroundColor.trim())) {
      statusBarBgColor = sb.backgroundColor.trim();
    } else if (typeof cfg?.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(cfg.backgroundColor.trim())) {
      statusBarBgColor = cfg.backgroundColor.trim();
    }
    if (sb && typeof sb.style === 'string' && sb.style.trim()) {
      statusBarStyle = sb.style.trim().toUpperCase();
    }
  } catch {
    // keep defaults
  }
} else if (fs.existsSync(capConfigTsPath)) {
  try {
    const rawTs = fs.readFileSync(capConfigTsPath, 'utf8');
    const appIdMatch = rawTs.match(/appId\s*:\s*['"]([^'"]+)['"]/);
    if (appIdMatch?.[1]?.trim()) appId = appIdMatch[1].trim();
    const bgMatch = rawTs.match(/backgroundColor\s*:\s*['"](#[0-9a-fA-F]{6})['"]/);
    if (bgMatch?.[1]) statusBarBgColor = bgMatch[1];
    const styleMatch = rawTs.match(/style\s*:\s*['"](DARK|LIGHT)['"]/i);
    if (styleMatch?.[1]) statusBarStyle = styleMatch[1].toUpperCase();
  } catch {
    // keep defaults
  }
}

const useLightStatusIcons = statusBarStyle === 'LIGHT';

// ---------------------------------------------------------------------------
// 1. Update AndroidManifest.xml with Downloads/Storage permissions & <queries>
// ---------------------------------------------------------------------------
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found at:', manifestPath);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

const permissionsToEnsure = [
  {
    name: 'android.permission.READ_EXTERNAL_STORAGE',
    tag: '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  },
  {
    name: 'android.permission.WRITE_EXTERNAL_STORAGE',
    tag: '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  },
  {
    name: 'android.permission.READ_MEDIA_IMAGES',
    tag: '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
  },
  {
    name: 'android.permission.RECORD_AUDIO',
    tag: '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  },
];

for (const perm of permissionsToEnsure) {
  if (!manifest.includes(perm.name)) {
    manifest = manifest.replace('</manifest>', `    ${perm.tag}\n</manifest>`);
  }
}

if (!manifest.includes('<queries>')) {
  const queriesBlock = `    <queries>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/vnd.ms-excel" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="text/html" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/json" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SEND" />
            <data android:mimeType="*/*" />
        </intent>
    </queries>`;
  manifest = manifest.replace('</manifest>', `${queriesBlock}\n</manifest>`);
} else if (!manifest.includes('android.speech.RecognitionService')) {
  const speechQuery = `        <intent>\n            <action android:name="android.speech.RecognitionService" />\n        </intent>\n    </queries>`;
  manifest = manifest.replace('</queries>', speechQuery);
}

if (!manifest.includes('androidx.core.content.FileProvider')) {
  const providerBlock = `        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>`;
  manifest = manifest.replace('</application>', `${providerBlock}\n    </application>`);
}

if (!manifest.includes('boq-open-with-intent')) {
  const openWithIntentFilter = `            <!-- boq-open-with-intent -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/json" />
                <data android:mimeType="application/octet-stream" />
            </intent-filter>`;
  const activityCloseRegex = /(<activity\b[\s\S]*?)(<\/activity>)/;
  if (activityCloseRegex.test(manifest)) {
    manifest = manifest.replace(activityCloseRegex, `$1${openWithIntentFilter}\n        $2`);
  }
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Updated AndroidManifest.xml with storage permissions, Excel queries, and BOQ Open With intent-filter.');

// ---------------------------------------------------------------------------
// 2. Ensure comprehensive res/xml/file_paths.xml for FileProvider
// ---------------------------------------------------------------------------
const filePathsXmlPath = path.join(androidDir, 'app/src/main/res/xml/file_paths.xml');
fs.mkdirSync(path.dirname(filePathsXmlPath), { recursive: true });
const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <files-path name="internal_files" path="." />
    <cache-path name="internal_cache_files" path="." />
    <external-path name="external_files" path="." />
    <external-files-path name="my_images" path="." />
    <external-cache-path name="my_cache_images" path="." />
</paths>
`;
fs.writeFileSync(filePathsXmlPath, filePathsXml, 'utf8');
console.log('Configured res/xml/file_paths.xml.');

// ---------------------------------------------------------------------------
// 3. Patch MainActivity.java with native Downloads saver, FileProvider Excel
//    opener/sharer, and WebView DownloadListener
// ---------------------------------------------------------------------------
const pkgSegments = appId.split('.');
const javaPkgDir = path.join(androidDir, 'app/src/main/java', ...pkgSegments);
fs.mkdirSync(javaPkgDir, { recursive: true });

const mainActivityKtPath = path.join(javaPkgDir, 'MainActivity.kt');
if (fs.existsSync(mainActivityKtPath)) {
  fs.unlinkSync(mainActivityKtPath);
}

const mainActivityJavaPath = path.join(javaPkgDir, 'MainActivity.java');
const mainActivityJava = `package ${appId};

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STORAGE_PERMISSION = 9421;
    private static final int SYSTEM_BAR_COLOR = Color.parseColor("${statusBarBgColor}");
    private static final boolean USE_LIGHT_STATUS_BAR_ICONS = ${useLightStatusIcons ? 'true' : 'false'};
    private static final String APK_META_PREFS = "boq_apk_meta";
    private static final String KEY_LAST_APK_STAMP = "last_apk_stamp";
    private boolean pendingWebViewCacheClear = false;
    private byte[] pendingBytes = null;
    private String pendingFilename = null;
    private String pendingMimeType = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        pendingWebViewCacheClear = clearStaleWebViewServiceWorkerIfUpdated();
        super.onCreate(savedInstanceState);
        configureSystemBars();

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            if (pendingWebViewCacheClear) {
                pendingWebViewCacheClear = false;
                try {
                    webView.clearCache(true);
                } catch (Exception ignored) {
                }
            }
            webView.setBackgroundColor(SYSTEM_BAR_COLOR);
            webView.addJavascriptInterface(new BoqDownloadBridge(), "BOQAndroidNative");
            webView.setDownloadListener(new DownloadListener() {
                @Override
                public void onDownloadStart(
                    String url,
                    String userAgent,
                    String contentDisposition,
                    String mimetype,
                    long contentLength
                ) {
                    if (url != null && url.startsWith("data:")) {
                        handleDataUrlDownload(url, contentDisposition, mimetype);
                    }
                }
            });
        }
    }

    @SuppressWarnings("deprecation")
    private String computeApkInstallStamp() {
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pInfo.getLongVersionCode()
                : pInfo.versionCode;
            String vName = pInfo.versionName != null ? pInfo.versionName : "";
            return vCode + ":" + pInfo.lastUpdateTime + ":" + vName;
        } catch (Exception e) {
            return "";
        }
    }

    private void deleteDirectoryRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteDirectoryRecursively(child);
                }
            }
        }
        try {
            target.delete();
        } catch (Exception ignored) {
        }
    }

    private boolean clearStaleWebViewServiceWorkerIfUpdated() {
        try {
            String currentStamp = computeApkInstallStamp();
            if (currentStamp.isEmpty()) return false;

            SharedPreferences prefs = getSharedPreferences(APK_META_PREFS, MODE_PRIVATE);
            String lastStamp = prefs.getString(KEY_LAST_APK_STAMP, "");
            if (currentStamp.equals(lastStamp)) {
                return false;
            }

            // Clear ONLY stale Service Worker & HTTP/Code caches so updated APK assets load
            // immediately. NEVER touch Local Storage, IndexedDB, or databases.
            String dataDirPath = getApplicationInfo() != null ? getApplicationInfo().dataDir : null;
            if (dataDirPath != null && !dataDirPath.isEmpty()) {
                File dataDir = new File(dataDirPath);
                deleteDirectoryRecursively(new File(dataDir, "app_webview/Default/Service Worker"));
                deleteDirectoryRecursively(new File(dataDir, "app_webview/Service Worker"));
                deleteDirectoryRecursively(new File(dataDir, "app_webview/Default/Cache"));
                deleteDirectoryRecursively(new File(dataDir, "app_webview/Default/Code Cache"));
            }
            File cacheDir = getCacheDir();
            if (cacheDir != null) {
                deleteDirectoryRecursively(new File(cacheDir, "org.chromium.android_webview"));
                deleteDirectoryRecursively(new File(cacheDir, "WebView"));
            }

            prefs.edit().putString(KEY_LAST_APK_STAMP, currentStamp).apply();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applySystemBarAppearance();
        }
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarAppearance() {
        Window window = getWindow();
        if (window == null) return;
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.setStatusBarColor(SYSTEM_BAR_COLOR);
        window.setNavigationBarColor(SYSTEM_BAR_COLOR);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(USE_LIGHT_STATUS_BAR_ICONS);
            controller.setAppearanceLightNavigationBars(USE_LIGHT_STATUS_BAR_ICONS);
        }
    }

    private void configureSystemBars() {
        Window window = getWindow();
        if (window == null) return;

        WindowCompat.setDecorFitsSystemWindows(window, true);
        applySystemBarAppearance();

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(SYSTEM_BAR_COLOR);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomPadding = Math.max(bars.bottom, ime.bottom);
                view.setPadding(bars.left, bars.top, bars.right, bottomPadding);
                view.setBackgroundColor(SYSTEM_BAR_COLOR);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_STORAGE_PERMISSION) {
            if (
                grantResults.length > 0 &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED &&
                pendingBytes != null &&
                pendingFilename != null
            ) {
                byte[] bytesToSave = pendingBytes;
                String nameToSave = pendingFilename;
                String mimeToSave = pendingMimeType;
                pendingBytes = null;
                pendingFilename = null;
                pendingMimeType = null;
                try {
                    saveToDownloadsLegacy(bytesToSave, nameToSave, mimeToSave);
                    showToast("تم حفظ الملف في التنزيلات: " + nameToSave);
                } catch (Exception e) {
                    showToast("تعذر الحفظ في التنزيلات: " + e.getMessage());
                }
            } else {
                pendingBytes = null;
                pendingFilename = null;
                pendingMimeType = null;
            }
        }
    }

    private void showToast(final String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    private String sanitizeFilename(String filename) {
        if (filename == null || filename.trim().isEmpty()) {
            return "BOQ_Export.xlsx";
        }
        String cleaned = filename.trim().replaceAll("[\\\\\\\\/:*?\\"<>|#%&+\\r\\n\\t]+", "_");
        return cleaned.isEmpty() ? "BOQ_Export.xlsx" : cleaned;
    }

    private File writeToExportCache(byte[] bytes, String filename) throws Exception {
        File exportDir = new File(getCacheDir(), "exports");
        if (!exportDir.exists()) {
            exportDir.mkdirs();
        }
        File outFile = new File(exportDir, sanitizeFilename(filename));
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            fos.flush();
        }
        return outFile;
    }

    private Uri saveToDownloadsMediaStore(byte[] bytes, String filename, String mimeType) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return null;
        }
        String safeName = sanitizeFilename(filename);
        String effectiveMime = (mimeType != null && !mimeType.trim().isEmpty())
            ? mimeType.trim()
            : "application/octet-stream";

        ContentResolver resolver = getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
        values.put(MediaStore.Downloads.MIME_TYPE, effectiveMime);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/BOQ");
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri itemUri = resolver.insert(collection, values);
        if (itemUri == null) {
            throw new Exception("MediaStore insert returned null");
        }

        try (OutputStream out = resolver.openOutputStream(itemUri)) {
            if (out == null) {
                throw new Exception("Unable to open output stream for Downloads");
            }
            out.write(bytes);
            out.flush();
        }

        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(itemUri, values, null, null);
        return itemUri;
    }

    @SuppressWarnings("deprecation")
    private File saveToDownloadsLegacy(byte[] bytes, String filename, String mimeType) throws Exception {
        String safeName = sanitizeFilename(filename);
        File downloadsRoot = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        File boqDir = new File(downloadsRoot, "BOQ");
        if (!boqDir.exists() && !boqDir.mkdirs()) {
            boqDir = downloadsRoot;
        }
        if (!boqDir.exists()) {
            boqDir.mkdirs();
        }
        File target = new File(boqDir, safeName);
        try (FileOutputStream fos = new FileOutputStream(target)) {
            fos.write(bytes);
            fos.flush();
        }
        MediaScannerConnection.scanFile(
            this,
            new String[] { target.getAbsolutePath() },
            new String[] { mimeType != null ? mimeType : "*/*" },
            null
        );
        return target;
    }

    private void handleDataUrlDownload(String dataUrl, String contentDisposition, String fallbackMime) {
        try {
            int commaIdx = dataUrl.indexOf(',');
            if (commaIdx <= 0) return;
            String header = dataUrl.substring(5, commaIdx);
            String payload = dataUrl.substring(commaIdx + 1);
            String mimeType = fallbackMime;
            int semiIdx = header.indexOf(';');
            if (semiIdx > 0) {
                mimeType = header.substring(0, semiIdx);
            } else if (!header.isEmpty()) {
                mimeType = header;
            }
            byte[] bytes;
            if (header.contains(";base64")) {
                bytes = Base64.decode(payload, Base64.DEFAULT);
            } else {
                String decoded = URLDecoder.decode(payload, "UTF-8");
                bytes = decoded.getBytes(StandardCharsets.UTF_8);
            }

            String filename = "BOQ_Export.xlsx";
            if (contentDisposition != null && contentDisposition.contains("filename=")) {
                int idx = contentDisposition.indexOf("filename=");
                String rawName = contentDisposition.substring(idx + 9).replace("\\"", "").trim();
                int endSemi = rawName.indexOf(';');
                if (endSemi > 0) rawName = rawName.substring(0, endSemi).trim();
                if (!rawName.isEmpty()) filename = rawName;
            }

            saveBytesToDownloadsWithFallback(bytes, filename, mimeType);
        } catch (Exception e) {
            showToast("تعذر حفظ الملف: " + e.getMessage());
        }
    }

    private JSONObject saveBytesToDownloadsWithFallback(byte[] bytes, String filename, String mimeType) {
        JSONObject result = new JSONObject();
        String safeName = sanitizeFilename(filename);
        String effectiveMime = (mimeType != null && !mimeType.trim().isEmpty())
            ? mimeType.trim()
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        try {
            writeToExportCache(bytes, safeName);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                Uri savedUri = saveToDownloadsMediaStore(bytes, safeName, effectiveMime);
                result.put("ok", true);
                result.put("savedToDownloads", true);
                result.put("uri", savedUri != null ? savedUri.toString() : "");
                result.put("filename", safeName);
                showToast("تم حفظ الملف في التنزيلات (Downloads/BOQ): " + safeName);
                return result;
            }

            if (
                ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                pendingBytes = bytes;
                pendingFilename = safeName;
                pendingMimeType = effectiveMime;
                runOnUiThread(() -> ActivityCompat.requestPermissions(
                    MainActivity.this,
                    new String[] {
                        Manifest.permission.WRITE_EXTERNAL_STORAGE,
                        Manifest.permission.READ_EXTERNAL_STORAGE,
                    },
                    REQ_STORAGE_PERMISSION
                ));
                result.put("ok", true);
                result.put("savedToDownloads", false);
                result.put("pendingPermission", true);
                result.put("filename", safeName);
                return result;
            }

            File savedFile = saveToDownloadsLegacy(bytes, safeName, effectiveMime);
            result.put("ok", true);
            result.put("savedToDownloads", true);
            result.put("path", savedFile.getAbsolutePath());
            result.put("filename", safeName);
            showToast("تم حفظ الملف في التنزيلات (Downloads/BOQ): " + safeName);
            return result;
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("error", e.getMessage());
            } catch (Exception ignored) {
            }
            return result;
        }
    }

    private void launchFileIntent(File cacheFile, String safeName, String effectiveMime, boolean shareChooser) {
        runOnUiThread(() -> {
            try {
                Uri contentUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    cacheFile
                );
                if (!shareChooser) {
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                    viewIntent.setDataAndType(contentUri, effectiveMime);
                    viewIntent.addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK
                    );
                    try {
                        startActivity(viewIntent);
                        return;
                    } catch (Exception ignored) {
                        // No Excel viewer installed; fall through to share chooser
                    }
                }
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(effectiveMime);
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(shareIntent, "فتح أو مشاركة الملف");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(chooser);
            } catch (Exception e) {
                showToast("تعذر فتح أو مشاركة الملف: " + e.getMessage());
            }
        });
    }

    public class BoqDownloadBridge {
        @JavascriptInterface
        public String saveBase64File(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                return saveBytesToDownloadsWithFallback(bytes, filename, mimeType).toString();
            } catch (Exception e) {
                return "{\\"ok\\":false,\\"error\\":\\"" + String.valueOf(e.getMessage()).replace("\\"", "'") + "\\"}";
            }
        }

        @JavascriptInterface
        public String openBase64File(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = sanitizeFilename(filename);
                String effectiveMime = (mimeType != null && !mimeType.trim().isEmpty())
                    ? mimeType.trim()
                    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                File cacheFile = writeToExportCache(bytes, safeName);
                launchFileIntent(cacheFile, safeName, effectiveMime, false);
                return "{\\"ok\\":true}";
            } catch (Exception e) {
                return "{\\"ok\\":false,\\"error\\":\\"" + String.valueOf(e.getMessage()).replace("\\"", "'") + "\\"}";
            }
        }

        @JavascriptInterface
        public String shareBase64File(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = sanitizeFilename(filename);
                String effectiveMime = (mimeType != null && !mimeType.trim().isEmpty())
                    ? mimeType.trim()
                    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                File cacheFile = writeToExportCache(bytes, safeName);
                launchFileIntent(cacheFile, safeName, effectiveMime, true);
                return "{\\"ok\\":true}";
            } catch (Exception e) {
                return "{\\"ok\\":false,\\"error\\":\\"" + String.valueOf(e.getMessage()).replace("\\"", "'") + "\\"}";
            }
        }

        @JavascriptInterface
        public String readContentUri(String uriString) {
            JSONObject res = new JSONObject();
            try {
                if (uriString == null || uriString.trim().isEmpty()) {
                    res.put("ok", false);
                    res.put("error", "مسار الملف فارغ");
                    return res.toString();
                }
                Uri uri = Uri.parse(uriString.trim());
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is == null) {
                        res.put("ok", false);
                        res.put("error", "تعذر فتح محتوى الملف");
                        return res.toString();
                    }
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    byte[] chunk = new byte[16384];
                    int total = 0;
                    int maxBytes = 50 * 1024 * 1024;
                    int nRead;
                    while ((nRead = is.read(chunk, 0, chunk.length)) != -1) {
                        total += nRead;
                        if (total > maxBytes) {
                            res.put("ok", false);
                            res.put("error", "حجم الملف أكبر من الحد المسموح (50 ميجابايت)");
                            return res.toString();
                        }
                        buffer.write(chunk, 0, nRead);
                    }
                    String text = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
                    res.put("ok", true);
                    res.put("text", text);
                    return res.toString();
                }
            } catch (Exception e) {
                try {
                    res.put("ok", false);
                    res.put("error", String.valueOf(e.getMessage()));
                } catch (Exception ignored) {
                }
                return res.toString();
            }
        }
    }
}
`;

fs.writeFileSync(mainActivityJavaPath, mainActivityJava, 'utf8');
console.log('Patched MainActivity.java with BOQAndroidNative bridge, MediaStore Downloads writer, and FileProvider Excel opener.');

// ---------------------------------------------------------------------------
// 4. Replace Android launcher icons with the official BOQ logo
// ---------------------------------------------------------------------------
const androidIconsSrcDir = path.join(rootDir, 'scripts/android-icons');
const resDir = path.join(androidDir, 'app/src/main/res');

if (fs.existsSync(androidIconsSrcDir)) {
  const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  const iconFiles = ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'];

  for (const density of densities) {
    const srcDensityDir = path.join(androidIconsSrcDir, `mipmap-${density}`);
    const destDensityDir = path.join(resDir, `mipmap-${density}`);
    if (!fs.existsSync(srcDensityDir)) continue;
    fs.mkdirSync(destDensityDir, { recursive: true });
    for (const fileName of iconFiles) {
      const srcFile = path.join(srcDensityDir, fileName);
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, path.join(destDensityDir, fileName));
      }
    }
  }

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const bgXmlPath = path.join(valuesDir, 'ic_launcher_background.xml');
  fs.writeFileSync(
    bgXmlPath,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#052F25</color>\n</resources>\n`,
    'utf8'
  );

  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');
  console.log('Configured Android launcher icons (mipmap-* & adaptive #052F25 background).');
}

// ---------------------------------------------------------------------------
// 5. Configure res/values/styles.xml for native dark status bar (#0B1622)
//    so the launch frame and WebView never overlap system bars
// ---------------------------------------------------------------------------
const stylesValuesDir = path.join(resDir, 'values');
fs.mkdirSync(stylesValuesDir, { recursive: true });
const stylesXmlPath = path.join(stylesValuesDir, 'styles.xml');

const styleItemsToEnsure = [
  { name: 'android:statusBarColor', value: statusBarBgColor },
  { name: 'android:navigationBarColor', value: statusBarBgColor },
  { name: 'android:windowBackground', value: statusBarBgColor },
  { name: 'android:windowLightStatusBar', value: useLightStatusIcons ? 'true' : 'false' },
  { name: 'android:windowDrawsSystemBarBackgrounds', value: 'true' },
  { name: 'android:windowTranslucentStatus', value: 'false' },
  { name: 'android:windowTranslucentNavigation', value: 'false' },
];

if (fs.existsSync(stylesXmlPath)) {
  let stylesXml = fs.readFileSync(stylesXmlPath, 'utf8');
  const styleBlockRegex = /(<style[^>]*name="(?:AppTheme\.NoActionBar|AppTheme\.NoActionBarLaunch|AppTheme)"[^>]*>)([\s\S]*?)(<\/style>)/g;
  let patchedAny = false;

  stylesXml = stylesXml.replace(styleBlockRegex, (_full, openTag, body, closeTag) => {
    patchedAny = true;
    let nextBody = body;
    for (const item of styleItemsToEnsure) {
      const escapedName = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const itemRegex = new RegExp(`<item\\s+name="${escapedName}"[^>]*>[\\s\\S]*?<\\/item>`);
      const newItem = `<item name="${item.name}">${item.value}</item>`;
      if (itemRegex.test(nextBody)) {
        nextBody = nextBody.replace(itemRegex, newItem);
      } else {
        nextBody = `${nextBody.replace(/\s*$/, '')}\n        ${newItem}\n    `;
      }
    }
    return `${openTag}${nextBody}${closeTag}`;
  });

  if (patchedAny) {
    fs.writeFileSync(stylesXmlPath, stylesXml, 'utf8');
    console.log(`Updated res/values/styles.xml with statusBarColor=${statusBarBgColor}.`);
  } else {
    console.log('Skipped styles.xml patching (no AppTheme style blocks matched).');
  }
} else {
  const fallbackStylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:statusBarColor">${statusBarBgColor}</item>
        <item name="android:navigationBarColor">${statusBarBgColor}</item>
        <item name="android:windowBackground">${statusBarBgColor}</item>
        <item name="android:windowLightStatusBar">${useLightStatusIcons ? 'true' : 'false'}</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:windowTranslucentStatus">false</item>
        <item name="android:windowTranslucentNavigation">false</item>
    </style>
</resources>
`;
  fs.writeFileSync(stylesXmlPath, fallbackStylesXml, 'utf8');
  console.log(`Created res/values/styles.xml with statusBarColor=${statusBarBgColor}.`);
}

// ---------------------------------------------------------------------------
// 6. Auto-bump Android versionCode & versionName in app/build.gradle so
//    Android always recognizes each CI APK build as a real upgrade
// ---------------------------------------------------------------------------
const appBuildGradlePath = path.join(androidDir, 'app/build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let pkgVersion = '2.2.0';
  const pkgJsonPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        pkgVersion = pkg.version.trim();
      }
    } catch {
      // keep default
    }
  }

  // Minutes since Unix epoch (~29.9M in 2026): strictly > 1, monotonic across builds,
  // and safely below Android's 2,100,000,000 max versionCode.
  const nextVersionCode = Math.max(2, Math.floor(Date.now() / 60000));
  const safeVersionName = pkgVersion.replace(/"/g, '');

  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  const updatedCode = gradle.replace(/\bversionCode\s+\d+/, `versionCode ${nextVersionCode}`);
  const updatedGradle = updatedCode.replace(/\bversionName\s+"[^"]+"/, `versionName "${safeVersionName}"`);

  if (updatedGradle !== gradle) {
    fs.writeFileSync(appBuildGradlePath, updatedGradle, 'utf8');
    console.log(`Updated android/app/build.gradle: versionCode=${nextVersionCode}, versionName="${safeVersionName}".`);
  } else {
    console.log('Skipped app/build.gradle version patch (no matching versionCode/versionName found).');
  }
} else {
  console.log('Skipped app/build.gradle version patch (file not found).');
}

