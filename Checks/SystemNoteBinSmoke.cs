using System;
using System.IO;
using HtmlNotes;

namespace HtmlNotes
{
    // Fault probes confined to the test executable. No system policies or
    // disk quotas are changed to emulate an unsupported drive or a full disk.
    internal static partial class SystemNoteBin
    {
        internal static void FakeDisk(DriveType drive, string format, long bytes)
        {
            RequireStorage(drive,format,bytes);
        }

        internal static bool VetoPermanent()
        {
            return new Progress().PreDeleteItem(0,null)<0;
        }

        internal static void LostSource(string path,string moved)
        {
            var guard = new Protection(path);
            try { File.Move(path,moved); }
            finally { guard.Release(false); }
        }

        internal static bool TestForget(string token)
        {
            Entry onlyThisFixture=entries[token];
            try
            {
                Forget(token);
                Forget(token);
                return !Exists(token) && Identity(onlyThisFixture.BinPath)==onlyThisFixture.Id;
            }
            finally { entries[token]=onlyThisFixture; }
        }
    }
}

internal static class SystemNoteBinSmoke
{
    static void Check(bool ok, string test)
    {
        if (!ok) throw new Exception(test);
        Console.WriteLine("PASS " + test);
    }

    static void ExpectedFailure(Action action,string test)
    {
        try { action(); }
        catch(IOException) { Check(true,test);return; }
        throw new Exception(test);
    }

    [STAThread]
    public static int Main()
    {
        Console.OutputEncoding=System.Text.Encoding.UTF8;
        string root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"样例-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        string path=Path.Combine(root,"单项.html"),dir=Path.Combine(root,"单项-HTML");
        try
        {
            File.WriteAllText(path,"测试文件 A");
            ExpectedFailure(()=>SystemNoteBin.FakeDisk(DriveType.Fixed,"NTFS",0),"Full disk preflight (simulation)");
            ExpectedFailure(()=>SystemNoteBin.FakeDisk(DriveType.Fixed,"exFAT",4000000),"Unsupported volume (simulation)");
            ExpectedFailure(()=>SystemNoteBin.FakeDisk(DriveType.Network,"NTFS",4000000),"Network volume (simulation)");
            Check(SystemNoteBin.VetoPermanent(),"Veto a Shell operation without the recycle flag");
            using (var held=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read))
                ExpectedFailure(()=>SystemNoteBin.Recycle(path),"Sharing violation stops before recycle");
            Check(File.ReadAllText(path)=="测试文件 A","Locked file intact");
            string moved=Path.Combine(root,"保护回滚样例.html");
            File.WriteAllText(moved,"保护成功");
            SystemNoteBin.LostSource(moved,Path.Combine(root,"已移动样例.html"));
            Check(File.ReadAllText(moved)=="保护成功","Recover missing source without touching any real bin entry");
            string unrelated=Path.Combine(root,"单项_files");
            Directory.CreateDirectory(unrelated);
            File.WriteAllText(Path.Combine(unrelated,"style.css"),"body{}");
            string token=SystemNoteBin.Recycle(path);
            Check(File.ReadAllText(Path.Combine(unrelated,"style.css"))=="body{}","Do not recycle adjacent webpage resources");
            Check(!File.Exists(path)&&SystemNoteBin.Exists(token)&&!SystemNoteBin.Exists("bad"),"Only returned token resolves");
            Check(SystemNoteBin.TestForget(token),"Expiring history releases the token only, not the recycled file");
            File.WriteAllText(path,"测试文件 B");
            bool refused=false;
            try{SystemNoteBin.Restore(token,path);}catch(IOException){refused=true;}
            Check(refused&&File.ReadAllText(path)=="测试文件 B"&&SystemNoteBin.Exists(token),"Do not overwrite");
            string next=SystemNoteBin.Recycle(path);
            SystemNoteBin.Restore(token,path);
            Check(!SystemNoteBin.Exists(token)&&SystemNoteBin.Exists(next)&&File.ReadAllText(path)=="测试文件 A","Restore exact item with repeated file name");
            string other=Path.Combine(root,"另选位置");
            Directory.CreateDirectory(other);
            string alternate=Path.Combine(other,"新名称.html");
            SystemNoteBin.Restore(next,alternate);
            Check(!SystemNoteBin.Exists(next)&&File.ReadAllText(alternate)=="测试文件 B","Restore with custom name and directory");
            Directory.CreateDirectory(Path.Combine(dir,"图片"));
            Directory.CreateDirectory(Path.Combine(dir,"空文件夹"));
            File.WriteAllText(Path.Combine(dir,"图片","一.txt"),"目录内文件");
            string locked=Path.Combine(dir,"只读附件.txt");
            File.WriteAllText(locked,"测试");
            File.SetAttributes(locked,FileAttributes.ReadOnly);
            try { ExpectedFailure(()=>SystemNoteBin.Recycle(dir),"Read-only descendant vetoes entire tree"); }
            finally { File.SetAttributes(locked,FileAttributes.Normal); }
            Check(File.ReadAllText(locked)=="测试"&&File.ReadAllText(Path.Combine(dir,"图片","一.txt"))=="目录内文件","Folder original untouched on failed protection");
            token=SystemNoteBin.Recycle(dir);
            Check(!Directory.Exists(dir)&&SystemNoteBin.Exists(token),"Folder in bin");
            string target=Path.Combine(other,"新名称-HTML");
            ExpectedFailure(()=>SystemNoteBin.Restore(token,unrelated),"Refuse merging into existing directory");
            SystemNoteBin.Restore(token,target);
            Check(!SystemNoteBin.Exists(token)&&File.ReadAllText(Path.Combine(target,"图片","一.txt"))=="目录内文件"&&Directory.Exists(Path.Combine(target,"空文件夹")),"Folder restored");
            Check(Directory.GetFileSystemEntries(root,".笔记改名-*").Length==0,"Temporary protection removed");
            return 0;
        }
        catch(Exception error){Console.Error.WriteLine(error);return 1;}
    }
}
