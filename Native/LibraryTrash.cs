using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Threading.Tasks;
using Row = System.Collections.Generic.Dictionary<string,object>;

internal static partial class NoteFiles
{
    internal static string RemovalFolder(string path) { return CompanionPath(path); }
    internal static bool Occupied(string path) { return RenamePathAttributes(path).HasValue; }

    internal static bool ReferencesRemoval(string path, Func<string,bool> matches)
    {
        var doc = Read(path);
        if (doc == null) return false;
        foreach (var item in AssetObjects(Child(doc,"note")))
        {
            foreach (string raw in new[] { Str(Child(item,"reference"),"source"), Str(Child(item,"attachment"),"ref") })
                if (!String.IsNullOrEmpty(raw) && matches(Path.GetFullPath(Path.Combine(Path.GetDirectoryName(path),raw)))) return true;
        }
        return false;
    }

    internal static void RebaseRestored(string source, string target, bool folder)
    {
        var doc = Read(target);
        if (doc == null) throw new IOException("无法确认还原后的笔记格式。");
        var note = Child(doc,"note");
        RebaseRenamedAssets(note,source,target,folder);
        WriteFile(target,Utf8.GetBytes(Encode(target,note,Str(doc,"projectRoot"))),true);
    }
}

namespace HtmlNotes
{
    internal sealed class NoteRemoval
    {
        internal readonly string Id = Guid.NewGuid().ToString("N");
        internal string[] Targets, References;
        internal Row[] Files;
        internal string Revision, Original, Stamp;
        internal bool Physical;
        internal int Unchecked;
        internal Dictionary<string,Row> Removed;
        internal Dictionary<string,int> Positions;
        internal readonly Dictionary<string,string> Tokens = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        internal readonly Dictionary<string,string> Dest = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        internal static bool Under(string path,string folder)
        {
            return path.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }
        internal bool Includes(string path)
        {
            return !String.IsNullOrEmpty(path) && Targets.Any(p => String.Equals(path,p,StringComparison.OrdinalIgnoreCase)
                || (Physical && Under(path,NoteFiles.RemovalFolder(p))));
        }
        internal string Map(string path)
        {
            string result;
            if (Dest.TryGetValue(path,out result)) return result;
            foreach (var pair in Dest)
                if (Under(path,pair.Key)) return pair.Value + path.Substring(pair.Key.Length);
            return path;
        }
        internal void Release()
        {
            foreach (var value in Tokens.Values) SystemNoteBin.Forget(value);
            Tokens.Clear();
        }
    }

    internal sealed partial class NoteLibrary
    {
        private static NoteLibrary ForRemoval(string revision)
        {
            var store = Read();
            if (store.revision != revision) throw new IOException("其他窗口更新了目录，请刷新后重新操作。");
            return store;
        }

        private static void InspectBundle(string path, StringBuilder stamp, ref long size, ref int count)
        {
            var attr = File.GetAttributes(path);
            if ((attr & FileAttributes.ReparsePoint) != 0) throw new IOException("无法安全回收链接或挂载点。\n" + path);
            stamp.Append(path).Append('|').Append(File.GetLastWriteTimeUtc(path).Ticks).Append('|').Append((int)attr).AppendLine();
            if ((attr & FileAttributes.Directory) == 0)
            {
                var bytes = new FileInfo(path).Length;
                ++count; size += bytes; stamp.AppendLine(bytes.ToString()); return;
            }
            foreach (var entry in Directory.GetFileSystemEntries(path).OrderBy(x=>x,Paths))
                InspectBundle(entry,stamp,ref size,ref count);
        }

