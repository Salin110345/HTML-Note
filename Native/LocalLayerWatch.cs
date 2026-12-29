using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace HtmlNotes
{
    // One explicit file, one open note tab. No sockets, services, or writes.
    internal sealed class LocalLayerWatch : IDisposable
    {
        private readonly FileSystemWatcher watcher;
        private readonly System.Threading.Timer debounce;
        private const int QuietMilliseconds = 250;
        // Running means there is an undelivered change. Access only under gate.
        private readonly System.Diagnostics.Stopwatch quiet = new System.Diagnostics.Stopwatch();
        private readonly Action<LocalLayerWatch> changed;
        private readonly object gate = new object();
        private bool ended;
        internal readonly string Token = Guid.NewGuid().ToString("N");
        internal readonly string Source;
        internal readonly string Target;

        private static void RequireLocalFile(string path)
        {
            if (String.IsNullOrWhiteSpace(path) || path.Length < 4 || !Char.IsLetter(path[0]) ||
                path[1] != ':' || path[2] != '\\' || path.IndexOf(':', 2) >= 0)
                throw new InvalidOperationException("请选择本机磁盘上的 HTML 文件。");
            var drive = new DriveInfo(Path.GetPathRoot(path)).DriveType;
            if (drive != DriveType.Fixed && drive != DriveType.Removable)
                throw new InvalidOperationException("只支持本机磁盘。");
            var current = Path.GetPathRoot(path);
            foreach (var part in path.Substring(current.Length).Split(Path.DirectorySeparatorChar))
            {
                current = Path.Combine(current, part);
                if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                    throw new InvalidOperationException("请选择本机普通文件，不支持链接或重定向文件夹。");
            }
        }

        internal LocalLayerWatch(string path, string target, Action<LocalLayerWatch> notify)
        {
            Source = NoteFiles.HtmlPath(path);
            Target = NoteFiles.HtmlPath(target);
            if (Source.Equals(Target, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("协作来源不能是当前笔记。");
            RequireLocalFile(Source);
            changed = notify;
            watcher = new FileSystemWatcher(Path.GetDirectoryName(Source), Path.GetFileName(Source));
            debounce = new System.Threading.Timer(Notify, null, Timeout.Infinite, Timeout.Infinite);
            try
            {
                watcher.IncludeSubdirectories = false;
                watcher.NotifyFilter = NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.LastWrite;
                watcher.Changed += Signal;
                watcher.Created += Signal;
                watcher.Deleted += Signal;
                watcher.Renamed += Signal;
                watcher.Error += Signal;
                watcher.EnableRaisingEvents = true;
            }
            catch { Dispose(); throw; }
        }

        private void Signal(object sender, EventArgs e)
        {
            lock (gate)
            {
                if (ended) return;
                quiet.Restart();
                debounce.Change(QuietMilliseconds, Timeout.Infinite);
            }
        }

        private void Notify(object state)
        {
            lock (gate)
            {
                // An older timer callback may already be queued when Signal
                // restarts the timer. Only deliver the latest settled burst once.
                if (ended || !quiet.IsRunning) return;
                long remaining = QuietMilliseconds - quiet.ElapsedMilliseconds;
                if (remaining > 0)
                {
                    debounce.Change(remaining, Timeout.Infinite);
                    return;
                }
                quiet.Reset();
            }
            changed(this);
        }

        internal Dictionary<string, object> Read(string token, string target)
        {
            lock (gate)
            {
                if (ended || Token != token || !Target.Equals(target, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("协作已停止或目标笔记已改变。");
            }
            if (!watcher.EnableRaisingEvents)
                throw new IOException("来源目录的监听已中断。请关闭协作后重新开启。");
            RequireLocalFile(Source);
            var result = NoteFiles.ReadNoteData(Source, true);
            if (result == null) throw new InvalidDataException("请选择 HtmlNotes 生成的单个 AI 图层笔记。");
            return result;
        }

        public void Dispose()
        {
            lock (gate) { if (ended) return; ended = true; }
            debounce.Dispose();
            watcher.Dispose();
        }
    }

    internal sealed partial class NoteWindow
    {
        private LocalLayerWatch localWatch;

        private object ChooseLocalWatch()
        {
            if (IsHome || String.IsNullOrEmpty(DocumentPath))
                throw new InvalidOperationException("请先保存目标笔记。");
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "本地协作 · 选择同名 AI 单图层文件";
                dialog.Filter = "HtmlNotes 笔记 (*.html)|*.html";
                dialog.CheckFileExists = true;
                dialog.Multiselect = false;
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return null;
                EndLocalWatch();
                localWatch = new LocalLayerWatch(dialog.FileName, DocumentPath, OnLocalLayerChanged);
                return new { token = localWatch.Token, path = localWatch.Source };
            }
        }

        private void OnLocalLayerChanged(LocalLayerWatch owner)
        {
            try
            {
                BeginInvoke(new Action(delegate {
                    if (IsDisposed || Disposing || !editorReady || owner != localWatch ||
                        webView.IsDisposed || webView.CoreWebView2 == null) return;
                    Send(new { @event = "local-layer-changed", token = owner.Token });
                }));
            }
            catch (InvalidOperationException) { /* Tab already closed. */ }
        }

        private object ReadLocalWatch(string token)
        {
            var owner = localWatch;
            var target = DocumentPath;
            if (owner == null) throw new InvalidOperationException("协作已停止。");
            // Parse off the Windows UI thread. The receiver rechecks the token before applying.
            return Task.Run(() => owner.Read(token, target));
        }

        private void EndLocalWatch()
        {
            var active = localWatch;
            localWatch = null;
            if (active != null) active.Dispose();
        }
    }
}
