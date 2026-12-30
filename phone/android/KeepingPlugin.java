package com.hubnx.phone;

import android.net.Uri;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/** Files of the app's own, for `kept` in phone.ts: inside getFilesDir(), which Android never clears on its own. */
@CapacitorPlugin(name = "Keeping")
public final class KeepingPlugin extends Plugin {

    /** 1 to 120 letters, digits, `-`, `_` or `.`, never beginning with a dot, so no name leads out of the folder. */
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}");
    /** Hidden files being written, by the ids handed to the page: two writes under one name never touch each other. */
    private final Map<String, File> writing = new ConcurrentHashMap<>();

    private File folder() { return new File(getContext().getFilesDir(), "kept"); }

    private static String checkedName(String name) {
        if (name == null || !NAME.matcher(name).matches()) throw new IllegalArgumentException("Invalid file name");
        return name;
    }

    @Override
    public void load() {
        // Hidden files left behind by a write that broke off go at the app's next start.
        File[] inside = folder().listFiles();
        if (inside != null) for (File one : inside) if (one.getName().startsWith(".")) one.delete();
    }

    /** Makes a hidden file in the same folder, whose bytes then come in pieces. */
    @PluginMethod
    public void begin(PluginCall call) {
        orSayWhy(call, () -> {
            String id = UUID.randomUUID().toString();
            File dir = folder();
            Files.createDirectories(dir.toPath());
            File part = new File(dir, "." + id);
            Files.createFile(part.toPath());
            writing.put(id, part);
            call.resolve(new JSObject().put("id", id));
        });
    }

    @PluginMethod
    public void add(PluginCall call) {
        orSayWhy(call, () -> {
            String id = call.getString("id"), encoded = call.getString("bytes");
            File part = id != null ? writing.get(id) : null;
            if (part == null || encoded == null) throw new IllegalArgumentException("No such write, or missing bytes");
            try (OutputStream out = Files.newOutputStream(part.toPath(), StandardOpenOption.APPEND)) {
                out.write(Base64.decode(encoded, Base64.DEFAULT));
            } catch (Exception broken) {
                writing.remove(id);
                part.delete();
                throw broken;
            }
            call.resolve();
        });
    }

    /** Stores the hidden file for good, then puts it in the old one's place in one step. */
    @PluginMethod
    public void end(PluginCall call) {
        orSayWhy(call, () -> {
            String id = call.getString("id");
            File part = id != null ? writing.remove(id) : null;
            if (part == null) throw new IllegalStateException("No such write");
            boolean moved = false;
            try {
                String name = checkedName(call.getString("name"));
                File dir = folder();
                // Open without creating: if load() cleared hidden files meanwhile, this fails instead of replacing the saved file with an empty one.
                try (FileChannel out = FileChannel.open(part.toPath(), StandardOpenOption.WRITE)) { out.force(true); }
                Files.move(part.toPath(), new File(dir, name).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                moved = true;
                try (FileChannel synced = FileChannel.open(dir.toPath(), StandardOpenOption.READ)) { synced.force(true); } catch (IOException ignored) {}
            } finally {
                if (!moved) part.delete();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void drop(PluginCall call) {
        orSayWhy(call, () -> {
            String id = call.getString("id");
            File part = id != null ? writing.remove(id) : null;
            if (part != null) part.delete();
            call.resolve();
        });
    }

    @PluginMethod
    public void list(PluginCall call) {
        orSayWhy(call, () -> {
            File dir = folder();
            if (!dir.exists()) { call.resolve(new JSObject().put("files", new JSArray())); return; }
            File[] inside = dir.listFiles();
            if (inside == null) throw new IOException("Could not read kept folder");
            Arrays.sort(inside, Comparator.comparing(File::getName));
            JSArray files = new JSArray();
            for (File one : inside) {
                if (!one.getName().startsWith(".") && one.isFile()) {
                    files.put(new JSObject().put("name", one.getName()).put("size", one.length()).put("changed", one.lastModified()));
                }
            }
            call.resolve(new JSObject().put("files", files));
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        orSayWhy(call, () -> {
            File file = new File(folder(), checkedName(call.getString("name")));
            if (!file.isFile()) { call.resolve(); return; }
            call.resolve(new JSObject().put("url", Uri.fromFile(file).toString()).put("size", file.length()));
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        orSayWhy(call, () -> {
            Files.deleteIfExists(new File(folder(), checkedName(call.getString("name"))).toPath());
            call.resolve();
        });
    }

    private interface Work { void run() throws Exception; }

    /** Tells the page what went wrong. An exception that got out of a plugin would end the app. */
    private static void orSayWhy(PluginCall call, Work work) {
        try { work.run(); } catch (Exception error) { call.reject(error.toString(), error); }
    }
}
