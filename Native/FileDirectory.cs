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

        // Search is a read of the disk tree only. It never calls VisitNote,
        // reads file contents or makes the resulting paths virtual entries.
        internal static Dictionary<string, object> Search(IEnumerable<string> roots, string query)
        {
            var entries = new List<object>();
            var errors = new List<string>();
            query = (query ?? "").Trim().Replace('/', Path.DirectorySeparatorChar);
            if (query.Length > 0)
            {
                var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var queue = new Queue<string>(roots.Where(r => !String.IsNullOrWhiteSpace(r)));
                while (queue.Count > 0)
                {
                    string path = queue.Dequeue();
                    try
                    {
                        var dir = new DirectoryInfo(path);
                        if (!visited.Add(dir.FullName.TrimEnd(Path.DirectorySeparatorChar)) ||
                            (dir.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                        foreach (var child in dir.EnumerateFileSystemInfos())
                        {
                            if ((child.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                            if (child is DirectoryInfo) queue.Enqueue(child.FullName);
                            else if (IsHtml(child.Name) && child.FullName.IndexOf(query, StringComparison.OrdinalIgnoreCase) >= 0)
                                entries.Add(NoteFiles.Obj("path", child.FullName, "name", child.Name, "folder", false));
                        }
                    }
                    catch (IOException e) { errors.Add(path + " · " + e.Message); }
                    catch (UnauthorizedAccessException e) { errors.Add(path + " · " + e.Message); }
                    catch (ArgumentException e) { errors.Add(path + " · " + e.Message); }
                }
            }
            return NoteFiles.Obj("entries", entries, "errors", errors);
        }
    }

    internal sealed class RecentHtmlFiles
    {
        private const int Limit = 30;
        private readonly string path = Path.Combine(Ui.ProfileRoot, "recent-html.json");
        private readonly List<string> items = new List<string>();

        // Removal and migration must fail closed if a saved list can't be read.
        // In particular, they must never replace a locked file with an empty list.
        internal string[] ReadStored()
        {
            string data;
            try { data = File.ReadAllText(path); }
            catch (FileNotFoundException) { return new string[0]; }
            catch (DirectoryNotFoundException) { return new string[0]; }
            var stored = NoteFiles.Json.Deserialize<string[]>(data);
            if (stored == null) throw new InvalidDataException("最近打开记录损坏，请检查配置文件。");
            return stored.Where(item => !String.IsNullOrWhiteSpace(item))
                .Distinct(StringComparer.OrdinalIgnoreCase).Take(Limit).ToArray();
        }

        private bool Reload()
        {
            try
            {
                var stored = ReadStored();
                items.Clear();
                items.AddRange(stored);
                return true;
            }
            catch (IOException) { }
            catch (InvalidDataException) { }
            catch (UnauthorizedAccessException) { }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            return false;
        }

        internal string[] Paths { get { Reload(); return items.ToArray(); } }

        internal void SetLibraryPositions(IDictionary<string,int> positions)
        {
            if (positions == null || positions.Count == 0) return;
            var updates = new Dictionary<string,int>(positions, StringComparer.OrdinalIgnoreCase);
            using (NoteFiles.OpenSaveLock(path))
            {
                var stored = ReadStored();
                var merged = stored.Where(item => !updates.ContainsKey(item)).ToList();
                foreach (var pair in updates.Where(p => p.Value >= 0).OrderBy(p => p.Value))
                    merged.Insert(Math.Min(pair.Value, merged.Count), pair.Key);
                var next = merged.Take(Limit).ToArray();
                if (!stored.SequenceEqual(next, StringComparer.Ordinal))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    NoteFiles.WriteFile(path, Encoding.UTF8.GetBytes(NoteFiles.Json.Serialize(next)), File.Exists(path));
                }
                items.Clear();
                items.AddRange(next);
            }
        }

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
                if (!items.Contains(previous, StringComparer.OrdinalIgnoreCase)) return false;
                var renamed = items.Select(item => String.Equals(item, previous, StringComparison.OrdinalIgnoreCase) ? current : item)
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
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
                    if (!Reload() || !change()) return;
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    NoteFiles.WriteFile(path, Encoding.UTF8.GetBytes(NoteFiles.Json.Serialize(items)), File.Exists(path));
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
