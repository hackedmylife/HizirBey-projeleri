package com.hizir.mutfak;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.NotFoundException;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class DeviceFeatures {
    static final int CAPTURE_FOR_FILE = 903;
    static final int CAPTURE_BARCODE = 904;
    private final Activity activity;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private File photoFile;
    private Uri photoUri;
    private TextToSpeech voice;
    private boolean voiceReady;
    private String pendingSpeech;
    private JavaScriptReplyProxy barcodeReply;

    DeviceFeatures(Activity activity) {
        this.activity = activity;
    }

    void attach(WebView web, String home, String origin) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(web, "HizirDevice", Collections.singleton(origin),
                (view, message, source, main, reply) -> {
                    if (!main || !home.equals(view.getUrl())) return;
                    String data = message.getData();
                    if (data == null || data.length() > 9000) return;
                    try {
                        JSONObject input = new JSONObject(data);
                        switch (input.getString("action")) {
                            case "speak": speak(input.getString("text")); break;
                            case "stop": stop(); break;
                            case "barcode":
                                if (barcodeReply != null) return;
                                barcodeReply = reply;
                                if (!openCamera(CAPTURE_BARCODE)) {
                                    barcodeReply = null;
                                    reply.postMessage("");
                                }
                                break;
                            default: break;
                        }
                    } catch (Exception ignored) {}
                });
    }

    boolean openCamera(int request) {
        if (photoFile != null) return false;
        try {
            File directory = new File(activity.getCacheDir(), "camera");
            if (!directory.exists() && !directory.mkdirs()) return false;
            photoFile = File.createTempFile("photo-", ".jpg", directory);
            photoUri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".camera", photoFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
            intent.setClipData(ClipData.newRawUri("photo", photoUri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            activity.startActivityForResult(intent, request);
            return true;
        } catch (Exception error) {
            discard();
            return false;
        }
    }

    private void discard() {
        if (photoFile != null) photoFile.delete();
        photoFile = null;
        photoUri = null;
    }

    Uri finishPhoto(boolean success) {
        if (!success || photoFile == null || photoFile.length() == 0) {
            discard();
            return null;
        }
        Uri result = photoUri;
        photoFile = null;
        photoUri = null;
        return result;
    }

    void finishBarcode(boolean success) {
        JavaScriptReplyProxy reply = barcodeReply;
        barcodeReply = null;
        File file = photoFile;
        photoFile = null;
        photoUri = null;
        if (reply == null) {
            if (file != null) file.delete();
            return;
        }
        worker.execute(() -> {
            String code = "";
            try {
                if (success && file != null) code = readBarcode(file);
            } catch (Exception ignored) {
            } finally {
                if (file != null) file.delete();
            }
            String result = code.matches("[0-9]{8,14}") ? code : "";
            activity.runOnUiThread(() -> {
                if (!activity.isDestroyed()) reply.postMessage(result);
            });
        });
    }

    private static String readBarcode(File file) throws IOException, NotFoundException {
        BitmapFactory.Options size = new BitmapFactory.Options();
        size.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), size);
        BitmapFactory.Options options = new BitmapFactory.Options();
        while (Math.max(size.outWidth, size.outHeight) / Math.max(1, options.inSampleSize) > 2048) {
            options.inSampleSize = Math.max(1, options.inSampleSize) * 2;
        }
        Bitmap image = BitmapFactory.decodeFile(file.getPath(), options);
        if (image == null) throw new IOException("Bitmap unavailable");
        try {
            try {
                return decode(image);
            } catch (NotFoundException error) {
                Matrix rotate = new Matrix();
                rotate.postRotate(90);
                Bitmap turned = Bitmap.createBitmap(image, 0, 0, image.getWidth(), image.getHeight(), rotate, true);
                try { return decode(turned); } finally { turned.recycle(); }
            }
        } finally {
            image.recycle();
        }
    }

    private static String decode(Bitmap image) throws NotFoundException {
        int width = image.getWidth(), height = image.getHeight();
        int[] pixels = new int[width * height];
        image.getPixels(pixels, 0, width, 0, 0, width, height);
        BinaryBitmap data = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(width, height, pixels)));
        return new MultiFormatReader().decode(data, Collections.singletonMap(DecodeHintType.TRY_HARDER, true)).getText();
    }

    private void speak(String text) {
        pendingSpeech = text;
        if (voiceReady) {
            play();
        } else if (voice == null) {
            voice = new TextToSpeech(activity, status -> activity.runOnUiThread(() -> {
                if (activity.isDestroyed() || voice == null) return;
                voiceReady = status == TextToSpeech.SUCCESS
                        && voice.setLanguage(Locale.forLanguageTag("tr-TR")) >= TextToSpeech.LANG_AVAILABLE;
                if (voiceReady) play();
                else {
                    voice.shutdown();
                    voice = null;
                    Toast.makeText(activity, "Türkçe seslendirme kullanılamıyor.", Toast.LENGTH_SHORT).show();
                }
            }));
        }
    }

    private void play() {
        if (pendingSpeech == null) return;
        String text = pendingSpeech;
        pendingSpeech = null;
        voice.stop();
        int limit = TextToSpeech.getMaxSpeechInputLength() - 10;
        for (int begin = 0; begin < text.length(); ) {
            int end = Math.min(begin + limit, text.length());
            if (end < text.length()) {
                int space = text.lastIndexOf(' ', end);
                if (space > begin) end = space + 1;
            }
            voice.speak(text.substring(begin, end), TextToSpeech.QUEUE_ADD, null, "recipe-" + begin);
            begin = end;
        }
    }

    void stop() {
        pendingSpeech = null;
        if (voice != null) voice.stop();
    }

    void close() {
        stop();
        if (voice != null) voice.shutdown();
        voice = null;
        discard();
        worker.shutdownNow();
    }
}
