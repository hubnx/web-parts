package com.hubnx.phone;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Android's share sheet, for `share` in phone.ts: its web views have no `navigator.share`. */
@CapacitorPlugin(name = "Sharing")
public final class SharingPlugin extends Plugin {

    @PluginMethod
    public void share(PluginCall call) {
        String words = Stream.of("text", "url").map(call::getString).filter(part -> part != null && !part.isEmpty()).collect(Collectors.joining("\n"));
        Intent shared = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, words);
        String title = call.getString("title");
        if (title != null) shared.putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TITLE, title);
        try {
            getActivity().startActivity(Intent.createChooser(shared, null));
            call.resolve();
        } catch (RuntimeException tooLong) {
            // Android carries about a megabyte from app to app, and Capacitor ends the app over whatever is thrown here.
            call.reject(tooLong.toString(), tooLong);
        }
    }
}
