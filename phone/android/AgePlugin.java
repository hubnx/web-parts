package com.hubnx.phone;

import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.play.agesignals.*;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name = "Age")
public final class AgePlugin extends Plugin {
    private static final String DECLINED = "declined";
    // Shared if Android remakes the activity while Play is asking. Only the main thread starts a request.
    private static volatile Task<String> answer = Tasks.forResult(null);
    private boolean started;

    @Override
    protected void handleOnResume() {
        if (started) return;
        started = true;
        if (!answer.isComplete()) return;
        try {
            var file = getContext().getNoBackupFilesDir().toPath().resolve("age");
            if (Files.exists(file)) {
                answer = Tasks.forResult(new String(Files.readAllBytes(file), UTF_8));
                return;
            }
            answer = ask().onSuccessTask(value -> {
                if (value == null) return Tasks.forResult(null);
                var part = file.resolveSibling("age.tmp");
                try {
                    Files.write(part, value.getBytes(UTF_8));
                    Files.move(part, file, StandardCopyOption.ATOMIC_MOVE);
                } catch (java.io.IOException unavailable) { Files.deleteIfExists(part); }
                return Tasks.forResult(value);
            });
        } catch (Exception unavailable) { answer = Tasks.forResult(null); }
    }

    private Task<String> ask() {
        var context = getContext();
        if (!"com.android.vending".equals(context.getPackageManager().getInstallerPackageName(context.getPackageName()))) return Tasks.forResult(null);
        var manager = AgeSignalsManagerFactory.create(context);
        return manager.getApplicableAgeFeatures(ApplicableAgeFeaturesRequest.builder().build()).onSuccessTask(result -> {
            if (!result.features().contains(ApplicableAgeFeature.MANDATORY_SHARING)) return Tasks.forResult(null);
            var request = AgeSignalsAccessRequest.builder().setActivity(getActivity()).build();
            return manager.requestAgeSignalsAccess(request).onSuccessTask(access -> {
                int status = access.ageSignalsStatus();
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
        answer.addOnCompleteListener(task -> {
            String value = task.isSuccessful() ? task.getResult() : null;
            if (value == null || DECLINED.equals(value)) call.resolve();
            else call.resolve(new JSObject().put("group", value));
        });
    }
}
