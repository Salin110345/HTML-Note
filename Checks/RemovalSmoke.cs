using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using HtmlNotes;
using Row = System.Collections.Generic.Dictionary<string,object>;

// All paths, including the profile and the real recycle probes, belong to this one run.
internal static class RemovalSmoke
{
    private static string root, a, b, c, nested, asset, opened;
    private static string[] recentBefore;
    private static RecentHtmlFiles recent;
    private static readonly List<NoteRemoval> plans = new List<NoteRemoval>();

    private static void Check(bool ok, string description)
    {
        if (!ok) throw new InvalidOperationException(description);
        Console.WriteLine("PASS " + description);
    }

    private static void Refused(Action action, string description)
    {
        try { action(); }
        catch (IOException) { Check(true,description); return; }
        throw new InvalidOperationException("Unexpected acceptance: " + description);
    }

    private static Row[] Rows(Row row,string key) { return ((IList)row[key]).Cast<Row>().ToArray(); }
    private static string[] Names(Row row,string key) { return ((IList)row[key]).Cast<string>().ToArray(); }
    private static Row Library() { return NoteLibrary.Load(recent.Paths,true); }
    private static string Revision() { return (string)Library()["revision"]; }
    private static string Key(string path) { return "n:" + path.ToLowerInvariant(); }
    private static Row Item(Row library, string path) { return Rows(library,"items").SingleOrDefault(x=>(string)x["path"]==path); }
    private static Row Layer(Row note) { return Rows(Rows(note,"pages").First(),"layers").First(); }
    private static string Folder(string path) { return NoteFiles.RemovalFolder(path); }

    private static NoteRemoval Plan(bool physical,params string[] paths)
    {
        var plan = NoteLibrary.PlanRemoval(paths,Revision(),physical);
        plans.Add(plan);
        return plan;
    }

