using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;

internal static partial class Preview
{
    // Only a resolved attachment can be read. The WebView never gets a system
    // path or fetch access. PDF.js requests ranges for outlines and selection.
    internal static Task<Dictionary<string, object>> ReadPaged(string file, bool word, Dictionary<string, object> args)
    {
        return Task.Run(async () => {
            bool isChunk = NoteFiles.Get(args, "pdfStart") != null;
            bool textOnly = Object.Equals(NoteFiles.Get(args, "wordText"), true);
            if (word && textOnly) return ReadDocx(file);
            var info = new FileInfo(file);
            var revision = info.Length + ":" + info.LastWriteTimeUtc.Ticks;
            var expected = NoteFiles.Str(args, "pdfRevision");
            if (!String.IsNullOrEmpty(expected) && expected != revision)
                throw new IOException("文件已变化，请重新打开预览。");

            byte[] pdf = null;
            if (word)
            {
                try
                {
                    pdf = await WordPages(file, revision);
                    if (pdf == null) throw new IOException();
                }
                catch
                {
                    if (isChunk) throw;
                    var fallback = ReadDocx(file);
                    fallback["originMessage"] = "原版分页暂不可用，已显示图文版。需要本机 Word 和可安全只读打开的 DOCX。";
                    return fallback;
                }
            }
            var length = word ? pdf.LongLength : info.Length;
            if (isChunk)
            {
                long start = Convert.ToInt64(args["pdfStart"]);
                long end = Convert.ToInt64(args["pdfEnd"]);
                if (start < 0 || end <= start || end > length || end-start > 1024*1024)
                    throw new InvalidDataException("文档读取范围无效。");
                int count = (int)(end-start);
                if (word) return NoteFiles.Obj("chunk", Convert.ToBase64String(pdf, (int)start, count));
                using (var stream = new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
                using (var reader = new BinaryReader(stream))
                {
                    stream.Position = start;
                    var block = reader.ReadBytes(count);
                    if (block.Length != count) throw new IOException("文档已变化，请重新打开。");
                    return NoteFiles.Obj("chunk", Convert.ToBase64String(block));
                }
            }
            int page = Convert.ToInt32(NoteFiles.Get(args, "page") ?? 0);
            int width = Convert.ToInt32(NoteFiles.Get(args, "width") ?? 1000);
            try
            {
                var output = await RenderPdfPage(file, page, width, pdf);
                output["pdfLength"] = length;
                output["pdfRevision"] = revision;
                if (word) output["wordPages"] = true;
                return output;
            }
            catch
            {
                if (!word) throw;
                var fallback = ReadDocx(file);
                fallback["originMessage"] = "无法载入分页预览，已切换到图文版。";
                return fallback;
            }
        });
    }

    // One conversion at a time. Keep only a small, bounded, per-process cache.
    // No rendering state is written to, or stored beside, the user's source.
    private static readonly Dictionary<string,byte[]> WordCache = new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
    private static readonly SemaphoreSlim WordGate = new SemaphoreSlim(1);
    private static async Task<byte[]> WordPages(string path,string revision)
    {
        var key = path + "|" + revision;
        if (!await WordGate.WaitAsync(26000)) return null;
        bool release = true;
        try
        {
            byte[] bytes;
            if (WordCache.TryGetValue(key,out bytes)) return bytes;
            var word = Type.GetTypeFromProgID("Word.Application");
            if (word == null || !CanOpenInWord(path)) return null;
            var done = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
            var thread = new Thread(new ThreadStart(() => {
                try { done.TrySetResult(ConvertWord(word,path)); }
                catch { done.TrySetResult(null); }
            }));
            thread.IsBackground = true;
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
            if (await Task.WhenAny(done.Task,Task.Delay(25000)) != done.Task)
            {
                // Do not create additional instances of Word if it is showing a
                // protection prompt or has stopped responding.
                release = false;
                ReleaseWhenClosed(done.Task);
                return null;
            }
            bytes = await done.Task;
            if (WordCache.Count >= 4 || WordCache.Values.Sum(x => x==null?0:x.LongLength) +
                (bytes == null?0:bytes.LongLength) > 96L*1024*1024) WordCache.Clear();
            WordCache[key] = bytes;
            return bytes;
        }
        finally { if(release)WordGate.Release(); }
    }

    private static async void ReleaseWhenClosed(Task<byte[]> task)
    {
        try { await task; } finally { WordGate.Release(); }
    }

    private static bool CanOpenInWord(string path)
    {
        if (new Uri(path).IsUnc || new FileInfo(path).Length > 64L*1024*1024) return false;
        using (var zip = ZipFile.OpenRead(path))
        {
            if (zip.Entries.Count>4096 || zip.Entries.Sum(e => e.Length)>180L*1024*1024) return false;
            foreach (var entry in zip.Entries)
            {
                var name = entry.FullName.ToLowerInvariant();
                if (name.Contains("vbaproject") || name.Contains("activex/") || name.Contains("embeddings/")) return false;
                if (name.EndsWith(".rels"))
                {
                    foreach (var rel in ReadXml(entry).Root.Elements())
                    {
                        string target = (string)rel.Attribute("Target") ?? "";
                        bool external = String.Equals((string)rel.Attribute("TargetMode"), "External", StringComparison.OrdinalIgnoreCase);
                        if ((external || target.Contains(":") || target.StartsWith("//") || target.StartsWith(@"\"))
                            && !((string)rel.Attribute("Type")??"").EndsWith("/hyperlink")) return false;
                    }
                }
                else if (name.StartsWith("word/") && name.EndsWith(".xml"))
                {
                    var xml = ReadXml(entry);
                    var code = String.Concat(xml.Descendants().Where(e=>e.Name.LocalName=="instrText")
                        .Select(e=>e.Value)) + " " + String.Join(" ",xml.Descendants()
                        .Where(e=>e.Name.LocalName=="fldSimple").SelectMany(e=>e.Attributes().Select(a=>a.Value)));
                    if (System.Text.RegularExpressions.Regex.IsMatch(code,@"\b(DDE(AUTO)?|INCLUDE(PICTURE|TEXT)|LINK|DATABASE|MACROBUTTON|RD)\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                        return false;
                }
            }
        }
        return true;
    }

    private static XDocument ReadXml(ZipArchiveEntry entry)
    {
        using (var input = entry.Open())
        using (var reader = XmlReader.Create(input,new XmlReaderSettings {
            DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = 32L*1024*1024 }))
            return XDocument.Load(reader);
    }

    private static object Office(object com, string member, BindingFlags flags, params object[] args)
    {
        return com.GetType().InvokeMember(member, flags | BindingFlags.OptionalParamBinding, null,com,args);
    }

    private static byte[] ConvertWord(Type word,string source)
    {
        object app = null, docs = null, document = null;
        var path = Path.Combine(Path.GetTempPath(),"HtmlNotes-"+Guid.NewGuid().ToString("N")+".pdf");
        try
        {
            app = Activator.CreateInstance(word);
            Office(app,"AutomationSecurity",BindingFlags.SetProperty,3); // ForceDisable macros
            Office(app,"Visible",BindingFlags.SetProperty,false);
            Office(app,"DisplayAlerts",BindingFlags.SetProperty,0);
            docs = Office(app,"Documents",BindingFlags.GetProperty);
            document = Office(docs,"OpenNoRepairDialog",BindingFlags.InvokeMethod,
                source,false,true,false,"",Type.Missing,Type.Missing,Type.Missing,Type.Missing,Type.Missing,false);
            Office(document,"ExportAsFixedFormat",BindingFlags.InvokeMethod,path,17,false,0,0,1,1,0,false,true,1);
            var info = new FileInfo(path);
            if (!info.Exists || info.Length<5 || info.Length>64L*1024*1024) return null;
            return File.ReadAllBytes(path);
        }
        finally
        {
            try { if (document != null) Office(document,"Close",BindingFlags.InvokeMethod,0); } catch {}
            try { if (app != null) Office(app,"Quit",BindingFlags.InvokeMethod,0); } catch {}
            foreach (var com in new[] {document,docs,app})
                if (com != null && Marshal.IsComObject(com)) Marshal.FinalReleaseComObject(com);
            try { if (File.Exists(path)) File.Delete(path); } catch (IOException) {}
        }
    }

    private sealed class WordPictures
    {
        private readonly ZipArchive archive;
        private readonly Dictionary<string,string> files = new Dictionary<string,string>();
        private int budget = 16 * 1024 * 1024;
        public WordPictures(ZipArchive zip)
        {
            archive = zip;
            var rels = zip.GetEntry("word/_rels/document.xml.rels");
            if (rels == null) return;
            foreach (var rel in ReadXml(rels).Root.Elements())
            {
                var id=(string)rel.Attribute("Id");
                var target=(string)rel.Attribute("Target");
                if (id==null || target==null || target.Contains("..") || target.Contains("\\") ||
                    !String.Equals((string)rel.Attribute("TargetMode") ?? "Internal","Internal",StringComparison.OrdinalIgnoreCase)) continue;
                if (target.StartsWith("/word/media/",StringComparison.OrdinalIgnoreCase)) target=target.Substring(6);
                if (!target.StartsWith("media/",StringComparison.OrdinalIgnoreCase)) continue;
                files[id]="word/"+Uri.UnescapeDataString(target);
            }
        }
        public void Append(StringBuilder html, XElement drawing)
        {
            var before = html.Length;
            foreach (var part in drawing.Descendants().Where(e=>e.Name.LocalName=="blip"||e.Name.LocalName=="imagedata"))
            {
                var rel = part.Attributes().FirstOrDefault(a => a.Name.LocalName == "embed" || a.Name.LocalName == "id");
                string path;
                if (rel==null || !files.TryGetValue(rel.Value,out path))
                { Missing(html,"图片未嵌入或引用失效"); continue; }
                var entry = archive.GetEntry(path);
                var extension = Path.GetExtension(path).TrimStart('.').ToLowerInvariant();
                if (extension=="jpg") extension="jpeg";
                if (entry==null || entry.Length>budget || !new[]{"jpeg","png","gif","bmp","webp"}.Contains(extension))
                { Missing(html,entry==null?"未找到图片":"图片过大或格式暂不支持"); continue; }
                try
                {
                using (var stream = entry.Open())
                using (var reader = new BinaryReader(stream))
                {
                    var data = reader.ReadBytes((int)entry.Length);
                    budget -= data.Length;
                    if (data.Length==0 || data.Length!=entry.Length) { Missing(html,"图片数据不完整"); continue; }
                    html.Append("<img alt=\"文档插图\" src=\"data:image/").Append(extension)
                        .Append(";base64,").Append(Convert.ToBase64String(data)).Append("\">");
                }
                }
                catch (InvalidDataException) { Missing(html,"图片数据损坏"); }
                catch (IOException) { Missing(html,"无法读取图片"); }
            }
            if (html.Length==before) Missing(html,"此插图需在原件中查看");
        }
        private static void Missing(StringBuilder html,string reason)
        {
            html.Append("<span class=\"word-missing\">").Append(reason).Append("</span>");
        }
    }
}

