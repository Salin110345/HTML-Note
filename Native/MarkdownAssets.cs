using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;

internal static partial class NoteFiles
{
    private static readonly Regex MarkdownPicture = new Regex(
        @"(?<prefix>!\[(?:\\.|[^\]\\\r\n])*\]\(\s*<?)(?<reference>(?:\./)?Figure/[^>\r\n)]+?)(?=>|\)|\s+['""])",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static string DocumentAttachmentPath(string notePath, Dictionary<string, object> attachment)
    {
        var reference = Str(attachment, "ref");
        if (String.IsNullOrEmpty(reference) || Path.IsPathRooted(reference)) return reference;
        var kind = Str(attachment, "kind");
        if (!IsManagedAsset(attachment)) throw new InvalidDataException("附件路径无效。");
        var parts = reference.Split('/');
        if (parts.Length != 3 || !parts[0].EndsWith(CompanionSuffix, StringComparison.OrdinalIgnoreCase) ||
            !parts[1].Equals(AssetType(kind), StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("笔记中的附件路径无效。");
        var companion = Path.Combine(Path.GetDirectoryName(HtmlPath(notePath)), FileName(parts[0]));
        CheckDirectory(companion);
        var directory = Path.Combine(companion, AssetType(kind));
        CheckDirectory(directory);
        var file = Path.Combine(directory, FileName(parts[2]));
        CheckAssetFile(file);
        return file;
    }

    private static void CheckAssetFile(string file)
    {
        if (File.Exists(file) && (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("附件必须是普通文件。");
    }

    private static string MarkdownImagePath(string markdownFile, string reference)
    {
        var path = reference ?? "";
        if (path.StartsWith("./", StringComparison.Ordinal)) path = path.Substring(2);
        var parts = path.Split('/');
        if (parts.Length != 2 || !parts[0].Equals(Figures, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("只能预览 Markdown 同级 Figure 文件夹中的图片。");
        var filename = FileName(Uri.UnescapeDataString(parts[1]));
        if (!ImageTypes.ContainsKey(Path.GetExtension(filename))) throw new InvalidDataException("图片格式不受支持。");
        var directory = Path.Combine(Path.GetDirectoryName(markdownFile), Figures);
        CheckDirectory(directory);
        var image = Path.Combine(directory, filename);
        CheckAssetFile(image);
        return image;
    }

    private static object ReadMarkdownImage(string notePath, Dictionary<string, object> attachment, string reference)
    {
        if (Str(attachment, "kind") != "markdown") throw new InvalidOperationException("请选择 Markdown 文件。");
        var markdownFile = ResolveAttachment(notePath, attachment);
        var image = MarkdownImagePath(markdownFile, reference);
        return Obj("dataUrl", ImageDataUrl(Path.GetExtension(image), File.ReadAllBytes(image)));
    }

    private static string CopyMarkdownPicture(Match match, string source, string destinationDirectory,
        Dictionary<string, string> copies, List<string> created)
    {
        string original;
        try { original = MarkdownImagePath(source, match.Groups["reference"].Value); }
        catch (InvalidDataException) { return match.Value; }
        catch (InvalidOperationException) { return match.Value; }
        if (!File.Exists(original)) return match.Value;
        string filename;
        if (!copies.TryGetValue(original, out filename))
        {
            var directory = Path.Combine(destinationDirectory, Figures);
            CheckDirectory(directory);
            Directory.CreateDirectory(directory);
            var destination = Path.Combine(directory, Path.GetFileName(original));
            using (OpenSaveLock(directory))
            {
                destination = original.Equals(destination, StringComparison.OrdinalIgnoreCase)
                    ? NextAssetPath(directory, "MD", Path.GetExtension(original), "复制", Path.GetFileName(original))
                    : AvailableCopyPath(destination);
                File.Copy(original, destination, false);
                created.Add(destination);
                RegisterBundlePicture(destination);
            }
            filename = Path.GetFileName(destination);
            copies.Add(original, filename);
        }
        return match.Groups["prefix"].Value + Figures + "/" + Uri.EscapeDataString(filename);
    }

    private static string AvailableCopyPath(string path)
    {
        if (!File.Exists(path) && !Directory.Exists(path)) return path;
        var directory = Path.GetDirectoryName(path);
        var stem = Path.GetFileNameWithoutExtension(path);
        var extension = Path.GetExtension(path);
        for (var number = 2; number < Int32.MaxValue; number++)
        {
            var candidate = Path.Combine(directory, stem + " (" + number.ToString(CultureInfo.InvariantCulture) + ")" + extension);
            if (!File.Exists(candidate) && !Directory.Exists(candidate)) return candidate;
        }
        throw new IOException("无法为附件副本分配文件名。");
    }
}
