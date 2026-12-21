using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using HtmlNotes;
using Microsoft.Web.WebView2.WinForms;
using Row = System.Collections.Generic.Dictionary<string,object>;

internal static class HomeSmoke
{
    private static string root;
    private static string target;
    private static string page;
    private static string other;

    private static void Check(bool ok, string description)
    {
        if (!ok) throw new InvalidOperationException(description);
        Console.WriteLine("PASS " + description);
    }

    private static string MakeNote(string directory, string name)
    {
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, name + ".html");
        NoteFiles.SaveNew(path, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        return path;
    }

    private static Row[] ReadItems(Row catalog)
    {
        return ((IList)catalog["items"]).Cast<Row>().ToArray();
    }

    private static Row ByPath(Row catalog, string path)
    {
        return ReadItems(catalog).FirstOrDefault(item => (string)item["path"] == path);
    }

    private static void Index()
    {
        var files = NoteFiles.FilesDirectory;
        var folder = Path.Combine(root, "另一目录");
        var a = MakeNote(Path.Combine(files, "甲"), "笔记");
        other = MakeNote(Path.Combine(files, "乙"), "笔记");
        MakeNote(Path.Combine(files, "乙", "笔记-HTML", "Html"), "引用1");
        MakeNote(Path.Combine(files, "回收"), "图层1");
        MakeNote(Path.Combine(files, "回收站"), "回收站1");
        page = Path.Combine(files, "网页.htm");
        File.WriteAllText(page, "<!doctype html><title>普通网页</title>");
        var recent = MakeNote(Path.Combine(root, "来自最近打开"), "含 空格");
        var extra = MakeNote(Path.Combine(folder, "分支"), "已登记路径");
        var loose = MakeNote(Path.Combine(root, "零散"), "单文件");
        var favorite = MakeNote(files,"单独收藏的旧笔记");
        var seen = MakeNote(files, "不在最近列表的已打开笔记");
        var profile = Ui.ProfileRoot;
        Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE", Path.Combine(root, "旧版只有最近打开"));
        try
        {
            var oldList = new RecentHtmlFiles();
            oldList.Visit(page);
            oldList.Visit(recent);
            NoteLibrary.SearchDisk("网页.htm");
            Check(!File.Exists(Path.Combine(Ui.ProfileRoot, "note-library.json")), "Disk search never initializes a library");
            var firstLoad = NoteLibrary.Load(oldList.Paths,false);
            Check(ReadItems(firstLoad).Length==1 && ByPath(firstLoad,recent)!=null, "A legacy recent-only profile imports actual notes once");
            oldList.Visit(other);
            oldList.Rename(extra,loose);
            Check(ByPath(NoteLibrary.Load(oldList.Paths,false),other)==null && !oldList.Paths.Contains(loose),
                "A stale recent path or renaming an untracked tab cannot add a record");
        }
        finally { Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE", profile); }
        var list = new RecentHtmlFiles();
        list.Visit(page);
        list.Visit(a);
        list.Visit(recent);
        var ordered = list.Paths;
        list.SetLibraryPositions(new Dictionary<string,int> { {a,-1}, {recent,-1} });
        Check(list.Paths.SequenceEqual(new[]{page}),"Remove only specified recent entries");
        list.SetLibraryPositions(new Dictionary<string,int> { {a,1}, {recent,0} });
        Check(list.Paths.SequenceEqual(ordered),"Restore recent entries in their original order without replacing unrelated items");
        var ioFailed = false;
        using (File.Open(Path.Combine(Ui.ProfileRoot,"recent-html.json"),FileMode.Open,FileAccess.Read,FileShare.None))
        {
            try { list.SetLibraryPositions(new Dictionary<string,int>{{a,-1}}); }
            catch (IOException) { ioFailed = true; }
        }
        Check(ioFailed && list.Paths.SequenceEqual(ordered), "Locked recent storage reports failure without overwriting previous entries");
        var registry = Path.Combine(Ui.ProfileRoot, "note-library.json");
        var legacyState = NoteFiles.Obj("folders", new[] { NoteFiles.Obj("id","group","parent","","name","虚拟目录") },
            "paths", new[]{a,loose}, "roots", new[]{folder},
            "notes", new[] {
                NoteFiles.Obj("path",a,"alias","别名","star",true,"folders",new[]{"group"}),
                NoteFiles.Obj("path",favorite,"alias","","star",true,"folders",new string[0]),
                NoteFiles.Obj("path",other,"alias","","star",false,"folders",new string[0]) },
            "orders", new[] {NoteFiles.Obj("id","@all","items",new[]{"f:group","n:"+a.ToLowerInvariant(),"n:"+other.ToLowerInvariant()})});
        var legacy = NoteFiles.Obj("revision","before-update","state",legacyState,"items",new[]{
            NoteFiles.Obj("path",a),NoteFiles.Obj("path",other),NoteFiles.Obj("path",favorite),NoteFiles.Obj("path",extra),
            NoteFiles.Obj("path",seen,"opened","2026-01-02T03:04:05Z")});
        File.WriteAllText(registry,NoteFiles.Json.Serialize(legacy));
        var oldRegistry = File.ReadAllBytes(registry);
        var original = File.ReadAllBytes(a);
        var items = NoteLibrary.Load(list.Paths, false);
        Check(ReadItems(items).Length == 5 && ByPath(items, other) == null && ByPath(items,extra)==null &&
            ByPath(items,seen)!=null && ByPath(items,favorite)!=null && ByPath(items,loose)!=null &&
            (bool)ByPath(items, recent)["recent"] && (int)ByPath(items, a)["recentIndex"] == 1,
            "Migration retains opened, favorite, manual and classified notes only");
        var backup = Directory.GetFiles(Ui.ProfileRoot,"note-library.before-open-only-*.json").Single();
        Check(oldRegistry.SequenceEqual(File.ReadAllBytes(backup)), "Migration preserves the exact original catalog in a recovery copy");
        var row = ByPath(items, a);
        Check(Convert.ToInt64(row["size"]) == original.Length && !String.IsNullOrEmpty((string)row["modified"]),
            "Size and modification time");
        var state = (Row)items["state"];
        var keptOrder = (Row)((IList)state["orders"])[0];
        Check(((IList)keptOrder["items"]).Count==2 && ((IList)state["notes"]).Count==2 &&
            ((IList)state["roots"]).Contains(folder), "Remove stale scanned metadata and order keys, keep disk roots");
        var found = (IList)NoteLibrary.SearchDisk("已登记路径")["entries"];
        Check(found.Count==1 && NoteFiles.Str((Row)found[0],"path")==extra &&
            ((IList)NoteLibrary.SearchDisk("网页.htm")["entries"]).Count==1, "Search the physical folder and Files without registering notes or pages");
        bool refused = false;
        try {
            NoteLibrary.Save(NoteFiles.Obj("revision",items["revision"],"state",NoteFiles.Obj("paths",new[]{other})));
        }
        catch(IOException){refused=true;}
        Check(refused, "Virtual organization cannot add an unopened disk path");
        var save = NoteFiles.Obj("state", state, "revision", items["revision"]);
        NoteLibrary.Save(save);
        bool conflict = false;
        try { NoteLibrary.Save(save); }
        catch (IOException error) { conflict = error.Message.Contains("笔记分类已在其他窗口更新"); }
        Check(conflict, "Stale writes cannot overwrite other tabs");
        items = NoteLibrary.Load(list.Paths, true);
        Check(ByPath(items, loose) != null && ByPath(items, extra) == null, "Light load consults only the catalog");
        list.Visit(other);
        NoteLibrary.Record(null,other,false);
        NoteLibrary.Record(other,extra,false);
        items = NoteLibrary.Load(list.Paths,false);
        Check(ByPath(items,other)==null && ByPath(items,extra)==null,"Save, rename or a stale recent item cannot re-register a removed note");
        list.Remove(other);
        var newlySaved = MakeNote(files,"新建或另存切换");
        Check(ByPath(NoteLibrary.Load(list.Paths,false),newlySaved)==null, "Saving an export into Files does not register it");
        NoteLibrary.Record(null,newlySaved,true);
        Check(ByPath(NoteLibrary.Load(list.Paths,true),newlySaved)!=null, "Explicitly visiting a note registers it");
        items = NoteLibrary.Load(list.Paths, false);
        Check(ByPath(items, extra) == null && ReadItems(items).Length == 6 &&
            Directory.GetFiles(Ui.ProfileRoot,"note-library.before-open-only-*.json").Length==1 &&
            File.ReadAllBytes(a).SequenceEqual(original) && !Directory.Exists(Path.Combine(files, "虚拟目录")),
            "Migration runs once and virtual organization never moves real notes");
        NoteLibrary.Record(null, a, true);
        items = NoteLibrary.Load(list.Paths, true);
        var opened = (string)ByPath(items, a)["opened"];
        Check(!String.IsNullOrEmpty(opened), "Opening updates time metadata");
        var dest = (string)NoteFiles.Rename(a, "改名", null)["path"];
        NoteLibrary.Record(a, dest, false);
        list.Rename(a, dest);
        items = NoteLibrary.Load(list.Paths, false);
        state = (Row)items["state"];
        var note = ((IList)state["notes"]).Cast<Row>().Single(n => (string)n["path"]==dest);
        var order = ((IList)state["orders"]).Cast<Row>().Single();
        Check((string)note["path"] == dest && (bool)note["star"] && (string)note["alias"] == "别名" &&
            ((IList)state["paths"]).Contains(dest) && ((IList)order["items"]).Contains("n:" + dest.ToLowerInvariant()) &&
            ByPath(items, a) == null && (string)ByPath(items, dest)["opened"] == opened,
            "Rename follows paths, stars, folders, aliases and manual sorting");
        target = Path.Combine(root, "重新定位.html");
        File.Move(dest, target);
        items = NoteLibrary.Load(list.Paths, false);
        Check((bool)ByPath(items, dest)["missing"], "Retain unavailable notes");
        NoteLibrary.Save(NoteFiles.Obj("state", items["state"], "revision", items["revision"], "previous", dest, "current", target));
        list.Rename(dest, target);
        items = NoteLibrary.Load(list.Paths, false);
        Check(ByPath(items, dest) == null && (bool)ByPath(items, target)["recent"] && !((bool)ByPath(items, target)["missing"]),
            "Relocate without moving or losing virtual metadata");
        var locate = NoteWindow.NoteLocation(target);
        Check(locate.Arguments == "/select,\"" + target + "\"" && !locate.UseShellExecute,
            "Open-folder command selects actual HTML with a quoted path");
    }

    private static async Task Wait(Func<bool> ready, string issue)
    {
        for (int i = 0; i < 240; i++)
        {
            if (ready()) return;
            await Task.Delay(50);
        }
        throw new TimeoutException(issue);
    }

    private static async Task<WebView2> View(Form content, string condition)
    {
        var view = content.Controls.OfType<WebView2>().Single();
        await Wait(() => view.CoreWebView2 != null, "Missing WebView");
        for (int i = 0; i < 240; i++)
        {
            if (await view.ExecuteScriptAsync("!!(" + condition + ")") == "true") return view;
            await Task.Delay(50);
        }
        throw new TimeoutException(condition + " in " + await view.ExecuteScriptAsync("document.body?.innerText.slice(0,360)"));
    }

    private static async Task RemoveVirtual(WindowHost host, NoteWindow home, WebView2 view, string path)
    {
        var file = NoteFiles.Json.Serialize(path);
        var row = "[...document.querySelectorAll('#library-home .lib-list [data-path]')].find(n=>n.dataset.path===" + file + ")";
        await view.ExecuteScriptAsync("document.querySelector('.lib-branch[data-id=\"@all\"]').click();library.refresh()");
        await View(home, "typeof library.removeNotes==='function' && !pending.size && " + row);
        await view.ExecuteScriptAsync(row + ".querySelector('[title=更多操作]').click();" +
            "document.querySelector('.lib-menu [title^=从虚拟目录移除]').click()");
        await View(home, "document.querySelector('.lib-dialog[open] h2')?.textContent==='从虚拟目录移除 1 份笔记'");
        var original = File.ReadAllBytes(path);
        await view.ExecuteScriptAsync("document.querySelector('.lib-dialog[open] .primary').click()");
        await View(home, "!library.pending && library.undo.at(-1)?.removal && !" + row);
        Check(ByPath(NoteLibrary.Load(host.Recent.Paths,false),path)==null && !host.Recent.Paths.Contains(path) &&
            File.ReadAllBytes(path).SequenceEqual(original), "Virtual removal clears the catalog and recent menu only");
    }

    private static async Task TestWindow(WindowHost host)
    {
        var workspace = host.Workspace;
        var home = (NoteWindow)workspace.ActiveContent;
        var homeLink = (Button)workspace.Controls.Find("WorkspaceHome", true).Single();
        Check(home.IsHome && home.DocumentPath == null && workspace.TabContents.Count() == 1 &&
            homeLink.Visible && homeLink.Enabled, "Start pinned home without unnamed note");
        var view = await View(home, "document.body?.classList.contains('home-active') && document.querySelector('#library-home .lib-list [data-path]')");
        Check(await view.ExecuteScriptAsync("document.querySelectorAll('#library-home .lib-mode [data-mode]').length===2") == "true",
            "Home provides both disk and virtual view controls");
        Check(await view.ExecuteScriptAsync("!document.querySelector('#lib-add,.lib-branch[data-id^=\"@root:\"]')") == "true",
            "No virtual add button or physical disk aggregation");
        await view.ExecuteScriptAsync("document.querySelector('#library-home [title=设置]').click()");
        await View(home, "document.querySelector('#appearance-settings[open]')");
        await view.ExecuteScriptAsync("document.querySelector('#appearance-settings').close()");
        Check(await view.ExecuteScriptAsync("!document.querySelector('dialog[open]') && !documentData") == "true",
            "Home settings work without opening a canvas");
        await view.ExecuteScriptAsync("document.querySelector('#library-home [data-mode=disk]').click()");
        await View(home, "document.querySelector('#home-disk-tree [data-file-path]')");
        Check(await view.ExecuteScriptAsync("document.querySelector('#home-disk-tree').innerText.includes('网页.htm')") == "true",
            "Disk directory includes regular HTML");
        await view.ExecuteScriptAsync("library.navSearch.value='乙/笔记.html';library.navSearch.dispatchEvent(new Event('input',{bubbles:true}))");
        await View(home, "document.querySelector('#home-disk-tree [data-file-path]')?.dataset.filePath===" + NoteFiles.Json.Serialize(other));
        Check(ByPath(NoteLibrary.Load(host.Recent.Paths,false),other)==null, "Searching the disk in the application does not register the result");
        await view.ExecuteScriptAsync("library.navSearch.value='';library.navSearch.dispatchEvent(new Event('input',{bubbles:true}))");
        await view.ExecuteScriptAsync("document.querySelector('#library-home [data-mode=virtual]').click()");
        await View(home, "document.querySelector('#library-home .lib-nav [data-id=group]')");
        Check(await view.ExecuteScriptAsync("library.scope==='@tree' && document.querySelectorAll('.lib-line[data-path]').length===5 && !!document.querySelector('.lib-line[data-scope=group]')") == "true",
            "Virtual root lists only top-level entries, including older folders");
        await view.ExecuteScriptAsync("document.querySelector('.lib-branch[data-id=\"@all\"]').click()");
        Check(await view.ExecuteScriptAsync("document.querySelectorAll('#library-home .lib-list [data-path]').length===6 && " +
            "[...document.querySelectorAll('#library-home .lib-list [data-path]')].every(r=>r.querySelector('[title=打开所在文件夹]'))") == "true",
            "Virtual directory lists each note once and includes open-folder actions");
        var before = File.ReadAllBytes(target);
        var create = "document.querySelector('#lib-create').click();" +
            "document.querySelector('.lib-dialog input').value='首页整理';document.querySelector('.lib-dialog form').requestSubmit()";
        await view.ExecuteScriptAsync(create);
        const string added = "document.querySelector('.lib-nav [title=首页整理]')";
        await View(home, added);
        await view.ExecuteScriptAsync("window.library.back.click()");
        await View(home, "!" + added);
        await view.ExecuteScriptAsync("window.library.ahead.click()");
        await View(home, added);
        Check(File.ReadAllBytes(target).SequenceEqual(before) && !Directory.Exists(Path.Combine(NoteFiles.FilesDirectory, "首页整理")),
            "Create, undo and redo a folder without writing a physical folder or note");
        await view.ExecuteScriptAsync(@"(()=>{
          const from=document.querySelector('.lib-line[data-path]'), to=document.querySelector('.lib-branch[data-id=group]');
          const dataTransfer=new DataTransfer(),r=to.getBoundingClientRect();
          window.draggedId=from.dataset.entry;
          for(const type of ['dragstart','dragover','drop','dragend']){
            const row=type==='dragstart'||type==='dragend'?from:to;
            row.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientX:r.left+8,clientY:r.top+r.height/2}));
          }
        })()");
        await View(home,"!library.model.rows('@tree').some(x=>x.id===draggedId) && library.model.rows('group').some(x=>x.id===draggedId)");
        await view.ExecuteScriptAsync("library.refresh()");
        await View(home,"!pending.size && library.model.rows('group').filter(x=>x.id===draggedId).length===1");
        var stored = (Row)NoteLibrary.Load(host.Recent.Paths,true)["state"];
        Check(((IList)stored["notes"]).Cast<Row>().Count(n=>((IList)n["folders"]).Contains("group"))==2,
            "Root drag persists in the Windows profile without creating a second file");
        await view.ExecuteScriptAsync("library.history(false)");
        await View(home,"library.model.rows('@tree').some(x=>x.id===draggedId) && !library.model.rows('group').some(x=>x.id===draggedId)");
        Check(File.ReadAllBytes(target).SequenceEqual(before),"Undo drag restores the original root and folder entries");
        workspace.RequestTabClose(home);
        Check(!home.IsDisposed && workspace.ActiveContent == home, "Home cannot be closed as a note");
        await view.ExecuteScriptAsync("document.querySelector('#lib-new').click()");
        await Wait(() => workspace.ActiveContent != home, "New did not open");
        var draft = (NoteWindow)workspace.ActiveContent;
        Check(!draft.IsHome && draft.DocumentPath == null && workspace.TabContents.Count() == 2, "New opens a single draft");
        await View(draft,"!document.body?.classList.contains('home-active') && document.querySelectorAll('#file-directory .lib-mode [data-mode]').length===2");
        workspace.RequestTabClose(draft);
        await Wait(() => workspace.ActiveContent == home && draft.IsDisposed, "Closing draft did not return home");
        await view.ExecuteScriptAsync("document.querySelector('.lib-branch[data-id=\"@all\"]').click()");
        var encoded = NoteFiles.Json.Serialize(target);
        var priorRecent = host.Recent.Paths;
        await RemoveVirtual(host,home,view,target);
        await view.ExecuteScriptAsync("library.list.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))");
        await View(home, "!library.pending && library.redo.at(-1)?.removal && " +
            "[...document.querySelectorAll('.lib-line[data-path]')].some(n=>n.dataset.path===" + encoded + "&&n.innerText.includes('别名'))");
        Check(host.Recent.Paths.SequenceEqual(priorRecent) &&
            await view.ExecuteScriptAsync("library.model.rows('group').some(n=>n.path===" + encoded + "&&n.star)")=="true",
            "Ctrl+Z restores recent order, aliases, stars and classifications before reopening");
        await view.ExecuteScriptAsync("[...document.querySelectorAll('.lib-list [data-path]')].find(n=>n.dataset.path===" +
            encoded + ").dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
        await Wait(() => workspace.ActiveContent != home, "Note did not open");
        var opened = (NoteWindow)workspace.ActiveContent;
        Check(opened.DocumentPath == target, "Double-clicking a library row enters editor");
        var editor = await View(opened, "window.library && !window.library.home && document.querySelector('#file-directory')");
        await editor.ExecuteScriptAsync("document.querySelector('#file-directory [data-mode=virtual]').click()");
        await View(opened, "document.querySelector('#file-directory .lib-nav [title=首页整理]')");
        await editor.ExecuteScriptAsync("document.querySelector('#file-directory [data-mode=disk]').click()");
        await View(opened, "document.querySelector('#file-directory-tree [data-file-path]')");
        await editor.ExecuteScriptAsync("document.querySelector('#file-directory [data-mode=virtual]').click()");
        await View(opened, "document.querySelector('#file-directory .lib-nav [title=首页整理]')");
        Check(await editor.ExecuteScriptAsync("document.querySelector('#file-directory .lib-disk').hidden") == "true",
            "Note directory toggles disk and virtual tree with shared classifications");
        await editor.ExecuteScriptAsync("canvas.editState(()=>canvas.layer.objects.push({id:'home-draft',type:'text'," +
            "text:'保留草稿内容',x:40,y:35,width:180,height:42}))");
        await View(opened, "hasChanges() && canvas.getObject('home-draft')");
        await editor.ExecuteScriptAsync("library.removeNotes([" + encoded + "],true)");
        await Wait(() => workspace.ActiveContent == home, "Self removal did not activate home");
        await View(home, "document.querySelector('.lib-dialog[open] h2')?.textContent==='先关闭相关笔记'");
        await view.ExecuteScriptAsync("document.querySelector('.lib-dialog[open] [title=取消]').click()");
        await View(home, "!library.pending && !document.querySelector('.lib-dialog[open]')");
        Check(!opened.IsDisposed && File.ReadAllBytes(target).SequenceEqual(before) &&
            await editor.ExecuteScriptAsync("!!canvas.getObject('home-draft') && hasChanges()") == "true",
            "Cancelling a physical deletion from the current sidebar keeps drafts and the original file intact");
        workspace.ActivateNote(target);
        host.OpenPath(target);
        Check(workspace.TabContents.Count() == 2 && workspace.ActiveContent == opened, "Existing tab is reused");
        homeLink.PerformClick();
        await Wait(() => workspace.ActiveContent == home, "Home not reactivated");
        await view.ExecuteScriptAsync(create.Replace("首页整理","跨标签同步"));
        await View(home, "document.querySelector('.lib-nav [title=跨标签同步]')");
        await View(opened, "document.querySelector('#file-directory .lib-nav [title=跨标签同步]')");
        Check(!File.ReadAllText(target).Contains("保留草稿内容"), "Live folder changes reach other tabs without saving their drafts");
        await view.ExecuteScriptAsync("window.homeTest='';callHost('libraryRename',{path:" + encoded +
            ",name:'首页内修改'}).then(v=>window.homeTest=v).catch(e=>window.homeTest=e.message)");
        var expected = Path.Combine(root, "首页内修改.html");
        await Wait(() => opened.DocumentPath == expected, "Library rename failed");
        workspace.ActivateNote(expected);
        await View(opened, "document.body?.innerText.includes('首页内修改')");
        Check(File.Exists(expected) && !File.Exists(target) &&
            host.Recent.Paths.Contains(expected) && !host.Recent.Paths.Contains(target),
            "Renaming from home updates an open editor and recent entries");
        Check(await editor.ExecuteScriptAsync("!!canvas.getObject('home-draft') && hasChanges()") == "true" &&
            !File.ReadAllText(expected).Contains("保留草稿内容"), "Library rename keeps draft edits in memory");
        await editor.ExecuteScriptAsync("saveDocument()");
        await View(opened, "!hasChanges()");
        Check(File.ReadAllText(expected).Contains("保留草稿内容"), "Subsequent save writes to the renamed note");
        homeLink.PerformClick();
        await Wait(() => workspace.ActiveContent == home, "Home not active before removing open tab");
        await RemoveVirtual(host,home,view,expected);
        workspace.ActivateNote(expected);
        await editor.ExecuteScriptAsync("canvas.editState(()=>canvas.getObject('home-draft').text='移除后保存');saveDocument()");
        await View(opened, "!hasChanges()");
        Check(File.ReadAllText(expected).Contains("移除后保存") && ByPath(NoteLibrary.Load(host.Recent.Paths,false),expected)==null
            && !host.Recent.Paths.Contains(expected), "Saving a removed note in its original tab does not silently register it");
        host.OpenPath(expected);
        Check(ByPath(NoteLibrary.Load(host.Recent.Paths,false),expected)!=null && host.Recent.Paths.First()==expected,
            "Explicitly reopening a removed note registers it again");
        host.OpenPath(page);
        Check(workspace.ActiveContent is PageWindow && workspace.TabContents.Count() == 3,
            "Regular HTML opens as webpage");
        workspace.RequestTabClose(workspace.ActiveContent);
        await Wait(() => workspace.ActiveContent == opened, "Page did not close");
        workspace.RequestTabClose(opened);
        await Wait(() => workspace.ActiveContent == home && workspace.TabContents.Count() == 1, "Last note did not return home");
        Check(ByPath(NoteLibrary.Load(host.Recent.Paths, false), page) == null, "Page remains out of library");
        await view.ExecuteScriptAsync("document.querySelector('#library-home [data-mode=disk]').click();" +
            "library.navSearch.value='乙/笔记.html';library.navSearch.dispatchEvent(new Event('input',{bubbles:true}))");
        await View(home, "document.querySelector('#home-disk-tree [data-file-path]')?.dataset.filePath===" + NoteFiles.Json.Serialize(other));
        await view.ExecuteScriptAsync("document.querySelector('#home-disk-tree [data-file-path]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
        await Wait(() => workspace.ActiveContent != home, "Opening disk search result failed");
        var fromDisk = (NoteWindow)workspace.ActiveContent;
        await View(fromDisk,"window.library && !window.library.home");
        Check(fromDisk.DocumentPath==other && ByPath(NoteLibrary.Load(host.Recent.Paths,false),other)!=null &&
            host.Recent.Paths.First()==other, "A deliberate open from disk admits a previously untracked note");
        var diskContent = File.ReadAllBytes(other);
        var diskView = await View(fromDisk,"window.library && library.loaded");
        await diskView.ExecuteScriptAsync("library.removeNotes([" + NoteFiles.Json.Serialize(other) + "],true)");
        await Wait(() => workspace.ActiveContent == home, "Removing a clean tab did not activate home");
        await View(home, "document.querySelector('.lib-dialog[open] h2')?.textContent==='先关闭相关笔记'");
        await view.ExecuteScriptAsync("document.querySelector('.lib-dialog[open] .primary').click()");
        await View(home,"document.querySelector('.lib-dialog[open] h2')?.textContent==='删除原文件及配套文件夹'");
        Check(fromDisk.IsDisposed && workspace.TabContents.Count()==1,
            "Completing the close step closes the last related note tab");
        Check(workspace.ActiveContent==home && home.Visible,
            "The physical deletion preview is visible on the pinned home after the last note closes");
        await view.ExecuteScriptAsync("document.querySelector('.lib-dialog[open] [title=取消]').click()");
        await View(home, "!library.pending && !document.querySelector('.lib-dialog[open]')");
        Check(workspace.ActiveContent==home && File.ReadAllBytes(other).SequenceEqual(diskContent) &&
            ByPath(NoteLibrary.Load(host.Recent.Paths,false),other)!=null,
            "Cancelling after a clean tab closes preserves the file and catalog");
    }

    [STAThread]
    internal static void Main(string[] args)
    {
        root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "HomeProbe-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE", Path.Combine(root, "Profile"));
        Environment.SetEnvironmentVariable("HTML_NOTES_FILES", Path.Combine(root, "Files"));
        Environment.SetEnvironmentVariable("HTML_NOTES_DOWNLOADS", Path.Combine(root, "Downloads"));
        Environment.SetEnvironmentVariable("HTML_NOTES_DEBUG_PORT", null);
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        try
        {
            Index();
            if (args.Contains("index")) return;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var host = new WindowHost())
            using (var window = new WorkspaceWindow(host) {
                Opacity = 0, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Location = new Point(-30000, -30000)
            })
            {
                typeof(WindowHost).GetField("workspace", BindingFlags.NonPublic|BindingFlags.Instance).SetValue(host, window);
                window.Shown += async delegate {
                    try { await Task.Yield(); await TestWindow(host); }
                    catch (Exception error) { Console.Error.WriteLine(error); Environment.ExitCode = 1; }
                    finally { Application.ExitThread(); }
                };
                host.ShowHome();
                Application.Run();
            }
        }
        catch (Exception error) { Console.Error.WriteLine(error); Environment.ExitCode = 1; }
    }
}
