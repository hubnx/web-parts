package com.hubnx.phone;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.MediaStore.MediaColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ShareCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Android's share sheet, and a file's way out of the app, for `share` and `save` in phone.ts: its web views have neither. */
@CapacitorPlugin(name = "Sharing")
public final class SharingPlugin extends Plugin {

    /** The files the page has handed over, by the numbers it was given for them: it never names a place on the phone. */
    private final Map<String, File> handed = new ConcurrentHashMap<>();

    /** Whether they are choosing a place for one. */
    private boolean choosing;

    private File folder() {
        return new File(getContext().getCacheDir(), "handed");
    }

    private File handedOver(PluginCall call) {
        return handed.get(call.getString("id"));
    }

    @Override
    public void load() {
        // Whoever was sent one of these has read it by the time the app starts again.
        delete(folder());
    }

    /** Makes a file, whose bytes then come in pieces. */
    @PluginMethod
    public void begin(PluginCall call) {
        orSayWhy(call, () -> {
            String id = UUID.randomUUID().toString();
            File place = new File(folder(), id);
            Files.createDirectories(place.toPath());
            handed.put(id, new File(place, call.getString("name")));
            call.resolve(new JSObject().put("id", id));
        });
    }

    @PluginMethod
    public void add(PluginCall call) {
        orSayWhy(call, () -> {
            try (OutputStream file = new FileOutputStream(handedOver(call), true)) {
                file.write(Base64.decode(call.getString("bytes"), Base64.DEFAULT));
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        orSayWhy(call, () -> {
            ShareCompat.IntentBuilder sheet = new ShareCompat.IntentBuilder(getActivity()).setType(call.getString("type"));
            String words = Stream.of("text", "url").map(call::getString).filter(part -> part != null && !part.isEmpty()).collect(Collectors.joining("\n"));
            if (!words.isEmpty()) sheet.setText(words);
            JSArray ids = call.getArray("ids");
            for (int at = 0; at < ids.length(); at++) {
                sheet.addStream(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", handed.get(ids.getString(at))));
            }
            Intent shared = sheet.getIntent();
            String title = call.getString("title");
            if (title != null) shared.putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TITLE, title);
            getActivity().startActivity(Intent.createChooser(shared, null));
            call.resolve();
        });
    }

    /** Puts a file in the phone's own library, or where the person says. An app needs no permission for either. */
    @PluginMethod
    public void save(PluginCall call) {
        orSayWhy(call, () -> {
            String type = call.getString("type");
            Uri library = libraryOf(type);
            if (library != null) end(call, file -> putIn(library, type, file));
            else askWhere(call, new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, handedOver(call).getName()));
        });
    }

    /** Asks one question at a time, on the thread its answer comes to: Android would answer only the last of two. */
    private void askWhere(PluginCall call, Intent question) {
        getActivity().runOnUiThread(() -> orSayWhy(call, () -> {
            // Pressed twice, and it is open already.
            if (choosing) {
                end(call, file -> false);
                return;
            }
            startActivityForResult(call, question, "chosen");
            choosing = true;
        }));
    }

    @ActivityCallback
    private void chosen(PluginCall call, ActivityResult result) {
        choosing = false;
        Uri place = result.getResultCode() != Activity.RESULT_OK || result.getData() == null ? null : result.getData().getData();
        getBridge().execute(() -> {
            // The phone ended the app while they chose: its page has begun anew, and the file went with the old one.
            if (call == null || handedOver(call) == null) dropIfEmpty(place);
            else orSayWhy(call, () -> end(call, file -> place != null && putAt(place, file)));
        });
    }

    /** Takes back the document Android made for a file that never came. One that holds anything is their own, which they chose to write over. */
    private void dropIfEmpty(Uri place) {
        ContentResolver phone = getContext().getContentResolver();
        try (AssetFileDescriptor made = place == null ? null : phone.openAssetFileDescriptor(place, "r")) {
            if (made != null && made.getLength() == 0) DocumentsContract.deleteDocument(phone, place);
        } catch (Exception kept) {
            // Whoever keeps it may say no.
        }
    }

    private interface Save {
        boolean isMade(File file) throws Exception;
    }

    /** Ends a save: the page hears whether there is one, and the file it handed over goes, however it went. */
    private void end(PluginCall call, Save save) throws Exception {
        File file = handed.remove(call.getString("id"));
        try {
            call.resolve(new JSObject().put("saved", save.isMade(file)));
        } finally {
            delete(file.getParentFile());
        }
    }

    /** Into the phone's library, where nobody else sees it before it is whole. */
    private boolean putIn(Uri library, String type, File file) throws Exception {
        ContentResolver phone = getContext().getContentResolver();
        ContentValues about = new ContentValues();
        about.put(MediaColumns.DISPLAY_NAME, file.getName());
        about.put(MediaColumns.MIME_TYPE, type);
        about.put(MediaColumns.IS_PENDING, 1);
        try (InputStream from = new FileInputStream(file)) {
            Uri place = phone.insert(library, about);
            if (place == null) throw new IOException("The phone's library takes no " + type);
            copyTo(place, from, () -> phone.delete(place, null, null));
            about.clear();
            about.put(MediaColumns.IS_PENDING, 0);
            if (phone.update(place, about, null, null) == 0) throw new IOException("The phone's library never showed " + file.getName());
        }
        return true;
    }

    /** Where they said: a new document, or one of their own to write over, whose contents come back when the new ones can't all go in. */
    private boolean putAt(Uri place, File file) throws Exception {
        ContentResolver phone = getContext().getContentResolver();
        File kept = File.createTempFile("kept", null, getContext().getCacheDir());
        // Android takes `kept` out of its folder as it opens it: nothing that empties the cache meanwhile can lose it, and it never stays behind.
        try (InputStream from = new FileInputStream(file);
             FileChannel held = FileChannel.open(kept.toPath(), StandardOpenOption.READ, StandardOpenOption.WRITE, StandardOpenOption.DELETE_ON_CLOSE)) {
            try (InputStream old = phone.openInputStream(place)) {
                copy(old, Channels.newOutputStream(held));
            }
            copyTo(place, from, () -> {
                if (held.size() == 0) DocumentsContract.deleteDocument(phone, place);
                else copyTo(place, Channels.newInputStream(held.position(0)), () -> {});
            });
        }
        return true;
    }

    /** Writes it there, whole or not at all. */
    private void copyTo(Uri place, InputStream from, Work takeBack) throws Exception {
        // Emptied as it opens: over a longer one of their own, the end of that would stay.
        try (OutputStream to = getContext().getContentResolver().openOutputStream(place, "wt")) {
            copy(from, to);
        } catch (Exception broken) {
            try {
                takeBack.run();
            } catch (Exception lost) {
                broken.addSuppressed(lost);
            }
            throw broken;
        }
    }

    private static void copy(InputStream from, OutputStream to) throws IOException {
        byte[] piece = new byte[1 << 16];
        for (int size = from.read(piece); size >= 0; size = from.read(piece)) to.write(piece, 0, size);
    }

    /** Where pictures, films and sounds live. Before Android 10 an app needs a permission to put one there, so the person chooses a place. */
    private static Uri libraryOf(String type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
        return switch (type.split("/")[0]) {
            case "image" -> MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            case "video" -> MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            case "audio" -> MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            default -> null;
        };
    }

    private interface Work {
        void run() throws Exception;
    }

    /** Tells the page what went wrong. An exception that got out of a plugin would end the app. */
    private static void orSayWhy(PluginCall call, Work work) {
        try {
            work.run();
        } catch (Exception error) {
            call.reject(error.toString(), error);
        }
    }

    private static void delete(File fileOrFolder) {
        File[] inside = fileOrFolder.listFiles();
        if (inside != null) for (File one : inside) delete(one);
        fileOrFolder.delete();
    }
}
