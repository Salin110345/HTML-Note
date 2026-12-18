using System;
using System.Collections;
using System.IO;
using System.Linq;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static class DraftRecoverySmoke
{
    private static readonly IntPtr Owner = new IntPtr(84);
    private const string Photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    private static Data Call(string path, string method, params object[] args)
    {
        return (Data)NoteFiles.Dispatch(method, NoteFiles.Obj(args), path, Owner);
    }

    private static Data Note(params Data[] assets)
    {
        var note = (Data)NoteFiles.Create()["note"];
        var page = (Data)((IList)note["pages"])[0];
        var layer = (Data)((IList)page["layers"])[0];
        layer["objects"] = assets.Select((asset, i) =>
            NoteFiles.Obj("id", "draft" + i, "type", "rectangle", "attachment", asset)).ToArray();
        return note;
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception("Draft recovery: " + message);
    }

    private static void Close(string path)
    {
        NoteFiles.SettleDraftAssets(Owner, path);
        NoteFiles.EndAssetSession(path);
        NoteFiles.ReleaseDraftImages(Owner);
    }

    private static string Paste(string path, Data md)
    {
        return (string)Call(path, "pasteImage", "attachment", md, "dataUrl", Photo)["reference"];
    }

    private static void SaveText(string path, Data md, string body)
    {
        var data = Call(path, "readAttachment", "attachment", md);
        Call(path, "saveMarkdown", "attachment", md, "revision", data["revision"], "text", body);
    }

    private static void Discard(string root)
    {
        var pdf = Path.Combine(root, "外部原件.pdf");
        File.WriteAllText(pdf, "external");
        var bin = Path.Combine(root, "回收站", "未保存笔记");
        for (var n = 0; n < 2; ++n)
        {
            Call(null, "attachFile", "source", pdf, "copy", false);
            var copy = Call(null, "attachFile", "source", pdf, "copy", true);
            var image = Call(null, "pasteImage", "dataUrl", Photo);
            var md = Call(null, "newMarkdown", "noteName", "未命名");
            SaveText(null, md, "![图](" + Paste(null, md) + ")");
            Check(!String.IsNullOrEmpty((string)image["pendingData"]), "expected clipboard token");
            Close(null);
            Check(File.ReadAllText(pdf) == "external" && !File.Exists((string)copy["ref"]) &&
                !File.Exists((string)md["ref"]), "direct source retained, draft files archived");
            Check(Directory.GetFiles(Path.Combine(bin, "Pdf")).Length == 1 &&
                Directory.GetFiles(Path.Combine(bin, "Figure")).Length == 1 &&
                Directory.GetFiles(Path.Combine(bin, "Markdown")).Length == 1 &&
                Directory.GetFiles(Path.Combine(bin, "Markdown", "Figure")).Length == 1,
                "deduplicate draft files and Markdown dependencies");
        }
    }

    private static void FirstSave(string root)
    {
        var active = Path.Combine(root, "原样.pdf");
        File.WriteAllText(active, "included");
        var copy = Call(null, "attachFile", "source", active, "copy", true);
        var md = Call(null, "newMarkdown", "noteName", "部分导出");
        var image = Call(null, "pasteImage", "dataUrl", Photo);
        var note = Note(copy, md, image);
        var abandoned = Call(null, "newMarkdown", "noteName", "未选");
        SaveText(null, abandoned, "not included");
        Call(null, "saveAs", "directory", root, "filename", "部分导出", "note", note, "pageId", "page-1");
        Check(File.Exists((string)copy["ref"]) && File.Exists((string)abandoned["ref"]) &&
            Directory.GetFiles(Path.Combine(root, "部分导出-HTML", "Markdown"), "*.md").Length == 2,
            "partial export keeps the source and separate editable copies");
        Call(null, "saveAs", "directory", root, "filename", "首次保存", "note", note);
        Close(Path.Combine(root, "首次保存.html"));
        var companion = Path.Combine(root, "首次保存-HTML");
        var bin = Path.Combine(root, "回收站", "未保存笔记");
        Check(!File.Exists((string)abandoned["ref"]) && File.Exists(active) &&
            Directory.GetFiles(Path.Combine(companion, "Pdf")).Length == 1 &&
            Directory.GetFiles(Path.Combine(companion, "Figure")).Length == 1 &&
            Directory.GetFiles(Path.Combine(companion, "Markdown")).Length == 1 &&
            Directory.GetFiles(Path.Combine(bin, "Markdown")).Length == 2 &&
            Directory.GetFiles(Path.Combine(bin, "Pdf")).Length == 1,
            "whole save commits active attachments and archives abandoned drafts only");
    }

    private static void Markdown(string root)
    {
        var path = Path.Combine(root, "已保存.html");
        NoteFiles.SaveNew(path, Note());
        var md = Call(path, "newMarkdown");
        NoteFiles.Save(path, Note(md));
        var directory = Path.GetDirectoryName(NoteFiles.ResolveAttachment(path, md));
        var saved = Paste(path, md);
        var shared = Paste(path, md);
        var abandoned = Paste(path, md);
        var edited = Paste(path, md);
        File.WriteAllText(Path.Combine(directory, edited), "external edit");
        File.WriteAllText(Path.Combine(directory, "另一个.md"), "![共享](" + shared + ")");
        SaveText(path, md, "![保留](" + saved + ")");
        Close(path);
        Check(File.Exists(Path.Combine(directory, saved)) && File.Exists(Path.Combine(directory, shared)) &&
            File.ReadAllText(Path.Combine(directory, edited)) == "external edit" &&
            !File.Exists(Path.Combine(directory, abandoned)) &&
            Directory.GetFiles(Path.Combine(root, "已保存-HTML", "回收站", "Figure")).Length == 1,
            "only unreferenced unchanged session pictures may move");
    }

    private static void StagedMarkdown(string root)
    {
        var source = Path.Combine(root, "外部原件.md");
        File.WriteAllText(source, "原文");
        var copy = Call(null, "attachFile", "source", source, "copy", true);
        var picture = Paste(null, copy);
        SaveText(null, copy, "![保留](" + picture + ")");
        var temporary = Path.Combine(Path.GetDirectoryName((string)copy["ref"]), picture);
        var note = Note(copy);
        var path = Path.Combine(root, "首存.html");
        NoteFiles.SaveInitial(path, note);
        NoteFiles.CommitDraftAssets(Owner, note, path);
        Close(path);
        Check(!File.Exists(temporary) && File.ReadAllText(source) == "原文" &&
            File.Exists(Path.Combine(root, "首存-HTML", "Markdown", picture)),
            "only the temporary copy is removed after a successful first save");
    }

    private static void RenamedMarkdown(string root)
    {
        var path = Path.Combine(root, "改名前.html");
        NoteFiles.SaveNew(path, Note());
        var md = Call(path, "newMarkdown");
        var saved = NoteFiles.Save(path, Note(md));
        var abandoned = Paste(path, md);
        var renamed = NoteFiles.Rename(path, "改名后", (string)saved["revision"]);
        var next = (string)renamed["path"];
        NoteFiles.RebaseDraftPictures(Owner, path, next);
        Close(next);
        Check(!File.Exists(Path.Combine(root, "改名后-HTML", "Markdown", abandoned)) &&
            Directory.GetFiles(Path.Combine(root, "改名后-HTML", "回收站", "Figure")).Length == 1,
            "unreferenced paste follows a renamed note");
    }

    private static void BlockedClose(string root)
    {
        var external = Path.Combine(root, "直接装载.md");
        File.WriteAllText(external, "原件");
        var direct = Call(null, "attachFile", "source", external, "copy", false);
        var keep = Paste(null, direct);
        var orphan = Paste(null, direct);
        SaveText(null, direct, "原件 ![图](" + keep + ")");
        var page = Path.Combine(root, "子笔记.html");
        NoteFiles.SaveNew(page, Note());
        var copy = Call(null, "attachFile", "source", page, "copy", true);
        var locked = Call(null, "newMarkdown", "noteName", "文件占用验证");
        var lockDetected = false;
        using (File.Open((string)locked["ref"], FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        {
            try { Close(null); }
            catch (IOException) { lockDetected = true; }
        }
        Check(lockDetected && File.Exists((string)copy["ref"]) && File.Exists(Path.Combine(root, orphan)),
            "a locked draft file must block the batch before any earlier move");
        var previous = NoteFiles.HasOpenNote;
        var blocked = false;
        try
        {
            NoteFiles.HasOpenNote = path => path == (string)copy["ref"];
            try { Close(null); }
            catch (IOException) { blocked = true; }
        }
        finally { NoteFiles.HasOpenNote = previous; }
        NoteFiles.ReleaseDraftImages(Owner);
        Check(blocked && File.Exists((string)copy["ref"]) && File.Exists(Path.Combine(root, orphan)),
            "an open linked note blocks cleanup without losing its draft");
        Close(null);
        Check(File.Exists(page) && !File.Exists((string)copy["ref"]) &&
            File.ReadAllText(external).Contains(keep) && File.Exists(Path.Combine(root, keep)) &&
            !File.Exists(Path.Combine(root, orphan)), "retry protects direct files and independently saved pictures");
    }

    internal static void Run(string root)
    {
        root = Path.Combine(root, "草稿回收验证");
        Directory.CreateDirectory(root);
        var saved = Call(null, "getSavePaths");
        try
        {
            Call(null, "setSavePaths", "htmlDirectory", root);
            Discard(root);
            FirstSave(root);
            Markdown(root);
            StagedMarkdown(root);
            RenamedMarkdown(root);
            BlockedClose(root);
            Console.WriteLine("PASS draft recovery, deduplication, partial export, first save, Markdown pictures, shared files, rename and blocked close.");
        }
        finally { NoteFiles.Dispatch("setSavePaths", saved, null, Owner); }
    }
}
