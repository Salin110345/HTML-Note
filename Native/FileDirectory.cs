using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace HtmlNotes
{
    internal static class FileDirectory
    {
        private static bool IsHtml(string path)
        {
            string extension = Path.GetExtension(path);
            return String.Equals(extension, ".html", StringComparison.OrdinalIgnoreCase) ||
                String.Equals(extension, ".htm", StringComparison.OrdinalIgnoreCase);
        }

        internal static string HtmlFile(string path)
        {
            if (String.IsNullOrWhiteSpace(path) || !IsHtml(path))
                throw new InvalidOperationException("请选择 HTML 或 HTM 文件。");
            string fullPath = Path.GetFullPath(path);
            if (!File.Exists(fullPath)) throw new FileNotFoundException("找不到这个 HTML 文件。", fullPath);
            return fullPath;
        }

        internal static Dictionary<string, object> List(string root, string directory)
        {
            root = Path.GetFullPath(String.IsNullOrWhiteSpace(root) ? NoteFiles.FilesDirectory : root);
            directory = Path.GetFullPath(String.IsNullOrWhiteSpace(directory) ? root : directory);
            string prefix = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!String.Equals(directory, root, StringComparison.OrdinalIgnoreCase) && !directory.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请选择文件目录中的文件夹。");
            var folder = new DirectoryInfo(directory);
            var entries = new List<object>();
            if (folder.Exists)
            {
                foreach (var child in folder.EnumerateDirectories().OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase))
                    entries.Add(NoteFiles.Obj("name", child.Name, "path", child.FullName, "folder", true));
                foreach (var child in folder.EnumerateFiles().Where(item => IsHtml(item.Name)).OrderBy(item => item.Name, StringComparer.CurrentCultureIgnoreCase))
                    entries.Add(NoteFiles.Obj("name", child.Name, "path", child.FullName, "folder", false));
            }
            return NoteFiles.Obj("root", root, "directory", directory, "entries", entries);
        }
    }

    internal sealed class RecentHtmlFiles
    {
        private const int Limit = 30;
        private readonly string path = Path.Combine(Ui.ProfileRoot, "recent-html.json");
        private readonly List<string> items = new List<string>();

        private void Reload()
        {
            try
            {
                if (File.Exists(path))
                {
                    var stored = NoteFiles.Json.Deserialize<string[]>(File.ReadAllText(path));
                    items.Clear();
                    if (stored != null) items.AddRange(stored.Where(item => !String.IsNullOrWhiteSpace(item)).Distinct(StringComparer.OrdinalIgnoreCase).Take(Limit));
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
        }

        internal string[] Paths { get { Reload(); return items.ToArray(); } }

        internal void Visit(string file)
        {
            Update(() =>
            {
                if (String.Equals(items.FirstOrDefault(), file, StringComparison.OrdinalIgnoreCase)) return false;
                items.RemoveAll(item => String.Equals(item, file, StringComparison.OrdinalIgnoreCase));
                items.Insert(0, file);
                if (items.Count > Limit) items.RemoveAt(Limit);
                return true;
            });
        }

        internal void Remove(string file)
        {
            Update(() => items.RemoveAll(item => String.Equals(item, file, StringComparison.OrdinalIgnoreCase)) > 0);
        }

        internal void Rename(string previous, string current)
        {
            Update(() =>
            {
                var renamed = items.Select(item => String.Equals(item, previous, StringComparison.OrdinalIgnoreCase) ? current : item)
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                if (!renamed.Contains(current, StringComparer.OrdinalIgnoreCase)) renamed.Insert(0, current);
                items.Clear();
                items.AddRange(renamed.Take(Limit));
                return true;
            });
        }

        private void Update(Func<bool> change)
        {
            try
            {
                using (NoteFiles.OpenSaveLock(path))
                {
                    Reload();
                    if (!change()) return;
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    NoteFiles.WriteFile(path, Encoding.UTF8.GetBytes(NoteFiles.Json.Serialize(items)), File.Exists(path));
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
