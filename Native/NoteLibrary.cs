using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace HtmlNotes
{
    // A disk root is a browsing preference. The only source of new library
    // entries after migration is VisitNote, including first save and Save As.
    internal sealed partial class NoteLibrary
    {
        private const int Schema = 2;
        private static readonly StringComparer Paths = StringComparer.OrdinalIgnoreCase;
        private static string Registry { get { return Path.Combine(Ui.ProfileRoot, "note-library.json"); } }
        private readonly Dictionary<string, Row> known = new Dictionary<string, Row>(Paths);
        private Row state = NoteFiles.Obj("paths", new string[0], "roots", new string[0], "folders", new object[0],
            "notes", new object[0], "orders", new object[0]);
        private string revision = "0";

        private static IEnumerable<T> Entries<T>(Row row, string key)
        {
            var list = NoteFiles.Get(row, key) as IList;
            return list == null ? Enumerable.Empty<T>() : list.OfType<T>();
        }

        private static NoteLibrary Read()
        {
            var result = new NoteLibrary();
            if (!File.Exists(Registry))
            {
                // A profile created before the library may only have recent HTML.
                // Persist an empty upgraded catalog too: subsequent reads must
                // never register a file just because it's in the recent list.
                result.MigrateOpened();
                return result;
            }
            var value = NoteFiles.Json.Deserialize<Row>(File.ReadAllText(Registry, Encoding.UTF8));
            var data = NoteFiles.Get(value, "state") as Row;
            if (data == null || String.IsNullOrEmpty(NoteFiles.Str(value, "revision")))
                throw new InvalidDataException("无法读取笔记分类配置，已保留原文件。");
            result.state = data;
            result.revision = NoteFiles.Str(value, "revision");
            foreach (var row in Entries<Row>(value, "items"))
            {
                var path = NoteFiles.Str(row, "path");
                if (!String.IsNullOrEmpty(path)) result.known[path] = row;
            }
            var schema = Convert.ToInt32(NoteFiles.Get(value, "schema"));
            if (schema > Schema) throw new InvalidDataException("笔记库配置来自更新版本，请使用对应版本打开。");
            if (schema < Schema)
            {
                // Keep an exact, non-overwriting recovery copy before writing
                // any migration changes. Failure leaves the original intact.
                var backup = "note-library.before-open-only-" + DateTime.Now.ToString("yyyyMMdd-HHmmss",CultureInfo.InvariantCulture)
                    + "-" + Guid.NewGuid().ToString("N") + ".json";
                File.Copy(Registry, Path.Combine(Ui.ProfileRoot, backup), false);
                result.MigrateOpened();
            }
            return result;
        }

        private void MigrateOpened()
        {
            var retained = new HashSet<string>(Entries<string>(state, "paths")
                .Where(p => !String.IsNullOrWhiteSpace(p)), Paths);
            foreach (var n in Entries<Row>(state, "notes"))
            {
                var path = NoteFiles.Str(n, "path");
                if (!String.IsNullOrWhiteSpace(path) && (Object.Equals(NoteFiles.Get(n, "star"), true)
                    || !String.IsNullOrWhiteSpace(NoteFiles.Str(n,"alias")) || Entries<string>(n,"folders").Any()))
                    retained.Add(path);
            }
            foreach (var item in known)
                if (!String.IsNullOrEmpty(NoteFiles.Str(item.Value,"opened"))) retained.Add(item.Key);

            // The legacy recent list also contains ordinary webpages. A known
            // entry is already a note even if missing; otherwise verify its
            // header without loading attachments or initiating recovery.
            var recent = new RecentHtmlFiles().ReadStored();
            foreach (var path in recent)
            {
                if (known.ContainsKey(path)) retained.Add(path);
                else if (!String.IsNullOrWhiteSpace(path) && IsHtml(path) && File.Exists(path) && ValidHeader(path))
                    retained.Add(path);
            }
            foreach (var path in known.Keys.Where(p => !retained.Contains(p)).ToArray()) known.Remove(path);
            foreach (var path in retained)
            {
                if (known.ContainsKey(path)) continue;
                if (!IsHtml(path)) continue;
                // Explicit manual entries and classifications survive even
                // when a file is unavailable during this one-time upgrade.
                var missing = !File.Exists(path) || !ValidHeader(path);
                known[path] = Describe(path,null,missing);
            }
            state["paths"] = Entries<string>(state, "paths").Where(p => p != null && known.ContainsKey(p)).Distinct(Paths).ToArray();
            state["notes"] = Entries<Row>(state,"notes").Where(n => known.ContainsKey(NoteFiles.Str(n,"path")??"")).ToArray();
            var orders = Entries<Row>(state,"orders")
                .Where(o => !(NoteFiles.Str(o,"id")??"").StartsWith("@root:",StringComparison.Ordinal)).ToArray();
            foreach (var order in orders)
                order["items"] = Entries<string>(order,"items").Where(id => !String.IsNullOrEmpty(id)
                    && (!id.StartsWith("n:",StringComparison.Ordinal) || known.ContainsKey(id.Substring(2)))).ToArray();
            state["orders"] = orders;
            revision = Guid.NewGuid().ToString("N");
            Write();
        }

        private void Write()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Registry));
            var value = NoteFiles.Obj("schema", Schema, "revision", revision, "state", state, "items", known.Values.ToArray());
            NoteFiles.WriteFile(Registry, Encoding.UTF8.GetBytes(NoteFiles.Json.Serialize(value)), File.Exists(Registry));
        }

        private static string Iso(DateTime time) { return time.ToUniversalTime().ToString("o", CultureInfo.InvariantCulture); }

        private static bool IsHtml(string path)
        {
            var ext = Path.GetExtension(path);
            return Paths.Equals(ext, ".html") || Paths.Equals(ext, ".htm");
        }

        private static bool ValidHeader(string path)
        {
            try { return NoteFiles.HasNoteHeader(path); }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        private static Row Describe(string path, string opened, bool missing)
        {
            var info = new FileInfo(path);
            return NoteFiles.Obj("path", info.FullName, "name", info.Name, "size", missing ? (long?)null : info.Length,
                "modified", missing ? null : Iso(info.LastWriteTimeUtc), "opened", opened, "missing", missing);
        }

        internal static Row SearchDisk(string query)
        {
            // Searching may not create or migrate a catalog.
            var roots = new string[0];
            using (NoteFiles.OpenSaveLock(Registry))
            {
                if (File.Exists(Registry))
                {
                    var config = NoteFiles.Json.Deserialize<Row>(File.ReadAllText(Registry, Encoding.UTF8));
                    roots = Entries<string>(NoteFiles.Get(config,"state") as Row,"roots").ToArray();
                }
            }
            return FileDirectory.Search(new[]{NoteFiles.FilesDirectory}.Concat(roots),query);
        }

        private static bool Same(Row a, Row b)
        {
            return a == b || (a != null && b != null && NoteFiles.Str(a, "modified") == NoteFiles.Str(b, "modified")
                && NoteFiles.Str(a, "opened") == NoteFiles.Str(b, "opened")
                && Object.Equals(NoteFiles.Get(a, "missing"), NoteFiles.Get(b, "missing"))
                && Convert.ToInt64(NoteFiles.Get(a, "size")) == Convert.ToInt64(NoteFiles.Get(b, "size")));
        }

        internal static Row Load(string[] recent, bool light)
        {
            var errors = new List<string>();
            NoteLibrary snapshot;
            using (NoteFiles.OpenSaveLock(Registry)) snapshot = Read();
            var changes = new List<Row>();
            if (!light) foreach (var raw in snapshot.known.Keys)
            {
                try
                {
                    var path = Path.GetFullPath(raw);
                    Row old = snapshot.known[raw];
                    if (!IsHtml(path)) continue;
                    var exists = File.Exists(path);
                    var valid = exists && NoteFiles.HasNoteHeader(path);
                    var row = Describe(path, NoteFiles.Str(old, "opened"), !valid);
                    if (!Same(old, row)) changes.Add(row);
                }
                catch (Exception error) { errors.Add(raw + " · " + error.Message); }
            }
            // Only lock the profile during atomic merge, never during directory I/O.
            NoteLibrary current;
            using (NoteFiles.OpenSaveLock(Registry))
            {
                current = Read();
                bool dirty = false;
                if (current.revision == snapshot.revision)
                {
                    foreach (var row in changes)
                    {
                        var path = NoteFiles.Str(row, "path");
                        Row before, latest;
                        snapshot.known.TryGetValue(path, out before);
                        current.known.TryGetValue(path, out latest);
                        if (!Same(before, latest)) continue;
                        current.known[path] = row;
                        dirty = true;
                    }
                    if (dirty) current.Write();
                }
            }
            foreach (var entry in current.known)
            {
                var i = Array.FindIndex(recent, p => Paths.Equals(p, entry.Key));
                entry.Value["recent"] = i >= 0;
                entry.Value["recentIndex"] = i;
            }
            return NoteFiles.Obj("state", current.state, "revision", current.revision, "files", NoteFiles.FilesDirectory,
                "items", current.known.Values.ToArray(), "errors", errors.ToArray());
        }

        private static void ReassignMetadata(Row state, string previous, string current)
        {
            string oldKey = "n:" + previous;
            string newKey = "n:" + current.ToLowerInvariant();
            state["paths"] = Entries<string>(state, "paths")
                .Select(path => Paths.Equals(previous, path) ? current : path).Distinct(Paths).ToArray();
            var notes = Entries<Row>(state, "notes").ToList();
            var moved = notes.Find(n => Paths.Equals(previous, NoteFiles.Str(n, "path")));
            var existing = notes.Find(n => Paths.Equals(current, NoteFiles.Str(n, "path")));
            if (moved != null)
            {
                moved["path"] = current;
                // An external move may have already been discovered at the new
                // location. Preserve memberships of both cards when reconnecting.
                if (existing != null && moved != existing)
                {
                    moved["folders"] = Entries<string>(moved, "folders").Concat(Entries<string>(existing, "folders")).Distinct().ToArray();
                    if (Object.Equals(NoteFiles.Get(existing, "star"), true)) moved["star"] = true;
                    if (String.IsNullOrEmpty(NoteFiles.Str(moved, "alias"))) moved["alias"] = NoteFiles.Str(existing, "alias");
                    notes.Remove(existing);
                    state["notes"] = notes.ToArray();
                }
            }
            foreach (var order in Entries<Row>(state, "orders"))
                order["items"] = Entries<string>(order, "items").Select(key =>
                    Paths.Equals(key, oldKey) ? newKey : key).Distinct(StringComparer.Ordinal).ToArray();
        }

        private void Relocate(string previous, string current)
        {
            ReassignMetadata(state, previous, current);
            Row old, target;
            known.TryGetValue(previous, out old);
            known.TryGetValue(current, out target);
            known.Remove(previous);
            var when = new[] { NoteFiles.Str(old, "opened"), NoteFiles.Str(target, "opened") }
                .OrderByDescending(value => value, StringComparer.Ordinal).First();
            known[current] = Describe(current, when, !File.Exists(current));
            revision = Guid.NewGuid().ToString("N");
        }

        // Visits and saves change metadata, never the virtual folder revision.
        internal static void Record(string previous, string path, bool opened)
        {
            if (String.IsNullOrWhiteSpace(path)) return;
            using (NoteFiles.OpenSaveLock(Registry))
            {
                var store = Read();
                if (previous != null)
                {
                    // Saving or renaming an open tab after removal must never
                    // register the note again. Ignore untracked legacy pages.
                    if (!store.known.ContainsKey(previous)) return;
                    store.Relocate(previous, path);
                }
                else
                {
                    Row old;
                    if (!store.known.TryGetValue(path, out old) && !opened) return;
                    store.known[path] = Describe(path, opened ? Iso(DateTime.UtcNow) : NoteFiles.Str(old, "opened"), false);
                }
                store.Write();
            }
        }

        internal static Row Save(Row args)
        {
            var next = NoteFiles.Get(args, "state") as Row;
            if (next == null) throw new InvalidDataException("缺少笔记分类设置。");
            var previous = NoteFiles.Str(args, "previous");
            var current = NoteFiles.Str(args, "current");
            bool moving = !String.IsNullOrWhiteSpace(previous);
            if (moving) current = Validate(current);
            using (NoteFiles.OpenSaveLock(Registry))
            {
                var store = Read();
                if (NoteFiles.Str(args, "revision") != store.revision)
                    throw new IOException("笔记分类已在其他窗口更新，请刷新后重试。");
                if (moving)
                {
                    Row old;
                    if (!store.known.TryGetValue(previous,out old) || !Object.Equals(NoteFiles.Get(old,"missing"), true)
                            || (File.Exists(previous) && NoteFiles.HasNoteHeader(previous)))
                        throw new IOException("仅能为失效的笔记入口重新定位，请刷新后重试。");
                }
                var allowed = new HashSet<string>(store.known.Keys,Paths);
                if (moving) allowed.Add(current);
                var referenced = Entries<string>(next,"paths")
                    .Concat(Entries<Row>(next,"notes").Select(n => NoteFiles.Str(n,"path")))
                    .Concat(Entries<Row>(next,"orders").SelectMany(o => Entries<string>(o,"items"))
                        .Where(id => id != null && id.StartsWith("n:",StringComparison.Ordinal)).Select(id => id.Substring(2)));
                if (referenced.Any(name => !allowed.Contains(name)))
                    throw new IOException("请先通过画布笔记打开文件，再在虚拟目录整理。");
                store.state = next;
                if (moving) store.Relocate(previous, current);
                store.revision = Guid.NewGuid().ToString("N");
                store.Write();
                return NoteFiles.Obj("revision", store.revision);
            }
        }

        internal static string Validate(string path)
        {
            path = FileDirectory.HtmlFile(path);
            if (!NoteFiles.HasNoteHeader(path)) throw new IOException("请选择 HtmlNotes 画布笔记。");
            return path;
        }
    }

    internal sealed partial class WindowHost
    {
        internal void VisitNote(string path)
        {
            UpdateLibrary(null, path, true);
        }

        internal void UpdateLibrary(string previous, string current, bool opened)
        {
            // A failed index update must not report a successful file operation
            // as failed. Preserve the catalog; opening the library surfaces errors.
            string warning = null;
            try { NoteLibrary.Record(previous, current, opened); }
            catch (Exception error) { warning = error.Message; }
            // Let a first launch migrate the full previous recent list before
            // the new visit would evict its oldest entry.
            if (opened && previous == null) recent.Visit(current);
            LibraryChanged(null, previous, previous == null ? null : current, warning);
        }

        internal void LibraryChanged(NoteWindow sender, string previous, string current, string warning = null)
        {
            if (workspace == null || workspace.IsDisposed) return;
            foreach (var item in workspace.TabContents.OfType<NoteWindow>())
                if (item != sender) item.LibraryEvent(new { @event = "libraryChanged", previous, current, warning });
        }

        internal void RelocateRecent(string previous, string current)
        {
            if (previous != null && current != null) recent.Rename(previous, current);
        }
    }

    internal sealed partial class NoteWindow
    {
        internal void LibraryEvent(object value)
        {
            if (!editorReady || IsDisposed) return;
            try { Send(value); }
            catch (InvalidOperationException) { }
            catch (COMException) { }
        }

        internal void LibraryFocus()
        {
            LibraryEvent(new { @event = "libraryFocus" });
        }

        private object LibraryDispatch(string method, Row args)
        {
            switch (method)
            {
                case "librarySearchDisk":
                    var query = NoteFiles.Str(args, "query");
                    return Task.Run(() => NoteLibrary.SearchDisk(query));
                case "libraryLoad":
                    var recent = host.Recent.Paths;
                    return Task.Run(() => NoteLibrary.Load(recent, Object.Equals(NoteFiles.Get(args, "light"), true)));
                case "librarySave":
                    var result = NoteLibrary.Save(args);
                    var previous = NoteFiles.Str(args, "previous");
                    var current = NoteFiles.Str(args, "current");
                    host.RelocateRecent(previous, current);
                    host.LibraryChanged(this, previous, current);
                    return result;
                case "libraryPick":
                    if (Object.Equals(NoteFiles.Get(args, "folder"), true))
                    {
                        using (var dlg = new FolderBrowserDialog { ShowNewFolderButton = false,
                            Description = "添加磁盘浏览目录（不会自动收录笔记）", SelectedPath = NoteFiles.Str(args, "initial") ?? "" })
                        {
                            if (dlg.ShowDialog(this) != DialogResult.OK) return null;
                            if (!Directory.Exists(dlg.SelectedPath)) throw new DirectoryNotFoundException("目录不存在或不可访问。");
                            return Path.GetFullPath(dlg.SelectedPath);
                        }
                    }
                    var chosen = Ui.ChooseHtml(this);
                    return chosen == null ? null : NoteLibrary.Validate(chosen);
                case "libraryShow":
                    var path = FileDirectory.HtmlFile(NoteFiles.Str(args, "path"));
                    using (Process.Start(NoteLocation(path))) { }
                    return null;
                case "libraryRename":
                    return RenameLibraryFile(NoteLibrary.Validate(NoteFiles.Str(args, "path")), NoteFiles.Str(args, "name"));
                default: return LibraryTrashDispatch(method,args);
            }
        }

        private string RenameLibraryFile(string previous, string name)
        {
            if (host.Workspace.IsConfirmingClose) throw new InvalidOperationException("请先完成标签关闭确认。");
            var opened = host.Workspace.TabContents.OfType<NoteWindow>()
                .FirstOrDefault(note => String.Equals(note.DocumentPath, previous, StringComparison.OrdinalIgnoreCase));
            if (opened != null)
            {
                if (!opened.editorReady || opened.closeDecision != null)
                    throw new InvalidOperationException("笔记正在打开或关闭，请稍后再试。");
                var result = opened.RenameNote(name);
                opened.LibraryEvent(new { @event = "libraryNoteRenamed", result });
                return opened.DocumentPath;
            }
            var saved = NoteFiles.Rename(previous, name, null);
            var current = NoteFiles.Str(saved, "path");
            if (NoteFiles.Get(saved, "rename") != null) host.NoteRenamed(null, previous, current);
            return current;
        }
    }
}
