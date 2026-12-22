using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    internal static Func<string, bool> HasOpenNote { get; set; }

    private static void CheckOpenNotes(string path)
    {
        var isOpen = HasOpenNote;
        if (isOpen != null && isOpen(Path.GetFullPath(path)))
            throw new IOException("请先关闭正在编辑的关联笔记标签，再移动文件或改名。" + Environment.NewLine + path);
    }

    // Journal data lives in the editor profile, never in the HTML supplied by a note author.
    // A record only contains plain filenames. Its two directories are derived from the open note.
    private static string AssetMetadataPath(string path, string category)
    {
        return Path.Combine(HtmlNotes.Ui.ProfileRoot, "Assets",
            Hash(Path.GetFullPath(path).ToUpperInvariant()).Substring(0, 32) + "." + category + ".json");
    }

    private static Data ReadAssetData(string file)
    {
        if (!File.Exists(file)) return Obj();
        CheckAssetFile(file);
        return Json.Deserialize<Data>(File.ReadAllText(file, Utf8));
    }

    private static void WriteAssetData(string file, Data value)
    {
        var parent = Path.GetDirectoryName(file);
        CheckDirectory(parent);
        Directory.CreateDirectory(parent);
        CheckAssetFile(file);
        WriteFile(file, Utf8.GetBytes(Json.Serialize(value)), File.Exists(file));
    }

    private static object OpenRecycle(string path, string type)
    {
        var root = String.IsNullOrEmpty(type);
        var kind = root ? "image" : type;
        var directory = String.IsNullOrEmpty(path) ? UnsavedBin(kind) : AssetDirectory(path, kind, true);
        if (root) directory = Path.GetDirectoryName(directory);
        CheckDirectory(directory);
        Directory.CreateDirectory(directory);
        Process.Start(new ProcessStartInfo(directory) { UseShellExecute = true });
        return null;
    }

    private static readonly Dictionary<string, HashSet<string>> CreatedAssets =
        new Dictionary<string, HashSet<string>>(FileComparer);

    private static void RememberCreatedAsset(string path, Data attachment)
    {
        // ExportCopy also constructs attachments, before the new HTML exists.
        // Only actual additions to an already-open note belong to this journal.
        if (!File.Exists(path) || !IsOwned(path, attachment)) return;
        using (OpenSaveLock(path))
        {
            var rows = LoadJournal(path);
            if (!rows.Any(row => SameAsset(row, attachment)))
            {
                var row = NewAssetRow(attachment);
                row["created"] = true;
                rows.Add(row);
                WriteJournal(path, rows);
            }
        }
        TrustCreatedAsset(path, attachment);
    }

    private static Data NewAssetRow(Data item)
    {
        var name = Path.GetFileName(Str(item, "ref"));
        return Obj("kind", Str(item, "kind"), "live", name, "original", name,
            "id", Str(item, "assetId"), "reference", Get(item, "reference"), "trashed", false);
    }

    private static void TrustCreatedAsset(string path, Data attachment)
    {
        lock (CreatedAssets)
        {
            HashSet<string> assets;
            if (!CreatedAssets.TryGetValue(path, out assets))
                CreatedAssets.Add(path, assets = new HashSet<string>(FileComparer));
            assets.Add(AssetKey(attachment));
        }
    }

    private static string AssetKey(Data attachment)
    {
        return Str(attachment, "assetId") + "/" + Path.GetFileName(Str(attachment, "ref"));
    }

    private static bool IsOwned(string path, Data attachment)
    {
        var reference = Str(attachment, "ref");
        if (!IsManagedAsset(attachment) || String.IsNullOrEmpty(reference) || Path.IsPathRooted(reference)) return false;
        var kind = Str(attachment, "kind");
        var name = FileName(Path.GetFileName(reference));
        return FileComparer.Equals(reference, AssetRef(path, kind, name)) && kind == AttachmentKind(name);
    }

    private static bool SameAsset(Data row, Data attachment)
    {
        if (Str(row, "kind") != Str(attachment, "kind")) return false;
        var id = Str(row, "id");
        return !String.IsNullOrEmpty(id) ? id == Str(attachment, "assetId") :
            (FileComparer.Equals(Str(row, "live"), Path.GetFileName(Str(attachment, "ref"))) ||
                FileComparer.Equals(Str(row, "original"), Path.GetFileName(Str(attachment, "ref"))));
    }

    private static bool HasOtherUser(string path, Data row, List<Data> active)
    {
        var live = Path.Combine(AssetDirectory(path, Str(row, "kind"), false), Str(row, "live"));
        return active.Any(a =>
        {
            var reference = Str(a, "ref");
            if (String.IsNullOrEmpty(reference)) return false;
            if (Path.IsPathRooted(reference)) return FileComparer.Equals(Path.GetFullPath(reference), live);
            return FileComparer.Equals(reference, AssetRef(path, Str(row, "kind"), Str(row, "live")));
        });
    }

    private static string JournalPath(string path)
    {
        return AssetMetadataPath(path, "moves");
    }

    private static List<Data> LoadJournal(string path)
    {
        var data = ReadAssetData(JournalPath(path));
        var owner = Convert.ToInt32(Get(data, "pid") ?? 0);
        using (var current = Process.GetCurrentProcess())
        if (owner != 0 && owner != current.Id)
        {
            try
            {
                using (var process = Process.GetProcessById(owner))
                    if (!process.HasExited && process.StartTime.ToUniversalTime().Ticks.ToString() == Str(data, "start"))
                        throw new IOException("另一窗口正在调整这份笔记的附件，请先关闭该窗口。");
            }
            catch (ArgumentException) { } // The previous editor exited without a normal close.
        }
        var rows = Children(data, "moves").ToList();
        foreach (var row in rows)
        {
            var live = RowPath(path, row, false);
            // A newly attached file has no recycle name until its first removal.
            if (String.IsNullOrEmpty(Str(row, "trash")) && Object.Equals(Get(row, "created"), true)
                && !Object.Equals(Get(row, "moving"), true) && !Object.Equals(Get(row, "trashed"), true)) continue;
            var trash = RowPath(path, row, true);
            if (Object.Equals(Get(row, "moving"), true))
            {
                var shared = Object.Equals(Get(row, "sharedMove"), true);
                if (!File.Exists(live) && !File.Exists(trash) ||
                    File.Exists(live) && File.Exists(trash) && !shared)
                    throw new IOException("上次移动附件未正常完成，请核对文件。" +
                        Environment.NewLine + live + Environment.NewLine + trash);
                row["trashed"] = !File.Exists(live);
                row.Remove("sharedMove");
                row.Remove("moving");
            }
        }
        return rows;
    }

    private static string RowPath(string path, Data row, bool trash)
    {
        var kind = Str(row, "kind");
        var name = FileName(Str(row, trash ? "trash" : "live"));
        if (AttachmentKind(name) != kind || (trash && UsedNumber(name, BinName) < 1))
            throw new InvalidDataException("附件恢复记录中的文件名无效。");
        return Path.Combine(AssetDirectory(path, kind, trash), name);
    }

    private static void WriteJournal(string path, List<Data> rows)
    {
        using (var process = Process.GetCurrentProcess())
            WriteAssetData(JournalPath(path), Obj("moves", rows, "pid", process.Id,
                "start", process.StartTime.ToUniversalTime().Ticks.ToString()));
    }

    // Stage metadata before touching the main file. A failure to write the profile
    // must not report a failed rename after the user's HTML has already moved.
    private static void RenameWithAssets(string source, string target, Action rename)
    {
        if (FileComparer.Equals(source, target))
        {
            rename();
            return;
        }
        if (File.Exists(JournalPath(target)))
            throw new IOException("目标笔记名称有未处理的附件恢复记录，请换一个笔记名称。");
        var counters = new List<string>();
        var oldJournal = JournalPath(source);
        var copyJournal = File.Exists(oldJournal);
        if (copyJournal) LoadJournal(source);
        foreach (var folder in new[] { "Figure", "Markdown", "Pdf", "Docx", "Html" })
            foreach (var prefix in new[] { "", BinName })
            {
                var from = Path.Combine(CompanionPath(source), prefix, folder);
                var to = Path.Combine(CompanionPath(target), prefix, folder);
                var counter = AssetMetadataPath(from, "sequence");
                if (!File.Exists(counter)) continue;
                WriteAssetData(AssetMetadataPath(to, "sequence"), ReadAssetData(counter));
                counters.Add(counter);
            }
        if (copyJournal) WriteAssetData(JournalPath(target), ReadAssetData(oldJournal));
        // Bin keys are local path hashes. Replace any abandoned mapping at a
        // reused filename without allowing its entries to own the incoming note.
        var oldBin = VersionBin(source);
        var newBin = VersionBin(target);
        var backupBin = newBin + "." + Guid.NewGuid().ToString("N") + ".bak";
        var stagedBin = false;
        var movedBin = false;
        try
        {
            if (File.Exists(newBin))
            {
                CheckAssetFile(newBin);
                File.Move(newBin, backupBin);
                stagedBin = true;
            }
            if (File.Exists(oldBin))
            {
                CheckAssetFile(oldBin);
                File.Move(oldBin, newBin);
                movedBin = true;
            }
            rename();
        }
        catch
        {
            if (copyJournal) TryDelete(JournalPath(target));
            if (movedBin) File.Move(newBin, oldBin);
            if (stagedBin) File.Move(backupBin,newBin);
            throw;
        }
        if (stagedBin) TryDelete(backupBin);
        if (copyJournal) TryDelete(oldJournal);
        RebaseBundlePictures(source, target);
        foreach (var file in counters) TryDelete(file);
        lock (CreatedAssets)
        {
            HashSet<string> assets;
            if (CreatedAssets.TryGetValue(source, out assets))
            {
                CreatedAssets[target] = assets;
                CreatedAssets.Remove(source);
            }
        }
    }

    private static void MoveManagedFile(string source, string target, string kind)
    {
        CheckAssetFile(source);
        if (AssetPathTaken(target)) throw new IOException("附件目标名称已被占用，请重试。" + target);
        if (kind == "html")
        {
            var document = Read(source);
            if (document != null)
            {
                var oldAssets = CompanionPath(source);
                var newAssets = CompanionPath(target);
                CheckDirectory(oldAssets);
                var note = Child(document, "note");
                RebaseRenamedAssets(note, source, target, true);
                MoveRenamedNote(source, target, oldAssets, newAssets, false, Directory.Exists(oldAssets),
                    Encode(target, note, Str(document, "projectRoot")), Str(document, "revision"));
                return;
            }
        }
        File.Move(source, target);
    }

    // A draft's public bin and each saved note's bin are separate namespaces.
    // No lookup walks into another note, the live directories or unrelated files.
    private static void RecycleLooseFile(string directory, string source, string kind)
    {
        CheckAssetFile(source);
        CheckDirectory(directory);
        using (OpenSaveLock(directory))
        {
            Directory.CreateDirectory(directory);
            var duplicate = BinDuplicate(directory, source, kind);
            if (duplicate != null) DropDuplicate(source, duplicate, kind);
            else
            {
                var target = NextAssetPath(directory, BinName, Path.GetExtension(source),
                    "回收", Path.GetFileName(source));
                MoveBundle(source, target, kind);
            }
        }
    }

    private static void ChangeLocation(string path, List<Data> rows, Data row, bool toTrash)
    {
        var kind = Str(row, "kind");
        var source = RowPath(path, row, !toTrash);
        var directory = AssetDirectory(path, kind, toTrash);
        var field = toTrash ? "trash" : "live";
        var prefix = toTrash ? BinName : (Object.Equals(Get(row, "reference"), true) ? ReferencePrefix : LoadPrefix);
        var requested = Str(row, field) == null ? null : RowPath(path, row, toTrash);
        if (!File.Exists(source))
            throw new FileNotFoundException("找不到要" + (toTrash ? "回收" : "恢复") + "的附件。" + Environment.NewLine + source);
        if (kind == "html")
        {
            CheckOpenNotes(source);
            var companion = CompanionPath(source);
            if (Directory.Exists(companion) && Read(source) != null) CheckOpenNotes(companion);
        }
        using (OpenSaveLock(directory))
        {
            Directory.CreateDirectory(directory);
            var duplicate = toTrash ? BinDuplicate(directory, source, kind) : null;
            var target = duplicate ?? NextAssetPath(directory, prefix, Path.GetExtension(source),
                toTrash ? "删除" : "恢复", Path.GetFileName(source), requested);
            var recycleFile = toTrash ? target : source;
            var peers = rows.Where(r => r != row && Object.Equals(Get(r, "trashed"), true) &&
                Str(r, "kind") == kind && FileComparer.Equals(Str(r, "trash"), Path.GetFileName(recycleFile))).ToList();
            // Never consume a pre-existing entry. For a new entry, only the final
            // restore may move it out of the bin. Earlier restores get real copies.
            var retained = Object.Equals(Get(row, "retained"), true);
            var copyBack = !toTrash && (retained || peers.Count > 0);
            var previousHash = Str(row, "binHash");
            if (!toTrash && previousHash != null && previousHash != BundleHash(source, kind))
                throw new IOException("回收站中的附件已被改动，已停止恢复，未覆盖任何文件。" + Environment.NewLine + source);
            var previous = Str(row, field);
            row[field] = Path.GetFileName(target);
            row["moving"] = true;
            if (toTrash) row["retained"] = duplicate != null &&
                (peers.Count == 0 || peers.Any(r => Object.Equals(Get(r, "retained"), true)));
            row["sharedMove"] = copyBack || duplicate != null;
            try
            {
                WriteJournal(path, rows);
                if (duplicate != null) DropDuplicate(source, duplicate, kind);
                else if (copyBack) CopyBundle(source, target, kind);
                else MoveBundle(source, target, kind);
            }
            catch
            {
                row[field] = previous;
                row["retained"] = retained;
                row.Remove("sharedMove");
                row.Remove("moving");
                if (previous == null && !Object.Equals(Get(row, "created"), true)) rows.Remove(row);
                WriteJournal(path, rows);
                throw;
            }
            row.Remove("sharedMove");
            row.Remove("moving");
            row["trashed"] = toTrash;
            row.Remove("binHash");
            if (toTrash)
            {
                // A later manual replacement must not be restored in place of the original.
                try { row["binHash"] = BundleHash(target, kind); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            WriteJournal(path, rows);
        }
    }

    private static object SyncAssets(string path, Data args)
    {
        var changes = new List<Data>();
        if (!String.IsNullOrEmpty(path))
        {
            path = HtmlPath(path);
            using (OpenSaveLock(path))
            {
                var document = Read(path);
                if (document == null) throw new InvalidOperationException("原文件已不是 HTML 笔记。");
                if (Str(args, "revision") != null && Str(document, "revision") != Str(args, "revision"))
                    throw new IOException("磁盘上的笔记已被改动，请重新打开，或另存后重试。");
                ApplyAssetChanges(path, Child(document, "note"), Children(args, "before"), Children(args, "after"), changes, false, null);
            }
        }
        return Obj("changes", changes, "notices", TakeAssetNotices());
    }

    // The caller holds the main note lock. Batch moves are reversible if a later file is
    // locked or the HTML write fails. The journal remains until close so undo survives Save.
    private static void ApplyAssetChanges(string path, Data saved, IEnumerable<Data> previous, IEnumerable<Data> next,
        List<Data> changes, bool closing, Action commit)
    {
        var before = previous.Where(a => IsOwned(path, a)).ToList();
        var active = next.ToList();
        var after = active.Where(a => IsOwned(path, a)).ToList();
        var unchanged = new HashSet<string>(after.Select(AssetKey), FileComparer);
        var rows = LoadJournal(path);
        if (!closing) RecoverHistoryRows(path,rows,after);
        // A saved reference that is still in the bin does not own a new file
        // created under the same live name while the original was absent.
        var liveUsers = active.Where(a => !IsOwned(path,a) || !rows.Any(r =>
            Object.Equals(Get(r,"trashed"),true) && SameAsset(r,a))).ToList();
        var moved = new Stack<Data>();
        var known = new HashSet<string>(AssetAttachments(saved).Where(a => IsOwned(path, a)).Select(AssetKey), FileComparer);
        lock (CreatedAssets)
        {
            HashSet<string> created;
            if (CreatedAssets.TryGetValue(path, out created)) known.UnionWith(created);
        }
        try
        {
            foreach (var item in before)
            {
                if (unchanged.Contains(AssetKey(item))) continue;
                if (rows.Any(r => SameAsset(r, item))) continue;
                var row = NewAssetRow(item);
                if (HasOtherUser(path, row, liveUsers) || after.Any(a => SameAsset(row, a))) continue;
                if (!known.Contains(AssetKey(item))) throw new InvalidOperationException("只能回收当前笔记拥有的附件。");
                if (!File.Exists(RowPath(path, row, false))) continue;
                rows.Add(row);
                ChangeLocation(path, rows, row, true);
                moved.Push(row);
            }

            // Free unsaved names first. Only then restore the saved instances,
            // so this session cannot itself force an unnecessary rename.
            foreach (var row in rows.OrderBy(r => Object.Equals(Get(r, "trashed"), true)).ToArray())
            {
                var kept = after.Where(a => SameAsset(row, a)).ToList();
                var trashed = Object.Equals(Get(row, "trashed"), true);
                if (kept.Count == 0)
                {
                    if (trashed || HasOtherUser(path, row, liveUsers)) continue;
                    if (!closing && !before.Any(a => SameAsset(row, a))) continue;
                    if (Object.Equals(Get(row, "created"), true) && Str(row, "trash") == null &&
                        !File.Exists(RowPath(path, row, false))) continue;
                    ChangeLocation(path, rows, row, true);
                    moved.Push(row);
                    continue;
                }

                if (trashed)
                {
                    ChangeLocation(path, rows, row, false);
                    moved.Push(row);
                }
                var reference = AssetRef(path, Str(row, "kind"), Str(row, "live"));
                foreach (var item in kept)
                {
                    if (Str(item, "ref") == reference) continue;
                    changes.Add(Obj("assetId", Str(row, "id"), "oldRef", Str(item, "ref"),
                        "newRef", reference, "name", Str(row, "live")));
                    item["ref"] = reference;
                    item["name"] = Str(row, "live");
                    TrustCreatedAsset(path, item);
                }
            }
            if (commit != null) commit();
        }
        catch
        {
            while (moved.Count > 0)
            {
                var row = moved.Pop();
                ChangeLocation(path, rows, row, !Object.Equals(Get(row, "trashed"), true));
            }
            throw;
        }
    }

    private static Data WriteWithAssets(string path, Data document, Data note, IEnumerable<Data> removedAssets)
    {
        var previous = Child(document, "note");
        var changes = new List<Data>();
        Data result = null;
        note.Remove("imageArchiveRequests");
        var prior = AssetAttachments(previous);
        if (removedAssets != null) prior = prior.Concat(removedAssets);
        ApplyAssetChanges(path, previous, prior, AssetAttachments(note), changes, false,
            () => { result = Write(path, note, Str(document, "projectRoot"), true); });
        return result;
    }

    // Recover only the references in the existing on-disk document. In particular,
    // do not write the in-memory canvas or replace a note author's surrounding HTML.
    private static Data RepairSavedReferences(string path, Data document)
    {
        var html = File.ReadAllText(path, Utf8);
        if (Hash(html) != Str(document, "revision"))
            throw new IOException("恢复附件期间笔记已被改动，请重新打开。");
        var start = html.IndexOf(DataStart, StringComparison.Ordinal) + DataStart.Length;
        var end = html.IndexOf(DataEnd, start, StringComparison.OrdinalIgnoreCase);
        var payload = Json.Deserialize<Data>(html.Substring(start, end - start));
        payload["note"] = Child(document, "note");
        var data = Json.Serialize(payload).Replace("<", "\\u003c").Replace(">", "\\u003e").Replace("&", "\\u0026");
        var updated = html.Substring(0, start) + data + html.Substring(end);
        WriteFile(path, Utf8.GetBytes(updated), true);
        document["revision"] = Hash(updated);
        return document;
    }

    internal static Data OpenWithRecovery(string path, bool showNotices = true)
    {
        if (!File.Exists(JournalPath(path))) return Read(path);
        using (OpenSaveLock(path))
        {
            var document = Read(path);
            if (document == null) return null;
            var saved = Child(document, "note");
            var changes = new List<Data>();
            ApplyAssetChanges(path, saved, new Data[0], AssetAttachments(saved), changes, true, () =>
            {
                if (changes.Count == 0) return;
                document = RepairSavedReferences(path, document);
            });
            RetainRecycled(path);
            TryDelete(JournalPath(path));
            if (showNotices) ShowRecoveryNotices();
            return document;
        }
    }

    private static void ShowRecoveryNotices()
    {
        var notices = TakeAssetNotices();
        if (notices.Count == 0) return;
        MessageBox.Show("以下附件的命名序号被占用，已自动改名。" + Environment.NewLine +
            String.Join(Environment.NewLine, notices.Select(n => Str(n, "operation") + " " + Str(n, "original") +
                "  " + Str(n, "planned") + " → " + Str(n, "actual") + Environment.NewLine + Str(n, "directory"))),
            "附件改名", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    internal static void FinishAssetSession(string path)
    {
        if (!String.IsNullOrEmpty(path))
        {
            if (File.Exists(JournalPath(path)) && OpenWithRecovery(path) == null)
                throw new IOException("磁盘上的文件已不是 HTML 笔记。已保留附件和恢复记录，请核对原文件。" + Environment.NewLine + path);
            lock (CreatedAssets) CreatedAssets.Remove(path);
            ForgetBundlePictures(path);
        }
        ShowRecoveryNotices();
    }

    internal static void EndAssetSession(string path)
    {
        if (String.IsNullOrEmpty(path)) return;
        try
        {
            FinishAssetSession(path);
        }
        catch (Exception error)
        {
            MessageBox.Show("附件恢复未完成。恢复记录已保留，下次打开笔记时将重试。" + Environment.NewLine +
                error.Message, "HTML 笔记", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }
}
