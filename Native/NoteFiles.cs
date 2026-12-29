using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

internal static partial class NoteFiles
{
    private const string Marker = "<!-- note-canvas:1 -->";
    private const string DataStart = "<script type=\"application/json\" id=\"note-canvas-data\">";
    private const string DataEnd = "</script>";
    private static readonly Encoding Utf8 = new UTF8Encoding(false);

    internal static JavaScriptSerializer Json
    {
        get { return new JavaScriptSerializer { MaxJsonLength = 48 * 1024 * 1024, RecursionLimit = 128 }; }
    }

    internal static string ProjectRoot { get { return ProgramDirectory; } }

    internal static Dictionary<string, object> Obj(params object[] entries)
    {
        var result = new Dictionary<string, object>(StringComparer.Ordinal);
        for (var index = 0; index < entries.Length; index += 2) result.Add((string)entries[index], entries[index + 1]);
        return result;
    }

    internal static object Get(Dictionary<string, object> value, string key)
    {
        object result;
        return value != null && value.TryGetValue(key, out result) ? result : null;
    }

    internal static string Str(Dictionary<string, object> value, string key)
    {
        return Get(value, key) as string;
    }

    internal static Dictionary<string, object> Create()
    {
        var layer = Obj("id", "layer-1", "name", "图层 1", "objects", new object[0]);
        var page = Obj("id", "page-1", "name", "第 1 页", "activeLayerId", "layer-1",
            "viewport", Obj("x", 0, "y", 0, "zoom", 1), "layers", new[] { layer });
        return Wrap(null, Obj("version", 1, "activePageId", "page-1", "pages", new[] { page },
            "recentColors", new object[0]), ProjectRoot, null);
    }

