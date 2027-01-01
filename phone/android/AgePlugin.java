package com.hubnx.phone;

import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.play.agesignals.*;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import java.lang.ref.WeakReference;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.TimeUnit;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name = "Age")
public final class AgePlugin extends Plugin {
    private static final String DECLINED = "declined";
    // Shared if Android remakes the activity while Play is asking. Only the main thread starts a request.
    private static volatile Task<String> answer = Tasks.forResult(null);
    private Path file;
    private Kept kept;
    private boolean started;

    private record Kept(String value, boolean ask) {}

    private static Kept check(String value, long ageMillis) {
        return switch (value) {
            case "under-13" -> new Kept(value, ageMillis < 0 || ageMillis >= TimeUnit.DAYS.toMillis(90));
            case "13-15", "16-17", "18+", DECLINED -> new Kept(value, false);
            default -> new Kept(null, true);
        };
    }

    // Read before the first page can ask. A refresh changes only what the next launch reads.
    @Override
    public void load() {
        try {
            file = getContext().getNoBackupFilesDir().toPath().resolve("age");
            String raw = Files.exists(file) ? new String(Files.readAllBytes(file), UTF_8) : "";
            kept = check(raw, System.currentTimeMillis() - file.toFile().lastModified());
        } catch (Exception unavailable) {
            kept = new Kept(null, true);
        }
    }

    @Override
    protected void handleOnResume() {
        if (started || !kept.ask()) return;
        started = true;
        if (!answer.isComplete()) return;
        var destination = file;
        try {
            answer = ask().continueWithTask(task -> {
                String value = task.isSuccessful() ? task.getResult() : null;
                if (value == null || destination == null) return Tasks.forResult(value);
                var part = destination.resolveSibling("age.tmp");
                try {
                    Files.write(part, value.getBytes(UTF_8));
                    Files.move(part, destination, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (Exception unavailable) {
                    try { Files.deleteIfExists(part); } catch (Exception ignored) {}
                }
                return Tasks.forResult(value);
            });
        } catch (Exception unavailable) { answer = Tasks.forResult(null); }
    }

    private Task<String> ask() {
        var context = getContext().getApplicationContext();
        if (!"com.android.vending".equals(context.getPackageManager().getInstallerPackageName(context.getPackageName()))) return Tasks.forResult(null);
        var manager = AgeSignalsManagerFactory.create(context);
        var screen = new WeakReference<>(getActivity());
        return manager.getApplicableAgeFeatures(ApplicableAgeFeaturesRequest.builder().build()).onSuccessTask(result -> {
            if (!result.features().contains(ApplicableAgeFeature.MANDATORY_SHARING)) return Tasks.forResult(null);
            var activity = screen.get();
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) return Tasks.forResult(null);
            var request = AgeSignalsAccessRequest.builder().setActivity(activity).build();
            return manager.requestAgeSignalsAccess(request).onSuccessTask(access -> {
                Integer status = access.ageSignalsStatus();
                if (status == null) return Tasks.forResult(null);
                if (status == AgeSignalsStatus.NOT_SHARED) return Tasks.forResult(DECLINED);
                if (status != AgeSignalsStatus.SHARED) return Tasks.forResult(null); // Play handles VERIFICATION_REQUIRED.
                return manager.checkAgeSignals(AgeSignalsRequest.builder().build()).onSuccessTask(range -> {
                    Integer lower = range.ageLower();
                    if (lower == null && range.ageUpper() == null) return Tasks.forResult(null);
                    return Tasks.forResult(lower == null || lower < 13 ? "under-13" : lower < 16 ? "13-15" : lower < 18 ? "16-17" : "18+");
                });
            });
        });
    }

    @PluginMethod
    public void group(PluginCall call) {
        if (kept.value() != null) {
            resolve(call, kept.value());
            return;
        }
        // Let the page's bridge own the pending call. Play can outlive the activity.
        bridge.saveCall(call);
        var waiting = new WeakReference<>(call);
        answer.addOnCompleteListener(task -> {
            var page = waiting.get();
            if (page != null) resolve(page, task.isSuccessful() ? task.getResult() : null);
        });
    }

    private static void resolve(PluginCall call, String value) {
        if (value == null || DECLINED.equals(value)) call.resolve();
        else call.resolve(new JSObject().put("group", value));
    }
}
