using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static class ManagedFilesSmoke
{
    private static Data Call(string path, string method, params object[] args)
    {
        return (Data)NoteFiles.Dispatch(method, NoteFiles.Obj(args), path, new IntPtr(47));
    }

    private static Data Note(params Data[] attachments)
    {
        var note = (Data)NoteFiles.Create()["note"];
        var page = (Data)((IList)note["pages"])[0];
        var layer = (Data)((IList)page["layers"])[0];
        var objects = attachments.Select((a, i) => NoteFiles.Obj("id", "o" + i, "attachment", a)).ToArray();
        layer["objects"] = new[] { NoteFiles.Obj("id", "container", "container", NoteFiles.Obj("layers", new[] {
            NoteFiles.Obj("id", "inside", "objects", objects) })) };
        return note;
    }

    private static Data Attachment(Data note, int index)
    {
        var page = (Data)((IList)note["pages"])[0];
        var layer = (Data)((IList)page["layers"])[0];
        var item = (Data)((IList)layer["objects"])[0];
        var container = (Data)item["container"];
        var nested = (Data)((IList)container["layers"])[0];
        return (Data)((Data)((IList)nested["objects"])[index])["attachment"];
    }

    private static string Resolve(string path, Data asset) { return NoteFiles.ResolveAttachment(path, asset); }

    private static void Expect(bool ok, string title)
    {
        if (!ok) throw new Exception("Managed attachment smoke failed: " + title);
    }

    private static void ExpectedFailure(Action work, string title)
    {
        try { work(); }
        catch (Exception error)
        {
            if (error is InvalidOperationException || error is IOException || error is InvalidDataException) return;
            throw;
        }
        throw new Exception("Expected file operation to be refused: " + title);
    }

    private static Data FirstPage(Data note)
    {
        return (Data)((IList)note["pages"])[0];
    }

    private static void CheckTimelineFiles(string root)
    {
        Directory.CreateDirectory(root);
        var path = Path.Combine(root, "原件.html");
        var outer = NoteFiles.Obj("type","timelineView","id","v1","timelineId","t1");
        var nested = NoteFiles.Obj("type","timelineView","id","v2","timelineId","t2");
        var inner = NoteFiles.Obj("id","i","hidden",true,"locked",true,"name","子图层","objects",new[] {
            NoteFiles.Obj("id","a","type","text","text","隐藏文字"),nested });
        var box = NoteFiles.Obj("type","rectangle","id","host","container",NoteFiles.Obj("expanded",false,"layers",new[] { inner }));
        var line = NoteFiles.Obj("type","arrow","id","arrow","end",NoteFiles.Obj("objectId","b","x",1,"y",2));
        var roots = new[] {
            NoteFiles.Obj("id","A","name","入口","objects",new[] { outer,box,line }),
            NoteFiles.Obj("id","B","name","函数","hidden",true,"objects",new[] { NoteFiles.Obj("id","b","type","text") }),
            NoteFiles.Obj("id","C","name","其他","objects",new Data[0]) };
        var axes = new[] {
            NoteFiles.Obj("id","t1","name","需要两层","layerId","C","nodes",new[] {
                NoteFiles.Obj("links",new[] { "a","b" }) }),
            NoteFiles.Obj("id","t2","name","容器","layerId","A","initial",NoteFiles.Obj("layers",NoteFiles.Obj("i",NoteFiles.Obj("visible",true))),
                "nodes",new[] { NoteFiles.Obj("objects",NoteFiles.Obj("a",NoteFiles.Obj("visible",false))) }),
            NoteFiles.Obj("id","t3","name","仅图层","layerId","A","nodes",new[] {
                NoteFiles.Obj("layers",NoteFiles.Obj("B",NoteFiles.Obj("visible",false))) }),
            NoteFiles.Obj("id","t4","name","空轴","layerId","C","nodes",new Data[0]) };
        var note = Note();
        var page = FirstPage(note);
        page["activeLayerId"] = "C";
        page["layers"] = roots;
        page["timelines"] = axes;
        var disk = NoteFiles.SaveNew(path, note);
        var before = File.ReadAllText(path);
        var export = Call(path, "saveAs", "directory", root, "filename", "入口", "note", note,
            "pageId","page-1","layerIds",new[] { "A" },
            "resolvedEndpoints", NoteFiles.Obj("arrow",NoteFiles.Obj("end",NoteFiles.Obj("x",7,"y",9))));
        var one = FirstPage((Data)NoteFiles.Read((string)export["exportedPath"])["note"]);
        var oneJson = NoteFiles.Json.Serialize(one);
        var exportedLine = ((IList)((Data)((IList)one["layers"])[0])["objects"]).Cast<Data>().Single(o => (string)o["id"] == "arrow");
        Expect((string)one["activeLayerId"] == "A" && ((IList)one["timelines"]).Count == 1 &&
            oneJson.Contains("v2") && !oneJson.Contains("v1") && !oneJson.Contains("objectId") &&
            (int)((Data)exportedLine["end"])["x"] == 7 && NoteFiles.Json.Serialize(export["skippedTimelines"]).Contains("函数"),
            "nested hidden targets, dropped controls, warning and detached endpoints");
        var both = Call(path, "saveAs", "directory",root,"filename","两层","note",note,
            "pageId","page-1","layerIds",new[] { "B","A" });
        var two = FirstPage((Data)NoteFiles.Read((string)both["exportedPath"])["note"]);
        var kept = ((IList)two["timelines"]).Cast<Data>().ToList();
        Expect(kept.Count == 3 && (string)kept[0]["layerId"] != "C" && NoteFiles.Json.Serialize(two).Contains("v1"),
            "complete dependencies and reassigned owner");
        ExpectedFailure(() => Call(path,"saveAs","directory",root,"filename","无效","note",note,
            "pageId","page-1","layerIds",new[] { "missing" }),"unknown export layer");
        var full = Call(path,"saveAs","directory",root,"filename","完整","note",note);
        Expect(((IList)FirstPage((Data)full["note"])["timelines"]).Count == 4, "whole export");
        var target = (string)full["path"];
        foreach (bool part in new[] { false,true })
        {
            var load = Call(target, "attachFile","source",path,"copy",true,"reference",part,"note",part ? note : null);
            var attached = NoteFiles.Json.Serialize(NoteFiles.Read(Resolve(target,load))["note"]);
            Expect(!attached.Contains("timelineView") && !attached.Contains("timelines") && attached.Contains("隐藏文字"),
                "scoped / full attachment strips only timelines");
        }
        ExpectedFailure(() => NoteFiles.UpdateReferencedText(path,NoteFiles.Obj("revision",disk["revision"],"changes",
            new[] { NoteFiles.Obj("type","timelineView","id","v1","content",NoteFiles.Obj("text","overwrite")) })),
            "timeline reference write");
        Expect(File.ReadAllText(path) == before && (string)axes[0]["layerId"] == "C","source intact");
        var recycled = NoteFiles.RecycleLayer(path, NoteFiles.Obj("note",note,"pageId","page-1","layerId","B"),
            (string)disk["revision"],root);
        Expect(((IList)FirstPage((Data)NoteFiles.Read(path)["note"])["timelines"]).Count == 4 &&
            ((IList)FirstPage((Data)NoteFiles.Read((string)recycled["exportedPath"])["note"])["timelines"]).Count == 1,
            "recycle filters export without pruning original timelines");
        Console.WriteLine("PASS timeline dependencies, copied HTML, retained associations, scoped exports and recycle.");
    }

    private static string[] Bin(string path, string type)
    {
        var folder = Path.Combine(Path.GetDirectoryName(path), Path.GetFileNameWithoutExtension(path) + "-HTML", "回收站", type);
        return Directory.Exists(folder) ? Directory.GetFiles(folder, "回收站*") : new string[0];
    }

    private static void DiscardTest(string root)
    {
        Directory.CreateDirectory(root);
        var path = Path.Combine(root, "回放.html");
        var src = Path.Combine(root, "外部.pdf");
        var other = Path.Combine(root, "第三方.pdf");
        File.WriteAllText(src, "version 1");
        File.WriteAllText(other, "version 2");
        NoteFiles.SaveNew(path, Note());
        var empty = new Data[0];
        var saved = Call(path,"attachFile","source",src,"copy",true);
        var original = Resolve(path,saved);
        NoteFiles.Save(path,Note(saved));
        var html = File.ReadAllText(path);
        var fresh = Call(path,"attachFile","source",other,"copy",true);
        var pending = Resolve(path,fresh);
        Call(path,"syncAssets","before",new[] {saved},"after",new[] {fresh});
        Expect(!File.Exists(original),"original should be in bin before close");
        NoteFiles.FinishAssetSession(path);
        Expect(File.ReadAllText(path)==html && File.ReadAllText(original)=="version 1" && !File.Exists(pending)
            && Bin(path,"Pdf").Length==1 && File.ReadAllText(Bin(path,"Pdf").Single())=="version 2",
            "discard an unsaved replacement, restore the saved bytes");
        var keep = Bin(path,"Pdf").Single();
        for(int i=0;i<3;i++)
        {
            var a = Call(path,"attachFile","source",other,"copy",true,"reference",i==1);
            var b = Resolve(path,a);
            if (i==1) NoteFiles.OpenWithRecovery(path); // orphaned creation journal, no deletion
            else NoteFiles.FinishAssetSession(path);
            Expect(!File.Exists(b) && Bin(path,"Pdf").Single()==keep,"duplicate discard in the same bin");
        }
        var another = Path.Combine(root,"另一本.html");
        NoteFiles.SaveNew(another,Note());
        Call(another,"attachFile","source",other,"copy",true);
        NoteFiles.FinishAssetSession(another);
        Expect(Bin(another,"Pdf").Length==1&&Bin(another,"Pdf")[0]!=keep,"bin isolation");

        var a1 = Call(path,"attachFile","source",src,"copy",true);
        var a2 = Call(path,"attachFile","source",src,"copy",true);
        string f1=Resolve(path,a1), f2=Resolve(path,a2);
        var both=new[]{a1,a2};
        NoteFiles.Save(path,Note(saved,a1,a2));
        Call(path,"syncAssets","before",both,"after",empty);
        Expect(!File.Exists(f1)&&!File.Exists(f2)&&Bin(path,"Pdf").Length==2,"duplicate bin entries merged");
        Call(path,"syncAssets","before",empty,"after",new[]{a2});
        Expect(File.Exists(f2)&&!File.Exists(f1)&&Bin(path,"Pdf").Length==2,"shared bin first undo is independent");
        Call(path,"syncAssets","before",new[]{a2},"after",both);
        Expect(File.Exists(f1)&&File.Exists(f2)&&Bin(path,"Pdf").Single()==keep,"last restore can move shared item");
        Call(path,"syncAssets","before",both,"after",empty);
        NoteFiles.FinishAssetSession(path);
        Expect(File.ReadAllText(f1)=="version 1"&&File.ReadAllText(f2)=="version 1"&&Bin(path,"Pdf").Single()==keep,
            "discard after shared redo");
        var a3 = Call(path,"attachFile","source",other,"copy",true);
        var f3=Resolve(path,a3);
        Call(path,"syncAssets","before",new[]{a3},"after",empty);
        Call(path,"syncAssets","before",empty,"after",new[]{a3});
        Expect(File.Exists(f3)&&File.Exists(keep),"pre-existing bin entry preserved on undo");
        NoteFiles.FinishAssetSession(path);
        Expect(!File.Exists(f3)&&File.Exists(keep),"repeated restore of historical bin entry");
        var next = Call(path,"attachFile","source",other,"copy",true);
        var loose = Resolve(path,next);
        var part = Call(path,"saveAs","directory",root,"filename","局部","pageId","page-1","note",Note(saved,next));
        Expect(File.Exists((string)part["exportedPath"])&&File.Exists(loose),"partial save does not end a session");
        var whole = Call(path,"saveAs","directory",root,"filename","整份","note",Note(saved,next));
        Expect(!File.Exists(loose)&&File.Exists(Resolve((string)whole["path"],Attachment((Data)whole["note"],1))),
            "whole save as retains new copy and cleans old one");

        // A collision is the only reason for discard to modify the saved document.
        var extra = "<!-- 保留 HTML 外层 -->";
        File.AppendAllText(path,extra);
        Call(path,"syncAssets","before",new[]{saved},"after",empty);
        File.WriteAllText(original,"new owner");
        var result = NoteFiles.OpenWithRecovery(path,false);
        var notices = Call(path,"takeAssetNotices");
        var repaired = Resolve(path,Attachment((Data)result["note"],0));
        Expect(repaired!=original && File.ReadAllText(original)=="new owner" && File.ReadAllText(repaired)=="version 1"
            && ((IList)notices["notices"]).Count==1 && File.ReadAllText(path).EndsWith(extra),
            "discard collision updates only saved attachment reference, preserves foreign file and reports");
        Expect(File.ReadAllText(src)=="version 1" && File.ReadAllText(other)=="version 2","sources unchanged");
        var locked=Call(path,"attachFile","source",other,"copy",true);
        var lockedFile=Resolve(path,locked);
        using(File.Open(lockedFile,FileMode.Open,FileAccess.ReadWrite,FileShare.None))
            ExpectedFailure(()=>NoteFiles.FinishAssetSession(path),"locked discard");
        Expect(File.Exists(lockedFile),"locked copy kept for retry");
        NoteFiles.FinishAssetSession(path);
        Expect(!File.Exists(lockedFile)&&File.Exists(keep),"retry succeeds");
        Console.WriteLine("PASS last-save discard, duplicate undo/redo, same-note and separate bins, recovery retry, Save As and automatic path repair.");
    }

    private static void PackageTest(string root)
    {
        Directory.CreateDirectory(root);
        var path=Path.Combine(root,"归档.html");
        NoteFiles.SaveNew(path,Note());
        var source=Path.Combine(root,"流程.html");
        NoteFiles.SaveNew(source,Note());
        var pic=Path.Combine(root,"外部.png");
        File.WriteAllText(pic,"first");
        var image=Call(source,"attachFile","source",pic);
        NoteFiles.Save(source,Note(image));
        NoteFiles.FinishAssetSession(source);
        for(int i=0;i<3;i++)
        {
            if(i==2)File.WriteAllText(Resolve(source,image),"changed");
            var loaded=Call(path,"attachFile","source",source,"copy",true);
            var live=Resolve(path,loaded);
            NoteFiles.FinishAssetSession(path);
            Expect(!File.Exists(live)&&Bin(path,"Html").Length==(i==2?2:1),"HTML duplicates include companions");
        }
        var values=Bin(path,"Html").Select(f=>File.ReadAllText(Resolve(f,Attachment((Data)NoteFiles.Read(f)["note"],0)))).ToArray();
        Expect(values.Contains("first")&&values.Contains("changed"),"nested HTML still opens");
        var md=Path.Combine(root,"文稿.md");
        var pics=Directory.CreateDirectory(Path.Combine(root,"Figure")).FullName;
        var png=Path.Combine(pics,"MD1.png");
        File.WriteAllText(md,"![图](Figure/MD1.png)");
        File.WriteAllText(png,"first");
        for(int i=0;i<3;i++)
        {
            if(i==2) File.WriteAllText(png,"other");
            var loaded=Call(path,"attachFile","source",md,"copy",true);
            var live=Resolve(path,loaded);
            NoteFiles.FinishAssetSession(path);
            Expect(!File.Exists(live)&&Bin(path,"Markdown").Length==(i==2?2:1),"Markdown duplicates include linked pictures");
        }
        Expect(File.ReadAllText(png)=="other"&&File.ReadAllText(md)=="![图](Figure/MD1.png)","external Markdown untouched");
        var mds=Bin(path,"Markdown").Select(f=>File.ReadAllText(Path.Combine(Path.GetDirectoryName(f),
            Uri.UnescapeDataString(File.ReadAllText(f).Split('(')[1].TrimEnd(')'))))).ToArray();
        Expect(mds.Contains("first")&&mds.Contains("other"),"bin Markdown pictures can be resolved");
        var direct=Call(path,"attachFile","source",md,"copy",false);
        var local=Call(path,"newMarkdown","filename","研究记录.md");
        var savedPath=Resolve(path,local);
        NoteFiles.Save(path,Note(local,direct));
        File.WriteAllText(savedPath,"独立保存");
        Call(path,"syncAssets","before",new[]{local},"after",new Data[0]);
        var replacement=Call(path,"newMarkdown","filename","研究记录.md");
        File.WriteAllText(Resolve(path,replacement),"新建未保存");
        NoteFiles.FinishAssetSession(path);
        Expect(File.ReadAllText(savedPath)=="独立保存"&&File.Exists(md)&&Bin(path,"Markdown").Any(f=>File.ReadAllText(f)=="新建未保存"),
            "free unsaved name before restoring a saved, independently edited Markdown");
        Console.WriteLine("PASS whole HTML/Markdown bundle comparison, sidecars, source protection and circular name reuse.");
    }

    internal static void Run(string root)
    {
        Environment.SetEnvironmentVariable("HTML_NOTES_FILES", root);
        CheckTimelineFiles(Path.Combine(root, "时间轴文件验证"));
        DiscardTest(Path.Combine(root, "放弃修改验证"));
        PackageTest(Path.Combine(root, "附件包验证"));
        var path = Path.Combine(root, "N.html");
        var pdf = Path.Combine(root, "a.pdf");
        var picture = Path.Combine(root, "a.png");
        var source = Path.Combine(root, "S.html");
        File.WriteAllText(pdf, "pdf original");
        File.WriteAllText(picture, "png original");
        NoteFiles.SaveNew(path, Note());
        NoteFiles.SaveNew(source, Note());

        var direct = Call(path, "attachFile", "source", picture, "copy", false);
        var copy = Call(path, "attachFile", "source", pdf, "copy", true);
        var reference = Call(path, "attachFile", "source", pdf, "reference", true, "copy", true);
        var markdown = Call(path, "newMarkdown");
        var image = Call(path, "attachFile", "source", picture);
        File.WriteAllText(Resolve(path, markdown), "# 独立文档\n![MD1](Figure/MD1.png)");
        var figures = Path.Combine(root, "N-HTML", "Markdown", "Figure");
        Directory.CreateDirectory(figures);
        File.WriteAllText(Path.Combine(figures, "MD1.png"), "markdown picture");
        Expect(Resolve(path, direct) == picture && (string)direct["mode"] == "direct", "direct image");
        Expect((string)copy["ref"] == "N-HTML/Pdf/装载1.pdf" && (string)reference["ref"] == "N-HTML/Pdf/引用1.pdf" &&
            (string)image["ref"] == "N-HTML/Figure/装载1.png" && (string)markdown["ref"] == "N-HTML/Markdown/装载1.md",
            "typed paths and per-role numbering");
        var disk = NoteFiles.Save(path, Note(copy, copy, reference, image, direct, markdown));
        var original = Resolve(path, copy);
        var empty = new Data[0];
        var markdownFile = Resolve(path, markdown);
        var imageFile = Resolve(path, image);
        using (File.Open(imageFile, FileMode.Open, FileAccess.Read, FileShare.None))
            ExpectedFailure(() => Call(path, "syncAssets", "before", new[] { markdown, image }, "after", empty),
                "batch rollback on a locked file");
        Expect(File.Exists(markdownFile) && File.Exists(imageFile), "all files restored after failed batch");
        var independentMarkdown = Call(path, "attachFile", "source", markdownFile, "copy", true, "reference", true);
        Expect(File.Exists(Path.Combine(figures, "MD2.png")) && File.ReadAllText(Resolve(path, independentMarkdown)).Contains("Figure/MD2.png")
            && File.ReadAllText(markdownFile).Contains("Figure/MD1.png"), "same-folder Markdown copy owns its embedded pictures");
        var folder = Path.Combine(root, "N-HTML", "回收站", "Pdf");
        Directory.CreateDirectory(folder);
        var occupied = Path.Combine(folder, "回收站1.pdf");
        File.WriteAllText(occupied, "keep bin");
        var bin = Path.Combine(folder, "回收站2.pdf");
        var one = new[] { copy };
        Call(path, "syncAssets", "before", new[] { copy, copy }, "after", one);
        Expect(File.Exists(original), "shared ownership");
        Call(path, "syncAssets", "before", new[] { direct }, "after", empty);
        Expect(File.ReadAllText(picture) == "png original", "direct source protected");
        var shared = Call(path, "attachFile", "source", original, "copy", false);
        Call(path, "syncAssets", "before", new[] { copy, shared }, "after", new[] { shared });
        Expect(File.Exists(original), "in-use direct reference protected");
        var deleted = Call(path, "syncAssets", "before", one, "after", empty);
        Expect(!File.Exists(original) && File.ReadAllText(bin) == "pdf original" &&
            File.ReadAllText(occupied) == "keep bin" && ((IList)deleted["notices"]).Count == 1, "bin collision");
        File.WriteAllText(original, "keep live");
        var cutTarget = Path.Combine(root, "剪切批注目标.html");
        NoteFiles.SaveNew(cutTarget, Note());
        var pasted = Call(cutTarget, "copyAssets", "source", path, "note", Note(copy));
        var pastedFile = Resolve(cutTarget, Attachment((Data)pasted["note"], 0));
        Expect(File.ReadAllText(pastedFile) == "pdf original" && File.ReadAllText(original) == "keep live" &&
            File.ReadAllText(bin) == "pdf original", "cut attachment uses original bytes without restoring the source");
        File.WriteAllText(bin, "changed outside the app");
        ExpectedFailure(() => Call(cutTarget, "copyAssets", "source", path, "note", Note(copy)), "replaced cut file");
        File.WriteAllText(bin, "pdf original");
        Console.WriteLine("PASS cross-note paste of a cut attachment with occupied original name and replaced-bin guard.");
        var undo = Call(path, "syncAssets", "before", empty, "after", one);
        var changed = (Data)((IList)undo["changes"])[0];
        Expect((string)changed["oldRef"] == "N-HTML/Pdf/装载1.pdf" &&
            (string)changed["newRef"] == "N-HTML/Pdf/装载2.pdf" && ((IList)undo["notices"]).Count == 1,
            "restore collision, notice and ref");
        var restored = Resolve(path, copy);
        Expect(File.ReadAllText(original) == "keep live" && File.ReadAllText(restored) == "pdf original", "never overwrite");
        File.WriteAllText(bin, "keep redo");
        var redo = Call(path, "syncAssets", "before", one, "after", empty);
        Expect(File.ReadAllText(bin) == "keep redo" && ((IList)redo["notices"]).Count == 1, "redo collision");
        Call(path, "syncAssets", "before", empty, "after", one);
        disk = NoteFiles.Save(path, Note(copy, reference, image, direct, markdown), (string)disk["revision"]);
        Call(path, "syncAssets", "before", one, "after", empty);
        NoteFiles.OpenWithRecovery(path);
        Expect(File.Exists(restored), "abandoned unsaved deletion recovered");
        Call(path, "syncAssets", "before", one, "after", empty);
        var renamed = NoteFiles.Rename(path, "R", (string)disk["revision"]);
        path = (string)renamed["path"];
        NoteFiles.EndAssetSession(path);
        var reopened = (Data)NoteFiles.Read(path)["note"];
        copy = Attachment(reopened, 0);
        Expect(Resolve(path, copy) == Path.Combine(root, "R-HTML", "Pdf", "装载2.pdf"), "discard after rename");
        var exported = Call(path, "saveAs", "note", reopened, "directory", root, "filename", "E.html");
        var exportedNote = (Data)exported["note"];
        Expect(File.ReadAllText(Resolve((string)exported["path"], Attachment(exportedNote, 0))) == "pdf original" &&
            Resolve((string)exported["path"], Attachment(exportedNote, 3)) == picture &&
            File.Exists(Path.Combine(root, "E-HTML", "Markdown", "Figure", "MD1.png")), "nested managed Save As");
        var sourceImage = Call(source, "attachFile", "source", picture);
        NoteFiles.Save(source, Note(sourceImage));
        File.WriteAllText(Path.Combine(root, "S-HTML", "extra.txt"), "copy companion");
        var whole = Call(path, "attachFile", "source", source, "copy", true, "reference", true);
        var nestedPath = Resolve(path, whole);
        var copiedImage = Attachment((Data)NoteFiles.Read(nestedPath)["note"], 0);
        Expect(File.ReadAllText(Resolve(nestedPath, copiedImage)) == "png original" &&
            File.Exists(Path.Combine(root, "R-HTML", "Html", "引用1-HTML", "extra.txt")), "copy entire companion");
        try
        {
            NoteFiles.HasOpenNote = p => String.Equals(p, nestedPath, StringComparison.OrdinalIgnoreCase);
            ExpectedFailure(() => Call(path, "syncAssets", "before", new[] { whole }, "after", empty), "open managed HTML");
            NoteFiles.HasOpenNote = p => String.Equals(p, Path.Combine(root, "R-HTML", "Html", "引用1-HTML"),
                StringComparison.OrdinalIgnoreCase);
            ExpectedFailure(() => Call(path, "syncAssets", "before", new[] { whole }, "after", empty), "open descendant of managed HTML");
            NoteFiles.HasOpenNote = p => String.Equals(p, Path.Combine(root, "R-HTML"), StringComparison.OrdinalIgnoreCase);
            ExpectedFailure(() => NoteFiles.Rename(path, "closed", (string)renamed["revision"]), "rename parent with open child");
            Expect(File.Exists(path) && File.Exists(nestedPath) && !File.Exists(Path.Combine(root, "closed.html")), "blocked moves preserved originals");
        }
        finally { NoteFiles.HasOpenNote = null; }
        Call(path, "syncAssets", "before", new[] { whole }, "after", empty);
        var removedHtml = Path.Combine(root, "R-HTML", "回收站", "Html", "回收站1.html");
        Expect(!File.Exists(nestedPath) && File.Exists(Resolve(removedHtml, Attachment((Data)NoteFiles.Read(removedHtml)["note"], 0))),
            "recycle note pair with rebased assets");
        Call(path, "syncAssets", "before", empty, "after", new[] { whole });
        Expect(File.Exists(Resolve(nestedPath, copiedImage)), "restore HTML / companion pair");
        var part = Call(path, "attachFile", "source", source, "copy", true, "reference", true, "note", Note(sourceImage));
        var partPath = Resolve(path, part);
        Expect(File.Exists(Resolve(partPath, Attachment((Data)NoteFiles.Read(partPath)["note"], 0))) &&
            !File.Exists(Path.Combine(root, "R-HTML", "Html", "引用2-HTML", "extra.txt")), "scoped note export");
        var components = Call(path, "copyAssets", "source", source, "note", Note(sourceImage), "reference", true);
        var local = Attachment((Data)components["note"], 0);
        Expect((string)local["ref"] == "R-HTML/Figure/引用1.png", "component copy");
        var draft = Call(null, "attachFile", "source", pdf, "copy", true);
        var fromDraft = Call(path, "copyAssets", "source", null, "note", Note(draft), "reference", true);
        Expect(File.ReadAllText(Resolve(path, Attachment((Data)fromDraft["note"], 0))) == "pdf original",
            "copy component from an unsaved note");
        File.WriteAllText(pdf, "source later changed");
        var draftNote = NoteFiles.SaveInitial(Path.Combine(root, "D.html"), Note(draft));
        Expect(File.ReadAllText(Resolve((string)draftNote["path"], Attachment((Data)draftNote["note"], 0))) == "pdf original",
            "unsaved note staged independent copy");
        NoteFiles.ReleaseDraftImages(new IntPtr(47));
        var fake = NoteFiles.Obj("kind", "pdf", "mode", "copy", "managed", true, "ref", "R-HTML/Pdf/装载900.pdf");
        var foreign = Path.Combine(root, "R-HTML", "Pdf", "装载900.pdf");
        File.WriteAllText(foreign, "not our file");
        ExpectedFailure(() => Call(path, "syncAssets", "before", new[] { fake }, "after", empty), "forged client movement");
        ExpectedFailure(() => Call(path, "copyAssets", "source", path, "note", Note(fake)), "forged selection");
        Expect(File.Exists(foreign), "forged move left file untouched");
        ExpectedFailure(() => Call(path, "syncAssets", "revision", "stale", "before", new[] { copy }, "after", empty), "stale editor");
        NoteFiles.Save(path, Note(part, whole, copy, local));
        NoteFiles.EndAssetSession(path);
        Expect(File.Exists(nestedPath) && File.Exists(Resolve(path, copy)), "saved changes survive closure");
        var retained = Resolve(path, local);
        Call(path, "syncAssets", "before", new[] { local }, "after", empty);
        NoteFiles.Save(path, Note(part, whole, copy));
        Call(path, "syncAssets", "before", empty, "after", new[] { local });
        Expect(File.Exists(retained), "undo works after save");
        NoteFiles.EndAssetSession(path);
        Expect(!File.Exists(retained), "discard undo after a committed delete");
        var selfPath = Path.Combine(root, "self.html");
        var selfLink = NoteFiles.Obj("kind", "html", "ref", selfPath, "mode", "direct", "scope", NoteFiles.Obj("layer", "inside"));
        var self = Note(selfLink);
        var selfItem = (Data)((IList)((Data)((IList)((Data)((IList)self["pages"])[0])["layers"])[0])["objects"])[0];
        selfItem["reference"] = NoteFiles.Obj("source", selfPath, "id", "o0", "mode", "direct");
        var selfDisk = NoteFiles.SaveNew(selfPath, self);
        var newSelf = NoteFiles.Rename(selfPath, "selfNew", (string)selfDisk["revision"]);
        Expect(!File.ReadAllText((string)newSelf["path"]).Contains("self.html") &&
            (string)Attachment((Data)newSelf["note"], 0)["ref"] == (string)newSelf["path"], "on-disk self references after rename");
        Console.WriteLine("PASS managed attachments, counters, duplicate paths, collision notices, undo/redo, recovery, rename, nested exports, draft and source protection.");
        DraftRecoverySmoke.Run(Path.Combine(root, "未保存笔记验证"));
    }
}
