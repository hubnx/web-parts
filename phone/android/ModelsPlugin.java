package com.hubnx.phone;

import ai.onnxruntime.NodeInfo;
import ai.onnxruntime.OnnxJavaType;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import ai.onnxruntime.TensorInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import org.json.JSONArray;

/** Runs ONNX models on Android itself, for `models` in phone.ts, so a web view never has to hold their weights. */
@CapacitorPlugin(name = "Models")
public final class ModelsPlugin extends Plugin {

    /** Every native call runs on this one thread, in the order asked, never on the page's or the app's main thread. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor(work -> {
        Thread thread = new Thread(work, "hubnx-models");
        thread.setDaemon(true);
        return thread;
    });
    /** Open sessions, touched only on `worker`. */
    private final Map<String, OpenSession> sessions = new HashMap<>();
    private OrtEnvironment ort;

    private File cacheRoot() {
        return new File(getContext().getCacheDir(), "models");
    }

    @SuppressWarnings("deprecation")
    private File versionFolder() throws PackageManager.NameNotFoundException {
        PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
        long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
        String name = info.versionName != null ? info.versionName.replaceAll("[^A-Za-z0-9._-]", "_") : "0";
        return new File(cacheRoot(), name + "-" + code + "-" + info.lastUpdateTime);
    }

