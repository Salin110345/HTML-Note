using System;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace HtmlNotes
{
    internal sealed partial class NoteWindow
    {
        // The review panel lives in this WebView. It does not open, scan or
        // retain feedback from any other document, including adjacent tabs.
        private object ReviewDispatch(string method, Row args)
        {
            if (method != "reviewExport") throw new InvalidOperationException("只能管理当前笔记的批注。");
            using (var dlg = new SaveFileDialog {
                Title = "导出当前笔记的批注清单",
                Filter = "Markdown (*.md)|*.md",
                FileName = "批注清单_" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".md",
                OverwritePrompt = true, DefaultExt = "md", RestoreDirectory = true
            }) {
                if (dlg.ShowDialog(this) != DialogResult.OK) return null;
                if (!String.Equals(Path.GetExtension(dlg.FileName), ".md", StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请使用 .md 扩展名");
                File.WriteAllText(dlg.FileName, NoteFiles.Str(args,"text"), new UTF8Encoding(false));
                return dlg.FileName;
            }
        }
    }
}