        internal static NoteRemoval PlanRemoval(string[] paths,string revision,bool physical)
        {
            NoteLibrary store;
            using (NoteFiles.OpenSaveLock(Registry)) store = ForRemoval(revision);
            var targets = paths.Select(Path.GetFullPath).Distinct(Paths).ToArray();
            if (targets.Length==0 || targets.Any(path=>!store.known.ContainsKey(path)))
                throw new IOException("选中的笔记已不在虚拟目录，请刷新后重试。");
            if (physical) targets = targets.Where(p=>!targets.Any(other=>NoteRemoval.Under(p,NoteFiles.RemovalFolder(other)))).ToArray();
            var plan = new NoteRemoval {Targets=targets, Revision=revision, Physical=physical};
            var rows = new List<Row>();
            var stamp = new StringBuilder();
            foreach (var path in targets)
            {
                if (!physical) continue;
                if (!File.Exists(path)) throw new IOException("原文件不存在或无法访问。可选择从虚拟目录移除。\n" + path);
                var doc = IsHtml(path) ? NoteFiles.Read(path) : null;
                if (doc==null) throw new IOException("只允许删除画布笔记。\n" + path);
                stamp.AppendLine(NoteFiles.Str(doc,"revision"));
                long size=0; int count=0;
                InspectBundle(path,stamp,ref size,ref count);
                var folder = NoteFiles.RemovalFolder(path);
                if (!NoteFiles.Occupied(folder)) folder=null;
                if (folder!=null)
                {
                    if (!Directory.Exists(folder)) throw new IOException("配套目录路径被同名文件占用。\n"+folder);
                    string other = Path.ChangeExtension(path,Paths.Equals(Path.GetExtension(path),".html")?".htm":".html");
                    if (File.Exists(other)) throw new IOException("存在同名 HTML 文件，无法判断配套目录归属。\n"+other);
                    InspectBundle(folder,stamp,ref size,ref count);
                }
                rows.Add(NoteFiles.Obj("path",path,"companion",folder,"size",size,"count",count));
            }
            plan.Files = rows.ToArray();
            plan.Stamp = NoteFiles.Hash(stamp.ToString());
            plan.References = new string[0];
            return plan;
        }

        internal static void FindReferences(NoteRemoval plan)
        {
            string[] others;
            using (NoteFiles.OpenSaveLock(Registry)) others=ForRemoval(plan.Revision).known.Keys.Where(p=>!plan.Includes(p)).ToArray();
            var refs = new List<string>();
            foreach (var path in others)
            {
                try { if (NoteFiles.ReferencesRemoval(path,plan.Includes)) refs.Add(path); }
                catch (Exception) { ++plan.Unchecked; }
            }
            plan.References=refs.ToArray();
        }

        private void WriteRemoval(RecentHtmlFiles recent, Dictionary<string,int> positions, byte[] original)
        {
            revision = Guid.NewGuid().ToString("N");
            Write();
            try { recent.SetLibraryPositions(positions); }
            catch { NoteFiles.WriteFile(Registry,original,true); throw; }
        }

        private static Exception FailedRemoval(Exception e, IEnumerable<string> failures)
        {
            var items = failures.ToArray();
            return new IOException(e.Message + (items.Length==0 ? "" : "\n以下项目未能自动回退，请检查原位置和 Windows 回收站。\n"+String.Join("\n",items)),e);
        }

        internal static string ApplyRemoval(NoteRemoval plan, RecentHtmlFiles recent)
        {
            if (plan.Physical && PlanRemoval(plan.Targets,plan.Revision,true).Stamp!=plan.Stamp)
                throw new IOException("确认期间笔记或配套目录发生了变化，请重新检查后再删除。");
            using (NoteFiles.OpenSaveLock(Registry))
            {
                var store=ForRemoval(plan.Revision);
                if (plan.Targets.Any(p=>!store.known.ContainsKey(p))) throw new IOException("笔记收录情况已经发生变化，请刷新后重试。");
                var original=File.ReadAllBytes(Registry);
                plan.Original=NoteFiles.Json.Serialize(store.state);
                plan.Removed=store.known.Where(k=>plan.Includes(k.Key)).ToDictionary(k=>k.Key,k=>k.Value,Paths);
                var list=recent.ReadStored();
                plan.Positions=list.Where(plan.Includes).ToDictionary(p=>p,p=>Array.IndexOf(list,p),Paths);
                foreach (var p in plan.Removed.Keys) store.known.Remove(p);
                var state=store.state;
                state["paths"]=Entries<string>(state,"paths").Where(p=>!plan.Includes(p)).ToArray();
                state["notes"]=Entries<Row>(state,"notes").Where(n=>!plan.Includes(NoteFiles.Str(n,"path"))).ToArray();
                foreach (var order in Entries<Row>(state,"orders"))
                    order["items"]=Entries<string>(order,"items").Where(id=>!id.StartsWith("n:") || !plan.Includes(id.Substring(2))).ToArray();
                var moved = new List<string>();
                try
                {
                    foreach (var row in plan.Files)
                        foreach (var path in new[]{NoteFiles.Str(row,"path"),NoteFiles.Str(row,"companion")})
                        {
                            if (path==null) continue;
                            if (NoteFiles.HasOpenNote!=null && NoteFiles.HasOpenNote(path)) throw new IOException("请先关闭笔记。\n"+path);
                            plan.Tokens[path]=SystemNoteBin.Recycle(path);
                            moved.Add(path);
                        }
                    store.WriteRemoval(recent,plan.Positions.Keys.ToDictionary(p=>p,p=>-1,Paths),original);
                    return store.revision;
                }
                catch (Exception e)
                {
                    var failed=new List<string>();
                    moved.Reverse();
                    foreach (string path in moved)
                        try { SystemNoteBin.Restore(plan.Tokens[path],path); }
                        catch (Exception rollback) { failed.Add(path + "  " + rollback.Message); }
                    plan.Release();
                    throw FailedRemoval(e,failed);
                }
            }
        }