    @Override
    public void load() {
        try {
            worker.execute(() -> {
                try {
                    String current = versionFolder().getName();
                    File[] cached = cacheRoot().listFiles();
                    if (cached != null) for (File entry : cached) if (!entry.getName().equals(current)) delete(entry);
                } catch (Exception ignored) {
                    // Nothing left from an older version may stop this one from opening.
                }
            });
        } catch (RejectedExecutionException ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        try {
            worker.execute(() -> {
                try {
                    closeAll();
                } catch (Exception ignored) {}
            });
        } catch (RejectedExecutionException ignored) {}
        worker.shutdown();
    }

    @PluginMethod
    public void open(PluginCall call) {
        onWorker(call, () -> {
            String steps = call.getString("steps");
            String stepsBytes = call.getString("stepsBytes");
            if ((steps == null) == (stepsBytes == null)) throw new IllegalArgumentException("Give either steps or stepsBytes");
            TreeMap<String, String> weights = new TreeMap<>();
            JSObject rawWeights = call.getObject("weights");
            if (rawWeights != null) {
                for (Iterator<String> names = rawWeights.keys(); names.hasNext(); ) {
                    String name = plainFileName(names.next());
                    weights.put(name, assetPath(rawWeights.getString(name)));
                }
            }
            File modelFile = prepareModelFiles(steps, stepsBytes, weights);
            OpenSession open = openSession(environment(), modelFile.getPath());
            OrtSession session = open.session();
            String id = null;
            boolean kept = false;
            try {
                Map<String, NodeInfo> infoByName = session.getInputInfo();
                JSArray inputs = new JSArray();
                for (String name : session.getInputNames()) {
                    NodeInfo node = infoByName.get(name);
                    String type = node != null && node.getInfo() instanceof TensorInfo
                        ? typeName(((TensorInfo) node.getInfo()).type)
                        : "unknown";
                    inputs.put(new JSObject().put("name", name).put("type", type));
                }
                JSArray outputs = new JSArray();
                for (String name : session.getOutputNames()) outputs.put(name);
                String newId = UUID.randomUUID().toString();
                sessions.put(newId, open);
                id = newId;
                call.resolve(new JSObject().put("id", id).put("inputs", inputs).put("outputs", outputs));
                kept = true;
            } finally {
                if (!kept) {
                    if (id != null) sessions.remove(id);
                    closeQuietly(open);
                }
            }
        });
    }

    @PluginMethod
    public void run(PluginCall call) {
        onWorker(call, () -> {
            String id = call.getString("id");
            OpenSession open = id != null ? sessions.get(id) : null;
            if (open == null) throw new IllegalStateException("Model is not open");
            JSObject rawInputs = call.getObject("inputs");
            if (rawInputs == null) throw new IllegalArgumentException("Model inputs are missing");
            OrtEnvironment env = environment();
            JSObject outputs = new JSObject();
            Map<String, OnnxTensor> tensors = new LinkedHashMap<>();
            try {
                for (Iterator<String> names = rawInputs.keys(); names.hasNext(); ) {
                    String name = names.next();
                    JSObject one = rawInputs.getJSObject(name);
                    if (one == null) throw new IllegalArgumentException("Input " + name + " is missing");
                    tensors.put(name, toTensor(env, name, one));
                }
                try (OrtSession.Result result = open.session().run(tensors)) {
                    for (Map.Entry<String, OnnxValue> entry : result) outputs.put(entry.getKey(), fromValue(entry.getKey(), entry.getValue()));
                }
            } finally {
                for (OnnxTensor tensor : tensors.values()) closeQuietly(tensor);
            }
            call.resolve(new JSObject().put("outputs", outputs));
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        onWorker(call, () -> {
            String id = call.getString("id");
            if (id != null) {
                OpenSession open = sessions.remove(id);
                if (open == null) throw new IllegalStateException("Model is not open");
                open.close();
            } else {
                closeAll();
            }
            call.resolve();
        });
    }

    /**
     * ONNX Runtime joins a model's steps into faster ones as it opens it. On an ARM processor, the usual one in a phone, 1.28.0 joins steps in
     * 16 bits into a Gelu that it has no code for there ("Failed to find kernel for com.microsoft.Gelu(1)"), and opens nothing; on an Intel or
     * AMD one the same model opens. So that joined step is left out. A name ONNX Runtime doesn't know is ignored without a word, so should
     * another step have no code either, the model is opened with little more than its own steps, and the phone's log says so.
     */
    private static OpenSession openSession(OrtEnvironment env, String path) throws OrtException {
        try {
            return openSession(env, path, OrtSession.SessionOptions.OptLevel.ALL_OPT);
        } catch (OrtException refused) {
            if (refused.getCode() != OrtException.OrtErrorCode.ORT_NOT_IMPLEMENTED) throw refused;
            Log.w("Models", "models.opened_basic", refused);
            try {
                return openSession(env, path, OrtSession.SessionOptions.OptLevel.BASIC_OPT);
            } catch (OrtException again) {
                again.addSuppressed(refused);
                throw again;
            }
        }
    }

    private static OpenSession openSession(OrtEnvironment env, String path, OrtSession.SessionOptions.OptLevel level) throws OrtException {
        OrtSession.SessionOptions options = new OrtSession.SessionOptions();
        OpenSession open = null;
        try {
            options.setOptimizationLevel(level);
            options.addConfigEntry("optimization.disable_specified_optimizers", "GeluFusionL2");
            options.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 2)));
            open = new OpenSession(env.createSession(path, options), options);
            return open;
        } finally {
            if (open == null) closeQuietly(options);
        }
    }

    private OrtEnvironment environment() throws Exception {
        if (ort == null) {
            OrtEnvironment env = OrtEnvironment.getEnvironment();
            env.setTelemetry(false);
            ort = env;
        }
        return ort;
    }