    internal static string HtmlPath(string path)
    {
        if (String.IsNullOrWhiteSpace(path)) throw new InvalidOperationException("请先确定笔记的文件名和保存位置。");
        var fullPath = Path.GetFullPath(path);
        if (!String.Equals(Path.GetExtension(fullPath), ".html", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("笔记文件名须使用 .html 扩展名。");
        return fullPath;
    }

    // Directory scans inspect only the file signature. They must not execute,
    // decode attachments, or initiate recovery for every note they encounter.
    internal static bool HasNoteHeader(string path)
    {
        using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (var reader = new StreamReader(stream, Utf8, true))
        {
            var buffer = new char[4096];
            var count = reader.ReadBlock(buffer, 0, buffer.Length);
            return HasMarker(new string(buffer, 0, count));
        }
    }

    private static bool HasMarker(string prefix)
    {
        var header = prefix.TrimStart();
        const string doctype = "<!doctype html>";
        if (header.StartsWith(doctype, StringComparison.OrdinalIgnoreCase)) header = header.Substring(doctype.Length).TrimStart();
        return header.StartsWith(Marker, StringComparison.Ordinal);
    }

    internal static Dictionary<string, object> Read(string path)
    {
        return ReadNoteData(path, false);
    }

    internal static Dictionary<string, object> ReadNoteData(string path, bool localLayerOnly)
    {
        var fullPath = Path.GetFullPath(path);
        string html;
        using (var reader = new StreamReader(fullPath, Utf8, true))
        {
            if (localLayerOnly && reader.BaseStream.Length > 4 * 1024 * 1024)
                throw new InvalidDataException("协作文件超过 4 MB，请用「＋AI」手动导入。");
            var buffer = new char[4096];
            var count = reader.ReadBlock(buffer, 0, buffer.Length);
            var prefix = new string(buffer, 0, count);
            if (!HasMarker(prefix)) return null;
            html = prefix + reader.ReadToEnd();
        }
        var start = html.IndexOf(DataStart, StringComparison.Ordinal);
        var content = start + DataStart.Length;
        var end = start < 0 ? -1 : html.IndexOf(DataEnd, content, StringComparison.OrdinalIgnoreCase);
        if (end < 0) throw new InvalidDataException("这份笔记的 HTML 数据不完整。");
        var payload = Json.DeserializeObject(html.Substring(content, end - content)) as Dictionary<string, object>;
        var note = ValidateNote(Get(payload, "note"));
        // Local collaboration never follows a source-supplied path or loads its assets.
        if (localLayerOnly) return Wrap(fullPath, note, ProjectRoot, Hash(html));
        var projectRoot = Str(payload, "projectRoot");
        if (String.IsNullOrWhiteSpace(projectRoot) || !Directory.Exists(projectRoot)) projectRoot = ProjectRoot;
        return Wrap(fullPath, note, projectRoot, Hash(html));
    }

    private static Dictionary<string, object> ValidateNote(object data)
    {
        var result = data as Dictionary<string, object> ??
            Json.DeserializeObject(Json.Serialize(data)) as Dictionary<string, object>;
        if (Get(result, "version") == null || Convert.ToString(Get(result, "version")) != "1" ||
            !(Get(result, "pages") is System.Collections.IList) || ((System.Collections.IList)Get(result, "pages")).Count == 0)
            throw new InvalidDataException("这份笔记的数据格式无效或版本不受支持。");
        return result;
    }

    private static Dictionary<string, object> Wrap(string path, object note, string projectRoot, string revision)
    {
        return Obj("path", path, "projectRoot", projectRoot, "note", note, "revision", revision);
    }

    internal static Dictionary<string, object> Save(string path, object note, string expectedRevision = null,
        IEnumerable<Dictionary<string, object>> removedAssets = null)
    {
        var fullPath = HtmlPath(path);
        using (var fileLock = OpenSaveLock(fullPath))
        {
            var existing = Read(fullPath);
            if (existing == null) throw new InvalidOperationException("磁盘上的目标文件已不是笔记，请另存当前编辑。");
            if (expectedRevision != null && expectedRevision != Str(existing, "revision"))
                throw new IOException("磁盘上的笔记已被改动。请另存当前编辑，或重新打开磁盘上的版本。");
            if ((File.GetAttributes(fullPath) & FileAttributes.ReadOnly) != 0)
                throw new UnauthorizedAccessException("原笔记为只读文件，请修改文件权限或使用另存为。");
            var validated = ValidateNote(note);
            return WriteWithAssets(fullPath, existing, validated, removedAssets);
        }
    }

    internal static Dictionary<string, object> SaveNew(string path, object note, string projectRoot = null)
    {
        var fullPath = HtmlPath(path);
        using (var fileLock = OpenSaveLock(fullPath))
        {
            return Write(fullPath, ValidateNote(note), projectRoot ?? ProjectRoot, false);
        }
    }

    internal static Dictionary<string, object> SaveInitial(string path, object note)
    {
        return ExportCopy(null, HtmlPath(path), CopyModel(note), ProjectRoot);
    }

    private sealed class SaveLock : IDisposable
    {
        private readonly Mutex mutex;

        internal SaveLock(string path)
        {
            mutex = new Mutex(false, "Local\\HtmlNotes-" + Hash(path.ToUpperInvariant()));
            try
            {
                if (!mutex.WaitOne(TimeSpan.FromSeconds(4))) throw new IOException("另一窗口正在写入这份笔记，请稍后重试。");
            }
            catch (AbandonedMutexException) { }
            catch { mutex.Dispose(); throw; }
        }

        public void Dispose()
        {
            mutex.ReleaseMutex();
            mutex.Dispose();
        }
    }

    internal static IDisposable OpenSaveLock(string path) { return new SaveLock(path); }

    private static Dictionary<string, object> Write(string path, object note, string projectRoot, bool replace)
    {
        var html = Encode(path, note, projectRoot);
        WriteFile(path, Utf8.GetBytes(html), replace);
        return Wrap(path, note, projectRoot, Hash(html));
    }

    internal static void WriteFile(string path, byte[] content, bool replace)
    {
        var directory = Path.GetDirectoryName(path);
        var temporary = Path.Combine(directory, ".笔记-" + Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(content, 0, content.Length);
                stream.Flush(true);
            }
            if (replace) File.Replace(temporary, path, null, true);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static string Encode(string path, object note, string projectRoot)
    {
        var title = WebUtility.HtmlEncode(Path.GetFileNameWithoutExtension(path));
        var data = Json.Serialize(Obj("projectRoot", projectRoot, "note", note));
        data = data.Replace("<", "\\u003c").Replace(">", "\\u003e").Replace("&", "\\u0026");
        return "<!doctype html>\n" + Marker + "\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>" +
            title + "</title></head><body>\n<main><h1>" + title + "</h1><p>请用 HTML 笔记编辑器打开画布。</p></main>\n" +
            DataStart + data + DataEnd + "\n</body></html>\n";
    }

    internal static string Hash(string value)
    {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Utf8.GetBytes(value))).Replace("-", "");
    }

}