        private static bool Conflicting(NoteRemoval plan,string from,string path)
        {
            var folder=NoteFiles.RemovalFolder(path);
            if (!Directory.Exists(Path.GetDirectoryName(path)) || !IsHtml(path) ||
                NoteFiles.Occupied(path) || NoteFiles.Occupied(folder)) return true;
            if (!Paths.Equals(from,path) && plan.Targets.Any(p=>Paths.Equals(p,path) || NoteRemoval.Under(path,NoteFiles.RemovalFolder(p)))) return true;
            return plan.Dest.Values.Any(other=>Paths.Equals(other,path)||Paths.Equals(other,folder)
                ||NoteRemoval.Under(path,other) || NoteRemoval.Under(other,folder));
        }

        // Older operations keep a snapshot of manual order, aliases and
        // memberships. A later undo must not roll a recovered filename back.
        internal static void UpdateEarlierSnapshots(IEnumerable<NoteRemoval> earlier, NoteRemoval restored)
        {
            var changes=restored.Removed.Keys.Where(p=>!Paths.Equals(p,restored.Map(p))).ToArray();
            if (changes.Length==0) return;
            foreach (var action in earlier)
            {
                var original=NoteFiles.Json.Deserialize<Row>(action.Original);
                foreach (var path in changes)
                    if (!action.Removed.ContainsKey(path)) ReassignMetadata(original,path,restored.Map(path));
                action.Original=NoteFiles.Json.Serialize(original);
            }
        }

