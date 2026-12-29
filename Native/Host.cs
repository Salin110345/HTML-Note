using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2")]

namespace HtmlNotes
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] arguments)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            try
            {
                var host = new WindowHost();
                if (arguments.Length == 0)
                    host.ShowHome();
                else
                    host.OpenPath(Path.GetFullPath(arguments[0]));

                Application.Run(host);
            }
            catch (Exception error)
            {
                Ui.ShowError(null, error.Message);
            }
        }
    }

    internal sealed partial class WindowHost : ApplicationContext
    {
        private WorkspaceWindow workspace;
        private readonly RecentHtmlFiles recent = new RecentHtmlFiles();
        internal Dictionary<string, object> ReferenceClipboard;
        internal event EventHandler AppearanceChanged;

        internal WorkspaceWindow Workspace { get { return workspace; } }
        internal RecentHtmlFiles Recent { get { return recent; } }

        internal WindowHost()
        {
            NoteFiles.HasOpenNote = path =>
            {
                if (workspace == null || workspace.IsDisposed || String.IsNullOrEmpty(path)) return false;
                var prefix = path.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                return workspace.TabContents.OfType<NoteWindow>().Any(t => !t.IsDisposed &&
                    !String.IsNullOrEmpty(t.DocumentPath) && (path.Equals(t.DocumentPath, StringComparison.OrdinalIgnoreCase)
                        || t.DocumentPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)));
            };
        }

        internal void NoteRenamed(NoteWindow sender, string previous, string current)
        {
            RelocateRecent(previous, current);
            UpdateLibrary(previous, current, false);
            if (String.Equals(NoteFiles.Str(ReferenceClipboard, "source"), previous, StringComparison.OrdinalIgnoreCase))
                ReferenceClipboard["source"] = current;
            foreach (var tab in workspace.TabContents.OfType<NoteWindow>())
                if (tab != sender && !tab.IsHome) tab.SourceRenamed(previous, current);
        }

        internal Dictionary<string, object> SaveAppearance(Dictionary<string, object> appearance)
        {
            var saved = AppearanceSettings.Save(appearance);
            var changed = AppearanceChanged;
            if (changed != null) changed(this, EventArgs.Empty);
            return saved;
        }

        internal void OpenPath(string path)
        {
            EnsureTabsAvailable();
            path = FileDirectory.HtmlFile(path);
            if (workspace != null && workspace.ActivateNote(path)) { VisitNote(path); return; }
            var document = NoteFiles.OpenWithRecovery(path);
            if (document == null)
                ShowPage(path);
            else
            {
                ShowNote(document);
                VisitNote(path);
            }
        }

        internal void ShowNote(Dictionary<string, object> document)
        {
            EnsureTabsAvailable();
            ShowWindow(new NoteWindow(this, document));
        }

        internal void ShowHome()
        {
            EnsureTabsAvailable();
            if (workspace != null && workspace.ActivateHome()) return;
            var document = NoteFiles.Create();
            document["home"] = true;
            ShowNote(document);
        }

        internal void ShowPage(string path)
        {
            EnsureTabsAvailable();
            path = FileDirectory.HtmlFile(path);
            if (workspace == null || !workspace.ActivatePage(path)) ShowWindow(new PageWindow(this, path));
            recent.Visit(path);
            LibraryChanged(null, null, null);
        }

        private void EnsureTabsAvailable()
        {
            if (workspace != null && workspace.IsConfirmingClose) throw new InvalidOperationException("请先完成当前标签的关闭确认。");
        }

        private void ShowWindow(Form window)
        {
            if (workspace == null)
            {
                workspace = new WorkspaceWindow(this);
                MainForm = workspace;
            }
            workspace.AddTab(window);
            if (!workspace.Visible) workspace.Show();
        }
    }

    internal static class Ui
    {
        private static readonly Dictionary<string, Task<CoreWebView2Environment>> environments = new Dictionary<string, Task<CoreWebView2Environment>>();
        internal static string ProfileRoot
        {
            get
            {
                var configured = Environment.GetEnvironmentVariable("HTML_NOTES_PROFILE");
                return string.IsNullOrEmpty(configured)
                    ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HtmlNotes", "WebView")
                    : configured;
            }
        }

        internal static void ShowError(IWin32Window owner, string message)
        {
            MessageBox.Show(owner, message, "HTML 笔记", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        internal static string ChooseHtml(IWin32Window owner)
        {
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "打开 HTML";
                dialog.Filter = "HTML 文件 (*.html;*.htm)|*.html;*.htm";
                dialog.CheckFileExists = true;
                dialog.RestoreDirectory = true;
                return dialog.ShowDialog(owner) == DialogResult.OK ? dialog.FileName : null;
            }
        }

        internal static Task<CoreWebView2Environment> BrowserEnvironment(string profileName)
        {
            string path = Path.Combine(ProfileRoot, profileName);
            Task<CoreWebView2Environment> environment;
            if (environments.TryGetValue(path, out environment) && !environment.IsFaulted && !environment.IsCanceled)
                return environment;
            var options = new CoreWebView2EnvironmentOptions();
            int debugPort;
            if (int.TryParse(Environment.GetEnvironmentVariable("HTML_NOTES_DEBUG_PORT"), out debugPort) && debugPort > 0 && debugPort <= 65535)
                options.AdditionalBrowserArguments = "--remote-debugging-port=" + debugPort;

            return environments[path] = CoreWebView2Environment.CreateAsync(null, path, options);
        }

        internal static string WebDirectory()
        {
            var executableDirectory = AppDomain.CurrentDomain.BaseDirectory;
            var besideExecutable = Path.Combine(executableDirectory, "Web");
            if (File.Exists(Path.Combine(besideExecutable, "index.html")))
                return besideExecutable;

            var parent = Directory.GetParent(executableDirectory.TrimEnd(Path.DirectorySeparatorChar));
            if (parent != null)
            {
                var besideBuild = Path.Combine(parent.FullName, "Web");
                if (File.Exists(Path.Combine(besideBuild, "index.html")))
                    return besideBuild;
            }

            throw new DirectoryNotFoundException("找不到编辑器界面 Web/index.html，请重新运行构建脚本。");
        }
    }

    internal sealed partial class NoteWindow : Form
    {
        private const string EditorHost = "notecanvas.app";
        private const string EditorUrl = "https://" + EditorHost + "/index.html";

        private readonly WindowHost host;
        private readonly WebView2 webView;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private HtmlAttachmentPreview htmlPreview;
        private Dictionary<string, object> document;
        private bool dirty;
        private string draftTitle;
        private bool editorReady;
        internal bool IsDirty { get { return dirty; } }
        internal string TabName { get { return DocumentPath == null ? draftTitle ?? "未命名" : Path.GetFileName(DocumentPath); } }
        private Action<bool> closeDecision;
        private IntPtr draftOwner;
        private bool assetsSettled;
        internal bool IsHome { get; private set; }

        internal NoteWindow(WindowHost host, Dictionary<string, object> document)
        {
            this.host = host;
            this.document = document;
            IsHome = Object.Equals(NoteFiles.Get(document, "home"), true);
            assetsSettled = IsHome;
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            MinimumSize = new Size(660, 460);
            Size = new Size(1250, 820);
            StartPosition = FormStartPosition.CenterScreen;
            UpdateTitle();

            webView = new WebView2 { Dock = DockStyle.Fill };
            webView.KeyDown += delegate(object sender, KeyEventArgs key) { host.Workspace.WebShortcut(this, key); };
            Controls.Add(webView);
            Shown += InitializeWebView;
            Disposed += delegate {
                EndLocalWatch();
                if (recovery != null) recovery.Dispose();
                if (!assetsSettled)
                {
                    // An OS-initiated close can bypass the workspace's confirmation loop.
                    try { NoteFiles.SettleDraftAssets(draftOwner, DocumentPath); }
                    catch (Exception error)
                    {
                        Ui.ShowError(null, "附件处理未完成，已保留临时文件。" + Environment.NewLine + error.Message);
                        return;
                    }
                    NoteFiles.EndAssetSession(DocumentPath);
                }
                if (draftOwner != IntPtr.Zero) NoteFiles.ReleaseDraftImages(draftOwner);
            };
        }

        // Run only after the user has approved every tab involved in this close.
        internal bool CompleteAssetClose()
        {
            if (assetsSettled) return true;
            try
            {
                NoteFiles.SettleDraftAssets(draftOwner, DocumentPath);
                NoteFiles.FinishAssetSession(DocumentPath);
                ClearRecovery();
                assetsSettled = true;
                return true;
            }
            catch (Exception error)
            {
                Ui.ShowError(this, "附件处理未完成，标签页已保留。请处理文件占用或权限问题后重新关闭。" +
                    Environment.NewLine + error.Message);
                return false;
            }
        }

        internal string DocumentPath
        {
            get
            {
                object value;
                return document.TryGetValue("path", out value) ? value as string : null;
            }
        }

        private async void InitializeWebView(object sender, EventArgs args)
        {
            try
            {
                var environment = await Ui.BrowserEnvironment("editor");
                if (IsDisposed)
                    return;

                await webView.EnsureCoreWebView2Async(environment);
                if (IsDisposed)
                    return;

                var browser = webView.CoreWebView2;
                browser.Settings.AreHostObjectsAllowed = false;
                browser.Settings.AreDefaultScriptDialogsEnabled = true;
                browser.SetVirtualHostNameToFolderMapping(EditorHost, Ui.WebDirectory(), CoreWebView2HostResourceAccessKind.Deny);
                htmlPreview = new HtmlAttachmentPreview(browser, environment);
                browser.NavigationStarting += delegate(object origin, CoreWebView2NavigationStartingEventArgs navigation)
                {
                    navigation.Cancel = navigation.Uri != EditorUrl;
                    if (!navigation.Cancel)
                    {
                        editorReady = false;
                        host.Workspace.UseNativeBar(this);
                    }
                };
                browser.ProcessFailed += delegate(object origin, CoreWebView2ProcessFailedEventArgs failure)
                {
                    if (IsDisposed || (failure.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited &&
                        failure.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited)) return;
                    editorReady = false;
                    host.Workspace.UseNativeBar(this);
                    var pending = closeDecision;
                    closeDecision = null;
                    if (pending != null) BeginInvoke(new Action(() => pending(false)));
                };
                browser.NewWindowRequested += delegate(object origin, CoreWebView2NewWindowRequestedEventArgs popup)
                {
                    popup.Handled = true;
                };
                browser.WebMessageReceived += Receive;
                await browser.AddScriptToExecuteOnDocumentCreatedAsync("Object.defineProperty(window, 'htmlNotesDoubleClickTime', { value: " +
                    SystemInformation.DoubleClickTime.ToString(CultureInfo.InvariantCulture) + " });");
                await browser.AddScriptToExecuteOnDocumentCreatedAsync(htmlPreview.InputRelay);
                if (IsDisposed) return;
                browser.Navigate(EditorUrl);
            }
            catch (Exception error)
            {
                if (IsDisposed)
                    return;

                Ui.ShowError(this, "无法打开内置浏览器。" + Environment.NewLine + error.Message);
                Close();
            }
        }

        private async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs message)
        {
            if (message.Source != EditorUrl)
                return;

            object id = null;
            try
            {
                var request = json.Deserialize<Dictionary<string, object>>(message.WebMessageAsJson);
                if (request == null)
                    return;

                request.TryGetValue("id", out id);
                object method;
                object arguments;
                if (!request.TryGetValue("method", out method) || !(method is string))
                    return;

                request.TryGetValue("args", out arguments);
                var args = arguments as Dictionary<string, object> ?? new Dictionary<string, object>();
                object response;
                if ((string)method == "attachDroppedFiles")
                {
                    var paths = message.AdditionalObjects.Select(item =>
                    {
                        var file = item as CoreWebView2File;
                        return file == null ? null : file.Path;
                    }).ToArray();
                    if (IsHome) throw new InvalidOperationException("请在笔记画布中装载文件。");
                    response = NoteFiles.AttachDroppedFiles(DocumentPath, paths, draftOwner = Handle);
                }
                else response = Dispatch((string)method, args);
                var pending = response as Task<Dictionary<string, object>>;
                if (pending != null)
                    response = await pending;

                if (id != null && !IsDisposed)
                {
                    Send(new { id = id, result = response });
                    if ((string)method == "workspaceReady") host.Workspace.WorkspaceConnected(this);
                }
            }
            catch (Exception error)
            {
                if (id == null || IsDisposed) return;
                try { Send(new { id = id, error = error.Message }); }
                catch (InvalidOperationException) { host.Workspace.UseNativeBar(this); }
                catch (COMException) { host.Workspace.UseNativeBar(this); }
            }
        }

        // Explorer is fixed by the host. Only select a validated existing file.
        internal static ProcessStartInfo NoteLocation(string notePath)
        {
            if (String.IsNullOrEmpty(notePath)) throw new InvalidOperationException("还未保存在本地");
            string path = Path.GetFullPath(notePath);
            if (!File.Exists(path)) throw new FileNotFoundException("找不到当前 HTML 文件，可能已被移动或删除。", path);
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            return new ProcessStartInfo(explorer, "/select,\"" + path + "\"") { UseShellExecute = false };
        }

        private object Dispatch(string method, Dictionary<string, object> args)
        {
            if (method.StartsWith("library", StringComparison.Ordinal)) return LibraryDispatch(method, args);
            if (IsHome && (method == "dirty" || method == "save" || method == "saveAs" ||
                method == "renameNote" || method == "recycleLayer" || method == "closeTab")) return null;
            switch (method)
            {
                case "workspaceReady":
                    if (!editorReady) throw new InvalidOperationException("编辑器尚未就绪。");
                    return host.Workspace.WorkspaceReady(this);
                case "workspaceAction":
                    host.Workspace.WorkspaceAction(this, args);
                    return null;
                case "ready":
                    EndLocalWatch();
                    editorReady = true;
                    PublishDocument();
                    if (pendingReveal != null) Reveal(pendingReveal);
                    return document;
                case "canvasCheckpoint":
                    return Checkpoint(args);
                case "canvasRecoveryList":
                    return host.RecoveryList(Object.Equals(NoteFiles.Get(args, "manual"), true));
                case "canvasRecoveryChoose":
                    host.ChooseRecovery(NoteFiles.Str(args, "key"), NoteFiles.Str(args, "action"));
                    return null;
                case "localWatchStart":
                    return ChooseLocalWatch();
                case "localWatchRead":
                    return ReadLocalWatch(NoteFiles.Str(args, "token"));
                case "localWatchStop":
                    if (localWatch != null && localWatch.Token == NoteFiles.Str(args, "token")) EndLocalWatch();
                    return null;
                case "getAppearance":
                    return AppearanceSettings.Load();
                case "setAppearance":
                    return host.SaveAppearance(args);
                case "new":
                    host.ShowNote(NoteFiles.Create());
                    return null;
                case "open":
                    var path = Ui.ChooseHtml(this);
                    if (path != null) host.OpenPath(path);
                    return null;
                case "openPath":
                    host.OpenPath(NoteFiles.Str(args, "path"));
                    return null;
                case "showNoteFolder":
                    using (Process.Start(NoteLocation(DocumentPath))) { }
                    return null;
                case "listFiles":
                    return Task.Run(() => FileDirectory.List(NoteFiles.Str(args, "root"), NoteFiles.Str(args, "directory")));
                case "closeTab":
                    BeginInvoke(new Action(() =>
                    {
                        if (host.Workspace.ActiveContent == this) host.Workspace.RequestTabClose(this);
                    }));
                    return null;
                case "approveNoteClose":
                    return closeDecision != null && MayDiscard();
                case "finishClose":
                    var decided = closeDecision;
                    closeDecision = null;
                    if (decided != null) BeginInvoke(new Action(() => decided(IsApproved(args))));
                    return null;
                case "dirty":
                    object changed;
                    if (args.TryGetValue("value", out changed) && changed is bool && dirty != (bool)changed)
                    {
                        dirty = (bool)changed;
                        UpdateTitle();
                    }
                    return null;
                case "renameNote":
                    return RenameNote(NoteFiles.Str(args, "name"));
                case "save":
                    if (string.IsNullOrEmpty(DocumentPath))
                    {
                        var newPath = ChooseNewNotePath();
                        if (newPath == null)
                            return null;

                        document = NoteFiles.SaveInitial(newPath, args["note"]);
                        NoteFiles.CommitDraftAssets(draftOwner, args["note"] as Dictionary<string, object>, newPath);
                        host.VisitNote(newPath);
                    }
                    else
                    {
                        object revision;
                        document.TryGetValue("revision", out revision);
                        document = NoteFiles.Save(DocumentPath, args["note"], revision as string);
                        host.UpdateLibrary(null, DocumentPath, false);
                    }
                    dirty = false;
                    ClearRecovery();
                    UpdateTitle();
                    NotifySourceChange(DocumentPath);
                    return document;
                case "recycleLayer":
                    var recycled = NoteFiles.RecycleLayer(DocumentPath, args, NoteFiles.Str(document, "revision"),
                        NoteFiles.Str(document, "projectRoot"));
                    document = (Dictionary<string, object>)recycled["document"];
                    dirty = !(bool)recycled["saved"];
                    if (!dirty) ClearRecovery();
                    if (!dirty && DocumentPath != null) host.UpdateLibrary(null, DocumentPath, false);
                    UpdateTitle();
                    return recycled;
                default:
                    if (method.StartsWith("review",StringComparison.Ordinal)) return ReviewDispatch(method,args);
                    return DispatchFileOperation(method, args);
            }
        }

        private object RenameNote(string requestedName)
        {
            if (DocumentPath == null)
            {
                draftTitle = NoteFiles.NoteRenameName(requestedName);
                UpdateTitle();
                return NoteFiles.Obj("name", draftTitle);
            }

            string previous = DocumentPath;
            var renamed = NoteFiles.Rename(previous, requestedName, NoteFiles.Str(document, "revision"));
            document = renamed;
            NoteFiles.RebaseDraftPictures(draftOwner, previous, DocumentPath);
            UpdateTitle();
            if (NoteFiles.Get(renamed, "rename") != null) host.NoteRenamed(this, previous, DocumentPath);
            return NoteFiles.Obj("path", DocumentPath, "revision", NoteFiles.Str(document, "revision"),
                "projectRoot", NoteFiles.Str(document, "projectRoot"), "rename", NoteFiles.Get(renamed, "rename"));
        }

        private string ChooseNewNotePath()
        {
            using (var dialog = new SaveFileDialog())
            {
                dialog.Title = "首次保存笔记";
                dialog.Filter = "HTML 笔记 (*.html)|*.html";
                dialog.FileName = (draftTitle ?? "未命名") + ".html";
                dialog.DefaultExt = "html";
                dialog.RestoreDirectory = true;
                dialog.InitialDirectory = NoteFiles.InitialSaveDirectory;
                return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
            }
        }

        private object DispatchFileOperation(string method, Dictionary<string, object> args)
        {
            if (method == "syncAssets") args["revision"] = NoteFiles.Str(document, "revision");
            if (method == "referenceCopy") { host.ReferenceClipboard = args; return true; }
            if (method == "referencePaste") return host.ReferenceClipboard;
            if (method == "inspectNote") return NoteFiles.Read(FileDirectory.HtmlFile(NoteFiles.Str(args, "path")));
            if (method == "writeReference") return WriteReference(args);
            if (method == "openReference") { OpenReference(NoteFiles.Str(args, "path"), args); return null; }
            var attachment = NoteFiles.Get(args, "attachment") as Dictionary<string, object>;
            if (attachment != null && NoteFiles.Str(attachment, "kind") == "html")
            {
                if (method == "readAttachment")
                {
                    var path = NoteFiles.ResolveAttachment(DocumentPath, attachment);
                    var note = NoteFiles.Read(path);
                    if (note != null)
                    {
                        NoteFiles.ExcludeEmbeddedTimelines(NoteFiles.Get(note, "note") as Dictionary<string, object>);
                        note["kind"] = "note";
                        return note;
                    }
                    return new { kind = "html", url = htmlPreview.Register(path, Object.Equals(NoteFiles.Get(args, "enhanced"), true)) };
                }
                if (method == "openAttachment" && !Object.Equals(NoteFiles.Get(args, "folder"), true))
                {
                    var original = NoteFiles.ResolveAttachment(DocumentPath, attachment);
                    if (NoteFiles.Read(original) != null)
                    {
                        OpenReference(original, NoteFiles.Get(attachment, "scope") as Dictionary<string, object>);
                        return null;
                    }
                    host.ShowPage(htmlPreview.ResolvePage(original, NoteFiles.Str(args, "previewUrl")));
                    return null;
                }
            }
            var owner = Handle;
            if (method == "pasteImage" || method == "attachFile" || method == "copyAssets" || method == "newMarkdown") draftOwner = owner;
            var result = NoteFiles.Dispatch(method, args, DocumentPath, owner);
            if (method == "saveAs")
            {
                var saved = result as Dictionary<string, object>;
                if (saved != null && saved.ContainsKey("note") && saved.ContainsKey("path"))
                {
                    document = saved;
                    dirty = false;
                    ClearRecovery();
                    UpdateTitle();
                    host.VisitNote(DocumentPath);
                    if (draftOwner != IntPtr.Zero) NoteFiles.ReleaseDraftImages(draftOwner);
                }
            }
            return result;
        }

        private static bool IsApproved(Dictionary<string, object> args)
        {
            return Object.Equals(NoteFiles.Get(args, "approved"), true);
        }

        private void PublishDocument()
        {
            Send(new { @event = "document", data = document });
        }

        internal void RefreshFileDirectory()
        {
            if (!editorReady || IsDisposed) return;
            try { Send(new { @event = "files-changed" }); }
            catch (InvalidOperationException) { }
            catch (COMException) { }
        }

        internal void SourceRenamed(string previous, string current)
        {
            RefreshFileDirectory();
            if (!editorReady || IsDisposed) return;
            try { Send(new { @event = "source-renamed", previous = previous, current = current }); }
            catch (InvalidOperationException) { }
            catch (COMException) { }
        }

        private void Send(object payload)
        {
            webView.CoreWebView2.PostWebMessageAsJson(json.Serialize(payload));
        }

        internal bool SendWorkspace(object data)
        {
            if (IsDisposed || Disposing || webView.IsDisposed) return false;
            try
            {
                if (webView.CoreWebView2 == null) return false;
                Send(new { @event = "workspaceChanged", data = data });
                return true;
            }
            catch (InvalidOperationException) { return false; }
            catch (COMException) { return false; }
        }

        internal Point WorkspacePosition(Dictionary<string, object> args)
        {
            double scale = webView.ZoomFactor * webView.DeviceDpi / 96.0;
            int x = WorkspaceWindow.MenuCoordinate(NoteFiles.Get(args, "x"), scale, webView.ClientSize.Width);
            int y = WorkspaceWindow.MenuCoordinate(NoteFiles.Get(args, "y"), scale, webView.ClientSize.Height);
            return webView.PointToScreen(new Point(x, y));
        }

        private void UpdateTitle()
        {
            string caption = (IsHome ? "首页" : (dirty ? "* " : "") + TabName) + " · HTML 笔记";
            // Save As can move a note without changing its displayed file name.
            if (Text != caption) Text = caption;
            else if (host.Workspace != null) host.Workspace.DocumentMoved(this);
        }

        private bool MayDiscard()
        {
            return !dirty || MessageBox.Show(this, "当前笔记还有未保存的修改。要继续并放弃这些修改吗？", "HTML 笔记",
                MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        }

        internal void ConfirmClose(Action<bool> completed)
        {
            if (closeDecision != null)
            {
                completed(false);
                return;
            }
            if (!editorReady) { completed(MayDiscard()); return; }
            closeDecision = completed;
            try { Send(new { @event = "prepare-close" }); }
            catch (Exception error)
            {
                closeDecision = null;
                Ui.ShowError(this, error.Message);
                completed(false);
            }
        }
    }

    internal sealed class PageWindow : Form
    {
        private readonly WindowHost host;
        private readonly string startPath;
        private readonly WebView2 webView;
        private readonly Button back;
        private readonly Button forward;
        private readonly TextBox location;
        private readonly Button external;
        private readonly TableLayoutPanel layout;
        private readonly TableLayoutPanel bar;
        private Font toolbarFont;
        private int toolbarFontSize;

        internal string DisplayedLocalPath { get; private set; }

        internal PageWindow(WindowHost host, string path)
        {
            this.host = host;
            startPath = path;
            DisplayedLocalPath = path;
            Text = Path.GetFileName(path) + " · 网页";
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            MinimumSize = new Size(550, 350);
            Size = new Size(1150, 780);
            StartPosition = FormStartPosition.CenterScreen;

            layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Margin = Padding.Empty };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 50));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            Controls.Add(layout);

            bar = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 5, RowCount = 1, Margin = Padding.Empty, Padding = new Padding(8, 6, 8, 5) };
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 37));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 37));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 80));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 140));
            bar.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

            back = ButtonAt(bar, "‹", 0, delegate { if (webView.CanGoBack) webView.GoBack(); }, true);
            forward = ButtonAt(bar, "›", 1, delegate { if (webView.CanGoForward) webView.GoForward(); }, true);
            ButtonAt(bar, "打开 HTML", 2, OpenAnotherFile).Enabled = true;
            location = new TextBox { Anchor = AnchorStyles.Left | AnchorStyles.Right, ReadOnly = true, Text = startPath };
            bar.Controls.Add(location, 3, 0);
            external = ButtonAt(bar, "在浏览器中打开", 4, OpenExternal);
            layout.Controls.Add(bar, 0, 0);

            webView = new WebView2 { Dock = DockStyle.Fill, Margin = Padding.Empty };
            webView.KeyDown += delegate(object sender, KeyEventArgs key) { host.Workspace.WebShortcut(this, key); };
            layout.Controls.Add(webView, 0, 1);
            Shown += InitializeWebView;
            Shown += ApplyAppearance;
            Activated += ApplyAppearance;
            DpiChanged += delegate { BeginInvoke((Action)(() => ApplyAppearance(this, EventArgs.Empty))); };
            host.AppearanceChanged += ApplyAppearance;
            FormClosed += delegate
            {
                host.AppearanceChanged -= ApplyAppearance;
                if (toolbarFont != null) toolbarFont.Dispose();
            };
        }

        private static Button ButtonAt(TableLayoutPanel bar, string caption, int column, EventHandler click, bool icon = false)
        {
            var button = new PageToolbarButton(icon) { Dock = DockStyle.Fill, Text = caption, AutoSize = false, Enabled = false };
            button.Click += click;
            bar.Controls.Add(button, column, 0);
            return button;
        }

        private void ApplyAppearance(object sender, EventArgs args)
        {
            if (IsDisposed) return;

            var appearance = AppearanceSettings.Load();
            int size = AppearanceSettings.FontSize(appearance);
            if (toolbarFont == null || toolbarFontSize != size)
            {
                var previous = toolbarFont;
                toolbarFont = new Font(SystemFonts.MessageBoxFont.FontFamily, size * 72f / 96f);
                toolbarFontSize = size;
                bar.Font = toolbarFont;
                if (previous != null) previous.Dispose();
            }

            float dpiScale = DeviceDpi / 96f;
            layout.RowStyles[0].Height = Math.Max(50, size + 29) * dpiScale;
            bar.ColumnStyles[0].Width = bar.ColumnStyles[1].Width = Math.Max(37, size * 2) * dpiScale;
            bar.ColumnStyles[2].Width = Math.Max(80, size * 5 + 18) * dpiScale;
            bar.ColumnStyles[4].Width = Math.Max(140, size * 7 + 19) * dpiScale;
            bar.BackColor = AppearanceSettings.ThemeColor(appearance, "topbar-background", "#F8FAFC");
            bar.ForeColor = AppearanceSettings.ThemeColor(appearance, "body-text", "#20262E");
            foreach (Control control in bar.Controls)
            {
                var button = control as PageToolbarButton;
                if (button != null) button.ApplyAppearance(appearance);
            }
            location.BackColor = AppearanceSettings.ThemeColor(appearance, "input-background", "#FFFFFF");
            location.ForeColor = AppearanceSettings.ThemeColor(appearance, "input-text", "#20262E");
        }

        private async void InitializeWebView(object sender, EventArgs args)
        {
            try
            {
                var environment = await Ui.BrowserEnvironment("pages");
                if (IsDisposed)
                    return;

                await webView.EnsureCoreWebView2Async(environment);
                if (IsDisposed)
                    return;

                var browser = webView.CoreWebView2;
                browser.Settings.AreHostObjectsAllowed = false;
                browser.Settings.IsWebMessageEnabled = false;
                browser.NavigationStarting += delegate(object origin, CoreWebView2NavigationStartingEventArgs navigation)
                {
                    navigation.Cancel = !ExternalBrowser.CanOpen(navigation.Uri);
                };
                browser.NewWindowRequested += delegate(object origin, CoreWebView2NewWindowRequestedEventArgs popup)
                {
                    popup.Handled = true;
                    if (popup.IsUserInitiated && ExternalBrowser.CanOpen(popup.Uri))
                        browser.Navigate(popup.Uri);
                };
                browser.SourceChanged += delegate { RefreshToolbar(); };
                browser.HistoryChanged += delegate { RefreshToolbar(); };
                browser.DocumentTitleChanged += delegate { RefreshToolbar(); };
                browser.NavigationCompleted += delegate(object origin, CoreWebView2NavigationCompletedEventArgs navigation)
                {
                    RefreshToolbar();
                    if (!navigation.IsSuccess && navigation.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        Text = Path.GetFileName(startPath) + " · 网页打开失败";
                };
                browser.Navigate(new Uri(startPath).AbsoluteUri);
            }
            catch (Exception error)
            {
                if (IsDisposed)
                    return;

                Ui.ShowError(this, "无法打开内置浏览器。" + Environment.NewLine + error.Message);
                Close();
            }
        }

        private void RefreshToolbar()
        {
            var browser = webView.CoreWebView2;
            string source = browser.Source;
            Uri uri;
            var oldPath = DisplayedLocalPath;
            DisplayedLocalPath = Uri.TryCreate(source, UriKind.Absolute, out uri) && uri.IsFile ? uri.LocalPath : null;
            location.Text = DisplayedLocalPath ?? source;
            string title = browser.DocumentTitle;
            Text = (string.IsNullOrWhiteSpace(title) ? Path.GetFileName(startPath) : title) + " · 网页";
            if (oldPath != DisplayedLocalPath) host.Workspace.DocumentMoved(this);
            back.Enabled = browser.CanGoBack;
            forward.Enabled = browser.CanGoForward;
            external.Enabled = ExternalBrowser.CanOpen(source);
        }

        private void OpenAnotherFile(object sender, EventArgs args)
        {
            try
            {
                var path = Ui.ChooseHtml(this);
                if (path != null)
                    host.OpenPath(path);
            }
            catch (Exception error)
            {
                Ui.ShowError(this, error.Message);
            }
        }

        private void OpenExternal(object sender, EventArgs args)
        {
            try
            {
                ExternalBrowser.Open(webView.CoreWebView2.Source);
            }
            catch (Exception error)
            {
                Ui.ShowError(this, error.Message);
            }
        }
    }

    internal static class ExternalBrowser
    {
        private const uint AssociationIsProtocol = 0x1000;
        private const uint AssociationExecutable = 2;

        [DllImport("shlwapi.dll", CharSet = CharSet.Unicode, EntryPoint = "AssocQueryStringW")]
        private static extern uint AssocQueryString(uint flags, uint query, string association, string extra, StringBuilder output, ref uint size);

        internal static bool CanOpen(string rawUrl)
        {
            Uri uri;
            return Uri.TryCreate(rawUrl, UriKind.Absolute, out uri) &&
                (uri.Scheme == Uri.UriSchemeFile || uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
        }

        internal static void Open(string rawUrl)
        {
            if (!CanOpen(rawUrl))
                throw new InvalidOperationException("当前页面没有可打开的 HTML 地址。");

            var uri = new Uri(rawUrl);
            var executable = BrowserExecutable(AssociationIsProtocol, "https") ??
                BrowserExecutable(0, "MSEdgeHTM") ?? BrowserExecutable(0, "ChromeHTML");
            if (executable == null)
                throw new InvalidOperationException("找不到系统的网页浏览器。请在 Windows 设置中为 HTTPS 选择浏览器。");

            Process.Start(new ProcessStartInfo(executable, QuoteArgument(uri.AbsoluteUri)) { UseShellExecute = false });
        }

        private static string BrowserExecutable(uint flags, string association)
        {
            uint length = 32768;
            var path = new StringBuilder((int)length);
            uint status = AssocQueryString(flags, AssociationExecutable, association, "open", path, ref length);
            string executable = path.ToString();
            if (status != 0 || !File.Exists(executable) ||
                string.Equals(Path.GetFileName(executable), "OpenWith.exe", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(executable, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase))
                return null;

            return executable;
        }

        private static string QuoteArgument(string value)
        {
            // AbsoluteUri escapes quotes and has no trailing Windows path separator.
            return "\"" + value + "\"";
        }
    }
}