    /** Copies the model and its weights once into one folder per model, so ONNX Runtime finds weights beside the steps. */
    private File prepareModelFiles(String steps, String stepsBytes, TreeMap<String, String> weights) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        String stepsAsset = null;
        byte[] decoded = null;
        String stepsName;
        if (steps != null) {
            stepsAsset = assetPath(steps);
            stepsName = stepsAsset.substring(stepsAsset.lastIndexOf('/') + 1);
            if (stepsName.endsWith(".part")) throw new IllegalArgumentException("Invalid model path: " + steps);
            digest.update(("path\0" + stepsAsset + "\0").getBytes(StandardCharsets.UTF_8));
        } else {
            decoded = Base64.decode(stepsBytes, Base64.DEFAULT);
            stepsName = "model.onnx";
            digest.update("bytes\0".getBytes(StandardCharsets.UTF_8));
            digest.update(decoded);
            digest.update((byte) 0);
        }
        if (weights.containsKey(stepsName)) throw new IllegalArgumentException("Weight name collides with model file: " + stepsName);
        for (Map.Entry<String, String> weight : weights.entrySet()) {
            digest.update((weight.getKey() + "\0" + weight.getValue() + "\0").getBytes(StandardCharsets.UTF_8));
        }
        File folder = new File(versionFolder(), hexOf(digest.digest()));
        Files.createDirectories(folder.toPath());
        File modelFile = new File(folder, stepsName);
        if (stepsAsset != null) {
            String asset = stepsAsset;
            writeOnce(modelFile, part -> copyAsset(asset, part));
        } else {
            byte[] raw = decoded;
            writeOnce(modelFile, part -> Files.write(part.toPath(), raw));
        }
        for (Map.Entry<String, String> weight : weights.entrySet()) {
            writeOnce(new File(folder, weight.getKey()), part -> copyAsset(weight.getValue(), part));
        }
        return modelFile;
    }

    private void copyAsset(String asset, File part) throws Exception {
        try (InputStream from = getContext().getAssets().open(asset)) {
            Files.copy(from, part.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
    }

    /** Each copy writes its own `.part` file and renames it once whole, so a file with its real name is never half-copied. */
    private static void writeOnce(File target, FileWork writePart) throws Exception {
        if (target.isFile()) return;
        File part = File.createTempFile("part-", ".part", target.getParentFile());
        boolean moved = false;
        try {
            writePart.write(part);
            Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
            moved = true;
        } finally {
            if (!moved) part.delete();
        }
    }

    private static OnnxTensor toTensor(OrtEnvironment env, String name, JSObject one) throws Exception {
        OnnxJavaType javaType = javaTypeOf(one.getString("type"));
        JSONArray dimsArray = one.optJSONArray("dims");
        if (dimsArray == null) throw new IllegalArgumentException("Input " + name + " has no dims");
        long[] dims = new long[dimsArray.length()];
        for (int i = 0; i < dims.length; i++) {
            dims[i] = dimsArray.getLong(i);
            if (dims[i] < 0) throw new IllegalArgumentException("Negative dimension in " + name);
        }
        String encoded = one.getString("bytes");
        if (encoded == null) throw new IllegalArgumentException("Input " + name + " has no bytes");
        byte[] raw = Base64.decode(encoded, Base64.DEFAULT);
        ByteBuffer buffer = ByteBuffer.allocateDirect(raw.length).order(ByteOrder.nativeOrder());
        buffer.put(raw);
        buffer.rewind();
        return OnnxTensor.createTensor(env, buffer, dims, javaType);
    }

    private static JSObject fromValue(String name, OnnxValue value) {
        if (!(value instanceof OnnxTensor)) throw new IllegalStateException("Unsupported output value for " + name + ": " + value.getType());
        OnnxTensor tensor = (OnnxTensor) value;
        TensorInfo info = tensor.getInfo();
        String type = supportedTypeName(info.type);
        ByteBuffer raw = tensor.getByteBuffer().duplicate();
        raw.rewind();
        byte[] bytes = new byte[raw.remaining()];
        raw.get(bytes);
        JSArray dims = new JSArray();
        for (long dim : info.getShape()) dims.put(dim);
        return new JSObject().put("type", type).put("dims", dims).put("bytes", Base64.encodeToString(bytes, Base64.NO_WRAP));
    }

    private static OnnxJavaType javaTypeOf(String type) {
        if ("float32".equals(type)) return OnnxJavaType.FLOAT;
        if ("float16".equals(type)) return OnnxJavaType.FLOAT16;
        throw new IllegalArgumentException("Unsupported tensor type: " + type);
    }

    private static String supportedTypeName(OnnxJavaType type) {
        if (type == OnnxJavaType.FLOAT) return "float32";
        if (type == OnnxJavaType.FLOAT16) return "float16";
        throw new IllegalArgumentException("Unsupported tensor type: " + typeName(type));
    }

    private static String typeName(OnnxJavaType type) {
        if (type == null) return "unknown";
        return switch (type) {
            case FLOAT -> "float32";
            case DOUBLE -> "float64";
            default -> type.name().toLowerCase(Locale.ROOT);
        };
    }

    /** A plain path under the pages' own folder (`public`), with no `..`. */
    private static String assetPath(String place) {
        if (place == null) throw new IllegalArgumentException("Model path is missing");
        String stripped = place.startsWith("/") ? place.substring(1) : place;
        if (stripped.isEmpty() || stripped.startsWith("/") || stripped.endsWith("/")
            || stripped.indexOf('\\') >= 0 || stripped.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("Invalid model path: " + place);
        }
        for (String part : stripped.split("/", -1)) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)) throw new IllegalArgumentException("Invalid model path: " + place);
        }
        return "public/" + stripped;
    }

    /** A plain file name, with no folder separators or `.part` suffix. */
    private static String plainFileName(String name) {
        if (name == null || name.isEmpty() || ".".equals(name) || "..".equals(name) || name.endsWith(".part")
            || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("Invalid weight name: " + name);
        }
        return name;
    }

    private void closeAll() throws Exception {
        List<OpenSession> open = new ArrayList<>(sessions.values());
        sessions.clear();
        Exception first = null;
        for (OpenSession one : open) {
            try {
                one.close();
            } catch (Exception broken) {
                if (first == null) first = broken;
                else first.addSuppressed(broken);
            }
        }
        if (first != null) throw first;
    }

    /** Keeps a session's options alive until the session itself is closed, as ONNX Runtime asks. */
    private record OpenSession(OrtSession session, OrtSession.SessionOptions options) implements AutoCloseable {
        @Override
        public void close() throws Exception {
            Throwable first = null;
            try {
                session.close();
            } catch (Throwable broken) {
                first = broken;
            }
            try {
                options.close();
            } catch (Throwable broken) {
                if (first == null) first = broken;
                else first.addSuppressed(broken);
            }
            if (first instanceof Error) throw (Error) first;
            if (first instanceof Exception) throw (Exception) first;
        }
    }

    private static void closeQuietly(AutoCloseable one) {
        try {
            one.close();
        } catch (Exception ignored) {}
    }

    private interface Work {
        void run() throws Exception;
    }

    private interface FileWork {
        void write(File part) throws Exception;
    }

    private void onWorker(PluginCall call, Work work) {
        try {
            worker.execute(() -> {
                try {
                    work.run();
                } catch (OutOfMemoryError error) {
                    String words = error.getMessage();
                    String message = words == null || words.isEmpty()
                        ? "out of memory"
                        : words.toLowerCase(Locale.ROOT).startsWith("out of memory") ? words : "out of memory: " + words;
                    call.reject(message);
                } catch (Exception error) {
                    String words = error.getMessage();
                    call.reject(words != null && !words.isEmpty() ? words : error.toString(), error);
                }
            });
        } catch (RejectedExecutionException stopped) {
            call.reject("The model runner has closed", stopped);
        }
    }

    private static String hexOf(byte[] bytes) {
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte one : bytes) hex.append(String.format(Locale.ROOT, "%02x", one & 0xff));
        return hex.toString();
    }

    private static void delete(File fileOrFolder) {
        File[] inside = fileOrFolder.listFiles();
        if (inside != null) for (File one : inside) delete(one);
        fileOrFolder.delete();
    }
}