        internal static string RestoreRemoval(NoteRemoval plan,string revision,RecentHtmlFiles recent,Func<string,string> choose)
        {
            using (NoteFiles.OpenSaveLock(Registry)) ForRemoval(revision);
            if (plan.Tokens.Values.Any(token=>!SystemNoteBin.Exists(token)))
                throw new IOException("未找到完整的回收项。请检查 Windows 回收站是否已清空或文件已被手动恢复。");
            plan.Dest.Clear();
            foreach (var row in plan.Files)
            {
                var source=NoteFiles.Str(row,"path");
                var target=source;
                if (Conflicting(plan,source,target))
                {
                    target=choose(source);
                    if (String.IsNullOrWhiteSpace(target)) return null;
                    target=Path.GetFullPath(target);
                    if (Conflicting(plan,source,target))
                        throw new IOException("该位置不可用或存在同名文件、配套目录。请再次撤销并选择空闲位置。");
                }
                plan.Dest[source]=target;
                var folder=NoteFiles.Str(row,"companion");
                if (folder!=null) plan.Dest[folder]=NoteFiles.RemovalFolder(target);
            }
            using (NoteFiles.OpenSaveLock(Registry))
            {
                var store=ForRemoval(revision);
                var original=File.ReadAllBytes(Registry);
                if (plan.Physical && plan.Removed.Keys.Any(p=>store.known.ContainsKey(plan.Map(p)) && !Paths.Equals(p,plan.Map(p))))
                    throw new IOException("所选恢复位置已被另一条笔记记录占用，请重新选择。");
                var restored=new List<string>();
                var originalNotes=new Dictionary<string,byte[]>(Paths);
                try
                {
                    foreach (var row in plan.Files)
                    {
                        var path=NoteFiles.Str(row,"path");
                        var folder=NoteFiles.Str(row,"companion");
                        foreach (var source in new[]{folder,path})
                        {
                            if (source==null) continue;
                            SystemNoteBin.Restore(plan.Tokens[source],plan.Dest[source]);
                            restored.Add(source);
                        }
                        var target=plan.Dest[path];
                        if (!Paths.Equals(path,target))
                        {
                            originalNotes[target]=File.ReadAllBytes(target);
                            NoteFiles.RebaseRestored(path,target,folder!=null);
                        }
                    }
                    store.state=NoteFiles.Json.Deserialize<Row>(plan.Original);
                    foreach (var row in plan.Removed)
                    {
                        var target=plan.Map(row.Key);
                        Row fresh;
                        bool reopened=store.known.TryGetValue(row.Key,out fresh);
                        store.known[row.Key]=row.Value;
                        if (Paths.Equals(row.Key,target))
                        {
                            if (reopened) store.known[row.Key]=fresh;
                        }
                        else
                        {
                            store.Relocate(row.Key,target);
                            if (reopened) store.known[row.Key]=fresh;
                        }
                    }
                    store.WriteRemoval(recent,plan.Positions.ToDictionary(pair=>plan.Map(pair.Key),pair=>pair.Value,Paths),original);
                    plan.Release();
                    return store.revision;
                }
                catch(Exception e)
                {
                    var errors=new List<string>();
                    foreach (var pair in originalNotes)
                        try { NoteFiles.WriteFile(pair.Key,pair.Value,true); }
                        catch (Exception rollback) { errors.Add(pair.Key+"  "+rollback.Message); }
                    restored.Reverse();
                    foreach (var path in restored)
                        try { plan.Tokens[path]=SystemNoteBin.Recycle(plan.Dest[path]); }
                        catch(Exception rollback) { errors.Add(plan.Dest[path]+"  "+rollback.Message); }
                    throw FailedRemoval(e,errors);
                }
            }
        }
    }

