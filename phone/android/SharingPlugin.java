package com.hubnx.phone;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.MediaStore.MediaColumns;
import android.system.Os;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.annotation.RequiresApi;
import androidx.core.app.ShareCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.util.Locale;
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
            File file = new File(new File(folder(), id), call.getString("name"));
            Files.createDirectories(file.getParentFile().toPath());
            Files.createFile(file.toPath());
            handed.put(id, file);
            call.resolve(new JSObject().put("id", id));
        });
    }

    @PluginMethod
    public void add(PluginCall call) {
        orSayWhy(call, () -> {
            // Never made anew: were it gone, emptied with the cache, what comes now would be half a file.
            try (OutputStream file = Files.newOutputStream(handedOver(call).toPath(), StandardOpenOption.APPEND)) {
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
            for (int at = 0; at < ids.length(); at++) sheet.addStream(readable(handed.get(ids.getString(at))));
            Intent shared = sheet.getIntent();
            String title = call.getString("title");
            if (title != null) shared.putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TITLE, title);
            getActivity().startActivity(Intent.createChooser(shared, null));
            call.resolve();
        });
    }

    /** The address by which another app may read one of ours. */
    private Uri readable(File file) {
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }

    /**
     * Puts a file with the person's downloads, always as a new one: asked for a place, they can name a file of theirs, and a save
     * that broke off would leave them with neither. Before Android 10 an app needs a permission to put one there, so the share
     * sheet takes it, and never says what became of it.
     */
    @PluginMethod
    public void save(PluginCall call) {
        orSayWhy(call, () -> {
            boolean keeps = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
            if (keeps) {
                File file = handed.remove(call.getString("id"));
                try {
                    keep(file);
                } finally {
                    delete(file.getParentFile());
                }
            } else {
                new ShareCompat.IntentBuilder(getActivity()).setType(call.getString("type")).addStream(readable(handedOver(call))).startChooser();
            }
            call.resolve(new JSObject().put("saved", keeps));
        });
    }

    /**
     * Nobody else sees it before it is whole, and Android names it beside one of the same name: "a-list (1).txt". Whatever it is,
     * it goes with the downloads. The phone's collections of pictures, films and sounds each refuse some of their own, a sound
     * recorded as WebM or a playlist, and list what lies with the downloads too.
     */
    @RequiresApi(Build.VERSION_CODES.Q)
    private void keep(File file) throws Exception {
        ContentResolver phone = getContext().getContentResolver();
        String name = file.getName();
        String kind = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        ContentValues about = new ContentValues();
        about.put(MediaColumns.DISPLAY_NAME, name);
        // What this phone takes such an ending for. Told anything else, Android would add an ending of its own to the name.
        about.put(MediaColumns.MIME_TYPE, kind == null ? "application/octet-stream" : kind);
        // Left out, captions would go to the films and a playlist to the music.
        about.put(MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        about.put(MediaColumns.IS_PENDING, 1);
        Uri place = phone.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), about);
        if (place == null) throw new IOException("The phone takes no " + name);
        try {
            try (ParcelFileDescriptor there = phone.openFileDescriptor(place, "w"); OutputStream to = new FileOutputStream(there.getFileDescriptor())) {
                Files.copy(file.toPath(), to);
                // Android takes more than there is room for without a word, and says so only here: on a full card a file cut short
                // was told as saved (tried on Android 16).
                Os.fsync(there.getFileDescriptor());
            }
            about.clear();
            about.put(MediaColumns.IS_PENDING, 0);
            if (phone.update(place, about, null, null) == 0) throw new IOException("The phone never showed " + name);
        } catch (Exception broken) {
            try {
                phone.delete(place, null, null);
            } catch (Exception lost) {
                broken.addSuppressed(lost);
            }
            throw broken;
        }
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