    private static string CreateNote(string file,params Row[] objects)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        var note=(Row)NoteFiles.Create()["note"];
        Layer(note)["objects"]=objects;
        NoteFiles.SaveNew(file,note,root);
        return file;
    }

    private static void Setup()
    {
        var files = Path.Combine(root,"Files");
        Directory.CreateDirectory(files);
        Directory.CreateDirectory(Path.Combine(root,"Profile"));
        Check(NoteFiles.FilesDirectory==files && Ui.ProfileRoot==Path.Combine(root,"Profile"),"Isolated profile and Files");
        recent=new RecentHtmlFiles();
        a=CreateNote(Path.Combine(files,"甲.html"),NoteFiles.Obj("id","copy","type","rect","attachment",
            NoteFiles.Obj("kind","image","mode","copy","ref","甲-HTML/Figure/装载1.png")));
        asset=Path.Combine(Folder(a),"Figure","装载1.png");
        Directory.CreateDirectory(Path.GetDirectoryName(asset));
        File.WriteAllText(asset,"image fixture");
        nested=CreateNote(Path.Combine(Folder(a),"Html","引用1.html"));
        b=CreateNote(Path.Combine(root,"其它","乙.html"));
        c=CreateNote(Path.Combine(files,"丙.html"),
            NoteFiles.Obj("id","external","type","rect","attachment",NoteFiles.Obj("kind","html","mode","direct","ref","甲.html")),
            NoteFiles.Obj("id","reference","type","rect","reference",NoteFiles.Obj("source",b)));
        foreach (string path in new[]{a,c,nested,b})
        {
            recent.Visit(path);
            NoteLibrary.Record(null,path,true);
        }
        recentBefore=recent.ReadStored();
        var library=Library();
        opened=(string)Item(library,a)["opened"];
        var state=(Row)library["state"];
        state["folders"]=new[]{NoteFiles.Obj("id","g1","name","课程","parent",""),NoteFiles.Obj("id","g2","name","实验","parent","g1")};
        state["paths"]=new[]{a,b,nested,c};
        state["notes"]=new[]{
            NoteFiles.Obj("path",a,"alias","别名甲","star",true,"folders",new[]{"g1","g2"}),
            NoteFiles.Obj("path",b,"alias","别名乙","star",false,"folders",new[]{"g1"}),
            NoteFiles.Obj("path",c,"alias","丙原样","star",true,"folders",new[]{"g1"})};
        state["orders"]=new[]{
            NoteFiles.Obj("id","@all","items",new[]{Key(b),"f:g1",Key(c),Key(a),Key(nested)}),
            NoteFiles.Obj("id","g1","items",new[]{Key(a),"f:g2",Key(c),Key(b)})};
        NoteLibrary.Save(NoteFiles.Obj("state",state,"revision",library["revision"]));
    }

    private static void CheckRecovered(string restored,string child)
    {
        var library=Library();
        var state=(Row)library["state"];
        var meta=Rows(state,"notes").Single(n=>(string)n["path"]==restored);
        Check((bool)meta["star"] && (string)meta["alias"]=="别名甲" && Names(meta,"folders").SequenceEqual(new[]{"g1","g2"})
            && (string)Item(library,restored)["opened"]==opened && Item(library,child)!=null &&
            Names(state,"paths").Contains(restored) && Names(state,"paths").Contains(child),"Open time, aliases, star and both memberships restored");
        var orders=Rows(state,"orders");
        Check(Names(orders.Single(x=>(string)x["id"]=="@all"),"items").SequenceEqual(new[]{Key(b),"f:g1",Key(c),Key(restored),Key(child)})
            && Names(orders.Single(x=>(string)x["id"]=="g1"),"items").SequenceEqual(new[]{Key(restored),"f:g2",Key(c),Key(b)}),
            "Exact manual order including mixed folder and note entries");
        Check(recent.ReadStored().SequenceEqual(recentBefore.Select(p=>p==a ? restored : p==nested ? child : p)),"Persisted recent order restored");
    }

    private static void Virtual()
    {
        var original=File.ReadAllBytes(a);
        var plan=Plan(false,a,b,a);
        Check(plan.Targets.Length==2 && plan.Files.Length==0,"Virtual plan deduplicates without filesystem targets");
        string revision=NoteLibrary.ApplyRemoval(plan,recent);
        var library=Library();
        var state=(Row)library["state"];
        Check(Item(library,a)==null && Item(library,b)==null && Item(library,nested)!=null && Item(library,c)!=null
            && Rows(state,"notes").Length==1 && Rows(state,"orders").All(o=>!Names(o,"items").Any(id=>id==Key(a)||id==Key(b)))
            && recent.ReadStored().SequenceEqual(recentBefore.Where(p=>p!=a && p!=b)),
            "Virtual removal cleans catalog, memberships, sorting and recents only for selected notes");
        Check(File.ReadAllBytes(a).SequenceEqual(original) && File.Exists(asset) && File.Exists(b),"Virtual removal keeps originals and assets intact");
        Refused(()=>NoteLibrary.RestoreRemoval(plan,plan.Revision,recent,p=>null),"Reject undo with stale revision");
        var restored=NoteLibrary.RestoreRemoval(plan,revision,recent,delegate { throw new Exception("Virtual undo prompted for rename"); });
        Check(restored==Revision() && restored!=revision,"Virtual undo advances catalog revision");
        CheckRecovered(a,nested);
    }

    private static void Protection()
    {
        var stale=Plan(true,a,b);
        var before=Library();
        NoteLibrary.Save(NoteFiles.Obj("state",before["state"],"revision",before["revision"]));
        Refused(()=>NoteLibrary.ApplyRemoval(stale,recent),"Reject a stale physical plan");
        Refused(()=>NoteLibrary.PlanRemoval(new[]{a},stale.Revision,true),"Reject planning against a stale catalog");
        var external=CreateNote(Path.Combine(root,"Files","未打开.html"));
        Refused(()=>Plan(true,external),"Do not remove an unopened file via virtual directory");
        var bytes=File.ReadAllBytes(b);
        File.WriteAllText(b,"<!doctype html><title>plain page</title>");
        Refused(()=>Plan(true,a,b),"A formerly valid note replaced by a web page blocks the whole batch");
        File.WriteAllBytes(b,bytes);
        var changed=Plan(true,a,b);
        var oldTime=File.GetLastWriteTimeUtc(b);
        File.WriteAllText(b,File.ReadAllText(b).Replace("第 1 页","第 2 页"),new System.Text.UTF8Encoding(false));
        File.SetLastWriteTimeUtc(b,oldTime);
        Refused(()=>NoteLibrary.ApplyRemoval(changed,recent),"Detect same-size HTML changes with restored timestamp");
        File.WriteAllBytes(b,bytes);
        changed=Plan(true,a,b);
        File.AppendAllText(b,"<!-- external change -->");
        Refused(()=>NoteLibrary.ApplyRemoval(changed,recent),"Detect post-confirmation changes to a valid HTML note");
        File.WriteAllBytes(b,bytes);
        var companion=Plan(true,a,b);
        File.AppendAllText(asset," changed");
        Refused(()=>NoteLibrary.ApplyRemoval(companion,recent),"Detect changes to nested assets");
        File.WriteAllText(asset,"image fixture");
        Check(File.Exists(a) && File.Exists(b) && File.Exists(external) && recent.ReadStored().SequenceEqual(recentBefore),
            "Preflight failures preserve notes and recent entries");
    }

    private static void Physical()
    {
        var original=File.ReadAllBytes(a);
        var untouched=File.ReadAllBytes(c);
        var blocked=Plan(true,a,b);
        NoteFiles.HasOpenNote=p=>p==b;
        try { Refused(()=>NoteLibrary.ApplyRemoval(blocked,recent),"Mid-batch failure rolls back earlier recycle operations"); }
        finally { NoteFiles.HasOpenNote=null; }
        Check(File.ReadAllBytes(a).SequenceEqual(original) && File.Exists(nested) && File.Exists(asset) && File.Exists(b),
            "Earlier HTML and companion restored on failure");
        CheckRecovered(a,nested);
        var plan=Plan(true,b,nested,a,b);
        NoteLibrary.FindReferences(plan);
        Check(plan.Targets.Length==2 && plan.Files.Length==2 && plan.Files.Any(x=>(string)x["path"]==a && (int)x["count"]==3)
            && plan.References.SequenceEqual(new[]{c}),"Count nested files once and identify external references");
        string revision=NoteLibrary.ApplyRemoval(plan,recent);
        var library=Library();
        Check(!File.Exists(a) && !File.Exists(b) && !Directory.Exists(Folder(a)) && plan.Tokens.Count==3 &&
            plan.Tokens.Values.All(SystemNoteBin.Exists) && Rows(library,"items").Length==1 && Item(library,c)!=null
            && recent.ReadStored().SequenceEqual(new[]{c}),"Batch in Windows Recycle Bin with catalog and recents synchronized");
        const string newFile="replacement web page";
        File.WriteAllText(a,newFile);
        Directory.CreateDirectory(Folder(a));
        string guard=Path.Combine(Folder(a),"new.txt");
        File.WriteAllText(guard,"replacement asset");
        string prompt=null;
        string cancelled=NoteLibrary.RestoreRemoval(plan,revision,recent,p=>{prompt=p;return null;});
        Check(cancelled==null && prompt==a && Revision()==revision && !File.Exists(b) && plan.Tokens.Values.All(SystemNoteBin.Exists),
            "Cancelling a later conflict leaves the full batch available for retry");
        Refused(()=>NoteLibrary.RestoreRemoval(plan,revision,recent,p=>c),"Reject an occupied replacement name");
        string renamed=Path.Combine(Path.GetDirectoryName(a),"甲 还原.html");
        string result=NoteLibrary.RestoreRemoval(plan,revision,recent,p=>renamed);
        string child=Path.Combine(Folder(renamed),"Html","引用1.html");
        Check(result==Revision() && result!=revision && File.Exists(b) && File.Exists(renamed) && File.Exists(child)
            && File.ReadAllText(Path.Combine(Folder(renamed),"Figure","装载1.png"))=="image fixture",
            "Retry restores both the original name and a renamed bundle");
        Check(File.ReadAllText(a)==newFile && File.ReadAllText(guard)=="replacement asset" && File.ReadAllBytes(c).SequenceEqual(untouched),
            "Replacement files, folders and referencing third party note remain unchanged");
        var obj=Rows(Layer((Row)NoteFiles.Read(renamed)["note"]),"objects").Single();
        Check((string)((Row)obj["attachment"])["ref"]=="甲 还原-HTML/Figure/装载1.png","Relative attachment path follows the renamed companion");
        CheckRecovered(renamed,child);
        var earlier=Plan(false,b);
        NoteLibrary.ApplyRemoval(earlier,recent);
        var later=Plan(true,renamed);
        var last=NoteLibrary.ApplyRemoval(later,recent);
        File.WriteAllText(renamed,"conflict");
        var alternate=Path.Combine(root,"其它","另一处.html");
        var recovered=NoteLibrary.RestoreRemoval(later,last,recent,p=>alternate);
        NoteLibrary.UpdateEarlierSnapshots(new[]{earlier},later);
        NoteLibrary.RestoreRemoval(earlier,recovered,recent,p=>null);
        CheckRecovered(alternate,Path.Combine(Folder(alternate),"Html","引用1.html"));
        Check(File.ReadAllText(renamed)=="conflict","Older undo keeps restored paths and protects the new occupant");
    }

    [STAThread]
    private static int Main()
    {
        Console.OutputEncoding=System.Text.Encoding.UTF8;
        root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Fixtures");
        if (Directory.Exists(root)) throw new IOException("Test root already exists");
        Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE",Path.Combine(root,"Profile"));
        Environment.SetEnvironmentVariable("HTML_NOTES_FILES",Path.Combine(root,"Files"));
        Environment.SetEnvironmentVariable("HTML_NOTES_DOWNLOADS",Path.Combine(root,"Downloads"));
        Environment.SetEnvironmentVariable("HTML_NOTES_DEBUG_PORT",null);
        try
        {
            Setup();
            Virtual();
            Protection();
            Physical();
            Check(plans.All(plan=>plan.Tokens.Count==0),"All recycle probe handles released");
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(e);
            // Recover only tokens from this test, even if a check fails before the planned undo.
            foreach (var plan in plans)
                foreach (var pair in plan.Tokens)
                    try
                    {
                        if (!SystemNoteBin.Exists(pair.Value)) continue;
                        string target=Path.Combine(root,"Recovered-"+Guid.NewGuid().ToString("N")+"-"+Path.GetFileName(pair.Key));
                        SystemNoteBin.Restore(pair.Value,target);
                        Console.Error.WriteLine("Recovered fixture to "+target);
                    }
                    catch(Exception rollback) { Console.Error.WriteLine("Fixture needs recovery: "+pair.Key+" "+rollback); }
            return 1;
        }
    }
}
