package com.hizir.mutfak.smoke;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.webkit.WebView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.MultiFormatWriter;
import com.google.zxing.common.BitMatrix;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class HizirSmoke extends Instrumentation {
    private Activity activity;
    private WebView web;
    private String expectedAccountProvider;
    private final StringBuilder notes = new StringBuilder();

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        if (arguments != null) expectedAccountProvider = arguments.getString("expectedAccountProvider");
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Intent intent = new Intent().setClassName("com.hizir.mutfak", "com.hizir.mutfak.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity = startActivitySync(intent);
            runOnMainSync(() -> web = locateWebView(activity.getWindow().getDecorView()));
            if (web == null) throw new IllegalStateException("Application WebView unavailable");
            waitFor("typeof chooseTheme === 'function' && typeof go === 'function'");
            notes.append("PASS Device WebView started with the packaged application\n");
            verifyTheme();
            verifyAccountButtons();
            verifyKitchenCart();
            verifyBarcodeDecoder();
            verifyCameraLaunch();
            result.putString("stream", "\n" + notes);
            finish(Activity.RESULT_OK, result);
        } catch (Exception error) {
            result.putString("stream", "\n" + notes + "FAIL " + error + "\n");
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private static WebView locateWebView(View root) {
        if (root instanceof WebView) return (WebView) root;
        if (root instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) root;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView found = locateWebView(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private String evaluate(String source) throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch ready = new CountDownLatch(1);
        runOnMainSync(() -> web.evaluateJavascript(source, value -> {
            result.set(value);
            ready.countDown();
        }));
        if (!ready.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("WebView response timeout");
        return result.get();
    }

    private void waitFor(String expression) throws Exception {
        waitFor(expression, 7000);
    }

    private void waitFor(String expression, long timeoutMs) throws Exception {
        long end = SystemClock.elapsedRealtime() + timeoutMs;
        do {
            if ("true".equals(evaluate(expression))) return;
            SystemClock.sleep(120);
        } while (SystemClock.elapsedRealtime() < end);
        throw new IllegalStateException("Application condition did not become true");
    }

    private void verifyTheme() throws Exception {
        String old = evaluate("themeChoice");
        try {
            evaluate("go('profile'); chooseTheme('dark')");
            waitFor("document.documentElement.dataset.theme === 'dark'");
            evaluate("chooseTheme('light')");
            waitFor("document.documentElement.dataset.theme === 'light'");
            notes.append("PASS Android WebView applies light and dark themes\n");
        } finally {
            evaluate("chooseTheme(" + old + ")");
        }
    }

    private void verifyKitchenCart() throws Exception {
        evaluate("go('shopping')");
        waitFor("document.querySelector('#kitchen-cart h2')?.textContent === 'Alışveriş sepetim'");
        waitFor("(() => {"
                + "const sample=blank();"
                + "sample.kitchenCart=mergeCartItems(kitchenCart(sample),[{id:'egg',missing:170.5}]);"
                + "const out=completeCartPurchase(sample,[{food:'egg',grams:70.5,expiry:''}],()=> 'fixture');"
                + "return out.stock[0].grams===70.5 && out.kitchenCart.items[0].grams===100;"
                + "})()");
        notes.append("PASS Android WebView shows the cart and handles a partial purchase in a fixture\n");
    }

    private void verifyAccountButtons() throws Exception {
        evaluate("go('profile')");
        waitFor("!document.querySelector('#account-server') && [...document.querySelectorAll('button')]"
                + ".some(b => b.textContent === 'Gmail ile giriş yap') && [...document.querySelectorAll('button')]"
                + ".some(b => b.textContent === 'Outlook ile giriş yap')");
        notes.append("PASS Android shows direct Gmail and Outlook buttons without a server address field\n");
        if (expectedAccountProvider != null) {
            waitFor("connectionReady && connected.providers.includes(" + JSONObject.quote(expectedAccountProvider) + ")", 60000);
            notes.append("PASS Android reaches the account server and finds the expected provider\n");
        }
    }

    private void verifyBarcodeDecoder() throws Exception {
        String expected = "5901234123457";
        BitMatrix code = new MultiFormatWriter().encode(expected, BarcodeFormat.EAN_13, 600, 240);
        Bitmap sample = Bitmap.createBitmap(code.getWidth(), code.getHeight(), Bitmap.Config.ARGB_8888);
        for (int y = 0; y < sample.getHeight(); y++) {
            for (int x = 0; x < sample.getWidth(); x++) {
                sample.setPixel(x, y, code.get(x, y) ? Color.BLACK : Color.WHITE);
            }
        }
        File path = File.createTempFile("hizir-barcode-test-", ".png", activity.getCacheDir());
        try {
            try (FileOutputStream stream = new FileOutputStream(path)) {
                sample.compress(Bitmap.CompressFormat.PNG, 100, stream);
            }
            Class<?> features = Class.forName("com.hizir.mutfak.DeviceFeatures");
            Method decode = features.getDeclaredMethod("readBarcode", File.class);
            decode.setAccessible(true);
            if (!expected.equals(decode.invoke(null, path))) throw new IllegalStateException("Barkod sonucu farklı");
            notes.append("PASS Native EAN-13 decoder reads a controlled image on this phone\n");
        } finally {
            sample.recycle();
            path.delete();
        }
    }

    private void verifyCameraLaunch() throws Exception {
        evaluate("go('scan'); nativeBarcode()");
        boolean visible = false;
        long end = SystemClock.elapsedRealtime() + 6500;
        try {
            do {
                AccessibilityNodeInfo window = getUiAutomation().getRootInActiveWindow();
                if (window != null && window.getPackageName() != null
                        && window.getPackageName().toString().toLowerCase(java.util.Locale.ROOT).contains("camera")) {
                    visible = true;
                    break;
                }
                SystemClock.sleep(220);
            } while (SystemClock.elapsedRealtime() < end);
        } finally {
            runOnMainSync(() -> activity.finishActivity(904));
        }
        if (!visible) throw new IllegalStateException("Camera app window unavailable");
        notes.append("PASS Barcode flow opens the device camera without taking a photo\n");
    }
}
