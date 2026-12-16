package app.repositoryhub;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String LOCAL = "appassets.androidplatform.net";
    private static final String START = "https://" + LOCAL + "/assets/index.html";
    private static final String APK_TYPE = "application/vnd.android.package-archive";
    private static final long MAX_APK = 1024L * 1024 * 1024;
    private static final int SOURCE_PERMISSION = 20;
    private static final int SYSTEM_INSTALLER = 21;
    private static final int STATS_FILE = 22;
    private ValueCallback<Uri[]> statsPicker;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private boolean busy;
    private File pending;
    private WebView web;
    private SharedPreferences records;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        records = getSharedPreferences("apk_records", MODE_PRIVATE);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(21, 23, 26));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            var bars = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(21, 23, 26));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        var assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                boolean publishedCatalog = "libralightluda.github.io".equals(uri.getHost())
                        && "/AppHub/catalog-default.json".equals(uri.getPath());
                if (!request.isForMainFrame() && "https".equals(uri.getScheme())
                        && ("api.github.com".equals(uri.getHost()) || publishedCatalog)) return null;
                if ("https".equals(uri.getScheme()) && LOCAL.equals(uri.getHost())
                        && (!request.isForMainFrame() || START.equals(uri.toString()))) {
                    WebResourceResponse response = assets.shouldInterceptRequest(uri);
                    if (response != null) {
                        if (uri.getPath().endsWith(".js")) response.setMimeType("text/javascript");
                        if (uri.getPath().endsWith(".woff2")) response.setMimeType("font/woff2");
                        return response;
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", Collections.emptyMap(), null);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || !request.hasGesture()) return true;
                Uri uri = request.getUrl();
                if (("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                        && uri.getHost() != null && !LOCAL.equals(uri.getHost())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException exception) {
                        notifyPage("웹 주소를 열 브라우저를 찾을 수 없습니다.", false);
                    }
                }
                return true;
            }
        });
        // Only packaged assets can become a document. Public GitHub data is rendered as text.
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (!START.equals(view.getUrl()) || statsPicker != null) return false;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json");
                statsPicker = callback;
                try {
                    startActivityForResult(open, STATS_FILE);
                } catch (ActivityNotFoundException exception) {
                    statsPicker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        web.addJavascriptInterface(new CatalogBridge(), "AppHubAndroid");
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        web.loadUrl(START);
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.appHubResume?.()", null);
    }

    @SuppressWarnings("deprecation")
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == STATS_FILE && statsPicker != null) {
            Uri file = resultCode == RESULT_OK && data != null ? data.getData() : null;
            boolean valid = file != null && "content".equals(file.getScheme())
                    && !(getPackageName() + ".apkfiles").equals(file.getAuthority());
            statsPicker.onReceiveValue(valid ? new Uri[]{file} : null);
            statsPicker = null;
        } else if (requestCode == SOURCE_PERMISSION && pending != null) {
            if (getPackageManager().canRequestPackageInstalls()) showInstaller(pending);
            else finishTransfer("앱 허브의 출처 허용을 켜면 APK를 설치할 수 있습니다.");
        } else if (requestCode == SYSTEM_INSTALLER) {
            finishTransfer(resultCode == RESULT_OK ? "설치가 완료됐습니다." : "");
        }
    }

    @Override protected void onDestroy() {
        if (statsPicker != null) statsPicker.onReceiveValue(null);
        worker.shutdownNow();
        if (web != null) {
            web.removeJavascriptInterface("AppHubAndroid");
            web.destroy();
        }
        super.onDestroy();
    }

    private final class CatalogBridge {
        @JavascriptInterface public boolean copyRepositoryAddress(String address) {
            if (!address.matches("https://github\\.com/[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_.-]{1,100}")) return false;
            ClipboardManager clipboard = getSystemService(ClipboardManager.class);
            if (clipboard == null) return false;
            try {
                clipboard.setPrimaryClip(ClipData.newPlainText("GitHub 저장소", address));
                return true;
            } catch (SecurityException exception) {
                return false;
            }
        }

        @JavascriptInterface public String installed(String key, String expectedPackage, String assetIds) {
            if (!validKey(key)) return "{}";
            String packageId = trackedPackage(key, expectedPackage);
            PackageInfo info = installedInfo(packageId);
            if (info == null) return "{}";
            try {
                JSONObject result = new JSONObject();
                result.put("packageId", info.packageName);
                result.put("versionName", info.versionName);
                result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
                result.put("launchable", getPackageManager().getLaunchIntentForPackage(info.packageName) != null);
                result.put("removable", isUserApp(info));
                JSONArray ids = new JSONArray(assetIds);
                long latest = 0;
                for (int i = 0; i < ids.length(); i++) {
                    latest = Math.max(latest, records.getLong(key + ":asset:" + ids.getString(i), 0));
                }
                result.put("latestVersionCode", latest);
                return result.toString();
            } catch (JSONException exception) {
                return "{}";
            }
        }

        @JavascriptInterface public boolean launch(String packageId) {
            if (!validPackage(packageId)) return false;
            Intent intent = getPackageManager().getLaunchIntentForPackage(packageId);
            if (intent == null) return false;
            try {
                startActivity(intent);
                return true;
            } catch (ActivityNotFoundException | SecurityException exception) {
                return false;
            }
        }

        @JavascriptInterface public boolean requestUninstall(String key, String expectedPackage) {
            if (!validKey(key)) return false;
            String packageId = trackedPackage(key, expectedPackage);
            if (!isUserApp(installedInfo(packageId))) return false;
            try {
                startActivity(new Intent(Intent.ACTION_DELETE, Uri.fromParts("package", packageId, null)));
                return true;
            } catch (ActivityNotFoundException | SecurityException exception) {
                return false;
            }
        }

        @JavascriptInterface public void download(String key, String expectedPackage, String assetId,
                                                  String address, String digest, double size) {
            runOnUiThread(() -> {
                if (busy) return;
                if (!validKey(key) || !assetId.matches("[0-9]{1,20}") || size < 0 || size > MAX_APK
                        || (!expectedPackage.isEmpty() && !validPackage(expectedPackage))
                        || (!digest.isEmpty() && !digest.matches("sha256:[a-f0-9]{64}"))) {
                    finishTransfer("APK 주소 또는 배포 정보가 올바르지 않습니다.");
                    return;
                }
                busy = true;
                worker.execute(() -> {
                    try {
                        File apk = fetchApk(key, expectedPackage, assetId, address, digest, (long) size);
                        runOnUiThread(() -> requestInstall(apk));
                    } catch (IOException | IllegalArgumentException exception) {
                        runOnUiThread(() -> finishTransfer(exception instanceof ApkException
                                ? exception.getMessage() : "APK를 내려받지 못했습니다. 네트워크를 확인하고 다시 시도하세요."));
                    }
                });
            });
        }
    }

    private static boolean validKey(String key) {
        return key.matches("[a-z0-9][a-z0-9-]{0,38}/[a-z0-9_.-]{1,100}");
    }

    private static boolean validPackage(String packageId) {
        return packageId.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+");
    }

    private String trackedPackage(String key, String expectedPackage) {
        return expectedPackage.isEmpty() ? records.getString(key + ":package", "") : expectedPackage;
    }

    private static boolean isUserApp(PackageInfo info) {
        return info != null && info.applicationInfo != null && (info.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) == 0;
    }

    @SuppressWarnings("deprecation")
    private PackageInfo installedInfo(String packageId) {
        if (!validPackage(packageId)) return null;
        try {
            return getPackageManager().getPackageInfo(packageId, 0);
        } catch (PackageManager.NameNotFoundException exception) {
            return null;
        }
    }

    private static boolean trustedUri(URI address, String key, boolean initial) {
        if (!"https".equals(address.getScheme()) || address.getUserInfo() != null || address.getHost() == null
                || address.getPort() != -1 || address.getFragment() != null) return false;
        String host = address.getHost().toLowerCase(Locale.ROOT);
        if (host.equals("github.com")) {
            String path = address.getPath();
            if (path == null || !address.normalize().equals(address) || path.contains("\\")
                    || path.contains("/../") || path.contains("/./") || address.getQuery() != null) return false;
            String lower = path.toLowerCase(Locale.ROOT);
            return lower.startsWith("/" + key + "/releases/download/") && lower.endsWith(".apk");
        }
        return !initial && (host.equals("release-assets.githubusercontent.com")
                || host.equals("objects.githubusercontent.com") || host.equals("github-releases.githubusercontent.com"));
    }

    @SuppressWarnings("deprecation")
    private File fetchApk(String key, String expectedPackage, String assetId, String address, String digest, long size)
            throws IOException {
        URI target = URI.create(address);
        if (!trustedUri(target, key, true)) throw new ApkException("GitHub 릴리스의 APK만 설치할 수 있습니다.");
        File directory = new File(getFilesDir(), "apk");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new ApkException("APK 저장 공간을 열 수 없습니다.");
        if (size > 0 && size > directory.getUsableSpace()) throw new ApkException("APK를 저장할 공간이 부족합니다.");
        File apk = new File(directory, "latest.apk");
        boolean completed = false;
        try {
            downloadBytes(target, key, apk, digest, size);
            PackageInfo archive = getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            if (archive == null || !validPackage(archive.packageName)) throw new ApkException("설치 가능한 APK 파일이 아닙니다.");
            String knownPackage = trackedPackage(key, expectedPackage);
            if (!knownPackage.isEmpty() && !archive.packageName.equals(knownPackage)) {
                throw new ApkException("이 APK의 패키지 이름이 등록된 앱과 다릅니다.");
            }
            long version = PackageInfoCompat.getLongVersionCode(archive);
            PackageInfo current = installedInfo(archive.packageName);
            records.edit().putString(key + ":package", archive.packageName)
                    .putLong(key + ":asset:" + assetId, version).apply();
            if (current != null) {
                long installedVersion = PackageInfoCompat.getLongVersionCode(current);
                if (version < installedVersion) throw new ApkException("설치된 앱보다 이전 APK입니다.");
                if (version == installedVersion) throw new ApkException("같은 빌드가 이미 설치되어 있습니다.");
            }
            completed = true;
            return apk;
        } finally {
            if (!completed) apk.delete();
        }
    }

    private static void downloadBytes(URI target, String key, File apk, String digest, long size) throws IOException {
        for (int redirect = 0; redirect < 6; redirect++) {
            HttpURLConnection connection = (HttpURLConnection) target.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(30000);
            try {
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Missing redirect");
                    target = target.resolve(location);
                    if (!trustedUri(target, key, false)) throw new ApkException("GitHub가 제공하는 다운로드 주소를 확인할 수 없습니다.");
                    continue;
                }
                if (status != 200) throw new IOException("APK HTTP " + status);
                MessageDigest sha;
                try {
                    sha = MessageDigest.getInstance("SHA-256");
                } catch (java.security.NoSuchAlgorithmException exception) {
                    throw new IllegalStateException(exception);
                }
                long bytes = 0;
                try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[32768];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (Thread.currentThread().isInterrupted()) throw new IOException("Interrupted");
                        bytes += count;
                        if (bytes > MAX_APK || (size > 0 && bytes > size)) throw new ApkException("APK 크기가 배포 정보와 다릅니다.");
                        sha.update(buffer, 0, count);
                        output.write(buffer, 0, count);
                    }
                }
                if (bytes == 0 || (size > 0 && bytes != size)) throw new ApkException("APK 다운로드가 끝나기 전에 연결이 끊겼습니다.");
                StringBuilder actual = new StringBuilder("sha256:");
                for (byte value : sha.digest()) actual.append(String.format(Locale.ROOT, "%02x", value & 0xff));
                if (!digest.isEmpty() && !digest.contentEquals(actual)) throw new ApkException("APK 체크섬이 GitHub 릴리스와 일치하지 않습니다.");
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many redirects");
    }

    @SuppressWarnings("deprecation")
    private void requestInstall(File apk) {
        if (isDestroyed() || isFinishing()) return;
        pending = apk;
        if (getPackageManager().canRequestPackageInstalls()) {
            showInstaller(apk);
            return;
        }
        notifyPage("설정에서 앱 허브의 ‘이 출처 허용’을 켜고 돌아오세요.", true);
        try {
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())), SOURCE_PERMISSION);
        } catch (ActivityNotFoundException exception) {
            finishTransfer("Android 설정에서 앱 허브의 알 수 없는 앱 설치 권한을 켜세요.");
        }
    }

    @SuppressWarnings("deprecation")
    private void showInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".apkfiles", apk);
        Intent install = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_RETURN_RESULT, true);
        notifyPage("Android 설치 화면에서 확인하세요.", true);
        try {
            startActivityForResult(install, SYSTEM_INSTALLER);
        } catch (ActivityNotFoundException | SecurityException exception) {
            finishTransfer("Android 설치 화면을 열 수 없습니다.");
        }
    }

    private void finishTransfer(String message) {
        if (pending != null) pending.delete();
        pending = null;
        busy = false;
        notifyPage(message, false);
    }

    private void notifyPage(String message, boolean pending) {
        if (!isDestroyed()) web.evaluateJavascript("window.appHubTransfer?.(" + JSONObject.quote(message) + "," + pending + ")", null);
    }

    private static final class ApkException extends IOException {
        ApkException(String message) { super(message); }
    }
}
