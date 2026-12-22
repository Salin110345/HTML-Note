using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

internal static partial class NoteFiles
{
    private static readonly Regex ReservedWindowsName = new Regex(
        @"^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    internal static string NoteRenameName(string requestedName)
    {
        var name = (requestedName ?? "").Trim();
        if (name.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
            name = name.Substring(0, name.Length - ".html".Length);
        name = FileName(name);
        if (name.Length + CompanionSuffix.Length > 255)
            throw new InvalidOperationException("笔记名称过长，请缩短名称再试。");
        if (ReservedWindowsName.IsMatch(name.Split('.')[0].TrimEnd()))
            throw new InvalidOperationException("这是 Windows 保留的文件名，请换一个名称。");
        return name;
    }

    internal static Dictionary<string, object> Rename(string currentPath, string requestedName, string expectedRevision)
    {
        var oldPath = HtmlPath(currentPath);
        var directory = Path.GetDirectoryName(oldPath);
        var newPath = HtmlPath(Path.Combine(directory, NoteRenameName(requestedName) + Path.GetExtension(oldPath)));
        var comparison = StringComparer.OrdinalIgnoreCase.Compare(oldPath, newPath);
        var firstLock = comparison <= 0 ? oldPath : newPath;
        var secondLock = comparison <= 0 ? newPath : oldPath;
        using (OpenSaveLock(firstLock))
        using (comparison == 0 ? null : OpenSaveLock(secondLock))
        {
            var existing = Read(oldPath);
            if (existing == null) throw new InvalidOperationException("磁盘上的文件已不是笔记，无法改名。");
            if (expectedRevision != null && expectedRevision != Str(existing, "revision"))
                throw new IOException("磁盘上的笔记已被改动，请重新打开后再改名。");
            if (String.Equals(oldPath, newPath, StringComparison.Ordinal))
            {
                existing["rename"] = null;
                return existing;
            }

            CheckAssetFile(oldPath);
            if ((File.GetAttributes(oldPath) & FileAttributes.ReadOnly) != 0)
                throw new UnauthorizedAccessException("原笔记为只读文件，请修改文件权限后再改名。");

            var oldFolder = Path.GetFileNameWithoutExtension(oldPath) + CompanionSuffix;
            var newFolder = Path.GetFileNameWithoutExtension(newPath) + CompanionSuffix;
            var oldCompanion = Path.Combine(directory, oldFolder);
            var newCompanion = Path.Combine(directory, newFolder);
            var sourceAttributes = RenamePathAttributes(oldCompanion);
            var moveCompanion = sourceAttributes.HasValue && (sourceAttributes.Value & FileAttributes.Directory) != 0;
            if (moveCompanion && (sourceAttributes.Value & FileAttributes.ReparsePoint) != 0)
                throw new IOException("配套目录必须是普通文件夹，才能与笔记一起改名。");
            if (moveCompanion) CheckOpenNotes(oldCompanion);
            var caseOnly = comparison == 0;
            if (!caseOnly && RenamePathAttributes(newPath).HasValue)
                throw new IOException("目标位置已有同名文件或目录，请换一个笔记名称。");
            if ((!caseOnly || !moveCompanion) && RenamePathAttributes(newCompanion).HasValue)
                throw new IOException("目标配套目录已存在，请换一个笔记名称。");

            var oldPrefix = oldFolder + "/";
            var newPrefix = newFolder + "/";
            var note = (Dictionary<string, object>)Get(existing, "note");
            RebaseRenamedAssets(note, oldPath, newPath, moveCompanion);
            var project = Str(existing, "projectRoot");
            var html = Encode(newPath, note, project);
            var result = Wrap(newPath, note, project, Hash(html));
            result["rename"] = Obj("oldPath", oldPath, "newPath", newPath,
                "oldCompanion", oldCompanion, "newCompanion", newCompanion,
                "oldPrefix", oldPrefix, "newPrefix", newPrefix, "movedCompanion", moveCompanion);

            RenameWithAssets(oldPath, newPath, () =>
                MoveRenamedNote(oldPath, newPath, oldCompanion, newCompanion, caseOnly, moveCompanion, html, Str(existing, "revision"), true));
            return result;
        }
    }

    private static FileAttributes? RenamePathAttributes(string path)
    {
        try { return File.GetAttributes(path); }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }
    }

    private static void RebaseRenamedAssets(Dictionary<string, object> note, string oldPath, string newPath, bool movedCompanion)
    {
        var oldCompanion = CompanionPath(oldPath);
        var newCompanion = CompanionPath(newPath);
        var oldPrefix = Path.GetFileName(oldCompanion) + "/";
        var newPrefix = Path.GetFileName(newCompanion) + "/";
        foreach (var item in AssetObjects(note))
        {
            var component = Child(item, "reference");
            var componentSource = Str(component, "source");
            if (FileComparer.Equals(oldPath, componentSource)) component["source"] = newPath;
            else if (movedCompanion && !String.IsNullOrEmpty(componentSource) && Path.IsPathRooted(componentSource))
                component["source"] = RebaseAbsoluteReference(componentSource, oldCompanion, newCompanion);
            var attachment = Child(item, "attachment");
            var reference = Str(attachment, "ref");
            if (String.IsNullOrEmpty(reference)) continue;
            if (Path.IsPathRooted(reference))
            {
                if (FileComparer.Equals(oldPath, reference) && Str(attachment, "kind") == "html")
                {
                    attachment["ref"] = newPath;
                    attachment["name"] = Path.GetFileName(newPath);
                }
                else if (movedCompanion) attachment["ref"] = RebaseAbsoluteReference(reference, oldCompanion, newCompanion);
            }
            else if (IsManagedAsset(attachment))
                attachment["ref"] = RebaseRelativeReference(reference, oldPrefix, newPrefix, AssetType(Str(attachment, "kind")));
        }

        var requests = Get(note, "imageArchiveRequests") as IList;
        if (requests == null) return;
        for (var index = 0; index < requests.Count; index++)
            if (requests[index] is string)
                requests[index] = RebaseRelativeReference((string)requests[index], oldPrefix, newPrefix, Figures);
    }

    private static string RebaseRelativeReference(string reference, string oldPrefix, string newPrefix, string folder)
    {
        return reference.StartsWith(oldPrefix + folder + "/", StringComparison.OrdinalIgnoreCase)
            ? newPrefix + reference.Substring(oldPrefix.Length)
            : reference;
    }

    private static string RebaseAbsoluteReference(string reference, string oldCompanion, string newCompanion)
    {
        string fullPath;
        try { fullPath = Path.GetFullPath(reference); }
        catch (ArgumentException) { return reference; }
        catch (NotSupportedException) { return reference; }
        catch (PathTooLongException) { return reference; }
        var prefix = oldCompanion + Path.DirectorySeparatorChar;
        return fullPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
            ? Path.Combine(newCompanion, fullPath.Substring(prefix.Length))
            : reference;
    }

    private static void MoveRenamedNote(string oldPath, string newPath, string oldCompanion, string newCompanion,
        bool caseOnly, bool moveCompanion, string html, string previousRevision, bool renameHistory = false)
    {
        var staging = Path.Combine(Path.GetDirectoryName(oldPath), ".笔记改名-" + Guid.NewGuid().ToString("N"));
        var prepared = staging + ".tmp";
        var original = staging + ".bak";
        var historyBackup = staging + ".history";
        var historyUpdated = false;
        var companion = oldCompanion;
        var oldStaged = false;
        var newInstalled = false;
        try
        {
            WriteFile(prepared, Utf8.GetBytes(html), false);
            File.Move(oldPath, original);
            oldStaged = true;
            if (Str(Read(original), "revision") != previousRevision)
                throw new IOException("磁盘上的笔记在改名时发生了变化，请重新打开后再试。");
            if (moveCompanion)
            {
                // Windows treats names that differ only in case as the same path.
                if (caseOnly)
                {
                    Directory.Move(oldCompanion, staging);
                    companion = staging;
                }
                Directory.Move(companion, newCompanion);
                companion = newCompanion;
            }
            File.Move(prepared, newPath);
            newInstalled = true;
            if (renameHistory && moveCompanion)
                historyUpdated = RenameVersion(oldPath,newPath,previousRevision,Hash(html),historyBackup);
            File.Delete(original);
            if (historyUpdated) TryDelete(historyBackup);
        }
        catch (Exception error)
        {
            var rollbackFailures = new List<Exception>();
            if (historyUpdated)
                TryRenameRollback(() => File.Replace(historyBackup, VersionStore(newPath), null, true), rollbackFailures);
            if (newInstalled) TryRenameRollback(() => File.Move(newPath, prepared), rollbackFailures);
            if (!String.Equals(companion, oldCompanion, StringComparison.Ordinal))
                TryRenameRollback(() =>
                {
                    if (caseOnly && String.Equals(companion, newCompanion, StringComparison.Ordinal))
                    {
                        Directory.Move(companion, staging);
                        companion = staging;
                    }
                    Directory.Move(companion, oldCompanion);
                }, rollbackFailures);
            if (oldStaged) TryRenameRollback(() => File.Move(original, oldPath), rollbackFailures);
            if (rollbackFailures.Count > 0)
            {
                var items = new[] { oldPath, newPath, original, prepared, oldCompanion, newCompanion, staging, historyBackup }
                    .Where(path => File.Exists(path) || Directory.Exists(path));
                throw new IOException("改名失败，回滚未能完成。现存文件或目录如下，请保留它们。"
                    + Environment.NewLine + String.Join(Environment.NewLine, items),
                    new AggregateException(new[] { error }.Concat(rollbackFailures)));
            }
            TryDelete(prepared);
            throw;
        }
    }

    private static void TryRenameRollback(Action restore, List<Exception> failures)
    {
        try { restore(); }
        catch (Exception error) { failures.Add(error); }
    }
}