    internal sealed partial class NoteWindow
    {
        private readonly List<NoteRemoval> removedNotes=new List<NoteRemoval>();
        private NoteRemoval removalPreview;
        private static string[] RemovalPaths(Row args)
        {
            var items=NoteFiles.Get(args,"paths") as System.Collections.IList;
            return items==null ? new string[0] : items.OfType<string>().Select(Path.GetFullPath).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        }
        private NoteWindow[] OpenForRemoval(NoteRemoval plan)
        {
            return host.Workspace.TabContents.OfType<NoteWindow>().Where(t=>!t.IsDisposed && plan.Includes(t.DocumentPath)).ToArray();
        }
        private async Task<Row> PreviewRemoval(string[] paths,string revision)
        {
            removalPreview=null;
            var plan=await Task.Run(()=>NoteLibrary.PlanRemoval(paths,revision,true));
            var opened=OpenForRemoval(plan);
            removalPreview=plan;
            if (opened.Length>0)
                return NoteFiles.Obj("open",opened.Select(t=>t.DocumentPath).ToArray(),"self",opened.Contains(this),"token",plan.Id);
            await Task.Run(()=>NoteLibrary.FindReferences(plan));
            return NoteFiles.Obj("token",plan.Id,"files",plan.Files,"references",plan.References,"unchecked",plan.Unchecked,
                "nested",plan.Targets.Length!=paths.Length);
        }
        private NoteRemoval TakePlan(Row args)
        {
            var plan=removalPreview;
            removalPreview=null;
            if (plan==null || plan.Id!=NoteFiles.Str(args,"token") || plan.Revision!=NoteFiles.Str(args,"revision"))
                throw new IOException("删除预览已失效，请重新核对。");
            return plan;
        }
        private async Task<Row> CloseRemovalTargets(NoteRemoval plan)
        {
            var editors=OpenForRemoval(plan);
            if (editors.Contains(this))
            {
                host.ShowHome();
                var home=host.Workspace.ActiveContent as NoteWindow;
                if (home==null || home==this) throw new IOException("请从首页重新操作。");
                for (var i=0;i<100&&!home.editorReady&&!home.IsDisposed;i++) await Task.Delay(50);
                if (!home.editorReady || home.IsDisposed) throw new IOException("首页尚未就绪，请在首页重新操作。");
                home.LibraryEvent(new { @event="libraryRemoveInHome", paths=plan.Targets });
                return NoteFiles.Obj("forwarded",true);
            }
            bool approved=await host.Workspace.CloseForRemoval(editors);
            return NoteFiles.Obj("cancelled",!approved);
        }
        private string ChooseRecoveryPath(string path)
        {
            using (var dlg=new SaveFileDialog {
                Title="原位置不可用，请选择新的恢复名称或位置（不会覆盖现有文件）",
                Filter="画布笔记 (*.html;*.htm)|*.html;*.htm", DefaultExt="html", AddExtension=true,
                InitialDirectory=Path.GetDirectoryName(path), FileName=Path.GetFileNameWithoutExtension(path)+"-恢复"+Path.GetExtension(path),
                OverwritePrompt=false, CheckPathExists=true, RestoreDirectory=true })
            {
                while(dlg.ShowDialog(this)==DialogResult.OK)
                {
                    var dest=dlg.FileName;
                    if (!NoteFiles.Occupied(dest) && !NoteFiles.Occupied(NoteFiles.RemovalFolder(dest))) return dest;
                    MessageBox.Show(this,"此处已有同名文件或配套目录，请另选名称或位置。\n"+dest,"恢复笔记");
                }
            }
            return null;
        }
        private object LibraryTrashDispatch(string method,Row args)
        {
            var revision=NoteFiles.Str(args,"revision");
            if (host.Workspace.IsConfirmingClose) throw new IOException("请先完成关闭确认。");
            switch(method)
            {
                case "libraryPlanRemoval": return PreviewRemoval(RemovalPaths(args),revision);
                case "libraryCloseForRemoval": return CloseRemovalTargets(TakePlan(args));
                case "libraryApplyRemoval":
                    var plan=Object.Equals(NoteFiles.Get(args,"physical"),true) ? TakePlan(args) :
                        NoteLibrary.PlanRemoval(RemovalPaths(args),revision,false);
                    if (plan.Physical && OpenForRemoval(plan).Length>0) throw new IOException("笔记已经打开，请重新检查后再删除。");
                    var next=NoteLibrary.ApplyRemoval(plan,host.Recent);
                    if (removedNotes.Count==0) Disposed+=delegate { foreach(var item in removedNotes)item.Release(); removedNotes.Clear(); };
                    removedNotes.Add(plan);
                    if(removedNotes.Count>60){ removedNotes[0].Release(); removedNotes.RemoveAt(0); }
                    host.LibraryChanged(this,null,null);
                    return NoteFiles.Obj("id",plan.Id,"revision",next,"paths",plan.Targets);
                case "libraryRestoreRemoval":
                    var action=removedNotes.FirstOrDefault(a=>a.Id==NoteFiles.Str(args,"id"));
                    if (action==null) throw new IOException("撤销记录已经失效。请检查 Windows 回收站。");
                    var restored=NoteLibrary.RestoreRemoval(action,revision,host.Recent,ChooseRecoveryPath);
                    if (restored==null) return NoteFiles.Obj("cancelled",true);
                    NoteLibrary.UpdateEarlierSnapshots(removedNotes.TakeWhile(a=>a!=action),action);
                    removedNotes.Remove(action);
                    host.LibraryChanged(this,null,null);
                    return NoteFiles.Obj("revision",restored,"paths",action.Targets.Select(action.Map).ToArray(),
                        "previous",action.Targets,"changes",action.Removed.Keys.Where(p=>p!=action.Map(p)).Select(p=>NoteFiles.Obj("from",p,"to",action.Map(p))).ToArray());
                default: throw new InvalidOperationException("未知的目录操作。");
            }
        }
    }
}
