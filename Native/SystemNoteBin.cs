using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace HtmlNotes
{
    // Windows 8+ Shell. Each token identifies exactly the IShellItem returned
    // by PostDeleteItem, never an item found by searching the Recycle Bin.
    internal static partial class SystemNoteBin
    {
        private static readonly Guid ItemIID = typeof(IShellItem).GUID;
        private const uint RecycleOnDelete = 0x00080000, EarlyFailure = 0x00100000;
        private const uint Silent = 4, NoConfirmation = 16, NoErrorUI = 0x400, NoConnectedElements = 0x2000;
        private const uint NoCopyHooks = 0x00800000, RenameOnCollision = 8, RecycleIfPossible = 0x80;
        private const int Cancelled = unchecked((int)0x800704c7);
        private const uint ShellFileSystemPath = 0x80058000;

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler();
            void GetParent();
            void GetDisplayName(uint format, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        }

        [ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileOperation
        {
            void Advise();
            void Unadvise();
            void SetOperationFlags(uint flags);
            void SetProgressMessage();
            void SetProgressDialog();
            void SetProperties();
            void SetOwnerWindow();
            void ApplyPropertiesToItem();
            void ApplyPropertiesToItems();
            void RenameItem();
            void RenameItems();
            void MoveItem(IShellItem source, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string newName, IProgress sink);
            void MoveItems();
            void CopyItem();
            void CopyItems();
            void DeleteItem(IShellItem source, IProgress sink);
            void DeleteItems();
            void NewItem();
            [PreserveSig] int PerformOperations();
            void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
        }

        [ComVisible(true), Guid("04B0F1A7-9490-44BC-96E1-4296A31252E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IProgress
        {
            [PreserveSig] int StartOperations();
            [PreserveSig] int FinishOperations(int result);
            [PreserveSig] int PreRenameItem(uint flags, IntPtr item, IntPtr name);
            [PreserveSig] int PostRenameItem(uint flags, IntPtr item, IntPtr name, int hr, IntPtr created);
            [PreserveSig] int PreMoveItem(uint flags, IntPtr item, IntPtr folder, IntPtr name);
            [PreserveSig] int PostMoveItem(uint flags, IntPtr item, IntPtr folder, IntPtr name, int hr, IShellItem created);
            [PreserveSig] int PreCopyItem(uint flags, IntPtr item, IntPtr folder, IntPtr name);
            [PreserveSig] int PostCopyItem(uint flags, IntPtr item, IntPtr folder, IntPtr name, int hr, IntPtr created);
            [PreserveSig] int PreDeleteItem(uint flags, IShellItem item);
            [PreserveSig] int PostDeleteItem(uint flags, IntPtr item, int hr, IShellItem created);
            [PreserveSig] int PreNewItem(uint flags, IntPtr folder, IntPtr name);
            [PreserveSig] int PostNewItem(uint flags, IntPtr folder, IntPtr name, IntPtr template, uint attrs, int hr, IntPtr created);
            [PreserveSig] int UpdateProgress(uint total, uint completed);
            [PreserveSig] int ResetTimer();
            [PreserveSig] int PauseTimer();
            [PreserveSig] int ResumeTimer();
        }

        [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
        private sealed class Progress : IProgress
        {
            internal string SourcePath, SourceId, TargetPath, OutputPath;
            internal IShellItem Recycled;
            internal int Result = Cancelled;
            internal Exception Error;
            public int StartOperations(){return 0;}
            public int FinishOperations(int result){return 0;}
            public int PreRenameItem(uint flags, IntPtr item, IntPtr name){return 0;}
            public int PostRenameItem(uint flags, IntPtr item, IntPtr name, int hr, IntPtr created){return 0;}
            public int PreCopyItem(uint flags, IntPtr item, IntPtr folder, IntPtr name){return 0;}
            public int PostCopyItem(uint flags, IntPtr item, IntPtr folder, IntPtr name, int hr, IntPtr created){return 0;}
            public int PreNewItem(uint flags, IntPtr folder, IntPtr name){return 0;}
            public int PostNewItem(uint flags, IntPtr folder, IntPtr name, IntPtr template, uint attrs, int hr, IntPtr created){return 0;}
            public int UpdateProgress(uint total, uint completed){return 0;}
            public int ResetTimer(){return 0;}
            public int PauseTimer(){return 0;}
            public int ResumeTimer(){return 0;}

            public int PreDeleteItem(uint flags, IShellItem item)
            {
                try
                {
                    if (TargetPath != null || (flags & RecycleIfPossible) == 0 ||
                        !String.Equals(Name(item), SourcePath, StringComparison.OrdinalIgnoreCase) ||
                        Identity(SourcePath) != SourceId)
                        throw new IOException("Windows 无法将此项安全送入回收站，已取消删除。");
                    return 0;
                }
                catch (Exception error) { Error = error; return Cancelled; }
            }

            public int PostDeleteItem(uint flags, IntPtr item, int hr, IShellItem created)
            {
                Result = hr;
                Recycled = created;
                return 0;
            }

            public int PreMoveItem(uint flags, IntPtr item, IntPtr folder, IntPtr name)
            {
                try { RequireAbsent(TargetPath); return 0; }
                catch (Exception error) { Error = error; return Cancelled; }
            }

            public int PostMoveItem(uint flags, IntPtr item, IntPtr folder, IntPtr name, int hr, IShellItem created)
            {
                Result = hr;
                try { if (created != null) OutputPath = Name(created); }
                catch (Exception error) { Error = error; }
                return 0;
            }
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, PreserveSig = false)]
        private static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, out IShellItem item);

        private static string Name(IShellItem item)
        {
            string value;
            item.GetDisplayName(ShellFileSystemPath, out value);
            return value;
        }

        private static IShellItem Parse(string path)
        {
            Guid id = ItemIID;
            IShellItem item;
            SHCreateItemFromParsingName(path, IntPtr.Zero, ref id, out item);
            return item;
        }

        private static void Execute(IShellItem source, Progress sink)
        {
            var op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09")));
            IShellItem destination = null;
            try
            {
                bool recycle = sink.TargetPath == null;
                op.SetOperationFlags(Silent | NoConfirmation | NoErrorUI | NoConnectedElements | NoCopyHooks |
                    EarlyFailure | (recycle ? RecycleOnDelete : RenameOnCollision));
                if (recycle) op.DeleteItem(source, sink);
                else
                {
                    destination = Parse(Path.GetDirectoryName(sink.TargetPath));
                    op.MoveItem(source, destination, Path.GetFileName(sink.TargetPath), sink);
                }
                int result = op.PerformOperations();
                if (sink.Error != null) throw sink.Error;
                if (sink.Result < 0 && sink.Result != Cancelled) Marshal.ThrowExceptionForHR(sink.Result);
                if (result < 0) Marshal.ThrowExceptionForHR(result);
                bool aborted;
                op.GetAnyOperationsAborted(out aborted);
                if (aborted || sink.Result < 0) throw new IOException("Windows 已取消回收站操作。");
            }
            finally
            {
                if (destination != null) Marshal.ReleaseComObject(destination);
                Marshal.ReleaseComObject(op);
            }
        }

        private static void RequireAbsent(string path)
        {
            try { File.GetAttributes(path); }
            catch (FileNotFoundException) { return; }
            throw new IOException("恢复位置已存在同名文件或文件夹，请重新选择。");
        }

        private static void RequireStorage(DriveType type, string format, long available)
        {
            if (type != DriveType.Fixed || !String.Equals(format,"NTFS",StringComparison.OrdinalIgnoreCase))
                throw new IOException("当前磁盘不支持安全回收，请使用本地固定 NTFS 磁盘。");
            if (available <= 0) throw new IOException("磁盘空间不足，无法进行安全回收或恢复。");
        }

        private static void CheckPath(string path, bool existing)
        {
            if (Thread.CurrentThread.GetApartmentState() != ApartmentState.STA)
                throw new InvalidOperationException("回收站操作需要在 STA 线程进行。");
            if (String.IsNullOrWhiteSpace(path) || path.Length < 4 || path[1] != ':' ||
                path[2] != '\\' || path.IndexOf(':', 2) >= 0 ||
                !String.Equals(Path.GetFullPath(path), path, StringComparison.OrdinalIgnoreCase) ||
                String.IsNullOrEmpty(Path.GetFileName(path)))
                throw new IOException("回收站仅支持本地磁盘上的完整路径。");
            var drive = new DriveInfo(Path.GetPathRoot(path));
            if (drive.DriveType != DriveType.Fixed || !drive.IsReady)
                throw new IOException("请使用可访问的本地固定磁盘。");
            RequireStorage(drive.DriveType,drive.DriveFormat,drive.AvailableFreeSpace);
            for (var p = existing ? path : Path.GetDirectoryName(path); p != null; p = Path.GetDirectoryName(p))
            {
                if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("不支持回收或恢复链接、挂载点及其下的文件。");
                if (String.Equals(Path.GetFileName(p), "$Recycle.Bin", StringComparison.OrdinalIgnoreCase))
                    throw new IOException("不能直接在回收站目录中操作。");
            }
        }

        [DllImport("kernel32.dll", EntryPoint="CreateHardLinkW", CharSet=CharSet.Unicode, SetLastError=true)]
        private static extern bool Link(string link, string existing, IntPtr security);

        [DllImport("kernel32.dll", EntryPoint="CreateDirectoryW", CharSet=CharSet.Unicode, SetLastError=true)]
        private static extern bool MakeDirectory(string path, IntPtr security);

        // Hard links pin the same file data while the Shell decides whether
        // recycling is possible. There is no fallback to permanent deletion.
        private sealed class Protection
        {
            private readonly string source, copy;
            private readonly Dictionary<string,string> files = new Dictionary<string,string>();
            private readonly List<string> directories = new List<string>();
            private readonly bool isDirectory;

            internal Protection(string path)
            {
                source = path;
                copy = Path.Combine(Path.GetDirectoryName(path), ".笔记改名-回收保护-" + Guid.NewGuid().ToString("N"));
                isDirectory = Directory.Exists(path);
                RequireAbsent(copy);
                try { Pin(""); }
                catch { Release(false); throw; }
            }

            private void Pin(string relative)
            {
                string path = source + relative, dest = copy + relative;
                var attr = File.GetAttributes(path);
                if ((attr & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("配套目录包含链接或挂载点，不能安全回收。");
                if ((attr & FileAttributes.Directory) != 0)
                {
                    if (!MakeDirectory(dest, IntPtr.Zero))
                        throw new IOException("无法创建回收保护目录。", new System.ComponentModel.Win32Exception());
                    directories.Add(relative);
                    foreach (var child in Directory.EnumerateFileSystemEntries(path))
                        Pin(child.Substring(source.Length));
                }
                else
                {
                    if ((attr & FileAttributes.ReadOnly) != 0)
                        throw new IOException("请先解除只读属性后再回收。");
                    // Request DELETE access without altering the file. A sharing
                    // violation here must fail before we create a second name.
                    var id = Identity(path, 0x10000);
                    if (!Link(dest, path, IntPtr.Zero))
                        throw new IOException("无法建立同卷回收保护，原件未删除。", new System.ComponentModel.Win32Exception());
                    files.Add(relative,id);
                }
            }

            internal void Release(bool recycled)
            {
                if (!recycled && !File.Exists(source) && !Directory.Exists(source))
                {
                    if (isDirectory) Directory.Move(copy, source);
                    else File.Move(copy, source);
                    return;
                }
                // Remove only the individual links created by this instance.
                if (!recycled)
                    foreach (var relative in directories)
                        if (!Directory.Exists(source + relative)) Directory.CreateDirectory(source + relative);
                foreach (var link in files)
                {
                    string relative=link.Key;
                    if (Identity(copy+relative)!=link.Value)
                        throw new IOException("回收保护文件发生变化，请检查 " + copy);
                    if (!recycled && !File.Exists(source + relative)) File.Move(copy + relative,source + relative);
                    else if (recycled || Identity(source+relative)==link.Value) File.Delete(copy + relative);
                    else throw new IOException("原位置已有其他内容，保留保护文件于 " + copy);
                }
                for (int i=directories.Count-1; i>=0; --i) Directory.Delete(copy + directories[i], false);
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct FileInfoHandle
        {
            public uint Attributes, CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh,
                Serial, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
        }

        [DllImport("kernel32.dll", EntryPoint="CreateFileW", SetLastError=true, CharSet=CharSet.Unicode)]
        private static extern SafeFileHandle OpenFile(string path, uint access, uint share, IntPtr sa, uint creation, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError=true)]
        private static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfoHandle info);

        private static string Identity(string path, uint access=0)
        {
            FileInfoHandle info;
            using (var f=OpenFile(path, access, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero))
            {
                if (f.IsInvalid || !GetFileInformationByHandle(f, out info) || (info.Attributes & (uint)FileAttributes.ReparsePoint)!=0)
                    throw new IOException("无法核实回收项的文件标识。",new System.ComponentModel.Win32Exception());
                return info.Serial + "-" + info.IndexHigh + "-" + info.IndexLow + "-" + info.CreationHigh + "-" + info.CreationLow;
            }
        }

        private sealed class Entry
        {
            internal IShellItem Item;
            internal string Id, BinPath;
        }

        private static readonly Dictionary<string,Entry> entries = new Dictionary<string,Entry>();

        internal static string Recycle(string path)
        {
            CheckPath(path, true);
            string id = Identity(path, 0x10000);
            var source = Parse(path);
            var sink = new Progress { SourcePath = path, SourceId=id };
            bool success = false;
            try
            {
                var guard = new Protection(path);
                try
                {
                    Execute(source,sink);
                    if (sink.Recycled == null || File.Exists(path) || Directory.Exists(path))
                        throw new IOException("未收到 Windows 回收站条目，已停止删除。");
                    string binPath = Name(sink.Recycled);
                    if (Identity(binPath) != id) throw new IOException("Windows 返回的回收项不匹配。");
                    string token = Guid.NewGuid().ToString("N");
                    lock (entries) entries.Add(token, new Entry { Item=sink.Recycled, Id=id, BinPath=binPath });
                    success = true;
                    return token;
                }
                finally { guard.Release(success); }
            }
            finally { Marshal.ReleaseComObject(source); }
        }

        internal static bool Exists(string token)
        {
            Entry entry;
            lock (entries) if (token == null || !entries.TryGetValue(token, out entry)) return false;
            try { return Identity(entry.BinPath) == entry.Id; }
            catch (IOException) { return false; }
        }

        // Dropping an undo step only releases our reference to the Shell item.
        // Never delete a recycled file when pruning application history.
        internal static void Forget(string token)
        {
            if (token == null) return;
            lock (entries) entries.Remove(token);
        }

        internal static void Restore(string token, string fullTarget)
        {
            CheckPath(fullTarget,false);
            RequireAbsent(fullTarget);
            Entry entry;
            lock (entries)
                if (token==null || !entries.TryGetValue(token,out entry) || !Exists(token))
                    throw new IOException("找不到对应回收项，可能已清空回收站或已从系统恢复。");
            var sink=new Progress { TargetPath=fullTarget };
            Execute(entry.Item,sink);
            if(!String.Equals(sink.OutputPath,fullTarget,StringComparison.OrdinalIgnoreCase))
                throw new IOException("恢复路径与指定位置不一致。实际路径为 " + sink.OutputPath);
            if (!File.Exists(fullTarget)&&!Directory.Exists(fullTarget))throw new IOException("未能确认恢复结果。");
            Forget(token);
        }
    }
}
