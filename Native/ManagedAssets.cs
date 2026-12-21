using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    private const string LoadPrefix = "装载";
    private const string ReferencePrefix = "引用";
    private const string BinName = "回收站";
    private static readonly StringComparer FileComparer = StringComparer.OrdinalIgnoreCase;

    // Traverse the model, not the layer panel. A collapsed container still owns its attachments.
    private static IEnumerable<Data> AssetObjects(Data note)
    {
        return Children(note, "pages").SelectMany(ObjectsInLayers);
    }

    private static IEnumerable<Data> ObjectsInLayers(Data owner)
    {
        foreach (var layer in Children(owner, "layers"))
            foreach (var item in Children(layer, "objects"))
            {
                yield return item;
                var container = Child(item, "container");
                if (container != null)
                    foreach (var nested in ObjectsInLayers(container)) yield return nested;
            }
    }

    private static IEnumerable<Data> AssetAttachments(Data note)
    {
        return AssetObjects(note).Select(o => Child(o, "attachment")).Where(a => a != null);
    }

    private static bool IsManagedAsset(Data attachment)
    {
        if (Str(attachment, "mode") == "direct" || Object.Equals(Get(attachment, "managed"), false)) return false;
        if (Object.Equals(Get(attachment, "managed"), true) || Str(attachment, "mode") == "copy") return true;
        // Old image copies predate the managed flag. An absolute external source is never owned.
        var reference = Str(attachment, "ref");
        return Str(attachment, "kind") == "image" &&
            (String.IsNullOrEmpty(reference) || !Path.IsPathRooted(reference));
    }

    private static string AssetType(string kind)
    {
        switch (kind)
        {
            case "image": return Figures;
            case "markdown": return MarkdownFolder;
            case "pdf": return "Pdf";
            case "docx": return "Docx";
            case "html": return "Html";
            case "code": return "Code";
            case "text": return "Text";
            case "table": return "Table";
            case "xmind": return "Xmind";
            default: throw new InvalidDataException("无法识别附件类型。");
        }
    }

    private static string CompanionPath(string path)
    {
        return Path.Combine(Path.GetDirectoryName(path), Path.GetFileNameWithoutExtension(path) + CompanionSuffix);
    }

    private static string AssetDirectory(string path, string kind, bool trash)
    {
        var parent = CompanionPath(HtmlPath(path));
        CheckDirectory(parent);
        if (trash)
        {
            parent = Path.Combine(parent, BinName);
            CheckDirectory(parent);
        }
        var directory = Path.Combine(parent, AssetType(kind));
        CheckDirectory(directory);
        return directory;
    }

    private static string AssetRef(string path, string kind, string filename)
    {
        return Path.GetFileName(CompanionPath(path)) + "/" + AssetType(kind) + "/" + filename;
    }

    private static Data MakeAsset(string path, string target, bool reference, bool draft, string sourceName)
    {
        var kind = AttachmentKind(target);
        var name = Path.GetFileName(target);
        var asset = Obj("kind", kind, "ref", draft ? target : AssetRef(path, kind, name), "name", name,
            "managed", true, "mode", "copy", "reference", reference, "assetId", Guid.NewGuid().ToString("N"));
        if (sourceName != null) asset["sourceName"] = sourceName;
        if (!draft) RememberCreatedAsset(path, asset);
        return asset;
    }

    [ThreadStatic] private static List<Data> assetNotices;

    private static List<Data> TakeAssetNotices()
    {
        var result = assetNotices ?? new List<Data>();
        assetNotices = null;
        return result;
    }

    private static void AssetNotice(string operation, string original, string planned, string actual)
    {
        if (assetNotices == null) assetNotices = new List<Data>();
        assetNotices.Add(Obj("operation", operation, "original", original,
            "planned", Path.GetFileName(planned), "actual", Path.GetFileName(actual),
            "directory", Path.GetDirectoryName(actual)));
    }

    // Prefix sequences span extensions (装载1.png and 装载2.jpg), but not other types or roles.
    private static int UsedNumber(string filename, string prefix)
    {
        var stem = Path.GetFileNameWithoutExtension(filename);
        if (stem.EndsWith(CompanionSuffix, StringComparison.OrdinalIgnoreCase))
            stem = stem.Substring(0, stem.Length - CompanionSuffix.Length);
        int number;
        return stem.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) &&
            Int32.TryParse(stem.Substring(prefix.Length), NumberStyles.None, CultureInfo.InvariantCulture, out number)
            ? number : 0;
    }

    private static bool AssetPathTaken(string path)
    {
        return RenamePathAttributes(path).HasValue || (AttachmentKind(path) == "html" &&
            RenamePathAttributes(CompanionPath(path)).HasValue);
    }

    private static string NextAssetPath(string directory, string prefix, string extension, string operation,
        string original, string preferred = null)
    {
        var counterFile = AssetMetadataPath(directory, "sequence");
        var counters = ReadAssetData(counterFile);
        var last = Convert.ToInt32(Get(counters, prefix) ?? 0);
        var highest = 0;
        var occupiedNext = false;
        var conflict = preferred != null && AssetPathTaken(preferred);
        var requested = preferred == null ? 0 : UsedNumber(preferred, prefix);
        foreach (var file in Directory.EnumerateFileSystemEntries(directory, prefix + "*"))
        {
            var used = UsedNumber(file, prefix);
            if (requested > 0 && used == requested) conflict = true;
            if (used == (long)last + 1) occupiedNext = true;
            highest = Math.Max(highest, used);
        }
        if (preferred != null && !conflict) return preferred;
        if (prefix == LoadPrefix && FileComparer.Equals(Path.GetFileName(directory), Figures))
        {
            var archive = Path.Combine(directory, Archive);
            CheckDirectory(archive);
            if (Directory.Exists(archive))
                foreach (var file in Directory.EnumerateFiles(archive, prefix + "*"))
                    highest = Math.Max(highest, UsedNumber(file, prefix));
        }

        // Keep the high-water mark even after moving the last file out of a folder.
        var next = Math.Max(highest, last);
        if (next == Int32.MaxValue) throw new IOException("无法分配新的附件编号。");
        var target = Path.Combine(directory, prefix + (next + 1).ToString(CultureInfo.InvariantCulture) + extension);
        counters[prefix] = next + 1;
        WriteAssetData(counterFile, counters);
        if (conflict) AssetNotice(operation, original, preferred, target);
        else if (prefix == BinName && occupiedNext)
            AssetNotice(operation, original, prefix + (last + 1).ToString(CultureInfo.InvariantCulture) + extension, target);
        return target;
    }

    private static readonly Dictionary<IntPtr, string> DraftCopyRoots = new Dictionary<IntPtr, string>();
    private static readonly Dictionary<IntPtr, List<string>> DraftCopyFiles = new Dictionary<IntPtr, List<string>>();

    private static string CopyTarget(string path, IntPtr owner)
    {
        if (!String.IsNullOrEmpty(path)) return HtmlPath(path);
        lock (DraftCopyRoots)
        {
            string target;
            if (!DraftCopyRoots.TryGetValue(owner, out target))
            {
                target = Path.Combine(HtmlNotes.Ui.ProfileRoot, "Drafts", Guid.NewGuid().ToString("N") + ".html");
                DraftCopyRoots.Add(owner, target);
                DraftCopyFiles.Add(owner, new List<string>());
            }
            return target;
        }
    }

    private static void RecordDraftCopies(IntPtr owner, IEnumerable<string> created)
    {
        lock (DraftCopyRoots)
        {
            List<string> files;
            if (DraftCopyFiles.TryGetValue(owner, out files)) files.AddRange(created);
        }
    }

    private static void ReleaseDraftCopies(IntPtr owner)
    {
        lock (DraftCopyRoots)
        {
            string path;
            if (!DraftCopyRoots.TryGetValue(owner, out path)) return;
            DraftCopyRoots.Remove(owner);
            var files = DraftCopyFiles[owner];
            DraftCopyFiles.Remove(owner);
            var root = CompanionPath(path);
            var directories = new HashSet<string>(FileComparer);
            try
            {
                if (!Directory.Exists(root)) return;
                CheckDirectory(root);
                foreach (var file in files)
                {
                    if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("临时附件路径无效。");
                    for (var directory = Path.GetDirectoryName(file); !FileComparer.Equals(directory, root);
                        directory = Path.GetDirectoryName(directory))
                    {
                        CheckDirectory(directory);
                        directories.Add(directory);
                    }
                }
                // Leave anything added by the user untouched, even inside the temporary tree.
                UndoCopies(files);
                foreach (var directory in directories.OrderByDescending(d => d.Length))
                {
                    TryDelete(AssetMetadataPath(directory, "sequence"));
                    if (Directory.Exists(directory) && !Directory.EnumerateFileSystemEntries(directory).Any())
                        Directory.Delete(directory, false);
                }
                if (!Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root, false);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private static object Attach(string notePath, string source, Data args, IntPtr owner)
    {
        if (String.IsNullOrEmpty(source)) throw new InvalidOperationException("请选择要装载的文件。");
        source = Path.GetFullPath(source);
        var kind = AttachmentKind(source);
        if (kind == "text" || kind == "code" || kind == "table") DecodeSource(source);
        using (File.Open(source, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { }
        var name = Path.GetFileName(source);
        var reference = Object.Equals(Get(args, "reference"), true);
        var copy = Get(args, "copy") is bool ? (bool)Get(args, "copy") : kind == "image";
        if (!copy)
            return Obj("kind", kind, "ref", source, "name", name, "sourceName", name,
                "managed", false, "mode", "direct", "reference", reference);
        var created = new List<string>();
        try
        {
            var scope = Get(args, "note") == null ? null : CopyModel(Get(args, "note"));
            if (scope != null && (kind != "html" || Read(source) == null))
                throw new InvalidOperationException("所选图层或图层组需要来自一份 HTML 笔记。");
            if (scope != null)
            {
                ExcludeEmbeddedTimelines(scope);
                ValidateSourceSelection(source, scope);
            }
            var copyResult = CopyAsset(CopyTarget(notePath, owner), String.IsNullOrEmpty(notePath), source, null,
                reference, scope, null, created, new Dictionary<string, string>(FileComparer));
            if (String.IsNullOrEmpty(notePath)) RecordDraftCopies(owner, created);
            return copyResult;
        }
        catch
        {
            UndoCopies(created);
            throw;
        }
    }

    private static Data CopyModel(object note)
    {
        return Json.Deserialize<Data>(Json.Serialize(ValidateNote(note)));
    }

    // A selection sent by WebView cannot turn arbitrary relative or absolute paths into
    // copyable managed files. Accept attachments from the source snapshot or this session.
    private static void ValidateSourceSelection(string source, Data selection, Dictionary<Data, string> cutFiles = null)
    {
        var managed = AssetAttachments(selection).Where(IsManagedAsset).ToList();
        if (managed.Count == 0 || String.IsNullOrEmpty(source)) return;
        var document = Read(source);
        if (document == null) throw new InvalidDataException("复制附件需要有效的来源笔记。");
        var saved = AssetAttachments(Child(document, "note")).Where(IsManagedAsset).ToList();
        var known = new HashSet<string>(saved.Select(a => Str(a, "ref")), FileComparer);
        var trusted = new HashSet<string>(saved.Select(AssetKey), FileComparer);
        lock (CreatedAssets)
        {
            HashSet<string> created;
            CreatedAssets.TryGetValue(source, out created);
            if (created != null) trusted.UnionWith(created);
            foreach (var attachment in managed)
            {
                var reference = Str(attachment, "ref");
                if (!String.IsNullOrEmpty(reference) && known.Contains(reference)) continue;
                if (created != null && IsOwned(source, attachment) && created.Contains(AssetKey(attachment))) continue;
                throw new InvalidOperationException("来源笔记没有该附件，请刷新后再试。");
            }
        }
        if (cutFiles == null) return;
        // Cutting the last instance can already have recycled its file. A
        // replacement at the live filename must never become the paste source.
        // Read the editor's journal under the source lock, without changing its
        // recovery state, and only accept a verified instance of the same asset.
        var moves = Children(ReadAssetData(JournalPath(source)), "moves")
            .Where(r => !String.IsNullOrEmpty(Str(r, "id"))).ToLookup(r => Str(r, "id"));
        foreach (var item in managed)
        {
            if (!IsOwned(source, item)) continue;
            var row = moves[Str(item, "assetId")].FirstOrDefault(r => SameAsset(r, item));
            if (row == null) continue;
            if (Object.Equals(Get(row, "moving"), true)) throw new IOException("来源附件正在移动，请稍后重试。");
            if (!Object.Equals(Get(row, "trashed"), true)) continue;
            var hash = Str(row, "binHash");
            var file = RowPath(source, row, true);
            if (!trusted.Contains(AssetKey(item)) || String.IsNullOrEmpty(hash) || hash != BundleHash(file, Str(item, "kind")))
                throw new IOException("无法核对剪切时的附件，请在来源笔记中撤销剪切后再复制。");
            cutFiles.Add(item, file);
        }
    }

    private static object CopySelection(string path, Data args, IntPtr owner)
    {
        var source = Str(args, "source");
        if (!String.IsNullOrEmpty(source)) source = HtmlPath(source);
        var note = CopyModel(Get(args, "note"));
        if (!FileComparer.Equals(source, path) || Object.Equals(Get(args, "reference"), true))
            ExcludeEmbeddedTimelines(note);
        var created = new List<string>();
        try
        {
            var reference = Object.Equals(Get(args, "reference"), true);
            var clipboard = !reference && !String.IsNullOrEmpty(source) && !FileComparer.Equals(source, path);
            using (clipboard ? OpenSaveLock(source) : null)
            {
                var cutFiles = clipboard ? new Dictionary<Data, string>() : null;
                ValidateSourceSelection(source, note, cutFiles);
                CopyActiveAssets(source, CopyTarget(path, owner), note, created, String.IsNullOrEmpty(path),
                    reference, cutFiles: cutFiles);
            }
            if (String.IsNullOrEmpty(path)) RecordDraftCopies(owner, created);
            return Obj("note", note);
        }
        catch
        {
            UndoCopies(created);
            throw;
        }
    }

    private static void CopyActiveAssets(string sourcePath, string destination, Data note, List<string> created,
        bool draft, bool asReference, bool detached = false, Dictionary<Data, string> cutFiles = null)
    {
        var copies = new Dictionary<string, Data>(FileComparer);
        var pictures = new Dictionary<string, string>(FileComparer);
        foreach (var attachment in AssetAttachments(note))
        {
            if (!IsManagedAsset(attachment)) continue;
            var token = Str(attachment, "pendingData");
            string source = null;
            var cut = cutFiles != null && cutFiles.TryGetValue(attachment, out source);
            if (!cut) source = token == null ? ResolveAttachment(sourcePath, attachment) : null;
            var key = source ?? token;
            Data copied;
            if (!copies.TryGetValue(key, out copied))
            {
                var reference = asReference || Object.Equals(Get(attachment, "reference"), true);
                // Keep a user-named Markdown and a draft already created in the final directory.
                var keepName = !cut && source != null && !asReference && !draft && Str(attachment, "kind") == "markdown"
                    && (String.IsNullOrEmpty(sourcePath) || (UsedNumber(source, LoadPrefix) == 0 && UsedNumber(source, ReferencePrefix) == 0));
                var preferred = keepName ? Path.GetFileName(source) : null;
                // An export never takes ownership of the draft's live Markdown.
                if (detached && preferred != null && FileComparer.Equals(source,
                    Path.Combine(AssetDirectory(destination, "markdown", false), preferred))) preferred = null;
                copied = CopyAsset(destination, draft, source, token, reference, null, preferred, created, pictures);
                copies.Add(key, copied);
            }
            var originalName = Str(attachment, "sourceName");
            foreach (var field in copied) attachment[field.Key] = field.Value;
            if (originalName != null) attachment["sourceName"] = originalName;
            attachment.Remove("pending");
            attachment.Remove("pendingData");
        }
    }

    private static Data CopyAsset(string path, bool draft, string source, string token, bool reference,
        Data scope, string preferred, List<string> created, Dictionary<string, string> pictures)
    {
        var image = token == null ? null : GetDraftImage(token);
        var kind = image == null ? AttachmentKind(source) : "image";
        var extension = image == null ? Path.GetExtension(source).ToLowerInvariant() : image.Extension;
        if (extension == ".htm" && (scope != null || Read(source) != null)) extension = ".html";
        var directory = AssetDirectory(path, kind, false);
        var prefix = reference ? ReferencePrefix : LoadPrefix;
        var sourceName = source == null ? "剪贴板图片" : Path.GetFileName(source);
        using (OpenSaveLock(directory))
        {
            Directory.CreateDirectory(directory);
            var requested = preferred == null ? null : Path.Combine(directory, FileName(preferred));
            if (requested != null && FileComparer.Equals(source, requested))
                return MakeAsset(path, source, reference, draft, sourceName);
            var target = NextAssetPath(directory, prefix, extension, "复制" + prefix, sourceName, requested);
            if (kind == "markdown")
            {
                var text = File.ReadAllText(source, Utf8);
                var rewritten = MarkdownPicture.Replace(text, match =>
                    CopyMarkdownPicture(match, source, directory, pictures, created));
                if (text == rewritten) File.Copy(source, target, false);
                else WriteFile(target, Utf8.GetBytes(rewritten), false);
            }
            else if (scope != null)
            {
                scope.Remove("imageArchiveRequests");
                CopyActiveAssets(source, target, scope, created, false, false);
                SaveNew(target, scope, RootFor(source));
            }
            else if (kind == "html") CopyHtmlFile(source, target, created);
            else if (image != null) WriteFile(target, image.Data, false);
            else File.Copy(source, target, false);
            created.Add(target);
            return MakeAsset(path, target, reference, draft, sourceName);
        }
    }

    private static void CopyHtmlFile(string source, string target, List<string> created)
    {
        var document = Read(source);
        if (document == null)
        {
            File.Copy(source, target, false);
            return;
        }
        var from = CompanionPath(source);
        var to = CompanionPath(target);
        var note = Child(document, "note");
        ExcludeEmbeddedTimelines(note);
        if (Directory.Exists(from))
        {
            // Snapshot before copying, including when referencing the current note itself.
            var files = new List<string>();
            var directories = new List<string>();
            SnapshotTree(from, files, directories);
            foreach (var directory in directories)
            {
                var copy = to + directory.Substring(from.Length);
                if (RenamePathAttributes(copy).HasValue) throw new IOException("配套目录已存在，请重试。");
                Directory.CreateDirectory(copy);
                created.Add(copy);
            }
            foreach (var file in files)
            {
                var copy = to + file.Substring(from.Length);
                File.Copy(file, copy, false);
                created.Add(copy);
            }
        }
        RebaseRenamedAssets(note, source, target, true);
        WriteFile(target, Utf8.GetBytes(Encode(target, note, Str(document, "projectRoot"))), false);
    }

    private static void SnapshotTree(string directory, List<string> files, List<string> directories)
    {
        CheckDirectory(directory);
        directories.Add(directory);
        foreach (var file in Directory.EnumerateFiles(directory))
        {
            CheckAssetFile(file);
            files.Add(file);
        }
        foreach (var child in Directory.EnumerateDirectories(directory)) SnapshotTree(child, files, directories);
    }

    private static void UndoCopies(List<string> created)
    {
        for (var i = created.Count - 1; i >= 0; i--)
        {
            var path = created[i];
            if (Directory.Exists(path))
            {
                try { Directory.Delete(path, false); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            else TryDelete(path);
        }
    }
}
