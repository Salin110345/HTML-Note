// Console-only acceptance tests against the actual compiled exe. No windows or WebView.
using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using Dict = System.Collections.Generic.Dictionary<string, object>;

class LocalWatchSmoke
{
    const BindingFlags PrivateStatic = BindingFlags.NonPublic | BindingFlags.Static;
    const BindingFlags PrivateInstance = BindingFlags.NonPublic | BindingFlags.Instance;
    static readonly AutoResetEvent notified = new AutoResetEvent(false);
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=4194304, RecursionLimit=128 };
    static Type notes, watch;
    static int count;
    static readonly System.Diagnostics.Stopwatch elapsed=System.Diagnostics.Stopwatch.StartNew();

    static void Notice(object unused) {
        int n=Interlocked.Increment(ref count);
        Console.WriteLine("  changed "+n+" at "+elapsed.ElapsedMilliseconds+" ms");
        notified.Set();
    }
    static void Check(bool ok,string label) {
        if(!ok) throw new Exception("Failed: "+label);
        Console.WriteLine("PASS "+label);
    }
    static void Reject(Action action,string label) {
        try { action(); }
        catch(TargetInvocationException e) {
            if (!(e.InnerException is InvalidOperationException || e.InnerException is IOException ||
                  e.InnerException is InvalidDataException)) throw;
            Check(true,label);
            return;
        }
        throw new Exception("Expected refusal: "+label);
    }
    static Dict Call(string method,params object[] args) {
        return (Dict)notes.GetMethod(method,PrivateStatic).Invoke(null,args);
    }
    static Dict Read(string path) { return Call("Read",path); }
    static IDisposable Make(string source, string target) {
        var signature=typeof(Action<>).MakeGenericType(watch);
        var handler=Delegate.CreateDelegate(signature,typeof(LocalWatchSmoke).GetMethod("Notice",PrivateStatic));
        return (IDisposable)Activator.CreateInstance(watch,PrivateInstance,null,new object[]{source,target,handler},null);
    }
    static int Main(string[] args) {
        try { Run(args); return 0; }
        catch(Exception e) { Console.Error.WriteLine(e.GetBaseException().Message); return 1; }
    }
    static void Run(string[] args) {
        string exe=Path.GetFullPath(args[0]), root=Path.GetFullPath(args[1]);
        var app=Assembly.LoadFrom(exe);
        notes=app.GetType("NoteFiles",true);
        watch=app.GetType("HtmlNotes.LocalLayerWatch",true);
        Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE",Path.Combine(root,"ScratchProfile"));
        Environment.SetEnvironmentVariable("HTML_NOTES_FILES",root);
        string src=Path.Combine(root,"接收.html"),dest=Path.Combine(root,"保存测试.html");
        string sample=Path.GetFullPath(args[2]),input=Path.GetFullPath(args[3]);
        Directory.CreateDirectory(root);
        if(File.Exists(src)||File.Exists(dest))throw new Exception("Choose a clean test directory.");
        File.Copy(input,src);
        var original=Read(sample);
        var baseNote=original["note"];
        string before=json.Serialize(baseNote);
        Call("SaveNew",dest,baseNote,root);
        var saved=Read(dest);
        Check(json.Serialize(saved["note"])==before,"Native save-as / reopen, data identical");
        string revision=(string)saved["revision"];
        Reject(()=>Make(dest,dest),"Cannot watch target itself");
        string token;
        var handle=Make(src,dest);
        var read=watch.GetMethod("Read",PrivateInstance);
        token=(string)watch.GetField("Token",PrivateInstance).GetValue(handle);
        Func<Dict> pull=()=>(Dict)read.Invoke(handle,new object[]{token,dest});
        using(handle) {
            Check((string)pull()["revision"]==(string)Read(src)["revision"],"First read matches normal parser");
            Reject(()=>read.Invoke(handle,new object[]{"old",dest}),"Stale session rejected");
            Reject(()=>read.Invoke(handle,new object[]{token,sample}),"Wrong target rejected");
            File.WriteAllText(Path.Combine(root,"unrelated.html"),"ignore");
            Check(!notified.WaitOne(475),"Other files ignored");
            var bytes=File.ReadAllBytes(src);
            long start=elapsed.ElapsedMilliseconds;
            for(int i=0;i<8;i++)File.WriteAllBytes(src,bytes);
            Console.WriteLine("  8 writes at "+start+".."+elapsed.ElapsedMilliseconds+" ms");
            bool first=notified.WaitOne(3500);
            bool twice=first && notified.WaitOne(450);
            Console.WriteLine("  notifications in burst: "+count);
            Check(first && !twice && count==1,"Write bursts coalesced");
            var temp=Path.Combine(root,"incoming.tmp");
            File.WriteAllText(temp,File.ReadAllText(src)+"\n");
            string prior=(string)pull()["revision"];
            File.Replace(temp,src,null);
            Check(notified.WaitOne(3500) && prior!=(string)pull()["revision"],"Atomic replacement observed");
            File.Move(src,temp);
            Check(notified.WaitOne(3500),"Rename away observed");
            Reject(()=>pull(),"Missing file cannot be read");
            File.Move(temp,src);
            Check(notified.WaitOne(3500) && pull()!=null,"Rename back observed");
            File.WriteAllText(src,"<!-- note-canvas:1 -->");
            Reject(()=>pull(),"Incomplete file rejected");
            File.WriteAllBytes(src,new byte[4*1024*1024+1]);
            Reject(()=>pull(),"Oversized live file rejected");
            File.WriteAllBytes(src,bytes);
            Check(notified.WaitOne(3500) && pull()!=null,"Recovery after transient failure");
        }
        Reject(()=>pull(),"Read after disconnection rejected");
        int n=count;
        File.AppendAllText(src,"\n");
        Check(!notified.WaitOne(550) && n==count,"No events after disconnection");
        Check((string)Read(dest)["revision"]==revision,"Watcher never writes target");
        var changed=(Dict)json.DeserializeObject(File.ReadAllText(args[4]));
        var result=Call("Save",dest,changed,revision,null);
        var reloaded=Read(dest);
        Check(json.Serialize(changed)==json.Serialize(reloaded["note"]),"Merged note saved and reopened with all layers intact");
        Check((string)result["revision"]!=revision,"Manual save updates the revision");
        Reject(()=>Call("Save",dest,baseNote,revision,null),"Existing disk version protection still enforced");
        Check((string)Read(sample)["revision"]==(string)original["revision"],"Input copy unchanged");

        // Timer.Change cannot revoke a callback that was already queued. Force
        // that callback at two exact boundaries, without relying on OS timing.
        using (var owner=Make(src,dest)) {
            var signal=watch.GetMethod("Signal",PrivateInstance);
            var notify=watch.GetMethod("Notify",PrivateInstance);
            int prior=count;
            signal.Invoke(owner,new object[]{null,EventArgs.Empty});
            signal.Invoke(owner,new object[]{null,EventArgs.Empty});
            notify.Invoke(owner,new object[]{null});
            Check(count==prior,"Old callback deferred after a newer file event");
            Check(notified.WaitOne(3500) && count==prior+1,"Exactly one notification after the quiet interval");
            notify.Invoke(owner,new object[]{null});
            Check(count==prior+1,"Old callback discarded after the notification");
            signal.Invoke(owner,new object[]{null,EventArgs.Empty});
            Check(notified.WaitOne(3500) && count==prior+2,"Next independent change is delivered");
        }
    }
}
