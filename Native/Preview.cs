using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Storage;
using Windows.Storage.Streams;

internal static class Preview
{
    internal static Dictionary<string, object> ReadDocx(string path)
    {
        const long maxDocumentSize = 32 * 1024 * 1024;
        using (var archive = ZipFile.OpenRead(path))
        {
            var document = archive.GetEntry("word/document.xml");
            if (document == null)
                throw new InvalidDataException("DOCX 中缺少正文。");

            if (document.Length > maxDocumentSize)
                throw new InvalidDataException("DOCX 正文超出内置预览可读取的大小，可以使用「跳转」打开完整文档。");

            var settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = maxDocumentSize
            };
            using (var content = document.Open())
            using (var reader = XmlReader.Create(content, settings))
            {
                var root = XDocument.Load(reader, LoadOptions.PreserveWhitespace).Root;
                var word = root.Name.Namespace;
                var body = root.Element(word + "body");
                if (body == null)
                    throw new InvalidDataException("无法读取 DOCX 正文。");

                var html = new StringBuilder();
                AppendBlocks(html, body, word, 0);
                return NoteFiles.Obj("kind", "docx", "html", html.ToString());
            }
        }
    }

    internal static async Task<Dictionary<string, object>> RenderPdfPage(string path, int page, int width)
    {
        var file = await GetResult(StorageFile.GetFileFromPathAsync(path));
        var document = await GetResult(PdfDocument.LoadFromFileAsync(file));
        if (document.PageCount == 0)
            throw new InvalidDataException("PDF 没有可预览的页面。");

        int actualPage = Math.Max(0, Math.Min(page, (int)document.PageCount - 1));
        using (var pdfPage = document.GetPage((uint)actualPage))
        using (var output = new InMemoryRandomAccessStream())
        {
            var size = pdfPage.Size;
            if (size.Width <= 0 || size.Height <= 0)
                throw new InvalidDataException("PDF 页面尺寸无效。");

            var scale = Math.Min(Math.Max(240, Math.Min(width, 1600)) / size.Width, 2100 / size.Height);
            var options = new PdfPageRenderOptions
            {
                DestinationWidth = (uint)Math.Max(1, Math.Round(size.Width * scale)),
                DestinationHeight = (uint)Math.Max(1, Math.Round(size.Height * scale)),
                BitmapEncoderId = BitmapEncoder.PngEncoderId
            };
            await GetResult(pdfPage.RenderToStreamAsync(output, options));

            using (var data = new DataReader(output.GetInputStreamAt(0)))
            {
                var bytes = new byte[checked((int)output.Size)];
                if (await GetResult(data.LoadAsync((uint)bytes.Length)) != bytes.Length)
                    throw new IOException("未能读取完整的 PDF 页面图像。");

                data.ReadBytes(bytes);
                return NoteFiles.Obj("kind", "pdf", "page", actualPage, "pages", document.PageCount,
                    "dataUrl", "data:image/png;base64," + Convert.ToBase64String(bytes));
            }
        }
    }

    private static Task<T> GetResult<T>(IAsyncOperation<T> operation)
    {
        var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        operation.Completed = (finished, status) => Complete(completion, status, () => finished.GetResults());
        return completion.Task;
    }

    private static Task GetResult(IAsyncAction operation)
    {
        var completion = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        operation.Completed = (finished, status) => Complete(completion, status, () =>
        {
            finished.GetResults();
            return true;
        });
        return completion.Task;
    }

    private static void Complete<T>(TaskCompletionSource<T> completion, AsyncStatus status, Func<T> read)
    {
        if (status == AsyncStatus.Canceled)
        {
            completion.TrySetCanceled();
            return;
        }

        try
        {
            completion.TrySetResult(read());
        }
        catch (Exception error)
        {
            completion.TrySetException(error);
        }
    }

    private static void AppendBlocks(StringBuilder html, XElement block, XNamespace word, int depth)
    {
        if (depth > 64)
            throw new InvalidDataException("DOCX 正文的嵌套层级过深。");

        foreach (var element in block.Elements())
        {
            if (element.Name.Namespace != word)
                continue;

            switch (element.Name.LocalName)
            {
                case "p":
                    AppendParagraph(html, element, word);
                    break;
                case "tbl":
                    AppendTable(html, element, word, depth);
                    break;
                case "sdt":
                case "sdtContent":
                case "ins":
                case "customXml":
                    AppendBlocks(html, element, word, depth + 1);
                    break;
            }
        }
    }

    private static void AppendParagraph(StringBuilder html, XElement paragraph, XNamespace word)
    {
        var style = Value(Child(paragraph.Element(word + "pPr"), word + "pStyle"), word);
        var tag = ParagraphTag(style);
        html.Append('<').Append(tag).Append('>');
        var contentStart = html.Length;
        AppendInline(html, paragraph, word, 0);
        if (html.Length == contentStart)
            html.Append("<br>");

        html.Append("</").Append(tag).Append('>');
    }

    private static string ParagraphTag(string style)
    {
        if (String.Equals(style, "Title", StringComparison.OrdinalIgnoreCase))
            return "h1";

        int level;
        if (!String.IsNullOrEmpty(style) && style.StartsWith("Heading", StringComparison.OrdinalIgnoreCase) &&
            Int32.TryParse(style.Substring("Heading".Length), out level) && level >= 1 && level <= 6)
            return "h" + level.ToString(CultureInfo.InvariantCulture);

        return "p";
    }

    private static void AppendTable(StringBuilder html, XElement table, XNamespace word, int depth)
    {
        html.Append("<table><tbody>");
        foreach (var row in table.Elements(word + "tr"))
        {
            bool isHeader = IsEnabled(Child(row.Element(word + "trPr"), word + "tblHeader"), word);
            var tag = isHeader ? "th" : "td";
            html.Append("<tr>");
            foreach (var cell in row.Elements(word + "tc"))
            {
                html.Append('<').Append(tag);
                int span;
                if (Int32.TryParse(Value(Child(cell.Element(word + "tcPr"), word + "gridSpan"), word), out span) && span > 1 && span <= 100)
                    html.Append(" colspan=\"").Append(span.ToString(CultureInfo.InvariantCulture)).Append('"');

                html.Append('>');
                AppendBlocks(html, cell, word, depth + 1);
                html.Append("</").Append(tag).Append('>');
            }
            html.Append("</tr>");
        }
        html.Append("</tbody></table>");
    }

    private static void AppendInline(StringBuilder html, XElement parent, XNamespace word, int depth)
    {
        if (depth > 64)
            throw new InvalidDataException("DOCX 正文的嵌套层级过深。");

        foreach (var element in parent.Elements())
        {
            if (element.Name.Namespace != word)
                continue;

            switch (element.Name.LocalName)
            {
                case "t":
                    html.Append(WebUtility.HtmlEncode(element.Value));
                    break;
                case "tab":
                    html.Append("&emsp;");
                    break;
                case "br":
                case "cr":
                    html.Append("<br>");
                    break;
                case "r":
                    var properties = element.Element(word + "rPr");
                    bool bold = IsEnabled(Child(properties, word + "b"), word);
                    bool italic = IsEnabled(Child(properties, word + "i"), word);
                    bool underline = IsEnabled(Child(properties, word + "u"), word);
                    if (bold) html.Append("<strong>");
                    if (italic) html.Append("<em>");
                    if (underline) html.Append("<u>");
                    AppendInline(html, element, word, depth + 1);
                    if (underline) html.Append("</u>");
                    if (italic) html.Append("</em>");
                    if (bold) html.Append("</strong>");
                    break;
                case "hyperlink":
                case "ins":
                case "smartTag":
                case "fldSimple":
                case "sdt":
                case "sdtContent":
                    AppendInline(html, element, word, depth + 1);
                    break;
            }
        }
    }

    private static bool IsEnabled(XElement property, XNamespace word)
    {
        if (property == null)
            return false;

        var value = (Value(property, word) ?? "").ToLowerInvariant();
        return value != "0" && value != "false" && value != "off" && value != "none";
    }

    private static XElement Child(XElement parent, XName name)
    {
        return parent == null ? null : parent.Element(name);
    }

    private static string Value(XElement property, XNamespace word)
    {
        return property == null ? null : (string)property.Attribute(word + "val");
    }
}
