using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    // Ownership comes only from native file creation. A path in a canvas object,
    // pasted JSON or a direct attachment is never permission to move a file.
    private sealed class DraftLedger
    {
        internal readonly HashSet<string> CreatedMarkdown = new HashSet<string>(FileComparer);
        internal readonly Dictionary<string, string> Pictures = new Dictionary<string, string>(FileComparer);
        internal readonly HashSet<string> Accepted = new HashSet<string>(FileComparer);
        internal bool Pending;
    }

    private static readonly Dictionary<IntPtr, DraftLedger> DraftLedgers = new Dictionary<IntPtr, DraftLedger>();

    private static DraftLedger Ledger(IntPtr owner)
    {
        DraftLedger state;
        if (!DraftLedgers.TryGetValue(owner, out state)) DraftLedgers.Add(owner, state = new DraftLedger());
        return state;
    }

    private static bool HasPendingDraftRecovery(IntPtr owner)
    {
        lock (DraftCopyRoots)
        {
            DraftLedger state;
            return DraftLedgers.TryGetValue(owner, out state) && state.Pending;
        }
    }

    private static void RememberDraftMarkdown(IntPtr owner, string file)
    {
        lock (DraftCopyRoots) Ledger(owner).CreatedMarkdown.Add(file);
    }

    private static void RememberPastedPicture(IntPtr owner, string file)
    {
        RegisterBundlePicture(file);
        lock (DraftCopyRoots) Ledger(owner).Pictures[file] = BundleHash(file, "image");
    }

    internal static void RebaseDraftPictures(IntPtr owner, string previous, string next)
    {
        lock (DraftCopyRoots)
        {
            DraftLedger state;
            if (!DraftLedgers.TryGetValue(owner, out state)) return;
            var prefix = CompanionPath(previous) + Path.DirectorySeparatorChar;
            foreach (var item in state.Pictures.ToList())
            {
                if (!item.Key.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                var file = CompanionPath(next) + item.Key.Substring(prefix.Length - 1);
                state.Pictures.Remove(item.Key);
                state.Pictures[file] = item.Value;
            }
        }
    }

    private static string UnsavedBin(string kind)
    {
        var root = Path.Combine(InitialSaveDirectory, BinName);
        CheckDirectory(root);
        var bin = Path.Combine(root, "未保存笔记");
        CheckDirectory(bin);
        return Path.Combine(bin, AssetType(kind));
    }

    // The staging list includes a copied note's whole companion tree. Recycle
    // each top-level file once. The bundle mover handles its descendants.
    private static IEnumerable<string> StagedRoots(IntPtr owner)
    {
        string path;
        if (!DraftCopyRoots.TryGetValue(owner, out path)) yield break;
        var root = CompanionPath(path);
        CheckDirectory(root);
        foreach (var file in DraftCopyFiles[owner])
        {
            if (!File.Exists(file)) continue;
            var parent = Path.GetDirectoryName(file);
            if (!FileComparer.Equals(Path.GetDirectoryName(parent), root)) continue;
            CheckDirectory(parent);
            if (FileComparer.Equals(Path.GetFileName(parent), AssetType(AttachmentKind(file)))) yield return file;
        }
    }

    // Only a completed whole-note save can consume a draft. The incoming model
    // still contains the original temporary paths and clipboard tokens.
    internal static void CommitDraftAssets(IntPtr owner, Data source, string destination, string previous = null)
    {
        if (owner == IntPtr.Zero || source == null) return;
        lock (DraftCopyRoots)
        {
            var state = Ledger(owner);
            if (String.IsNullOrEmpty(previous))
            {
                foreach (var item in AssetAttachments(source))
                {
                    var token = Str(item, "pendingData");
                    var file = Str(item, "ref");
                    if (!String.IsNullOrEmpty(token)) state.Accepted.Add(token);
                    // Native draft refs are already absolute. Do not try to
                    // normalize an arbitrary direct link after a successful save.
                    if (!String.IsNullOrEmpty(file)) state.Accepted.Add(file);
                }
            }
        }
        try
        {
            SettleDraftAssets(owner, previous);
            ReleaseDraftImages(owner);
        }
        catch (Exception error)
        {
            // The destination already exists. Don't report a failed save or
            // destroy the remaining drafts. Closing will retry the cleanup.
            MessageBox.Show("已另存到 " + destination + "。部分草稿附件未完成回收，已保留，关闭时会重试。" +
                Environment.NewLine + error.Message, "HTML 笔记", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    internal static void SettleDraftAssets(IntPtr owner, string notePath)
    {
        if (owner == IntPtr.Zero) return;
        lock (DraftCopyRoots)
        {
            var state = Ledger(owner);
            state.Pending = true;
            // Check open child notes before moving any files. A blocked close
            // must leave the other draft components available to the editor.
            var transferredPictures = new HashSet<string>(FileComparer);
            foreach (var file in StagedRoots(owner).Concat(state.CreatedMarkdown).Distinct(FileComparer))
            {
                if (!File.Exists(file)) continue;
                var kind = AttachmentKind(file);
                if (!state.Accepted.Contains(file))
                {
                    CheckDirectory(Path.GetDirectoryName(file));
                    CheckAssetFile(file);
                    using (File.Open(file, FileMode.Open, FileAccess.Read, FileShare.None)) { }
                }
                if (kind == "html")
                {
                    CheckOpenNotes(file);
                    CheckOpenNotes(CompanionPath(file));
                }
                if (kind == "markdown" && state.Pictures.Count > 0 && state.Accepted.Contains(file))
                    transferredPictures.UnionWith(RegisteredPicturePaths(file));
            }
            foreach (var item in state.Pictures.ToArray())
            {
                var file = item.Key;
                if (File.Exists(file))
                {
                    CheckDirectory(Path.GetDirectoryName(file));
                    CheckAssetFile(file);
                    // A sibling Markdown may have saved the picture, even from
                    // another tab. Never move an edited/replaced image.
                    if (item.Value != null && item.Value == BundleHash(file, "image"))
                    {
                        if (!MarkdownUsesPicture(file))
                        {
                            var bin = String.IsNullOrEmpty(notePath) ? UnsavedBin("image") : AssetDirectory(notePath, "image", true);
                            RecycleLooseFile(bin, file, "image");
                        }
                        else if (transferredPictures.Contains(file))
                        {
                            // Pasted into a staged Markdown after its initial
                            // copy. Clean the temporary image only after save.
                            RecordDraftCopies(owner, new[] { file });
                        }
                    }
                }
                state.Pictures.Remove(file);
            }

            lock (DraftImages)
            {
                List<string> tokens;
                if (DraftImageOwners.TryGetValue(owner, out tokens))
                {
                    foreach (var token in tokens)
                    {
                        if (state.Accepted.Contains(token)) continue;
                        var image = DraftImages[token];
                        var directory = AssetDirectory(CopyTarget(null, owner), "image", false);
                        Directory.CreateDirectory(directory);
                        var file = Path.Combine(directory, token + image.Extension);
                        WriteFile(file, image.Data, false);
                        RecordDraftCopies(owner, new[] { file });
                        state.Accepted.Add(token);
                    }
                }
            }

            foreach (var file in StagedRoots(owner).Concat(state.CreatedMarkdown).Distinct(FileComparer).ToList())
            {
                if (state.Accepted.Contains(file) || !File.Exists(file)) continue;
                var kind = AttachmentKind(file);
                CheckDirectory(Path.GetDirectoryName(file));
                CheckAssetFile(file);
                RecycleLooseFile(UnsavedBin(kind), file, kind);
            }
            DraftLedgers.Remove(owner);
        }
    }
}
