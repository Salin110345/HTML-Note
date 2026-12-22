using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Security.Cryptography;
using System.Xml;
using System.Xml.Linq;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    private const int MaxTextSize = 8 * 1024 * 1024;
    private static readonly HashSet<string> SourceExtensions = new HashSet<string>(
        ".py .pyw .c .cc .cpp .cxx .h .hpp .cs .java .js .jsx .ts .tsx .mjs .cjs .rs .go .m .r .rb .kt .swift .php .scala .sql .lua .sh .ps1 .bat .cmd .css .scss .vue .svelte .json .jsonl .xml .yaml .yml .toml .ini .cfg .conf .tex .latex .bib .sty .cls .ipynb .gradle .cmake .dart .jl .pl .v .vhd .asm .pyi .hh .hxx .hppx .ino .cu .cuh .csx .mts .cts .jsonc .xsl .xsd .rake .psm1 .psd1 .zsh .bash .ksh .kts .mm .glsl .frag .vert .pm .groovy .sv .vh .svh .vhdl .s .f .f90 .f95 .f03 .f08 .hs .diff .patch".Split(' '), StringComparer.OrdinalIgnoreCase);

    private static string TextKind(string file)
    {
        var extension = Path.GetExtension(file);
        if (String.Equals(extension, ".csv", StringComparison.OrdinalIgnoreCase) ||
            String.Equals(extension, ".tsv", StringComparison.OrdinalIgnoreCase)) return "table";
        string name = Path.GetFileName(file);
        if (String.Equals(name, "Dockerfile", StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name, "CMakeLists.txt", StringComparison.OrdinalIgnoreCase)) return "code";
        return SourceExtensions.Contains(extension) ? "code" : "text";
    }

    private static bool TextAttachment(string kind)
    {
        return kind == "text" || kind == "table" || kind == "code" || kind == "markdown" || kind == "html";
    }

    private sealed class SourceDocument
    {
        public Encoding Codec;
        public byte[] Prefix = new byte[0];
        public string Text, Revision;
    }

    private static SourceDocument DecodeSource(string file)
    {
        if (new FileInfo(file).Length > MaxTextSize) throw new InvalidDataException("文本文件超过 8 MiB，请使用外部编辑器打开。");
        var bytes = File.ReadAllBytes(file);
        var doc = new SourceDocument();
        using (var sha = SHA256.Create()) doc.Revision = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "");
        foreach (var codec in new Encoding[] { new UTF32Encoding(true,true,true), new UTF32Encoding(false,true,true),
                new UTF8Encoding(true,true), new UnicodeEncoding(false,true,true), new UnicodeEncoding(true,true,true) })
        {
            var prefix = codec.GetPreamble();
            if (!bytes.Take(prefix.Length).SequenceEqual(prefix)) continue;
            doc.Prefix = prefix;
            doc.Codec = codec;
            break;
        }
        try
        {
            if (doc.Codec != null) doc.Text = doc.Codec.GetString(bytes, doc.Prefix.Length, bytes.Length - doc.Prefix.Length);
            else
            {
                try { doc.Codec = new UTF8Encoding(false, true); doc.Text = doc.Codec.GetString(bytes); }
                catch (DecoderFallbackException)
                {
                    doc.Codec = Encoding.GetEncoding(54936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
                    doc.Text = doc.Codec.GetString(bytes);
                    if (!doc.Codec.GetBytes(doc.Text).SequenceEqual(bytes))
                        throw new InvalidDataException("文件编码不明确，请先转换为 UTF-8。");
                }
            }
        }
        catch (DecoderFallbackException) { throw new InvalidDataException("无法识别文本编码或文件并非纯文本。"); }
        if (doc.Text.Any(c => c < 32 && "\t\n\r\f".IndexOf(c) < 0)) throw new InvalidDataException("不支持预览此二进制文件。");
        return doc;
    }

    private static Data SourcePayload(string file, string kind, SourceDocument doc)
    {
        return Obj("kind", kind, "text", doc.Text, "revision", doc.Revision, "path", Path.GetFullPath(file),
            "encoding", doc.Codec.WebName, "bom", doc.Prefix.Length > 0);
    }

    private static Data ReadSource(string file, string kind)
    {
        if (!TextAttachment(kind) || (kind == "html" && Read(file) != null)) throw new InvalidOperationException("只支持普通文本及网页源码。");
        return SourcePayload(file, kind, DecodeSource(file));
    }

    private static Data WriteSource(string notePath, Data attachment, Data args)
    {
        string file = ResolveAttachment(notePath, attachment), kind = Str(attachment, "kind");
        if (!TextAttachment(kind) || (kind == "html" && Read(file) != null)) throw new InvalidOperationException("请在笔记编辑器中打开原生笔记。");
        using (var fileLock = OpenSaveLock(file))
        {
            var doc = DecodeSource(file);
            if (doc.Revision != Str(args, "revision")) throw new IOException("文件已被其他窗口修改，请先核对源文件，当前草稿已保留。");
            if ((File.GetAttributes(file) & (FileAttributes.ReadOnly | FileAttributes.ReparsePoint)) != 0) throw new UnauthorizedAccessException("源文件只读或为链接。");
            var next = Str(args, "text") ?? "";
            if (doc.Codec.GetByteCount(next) + doc.Prefix.Length > MaxTextSize) throw new IOException("文本文件超过 8 MiB，已保留原文件和草稿。");
            if (next.Contains("\0")) throw new IOException("文本中不应存在空字符。");
            WriteFile(file, doc.Prefix.Concat(doc.Codec.GetBytes(next)).ToArray(), true);
            return SourcePayload(file, kind, DecodeSource(file));
        }
    }

    // Only read the outline from the archive. Never extract embedded files or resolve XML entities.
    private static Data XMindDocument(string file)
    {
        using (var archive = ZipFile.OpenRead(file))
        {
            var entry = archive.GetEntry("content.json") ?? archive.GetEntry("content.xml");
            if (entry == null || entry.Length > MaxTextSize) throw new InvalidDataException("未找到可读取的 XMind 结构或内容过大。");
            using (var stream = entry.Open())
            using (var reader = new StreamReader(stream, Utf8, true))
            {
                if (entry.Name.EndsWith(".json", StringComparison.Ordinal)) return Obj("kind", "xmind", "json", reader.ReadToEnd());
                using (var xml = XmlReader.Create(reader, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = MaxTextSize }))
                {
                    var data = XDocument.Load(xml);
                    return Obj("kind", "xmind", "xml", data.ToString(SaveOptions.DisableFormatting));
                }
            }
        }
    }
}
