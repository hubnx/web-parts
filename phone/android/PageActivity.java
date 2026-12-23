package com.hubnx.phone;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/** The app's one screen: its pages, the links that open in it, and the phone's back button. */
public final class PageActivity extends BridgeActivity {

    /**
     * Closes the topmost pop-up or panel, and says whether there was one. A page with its own way back takes `phone-back`.
     * The topmost is the one the person is in, else the page's last. An old web view knows no popovers, only dialogs.
     */
    private static final String CLOSE_TOPMOST = """
        (() => {
          if (!document.dispatchEvent(new Event('phone-back', {cancelable: true}))) return true;
          const open = [...document.querySelectorAll('dialog, [popover]')].filter(one => one.open || (one.hidePopover && one.matches(':popover-open')));
          const top = open.filter(one => one.contains(document.activeElement)).pop() || open.pop();
          if (!top) return false;
          if (top.open) top.close(); else top.hidePopover();
          return true;
        })()
        """;

    private boolean ready = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (!getResources().getBoolean(R.bool.turns)) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        // Made anew, as when the letters' size changes or the phone had ended it to save memory: a file that started it was read then.
        if (savedInstanceState != null) getIntent().addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void load() {
        super.load();
        WebView page = bridge.getWebView();
        bridge.setWebViewClient(new FolderPages(bridge));
        // The page's own background until it has drawn itself, so a dark page never opens with a white flash.
        page.setBackgroundColor(getColor(R.color.page));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                page.evaluateJavascript(CLOSE_TOPMOST, closed -> {
                    if ("true".equals(closed)) return;
                    if (page.canGoBack()) page.goBack();
                    else moveTaskToBack(true);
                });
            }
        });
        ready = true;
        openLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Capacitor passes the link that started the app here too, before its pages can be served.
        if (ready) openLink(intent);
    }

    /** Any app can start this one with an address of its choice, so only our own site's pages open. */
    private void openLink(Intent intent) {
        Uri link = Intent.ACTION_VIEW.equals(intent.getAction()) ? intent.getData() : null;
        if (link != null && "https".equals(link.getScheme()) && bridge.getHost().equals(link.getAuthority())) {
            bridge.getWebView().loadUrl(link.toString());
        }
    }
}
