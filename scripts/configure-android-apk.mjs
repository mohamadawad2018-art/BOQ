import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

let appId = 'com.mohamadawad.boq';
const capConfigPath = path.join(rootDir, 'capacitor.config.json');
if (fs.existsSync(capConfigPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
    if (cfg && typeof cfg.appId === 'string' && cfg.appId.trim()) {
      appId = cfg.appId.trim();
    }
  } catch {
    // keep default appId
  }
}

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
];

for (const perm of permissionsToEnsure) {
  if (!manifest.includes(perm.name)) {
    manifest = manifest.replace('</manifest>', `    ${perm.tag}\n</manifest>`);
  }
}

if (!manifest.includes('<queries>')) {
  const queriesBlock = `    <queries>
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

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Updated AndroidManifest.xml with storage permissions and Excel queries.');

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
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_STORAGE_PERMISSION = 9421;
    private byte[] pendingBytes = null;
    private String pendingFilename = null;
    private String pendingMimeType = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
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
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0A311E</color>\n</resources>\n`,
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
  console.log('Configured Android launcher icons (mipmap-* & adaptive #0A311E background).');
}

