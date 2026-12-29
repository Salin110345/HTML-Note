using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace HtmlNotes
{
    internal sealed partial class WorkspaceWindow : Form
    {
        private sealed class Tab
        {
            internal string Id = Guid.NewGuid().ToString("N");
            internal bool Ready;
            internal bool AttachmentPending;
            internal Form Content;
            internal Panel Header;
            internal Button Label;
            internal Button Close;
        }

        private readonly WindowHost host;
        private readonly List<Tab> tabs = new List<Tab>();
        private readonly Panel content;
        private readonly Panel tabBar;
        private readonly FlowLayoutPanel tabStrip;
        private readonly Panel homeStrip;
        private readonly Button homeButton;
        private Tab home;
        private readonly FlowLayoutPanel commands;
        private readonly FlowLayoutPanel systemCommands;
        private readonly Button maximizeButton;
        private readonly Button recentButton;
        private readonly ContextMenuStrip recentMenu;
        private readonly ToolTip tips = new ToolTip();
        private Tab active;
        private Font tabFont;
        private int tabRowHeight;
        private long workspaceSequence;
        private bool decidingClose;
        private bool closeApproved;

        internal WorkspaceWindow(WindowHost host)
        {
            this.host = host;
            Text = "HTML 笔记";
            // Keep all size variants available when WinForms requests its small icon.
            // Standalone test hosts may compile these sources without app resources.
            using (var stream = typeof(WorkspaceWindow).Assembly.GetManifestResourceStream("HtmlNotes.App.ico"))
            {
                if (stream != null)
                {
                    var appIcon = new Icon(stream, SystemInformation.IconSize);
                    Icon = appIcon;
                    Disposed += delegate { appIcon.Dispose(); };
                }
            }
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            MinimumSize = new Size(630, 460);
            Size = new Size(1250, 820);
            StartPosition = FormStartPosition.CenterScreen;
            KeyPreview = true;
            FormBorderStyle = FormBorderStyle.Sizable;
            SetStyle(ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer, true);

            content = new Panel { Dock = DockStyle.Fill };
            tabBar = new Panel { Name = "WorkspaceTabBar", Dock = DockStyle.Top, Height = 52 };
            commands = new FlowLayoutPanel { Dock = DockStyle.Right, Width = 140, WrapContents = false, Padding = new Padding(3, 3, 3, 0) };
            recentButton = MakeButton("最近打开", "最近打开的 HTML");
            recentButton.Click += ShowRecent;
            var add = MakeButton("＋", "新建笔记标签");
            add.Click += delegate { host.ShowNote(NoteFiles.Create()); };
            commands.Controls.Add(add);
            commands.Controls.Add(recentButton);

            systemCommands = new FlowLayoutPanel { Dock = DockStyle.Right, Width = 160, WrapContents = false };
            var minimize = MakeButton("－", "最小化");
            minimize.Click += delegate { WindowState = FormWindowState.Minimized; };
            maximizeButton = MakeButton("□", "最大化");
            maximizeButton.Click += delegate { ToggleMaximized(); };
            var exit = MakeButton("×", "关闭窗口");
            exit.Click += delegate { Close(); };
            exit.FlatAppearance.MouseOverBackColor = Color.FromArgb(210, 60, 60);
            systemCommands.Controls.AddRange(new Control[] { minimize, maximizeButton, exit });
            tabStrip = new FlowLayoutPanel { Name = "WorkspaceTabStrip", Dock = DockStyle.Fill, WrapContents = false, Padding = new Padding(5, 3, 5, 0) };
            homeStrip = new Panel { Dock = DockStyle.Left, Width = 88 };
            homeButton = MakeButton("首页", "首页");
            homeButton.Name = "WorkspaceHome";
            homeButton.TextImageRelation = TextImageRelation.ImageBeforeText;
            homeButton.Disposed += delegate { if (homeButton.Image != null) homeButton.Image.Dispose(); };
            homeButton.Click += delegate { if (!decidingClose) host.ShowHome(); };
            homeStrip.Controls.Add(homeButton);
            tabBar.Controls.Add(tabStrip);
            tabBar.Controls.Add(homeStrip);
            tabBar.Controls.Add(commands);
            tabBar.Controls.Add(systemCommands);
            foreach (Control strip in new Control[] { tabBar, tabStrip, homeStrip, commands, systemCommands })
            {
                strip.MouseDown += NativeCaptionDown;
                strip.MouseMove += NativeCaptionMove;
                strip.MouseUp += delegate { captionStart = null; };
            }
            Controls.Add(content);
            Controls.Add(tabBar);
            tabBar.ClientSizeChanged += delegate { FitTabBar(); };
            recentMenu = new ContextMenuStrip { ShowImageMargin = false };

            host.AppearanceChanged += ApplyAppearance;
            Shown += ApplyAppearance;
            SizeChanged += delegate { UpdateFrame(); };
            ResizeEnd += delegate { PublishWorkspace(); };
            DpiChanged += delegate
            {
                if (IsHandleCreated) BeginInvoke(new Action(() =>
                {
                    if (IsDisposed || Disposing) return;
                    ApplyAppearance(this, EventArgs.Empty);
                    PublishWorkspace();
                }));
            };
            FormClosing += RequestWindowClose;
            FormClosed += delegate
            {
                host.AppearanceChanged -= ApplyAppearance;
                recentMenu.Dispose();
                tips.Dispose();
                if (tabFont != null) tabFont.Dispose();
            };
            ApplyAppearance(this, EventArgs.Empty);
        }

        internal Form ActiveContent { get { return active == null ? null : active.Content; } }
        internal IEnumerable<Form> TabContents
        {
            get
            {
                if (home != null) yield return home.Content;
                foreach (var item in tabs) yield return item.Content;
            }
        }
        internal bool IsConfirmingClose { get { return decidingClose; } }

        private Tab FindTab(NoteWindow source)
        {
            if (source == null || source.IsDisposed || Disposing || IsDisposed) return null;
            if (home != null && home.Content == source) return home;
            return tabs.FirstOrDefault(item => item.Content == source);
        }

        private object WorkspaceState(Tab viewer)
        {
            // A newly created editor may report ready after a different tab has
            // already been selected. Its DOM always owns its own editable title.
            return new
            {
                sequence = ++workspaceSequence,
                tabs = tabs.Select(item =>
                {
                    var note = item.Content as NoteWindow;
                    var page = item.Content as PageWindow;
                    string path = note != null ? note.DocumentPath : page == null ? null : page.DisplayedLocalPath;
                    string name = note != null ? note.TabName :
                        String.IsNullOrEmpty(path) ? item.Label.Text : Path.GetFileName(path);
                    return new { id = item.Id, name = name, path = path ?? "",
                        dirty = (note != null && note.IsDirty) || item.AttachmentPending, canRename = note != null };
                }).ToArray(),
                active = viewer.Id,
                maximized = WindowState == FormWindowState.Maximized
            };
        }

        internal object WorkspaceReady(NoteWindow source)
        {
            var tab = FindTab(source);
            if (tab == null) throw new InvalidOperationException("当前标签已关闭。");
            return WorkspaceState(tab);
        }

        internal void WorkspaceConnected(NoteWindow source)
        {
            var tab = FindTab(source);
            if (tab == null) return;
            tab.Ready = true;
            if (tab == active) tabBar.Visible = false;
        }

        internal void UseNativeBar(NoteWindow source)
        {
            var tab = FindTab(source);
            if (tab == null) return;
            tab.Ready = false;
            if (tab == active) tabBar.Visible = true;
        }

        internal void PublishWorkspace()
        {
            if (IsDisposed || Disposing || active == null || !active.Ready) return;
            var note = active.Content as NoteWindow;
            if (note != null && !note.SendWorkspace(WorkspaceState(active))) UseNativeBar(note);
        }

        internal void DocumentMoved(Form source)
        {
            var tab = tabs.FirstOrDefault(item => item.Content == source);
            if (tab == null || tab.Content.IsDisposed || Disposing || IsDisposed) return;
            UpdateTabTitle(tab);
            PublishWorkspace();
        }

        internal void WorkspaceAction(NoteWindow source, Dictionary<string, object> args)
        {
            var origin = FindTab(source);
            if (origin == null) return;
            var action = NoteFiles.Str(args, "action");
            // Background attachment saves may finish after switching to another tab.
            // This display flag must never replace NoteWindow's own close checks.
            if (action == "pending")
            {
                object value = NoteFiles.Get(args, "pending");
                if (origin == home || !(value is bool) || origin.AttachmentPending == (bool)value) return;
                origin.AttachmentPending = (bool)value;
                UpdateTabTitle(origin);
                PublishWorkspace();
                return;
            }
            if (origin != active || !origin.Ready || decidingClose) return;
            var id = NoteFiles.Str(args, "id");
            // Recheck the originating view after leaving WebMessageReceived. A tab
            // can move or disappear before the queued command reaches the UI thread.
            BeginInvoke(new Action(() =>
            {
                if (Disposing || IsDisposed || decidingClose || origin != active || !origin.Ready || source.IsDisposed) return;
                try
                {
                    switch (action)
                    {
                        case "home": host.ShowHome(); break;
                        case "activate":
                        case "close":
                            var target = tabs.FirstOrDefault(item => item.Id == id);
                            if (target == null || target.Content.IsDisposed) { PublishWorkspace(); break; }
                            if (action == "activate") SelectTab(target);
                            else RequestTabClose(target.Content);
                            break;
                        case "recent": ShowRecentAt(source.WorkspacePosition(args)); break;
                        case "minimize": WindowState = FormWindowState.Minimized; break;
                        case "maximize": ToggleMaximized(); break;
                        case "exit": Close(); break;
                        case "drag": BeginCaptionDrag(); break;
                    }
                }
                catch (Exception error) { if (!IsDisposed) Ui.ShowError(this, error.Message); }
            }));
        }

        internal static int MenuCoordinate(object value, double scale, int length)
        {
            if (length <= 1 || !(value is int || value is double || value is decimal || value is long)) return 0;
            var pixels = Convert.ToDouble(value) * scale;
            return pixels > 0 ? (int)Math.Min(length - 1, Math.Round(pixels)) : 0;
        }

        internal bool ActivateHome()
        {
            if (home == null || home.Content.IsDisposed) return false;
            SelectTab(home);
            ((NoteWindow)home.Content).LibraryFocus();
            return true;
        }

        internal bool ActivateNote(string path)
        {
            var tab = tabs.FirstOrDefault(item =>
            {
                var note = item.Content as NoteWindow;
                return note != null && String.Equals(note.DocumentPath, path, StringComparison.OrdinalIgnoreCase);
            });
            if (tab == null) return false;
            SelectTab(tab);
            return true;
        }

        internal bool ActivatePage(string path)
        {
            var tab = tabs.FirstOrDefault(item =>
            {
                var page = item.Content as PageWindow;
                return page != null && String.Equals(page.DisplayedLocalPath, path, StringComparison.OrdinalIgnoreCase);
            });
            if (tab == null) return false;
            SelectTab(tab);
            return true;
        }

        internal void AddTab(Form editor)
        {
            // The pinned home control is never part of the scrolling tab strip.
            // A direct file launch does not initialize an extra WebView until needed.
            var note = editor as NoteWindow;
            if (note != null && note.IsHome)
            {
                home = new Tab { Id = "home", Content = editor, Header = homeStrip, Label = homeButton };
                editor.FormClosed += delegate {
                    if (active == home) active = null;
                    home = null;
                    if (Disposing || IsDisposed || closeApproved || active != null) return;
                    if (tabs.Count > 0) SelectTab(tabs[0]);
                    else tabBar.Visible = true;
                };
                AttachContent(home);
                return;
            }
            var tab = new Tab { Content = editor, Header = new Panel(), Label = MakeButton("", "打开标签"), Close = MakeButton("×", "关闭标签") };
            tab.Header.Margin = new Padding(0, 0, 4, 0);
            tab.Label.Dock = DockStyle.Fill;
            tab.Label.TextAlign = ContentAlignment.MiddleLeft;
            tab.Label.AutoEllipsis = true;
            tab.Close.Dock = DockStyle.Right;
            tab.Label.Click += delegate { if (!decidingClose) SelectTab(tab); };
            tab.Close.Click += delegate { RequestTabClose(editor); };
            tab.Header.Controls.Add(tab.Label);
            tab.Header.Controls.Add(tab.Close);
            tabs.Add(tab);
            tabStrip.Controls.Add(tab.Header);

            editor.TextChanged += delegate { UpdateTabTitle(tab); PublishWorkspace(); };
            editor.FormClosed += delegate { RemoveTab(tab); };
            UpdateTabTitle(tab);
            AttachContent(tab);
        }

        private void AttachContent(Tab tab)
        {
            var editor = tab.Content;
            editor.TopLevel = false;
            editor.FormBorderStyle = FormBorderStyle.None;
            editor.MinimumSize = Size.Empty;
            editor.Dock = DockStyle.Fill;
            content.Controls.Add(editor);
            ApplyAppearance(this, EventArgs.Empty);
            SelectTab(tab);
        }

        private Button MakeButton(string caption, string hint)
        {
            var button = new Button { Text = caption, AccessibleName = hint, FlatStyle = FlatStyle.Flat, Margin = Padding.Empty, UseVisualStyleBackColor = false, UseMnemonic = false };
            button.FlatAppearance.BorderSize = 0;
            tips.SetToolTip(button, hint);
            return button;
        }

        private void UpdateTabTitle(Tab tab)
        {
            string title = tab.Content.Text;
            foreach (var ending in new[] { " · HTML 笔记", " · 网页" })
                if (title.EndsWith(ending, StringComparison.Ordinal)) title = title.Substring(0, title.Length - ending.Length);
            var note = tab.Content as NoteWindow;
            var page = tab.Content as PageWindow;
            if (note != null) title = (note.IsDirty || tab.AttachmentPending ? "* " : "") + note.TabName;
            tab.Label.Text = title;
            tab.Label.AccessibleName = title;
            tips.SetToolTip(tab.Label, (note != null ? note.DocumentPath : page == null ? null : page.DisplayedLocalPath) ?? title);
            tab.Close.AccessibleName = "关闭 " + title;
            if (active == tab) UpdateWindowTitle(tab);
        }

        private void UpdateWindowTitle(Tab tab)
        {
            string title = tab.Content.Text;
            Text = title;
        }

        private void SelectTab(Tab tab)
        {
            if (tab == null || tab.Content.IsDisposed) return;
            if (tab == active) { PublishWorkspace(); return; }
            if (active != null) active.Content.Hide();
            active = tab;
            tabBar.Visible = !tab.Ready;
            tab.Content.Show();
            tab.Content.BringToFront();
            UpdateWindowTitle(tab);
            ColorTabs(AppearanceSettings.Load());
            if (!tab.Ready && tab != home) tabStrip.ScrollControlIntoView(tab.Header);
            tab.Content.Focus();
            PublishWorkspace();
        }

        internal void RequestTabClose(Form editor)
        {
            var tab = tabs.FirstOrDefault(item => item.Content == editor);
            if (tab == null || decidingClose) return;
            var before = active;
            SelectTab(tab);
            SetClosing(true);
            Confirm(tab, approved =>
            {
                var note = editor as NoteWindow;
                if (approved && note != null && !editor.IsDisposed) approved = note.CompleteAssetClose();
                SetClosing(false);
                if (approved && !editor.IsDisposed)
                {
                    if (before != null && before != tab && (before == home || tabs.Contains(before))) SelectTab(before);
                    editor.Close();
                }
            });
        }

        private void RemoveTab(Tab tab)
        {
            int index = tabs.IndexOf(tab);
            if (index < 0) return;
            bool wasActive = active == tab;
            if (wasActive) active = null;
            tabs.RemoveAt(index);
            tab.Header.Dispose();
            if (Disposing || IsDisposed || closeApproved) return;
            if (tabs.Count == 0) { FitTabBar(); if (!decidingClose) host.ShowHome(); }
            else
            {
                FitTabBar();
                if (wasActive) SelectTab(tabs[Math.Min(index, tabs.Count - 1)]);
                else PublishWorkspace();
            }
        }

        internal async Task<bool> CloseForRemoval(NoteWindow[] editors)
        {
            if (decidingClose) return false;
            var before = active;
            var targets = tabs.Where(t => editors.Contains(t.Content as NoteWindow)).ToArray();
            SetClosing(true);
            try
            {
                foreach (var tab in targets)
                {
                    SelectTab(tab);
                    var answer = new TaskCompletionSource<bool>();
                    Confirm(tab, ok => BeginInvoke(new Action(() => answer.TrySetResult(ok))));
                    if (!await answer.Task) return false;
                }
                foreach (var tab in targets)
                {
                    if (!((NoteWindow)tab.Content).CompleteAssetClose()) return false;
                    tab.Content.Close();
                }
                return true;
            }
            finally
            {
                SetClosing(false);
                if (before != null && (before == home || tabs.Contains(before))) SelectTab(before);
            }
        }

        private static void Confirm(Tab tab, Action<bool> complete)
        {
            var note = tab.Content as NoteWindow;
            if (note == null) complete(true);
            else note.ConfirmClose(complete);
        }

        private void RequestWindowClose(object sender, FormClosingEventArgs args)
        {
            if (args.CloseReason != CloseReason.UserClosing || closeApproved || tabs.Count == 0) return;
            args.Cancel = true;
            if (decidingClose) return;
            SetClosing(true);
            var snapshot = tabs.ToArray();
            var wasActive = active;
            BeginInvoke(new Action(() => ConfirmTabs(snapshot, 0, wasActive)));
        }

        private void ConfirmTabs(Tab[] snapshot, int index, Tab wasActive)
        {
            if (index == snapshot.Length)
            {
                // Settle nested notes before a parent can move their companion directory.
                // A cancellation while confirming any tab must leave every note in place.
                foreach (var item in snapshot.OrderByDescending(t =>
                    t.Content is NoteWindow ? (((NoteWindow)t.Content).DocumentPath ?? "").Length : Int32.MaxValue))
                {
                    if (item.Content.IsDisposed) continue;
                    var note = item.Content as NoteWindow;
                    if (note != null && !note.CompleteAssetClose())
                    {
                        SetClosing(false);
                        SelectTab(item);
                        return;
                    }
                    item.Content.Close();
                }
                closeApproved = true;
                Close();
                return;
            }
            var tab = snapshot[index];
            if (!(tab.Content is NoteWindow)) { ConfirmTabs(snapshot, index + 1, wasActive); return; }
            SelectTab(tab);
            Confirm(tab, approved =>
            {
                if (approved) ConfirmTabs(snapshot, index + 1, wasActive);
                else { SetClosing(false); SelectTab(wasActive); }
            });
        }

        private void SetClosing(bool closing)
        {
            decidingClose = closing;
            homeButton.Enabled = commands.Enabled = systemCommands.Enabled = tabStrip.Enabled = !closing;
        }

        internal void WebShortcut(Form sender, KeyEventArgs key)
        {
            if (ActiveContent != sender || !IsTabShortcut(key.KeyData)) return;
            key.Handled = key.SuppressKeyPress = true;
            QueueTabShortcut(key.KeyData);
        }

        private static bool IsTabShortcut(Keys keys)
        {
            return keys == (Keys.Control | Keys.W) || keys == (Keys.Control | Keys.Tab) ||
                keys == (Keys.Control | Keys.Shift | Keys.Tab);
        }

        protected override bool ProcessCmdKey(ref Message message, Keys keys)
        {
            if (!IsTabShortcut(keys)) return base.ProcessCmdKey(ref message, keys);
            QueueTabShortcut(keys);
            return true;
        }

        private void QueueTabShortcut(Keys keys)
        {
            // WebView2 accelerator callbacks are synchronous. Do not wait on WebView2
            // for the close decision or focus a different renderer inside the callback.
            var origin = active;
            if (origin == null || decidingClose || !IsHandleCreated) return;
            BeginInvoke(new Action(() =>
            {
                if (IsDisposed || decidingClose || origin != active) return;
                if (keys == (Keys.Control | Keys.W)) { RequestTabClose(origin.Content); return; }
                if (tabs.Count == 0) return;
                int step = (keys & Keys.Shift) == Keys.Shift ? -1 : 1;
                int index = tabs.IndexOf(active) + step;
                if (active == home && step == -1) index = tabs.Count - 1;
                if (index < 0 || index >= tabs.Count) host.ShowHome();
                else SelectTab(tabs[index]);
            }));
        }

        private void ShowRecent(object sender, EventArgs args)
        {
            ShowRecentAt(recentButton.PointToScreen(new Point(0, recentButton.Height)));
        }

        private void ShowRecentAt(Point screenPoint)
        {
            foreach (var item in recentMenu.Items.Cast<ToolStripItem>().ToArray()) item.Dispose();
            foreach (string file in host.Recent.Paths)
            {
                var item = new ToolStripMenuItem(Path.GetFileName(file).Replace("&", "&&")) { ToolTipText = file, AutoToolTip = true };
                if (File.Exists(file)) item.Click += delegate { OpenRecent(file); };
                else
                {
                    item.Text += "（找不到文件）";
                    item.DropDownItems.Add("重新定位…", null, delegate
                    {
                        var selected = Ui.ChooseHtml(this);
                        if (selected != null && OpenRecent(selected))
                        {
                            host.Recent.Remove(file);
                            if (ActiveContent is NoteWindow) host.UpdateLibrary(file, selected, true);
                            else host.LibraryChanged(null, null, null);
                        }
                    });
                    item.DropDownItems.Add("从最近记录移除", null, delegate
                    {
                        host.Recent.Remove(file);
                        host.LibraryChanged(null, null, null);
                    });
                }
                recentMenu.Items.Add(item);
            }
            if (recentMenu.Items.Count == 0) recentMenu.Items.Add(new ToolStripMenuItem("暂无最近打开的文件") { Enabled = false });
            recentMenu.Show(screenPoint);
        }

        private bool OpenRecent(string file)
        {
            try { host.OpenPath(file); return true; }
            catch (Exception error) { Ui.ShowError(this, error.Message); return false; }
        }

        private void ApplyAppearance(object sender, EventArgs args)
        {
            var appearance = AppearanceSettings.Load();
            int size = AppearanceSettings.FontSize(appearance);
            if (tabFont == null || Math.Abs(tabFont.Size - size * 72f / 96f) > 0.01)
            {
                var old = tabFont;
                tabFont = new Font(SystemFonts.MessageBoxFont.FontFamily, size * 72f / 96f);
                tabBar.Font = tabFont;
                recentMenu.Font = tabFont;
                if (old != null) old.Dispose();
            }
            float scale = DeviceDpi / 96f;
            tabRowHeight = (int)(Math.Max(30, size + 13) * scale);
            UpdateFrame();
            int systemWidth = (int)(38 * scale);
            systemCommands.Padding = new Padding((int)(38 * scale), commands.Padding.Top, 0, 0);
            systemCommands.Width = systemCommands.Padding.Horizontal + 3 * systemWidth;
            foreach (Control item in systemCommands.Controls) item.Size = new Size(systemWidth, tabRowHeight);
            var logoSize = (int)(20 * scale);
            if (homeButton.Image == null || homeButton.Image.Width != logoSize)
            {
                var previous = homeButton.Image;
                using (var logo = new Icon(Icon, logoSize, logoSize)) homeButton.Image = logo.ToBitmap();
                if (previous != null) previous.Dispose();
            }
            homeStrip.Width = (int)(Math.Max(78, size * 4 + 15) * scale);
            homeButton.SetBounds(tabStrip.Padding.Left, tabStrip.Padding.Top, homeStrip.Width - tabStrip.Padding.Left, tabRowHeight);
            commands.Width = (int)(Math.Max(125, size * 6 + 40) * scale);
            commands.Controls[0].Size = new Size((int)(30 * scale), tabRowHeight);
            recentButton.Size = new Size(commands.Width - commands.Controls[0].Width - commands.Padding.Horizontal - 2, tabRowHeight);
            foreach (var tab in tabs)
            {
                tab.Header.Size = new Size((int)(Math.Max(156, size * 7 + 42) * scale), tabRowHeight);
                tab.Close.Width = (int)(27 * scale);
            }
            FitTabBar();
            ColorTabs(appearance);
        }

        private void FitTabBar()
        {
            if (tabRowHeight == 0 || Disposing || IsDisposed) return;
            // Use the space before scrollbars are applied, including the gap around each tab.
            int available = tabBar.ClientSize.Width - commands.Width - homeStrip.Width - systemCommands.Width;
            int required = tabStrip.Padding.Horizontal + tabs.Sum(tab => tab.Header.Width + tab.Header.Margin.Horizontal);
            bool overflow = tabs.Count > 0 && required > available;
            if (!overflow && tabStrip.AutoScroll)
            {
                tabStrip.AutoScrollPosition = Point.Empty;
                tabStrip.AutoScroll = false;
            }

            int height = tabRowHeight + Math.Max(tabStrip.Padding.Vertical, commands.Padding.Vertical);
            if (overflow) height += SystemInformation.HorizontalScrollBarHeight;
            if (tabBar.Height != height) tabBar.Height = height;
            if (overflow && !tabStrip.AutoScroll) tabStrip.AutoScroll = true;
            if (overflow && active != null && active != home && !active.Ready) tabStrip.ScrollControlIntoView(active.Header);
        }

        private void ColorTabs(Dictionary<string, object> appearance)
        {
            tabBar.BackColor = AppearanceSettings.ThemeColor(appearance, "topbar-background", "#F8FAFC");
            BackColor = tabBar.BackColor;
            frameColor = AppearanceSettings.ThemeColor(appearance, "button-border", "#CCD5DA");
            Invalidate();
            Color foreground = AppearanceSettings.ThemeColor(appearance, "body-text", "#20262E");
            Color selected = AppearanceSettings.ThemeColor(appearance, "selected-background", "#DDECE6");
            Color selectedText = AppearanceSettings.ThemeColor(appearance, "selected-text", "#20262E");
            Color ordinary = AppearanceSettings.ThemeColor(appearance, "toolbar-background", "#EDF3F1");
            homeButton.BackColor = home != null && active == home ? selected : ordinary;
            homeButton.ForeColor = home != null && active == home ? selectedText : foreground;
            foreach (var tab in tabs)
            {
                tab.Label.BackColor = tab.Close.BackColor = active == tab ? selected : ordinary;
                tab.Label.ForeColor = tab.Close.ForeColor = active == tab ? selectedText : foreground;
            }
            foreach (Control command in commands.Controls)
            {
                command.BackColor = ordinary;
                command.ForeColor = foreground;
            }
            foreach (Control command in systemCommands.Controls)
            {
                command.BackColor = tabBar.BackColor;
                command.ForeColor = foreground;
            }
        }
    }
}
