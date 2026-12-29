using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    // Each tab owns a lease. A second process can see only snapshots whose
    // writer has gone away. No path supplied by the page is a recovery path.
    internal sealed class CanvasRecovery : IDisposable
    {
        private static string Root { get { return Path.Combine(HtmlNotes.Ui.ProfileRoot, "CanvasRecovery"); } }
        private readonly string folder;
        private FileStream lease;
        private string signature;
        private List<Data> assets;
        private readonly object gate = new object();
        private bool closed;

        internal CanvasRecovery() : this(Guid.NewGuid().ToString("N"), true) { }

        private CanvasRecovery(string id, bool create)
        {
            Guid key;
            if (!Guid.TryParseExact(id, "N", out key)) throw new InvalidDataException("恢复记录无效。");
            CheckDirectory(Root);
            folder = Path.Combine(Root, key.ToString("N"));
            CheckDirectory(folder);
            if (create) Directory.CreateDirectory(folder);
            var file = Path.Combine(folder, "active");
            CheckAssetFile(file);
            lease = new FileStream(file, create ? FileMode.CreateNew : FileMode.Open,
                FileAccess.ReadWrite, FileShare.None);
        }

        private string Manifest { get { return Path.Combine(folder, "canvas.json"); } }

        internal static List<Data> List()
        {
            var result = new List<Data>();
            CheckDirectory(Root);
            if (!Directory.Exists(Root)) return result;
            foreach (var item in Directory.EnumerateDirectories(Root))
            {
                var key = Path.GetFileName(item);
                Guid ignored;
                if (!Guid.TryParseExact(key, "N", out ignored)) continue;
                try
                {
                    using (var stored = new CanvasRecovery(key, false))
                    {
                        if (!File.Exists(stored.Manifest)) continue;
                        var data = ReadAssetData(stored.Manifest);
                        var path = Str(data, "path");
                        result.Add(Obj("key", key, "path", path, "name",
                            String.IsNullOrEmpty(path) ? (Str(data, "name") ?? "未命名画布") : Path.GetFileName(path),
                            "time", File.GetLastWriteTime(stored.Manifest).ToString("yyyy-MM-dd HH:mm:ss")));
                    }
                }
                catch (IOException) { } // A live tab owns this lease.
                catch (UnauthorizedAccessException) { }
                catch (InvalidOperationException) { }
                catch (ArgumentException) { }
            }
            return result.OrderByDescending(d => Str(d, "time")).ToList();
        }

        internal static CanvasRecovery Claim(string key) { return new CanvasRecovery(key, false); }

        internal Data Read()
        {
            if (!File.Exists(Manifest)) throw new FileNotFoundException("恢复副本已被处理。");
            var saved = ReadAssetData(Manifest);
            var note = ValidateNote(Get(saved, "note"));
            foreach (var asset in AssetAttachments(note).Where(IsManagedAsset))
            {
                var file = Path.GetFullPath(Str(asset, "ref"));
                if (!file.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("恢复附件超出副本目录。");
                CheckAssetFile(file);
            }
            return saved;
        }

        // Detach the review copy before opening it. Its first Ctrl+S must
        // still ask for a new file. Managed edits cannot reach the original.
        internal static Data Stage(Data saved, IntPtr owner)
        {
            var note = CopyModel(Get(saved, "note"));
            var created = new List<string>();
            try
            {
                CopyActiveAssets(null, CopyTarget(null, owner), note, created, true, false);
                RecordDraftCopies(owner, created);
                var path = Str(saved, "path");
                var name = String.IsNullOrEmpty(path) ? Str(saved, "name") : Path.GetFileNameWithoutExtension(path);
                var data = Wrap(null, note, ProjectRoot, null);
                data["recoveryName"] = (String.IsNullOrWhiteSpace(name) ? "未命名画布" : name) + "_恢复副本";
                return data;
            }
            catch { UndoCopies(created); throw; }
        }

        internal Data Write(string path, Data args)
        {
            lock (gate)
            {
                if (closed) return null;
                var note = ValidateNote(Get(args, "note"));
                // args is the deserialized, private WebView message, never
                // the loaded document. Direct links keep their original refs.
                var managed = AssetAttachments(note).Where(IsManagedAsset).ToList();
                var stamp = new List<object>();
                foreach (var asset in managed)
                {
                    var token = Str(asset, "pendingData");
                    if (token != null) stamp.Add(token);
                    else
                    {
                        var file = new FileInfo(ResolveAttachment(path, asset));
                        stamp.Add(new object[] { file.FullName, file.Length, file.LastWriteTimeUtc.Ticks, Get(asset, "reference") });
                    }
                }
                var fingerprint = Json.Serialize(stamp);
                var previous = assets;
                if (signature != fingerprint)
                {
                    var target = Path.Combine(folder, Guid.NewGuid().ToString("N").Substring(0,10) + ".html");
                    var created = new List<string>();
                    try { CopyActiveAssets(path, target, note, created, true, false); }
                    catch { UndoCopies(created); throw; }
                }
                else
                {
                    for (int i = 0; i < managed.Count; i++)
                    {
                        var asset = managed[i];
                        foreach (var field in new[] { "ref", "name", "assetId", "managed", "mode" })
                            asset[field] = Get(assets[i], field);
                        asset.Remove("pendingData");
                        asset.Remove("pending");
                    }
                }
                WriteAssetData(Manifest, Obj("path", path, "name", Str(args, "name"), "note", note));
                if (signature != fingerprint && previous != null)
                    foreach (var dir in previous.Select(a => Path.GetDirectoryName(Path.GetDirectoryName(Str(a, "ref")))).Distinct(FileComparer))
                        RemoveCache(dir);
                signature = fingerprint;
                assets = managed;
                return Obj("ok", true);
            }
        }

        private void RemoveCache(string directory)
        {
            // Only remove generated companion directories. Never follow a
            // junction, a supplied attachment path or a linked child.
            try
            {
                if (!Directory.Exists(directory) || !FileComparer.Equals(Path.GetDirectoryName(directory), folder)
                    || !Path.GetFileName(directory).EndsWith(CompanionSuffix, StringComparison.Ordinal)) return;
                var files = new List<string>();
                var dirs = new List<string>();
                SnapshotTree(directory, files, dirs);
                foreach (var file in files) TryDelete(file);
                foreach (var d in dirs.OrderByDescending(x => x.Length))
                    if (!Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d, false);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        internal void Clear()
        {
            lock (gate)
            {
                if (closed) return;
                CheckDirectory(folder);
                File.Delete(Manifest);
                foreach (var dir in Directory.GetDirectories(folder, "*" + CompanionSuffix)) RemoveCache(dir);
                Dispose();
                TryDelete(Path.Combine(folder, "active"));
                if (!Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder, false);
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                closed = true;
                lease.Dispose();
            }
        }
    }
}

namespace HtmlNotes
{
    internal sealed partial class WindowHost
    {
        private bool recoveryOffered;

        internal object RecoveryList(bool manual)
        {
            if (recoveryOffered && !manual) return null;
            recoveryOffered = true;
            return NoteFiles.CanvasRecovery.List();
        }

        internal void ChooseRecovery(string key, string action)
        {
            EnsureTabsAvailable();
            var stored = NoteFiles.CanvasRecovery.Claim(key);
            try
            {
                var saved = stored.Read();
                if (action == "original") { OpenPath(NoteFiles.Str(saved, "path")); return; }
                if (action == "discard") { stored.Clear(); return; }
                if (action != "copy") throw new InvalidOperationException("请选择恢复操作。");
                var editor = new NoteWindow(this, NoteFiles.Create());
                try
                {
                    editor.RestoreCanvas(saved, stored);
                    ShowWindow(editor);
                    stored = null;
                }
                catch { editor.Dispose(); throw; }
            }
            finally { if (stored != null) stored.Dispose(); }
        }
    }

    internal sealed partial class NoteWindow
    {
        private NoteFiles.CanvasRecovery recovery;

        internal void RestoreCanvas(Data saved, NoteFiles.CanvasRecovery stored)
        {
            document = NoteFiles.CanvasRecovery.Stage(saved, draftOwner = Handle);
            recovery = stored;
            dirty = true;
            draftTitle = NoteFiles.Str(document, "recoveryName");
            UpdateTitle();
        }

        private object Checkpoint(Data args)
        {
            if (IsHome || assetsSettled) return null;
            if (NoteFiles.Get(args, "note") == null)
            {
                if (!dirty) ClearRecovery();
                return null;
            }
            if (!dirty) return null;
            if (recovery == null) recovery = new NoteFiles.CanvasRecovery();
            var target = recovery;
            var path = DocumentPath;
            return Task.Run(() => target.Write(path, args));
        }

        private void ClearRecovery()
        {
            if (recovery == null) return;
            try { recovery.Clear(); }
            catch (Exception error)
            {
                recovery.Dispose();
                Ui.ShowError(this, "画布恢复记录未清理，请在下次启动时核对副本。" + Environment.NewLine + error.Message);
            }
            finally { recovery = null; }
        }
    }
}
