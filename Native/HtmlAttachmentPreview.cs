using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Web.WebView2.Core;

namespace HtmlNotes
{
    internal sealed class HtmlAttachmentPreview
    {
        private const string HostSuffix = ".preview.notecanvas.app";
        private const string ResponseHeaders = "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n";

        private static readonly Dictionary<string, string> ResourceTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".css", "text/css" },
            { ".json", "application/json" },
            { ".wasm", "application/wasm" },
            { ".gltf", "model/gltf+json" },
            { ".glb", "model/gltf-binary" },
            { ".csv", "text/csv" },
            { ".js", "text/javascript" },
            { ".mjs", "text/javascript" },
            { ".png", "image/png" },
            { ".gif", "image/gif" },
            { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".svg", "image/svg+xml" },
            { ".webp", "image/webp" },
            { ".avif", "image/avif" },
            { ".bmp", "image/bmp" },
            { ".ico", "image/x-icon" },
            { ".ttf", "font/ttf" },
            { ".otf", "font/otf" },
            { ".woff", "font/woff" },
            { ".woff2", "font/woff2" },
            { ".mp3", "audio/mpeg" },
            { ".ogg", "audio/ogg" },
            { ".wav", "audio/wav" },
            { ".mp4", "video/mp4" },
            { ".webm", "video/webm" }
        };

        private readonly CoreWebView2Environment environment;
        private readonly string inputChannel = Guid.NewGuid().ToString("N");
        private readonly Dictionary<string, string> filesByHost = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> hostsByFile = new Dictionary<string, string>(StringComparer.Ordinal);

        internal HtmlAttachmentPreview(CoreWebView2 browser, CoreWebView2Environment environment)
        {
            this.environment = environment;
            browser.AddWebResourceRequestedFilter("https://*" + HostSuffix + "/*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            browser.WebResourceRequested += Respond;
            browser.FrameCreated += RegisterFrame;
        }

        internal string InputRelay
        {
            get
            {
                return @"(() => {
                    const channel = '" + inputChannel + @"';
                    const editor = 'https://notecanvas.app';
                    if (window === window.top) {
                        if (location.href === editor + '/index.html')
                            Object.defineProperty(window, 'htmlNotesPreviewChannel', { value: channel });
                        return;
                    }
                    if (window.parent !== window.top || !/^https:\/\/[0-9a-f]{32}\.preview\.notecanvas\.app\//.test(location.href)) return;
                    const send = window.parent.postMessage.bind(window.parent);
                    const reportPage = () => send({ channel, type: 'html-notes-preview-page', url: location.href }, editor);
                    window.addEventListener('DOMContentLoaded', reportPage, { capture: true, once: true });
                    window.addEventListener('DOMContentLoaded', () => {
                        const style = document.createElement('style');
                        style.textContent = '::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{border:3px solid transparent;background:rgba(118,129,146,.66);background-clip:padding-box;border-radius:10px}::-webkit-scrollbar-thumb:hover,::-webkit-scrollbar-thumb:active{border-width:1px}';
                        document.head?.append(style);
                    }, { once: true });
                    window.addEventListener('hashchange', reportPage);
                    window.addEventListener('popstate', reportPage);
                    window.addEventListener('keydown', event => {
                        if (!event.isTrusted || event.isComposing || event.key !== 'Escape') return;
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        send({channel, type:'html-notes-preview-exit'}, editor);
                    }, true);
                    window.addEventListener('click', event => {
                        if (event.defaultPrevented || event.button !== 0) return;
                        const link = event.target.closest?.('a[href], area[href]');
                        if (!link) return;
                        const target = link.getAttribute('target') || document.querySelector('base[target]')?.target;
                        if (!target || target.toLowerCase() === '_self') return;
                        let url;
                        try { url = new URL(link.getAttribute('href'), location.href); }
                        catch { return; }
                        if (url.origin !== location.origin || !/\.html?$/i.test(url.pathname)) return;
                        event.preventDefault();
                        location.assign(url);
                    });
                    " + QuoteRelay() + @"
                })();";
            }
        }

        private string QuoteRelay()
        {
            var script = Path.Combine(Ui.WebDirectory(), "html-quote.js");
            return File.Exists(script) ? File.ReadAllText(script).Replace("__HTML_QUOTE_TOKEN__", inputChannel) : "";
        }

        private readonly HashSet<string> enhancedHosts = new HashSet<string>(StringComparer.Ordinal);

        internal string Register(string file, bool enhanced = false)
        {
            file = Path.GetFullPath(file);
            string host;
            var key = (enhanced ? "+" : "-") + file;
            if (!hostsByFile.TryGetValue(key, out host))
            {
                host = Guid.NewGuid().ToString("N") + HostSuffix;
                hostsByFile.Add(key, host);
                if (enhanced) enhancedHosts.Add(host);
                filesByHost.Add(host, file);
            }
            return "https://" + host + "/" + ScopePrefix(host) + Uri.EscapeDataString(Path.GetFileName(file));
        }

        internal string ResolvePage(string originalFile, string previewUrl)
        {
            if (String.IsNullOrEmpty(previewUrl)) return originalFile;
            Uri uri;
            string host;
            var original = Path.GetFullPath(originalFile);
            if (TryPreviewUri(previewUrl, out uri) && filesByHost.TryGetValue(uri.Host, out host) && String.Equals(original, host, StringComparison.OrdinalIgnoreCase))
            {
                var current = DocumentFile(original, uri);
                if (current != null) return current;
            }
            throw new InvalidOperationException("无法打开预览中的 HTML。请重新装载或打开附件。");
        }

        private void RegisterFrame(object sender, CoreWebView2FrameCreatedEventArgs args)
        {
            string frameHost = null;
            args.Frame.NavigationStarting += delegate(object origin, CoreWebView2NavigationStartingEventArgs navigation)
            {
                if (frameHost == null && navigation.Uri == "about:blank") return;
                Uri uri;
                string original;
                navigation.Cancel = !TryPreviewUri(navigation.Uri, out uri) ||
                    (frameHost != null && frameHost != uri.Host) ||
                    !filesByHost.TryGetValue(uri.Host, out original) || DocumentFile(original, uri) == null;
                if (!navigation.Cancel) frameHost = uri.Host;
            };
        }

        private static bool TryPreviewUri(string value, out Uri uri)
        {
            return Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme == "https" && uri.IsDefaultPort &&
                String.IsNullOrEmpty(uri.UserInfo) && uri.Host.EndsWith(HostSuffix, StringComparison.Ordinal);
        }

        private static string DocumentFile(string original, Uri uri)
        {
            try
            {
                var segments = ReadSegments(uri, true);
                if (segments == null || !IsHtml(Path.GetExtension(segments[segments.Length - 1]))) return null;
                if (segments.Length == 1 && String.Equals(segments[0], Path.GetFileName(original), StringComparison.OrdinalIgnoreCase))
                    return File.Exists(original) ? original : null;
                return FindResource(Path.GetDirectoryName(original), segments);
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (ArgumentException) { return null; }
        }

        private static bool IsHtml(string extension)
        {
            return String.Equals(extension, ".html", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(extension, ".htm", StringComparison.OrdinalIgnoreCase);
        }

        private void Respond(object sender, CoreWebView2WebResourceRequestedEventArgs args)
        {
            Uri uri;
            string file;
            if (args.Request.Method == "GET" &&
                TryPreviewUri(args.Request.Uri, out uri) && filesByHost.TryGetValue(uri.Host, out file))
            {
                try
                {
                    if (args.ResourceContext == CoreWebView2WebResourceContext.Document)
                    {
                        var document = DocumentFile(file, uri);
                        if (document != null)
                        {
                            // The sandboxed frame loads resources only through its registered preview host.
                            var origin = "https://" + uri.Host;
                            var policy = "default-src 'none'; base-uri 'none'; form-action 'none'; " +
                                "script-src 'unsafe-inline' " + origin + "; style-src 'unsafe-inline' " + origin + "; " +
                                "img-src data: blob: " + origin + "; font-src data: " + origin + "; " +
                                "media-src blob: " + origin + "; connect-src " + origin;
                            // Enhanced frames stay sandboxed and retain a unique, opaque origin.
                            // Permit HTTPS resources and fetch, not access to native editor messages.
                            if (enhancedHosts.Contains(uri.Host))
                                policy = "default-src 'none'; base-uri 'none'; form-action 'none'; " +
                                    "script-src 'unsafe-inline' 'wasm-unsafe-eval' https: blob:; style-src 'unsafe-inline' https:; " +
                                    "img-src data: blob: https:; font-src data: https:; media-src blob: https:; " +
                                    "connect-src https: wss:; worker-src blob: https:";
                            args.Response = Serve(document, "text/html", "Content-Security-Policy: " + policy + "\r\n");
                            return;
                        }
                    }
                    else
                    {
                        var segments = ReadSegments(uri, false);
                        string contentType;
                        if (segments != null && (enhancedHosts.Contains(uri.Host) || !new[]{".json",".csv",".wasm",".gltf",".glb"}.Contains(Path.GetExtension(segments[segments.Length - 1]).ToLowerInvariant())) && ResourceTypes.TryGetValue(Path.GetExtension(segments[segments.Length - 1]), out contentType))
                        {
                            var localPath = FindResource(Path.GetDirectoryName(file), segments);
                            if (localPath != null)
                            {
                                args.Response = Serve(localPath, contentType, "Access-Control-Allow-Origin: *\r\n");
                                return;
                            }
                        }
                    }
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                catch (ArgumentException) { }
            }
            args.Response = environment.CreateWebResourceResponse(null, 404, "Not Found", ResponseHeaders);
        }

        private CoreWebView2WebResourceResponse Serve(string file, string contentType, string headers)
        {
            var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            try
            {
                return environment.CreateWebResourceResponse(stream, 200, "OK",
                    ResponseHeaders + "Content-Type: " + contentType + "\r\n" + headers);
            }
            catch
            {
                stream.Dispose();
                throw;
            }
        }

        private static string ScopePrefix(string host)
        {
            return host.Substring(0, host.Length - HostSuffix.Length) + "/";
        }

        private static string[] ReadSegments(Uri uri, bool requireScope)
        {
            // A reserved path segment keeps relative parent links from resolving to a same-named file in the preview root.
            var path = uri.GetComponents(UriComponents.Path, UriFormat.UriEscaped);
            var scope = ScopePrefix(uri.Host);
            if (path.StartsWith(scope, StringComparison.Ordinal)) path = path.Substring(scope.Length);
            else if (requireScope) return null;
            var segments = path.Split('/');
            var invalid = Path.GetInvalidFileNameChars();
            for (var index = 0; index < segments.Length; index++)
            {
                var segment = Uri.UnescapeDataString(segments[index]);
                if (segment.Length == 0 || segment.IndexOfAny(invalid) >= 0 || segment.EndsWith(".", StringComparison.Ordinal) ||
                    segment.EndsWith(" ", StringComparison.Ordinal)) return null;
                segments[index] = segment;
            }
            return segments;
        }

        private static string FindResource(string root, string[] segments)
        {
            var localPath = root;
            // Check every component before opening it so a link under the local page cannot lead outside its folder.
            foreach (var segment in segments)
            {
                localPath = Path.Combine(localPath, segment);
                if ((File.GetAttributes(localPath) & FileAttributes.ReparsePoint) != 0) return null;
            }
            return File.Exists(localPath) ? localPath : null;
        }
    }
}
