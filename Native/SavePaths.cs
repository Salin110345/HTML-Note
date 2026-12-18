using System;
using System.Collections.Generic;
using System.IO;

internal static partial class NoteFiles
{
    internal static string ProgramDirectory
    {
        get { return Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory); }
    }

    internal static string FilesDirectory
    {
        get
        {
            var configured = Environment.GetEnvironmentVariable("HTML_NOTES_FILES");
            return Path.GetFullPath(String.IsNullOrWhiteSpace(configured) ? Path.Combine(ProgramDirectory, "Files") : configured);
        }
    }

    internal static string InitialSaveDirectory { get { return Str(LoadSavePaths(), "htmlDirectory"); } }

    private static string SavePathsFile { get { return Path.Combine(HtmlNotes.Ui.ProfileRoot, "save-paths.json"); } }

    private static Dictionary<string, object> DefaultSavePaths()
    {
        return Obj("filesDirectory", FilesDirectory, "htmlDirectory", FilesDirectory, "exportDirectory", FilesDirectory,
            "recycleDirectory", Path.Combine(FilesDirectory, "回收"), "markdownDirectory", FilesDirectory,
            "exportMode", "fixed", "markdownMode", "note");
    }

    private static readonly string[] SavePathFields = { "htmlDirectory", "exportDirectory", "recycleDirectory", "markdownDirectory" };

    private static string AbsoluteSavePath(string value)
    {
        var path = value.Trim();
        return Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(ProgramDirectory, path));
    }

    private static Dictionary<string, object> NormalizeSavePaths(Dictionary<string, object> saved)
    {
        var options = DefaultSavePaths();
        foreach (var field in SavePathFields)
        {
            var value = Str(saved, field);
            if (!String.IsNullOrWhiteSpace(value)) options[field] = AbsoluteSavePath(value);
        }
        if (Str(saved, "exportMode") == "source") options["exportMode"] = "source";
        if (Str(saved, "markdownMode") == "fixed") options["markdownMode"] = "fixed";
        return options;
    }

    private static Dictionary<string, object> LoadSavePaths()
    {
        try
        {
            return NormalizeSavePaths(Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(SavePathsFile, Utf8)));
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
        return DefaultSavePaths();
    }

    private static Dictionary<string, object> SavePathOptions(Dictionary<string, object> settings)
    {
        var options = NormalizeSavePaths(settings);
        var saved = new Dictionary<string, object>(options);
        saved.Remove("filesDirectory");
        var root = ProgramDirectory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (var field in SavePathFields)
        {
            var path = Str(saved, field);
            if (path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) saved[field] = path.Substring(root.Length);
            else if (String.Equals(path.TrimEnd(Path.DirectorySeparatorChar), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
                saved[field] = ".";
        }
        var file = SavePathsFile;
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        using (OpenSaveLock(file)) WriteFile(file, Utf8.GetBytes(Json.Serialize(saved)), File.Exists(file));
        return options;
    }

    private static string ExportDirectory(string currentPath)
    {
        var paths = LoadSavePaths();
        if (currentPath == null) return Str(paths, "htmlDirectory");
        return Str(paths, "exportMode") == "source" ? Path.GetDirectoryName(currentPath) : Str(paths, "exportDirectory");
    }

    private static string RecycleDirectory()
    {
        var fixture = Environment.GetEnvironmentVariable("HTML_NOTES_DOWNLOADS");
        return Directory.CreateDirectory(String.IsNullOrWhiteSpace(fixture) ? Str(LoadSavePaths(), "recycleDirectory") : fixture).FullName;
    }
}
