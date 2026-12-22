using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Windows.Forms;

internal static partial class NoteFiles
{
    private const string Figures = "Figure";
    private const string Archive = "解除装载";
    private const string CompanionSuffix = "-HTML";
    private const string MarkdownFolder = "Markdown";
    private static readonly Dictionary<string, string> ImageTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".gif", "image/gif" },
        { ".webp", "image/webp" }, { ".bmp", "image/bmp" }, { ".ico", "image/x-icon" }, { ".avif", "image/avif" }
    };

    private sealed class DialogOwner : IWin32Window
    {
        internal DialogOwner(IntPtr handle) { Handle = handle; }
        public IntPtr Handle { get; private set; }
    }

    internal static object Dispatch(string method, Dictionary<string, object> args, string path, IntPtr owner)
    {
        var attachment = Get(args, "attachment") as Dictionary<string, object>;
        switch (method)
        {
            case "getSavePaths": return LoadSavePaths();
            case "setSavePaths": return SavePathOptions(args);
            case "resetSavePaths": return SavePathOptions(null);
            case "pickDirectory":
                using (var dialog = new FolderBrowserDialog())
                {
                    var initial = Str(args, "initial");
                    dialog.SelectedPath = Directory.Exists(initial) ? initial : ProgramDirectory;
                    dialog.Description = "选择另存位置";
                    return dialog.ShowDialog(new DialogOwner(owner)) == DialogResult.OK ? dialog.SelectedPath : null;
                }
            case "pickAttachment":
                using (var dialog = new OpenFileDialog())
                {
                    dialog.Title = "装载文件";
                    dialog.CheckFileExists = true;
                    dialog.RestoreDirectory = true;
                    dialog.Filter = "可装载文件|*.html;*.htm;*.docx;*.pdf;*.md;*.markdown;*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.ico;*.avif;*.txt;*.log;*.csv;*.tsv;*.xmind;" + String.Join(";", SourceExtensions.Select(ext => "*" + ext)) + "|所有文件|*.*";
                    if (path != null) dialog.InitialDirectory = Path.GetDirectoryName(path);
                    return dialog.ShowDialog(new DialogOwner(owner)) == DialogResult.OK ? dialog.FileName : null;
                }
            case "historyLoad": return VersionFile(path,args,false);
            case "historyWrite": return VersionFile(path,args,true);
            case "historyExport": return ExportVersion(path,args);
            case "defaultSaveAs":
                var now = DateTime.Now;
                return Obj("directory", ExportDirectory(path),
                    "filename", (path == null ? "未命名笔记" : Path.GetFileNameWithoutExtension(path) + "_" +
                        now.ToString("MMyydd-HHmm", CultureInfo.InvariantCulture) + "另存") + ".html");
            case "saveAs": return SaveAs(path, args, owner);
            case "previewLayerExport":
                var requested = Get(args, "layerIds") as IList;
                if (requested == null) throw new InvalidOperationException("请选择要另存的图层。");
                return SelectExportLayers(Child(args, "page"), requested, null);
            case "attachFile": return Attach(path, Str(args, "source"), args, owner);
            case "copyAssets": return CopySelection(path, args, owner);
            case "resolveFile": return Obj("path", ResolveAttachment(path, attachment));
            case "syncAssets": return SyncAssets(path, args);
            case "takeAssetNotices": return Obj("notices", TakeAssetNotices());
            case "openRecycle": return OpenRecycle(Object.Equals(Get(args, "unsaved"), true) ? null : path, Str(args, "type"));
            case "pasteImage": return PasteImage(path, attachment, args, owner);
            case "newMarkdown": return NewMarkdown(path, args, owner);
            case "readAttachment": return ReadAttachment(path, attachment, args);
            case "readMarkdownImage": return ReadMarkdownImage(path, attachment, Str(args, "reference"));
            case "readSource": return ReadSource(ResolveAttachment(path, attachment), Str(attachment, "kind"));
            case "saveMarkdown":
            case "saveSource": return WriteSource(path, attachment, args);
            case "openAttachment":
                OpenAttachment(path, attachment, Get(args, "folder") is bool && (bool)Get(args, "folder"));
                return null;
            default: throw new InvalidOperationException("无法执行此文件操作。");
        }
    }

    private static object SaveAs(string currentPath, Dictionary<string, object> args, IntPtr owner)
    {
        var note = CopyModel(Get(args, "note"));
        var project = RootFor(currentPath);
        var directory = Str(args, "directory");
        if (String.IsNullOrWhiteSpace(directory)) throw new InvalidOperationException("请填写另存位置。");
        directory = AbsoluteSavePath(directory);
        var filename = FileName(Str(args, "filename"));
        if (String.IsNullOrEmpty(Path.GetExtension(filename))) filename += ".html";
        var destination = HtmlPath(Path.Combine(directory, filename));
        Directory.CreateDirectory(directory);
        if (File.Exists(destination)) throw new IOException("已有同名 HTML，请更换文件名。");

        var pageId = Str(args, "pageId");
        var layerIds = Get(args, "layerIds");
        var skipped = new List<string>();
        if (layerIds != null && (String.IsNullOrEmpty(pageId) || !(layerIds is IList)))
            throw new InvalidOperationException("请选择要另存的图层及其图层组。");
        if (!String.IsNullOrEmpty(pageId))
        {
            var selected = Children(note, "pages").FirstOrDefault(page => Str(page, "id") == pageId);
            if (selected == null) throw new InvalidOperationException("请选择要另存的图层组。");
            if (layerIds != null)
                skipped = SelectExportLayers(selected, (IList)layerIds, Child(args, "resolvedEndpoints"));
            note["pages"] = new[] { selected };
            note["activePageId"] = pageId;
        }
        var saved = ExportCopy(currentPath, destination, note, project, !String.IsNullOrEmpty(pageId));
        if (!String.IsNullOrEmpty(pageId)) return Obj("exportedPath", destination, "skippedTimelines", skipped);
        CommitDraftAssets(owner, Get(args, "note") as Dictionary<string, object>, destination, currentPath);
        EndAssetSession(currentPath);
        return saved;
    }

    private static Dictionary<string, object> ExportCopy(string currentPath, string destination,
        Dictionary<string, object> note, string project, bool detached = false)
    {
        note.Remove("imageArchiveRequests");
        var created = new List<string>();
        try
        {
            CopyActiveAssets(currentPath, destination, note, created, false, false, detached);
            return SaveNew(destination, note, project);
        }
        catch
        {
            UndoCopies(created);
            throw;
        }
    }

    private static string RootFor(string currentPath)
    {
        if (String.IsNullOrEmpty(currentPath)) return ProjectRoot;
        try { return Str(Read(currentPath), "projectRoot") ?? ProjectRoot; }
        catch (IOException) { return ProjectRoot; }
        catch (UnauthorizedAccessException) { return ProjectRoot; }
    }

    private static string FileName(string input)
    {
        var name = (input ?? "").Trim();
        if (name.Length == 0 || name == "." || name == ".." || name.EndsWith(".") ||
            name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || ReservedWindowsName.IsMatch(name.Split('.')[0].TrimEnd()))
            throw new InvalidOperationException("请填写有效的文件名。");
        return name;
    }

    internal static object AttachDroppedFiles(string notePath, IEnumerable<string> paths, IntPtr owner = default(IntPtr))
    {
        var attachments = new List<object>();
        var failures = new List<string>();
        foreach (var source in paths)
        {
            try { attachments.Add(Attach(notePath, source, null, owner)); }
            catch (Exception error)
            {
                if (!(error is IOException || error is UnauthorizedAccessException || error is ArgumentException ||
                    error is InvalidOperationException || error is InvalidDataException || error is NotSupportedException)) throw;
                failures.Add(String.IsNullOrEmpty(source) ? error.Message : Path.GetFileName(source) + " · " + error.Message);
            }
        }
        return Obj("attachments", attachments, "failures", failures);
    }

    private static string AttachmentKind(string file)
    {
        var extension = Path.GetExtension(file).ToLowerInvariant();
        if (ImageTypes.ContainsKey(extension)) return "image";
        switch (extension)
        {
            case ".pdf": return "pdf";
            case ".docx": return "docx";
            case ".html":
            case ".htm": return "html";
            case ".md":
            case ".markdown": return "markdown";
            case ".xmind": return "xmind";
            default: return TextKind(file);
        }
    }

    private static object NewMarkdown(string notePath, Dictionary<string, object> args, IntPtr owner)
    {
        var draft = String.IsNullOrEmpty(notePath);
        var title = Str(args, "noteName");
        var target = draft ? Path.Combine(InitialSaveDirectory,
            NoteRenameName(String.IsNullOrWhiteSpace(title) ? "未命名笔记" : title) + ".html") : notePath;
        var name = Str(args, "filename");
        if (!String.IsNullOrWhiteSpace(name))
        {
            name = FileName(name);
            if (!name.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) name += ".md";
        }
        var directory = AssetDirectory(target, "markdown", false);
        using (OpenSaveLock(directory))
        {
            Directory.CreateDirectory(directory);
            var destination = String.IsNullOrWhiteSpace(name)
                ? NextAssetPath(directory, LoadPrefix, ".md", "新建", "Markdown")
                : Path.Combine(directory, name);
            if (File.Exists(destination)) throw new IOException("已有同名 Markdown，请更换文件名。");
            WriteFile(destination, new byte[0], false);
            if (draft) RememberDraftMarkdown(owner, destination);
            return MakeAsset(target, destination, false, draft, null);
        }
    }

    private static object ReadAttachment(string notePath, Dictionary<string, object> attachment, Dictionary<string, object> args)
    {
        var pending = Str(attachment, "pendingData");
        if (Str(attachment, "kind") == "image" && pending != null)
        {
            var image = GetDraftImage(pending);
            return Obj("kind", "image", "dataUrl", ImageDataUrl(image.Extension, image.Data));
        }
        var file = ResolveAttachment(notePath, attachment);
        switch (Str(attachment, "kind"))
        {
            case "text":
            case "code":
            case "table":
            case "markdown": return ReadSource(file, Str(attachment, "kind"));
            case "xmind": return XMindDocument(file);
            case "image":
                return Obj("kind", "image", "dataUrl", ImageDataUrl(Path.GetExtension(file), File.ReadAllBytes(file)));
            case "docx":
            case "pdf":
                return Preview.ReadPaged(file, Str(attachment, "kind") == "docx", args);
            default: throw new InvalidOperationException("该文件无法预览。");
        }
    }

    private static void OpenAttachment(string notePath, Dictionary<string, object> attachment, bool showFolder)
    {
        if (Str(attachment, "pendingData") != null) throw new InvalidOperationException("请先保存笔记，再打开草稿中的图片文件。");
        string file;
        try { file = ResolveAttachment(notePath, attachment); }
        catch (FileNotFoundException)
        {
            if (!showFolder || attachment == null || Str(attachment, "kind") == "image") throw;
            file = DocumentAttachmentPath(notePath, attachment);
        }
        // Source files and unknown extensions must never be shell-executed as programs.
        if (!showFolder && new[]{"text","code","table"}.Contains(Str(attachment,"kind")))
        {
            Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "notepad.exe"), "\"" + file + "\"") { UseShellExecute = false });
            return;
        }
        var target = showFolder ? Path.GetDirectoryName(file) : file;
        Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
    }

    internal static string ResolveAttachment(string notePath, Dictionary<string, object> attachment)
    {
        if (attachment == null) throw new InvalidOperationException("此矩形框还没有装载文件。");
        var kind = Str(attachment, "kind");
        var reference = Str(attachment, "ref");
        string path;
        if (kind == "image" && String.IsNullOrEmpty(reference)) path = Str(attachment, "pending");
        else if (kind == "image" && !Path.IsPathRooted(reference))
        {
            path = ManagedPath(notePath, reference, false);
            if (!File.Exists(path))
            {
                var archived = ManagedPath(notePath, reference, true);
                if (File.Exists(archived)) path = archived;
            }
        }
        else path = DocumentAttachmentPath(notePath, attachment);
        if (!File.Exists(path)) throw new FileNotFoundException("找不到附件，请重新定位。" + Environment.NewLine + (path ?? reference), path);
        if (AttachmentKind(path) != kind) throw new InvalidDataException("附件文件的类型与笔记中记录的类型不符。");
        return Path.GetFullPath(path);
    }

    private static string ManagedPath(string notePath, string reference, bool archived)
    {
        var parts = (reference ?? "").Split('/');
        var parent = Path.GetDirectoryName(HtmlPath(notePath));
        var expected = StringComparison.OrdinalIgnoreCase;
        if (parts.Length == 3 && parts[0].EndsWith(CompanionSuffix, expected) && parts[1].Equals(Figures, expected))
        {
            parent = Path.Combine(parent, FileName(parts[0]));
            CheckDirectory(parent);
        }
        else if (parts.Length != 2 || !parts[0].Equals(Figures, expected) || !IsLegacyImageName(parts[1]))
            throw new InvalidDataException("笔记中的图片副本路径无效。");
        var filename = FileName(parts[parts.Length - 1]);
        if (!ImageTypes.ContainsKey(Path.GetExtension(filename))) throw new InvalidDataException("图片副本的格式无效。");
        var figures = Path.Combine(parent, Figures);
        var directory = archived ? Path.Combine(figures, Archive) : figures;
        CheckDirectory(figures);
        if (archived) CheckDirectory(directory);
        var result = Path.Combine(directory, filename);
        if (File.Exists(result) && (File.GetAttributes(result) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("图片副本必须是 Figure 目录中的普通文件。");
        return result;
    }

    private static bool IsLegacyImageName(string name)
    {
        Guid ignored;
        return name.Length > 33 && name[32] == '_' && Guid.TryParseExact(name.Substring(0, 32), "N", out ignored);
    }

    private static void CheckDirectory(string path)
    {
        if (Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("附件目录必须是普通文件夹。");
    }

    private static IEnumerable<Dictionary<string, object>> Children(Dictionary<string, object> node, string collection)
    {
        var entries = Get(node, collection) as IList;
        if (entries != null)
            foreach (var entry in entries)
            {
                var value = entry as Dictionary<string, object>;
                if (value != null) yield return value;
            }
    }

    private static void TryDelete(string file)
    {
        try { File.Delete(file); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
