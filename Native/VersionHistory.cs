using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
using Data = System.Collections.Generic.Dictionary<string,object>;

internal static partial class NoteFiles
{
    // The only destination is derived from the open HTML. Never trust a path from a history entry.
    private static string VersionStore(string path)
    {
        var folder = CompanionPath(HtmlPath(path));
        CheckDirectory(folder);
        folder = Path.Combine(folder, "History");
        CheckDirectory(folder);
        var file = Path.Combine(folder, "versions-v1.json.gz");
        CheckAssetFile(file);
        return file;
    }

    private static object VersionFile(string path, Data args, bool write)
    {
        if (String.IsNullOrEmpty(path)) return null;
        var file = VersionStore(path);
        if (!write && !File.Exists(file)) return null;
        using (OpenSaveLock(path))
        {
            var revision = Str(args, "revision");
            if (String.IsNullOrEmpty(revision)) return null;
            if (write)
            {
                var payload = Str(args, "payload");
                if (String.IsNullOrEmpty(payload) || payload.Length > 40000000) throw new IOException("操作记录过大，未覆盖上次记录。");
                if (Str(Read(path), "revision") != revision) throw new IOException("原文件已变化，未覆盖原历史。");
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                WriteFile(file, PackVersion(revision, payload, null), File.Exists(file));
                return true;
            }
            return ReadVersion(path, file, revision);
        }
    }

    // Preserve the original filename across repeated renames. Delta offsets refer
    // to the previous snapshots' raw UTF-16 strings, so never rewrite the payload.
    private const string VersionOrigin = "@original-name ";
    private static byte[] PackVersion(string revision, string payload, string originalName)
    {
        using (var buffer = new MemoryStream())
        {
            using (var zip = new GZipStream(buffer, CompressionLevel.Fastest, true))
            using (var text = new StreamWriter(zip, Utf8))
            {
                text.WriteLine(revision);
                if (originalName != null) text.WriteLine(VersionOrigin + originalName);
                text.Write(payload);
            }
            return buffer.ToArray();
        }
    }

    private static Data ReadVersion(string path, string file, string revision)
    {
        using (var input = File.OpenRead(file))
        using (var zip = new GZipStream(input, CompressionMode.Decompress))
        using (var text = new StreamReader(zip, Utf8))
        {
            var chars = new char[8192];
            var json = new System.Text.StringBuilder();
            int n;
            while ((n = text.Read(chars,0,chars.Length)) > 0)
            {
                if (json.Length + n > 40000512) throw new InvalidDataException("历史记录超过读取限制。");
                json.Append(chars,0,n);
            }
            var data = json.ToString();
            int first = data.IndexOf('\n');
            if (first < 0 || data.Substring(0,first).Trim() != revision) return Obj("different",true);
            var start = first + 1;
            string origin = null;
            if (String.CompareOrdinal(data,start,VersionOrigin,0,VersionOrigin.Length)==0)
            {
                start += VersionOrigin.Length;
                int end = data.IndexOf('\n',start);
                if (end < 0 || end-start > 256) throw new InvalidDataException("操作记录原文件名无效。");
                var name = FileName(data.Substring(start,end-start).TrimEnd('\r'));
                origin = HtmlPath(Path.Combine(Path.GetDirectoryName(path),name));
                start = end + 1;
            }
            if (data.Length-start > 40000000) throw new InvalidDataException("历史记录超过读取限制。");
            return Obj("payload",data.Substring(start),"renamedFrom",origin);
        }
    }

    // Called under both note locks, after the companion has moved and before
    // retiring the original HTML. Keep the old gzip intact for transaction rollback.
    private static bool RenameVersion(string source, string target, string before, string after, string backup)
    {
        var file = VersionStore(target);
        if (!File.Exists(file)) return false;
        var version = ReadVersion(target,file,before);
        if (Get(version,"different") != null) return false;
        var origin = Path.GetFileName(Str(version,"renamedFrom") ?? source);
        var prepared = backup + ".tmp";
        try
        {
            WriteFile(prepared,PackVersion(after,Str(version,"payload"),origin),false);
            File.Replace(prepared,file,backup,true);
            return true;
        }
        finally { TryDelete(prepared); }
    }

    // Keep the recycling map separately in the local editor profile. Only real
    // journal moves are eligible for restoration, never instructions in a note.
    private static string VersionBin(string path) { return AssetMetadataPath(path,"version-bin"); }
    private static List<Data> OldRecycled(string path)
    {
        return Children(ReadAssetData(VersionBin(path)), "items").ToList();
    }
    private static void RetainRecycled(string path)
    {
        var journal = LoadJournal(path);
        var rows = OldRecycled(path);
        foreach (var row in journal)
        {
            if (String.IsNullOrEmpty(Str(row,"id"))) continue;
            rows.RemoveAll(r => Str(r,"id") == Str(row,"id"));
            if (Object.Equals(Get(row,"trashed"),true) && !String.IsNullOrEmpty(Str(row,"binHash")))
                rows.Add(row);
        }
        if (rows.Count > 0 || File.Exists(VersionBin(path))) WriteAssetData(VersionBin(path), Obj("items",rows));
    }
    private static void RecoverHistoryRows(string path, List<Data> rows, List<Data> wanted)
    {
        if (!File.Exists(VersionBin(path)) || wanted.Count==0) return;
        var keys = new HashSet<string>(rows.Select(r=>Str(r,"id")));
        var missing = wanted.Where(a=>!String.IsNullOrEmpty(Str(a,"assetId")) && !keys.Contains(Str(a,"assetId"))).ToList();
        if (missing.Count==0) return;
        var old = OldRecycled(path);
        foreach (var row in old)
        {
            if (!missing.Any(a=>SameAsset(row,a))) continue;
            RowPath(path,row,true);
            RowPath(path,row,false);
            if (old.Any(peer=>peer!=row && Str(peer,"kind")==Str(row,"kind") && Str(peer,"trash")==Str(row,"trash")))
                row["retained"]=true;
            rows.Add(row);
        }
    }
    private static object ExportVersion(string path, Data args)
    {
        var note = CopyModel(ValidateNote(Get(args,"note")));
        note.Remove("imageArchiveRequests");
        var name = FileName(Str(args,"filename"));
        if (String.IsNullOrEmpty(Path.GetExtension(name))) name += ".html";
        var destination = HtmlPath(Path.Combine(Str(args,"directory"),name));
        if (File.Exists(destination) || Directory.Exists(CompanionPath(destination)))
            throw new IOException("目标笔记或配套目录已存在，请更换文件名。");
        var origins = new Dictionary<Data,string>();
        if (!String.IsNullOrEmpty(path))
        {
            var rows = LoadJournal(path);
            var active = AssetAttachments(note).Where(a=>IsOwned(path,a)).ToList();
            RecoverHistoryRows(path,rows,active);
            foreach (var a in active)
            {
                var row = rows.FirstOrDefault(r=>SameAsset(r,a));
                if (row==null || !Object.Equals(Get(row,"trashed"),true)) continue;
                var source = RowPath(path,row,true);
                if (!File.Exists(source) || Str(row,"binHash")!=BundleHash(source,Str(row,"kind")))
                    throw new IOException("历史附件已移动或更改，未导出。");
                origins[a]=source;
            }
        }
        var created = new List<string>();
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(destination));
            CopyActiveAssets(path,destination,note,created,false,false,true,origins);
            SaveNew(destination,note,RootFor(path));
            return Obj("exportedPath",destination);
        }
        catch { UndoCopies(created);throw; }
    }
}
