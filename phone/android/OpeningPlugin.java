package com.hubnx.phone;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.text.TextUtils;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.UUID;

/**
 * The files people open with the app from another one, for `onOpened` in phone.ts. The page reads a copy, as on an iPhone, and
 * never hears the other app's own address, which could be written to lead it to one of this app's files.
 */
@CapacitorPlugin(name = "Opening")
public final class OpeningPlugin extends Plugin {

    private File folder() {
        return new File(getContext().getCacheDir(), "opened");
    }

    @Override
    public void load() {
        // What no page finished reading.
        File[] left = folder().listFiles();
        if (left != null) for (File copy : left) copy.delete();
    }

    /** Capacitor calls this with what started the app too. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        // Begun again from the list of recent apps, or made anew (PageActivity.java), the app gets the old file once more.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        // On a thread of its own: the other app may take its time, and Capacitor has one for all that a page asks.
        new Thread(() -> {
            try {
                Uri file = fileIn(intent);
                if (file == null) return;
                JSObject copy = copyOf(file, intent.getType());
                getBridge().execute(() -> notifyListeners("file", copy, true));
            } catch (RuntimeException unreadable) {
                // Nothing the other app wrote there may end this one.
            }
        }).start();
    }

    /** Only what another app hands out itself: a path, or an address of our own provider, would name one of this app's files. */
    private Uri fileIn(Intent intent) {
        Uri file = switch (String.valueOf(intent.getAction())) {
            case Intent.ACTION_VIEW -> intent.getData();
            case Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            default -> null;
        };
        if (file == null || !ContentResolver.SCHEME_CONTENT.equals(file.getScheme())) return null;
        // Android takes what stands before the last @ for the number of one of the phone's users, and leaves it out.
        String provider = String.valueOf(file.getAuthority());
        provider = provider.substring(provider.lastIndexOf('@') + 1);
        return provider.equals(getContext().getPackageName() + ".fileprovider") ? null : file;
    }

    /** What the page hears: where the copy is and how long, the file's name and its type. The other app may fail to give any of them. */
    private JSObject copyOf(Uri file, String type) {
        ContentResolver phone = getContext().getContentResolver();
        File copy = new File(folder(), UUID.randomUUID().toString());
        try (InputStream theirs = phone.openInputStream(file)) {
            Files.createDirectories(folder().toPath());
            Files.copy(theirs, copy.toPath());
        } catch (Exception broken) {
            // Never half of it: with no copy there, the page learns as it reads that the phone couldn't.
            copy.delete();
        }
        String known = phone.getType(file);
        JSObject about = new JSObject().put("url", Uri.fromFile(copy).toString()).put("size", copy.length()).put("name", "file").put("type", known != null ? known : type != null ? type : "");
        try (Cursor found = phone.query(file, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (found != null && found.moveToFirst() && !TextUtils.isEmpty(found.getString(0))) about.put("name", found.getString(0));
        } catch (RuntimeException unnamed) {
            // A file can do without.
        }
        return about;
    }

    /** The page has read the copy. */
    @PluginMethod
    public void done(PluginCall call) {
        new File(folder(), String.valueOf(Uri.parse(call.getString("url")).getLastPathSegment())).delete();
        call.resolve();
    }
}
