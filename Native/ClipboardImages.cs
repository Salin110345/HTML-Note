using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows.Forms;

internal static partial class NoteFiles
{
    private sealed class ClipboardImage
    {
        internal readonly byte[] Data;
        internal readonly string Extension;
        internal readonly int Width;
        internal readonly int Height;

        internal ClipboardImage(byte[] data, string extension)
        {
            Data = data;
            Extension = extension;
            if (data.Length == 0) throw new InvalidDataException("剪贴板中的图片是空的。");
            try
            {
                using (var stream = new MemoryStream(data, false))
                using (var image = Image.FromStream(stream))
                {
                    Width = image.Width;
                    Height = image.Height;
                }
            }
            catch (ArgumentException) { }
        }
    }

    private static readonly Dictionary<string, ClipboardImage> DraftImages = new Dictionary<string, ClipboardImage>();
    private static readonly Dictionary<IntPtr, List<string>> DraftImageOwners = new Dictionary<IntPtr, List<string>>();

    internal static void ReleaseDraftImages(IntPtr owner)
    {
        if (HasPendingDraftRecovery(owner)) return;
        ReleaseDraftCopies(owner);
        lock (DraftImages)
        {
            List<string> tokens;
            if (!DraftImageOwners.TryGetValue(owner, out tokens)) return;
            foreach (var token in tokens) DraftImages.Remove(token);
            DraftImageOwners.Remove(owner);
        }
    }

    private static ClipboardImage ReadImageFile(string source)
    {
        var extension = Path.GetExtension(source).ToLowerInvariant();
        if (!ImageTypes.ContainsKey(extension)) throw new InvalidDataException("无法识别这张图片的格式。");
        return new ClipboardImage(File.ReadAllBytes(source), extension);
    }

    private static ClipboardImage ReadClipboardImage(Dictionary<string, object> args)
    {
        var dataUrl = Str(args, "dataUrl");
        if (!String.IsNullOrEmpty(dataUrl))
        {
            var comma = dataUrl.IndexOf(',');
            if (comma < 5 || !dataUrl.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("无法读取剪贴板图片。");
            var type = dataUrl.Substring(5, comma - 5).Split(';');
            if (type.Length != 2 || !type[1].Equals("base64", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("无法读取剪贴板图片。");
            string expected;
            var extension = Path.GetExtension(Str(args, "filename") ?? "").ToLowerInvariant();
            if (!ImageTypes.TryGetValue(extension, out expected) ||
                (!type[0].Equals(expected, StringComparison.OrdinalIgnoreCase) && !type[0].Equals("application/octet-stream", StringComparison.OrdinalIgnoreCase)))
                extension = ImageTypes.FirstOrDefault(item => item.Value.Equals(type[0], StringComparison.OrdinalIgnoreCase)).Key;
            if (String.IsNullOrEmpty(extension)) throw new InvalidDataException("无法识别剪贴板图片的格式。");
            return new ClipboardImage(Convert.FromBase64String(dataUrl.Substring(comma + 1)), extension);
        }

        if (Clipboard.ContainsFileDropList())
        {
            var file = Clipboard.GetFileDropList().Cast<string>().FirstOrDefault(item => ImageTypes.ContainsKey(Path.GetExtension(item)) && File.Exists(item));
            if (file != null) return ReadImageFile(file);
        }
        if (Clipboard.ContainsImage())
        {
            using (var image = Clipboard.GetImage())
            using (var stream = new MemoryStream())
            {
                if (image == null) return null;
                image.Save(stream, ImageFormat.Png);
                return new ClipboardImage(stream.ToArray(), ".png");
            }
        }
        return null;
    }

    private static string ImageDataUrl(string extension, byte[] bytes)
    {
        return "data:" + ImageTypes[extension] + ";base64," + Convert.ToBase64String(bytes);
    }

    private static ClipboardImage GetDraftImage(string id)
    {
        ClipboardImage image;
        lock (DraftImages)
            if (DraftImages.TryGetValue(id, out image)) return image;
        throw new IOException("草稿中的剪贴板图片已无法读取，请重新粘贴。");
    }

    private static object PasteImage(string notePath, Dictionary<string, object> markdown, Dictionary<string, object> args, IntPtr owner)
    {
        var image = ReadClipboardImage(args);
        if (image == null) return null;
        if (markdown != null)
        {
            if (Str(markdown, "kind") != "markdown") throw new InvalidOperationException("请选择 Markdown 文件。");
            var source = ResolveAttachment(notePath, markdown);
            if ((File.GetAttributes(source) & FileAttributes.ReadOnly) != 0) throw new UnauthorizedAccessException("此 Markdown 文件为只读。");
            var filename = SaveNumberedImage(Path.Combine(Path.GetDirectoryName(source), Figures), "MD", image);
            RememberPastedPicture(owner, Path.Combine(Path.GetDirectoryName(source), Figures, filename));
            return Obj("name", filename, "reference", Figures + "/" + filename, "width", image.Width, "height", image.Height);
        }
        if (notePath == null)
        {
            var token = Guid.NewGuid().ToString("N");
            lock (DraftImages)
            {
                DraftImages.Add(token, image);
                List<string> tokens;
                if (!DraftImageOwners.TryGetValue(owner, out tokens))
                {
                    tokens = new List<string>();
                    DraftImageOwners.Add(owner, tokens);
                }
                tokens.Add(token);
            }
            return Obj("kind", "image", "pendingData", token, "name", "剪贴板图片", "mode", "copy", "managed", true,
                "reference", false, "assetId", Guid.NewGuid().ToString("N"), "pasted", true, "width", image.Width, "height", image.Height);
        }
        var directory = AssetDirectory(notePath, "image", false);
        var filenameOnDisk = SaveNumberedImage(directory, LoadPrefix, image);
        var asset = MakeAsset(notePath, Path.Combine(directory, filenameOnDisk), false, false, null);
        asset["pasted"] = true;
        asset["width"] = image.Width;
        asset["height"] = image.Height;
        return asset;
    }

    private static string SaveNumberedImage(string directory, string prefix, ClipboardImage image)
    {
        CheckDirectory(directory);
        Directory.CreateDirectory(directory);
        using (OpenSaveLock(directory))
        {
            var destination = NextAssetPath(directory, prefix, image.Extension, "粘贴", "剪贴板图片");
            WriteFile(destination, image.Data, false);
            return Path.GetFileName(destination);
        }
    }
}
