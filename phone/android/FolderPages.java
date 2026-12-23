package com.hubnx.phone;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/** Our sites are folders of pages: /about/ is about/index.html. Capacitor's own client answers every folder with the first page. */
final class FolderPages extends BridgeWebViewClient {

    private final Bridge bridge;

    FolderPages(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri page = pageOf(request.getUrl());
        return super.shouldInterceptRequest(view, page == null ? request : new RequestFor(page, request));
    }

    /** A link out of the app. One too long for Android to carry opens nothing, where Capacitor would let it end the app. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        try {
            return super.shouldOverrideUrlLoading(view, request);
        } catch (RuntimeException notOpened) {
            return true;
        }
    }

    /**
     * The page a folder of ours stands for, or null for any other address. Capacitor finds the first page itself at "/", and
     * crashes at "//", which any link may hold.
     */
    private Uri pageOf(Uri address) {
        if (!bridge.getHost().equals(address.getHost()) || "/".equals(address.getPath())) return null;
        String last = address.getLastPathSegment();
        if (last != null && last.contains(".")) return null;
        String page = address.getPath().replaceAll("/+$", "") + "/index.html";
        try (InputStream found = bridge.getContext().getAssets().open(Bridge.DEFAULT_WEB_ASSET_DIR + page)) {
            return address.buildUpon().path(page).build();
        } catch (IOException noSuchPage) {
            return null;
        }
    }

    /** The same request with another address. */
    private static final class RequestFor implements WebResourceRequest {

        private final Uri address;
        private final WebResourceRequest request;

        RequestFor(Uri address, WebResourceRequest request) {
            this.address = address;
            this.request = request;
        }

        @Override
        public Uri getUrl() {
            return address;
        }

        @Override
        public boolean isForMainFrame() {
            return request.isForMainFrame();
        }

        @Override
        public boolean isRedirect() {
            return request.isRedirect();
        }

        @Override
        public boolean hasGesture() {
            return request.hasGesture();
        }

        @Override
        public String getMethod() {
            return request.getMethod();
        }

        @Override
        public Map<String, String> getRequestHeaders() {
            return request.getRequestHeaders();
        }
    }
}
