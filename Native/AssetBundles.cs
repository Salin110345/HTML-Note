using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal static partial class NoteFiles
{
    // Only the images made by this session are eligible for individual cleanup.
    // Figure is shared by sibling Markdown files, never owned by a single document.
    private static readonly Dictionary<string, string> BundlePictures =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

    private static void RegisterBundlePicture(string fullPath)
    {
        var digest = BundleHash(fullPath, "image");
        if (digest != null)
            lock (BundlePictures) BundlePictures[Path.GetFullPath(fullPath)] = digest;
    }

    internal static void RebaseBundlePictures(string previous, string newPath)
    {
        var oldDir = CompanionPath(previous);
        var newDir = CompanionPath(newPath);
        lock (BundlePictures)
        foreach (var pair in BundlePictures.ToArray())
        {
            var path = RebaseAbsoluteReference(pair.Key, oldDir, newDir);
            if (path == pair.Key) continue;
            BundlePictures.Remove(pair.Key);
            BundlePictures[path] = pair.Value;
        }
    }

    internal static void ForgetBundlePictures(string notePath)
    {
        if (String.IsNullOrEmpty(notePath)) return;
        var root = CompanionPath(notePath) + Path.DirectorySeparatorChar;
        lock (BundlePictures)
        foreach (var path in BundlePictures.Keys.Where(p => p.StartsWith(root, StringComparison.OrdinalIgnoreCase)).ToArray())
            BundlePictures.Remove(path);
    }

    private static readonly UTF8Encoding BundleUtf8 = new UTF8Encoding(false, true);

    private static bool MarkdownUsesPicture(string picturePath)
    {
        try
        {
            var folder = Path.GetDirectoryName(Path.GetFullPath(picturePath));
            var name = Path.GetFileName(picturePath);
            if (!FileComparer.Equals(Path.GetFileName(folder), Figures)) return true;
            var directory = Path.GetDirectoryName(folder);
            CheckDirectory(directory);
            foreach (var path in Directory.EnumerateFiles(directory))
            {
                var extension = Path.GetExtension(path);
                if (!FileComparer.Equals(extension, ".md") && !FileComparer.Equals(extension, ".markdown")) continue;
                CheckAssetFile(path);
                var text = File.ReadAllText(path, BundleUtf8);
                // A plain or encoded filename can also be used inside an HTML img
                // or a reference-style link. Ambiguous cases keep the image.
                if (text.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0 ||
                    Uri.UnescapeDataString(text).IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            return false;
        }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return true; }
        catch (ArgumentException) { return true; }
        catch (FormatException) { return true; }
    }

    private static string BundleFileHash(string file)
    {
        CheckAssetFile(file);
        using (var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
    }

    // Name changes made by the editor are not content changes. Include each
    // distinct local picture once, in order of appearance, preserving sharing.
    private static string MarkdownBundleHash(string file)
    {
        var names = new Dictionary<string, int>(FileComparer);
        var pictures = new List<string>();
        var body = File.ReadAllText(file, BundleUtf8);
        if (!MarkdownPicture.IsMatch(body)) return BundleFileHash(file);
        var normalized = MarkdownPicture.Replace(body, match =>
        {
            var path = MarkdownImagePath(file, match.Groups["reference"].Value);
            int n;
            if (!names.TryGetValue(path, out n))
            {
                n = pictures.Count;
                names.Add(path, n);
                pictures.Add(Path.GetExtension(path).ToLowerInvariant() + "/" + BundleFileHash(path));
            }
            return match.Groups["prefix"].Value + "Figure/" + n;
        });
        return Hash(Json.Serialize(pictures) + "\n" + normalized);
    }

    private static string HtmlBundleHash(string file)
    {
        var doc = Read(file);
        var companion = CompanionPath(file);
        CheckDirectory(companion);
        if (doc == null) return Directory.Exists(companion) ? null : BundleFileHash(file);
        var note = Child(doc, "note");
        var project = Str(doc, "projectRoot");
        // A user-edited HTML wrapper may hold additional information. Never
        // collapse two such files using only the embedded JSON.
        if (Str(doc, "revision") != Hash(Encode(file, note, project))) return null;
        const string normalized = @"\_HtmlNotesBundle_\document.html";
        RebaseRenamedAssets(note, file, normalized, true);
        var content = new StringBuilder(Hash(Encode(normalized, note, project)));
        if (Directory.Exists(companion))
        {
            var dirs = new List<string>();
            var files = new List<string>();
            SnapshotTree(companion, files, dirs);
            foreach (var dir in dirs.OrderBy(s => s, StringComparer.Ordinal))
                content.Append("\nD ").Append(dir.Substring(companion.Length));
            foreach (var path in files.OrderBy(s => s, StringComparer.Ordinal))
                content.Append("\nF ").Append(BundleFileHash(path)).Append(' ').Append(path.Substring(companion.Length));
        }
        return Hash(content.ToString());
    }

    private static string BundleHash(string path, string kind)
    {
        try
        {
            path = Path.GetFullPath(path);
            CheckDirectory(Path.GetDirectoryName(path));
            CheckAssetFile(path);
            if (kind == "html") return HtmlBundleHash(path);
            if (kind == "markdown") return MarkdownBundleHash(path);
            return BundleFileHash(path);
        }
        // Incomplete, inaccessible, or unrecognised bundles are kept separately.
        catch (IOException) { return null; }
        catch (InvalidDataException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
        catch (ArgumentException) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (FormatException) { return null; }
        catch (NotSupportedException) { return null; }
    }

    private static string BinDuplicate(string directory, string source, string kind)
    {
        directory = Path.GetFullPath(directory);
        source = Path.GetFullPath(source);
        if (!Directory.Exists(directory) || AttachmentKind(source) != kind) return null;
        CheckDirectory(directory);
        var extension = Path.GetExtension(source);
        string digest = null;
        foreach (var candidate in Directory.EnumerateFiles(directory, BinName + "*"))
        {
            var number = UsedNumber(candidate, BinName);
            if (FileComparer.Equals(source, candidate) || number < 1 ||
                !FileComparer.Equals(extension, Path.GetExtension(candidate)) ||
                !FileComparer.Equals(Path.GetFileNameWithoutExtension(candidate), BinName + number)) continue;
            if (digest == null && (digest = BundleHash(source, kind)) == null) break;
            if (digest == BundleHash(candidate, kind)) return candidate;
        }
        return null;
    }

    private static void CheckBundlePair(string source, string target, string kind, bool deleting)
    {
        if (FileComparer.Equals(Path.GetFullPath(source), Path.GetFullPath(target)) ||
            AttachmentKind(source) != kind || AttachmentKind(target) != kind)
            throw new IOException("附件类型或路径无效。");
        CheckDirectory(Path.GetDirectoryName(source));
        CheckDirectory(Path.GetDirectoryName(target));
        CheckAssetFile(source);
        if (deleting) CheckAssetFile(target);
        else if (AssetPathTaken(target)) throw new IOException("目标附件已存在。" + Environment.NewLine + target);
        if (kind != "html") return;
        CheckOpenNotes(source);
        CheckDirectory(CompanionPath(source));
        CheckOpenNotes(CompanionPath(source));
        if (deleting)
        {
            CheckOpenNotes(target);
            CheckOpenNotes(CompanionPath(target));
        }
    }

    private static void CopyHtmlBundle(string source, string target, List<string> created)
    {
        var doc = Read(source);
        if (doc == null)
        {
            File.Copy(source, target, false);
            return;
        }
        var oldBase = CompanionPath(source);
        var newBase = CompanionPath(target);
        var hasSubtree = Directory.Exists(oldBase);
        if (hasSubtree)
        {
            var dirs = new List<string>();
            var files = new List<string>();
            SnapshotTree(oldBase, files, dirs);
            foreach (var dir in dirs)
            {
                var name = newBase + dir.Substring(oldBase.Length);
                if (RenamePathAttributes(name).HasValue) throw new IOException("配套目录已存在。" + name);
                Directory.CreateDirectory(name);
                created.Add(name);
            }
            foreach (var file in files)
            {
                var name = newBase + file.Substring(oldBase.Length);
                File.Copy(file, name, false);
                created.Add(name);
            }
        }
        // Unlike a new imported reference, an undo must preserve native timelines.
        var note = Child(doc, "note");
        RebaseRenamedAssets(note, source, target, hasSubtree);
        WriteFile(target, Utf8.GetBytes(Encode(target, note, Str(doc, "projectRoot"))), false);
    }

    private static void CopyMarkdownBundle(string source, string target, List<string> created)
    {
        var folder = Path.Combine(Path.GetDirectoryName(target), Figures);
        var copies = new Dictionary<string, string>(FileComparer);
        var text = File.ReadAllText(source, BundleUtf8);
        var rewritten = MarkdownPicture.Replace(text, match =>
        {
            string original;
            try { original = MarkdownImagePath(source, match.Groups["reference"].Value); }
            catch (InvalidDataException) { return match.Value; }
            catch (InvalidOperationException) { return match.Value; }
            if (!File.Exists(original)) return match.Value;
            string copy;
            if (!copies.TryGetValue(original, out copy))
            {
                CheckDirectory(folder);
                Directory.CreateDirectory(folder);
                using (OpenSaveLock(folder))
                {
                    copy = Path.Combine(folder, Path.GetFileName(original));
                    if (!File.Exists(copy) || BundleFileHash(original) != BundleFileHash(copy))
                    {
                        copy = AvailableCopyPath(copy);
                        File.Copy(original, copy, false);
                        created.Add(copy);
                        RegisterBundlePicture(copy);
                    }
                }
                copies.Add(original, copy);
            }
            if (Path.GetFileName(original) == Path.GetFileName(copy)) return match.Value;
            var escaped = Uri.EscapeDataString(Path.GetFileName(copy)).Replace("(", "%28").Replace(")", "%29");
            return match.Groups["prefix"].Value + Figures + "/" + escaped;
        });
        if (text == rewritten) File.Copy(source, target, false);
        else WriteFile(target, Utf8.GetBytes(rewritten), false);
    }

    private static void CopyBundle(string source, string target, string kind)
    {
        CheckBundlePair(source, target, kind, false);
        TransferBundle(source, target, kind, false);
    }

    private static void MoveBundle(string source, string target, string kind)
    {
        CheckBundlePair(source, target, kind, false);
        var differentVolumes = !FileComparer.Equals(Path.GetPathRoot(source), Path.GetPathRoot(target));
        if (!differentVolumes && (kind != "markdown" || !MarkdownPicture.IsMatch(File.ReadAllText(source, Utf8))))
        {
            MoveManagedFile(source, target, kind);
            return;
        }
        TransferBundle(source, target, kind, true);
    }

    // Moving a draft from a different volume cannot use Directory.Move. Leave
    // the source intact until the entire destination has been verified.
    private static void TransferBundle(string source, string target, string kind, bool move)
    {
        var created = new List<string>();
        var digest = BundleHash(source, kind);
        try
        {
            if (kind == "html") CopyHtmlBundle(source, target, created);
            else if (kind == "markdown") CopyMarkdownBundle(source, target, created);
            else File.Copy(source, target, false);
            created.Add(target);
            if (digest != null && (digest != BundleHash(target, kind) || digest != BundleHash(source, kind)))
                throw new IOException("附件复制期间内容发生变化，已保留原文件。" + Environment.NewLine + source);
            if (!move) return;
            if (kind == "html" && Read(source) != null) DropDuplicate(source, target, kind);
            else
            {
                // A missing Markdown dependency disables deduplication but
                // must not prevent moving the intact document byte for byte.
                if (digest == null && BundleFileHash(source) != BundleFileHash(target))
                    throw new IOException("附件不完整，已保留原文件。" + Environment.NewLine + source);
                var originals = kind == "markdown" ? RegisteredPicturePaths(source) : null;
                File.Delete(source);
                if (originals != null) ReleaseBundlePictures(originals, target);
            }
        }
        catch
        {
            if (File.Exists(source)) UndoCopies(created);
            throw;
        }
    }

    private static List<string> RegisteredPicturePaths(string source)
    {
        var paths = new List<string>();
        foreach (Match m in MarkdownPicture.Matches(File.ReadAllText(source, BundleUtf8)))
        {
            string path;
            try { path = MarkdownImagePath(source, m.Groups["reference"].Value); }
            catch (InvalidDataException) { continue; }
            catch (InvalidOperationException) { continue; }
            lock (BundlePictures) if (BundlePictures.ContainsKey(path)) paths.Add(path);
        }
        return paths;
    }

    // Do not clean the entire Figure directory. Only release a registered image
    // from this exact document when its bytes also exist in the new archive.
    private static void ReleaseBundlePictures(List<string> originals, string copy)
    {
        if (originals.Count == 0) return;
        try
        {
            var used = new HashSet<string>(FileComparer);
            foreach (Match m in MarkdownPicture.Matches(File.ReadAllText(copy, BundleUtf8)))
                used.Add(BundleFileHash(MarkdownImagePath(copy, m.Groups["reference"].Value)));
            foreach (var path in originals)
            {
                string hash;
                lock (BundlePictures) if (!BundlePictures.TryGetValue(path, out hash)) continue;
                if (!used.Contains(hash) || hash != BundleHash(path, "image") || MarkdownUsesPicture(path)) continue;
                File.Delete(path);
                lock (BundlePictures) BundlePictures.Remove(path);
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (InvalidOperationException) { }
        catch (InvalidDataException) { }
        catch (ArgumentException) { }
    }

    private static void DropDuplicate(string source, string keeper, string kind)
    {
        CheckBundlePair(source, keeper, kind, true);
        var hash = BundleHash(source, kind);
        if (hash == null || hash != BundleHash(keeper, kind))
            throw new IOException("回收站副本与附件的完整内容不一致，已保留原文件。" + Environment.NewLine + source);
        var dirs = new List<string>();
        var files = new List<string>();
        if (kind == "html" && Directory.Exists(CompanionPath(source)))
        {
            var root = CompanionPath(source);
            var kept = CompanionPath(keeper);
            SnapshotTree(root, files, dirs);
            // Refuse to remove newly added, replaced, locked or redirected files.
            foreach (var file in files)
            {
                var other = kept + file.Substring(root.Length);
                if (BundleFileHash(file) != BundleFileHash(other))
                    throw new IOException("配套目录发生变化，附件未移除。" + file);
                using (File.Open(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
            }
        }
        var originals = kind == "markdown" ? RegisteredPicturePaths(source) : null;
        File.Delete(source);
        if (originals != null) ReleaseBundlePictures(originals, keeper);
        foreach (var file in files) TryDelete(file);
        foreach (var dir in dirs.OrderByDescending(d => d.Length))
        {
            try { Directory.Delete(dir, false); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
