using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class WindowsSmoke
{
    private const string EditText = "Windows 原文件写回验收";

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindowDpiAwarenessContext(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool AreDpiAwarenessContextsEqual(IntPtr first, IntPtr second);

    [STAThread]
    public static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Console.OutputEncoding = Encoding.UTF8;
        string scenario = args[0];
        string directory = args[1];
        var extensionCases = new Dictionary<string, string> {
            { "rotation", "Rotation" }, { "versions", "Versions" }, { "scaling", "Scaling" }, { "scale-grid", "ScaleGrid" }, { "scale-focus", "ScaleFocus" },
            { "container-title", "ContainerTitle" }, { "selection-actions", "SelectionActions" },
            { "adaptive-line", "AdaptiveLine" },
            { "interaction", "Interaction" }, { "fill", "Fill" }, { "brush", "Brush" }, { "sheet15", "Sheet15" },
            { "coverage", "Coverage" }, { "surface", "Surface" },
            { "exact-bounds", "ExactBounds" }, { "draw-memory", "DrawMemory" },
            { "palettes", "Palettes" }, { "color-editor", "ColorEditor" },
            { "line-label", "LineLabel" }, { "markdown-history", "MarkdownHistory" },
            { "containers", "Container" }, { "references", "Reference" },
            { "sheet-rules", "SheetRules" }, { "motion-settings", "MotionSettings" },
            { "elastic", "Elastic" }, { "motion", "Motion" }, { "layer-multi", "LayerMulti" }, { "timeline", "Timeline" }, { "time-track", "TimeTrack" }
        };
        bool webpage = scenario == "web" || scenario == "appearance-web";
        string path = Path.Combine(directory, webpage ? "互动 网页.html" :
            scenario == "canvas" ? "画布 交互.html" : scenario.StartsWith("layers", StringComparison.Ordinal) ? "图层 状态.html" :
            scenario == "layer-menu" ? "图层 菜单.html" : scenario == "recycle" ? "图层 回收.html" :
            scenario == "precision" ? "画布 定向吸附.html" : scenario == "object-properties" ? "画布 对象属性.html" :
            scenario == "text-font" ? "画布 文字字号.html" : scenario == "html-attachment" ? "画布 HTML 装载.html" :
            scenario == "clipboard" ? "粘贴验收.html" : scenario == "workspace" ? "标签 笔记.html" :
            scenario == "layer-drag" ? "整层拖动.html" : scenario == "shape-text" ? "图形文字.html" :
            scenario == "drop-layers" ? "拖入文件.html" :
            scenario == "rich-text" || scenario == "rich-reopen" ? "富文本验收.html" :
            scenario == "draw-input" ? "拖拽 鼠标.html" :
            scenario.StartsWith("appearance", StringComparison.Ordinal) ? "界面 偏好.html" : "验收 笔记.html");
        string profile = scenario.StartsWith("appearance", StringComparison.Ordinal) ? "appearance" : scenario;
        Environment.SetEnvironmentVariable("HTML_NOTES_PROFILE", Path.Combine(directory, "profile-" + profile));
        if (scenario == "managed-assets")
        {
            try { ManagedFilesSmoke.Run(directory); }
            catch (Exception e)
            {
                Console.Error.WriteLine(e.GetType().Name + " " + e.Message);
                Console.Error.WriteLine(e.StackTrace);
                Environment.ExitCode = 1;
            }
            return;
        }
        if (scenario=="python-inline") {
            path=Path.Combine(directory,"Python 装载.html");
            NoteFiles.SaveNew(path,NoteFiles.Get(NoteFiles.Create(),"note"),directory);
        }
        if (scenario=="review") {
            path=Path.Combine(directory,"review A.html");
            NoteFiles.SaveNew(path,NoteFiles.Get(NoteFiles.Create(),"note"),directory);
        }
        if (scenario == "note-rename") path = CreateRenameFixture(directory);
        if (scenario == "discard-tabs")
        {
            path = Path.Combine(directory, "关闭时的草稿甲.html");
            NoteFiles.SaveNew(path, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        }
        if (scenario == "reference-tabs")
        {
            path = Path.Combine(directory, "引用标签原件.html");
            NoteFiles.SaveNew(path, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        }
        if (extensionCases.ContainsKey(scenario))
        {
            path = Path.Combine(directory, scenario + ".html");
            NoteFiles.SaveNew(path, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        }
        if (scenario == "references")
        {
            var trash = Path.Combine(directory, "references-HTML", "回收站", "Markdown");
            Directory.CreateDirectory(trash);
            File.WriteAllText(Path.Combine(trash, "回收站1.md"), "原有回收文件");
        }
        if (scenario == "write")
        {
            var note = (Dictionary<string, object>)NoteFiles.Get(NoteFiles.Create(), "note");
            var firstPage = ((IList)NoteFiles.Get(note, "pages"))[0];
            var secondLayer = NoteFiles.Obj("id", "second-layer", "name", "第二层", "objects", new object[0]);
            var secondPage = NoteFiles.Obj("id", "second-page", "name", "另存验收页", "activeLayerId", "second-layer",
                "viewport", NoteFiles.Obj("x", 0, "y", 0, "zoom", 1), "layers", new[] { secondLayer });
            note["pages"] = new[] { firstPage, secondPage };
            NoteFiles.SaveNew(path, note, directory);
        }
        if (scenario == "canvas" || scenario == "draw-input" || scenario == "appearance" || scenario == "layers" ||
            scenario == "layer-menu" || scenario == "recycle" || scenario == "precision" || scenario == "object-properties" ||
            scenario == "text-font" || scenario == "html-attachment" || scenario == "clipboard" || scenario == "workspace" ||
            scenario == "layer-drag" || scenario == "shape-text" || scenario == "drop-layers" || scenario == "rich-text")
            NoteFiles.SaveNew(path, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        if (scenario == "recycle")
        {
            var downloads = Path.Combine(directory, "测试下载目录");
            Directory.CreateDirectory(downloads);
            Environment.SetEnvironmentVariable("HTML_NOTES_DOWNLOADS", downloads);
            File.WriteAllText(Path.Combine(downloads, "图层 回收-HTML-资料-待回收.html"), "keep existing download");
            using (var bitmap = new System.Drawing.Bitmap(8, 8))
                bitmap.Save(Path.Combine(directory, "回收 图片.png"), System.Drawing.Imaging.ImageFormat.Png);
        }
        if (webpage)
        {
            File.WriteAllText(Path.Combine(directory, "网页 样式.css"), "#result { color: rgb(23, 34, 45); }");
            File.WriteAllText(Path.Combine(directory, "网页 脚本.js"), "document.querySelector('#action').onclick = () => document.querySelector('#result').textContent = 'after';");
            File.WriteAllText(path, "<!doctype html><meta charset='utf-8'><title>互动网页验收</title><link rel='stylesheet' href='网页 样式.css'><script defer src='网页 脚本.js'></script><button id='action'>运行交互</button><span id='result'>before</span>");
        }
        if (scenario == "workspace")
        {
            var child = Path.Combine(NoteFiles.FilesDirectory, "目录 验收");
            Directory.CreateDirectory(child);
            File.WriteAllText(Path.Combine(child, "标签 网页.htm"), "<!doctype html><meta charset='utf-8'><h1 id='tab-fixture'>网页标签</h1>");
            File.WriteAllText(Path.Combine(child, "此文件应隐藏.txt"), "plain text");
        }

        var host = new HtmlNotes.WindowHost();
        var timer = new Timer { Interval = 80 };
        timer.Tick += async delegate {
            timer.Stop();
            try
            {
                var view = await WaitForView(host.Workspace);
                if (scenario == "write")
                {
                    await CheckDpi(view);
                    await CheckPanelPlacement(view);
                    await EditOriginal(view, path, directory);
                    await CheckSaveAs(view, path, directory);
                    await CaptureIfRequested(view);
                }
                else if(scenario=="python-inline")await PythonScenario(view,path,directory);
                else if(scenario=="review")await ReviewScenario(host,view,path,directory);
                else if (scenario == "reopen")
                {
                    await Wait(view, "document.querySelector('.text-object')?.textContent.includes(" + NoteFiles.Json.Serialize(EditText) + ")");
                    Console.WriteLine("PASS original note path reopened with saved text.");
                }
                else if (scenario == "canvas")
                    await CheckCanvas(host, view, directory);
                else if (scenario == "discard-tabs")
                    await CheckDiscardTabs(host, view, path, directory);
                else if (extensionCases.ContainsKey(scenario))
                {
                    var test = extensionCases[scenario] + "Smoke";
                    await Wait(view, "document.getElementById('document-name')?.textContent === " + NoteFiles.Json.Serialize(Path.GetFileName(path)));
                    if (scenario == "scale-focus")
                    {
                        // Run the animation assertion after the hidden WebView begins painting.
                        view.Focus();
                        await view.ExecuteScriptAsync("requestAnimationFrame(() => requestAnimationFrame(() => window.focusTestReady=true))");
                        await Wait(view, "window.focusTestReady");
                    }
                    await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, test + ".js")));
                    if (scenario == "references")
                    {
                        await Wait(view, "document.documentElement.dataset.referenceStage || document.documentElement.dataset.referenceSmoke");
                        var file = Path.Combine(directory, "references-HTML", "Markdown", "装载1.md");
                        if (File.Exists(file)) throw new Exception("Deleted attachment still in use.");
                        File.WriteAllText(file, "占用原序号");
                        await view.ExecuteScriptAsync("document.documentElement.dataset.referenceStage='occupied'");
                    }
                    await CheckScriptResult(view, Char.ToLowerInvariant(test[0]) + test.Substring(1), "pass");
                    if (scenario == "versions")
                    {
                        NoteFiles.FinishAssetSession(path);
                        var md = Path.Combine(directory, "versions-HTML", "Markdown", "装载1.md");
                        var replica = Path.Combine(directory, "历史副本-HTML", "Markdown", "装载1.md");
                        if(File.Exists(md) || !File.ReadAllText(replica).Contains("留在原文"))
                            throw new Exception("Unexpected live or exported Markdown");
                        if(Directory.Exists(Path.Combine(directory, "历史副本-HTML","History"))) throw new Exception("Copy inherited history");
                        var raw = await view.ExecuteScriptAsync("[...canvas.versions.graph.values()].find(n=>n.no===1).note.pages[0].layers[0].objects[0].attachment");
                        var obj = NoteFiles.Json.Deserialize<Dictionary<string,object>>(raw);
                        if(obj==null)throw new Exception("Missing attachment fixture");
                        NoteFiles.Dispatch("syncAssets",NoteFiles.Obj("before",new object[0],"after",new object[]{obj}),path,IntPtr.Zero);
                        if(!File.Exists(md)||!File.ReadAllText(md).Contains("留在原文"))throw new Exception("Cannot restore after reopening");
                        NoteFiles.FinishAssetSession(path);
                        if(File.Exists(md))throw new Exception("Discard should put the recovered asset back into the bin");
                    }
                    if (scenario == "motion") await CheckMotionPointer(view);
                    if (scenario == "interaction")
                    {
                        var info = HtmlNotes.NoteWindow.NoteLocation(path);
                        if (!File.Exists(info.FileName) || info.UseShellExecute ||
                            info.Arguments != "/select,\"" + Path.GetFullPath(path) + "\"")
                            throw new Exception("The folder button should select the active HTML in Explorer.");
                        try { HtmlNotes.NoteWindow.NoteLocation(null); throw new Exception("Unexpected draft path."); }
                        catch (InvalidOperationException expected) { if (expected.Message != "还未保存在本地") throw; }
                        Console.WriteLine("PASS native Explorer file selection request and draft guard.");
                    }
                    if (scenario == "interaction" || scenario == "fill")
                    {
                        await view.ExecuteScriptAsync("document.getElementById('save-file').click()");
                        await Wait(view, "document.getElementById('document-state').textContent === '已保存'");
                        var saved = SavedObjects(path).ToDictionary(o => NoteFiles.Str(o,"id"));
                        if (scenario == "fill" && (!Object.Equals(saved["tag"]["noFill"],true) ||
                            Math.Abs(Convert.ToDouble(saved["tag"]["fillOpacity"]) - .35) > .0001))
                            throw new Exception("Hollow frame lost its original paint.");
                        if (scenario == "interaction" && (Convert.ToDouble(saved["straight"]["strokeWidth"]) != 12 ||
                            Convert.ToDouble(saved["arrow"]["fontSize"]) != 34 || saved["free"].ContainsKey("strokeWidth")))
                            throw new Exception("Scaled pen or font changed during save.");
                        await view.ExecuteScriptAsync("canvas.setNote({...canvas.note, pages:" + NoteFiles.Json.Serialize(ReadPages(path)) + "})");
                        await Wait(view, scenario == "fill" ?
                            "canvas.items.get('tag').classList.contains('fill-hollow') && canvas.getObject('tag').fillOpacity===.35" :
                            "NoteLineStyle.width(canvas.getObject('straight'))===12 && NoteTypography.size(canvas.getObject('arrow'))===34");
                        Console.WriteLine("PASS Windows save/load " + scenario);
                    }
                    if (scenario == "adaptive-line")
                    {
                        await view.ExecuteScriptAsync("document.getElementById('save-file').click()");
                        await Wait(view, "document.getElementById('document-state').textContent === '已保存'");
                        var saved = SavedObjects(path).ToDictionary(o => NoteFiles.Str(o,"id"));
                        if (saved["auto"].ContainsKey("strokeWidth") || saved["auto"].ContainsKey("fontSize") ||
                            Convert.ToDouble(saved["fixed"]["strokeWidth"]) != 5.75 || Convert.ToDouble(saved["fixed"]["fontSize"]) != 27)
                            throw new Exception("Incorrect automatic or explicit sizes persisted in HTML.");
                        var savedPages = NoteFiles.Json.Serialize(ReadPages(path));
                        await view.ExecuteScriptAsync("canvas.setNote({...canvas.note, pages:" + savedPages + "})");
                        await Wait(view, "Math.abs(NoteLineStyle.width(canvas.getObject('auto')) - 3.3) < .001 && NoteTypography.size(canvas.getObject('auto')) === 24");
                        Console.WriteLine("PASS automatic and fixed pen and label sizes through Windows HTML save and load.");
                    }
                    if (scenario == "container-title")
                    {
                        await view.ExecuteScriptAsync("canvas.history(); document.getElementById('save-file').click()");
                        await Wait(view, "Math.abs(canvas.getObject('host').container.titleHeight-38.4)<1e-6 && document.getElementById('document-state').textContent === '已保存'");
                        var sheet = (Dictionary<string,object>)SavedObjects(path).Single(o => NoteFiles.Str(o,"id") == "host")["container"];
                        if (Math.Abs(Convert.ToDouble(sheet["titleHeight"])-38.4)>1e-6)
                            throw new Exception("Manual title height was not saved in the HTML file.");
                        Console.WriteLine("PASS manual sheet title height persisted to disk.");
                    }
                    if (scenario == "references")
                    {
                        var companion = Path.Combine(directory, "references-HTML");
                        await view.ExecuteScriptAsync("canvas.selection=new Set([canvas.objects.find(o => o.reference?.mode==='direct').id]);canvas.renderWorld()");
                        await CaptureIfRequested(view, "HTML_NOTES_REFERENCE_SCREENSHOT");
                        if (File.ReadAllText(Path.Combine(companion,"Markdown","装载1.md")) != "占用原序号" ||
                            File.ReadAllText(Path.Combine(companion,"回收站","Markdown","回收站1.md")) != "原有回收文件")
                            throw new Exception("Conflict overwrote an existing file.");
                    }
                    Console.WriteLine("PASS " + test);
                }
                else if (scenario == "layers" || scenario == "layers-reopen")
                    await CheckLayers(view, directory, scenario == "layers-reopen");
                else if (scenario == "layer-menu")
                    await CheckLayerMenu(view, directory);
                else if (scenario == "recycle")
                    await CheckRecycle(view, directory, path);
                else if (scenario == "precision")
                    await CheckPrecision(view, directory);
                else if (scenario == "layer-drag")
                    await CheckLayerDrag(view, directory);
                else if (scenario == "object-properties")
                    await CheckObjectProperties(view, directory);
                else if (scenario == "text-font")
                    await CheckTextFont(view, directory, path);
                else if (scenario == "shape-text")
                    await CheckShapeText(view, directory, path);
                else if (scenario == "rich-text" || scenario == "rich-reopen")
                    await CheckRichText(view, directory, path, scenario == "rich-reopen");
                else if (scenario == "html-attachment")
                    await CheckHtmlAttachment(view, directory, path);
                else if (scenario == "clipboard" || scenario == "clipboard-draft")
                    await CheckClipboard(view, directory, scenario == "clipboard-draft" ? null : path);
                else if (scenario == "drop-layers")
                    await CheckDroppedFiles(view, directory, path);
                else if (scenario == "workspace")
                    await CheckWorkspace(host, view, directory, path);
                else if (scenario == "reference-tabs")
                    await CheckReferenceTabs(host, view, directory, path);
                else if (scenario == "note-rename")
                    await CheckNoteRename(host, view, directory, path);
                else if (scenario == "draw-input")
                    await CheckPointerInput(view, path);
                else if (scenario == "appearance" || scenario == "appearance-reopen")
                    await CheckAppearance(view, directory, scenario == "appearance-reopen");
                else
                {
                    await CheckWebPage(view);
                    if (scenario == "appearance-web") CheckNativeAppearance(view);
                }
                Environment.ExitCode = 0;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error);
                Environment.ExitCode = 1;
            }
            finally { Application.Exit(); }
        };
        if (scenario == "clipboard-draft") host.ShowNote(NoteFiles.Create());
        else host.OpenPath(Path.GetFullPath(path));
        timer.Start();
        Application.Run(host);
    }

    private static async Task PythonScenario(WebView2 view,string path,string directory)
    {
        await Wait(view,"documentData?.path && canvas.layer && attachments");
        string source = Path.Combine(directory,"编辑样例.py");
        const string initial = "# 局部样例\r\nvalue = 1\r\n";
        File.WriteAllText(source,initial,new System.Text.UTF8Encoding(false));
        var frame = NoteFiles.Obj("id","py","type","rectangle","x",72,"y",90,"width",346,"height",162,
            "attachment",NoteFiles.Obj("kind","code","name",Path.GetFileName(source),"ref",source,"mode","direct","managed",false));
        await view.ExecuteScriptAsync("canvas.editState(()=>canvas.layer.objects.push("+NoteFiles.Json.Serialize(frame)+")); saveDocument();");
        await Wait(view,"!saving && !hasChanges() && document.querySelector('.attachment-preview .source-line')");
        var note = File.ReadAllText(path);
        await view.ExecuteScriptAsync("openDocument("+NoteFiles.Json.Serialize(NoteFiles.Read(path))+")");
        await Wait(view,"document.querySelector('.attachment-preview .source-line')?.textContent.includes('样例')");
        view.Focus();
        await Task.Delay(160);
        var pos = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(@"(()=>{
           const r=document.querySelector('.attachment-preview .source-line').getBoundingClientRect();
           return [Math.round(r.left+35),Math.round(r.top+r.height/2)];
        })()"));
        await MouseInput(view,"mouseMoved",pos[0],pos[1],pressed:false);
        for(int i=1;i<=2;i++){
            await MouseInput(view,"mousePressed",pos[0],pos[1],i);
            await MouseInput(view,"mouseReleased",pos[0],pos[1],i);
            await Task.Delay(35);
        }
        await Wait(view,"!!attachments.inline?.editor && (document.activeElement===attachments.inline.editor || document.activeElement===attachments.inline.editor.cmView?.contentDOM)");
        await view.ExecuteScriptAsync("const pyInput=attachments.inline.editor; const pyIndex=pyInput.value.lastIndexOf('1');pyInput.setSelectionRange(pyIndex,pyIndex+1)");
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText",NoteFiles.Json.Serialize(new {text="73"}));
        await Wait(view,"attachments.hasDrafts() && pyInput.value.includes('value = 73')");
        if (File.ReadAllText(source)!=initial)throw new Exception("Overwrote Python without explicit save");
        foreach(var type in new[]{"rawKeyDown","keyUp"})
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",NoteFiles.Json.Serialize(new {
                type=type,key="s",code="KeyS",modifiers=2,windowsVirtualKeyCode=83 }));
        await Wait(view,"!attachments.hasDrafts() && pending.size===0");
        if(File.ReadAllText(source)!=initial.Replace("1","73") || File.ReadAllText(path)!=note)
            throw new Exception("Python writeback changed line endings or HTML");
        Console.WriteLine("PASS Python direct mount, reopen, physical double-click, real input and Ctrl+S write back only the .py file, preserving CRLF.");
    }

    private static async Task ReviewScenario(HtmlNotes.WindowHost host,WebView2 view,string path,string directory)
    {
        await Wait(view,"documentData?.path && canvas.review && canvas.comments");
        var root=Path.Combine(directory,"批注模拟目录");
        Directory.CreateDirectory(root);
        var remote=Path.Combine(root,"review B.html");
        var stamp="2026-12-16T17:25:24.210Z";
        var rect=NoteFiles.Obj("x",50,"y",180,"width",220,"height",90);
        var payload=NoteFiles.Obj("id","test-2","text","此处为何要乘两次？","origin","ai","checked",false,"resolved",false,"replies",new object[0],
            "created",stamp,"updated",stamp,"anchor",NoteFiles.Obj("kind","canvas","rect",rect),"dx",270,"dy",0,"width",210,"height",80,"fontSize",18,"strokeWidth",1.6,"lastBounds",rect);
        var note=(Dictionary<string,object>)NoteFiles.Get(NoteFiles.Create(),"note");
        var page=(Dictionary<string,object>)((IList)NoteFiles.Get(note,"pages"))[0];
        var layer=(Dictionary<string,object>)((IList)NoteFiles.Get(page,"layers"))[0];
        layer["comments"]=new[]{payload};
        NoteFiles.SaveNew(remote,note,directory);
        File.WriteAllText(Path.Combine(root,"普通网页.html"),"<!doctype html><p>Hello</p>");
        var old=File.ReadAllText(remote);
        var source=File.ReadAllText(path);
        await view.ExecuteScriptAsync(@"(() => {
            localStorage.setItem('htmlnotes:review:scope:v1',JSON.stringify({roots:["+NoteFiles.Json.Serialize(root)+@"],recent:false,files:false}));
            openDocument({...documentData,note:"+NoteFiles.Json.Serialize(note)+@"});
            $('toggle-review').click();canvas.review.refresh();
        })()");
        await Wait(view, "canvas.review.rows?.length===1 && document.querySelectorAll('.review-hit').length===1 && !canvas.review.scope");
        await view.ExecuteScriptAsync("canvas.review.act(canvas.review.rows.find(v=>v.comment.id==='test-2'),'check')");
        if(host.Workspace.TabContents.Count()!=1)throw new Exception("Review must not open other notes");
        var target=view;
        await Wait(target,"canvas.comments.find('test-2')?.comment.checked ===true&&hasChanges()");
        if(File.ReadAllText(remote)!=old||File.ReadAllText(path)!=source)throw new Exception("Review wrote to disk before save");
        await target.ExecuteScriptAsync("canvas.history()");
        await Wait(target,"!canvas.comments.find('test-2').comment.checked");
        await target.ExecuteScriptAsync(@"(()=>{
          canvas.history(true);
          const o=canvas.getObject('test-2');
          if(!o?.commentId)throw Error('legacy comment has no shape');
          canvas.editState(()=>{
            o.fill='#faebd7';o.width=267;o.x+=17;
            canvas.layer.objects.push({...geometry.drawLine('arrow',{x:560,y:415},geometry.center(o)),
              id:'review-arrow',text:'外部关系',stroke:'#065a52'});
            canvas.comments.find(o.id).comment.replies.push({text:'保留原文',created:new Date().toISOString(),origin:'user'});
          });
          canvas.richCommand(o,'bold',true);
          saveDocument();
        })()");
        await Wait(target,"!saving && !hasChanges() && canvas.comments.find('test-2').comment.checked");
        if(File.ReadAllText(path)==source||File.ReadAllText(remote)!=old)throw new Exception("Wrong note saved");
        var reopened=NoteFiles.Json.Serialize(NoteFiles.Read(path));
        if(!reopened.Contains("\"checked\":true"))throw new Exception("Missing persisted check");
        await target.ExecuteScriptAsync("openDocument("+reopened+")");
        await Wait(target,@"(()=>{
          const o=canvas.getObject('test-2'),e=canvas.comments.find('test-2');
          return !hasChanges() && e.comment.checked && e.comment.replies[0].text==='保留原文' &&
            canvas.objects.filter(x=>x.commentId==='test-2').length===1 &&
            o.fill==='#faebd7' && o.richText?.defaults.bold && o.width===267 && Math.abs(o.x-337)<0.05 &&
            canvas.getObject('review-arrow').end.objectId===o.id && canvas.items.has('review-arrow');
        })()");
        await target.ExecuteScriptAsync("canvas.comments.display('hidden')");
        await Wait(target,"!canvas.items.has('test-2') && !canvas.items.has('review-arrow') && !hasChanges()");
        await target.ExecuteScriptAsync("canvas.comments.display('full')");
        await Wait(target,"canvas.items.has('test-2') && canvas.items.has('review-arrow') && !hasChanges()");
        Console.WriteLine("PASS legacy comment, native rich text, moved position, reply and connector restored from saved HTML.");
        await Wait(target,"canvas.review.rows?.some(x=>x.comment.id==='test-2')");
        await target.ExecuteScriptAsync("canvas.review.begin()");
        await Wait(target,"canvas.review.session?.keys.length===1");
        Console.WriteLine("PASS review: current note only, persisted old scan scope ignored, no implicit save, undo/redo, independent check status and re-open.");
    }

    private static async Task CheckDpi(WebView2 view)
    {
        var window = view.TopLevelControl.Handle;
        uint dpi = GetDpiForWindow(window);
        var context = GetWindowDpiAwarenessContext(window);
        if (!AreDpiAwarenessContextsEqual(context, new IntPtr(-4)))
            throw new Exception("The editor is not running in PerMonitorV2 DPI mode.");
        double webRatio = Double.Parse(await view.ExecuteScriptAsync("window.devicePixelRatio"), CultureInfo.InvariantCulture);
        if (Math.Abs(dpi / 96.0 - webRatio) > 0.02)
            throw new Exception("Windows and WebView2 use different scale factors: " + dpi + "/" + webRatio);
        Console.WriteLine("PASS per-monitor DPI V2; Windows window " + dpi + " DPI and WebView2 scale " + webRatio + " agree.");
    }

    private static async Task CheckMotionPointer(WebView2 view)
    {
        await view.ExecuteScriptAsync(@"(() => {
            canvas.setNote(emptyNote());
            const o = {id:'sample',type:'roundedRectangle',x:48,y:65,width:148,height:80,text:'实验记录'};
            canvas.layer.objects.push(o);
            canvas.selectObject(o,false);
            canvas.render();
        })()");
        view.Focus();
        await Task.Delay(150);
        var origin = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(@"(() => {
            const r=canvas.items.get('sample').getBoundingClientRect();
            return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)];
        })()"));
        int x = origin[0], y = origin[1];
        await MouseInput(view, "mouseMoved", x-6, y-3, pressed:false);
        await MouseInput(view, "mouseMoved", x, y, pressed:false);
        await Wait(view, "Math.abs(canvas.lastPoint?.x-122)<2 && Math.abs(canvas.lastPoint?.y-105)<2");
        for (int attempt=0;attempt<3;attempt++)
        {
            await MouseInput(view,"mousePressed",x,y);
            await Task.Delay(30);
            if (await view.ExecuteScriptAsync("canvas.pointer?.type==='candidate'")=="true") break;
            await MouseInput(view,"mouseReleased",x,y);
        }
        await Wait(view, "canvas.pointer?.object?.id==='sample'");
        var filename = Environment.GetEnvironmentVariable("HTML_NOTES_MOTION_SCREENSHOT");
        for (int step = 1; step <= 12; step++)
        {
            await MouseInput(view, "mouseMoved", x + step*24, y + step*7);
            if (!String.IsNullOrEmpty(filename)) await Task.Delay(12);
        }
        if (!String.IsNullOrEmpty(filename))
            using (var file = File.Create(filename))
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
        if (await view.ExecuteScriptAsync("canvas.pointer?.type==='objects' && document.querySelector('.move-effects:not([hidden]) .motion-distance')?.textContent==='300 px'")!="true")
            throw new Exception("Bad real drag " + await view.ExecuteScriptAsync("[canvas.pointer?.type,canvas.lastPoint,canvas.getObject('sample'),canvas.motion.label.textContent]"));
        await MouseInput(view,"mouseReleased",x+288,y+84);
        await Wait(view, "canvas.motion.root.hidden && canvas.undoStack.length===1 && canvas.getObject('sample').x===336");
        await view.ExecuteScriptAsync("canvas.history()");
        await Wait(view, "canvas.getObject('sample').x===48 && canvas.getObject('sample').y===65");
        Console.WriteLine("PASS actual pointer: scaled motion overlay, 300 px displacement, fade, single undo.");
    }

    private static async Task CheckPointerInput(WebView2 view, string path)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '拖拽 鼠标.html'");
        await view.ExecuteScriptAsync("document.querySelector('[data-tool=rectangle]').click();");
        view.Focus();
        // Let the WebView acquire focus and lay out the docked panels before
        // converting viewport coordinates for the physical pointer probe.
        await Task.Delay(150);
        var origin = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync("(() => { const r=document.getElementById('canvas').getBoundingClientRect(); return [Math.ceil(r.left), Math.ceil(r.top)]; })()"));
        await MouseInput(view, "mouseMoved", origin[0] + 220, origin[1] + 170, pressed: false);
        await MouseInput(view, "mouseMoved", origin[0] + 235, origin[1] + 175, pressed: false);
        await Wait(view, "Math.abs(canvas.lastPoint?.x - 235) < 2 && Math.abs(canvas.lastPoint?.y - 175) < 2");
        for (int attempt = 0; attempt < 3; attempt++)
        {
            await MouseInput(view, "mousePressed", origin[0] + 235, origin[1] + 175);
            await Task.Delay(30);
            if (await view.ExecuteScriptAsync("canvas.pointer?.type === 'draw'") == "true") break;
            await MouseInput(view, "mouseReleased", origin[0] + 235, origin[1] + 175);
        }
        await Wait(view, "canvas.pointer?.type === 'draw'");
        await MouseInput(view, "mouseMoved", origin[0] + 89, origin[1] + 95);
        await Wait(view, "document.querySelector('.canvas-guide:not([hidden])') && canvas.objects.length === 0");
        await MouseInput(view, "mouseReleased", origin[0] + 89, origin[1] + 95);
        await Wait(view, "canvas.objects.length === 1 && Math.abs(canvas.objects[0].width - 146) < 1 && Math.abs(canvas.objects[0].height - 80) < 1");

        await MouseInput(view, "mousePressed", origin[0] + 310, origin[1] + 97);
        await MouseInput(view, "mouseReleased", origin[0] + 310, origin[1] + 97);
        await Task.Delay(600);
        await Wait(view, "canvas.objects.length === 1 && canvas.selection.size === 0");

        await MouseInput(view, "mousePressed", origin[0] + 520, origin[1] + 130);
        await MouseInput(view, "mouseReleased", origin[0] + 520, origin[1] + 130);
        await MouseInput(view, "mousePressed", origin[0] + 520, origin[1] + 130, 2);
        await MouseInput(view, "mouseReleased", origin[0] + 520, origin[1] + 130, 2);
        await Wait(view, "document.querySelector('.text-editor') && canvas.objects.length === 1");
        Console.WriteLine("PASS actual WebView2 pointer events preview and commit a drag, clear the selection on click, and enter text on double-click.");
        await view.ExecuteScriptAsync("canvas.closeTextEditor(true);document.querySelector('[data-tool=hollowRectangle]').click()");
        await Task.Delay(100);
        await MouseInput(view, "mousePressed", origin[0] + 38, origin[1] + 47);
        await MouseInput(view, "mouseMoved", origin[0] + 313, origin[1] + 243);
        await Wait(view, "canvas.guideShape.style.fill === 'none' && !canvas.guide.hasAttribute('hidden')");
        await MouseInput(view, "mouseReleased", origin[0] + 313, origin[1] + 243);
        await Wait(view, "canvas.objects.length===2 && canvas.objects[1].noFill");
        await view.ExecuteScriptAsync("document.getElementById('save-file').click()");
        await Wait(view, "document.getElementById('document-state').textContent === '已保存'");
        var saved = SavedObjects(path).ToArray();
        if (saved.Length != 2 || saved.Any(o => NoteFiles.Str(o,"type") != "rectangle") ||
            Object.Equals(NoteFiles.Get(saved[0],"noFill"),true) || !Object.Equals(NoteFiles.Get(saved[1],"noFill"),true))
            throw new Exception("A shape tool leaked into saved data or lost the hollow rectangle flag.");
        await view.ExecuteScriptAsync("canvas.setNote({...canvas.note,pages:" + NoteFiles.Json.Serialize(ReadPages(path)) + "})");
        await Wait(view, "canvas.items.get(canvas.objects[1].id)?.classList.contains('fill-hollow')");
        Console.WriteLine("PASS hollow rectangle preview, native HTML save and reload.");
    }

    private static async Task MouseInput(WebView2 view, string type, int x, int y, int clicks = 1, bool pressed = true, int modifiers = 0)
    {
        var input = new { type, x, y, button = type == "mouseMoved" && !pressed ? "none" : "left", buttons = type == "mouseReleased" || !pressed ? 0 : 1, clickCount = clicks, modifiers };
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", NoteFiles.Json.Serialize(input));
    }

    private static async Task CheckAppearance(WebView2 view, string directory, bool reopened)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '界面 偏好.html'");
        if (reopened)
        {
            await Wait(view, "getComputedStyle(document.documentElement).getPropertyValue('--ui-font-size').trim() === '18px' && window.getDefaultTextFontSize() === 21 && getComputedStyle(document.getElementById('canvas')).backgroundColor === 'rgb(50, 70, 100)'");
            await Wait(view, "document.documentElement.dataset.canvasBackgroundMode === 'both' && parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-grid-gap')) === 25 && parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-dot-gap')) === 35");
            await view.ExecuteScriptAsync("callHost('getAppearance').then(settings => { document.documentElement.dataset.schemeRestored = String(settings.customThemes.some(theme => theme.name === '夜读批注' && theme.id === settings.activeTheme) && !settings.canvasBackground.snapToGrid && settings.canvasBackground.snapToDots && settings.reading?.titlePercent===82 && settings.reading?.imageLimit===610); });");
            await Wait(view, "document.documentElement.dataset.schemeRestored === 'true'");
            await view.ExecuteScriptAsync("document.getElementById('open-settings').click(); document.getElementById('settings-reset').click();");
            await Wait(view, "document.getElementById('settings-font-size')?.value === '14' && window.getDefaultTextFontSize() === 16 && window.getReadingSettings().titlePercent===70 && window.getReadingSettings().imageLimit===480 && getComputedStyle(document.getElementById('canvas')).backgroundColor !== 'rgb(50, 70, 100)' && !window.getCanvasSnapSettings().snapToGrid && !window.getCanvasSnapSettings().snapToDots && window.getCanvasSnapSettings().snapToGuides && window.getCanvasSnapSettings().snapToComponents");
            Console.WriteLine("PASS custom theme and snap choices survive restart; reset restores font, palette, and both snap targets.");
            return;
        }

        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "AppearanceSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.appearanceSmoke)");
        string result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.appearanceSmoke"));
        if (result != "pass") throw new Exception(result);
        string destination = Environment.GetEnvironmentVariable("HTML_NOTES_SMOKE_SETTINGS_SCREENSHOT");
        if (!String.IsNullOrWhiteSpace(destination))
            using (var image = File.Create(destination))
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
        Console.WriteLine("PASS live grid/dots modes, independent line/dot dimensions, constrained gaps, and appearance settings.");
    }

    private static async Task CheckLayers(WebView2 view, string directory, bool reopened)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '图层 状态.html'");
        if (reopened) await view.ExecuteScriptAsync("globalThis.layerSmokeReopened = true;");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "LayerSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.layerSmoke)");
        string result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.layerSmoke"));
        if (result != "pass") throw new Exception(result);
        Console.WriteLine(reopened ? "PASS folder, eye, and lock state survive saving and reopening the original HTML." :
            "PASS layer tree collapse, inherited eye and lock states, and locked paste guard.");
    }

    private static void CheckNativeAppearance(WebView2 view)
    {
        var button = Descendants(view.FindForm()).OfType<Button>().First(item => item.Text.Contains("浏览器"));
        if (Math.Abs(button.Font.SizeInPoints - 13.5) > 0.25)
            throw new Exception("Ordinary HTML toolbar did not read the saved UI font setting: " + button.Font.SizeInPoints);
        if (button.ForeColor.ToArgb() != System.Drawing.Color.FromArgb(22, 60, 86).ToArgb())
            throw new Exception("Ordinary HTML toolbar did not read the saved button color: " + button.ForeColor);
        Console.WriteLine("PASS the ordinary HTML window's native toolbar uses the same saved font size and button color.");
    }

    private static async Task CheckLayerMenu(WebView2 view, string directory)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '图层 菜单.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "LayerMenuSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.layerMenuSmoke)");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.layerMenuSmoke"));
        if (result != "pass") throw new Exception(result);
        Console.WriteLine("PASS layer/group cut, copy, paste and undoable delete, lock guards, and three-part drag previews.");
    }

    private static async Task CheckRecycle(WebView2 view, string directory, string sourcePath)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '图层 回收.html'");
        await view.ExecuteScriptAsync("globalThis.recycleSmokeImage = " + NoteFiles.Json.Serialize(Path.Combine(directory, "回收 图片.png")) + ";");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "RecycleSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.recycleSmoke)");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.recycleSmoke"));
        if (result != "pass") throw new Exception(result);
        var outputsJson = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.recycleOutputs"));
        var outputs = NoteFiles.Json.Deserialize<Dictionary<string, object>>(outputsJson);
        var downloads = Path.Combine(directory, "测试下载目录");
        var layerOutput = NoteFiles.Str(outputs, "layerPath");
        var groupOutput = NoteFiles.Str(outputs, "groupPath");
        if (Path.GetDirectoryName(layerOutput) != downloads || Path.GetDirectoryName(groupOutput) != downloads ||
            Path.GetFileName(layerOutput) != "图层 回收-HTML-资料-待回收 (2).html" ||
            Path.GetFileName(groupOutput) != "图层 回收-HTML-待回收组.html")
            throw new Exception("Recycle did not use the requested names and download destination.");
        if (File.ReadAllText(Path.Combine(downloads, "图层 回收-HTML-资料-待回收.html")) != "keep existing download")
            throw new Exception("Recycle overwrote a pre-existing download.");

        var sourcePages = ReadPages(sourcePath);
        var sourcePage = (Dictionary<string, object>)sourcePages[0];
        var sourceLayers = (IList)sourcePage["layers"];
        if (sourcePages.Count != 1 || sourceLayers.Count != 1 || !File.ReadAllText(sourcePath).Contains("回收操作也保存这段新编辑"))
            throw new Exception("The source was not written back immediately with just the retained page/layer and edits.");
        var layerPages = ReadPages(layerOutput);
        var exportedPage = (Dictionary<string, object>)layerPages[0];
        var exportedLayers = (IList)exportedPage["layers"];
        var exportedObjects = ((IList)((Dictionary<string, object>)exportedLayers[0])["objects"]).Cast<Dictionary<string, object>>();
        var arrow = exportedObjects.Single(item => NoteFiles.Str(item, "id") == "recycle-cross-layer");
        var start = (Dictionary<string, object>)arrow["start"];
        var end = (Dictionary<string, object>)arrow["end"];
        if (layerPages.Count != 1 || exportedLayers.Count != 1 || start.ContainsKey("objectId") ||
            NoteFiles.Str(end, "objectId") != "recycle-image" ||
            Math.Abs(Convert.ToDouble(start["x"]) - Convert.ToDouble(outputs["detachedX"])) > 0.01 ||
            Math.Abs(Convert.ToDouble(start["y"]) - Convert.ToDouble(outputs["detachedY"])) > 0.01)
            throw new Exception("Layer export did not isolate its scope and detach an external endpoint at its original point.");
        var exportedAttachment = (Dictionary<string, object>)exportedObjects.Single(item => NoteFiles.Str(item, "id") == "recycle-image")["attachment"];
        var copiedImage = NoteFiles.Str(exportedAttachment, "ref");
        var originalImage = NoteFiles.Str(outputs, "originalImageRef");
        var archivedImage = Path.Combine(directory, Path.GetFileNameWithoutExtension(sourcePath) + "-HTML", "回收站", "Figure", "回收站1.png");
        if (!copiedImage.StartsWith(Path.GetFileNameWithoutExtension(layerOutput) + "-HTML/Figure/", StringComparison.Ordinal) ||
            copiedImage == originalImage || !File.Exists(Path.Combine(downloads, copiedImage)) ||
            File.Exists(Path.Combine(directory, originalImage)) || !File.Exists(archivedImage))
            throw new Exception("Layer recycle should export a separate image and keep the managed original in its own recycle folder for undo.");
        var groupPages = ReadPages(groupOutput);
        if (groupPages.Count != 1 || NoteFiles.Str((Dictionary<string, object>)groupPages[0], "name") != "待回收组")
            throw new Exception("Group export did not contain exactly the dropped group.");
        Console.WriteLine("PASS trash drag export, collision-safe names, retained external endpoint coordinates, independent images, undo, and immediate source save.");
    }

    private static IList ReadPages(string file)
    {
        var note = (Dictionary<string, object>)NoteFiles.Get(NoteFiles.Read(file), "note");
        return (IList)note["pages"];
    }

    private static async Task CheckPrecision(WebView2 view, string directory)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '画布 定向吸附.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "PrecisionSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.precisionSmoke)");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.precisionSmoke"));
        if (result != "pass") throw new Exception(result);
        Console.WriteLine("PASS Shift direction, Ctrl nearest background, combined axis-only snap, immediate modifier previews, resize and priority connector anchors.");
    }

    private static async Task CheckObjectProperties(WebView2 view, string directory)
    {
        var window = (Form)view.TopLevelControl;
        window.ClientSize = new System.Drawing.Size(1740, 930);
        await Wait(view, "document.getElementById('document-name')?.textContent === '画布 对象属性.html' && innerWidth >= 1080");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "ObjectPropertiesSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.propertiesSmoke)");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.propertiesSmoke"));
        if (result != "pass") throw new Exception(result);
        var savedBox = SavedObjects(Path.Combine(directory, "画布 对象属性.html"))
            .Single(item => NoteFiles.Str(item, "id") == "properties-box");
        if (Convert.ToDouble(savedBox["width"]) != 154) throw new Exception("Focused property edit was missing from the saved HTML.");
        await view.ExecuteScriptAsync(@"(() => {
          document.getElementById('object-properties-dialog').close();
          document.querySelector('[data-panel=tools] .panel-grip').click();
          document.querySelectorAll('#dock-menu-tools button')[0].click();
          document.getElementById('open-settings').click();
          const font = document.getElementById('settings-font-size');
          font.value = '24';
          font.dispatchEvent(new Event('input', {bubbles:true}));
          document.getElementById('settings-close').click();
        })()");
        window.ClientSize = new System.Drawing.Size(995, 670);
        await Wait(view, "innerWidth < 800 && document.querySelector('[data-panel=tools]').dataset.dock === 'top' && !document.getElementById('object-properties-toggle').hidden");
        await view.ExecuteScriptAsync("document.getElementById('object-properties-toggle').click();");
        await Wait(view, "document.getElementById('object-properties-dialog').open && document.getElementById('object-property-width').getBoundingClientRect().width > 0");
        await CaptureIfRequested(view, "HTML_NOTES_SMOKE_PROPERTIES_SCREENSHOT");
        Console.WriteLine("PASS editable right-hand inspector, compact side and narrow top layouts, undo, mixed colors, lock guards, and saved numeric edits.");
    }

    private static async Task CaptureIfRequested(WebView2 view, string variable = "HTML_NOTES_SMOKE_SCREENSHOT")
    {
        string destination = Environment.GetEnvironmentVariable(variable);
        if (String.IsNullOrWhiteSpace(destination)) return;
        await Wait(view, "!document.querySelector('.connection-flash,.confetti-burst')");
        await Task.Delay(150);
        using (var image = File.Create(destination))
            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
        Console.WriteLine("Saved Windows canvas screenshot.");
    }

    private static IEnumerable<Dictionary<string, object>> SavedObjects(string path)
    {
        return ReadPages(path).Cast<Dictionary<string, object>>()
            .SelectMany(page => ((IList)page["layers"]).Cast<Dictionary<string, object>>())
            .SelectMany(layer => ((IList)layer["objects"]).Cast<Dictionary<string, object>>());
    }

    private static async Task CheckTextFont(WebView2 view, string directory, string path)
    {
        ((Form)view.TopLevelControl).ClientSize = new System.Drawing.Size(1740, 930);
        await Wait(view, "document.querySelector('#document-name')?.textContent === '画布 文字字号.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "TextFontSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.textFontSmoke)");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.textFontSmoke"));
        if (result != "pass") throw new Exception(result);
        var legacy = SavedObjects(path).Single(item => NoteFiles.Str(item, "id") == "legacy-font");
        var created = SavedObjects(path).Single(item => NoteFiles.Str(item, "text") == "新建文字验收");
        if (legacy.ContainsKey("fontSize") || Convert.ToInt32(created["fontSize"]) != 24)
            throw new Exception("The new text size or legacy font compatibility was lost in the original HTML file.");
        Console.WriteLine("PASS independent text defaults, new-text editor wheel, inspector number/presets/wheel, undo and HTML persistence.");
    }

    private static async Task CheckRichText(WebView2 view, string directory, string path, bool reopened)
    {
        ((Form)view.TopLevelControl).ClientSize = new System.Drawing.Size(1850, 990);
        await Wait(view, "document.querySelector('#document-name')?.textContent === '富文本验收.html'");
        if (reopened)
        {
            await Wait(view, @"(() => {
              const box = canvas.getObject('rich-rect');
              const first = canvas.items.get('rich-rect')?.querySelector('.shape-label .rich-line');
              return box?.richText && first?.style.textAlign === 'right' && first.querySelector('span[style*=""font-weight""]') &&
                canvas.items.get('rich-round')?.querySelector('.shape-label .rich-line')?.style.textAlign === 'right' &&
                canvas.items.get('rich-text')?.querySelector('.rich-line')?.textContent === '输入测试';
            })()");
            Console.WriteLine("PASS saved text, runs and paragraph alignments reopened in WebView2.");
            return;
        }
        view.Focus();
        await view.ExecuteScriptAsync(@"canvas.openTextEditor({id:'rich-text',type:'text',x:36,y:36,width:260,height:42,text:''},canvas.layer,false)");
        await Wait(view, "document.activeElement.matches('.rich-editor')");
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.imeSetComposition", NoteFiles.Json.Serialize(new { text = "shuru", selectionStart = 5, selectionEnd = 5 }));
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText", NoteFiles.Json.Serialize(new { text = "输入" }));
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText", NoteFiles.Json.Serialize(new { text = "测试" }));
        await Wait(view, "document.querySelector('.rich-editor .rich-line span')?.textContent === '输入测试' && !document.querySelector('.object-properties-inline').hidden");
        await Task.Delay(100);
        var points = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(@"(() => {
          const t = document.querySelector('.rich-editor .rich-line span').firstChild;
          const range = document.createRange();
          range.setStart(t, 1);
          range.setEnd(t, 3);
          const r = range.getBoundingClientRect(), b = document.getElementById('object-property-bold').getBoundingClientRect();
          return [r.left + 1, r.right - 1, r.top + r.height / 2, b.left + b.width / 2, b.top + b.height / 2].map(Math.round);
        })()"));
        await MouseInput(view, "mouseMoved", points[0], points[2], pressed: false);
        await Task.Delay(80);
        await MouseInput(view, "mousePressed", points[0], points[2]);
        for (int i = 1; i <= 5; i++) {
            var move = new { type = "mouseMoved", x = points[0] + (points[1] - points[0]) * i / 5, y = points[2], button = "left", buttons = 1 };
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", NoteFiles.Json.Serialize(move));
            await Task.Delay(15);
        }
        await Task.Delay(50);
        await MouseInput(view, "mouseReleased", points[1], points[2]);
        await Wait(view, "document.getSelection().toString() === '入测'");
        await MouseInput(view, "mouseMoved", points[3], points[4], pressed: false);
        await MouseInput(view, "mousePressed", points[3], points[4]);
        await MouseInput(view, "mouseReleased", points[3], points[4]);
        await Wait(view, @"document.getSelection().toString() === '入测' && document.querySelector('.rich-line span:nth-child(2)')?.style.fontWeight === '700'");
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",
            NoteFiles.Json.Serialize(new { type = "rawKeyDown", key = "z", code = "KeyZ", windowsVirtualKeyCode = 90, modifiers = 2 }));
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",
            NoteFiles.Json.Serialize(new { type = "keyUp", key = "z", code = "KeyZ", windowsVirtualKeyCode = 90 }));
        await Wait(view, "document.querySelector('.rich-line')?.childElementCount === 1 && document.getSelection().toString() === '入测'");
        Console.WriteLine("PASS real pointer selection, toolbar click with preserved range and Ctrl+Z in the active editor.");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "RichTextSmoke.js")));
        await CheckScriptResult(view, "richTextSmoke", "pass");
        var box = SavedObjects(path).Single(item => NoteFiles.Str(item, "id") == "rich-rect");
        if (!box.ContainsKey("richText") || NoteFiles.Str(box, "text").Contains("<span"))
            throw new Exception("Missing structured rich text on disk.");
        await CaptureIfRequested(view, "HTML_NOTES_RICH_SCREENSHOT");
        await view.ExecuteScriptAsync("document.getElementById('save-as-file').click()");
        await Wait(view, "document.querySelector('#save-as-dialog[open]')");
        await view.ExecuteScriptAsync("document.getElementById('save-as-filename').value='富文本副本.html'; document.getElementById('save-as-submit').click()");
        await Wait(view, "document.getElementById('document-name').textContent === '富文本副本.html'");
        var copy = SavedObjects(Path.Combine(NoteFiles.FilesDirectory, "富文本副本.html")).Single(item => NoteFiles.Str(item, "id") == "rich-rect");
        if (NoteFiles.Json.Serialize(box["richText"]) != NoteFiles.Json.Serialize(copy["richText"]))
            throw new Exception("Save As changed rich text formatting.");
        Console.WriteLine("PASS native composition, rich selections, mixed wheel sizes, manual alignment, clipboard, undo, compact controls, saving and Save As.");
    }

    private static async Task CheckClipboard(WebView2 view, string directory, string path)
    {
        bool draft = path == null;
        await Wait(view, "document.querySelector('#document-name')?.textContent === " + NoteFiles.Json.Serialize(draft ? "未命名笔记" : Path.GetFileName(path)));
        if (draft)
        {
            await view.ExecuteScriptAsync("document.documentElement.dataset.clipboardDraftDirectory = " + NoteFiles.Json.Serialize(directory));
            path = Path.Combine(directory, "粘贴草稿验收.html");
        }
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "ClipboardSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.clipboardSmoke)");
        string result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.clipboardSmoke"));
        if (result != "pass") throw new Exception(result);
        CheckClipboardFiles(path);
        if (!draft)
        {
            var copy = Path.Combine(NoteFiles.FilesDirectory, "带图另存.html");
            await view.ExecuteScriptAsync("document.querySelector('#save-as-file').click()");
            await Wait(view, "document.querySelector('#save-as-dialog[open]')");
            await view.ExecuteScriptAsync("document.querySelector('#save-as-filename').value = '带图另存.html'; document.querySelector('#save-as-submit').click()");
            await Wait(view, "document.querySelector('#document-name').textContent === '带图另存.html'");
            CheckClipboardFiles(copy);
            CheckClipboardFiles(path);
        }
        Console.WriteLine(draft ? "PASS clipboard images staged in a draft and materialized at first Save As." :
            "PASS canvas and Markdown clipboard paste, physical Figure paths, Markdown render/save, and independent whole-note copy.");
    }

    private static void CheckClipboardFiles(string path)
    {
        var basename = Path.GetFileNameWithoutExtension(path) + "-HTML";
        var companion = Path.Combine(Path.GetDirectoryName(path), basename);
        var markdown = Path.Combine(companion, "Markdown", "图片粘贴验收.md");
        if (!File.Exists(Path.Combine(companion, "Figure", "装载1.png")) || !File.Exists(Path.Combine(companion, "Figure", "装载2.gif")) ||
            !File.Exists(Path.Combine(companion, "Markdown", "Figure", "MD1.png")) || !File.Exists(Path.Combine(companion, "Markdown", "Figure", "MD2.gif")) ||
            !File.ReadAllText(markdown).Contains("![MD2](Figure/MD2.gif)"))
            throw new Exception("Clipboard images or Markdown reference were saved outside their companion folders.");
        var files = SavedObjects(path).Select(item => NoteFiles.Get(item, "attachment") as Dictionary<string, object>).Where(item => item != null);
        if (files.Count(item => NoteFiles.Str(item, "ref").StartsWith(basename + "/", StringComparison.Ordinal)) != 3)
            throw new Exception("Clipboard note is missing its portable relative references.");
    }

    private static async Task CheckLayerDrag(WebView2 view, string directory)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '整层拖动.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "LayerDragSmoke.js")));
        await CheckScriptResult(view, "layerDragSmoke", "pass");
        Console.WriteLine("PASS Ctrl drag moves only the target layer, preserves attached connectors, honors locks, and undoes in one step.");
    }

    private static async Task CheckShapeText(WebView2 view, string directory, string path)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '图形文字.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "ShapeTextSmoke.js")));
        await CheckScriptResult(view, "shapeTextSmoke", "pass");
        var shape = SavedObjects(path).Single(item => NoteFiles.Str(item, "id") == "shape-text-fixture");
        if (NoteFiles.Str(shape, "text") != "形状内文字\n可保存" || Convert.ToInt32(shape["fontSize"]) != 18)
            throw new Exception("Inline shape text or font size was not written to the original note.");
        Console.WriteLine("PASS closed shapes support inline editing and toolbar wheel font size, including escape, preview and saving.");
    }

    private static async Task CheckDroppedFiles(WebView2 view, string directory, string path)
    {
        string markdown = Path.Combine(directory, "拖放资料.md");
        string image = Path.Combine(directory, "拖放图片.png");
        string html = Path.Combine(directory, "拖放网页.htm");
        string unsupported = Path.Combine(directory, "不支持的格式.dat");
        File.WriteAllText(markdown, "# 原始拖放资料");
        File.WriteAllBytes(unsupported, new byte[]{0,1,2,3});
        File.WriteAllText(html, "<!doctype html><meta charset='utf-8'><p id='frame-drop-ready'>Drop on this page</p>");
        using (var bitmap = new System.Drawing.Bitmap(20, 12))
            bitmap.Save(image, System.Drawing.Imaging.ImageFormat.Png);
        await Wait(view, "document.getElementById('document-name')?.textContent === '拖入文件.html'");
        var point = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync("(() => { const bounds = document.getElementById('canvas').getBoundingClientRect(); return [Math.round(bounds.left + 110), Math.round(bounds.top + 100)]; })()"));
        ((Form)view.TopLevelControl).Activate();
        view.Focus();
        var frames = new List<CoreWebView2Frame>();
        view.CoreWebView2.FrameCreated += (sender, args) => frames.Add(args.Frame);

        await DropFiles(view, point, unsupported);
        await Wait(view, "canvas.page.layers.length === 1 && document.getElementById('document-state').dataset.error === 'true'");
        await DropFiles(view, point, html, markdown, image, unsupported);
        await Wait(view, "canvas.page.layers.length === 2 && canvas.layer === canvas.page.layers[1] && canvas.layer.objects.length === 3");
        await Wait(view, "document.querySelector('#canvas .markdown-rendered h1')?.textContent === '原始拖放资料' && document.querySelector('#canvas .attachment-image')?.naturalWidth === 20");
        if (await view.ExecuteScriptAsync(@"(() => {
            const items = canvas.layer.objects;
            const separate = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
            return Math.abs(items[0].x - 110) < 2 && Math.abs(items[0].y - 100) < 2 &&
                items.every((item, i) => items.slice(i + 1).every(other => separate(item, other)));
        })()") != "true") throw new Exception("Dropped attachments were not placed near the drop point without overlap. " + await view.ExecuteScriptAsync("canvas.layer.objects.map(x=>[x.attachment.kind,x.x,x.y,x.width,x.height])"));

        await view.ExecuteScriptAsync("canvas.history()");
        await Wait(view, "canvas.page.layers.length === 1 && canvas.objects.length === 0");
        await view.ExecuteScriptAsync("canvas.history(true); saveDocument()");
        await Wait(view, "canvas.page.layers.length === 2 && document.getElementById('document-state').textContent === '已保存'");
        var attachments = SavedObjects(path).Select(item => (Dictionary<string, object>)item["attachment"]).ToArray();
        string markdownRef = NoteFiles.Str(attachments.Single(item => NoteFiles.Str(item, "kind") == "markdown"), "ref");
        string imageRef = NoteFiles.Str(attachments.Single(item => NoteFiles.Str(item, "kind") == "image"), "ref");
        if (markdownRef != markdown || File.ReadAllText(markdown) != "# 原始拖放资料" || !imageRef.StartsWith("拖入文件-HTML/Figure/") ||
            !File.Exists(Path.Combine(directory, imageRef))) throw new Exception("Dropped files did not use the existing reference and image-copy rules.");

        var child = await WaitForPreviewFrame(frames, "document.readyState === 'complete' && Boolean(document.getElementById('frame-drop-ready'))");
        // Before explicit activation, drops and drag gestures stay on the parent canvas.
        await view.ExecuteScriptAsync("document.querySelector('#canvas .attachment-preview-html').addEventListener('pointermove', () => { document.body.dataset.hit = 'yes'; }, {once:true})");
        await child.ExecuteScriptAsync("window.addEventListener('drop', () => { document.body.dataset.sawDrop = 'yes'; });");
        point = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(@"(() => {
            const rect = document.querySelector('#canvas iframe.attachment-html-frame').getBoundingClientRect();
            return [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)];
        })()"));
        for (int attempt = 0; attempt < 15; attempt++) {
            await MouseInput(view, "mouseMoved", point[0] + (attempt % 2), point[1], pressed: false);
            if (await view.ExecuteScriptAsync("document.body.dataset.hit === 'yes'") == "true") break;
            await Task.Delay(40);
        }
        if (await view.ExecuteScriptAsync("document.body.dataset.hit === 'yes'") != "true")
            throw new Exception("The restored HTML preview did not receive the pointer.");
        await DropFiles(view, point, markdown);
        await Wait(view, "canvas.page.layers.length === 3 && canvas.layer.objects[0]?.attachment?.kind === 'markdown'");
        if (await child.ExecuteScriptAsync("Boolean(document.body.dataset.sawDrop)") != "false")
            throw new Exception("A file dropped onto the HTML preview reached the attachment page instead of the canvas.");
        Console.WriteLine("PASS native-backed file drag imports one layer with mixed attachments, rejects unsupported files, saves references, undoes the batch, and works over an HTML frame.");

        const string previewPoint = @"(() => {
            const rect = document.querySelector('#canvas iframe.attachment-html-frame').getBoundingClientRect();
            // Stay clear of the selected frame's floating action bar.
            return [Math.round(rect.left + 28), Math.round(rect.top + Math.min(66,rect.height*.39))];
        })()";
        point = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(previewPoint));
        await MouseInput(view, "mouseMoved", point[0], point[1], pressed: false, modifiers: 2);
        await MouseInput(view, "mousePressed", point[0], point[1], modifiers: 2);
        await MouseInput(view, "mouseReleased", point[0], point[1], modifiers: 2);
        await Wait(view, "canvas.selection.has(canvas.page.layers[1].objects[0].id) && canvas.selection.has(canvas.layer.objects[0].id)");

        await view.ExecuteScriptAsync(@"window.previewLayerBefore = canvas.page.layers[1].objects.map(({x, y}) => ({x, y}));
            window.originalImportX = canvas.layer.objects[0].x; window.previewUndo = canvas.undoStack.length;");
        point = NoteFiles.Json.Deserialize<int[]>(await view.ExecuteScriptAsync(previewPoint));
        await MouseInput(view, "mouseMoved", point[0], point[1], pressed: false, modifiers: 2);
        await MouseInput(view, "mousePressed", point[0], point[1], modifiers: 2);
        await MouseInput(view, "mouseMoved", point[0] + 34, point[1] + 19, modifiers: 2);
        await Wait(view, @"canvas.undoStack.length === previewUndo && canvas.layer.objects[0].x === originalImportX &&
            canvas.page.layers[1].objects.every(({x, y}, i) => Math.abs(x - previewLayerBefore[i].x - 34) < 2 && Math.abs(y - previewLayerBefore[i].y - 19) < 2)");
        await MouseInput(view, "mouseReleased", point[0] + 34, point[1] + 19, modifiers: 2);
        await Wait(view, "canvas.undoStack.length === previewUndo + 1");
        Console.WriteLine("PASS Ctrl-click and Ctrl drag from inside an inactive HTML preview reach its canvas layer.");
    }

    private static async Task DropFiles(WebView2 view, int[] point, params string[] paths)
    {
        var data = new { items = new object[0], files = paths, dragOperationsMask = 1 };
        foreach (string type in new[] { "dragEnter", "dragOver", "drop" })
        {
            var input = new { type, x = point[0], y = point[1], data };
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchDragEvent", NoteFiles.Json.Serialize(input));
        }
    }

    private static async Task CheckWorkspace(HtmlNotes.WindowHost host, WebView2 view, string directory, string path)
    {
        var workspace = host.Workspace;
        var originalTab = workspace.ActiveContent;
        await Wait(view, "document.querySelector('#document-name')?.textContent === '标签 笔记.html' && [...document.querySelectorAll('#file-directory-tree summary')].some(item => item.textContent === '目录 验收')");
        await view.ExecuteScriptAsync("document.querySelector('#open-settings').click(); document.querySelector('#settings-save-paths').click()");
        await Wait(view, "document.querySelector('#save-paths-dialog[open]') && document.querySelector('#save-path-htmlDirectory')?.value === " + NoteFiles.Json.Serialize(NoteFiles.FilesDirectory));
        await view.ExecuteScriptAsync(@"(() => {
          const mode = document.getElementById('save-path-exportMode');
          mode.value = 'source';
          mode.dispatchEvent(new Event('change', { bubbles:true }));
          document.getElementById('save-paths-form').requestSubmit();
        })()");
        await Wait(view, "document.querySelector('#save-paths-dialog .file-dialog-status').textContent === '已保存'");
        await view.ExecuteScriptAsync("callHost('defaultSaveAs').then(value => { document.body.dataset.exportDirectory = value.directory; });");
        await Wait(view, "document.body.dataset.exportDirectory === " + NoteFiles.Json.Serialize(directory));
        await view.ExecuteScriptAsync("[...document.querySelectorAll('#save-paths-dialog button')].find(button => button.textContent === '恢复默认').click();");
        await Wait(view, "document.querySelector('#save-path-exportMode')?.value === 'fixed'");
        await view.ExecuteScriptAsync("document.querySelector('#save-paths-dialog .file-dialog-header button').click(); document.querySelector('#settings-close').click()");

        await view.ExecuteScriptAsync(@"(() => {
          const tools = document.querySelector('[data-panel=tools]');
          tools.style.setProperty('--panel-width', '360px');
          tools.querySelector('.panel-grip').click();
          document.querySelector('#dock-menu-tools .dock-stretch').click();
          document.querySelector('#collapse-file-directory').click();
        })()");
        await Wait(view, "document.querySelector('#file-directory').hidden && Math.abs(document.querySelector('[data-panel=tools]').offsetWidth - document.querySelector('#workspace').clientWidth) <= 2");
        await view.ExecuteScriptAsync(@"(() => {
          document.querySelector('#toggle-file-directory').click();
          if (document.querySelector('#timeline-panel').hidden) document.querySelector('#toggle-timeline').click();
          for (const name of ['tools', 'layers', 'files','timeline']) {
            document.querySelector(`[data-panel=${name}] .panel-grip`).click();
            document.querySelector(`#dock-menu-${name} [data-dock-action=bottom]`).click();
          }
        })()");
        await Wait(view, "document.querySelectorAll('[data-dock-slot=bottom] > [data-orientation=horizontal]:not([hidden])').length === 4 && !document.querySelector('#file-directory').hidden");
        await view.ExecuteScriptAsync("[...document.querySelectorAll('#file-directory-tree summary')].find(item => item.textContent === '目录 验收').parentElement.open = true");
        await Wait(view, "[...document.querySelectorAll('#file-directory-tree .file-directory-entry')].some(item => item.textContent === '标签 网页.htm') && !document.querySelector('#file-directory-tree').textContent.includes('此文件应隐藏.txt')");
        await view.ExecuteScriptAsync(@"canvas.editState(() => canvas.layer.objects.push({ id:'tab-held', type:'text', x:35, y:80, width:110, height:42, text:'留在原标签' }));
          [...document.querySelectorAll('#file-directory-tree button')].find(item => item.textContent === '标签 网页.htm').dispatchEvent(new MouseEvent('dblclick', { bubbles:true }));");
        for (int attempt = 0; attempt < 30 && workspace.ActiveContent == originalTab; attempt++) await Task.Delay(100);
        if (!(workspace.ActiveContent is HtmlNotes.PageWindow) || workspace.TabContents.Count() != 2)
            throw new Exception("The directory did not open a new browser tab in the same window.");
        var browser = await WaitForView(workspace);
        await Wait(browser, "document.querySelector('#tab-fixture')?.textContent === '网页标签'");
        var browsedPath = Path.Combine(NoteFiles.FilesDirectory, "目录 验收", "标签 网页.htm");
        host.OpenPath(path);
        if (workspace.ActiveContent != originalTab || workspace.TabContents.Count() != 2 ||
            await view.ExecuteScriptAsync("Boolean(canvas.getObject('tab-held'))") != "true")
            throw new Exception("Reopening an active note duplicated it or discarded tab-local edits.");
        if (!(new HtmlNotes.RecentHtmlFiles()).Paths.Take(2).SequenceEqual(new[] { path, browsedPath }))
            throw new Exception("The recent HTML list did not persist both tab types and order.");
        Console.WriteLine("PASS Files settings and source-folder option, default full width, collapsed directory, all four bottom docks, lazy directory, independent tabs, and recent files.");
        await CheckTabScroll(workspace, view, path);
    }

    private static async Task ReferenceShortcut(WebView2 view, string letter, bool shift)
    {
        foreach (var type in new[] { "rawKeyDown", "keyUp" })
        {
            var key = new { type, modifiers = shift ? 10 : 2, code = "Key" + letter,
                key = shift ? letter : letter.ToLowerInvariant(), windowsVirtualKeyCode = (int)letter[0] };
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", NoteFiles.Json.Serialize(key));
        }
    }

    private static async Task CheckReferenceTabs(HtmlNotes.WindowHost host, WebView2 source, string directory, string path)
    {
        var workspace = host.Workspace;
        var sourceTab = workspace.ActiveContent;
        var destination = Path.Combine(directory, "引用标签目标.html");
        var markdown = Path.Combine(directory, "标签共享.md");
        File.WriteAllText(markdown, "初始内容");
        NoteFiles.SaveNew(destination, NoteFiles.Get(NoteFiles.Create(), "note"), directory);
        var frame = NoteFiles.Obj("id", "shared", "type", "rectangle", "x", 410, "y", 170, "width", 210, "height", 150,
            "attachment", NoteFiles.Obj("kind", "markdown", "name", Path.GetFileName(markdown),
                "ref", markdown, "mode", "direct", "managed", false));
        string addMarkdown = "canvas.editState(() => canvas.layer.objects.push(" + NoteFiles.Json.Serialize(frame) + "));";
        string saved = "!saving && !hasChanges() && pending.size === 0";
        await Wait(source, "documentData?.path === " + NoteFiles.Json.Serialize(path));
        await source.ExecuteScriptAsync(addMarkdown + @"
            canvas.editState(() => canvas.layer.objects.push({id:'original', type:'rectangle', x:50, y:100, width:210, height:80, text:'原件文字'}));
            canvas.selectObject(canvas.getObject('original'), false);
            canvas.renderWorld();
            canvas.elements.canvas.focus();
            saveDocument();");
        await Wait(source, saved);
        await ReferenceShortcut(source, "C", true);
        await Wait(source, "document.getElementById('document-state').textContent.includes('已复制')");

        host.OpenPath(destination);
        var destinationTab = workspace.ActiveContent;
        var target = await WaitForView(workspace);
        if (source == target || sourceTab == destinationTab || workspace.TabContents.Count() != 2)
            throw new Exception("Expected two independent editor tabs.");
        await Wait(target, "documentData?.path === " + NoteFiles.Json.Serialize(destination));
        await target.ExecuteScriptAsync(addMarkdown + @"
            window.tabContainer = {id:'tab-container',type:'rectangle',x:35,y:65,width:130,height:70,text:'引用'};
            canvas.editState(() => canvas.layer.objects.push(tabContainer));
            canvas.containers.mount(tabContainer);
            canvas.lastPoint = {x:tabContainer.container.x+30,y:tabContainer.container.y+30};
            window.tabDirect = () => canvas.containers.current(tabContainer)?.objects?.[0];
            canvas.elements.canvas.focus();");
        // A tab may have document data before its WebView receives keyboard input.
        target.Focus();
        await target.ExecuteScriptAsync("requestAnimationFrame(() => requestAnimationFrame(() => window.referenceTabPainted=true))");
        await Wait(target, "window.referenceTabPainted && document.hasFocus() && document.activeElement===canvas.elements.canvas && pending.size===0");
        await ReferenceShortcut(target, "V", true);
        await Wait(target, "[...document.querySelectorAll('dialog[open] button')].some(b => !b.disabled && b.textContent === '直接引用')");
        await target.ExecuteScriptAsync("[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === '直接引用').click()");
        await Wait(target, "tabDirect()?.text === '原件文字' && tabDirect()?.reference?.id === 'original' && !document.querySelector('dialog[open]')");
        await target.ExecuteScriptAsync(@"
            window.tryWrite = () => {
              window.tabWrite = '';
              canvas.references.write(tabDirect()).then(() => window.tabWrite = 'pass', e => window.tabWrite = e.message);
            };
            canvas.editState(() => tabDirect().text = '来自引用的修订');
            tryWrite();");
        await Wait(target, "window.tabWrite");
        if (await target.ExecuteScriptAsync("tabWrite === 'pass'") != "true")
            throw new Exception("Writing through a direct reference failed: " + await target.ExecuteScriptAsync("tabWrite"));
        var written = NoteFiles.Read(path);
        var revision = NoteFiles.Str(written, "revision");
        if (!NoteFiles.Json.Serialize(NoteFiles.Get(written, "note")).Contains("来自引用的修订"))
            throw new Exception("Reference write did not reach the original HTML.");
        await target.ExecuteScriptAsync("canvas.references.jump(tabDirect().reference)");
        await Wait(source, "canvas.getObject('original')?.text === '来自引用的修订' && canvas.selection.has('original') && documentData.revision === "
            + NoteFiles.Json.Serialize(revision));
        if (workspace.ActiveContent != sourceTab || workspace.TabContents.Count() != 2)
            throw new Exception("Jump did not reveal the source in its existing tab.");
        Console.WriteLine("PASS Ctrl+Shift+C/V between actual editor tabs, write-through, disk revision, and jump to the original.");

        await source.ExecuteScriptAsync("canvas.editState(() => canvas.getObject('original').text = '原件独立修订')");
        await Wait(source, "hasChanges() && pending.size === 0");
        host.OpenPath(destination);
        await target.ExecuteScriptAsync("canvas.editState(() => tabDirect().text = '写回尝试'); tryWrite()");
        await Wait(target, "window.tabWrite");
        if (await target.ExecuteScriptAsync("tabWrite.includes('原笔记标签')") != "true" ||
            NoteFiles.Str(NoteFiles.Read(path), "revision") != revision)
            throw new Exception("Unsaved source tab did not block write-through: " + await target.ExecuteScriptAsync("tabWrite"));
        await target.ExecuteScriptAsync("canvas.references.refresh(tabDirect())");
        await Wait(target, "tabDirect().text === '来自引用的修订'");
        host.OpenPath(path);
        await source.ExecuteScriptAsync("saveDocument()");
        await Wait(source, saved);
        host.OpenPath(destination);
        await Wait(target, "tabDirect().text === '原件独立修订' && tabDirect().reference.base.text === '原件独立修订'");

        await target.ExecuteScriptAsync("canvas.editState(() => tabDirect().text = '引用本地草稿')");
        host.OpenPath(path);
        await source.ExecuteScriptAsync("canvas.editState(() => canvas.getObject('original').text = '原件新版本'); saveDocument()");
        await Wait(source, saved);
        revision = NoteFiles.Str(NoteFiles.Read(path), "revision");
        host.OpenPath(destination);
        await Wait(target, "tabDirect().text === '引用本地草稿' && document.getElementById('document-state').textContent.includes('均有修改')");
        await target.ExecuteScriptAsync("tryWrite()");
        await Wait(target, "window.tabWrite");
        if (await target.ExecuteScriptAsync("tabWrite.includes('原件已被修改') && tabDirect().text === '引用本地草稿'") != "true" ||
            NoteFiles.Str(NoteFiles.Read(path), "revision") != revision)
            throw new Exception("Concurrent reference conflict was not retained: " + await target.ExecuteScriptAsync("tabWrite"));
        Console.WriteLine("PASS unsaved-source guard, live source refresh, and preservation of both sides of a concurrent edit.");

        const string mark = "attachments.markdownDrafts.get(attachments.markdownKey(canvas.getObject('shared').attachment))";
        const string open = "attachments.startInline('shared')";
        const string editor = "attachments.inline?.editor";
        host.OpenPath(path);
        await source.ExecuteScriptAsync(open);
        await Wait(source, editor + "?.value === '初始内容'");
        await source.ExecuteScriptAsync(@"(() => {
            const e = attachments.inline.editor;
            e.setSelectionRange(0, e.value.length);
            e.dispatchEvent(new InputEvent('beforeinput', {inputType:'insertReplacementText',bubbles:true}));
            e.value = '跨标签草稿';
            e.dispatchEvent(new InputEvent('input', {inputType:'insertReplacementText',bubbles:true}));
        })()");
        host.OpenPath(destination);
        await Wait(target, mark + "?.text === '跨标签草稿'");
        await target.ExecuteScriptAsync(open);
        await Wait(target, editor + "?.value === '跨标签草稿'");
        await ReferenceShortcut(target, "Z", false);
        await Wait(target, editor + "?.value === '初始内容'");
        host.OpenPath(path);
        await Wait(source, mark + "?.text === '初始内容'");
        await source.ExecuteScriptAsync(open);
        await Wait(source, editor + "?.value === '初始内容'");
        await ReferenceShortcut(source, "Z", true);
        await Wait(source, editor + "?.value === '跨标签草稿'");
        host.OpenPath(destination);
        await Wait(target, mark + "?.text === '跨标签草稿'");
        if (File.ReadAllText(markdown) != "初始内容")
            throw new Exception("Undo/redo unexpectedly wrote the external Markdown file.");
        Console.WriteLine("PASS shared Markdown draft, Ctrl+Z in the second tab, Ctrl+Shift+Z in the first, and unchanged disk contents.");
    }

    private static async Task CheckTabScroll(HtmlNotes.WorkspaceWindow workspace, WebView2 view, string path)
    {
        var bar = workspace.Controls.Find("WorkspaceTabBar", true).Single();
        var strip = (FlowLayoutPanel)workspace.Controls.Find("WorkspaceTabStrip", true).Single();
        await WaitForTabScroll(strip, false);
        int compactHeight = bar.Height;
        var originalSize = workspace.ClientSize;
        var first = strip.Controls[0];
        int remaining = bar.ClientSize.Height - first.Bottom;
        if (remaining < 0 || remaining > Math.Ceiling(4 * workspace.DeviceDpi / 96.0))
            throw new Exception("The compact tab bar still reserves an empty row below its tabs: " + remaining + " px.");

        int headerWidth = first.Width + first.Margin.Horizontal;
        int usableWidth = strip.Width - strip.Padding.Horizontal;
        int extra = Math.Max(1, usableWidth / headerWidth - strip.Controls.Count + 1);
        var fixtures = new List<Form>();
        for (int index = 0; index < extra; index++)
        {
            var fixture = new Form { Text = "滚动验收标签 " + (index + 1) };
            fixtures.Add(fixture);
            workspace.AddTab(fixture);
        }
        await WaitForTabScroll(strip, true);
        int overflowHeight = bar.Height;
        if (overflowHeight - compactHeight != SystemInformation.HorizontalScrollBarHeight)
            throw new Exception("The overflowing tab strip did not reserve exactly one horizontal scrollbar height.");

        int requiredWidth = strip.Controls.Cast<Control>().Sum(header => header.Width + header.Margin.Horizontal) + strip.Padding.Horizontal;
        workspace.ClientSize = new System.Drawing.Size(originalSize.Width + Math.Max(0, requiredWidth - strip.Width) + 24, originalSize.Height);
        await WaitForTabScroll(strip, false);
        if (bar.Height != compactHeight || strip.AutoScrollPosition.X != 0)
            throw new Exception("Widening the window kept the scrollbar's extra height or the previous scroll offset.");

        workspace.ClientSize = originalSize;
        await WaitForTabScroll(strip, true);
        if (bar.Height != overflowHeight)
            throw new Exception("Narrowing the window did not restore the scrollbar's space.");

        for (int index = fixtures.Count - 1; index >= 0; index--)
            workspace.RequestTabClose(fixtures[index]);
        await WaitForTabScroll(strip, false);
        if (bar.Height != compactHeight || !workspace.ActivateNote(path))
            throw new Exception("Closing tabs did not restore the compact layout.");
        await Wait(view, "document.querySelector('.topbar')?.getBoundingClientRect().top === 0");
        if (view.PointToScreen(System.Drawing.Point.Empty).Y != bar.PointToScreen(new System.Drawing.Point(0, bar.Height)).Y)
            throw new Exception("The editor does not start directly below the native tab bar.");
        Console.WriteLine("PASS native tab bar reserves scrollbar height only on overflow and removes it after widening or closing tabs.");
    }

    private static async Task WaitForTabScroll(FlowLayoutPanel strip, bool expected)
    {
        for (int attempt = 0; attempt < 25; attempt++)
        {
            if (strip.AutoScroll == expected && strip.HorizontalScroll.Visible == expected && !strip.VerticalScroll.Visible) return;
            await Task.Delay(40);
        }
        throw new Exception(String.Format(CultureInfo.InvariantCulture,
            "Expected horizontal scrollbar {0}. AutoScroll={1}, horizontal={2}, vertical={3}, strip={4}, tabs={5}.",
            expected, strip.AutoScroll, strip.HorizontalScroll.Visible, strip.VerticalScroll.Visible, strip.Size, strip.Controls.Count));
    }

    private static string CreateRenameFixture(string directory)
    {
        var folder = Path.Combine(NoteFiles.FilesDirectory, "目录改名验收");
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, "改名 原笔记İ.html");
        var note = (Dictionary<string, object>)NoteFiles.Get(NoteFiles.Create(), "note");
        NoteFiles.SaveNew(path, note, directory);
        Directory.CreateDirectory(Path.Combine(folder, "改名 冲突-HTML"));

        var markdown = NoteFiles.Dispatch("newMarkdown", NoteFiles.Obj("filename", "独立.md"), path, IntPtr.Zero) as Dictionary<string, object>;
        var companion = Path.Combine(folder, "改名 原笔记İ-HTML");
        File.WriteAllText(Path.Combine(companion, "Markdown", "独立.md"), "# 磁盘 Markdown");
        var innerFile = Path.Combine(companion, "另一个文件.md");
        var externalFile = Path.Combine(directory, "改名 外部.md");
        File.WriteAllText(innerFile, "目录内的引用文件");
        File.WriteAllText(externalFile, "外部原件");
        var inner = NoteFiles.Dispatch("attachFile", NoteFiles.Obj("source", innerFile), path, IntPtr.Zero);
        var external = NoteFiles.Dispatch("attachFile", NoteFiles.Obj("source", externalFile), path, IntPtr.Zero);
        var sourceImage = Path.Combine(directory, "改名 原图.png");
        using (var bitmap = new System.Drawing.Bitmap(8, 10))
            bitmap.Save(sourceImage, System.Drawing.Imaging.ImageFormat.Png);
        var image = NoteFiles.Dispatch("attachFile", NoteFiles.Obj("source", sourceImage), path, IntPtr.Zero);

        var page = (Dictionary<string, object>)((IList)note["pages"])[0];
        var layer = (Dictionary<string, object>)((IList)page["layers"])[0];
        layer["objects"] = new[] {
            RenameFrame("rename-md", 20, 55, markdown), RenameFrame("rename-image", 230, 55, image),
            RenameFrame("rename-external", 20, 240, external), RenameFrame("rename-inner", 230, 240, inner)
        };
        NoteFiles.Save(path, note);
        return path;
    }

    private static Dictionary<string, object> RenameFrame(string id, int x, int y, object attachment)
    {
        return NoteFiles.Obj("id", id, "type", "rectangle", "x", x, "y", y,
            "width", 193, "height", 147, "attachment", attachment);
    }

    private static async Task CheckNoteRename(HtmlNotes.WindowHost host, WebView2 view, string directory, string path)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '改名 原笔记İ.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "TopbarSmoke.js")));
        await CheckScriptResult(view, "topbarSmoke", "pass");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "NoteRenameSmoke.js")));
        await CheckScriptResult(view, "noteRenameSmoke", "renamed");

        var folder = Path.GetDirectoryName(path);
        var renamed = Path.Combine(folder, "改名 新笔记.html");
        var companion = Path.Combine(folder, "改名 新笔记-HTML");
        var markdown = Path.Combine(companion, "Markdown", "独立.md");
        if (File.Exists(path) || Directory.Exists(Path.Combine(folder, "改名 原笔记İ-HTML")) ||
            !File.Exists(renamed) || !File.Exists(markdown) || Directory.GetFiles(Path.Combine(companion, "Figure")).Length != 1)
            throw new Exception("Renaming did not move only the HTML and its companion directory.");
        if (File.ReadAllText(renamed).Contains("画布改名后仍是草稿") || File.ReadAllText(markdown) != "# 磁盘 Markdown")
            throw new Exception("Renaming unexpectedly persisted a dirty canvas or Markdown draft.");
        if (!host.Workspace.Text.Contains("改名 新笔记.html") || !host.Recent.Paths.Contains(renamed) || host.Recent.Paths.Contains(path))
            throw new Exception("Renaming did not refresh the native tab title and recent files.");

        using (File.Open(renamed, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            await view.ExecuteScriptAsync("callHost('renameNote', { name:'文件占用' }).then(() => { document.body.dataset.lockedRename = 'unexpected'; }, () => { document.body.dataset.lockedRename = 'rejected'; });");
            await Wait(view, "document.body.dataset.lockedRename === 'rejected'");
        }
        if (!File.Exists(renamed) || !Directory.Exists(companion) || Directory.GetFileSystemEntries(folder, ".笔记改名-*").Length != 0)
            throw new Exception("A locked-file rename left the note, companion or staging entries in the wrong place.");

        await view.ExecuteScriptAsync("window.saveRenameSmoke()");
        await Wait(view, "document.documentElement.dataset.noteRenameSmoke !== 'renamed'");
        await CheckScriptResult(view, "noteRenameSmoke", "pass");
        if (!File.ReadAllText(renamed).Contains("画布改名后仍是草稿") || File.ReadAllText(markdown) != "# Markdown 草稿未保存")
            throw new Exception("Saving after rename did not write back to the renamed note and Markdown file.");
        Console.WriteLine("PASS live full-width topbar resize and persistence, plus note rename with disk snapshot, collision/lock rollback, live undo, and Markdown draft saving.");

        host.ShowNote(NoteFiles.Create());
        var draft = await WaitForView(host.Workspace);
        await Wait(draft, "document.getElementById('document-name')?.textContent === '未命名笔记' && Boolean(documentData)");
        await draft.ExecuteScriptAsync(@"(() => {
          document.getElementById('document-name').dispatchEvent(new MouseEvent('dblclick', { bubbles:true }));
          const name = document.getElementById('rename-note-input');
          name.value = '草稿名称.html';
          name.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', bubbles:true, cancelable:true }));
        })()");
        await Wait(draft, "document.getElementById('document-name').textContent === '草稿名称' && !document.getElementById('rename-note-input')");
        await draft.ExecuteScriptAsync("document.getElementById('save-file').click()");
        await Wait(draft, "document.getElementById('save-as-filename')?.value === '草稿名称.html'");
        Console.WriteLine("PASS draft title changes the tab and first-save name.");
    }

    private static async Task CheckScriptResult(WebView2 view, string key, string expected)
    {
        var script = "document.documentElement.dataset." + key;
        await Wait(view, "Boolean(" + script + ")");
        var result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync(script));
        if (result != expected) throw new Exception(result);
    }

    private static async Task CheckHtmlAttachment(WebView2 view, string directory, string path)
    {
        string sourceDirectory = Path.Combine(directory, "HTML 装载素材");
        Directory.CreateDirectory(sourceDirectory);
        string source = Path.Combine(sourceDirectory, "素材 页面.htm");
        string nestedDirectory = Path.Combine(sourceDirectory, "资料 子目录");
        string siblingName = "同目录 页面.html";
        string nestedName = "子目录 页面.htm";
        Directory.CreateDirectory(nestedDirectory);
        File.WriteAllText(Path.Combine(sourceDirectory, "素材 样式.css"), "body { margin: 0; min-height: 1700px; } #result { color: rgb(29, 43, 71); }");
        File.WriteAllText(Path.Combine(sourceDirectory, "素材 脚本.js"), "document.querySelector('#action').onclick = () => document.querySelector('#result').textContent = 'after';");
        File.WriteAllText(source, "<!doctype html><meta charset='utf-8'><link rel='stylesheet' href='素材 样式.css'><script defer src='素材 脚本.js'></script><button id='action'>运行交互</button><div id='result'>before</div><a id='sibling-link' href='" + siblingName + "'>同目录</a>");
        File.WriteAllText(Path.Combine(sourceDirectory, siblingName), "<!doctype html><meta charset='utf-8'><a id='nested-link' target='_blank' href='资料 子目录/" + nestedName + "'>子目录</a>");
        File.WriteAllText(Path.Combine(nestedDirectory, nestedName), "<!doctype html><meta charset='utf-8'><link rel='stylesheet' href='子目录 样式.css'><div id='nested-result'>nested</div><a id='outside-link' href='../../外部.html'>外部</a>");
        File.WriteAllText(Path.Combine(nestedDirectory, "子目录 样式.css"), "#nested-result { color: rgb(31, 87, 113); }");
        File.WriteAllText(Path.Combine(directory, "外部.html"), "<!doctype html><p id='outside-result'>outside</p>");
        File.WriteAllText(Path.Combine(sourceDirectory, "外部.html"), "<!doctype html><p>same name inside the preview folder</p>");
        await Wait(view, "document.querySelector('#document-name')?.textContent === '画布 HTML 装载.html'");
        var frames = new List<CoreWebView2Frame>();
        view.CoreWebView2.FrameCreated += delegate(object sender, CoreWebView2FrameCreatedEventArgs args) { frames.Add(args.Frame); };
        await view.ExecuteScriptAsync(@"(async () => {
          const frame = { id: 'html-fixture', htmlMode:'restricted', type: 'rectangle', x: 82, y: 70, width: 290, height: 210 };
          canvas.editState(() => canvas.layer.objects.push(frame));
          const attachment = await callHost('attachFile', { source: " + NoteFiles.Json.Serialize(source) + @" });
          if (attachment.kind !== 'html') throw new Error('Unexpected attachment kind');
          canvas.attachments.change(frame.id, attachment);
          canvas.selectObject(frame, false);
          canvas.render();
        })().catch(error => { document.body.dataset.htmlAttachmentError = error.message; });");
        await Wait(view, "document.querySelector('#canvas iframe.attachment-html-frame') || document.body.dataset.htmlAttachmentError");
        if (await view.ExecuteScriptAsync("Boolean(document.body.dataset.htmlAttachmentError)") == "true")
            throw new Exception(await view.ExecuteScriptAsync("document.body.dataset.htmlAttachmentError"));
        var frame = await WaitForHtmlFrame(frames);
        if (await frame.ExecuteScriptAsync("Boolean(document.querySelector('#action').onclick)") != "true")
            throw new Exception("The HTML attachment did not load its relative JavaScript.");
        await frame.ExecuteScriptAsync("document.querySelector('#action').click()");
        if (await frame.ExecuteScriptAsync("document.querySelector('#result').textContent") != "\"after\"")
            throw new Exception("The HTML attachment's script did not run.");
        if (await frame.ExecuteScriptAsync("(() => { try { return !!parent.document; } catch { return false; } })()") != "false")
            throw new Exception("The HTML attachment can access the editor DOM.");
        var point = NoteFiles.Json.Deserialize<Dictionary<string, object>>(await view.ExecuteScriptAsync(@"(() => {
          const rect = document.querySelector('#canvas iframe.attachment-html-frame').getBoundingClientRect();
          return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
        })()"));
        int x = Convert.ToInt32(point["x"]);
        int y = Convert.ToInt32(point["y"]);
        ((Form)view.TopLevelControl).Activate();
        view.Focus();
        // The first explicit click hands input to the web frame, preserving the restricted session.
        await Wait(view, "document.querySelector('#canvas iframe.attachment-html-frame').inert");
        await MouseInput(view, "mouseMoved", x, y, pressed: false);
        await MouseInput(view, "mousePressed", x, y);
        await MouseInput(view, "mouseReleased", x, y);
        await Wait(view,"document.querySelector('#canvas iframe.attachment-html-frame').classList.contains('html-active')");
        // The out-of-process iframe may need a compositor hit-test after the hidden smoke window is activated.
        for (int attempt = 0; attempt < 5 && await frame.ExecuteScriptAsync("scrollY > 0") != "true"; attempt++)
        {
            await MouseInput(view, "mouseMoved", x - 5, y, pressed: false);
            await MouseInput(view, "mouseMoved", x, y, pressed: false);
            if (attempt == 2)
            {
                await MouseInput(view, "mousePressed", x, y);
                await MouseInput(view, "mouseReleased", x, y);
            }
            await Task.Delay(90);
            await DispatchWheel(view, point, 290, 0);
            await Task.Delay(180);
        }
        if (await frame.ExecuteScriptAsync("scrollY > 0") != "true")
        {
            var target = await view.ExecuteScriptAsync("document.elementFromPoint(" + x + "," + y + ")?.outerHTML.slice(0,250)");
            var geometry = await frame.ExecuteScriptAsync("({ width:innerWidth, height:innerHeight, scroll:scrollY, documentHeight:document.scrollingElement.scrollHeight })");
            throw new Exception("Ordinary mouse wheel did not scroll the HTML attachment. Target " + target + " at " + x + "," + y + ". Frame " + geometry);
        }
        await CheckDrawingOverHtml(view, frame, point);
        await view.ExecuteScriptAsync("window.originalFrameWidth = canvas.getObject('html-fixture').width");
        await DispatchWheel(view, point, -120, 1);
        await Wait(view, "Math.abs(canvas.getObject('html-fixture').width / window.originalFrameWidth - 1.1) < .0001");
        await DispatchWheel(view, point, 120, 1);
        await Wait(view, "Math.abs(canvas.getObject('html-fixture').width / window.originalFrameWidth - 1) < .0001");
        await view.ExecuteScriptAsync("document.body.dataset.previewZoom = String(canvas.page.viewport.zoom)");
        await DispatchWheel(view, point, -120, 2);
        await Wait(view, "canvas.page.viewport.zoom > Number(document.body.dataset.previewZoom)");
        await view.ExecuteScriptAsync("canvas.selection.clear(); canvas.renderWorld();");
        await frame.ExecuteScriptAsync("for (const type of ['pointerdown', 'click']) window.addEventListener(type, event => { document.body.dataset.previewInput = (document.body.dataset.previewInput || '') + event.type + ':' + event.isTrusted + ';'; }, true);");
        await MouseInput(view, "mouseMoved", x, y, pressed: false);
        for (int attempt = 0; attempt < 3; attempt++)
        {
            await MouseInput(view, "mousePressed", x, y);
            await MouseInput(view, "mouseReleased", x, y);
            await Task.Delay(120);
            if (await view.ExecuteScriptAsync("canvas.selection.has('html-fixture')") == "true") break;
        }
        if (await view.ExecuteScriptAsync("canvas.selection.has('html-fixture')") != "true")
            throw new Exception("Clicking the preview did not select its frame. Child events: " +
                await frame.ExecuteScriptAsync("document.body.dataset.previewInput"));
        const string current = "NoteHtmlPreview.currentPage(document.querySelector('#canvas .attachment-preview'))";
        string originalUrl = current + "?.endsWith(" + NoteFiles.Json.Serialize("/" + Uri.EscapeDataString(Path.GetFileName(source))) + ")";
        string siblingUrl = current + "?.endsWith(" + NoteFiles.Json.Serialize("/" + Uri.EscapeDataString(siblingName)) + ")";
        string nestedUrl = current + "?.endsWith(" + NoteFiles.Json.Serialize("/" + Uri.EscapeDataString(nestedName)) + ")";
        const string back = "[...document.querySelectorAll('#canvas .frame-attachment-actions button')].find(button => button.textContent === '返回上一页')";
        await Wait(view, back + "?.disabled === true");
        await frame.ExecuteScriptAsync("document.querySelector('#sibling-link').click()");
        await Wait(view, siblingUrl);
        await frame.ExecuteScriptAsync("document.querySelector('#nested-link').click()");
        await Wait(view, nestedUrl);
        const string nestedStyled = "Boolean(document.querySelector('#nested-result') && getComputedStyle(document.querySelector('#nested-result')).color === 'rgb(31, 87, 113)')";
        for (int attempt = 0; attempt < 30 && await frame.ExecuteScriptAsync(nestedStyled) != "true"; attempt++)
            await Task.Delay(60);
        if (await frame.ExecuteScriptAsync(nestedStyled) != "true")
            throw new Exception("Relative CSS did not follow the HTML in the subdirectory.");
        await frame.ExecuteScriptAsync("document.querySelector('#outside-link').click()");
        await Task.Delay(120);
        if (await frame.ExecuteScriptAsync("Boolean(document.querySelector('#nested-result'))") != "true")
            throw new Exception("The HTML attachment navigated outside its allowed directory.");
        await view.ExecuteScriptAsync(back + ".click()");
        await Wait(view, siblingUrl + " && " + back + "?.disabled === false");
        await view.ExecuteScriptAsync(back + ".click()");
        await Wait(view, originalUrl + " && " + back + "?.disabled === true");
        await frame.ExecuteScriptAsync("document.querySelector('#sibling-link').click()");
        await Wait(view, siblingUrl);
        await frame.ExecuteScriptAsync("document.querySelector('#nested-link').click()");
        await Wait(view, nestedUrl);
        await view.ExecuteScriptAsync("saveDocument().then(() => { document.body.dataset.htmlAttachmentSaved = 'yes'; })");
        await Wait(view, "document.body.dataset.htmlAttachmentSaved === 'yes'");
        var saved = SavedObjects(path).Single(item => NoteFiles.Str(item, "id") == "html-fixture");
        var attachment = (Dictionary<string, object>)saved["attachment"];
        if (NoteFiles.Str(attachment, "kind") != "html" || NoteFiles.Str(attachment, "ref") != source ||
            File.Exists(Path.Combine(directory, Path.GetFileName(source))))
            throw new Exception("The original HTML attachment was not saved by reference.");
        await view.ExecuteScriptAsync("[...document.querySelectorAll('#canvas .frame-attachment-actions button')].find(button => button.textContent === '跳转').click()");
        var workspace = (HtmlNotes.WorkspaceWindow)view.FindForm().TopLevelControl;
        WebView2 page = null;
        for (int attempt = 0; attempt < 32; attempt++)
        {
            page = workspace.TabContents.OfType<HtmlNotes.PageWindow>()
                .SelectMany(Descendants).OfType<WebView2>().FirstOrDefault(item => item.CoreWebView2 != null);
            if (page != null) break;
            await Task.Delay(120);
        }
        if (page == null) throw new Exception("The HTML attachment Jump action did not open the built-in browser.");
        await Wait(page, "document.querySelector('#nested-result')?.textContent === 'nested'");
        Console.WriteLine("PASS local HTML attachment CSS, script, isolation, wheel and selection; draw over a live link without scrolling or navigating; same-folder/subfolder navigation and resources, Back, and Jump to the visible page in a tab.");
    }

    private static async Task CheckDrawingOverHtml(WebView2 view, CoreWebView2Frame frame, Dictionary<string, object> point)
    {
        int x = Convert.ToInt32(point["x"]);
        int y = Convert.ToInt32(point["y"]);
        // Place a live link under the pointer on the already scrolled page.
        if (await frame.ExecuteScriptAsync(@"
          scrollTo(0, scrollY);
          document.querySelector('#sibling-link').style.cssText = 'position:fixed;inset:25%';
          window.beforeDraw = { url: location.href, scroll: scrollY, inputs: [] };
          for (const type of ['wheel', 'pointerdown', 'click'])
            addEventListener(type, () => beforeDraw.inputs.push(type), { capture: true, once: true });
          document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id === 'sibling-link'") != "true")
            throw new Exception("The HTML drawing fixture did not place the live link at the pointer.");
        await view.ExecuteScriptAsync("document.querySelector('[data-tool=triangle]').click(); window.drawStart = canvas.point(" + x + "," + y + ");");
        // Allow the out-of-process preview's hit-test region to update before sending native input.
        await MouseInput(view, "mouseMoved", x - 3, y, pressed: false);
        await Task.Delay(75);
        await MouseInput(view, "mouseMoved", x, y, pressed: false);
        await DispatchWheel(view, point, 120, 0);
        await Wait(view, "canvas.mode === 'draw' && canvas.tool === 'hollowRectangle'");
        await MouseInput(view, "mousePressed", x, y);
        await MouseInput(view, "mouseMoved", x + 74, y + 43);
        await Wait(view, "!canvas.guide.hasAttribute('hidden') && canvas.guideShape.style.fill === 'none'");
        await MouseInput(view, "mouseReleased", x + 74, y + 43);
        await Wait(view, @"(() => {
          const [parent, mark] = canvas.layer.objects;
          return canvas.layer.objects.length === 2 && parent.id === 'html-fixture' &&
            parent.x === 82 && parent.y === 70 && parent.width === 400 && parent.height === 300 &&
            mark.type === 'rectangle' && mark.noFill && Math.abs(mark.x - drawStart.x) < 1 &&
            Math.abs(mark.y - drawStart.y) < 1 && Math.abs(mark.width - 74) < 1 && Math.abs(mark.height - 43) < 1;
        })()");
        await view.ExecuteScriptAsync(@"canvas.history(); canvas.setMode('normal', false);
          canvas.selectObject(canvas.getObject('html-fixture'), false); canvas.renderWorld();");
        if (await frame.ExecuteScriptAsync(@"window.beforeDraw && beforeDraw.inputs.length === 0 &&
            location.href === beforeDraw.url && scrollY === beforeDraw.scroll && scrollY > 0 &&
            document.querySelector('#result').textContent === 'after'") != "true")
            throw new Exception("Drawing over the HTML preview reached its link, scrolled it or reloaded its document.");
        await frame.ExecuteScriptAsync("document.querySelector('#sibling-link').removeAttribute('style')");
    }

    private static Task<CoreWebView2Frame> WaitForHtmlFrame(List<CoreWebView2Frame> frames)
    {
        const string ready = "Boolean(document.querySelector('#result') && getComputedStyle(document.querySelector('#result')).color === 'rgb(29, 43, 71)')";
        return WaitForPreviewFrame(frames, ready);
    }

    private static async Task<CoreWebView2Frame> WaitForPreviewFrame(List<CoreWebView2Frame> frames, string ready)
    {
        for (int attempt = 0; attempt < 45; attempt++)
        {
            foreach (var frame in frames.ToArray())
                if (frame.IsDestroyed() == 0 && await frame.ExecuteScriptAsync(ready) == "true") return frame;
            await Task.Delay(120);
        }
        throw new Exception("The local webpage did not load in the canvas frame: " + ready);
    }

    private static Task<string> DispatchWheel(WebView2 view, Dictionary<string, object> point, int delta, int modifiers)
    {
        var parameters = NoteFiles.Obj("type", "mouseWheel", "x", point["x"], "y", point["y"], "deltaX", 0, "deltaY", delta, "modifiers", modifiers);
        return view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", NoteFiles.Json.Serialize(parameters));
    }

    private static async Task SeedCloseDraft(WebView2 view)
    {
        await Wait(view, "typeof canvas !== 'undefined' && canvas.note && documentData?.path");
        await view.ExecuteScriptAsync(@"(async () => {
          const attachment = await callHost('newMarkdown');
          const frame = {id:crypto.randomUUID(), type:'rectangle', x:100,y:110,width:240,height:150,attachment};
          canvas.editState(() => canvas.layer.objects.push(frame));
          await saveDocument();
          await attachments.startInline(frame.id);
          const editor = document.querySelector('.markdown-inline-editor');
          editor.value = '这段草稿应当留在原处';
          editor.dispatchEvent(new Event('input', {bubbles:true}));
          // Simulate a copy made by the file dialog, not committed to the HTML.
          await callHost('newMarkdown');
          window.closeTestReady = true;
        })().catch(e => window.closeTestError = e.message)");
        await Wait(view, "window.closeTestReady && attachments.hasDrafts() && !hasChanges()");
    }

    private static async Task DraftChoice(WebView2 view, string label)
    {
        await Wait(view, "document.querySelector('#markdown-drafts-dialog[open]')");
        await view.ExecuteScriptAsync("[...document.querySelectorAll('#markdown-drafts-dialog button')].find(b=>b.textContent==='" + label + "').click()");
    }

    private static async Task CheckDiscardTabs(HtmlNotes.WindowHost host, WebView2 first, string path, string root)
    {
        var workspace = host.Workspace;
        var tab = workspace.ActiveContent;
        var drafts = Path.Combine(root, "关闭时的草稿甲-HTML", "Markdown");
        var bin = Path.Combine(root, "关闭时的草稿甲-HTML", "回收站", "Markdown");
        await SeedCloseDraft(first);
        var original = File.ReadAllText(path);
        var other = Path.Combine(root, "关闭时的草稿乙.html");
        NoteFiles.SaveNew(other, NoteFiles.Get(NoteFiles.Create(), "note"), root);
        host.OpenPath(other);
        var second = await WaitForView(workspace);
        await SeedCloseDraft(second);
        workspace.Close();
        await DraftChoice(first, "放弃并继续");
        await DraftChoice(second, "取消");
        var strip = workspace.Controls.Find("WorkspaceTabStrip", true).Single();
        for (var n = 0; n < 30 && !strip.Enabled; ++n) await Task.Delay(50);
        if (!strip.Enabled || workspace.TabContents.Count() != 2 || Directory.Exists(bin) ||
            Directory.GetFiles(drafts, "*.md").Length != 2)
            throw new Exception("Cancelling the second close changed an earlier tab's files.");
        await Wait(first, "attachments.pendingDrafts()[0]?.text === '这段草稿应当留在原处'");
        workspace.RequestTabClose(tab);
        await DraftChoice(first, "放弃并继续");
        for (var n = 0; n < 30 && !tab.IsDisposed; ++n) await Task.Delay(50);
        if (!tab.IsDisposed || workspace.TabContents.Count() != 1 || File.ReadAllText(path) != original ||
            Directory.GetFiles(drafts, "*.md").Length != 1 || Directory.GetFiles(bin, "*.md").Length != 1)
            throw new Exception("Approved tab close did not isolate the unsaved addition.");
        await Wait(second, "attachments.pendingDrafts()[0]?.text === '这段草稿应当留在原处'");
        Console.WriteLine("PASS cancelling a multi-tab close retains both drafts and files; approved tab close recycles only unsaved additions.");
    }

    private static async Task CheckCanvas(HtmlNotes.WindowHost host, WebView2 view, string directory)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent === '画布 交互.html'");
        await view.ExecuteScriptAsync(File.ReadAllText(Path.Combine(directory, "CanvasSmoke.js")));
        await Wait(view, "Boolean(document.documentElement.dataset.canvasSmoke)");
        string result = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.canvasSmoke"));
        if (result != "pass") throw new Exception(result);
        Console.WriteLine("PASS canvas keyboard tools, drawing, connecting, moving, grouping and history.");
        await CaptureIfRequested(view);

        var attachmentCheck = Path.Combine(directory, "AttachmentUiSmoke.js");
        if (!File.Exists(attachmentCheck)) return;
        await view.ExecuteScriptAsync(File.ReadAllText(attachmentCheck));
        await Wait(view, "Boolean(document.documentElement.dataset.attachmentUiSmoke)");
        string attachmentResult = NoteFiles.Json.Deserialize<string>(await view.ExecuteScriptAsync("document.documentElement.dataset.attachmentUiSmoke"));
        if (attachmentResult != "pass") throw new Exception(attachmentResult);
        var editor = view.FindForm();
        host.ShowNote(NoteFiles.Create());
        host.Workspace.RequestTabClose(editor);
        await Wait(view, "document.querySelector('#markdown-drafts-dialog[open]')");
        await view.ExecuteScriptAsync("[...document.querySelectorAll('#markdown-drafts-dialog button')].find(button => button.textContent === '放弃并继续').click()");
        for (int attempt = 0; attempt < 25 && !editor.IsDisposed; attempt++) await Task.Delay(100);
        if (!editor.IsDisposed || host.Workspace.TabContents.Count() != 1) throw new Exception("Approving a Markdown discard did not close only its tab.");
        Console.WriteLine("PASS in-place Markdown editing, conflict preservation, and close only the approved tab.");
    }

    private static async Task CheckPanelPlacement(WebView2 view)
    {
        await Wait(view, "document.querySelector('#dock-menu-tools button') && document.querySelector('[data-panel=tools]')?.dataset.dock === 'top' && document.querySelector('[data-panel=layers]')?.dataset.dock === 'left'");
        await view.ExecuteScriptAsync("(() => {const grip = document.querySelector('[data-panel=tools] .panel-grip'); grip.click(); document.querySelectorAll('#dock-menu-tools button')[2].click(); })()");
        await Wait(view, "document.querySelector('[data-dock-slot=right] [data-panel=tools]')?.dataset.orientation === 'vertical'");
        await view.ExecuteScriptAsync("(() => {const grip = document.querySelector('[data-panel=tools] .panel-grip'); grip.click(); document.querySelectorAll('#dock-menu-tools button')[0].click(); })()");
        await Wait(view, "document.querySelector('[data-dock-slot=top] [data-panel=tools]')?.dataset.orientation === 'horizontal'");

        await view.ExecuteScriptAsync(@"(() => {
          function drag(target, x, y, toX, toY) {
            let captured = false;
            target.setPointerCapture = () => { captured = true; };
            target.hasPointerCapture = () => captured;
            const send = (type, clientX, clientY) => target.dispatchEvent(new PointerEvent(type, {
              bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: 0, clientX, clientY
            }));
            send('pointerdown', x, y);
            send('pointermove', toX, toY);
            send('pointerup', toX, toY);
            delete target.setPointerCapture;
            delete target.hasPointerCapture;
          }
          const root = document.querySelector('#workspace').getBoundingClientRect();
          const panel = document.querySelector('[data-panel=layers]');
          const grip = panel.querySelector('.panel-grip');
          const from = grip.getBoundingClientRect();
          drag(grip, from.left + 5, from.top + 5, root.left + root.width * 0.4, root.top + 135);
          const bounds = panel.getBoundingClientRect();
          drag(panel.querySelector('.dock-resize-corner'), bounds.right - 3, bounds.bottom - 3,
            bounds.right + 60, bounds.bottom + 15);
        })()");
        await Wait(view, "document.querySelector('[data-dock-slot=floating] [data-panel=layers]')?.getBoundingClientRect().width > 300");
        await view.ExecuteScriptAsync("(() => {const grip = document.querySelector('[data-panel=layers] .panel-grip'); grip.click(); document.querySelector('#dock-menu-layers .dock-direction').click(); })()");
        await Wait(view, "document.querySelector('[data-dock-slot=floating] [data-panel=layers]')?.dataset.orientation === 'horizontal'");
        await view.ExecuteScriptAsync("(() => {const grip = document.querySelector('[data-panel=layers] .panel-grip'); grip.click(); document.querySelectorAll('#dock-menu-layers button')[1].click(); })()");
        await Wait(view, "document.querySelector('[data-dock-slot=left] [data-panel=layers]')?.dataset.orientation === 'vertical'");
        Console.WriteLine("PASS panels default to top/left and support docking, floating drag, resize, and orientation changes.");
    }

    private static async Task EditOriginal(WebView2 view, string path, string directory)
    {
        await Wait(view, "document.getElementById('document-name')?.textContent.endsWith('验收 笔记.html')");
        await view.ExecuteScriptAsync("(() => { const c = document.querySelector('#canvas'); const r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('dblclick', { bubbles:true, clientX:r.left+230, clientY:r.top+180, detail:2 })); })()");
        await Wait(view, "document.querySelector('.text-editor[contenteditable]')");
        await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText", NoteFiles.Json.Serialize(new { text = EditText }));
        await view.ExecuteScriptAsync("document.querySelector('.text-editor').dispatchEvent(new KeyboardEvent('keydown',{key:'s',code:'KeyS',ctrlKey:true,bubbles:true,cancelable:true}))");
        await Wait(view, "document.getElementById('document-state')?.textContent.includes('已保存')");
        if (!File.ReadAllText(path).Contains(EditText) || Directory.GetFiles(directory, "*.html").Length != 1)
            throw new Exception("Expected the edit in the original file and no second HTML.");
        Console.WriteLine("PASS native note path opens canvas; double-click enters text; Ctrl+S updates original HTML.");
    }

    private static async Task CheckWebPage(WebView2 view)
    {
        await Wait(view, "document.querySelector('#result') && getComputedStyle(document.querySelector('#result')).color === 'rgb(23, 34, 45)'");
        await view.ExecuteScriptAsync("document.querySelector('#action').click()");
        await Wait(view, "document.querySelector('#result').textContent === 'after'");
        bool delivered = false;
        view.CoreWebView2.WebMessageReceived += delegate { delivered = true; };
        await view.ExecuteScriptAsync("try { globalThis.chrome?.webview?.postMessage({ test: 'ordinary-page' }); } catch {};");
        await Task.Delay(150);
        if (delivered || view.CoreWebView2.Settings.IsWebMessageEnabled || view.CoreWebView2.Settings.AreHostObjectsAllowed)
            throw new Exception("Ordinary webpage was able to use host messaging or host objects.");
        var toolbar = Application.OpenForms.Cast<Form>().FirstOrDefault();
        if (toolbar == null || !Descendants(toolbar).OfType<Button>().Any(button => button.Text.Contains("浏览器") && button.Enabled))
            throw new Exception("External browser action missing.");
        Console.WriteLine("PASS ordinary HTML runs its relative CSS and JavaScript in WebView2; external browser action enabled.");
    }

    private static async Task CheckSaveAs(WebView2 view, string original, string directory)
    {
        const string onePage = "单页另存验收.html";
        const string entire = "整份另存验收.html";
        string originalText = File.ReadAllText(original);
        await view.ExecuteScriptAsync("document.querySelector('#save-as-file').click()");
        await Wait(view, "document.querySelector('#save-as-dialog[open]')");
        string location = NoteFiles.Json.Serialize(NoteFiles.FilesDirectory);
        await Wait(view, "document.querySelector('#save-as-directory').value === " + location +
            " && document.querySelector('#save-as-content').value === '' && document.querySelector('#save-as-content').options.length === 4 && document.querySelector('#save-as-content option[value=selected-layers]') && /^验收 笔记_\\d{6}-\\d{4}另存\\.html$/.test(document.querySelector('#save-as-filename').value)");
        await view.ExecuteScriptAsync(@"(() => {
          document.querySelector('#save-as-content').value = 'second-page';
          document.querySelector('#save-as-filename').value = '单页另存验收.html';
          document.querySelector('#save-as-submit').click();
        })()");
        await Wait(view, "!document.querySelector('#save-as-dialog') && document.querySelector('#document-name').textContent === '验收 笔记.html'");
        var onePageData = (Dictionary<string, object>)NoteFiles.Get(NoteFiles.Read(Path.Combine(NoteFiles.FilesDirectory, onePage)), "note");
        if (((IList)onePageData["pages"]).Count != 1 || NoteFiles.Str(onePageData, "activePageId") != "second-page")
            throw new Exception("Save As for a layer group wrote another page.");

        await view.ExecuteScriptAsync("document.querySelector('#save-as-file').click()");
        await Wait(view, "document.querySelector('#save-as-dialog[open]')");
        await view.ExecuteScriptAsync(@"(() => {
          document.querySelector('#save-as-filename').value = '整份另存验收.html';
          document.querySelector('#save-as-submit').click();
        })()");
        await Wait(view, "!document.querySelector('#save-as-dialog') && document.querySelector('#document-name').textContent === '整份另存验收.html'");
        var entireData = (Dictionary<string, object>)NoteFiles.Get(NoteFiles.Read(Path.Combine(NoteFiles.FilesDirectory, entire)), "note");
        if (((IList)entireData["pages"]).Count != 2 || originalText != File.ReadAllText(original))
            throw new Exception("Save As for the whole file did not retain both pages, or changed the original.");
        Console.WriteLine("PASS Save As dialog defaults, single-page export keeps original open, whole export switches to new file.");
    }

    private static IEnumerable<Control> Descendants(Control container)
    {
        foreach (Control control in container.Controls)
        {
            yield return control;
            foreach (Control child in Descendants(control)) yield return child;
        }
    }

    private static async Task<WebView2> WaitForView(HtmlNotes.WorkspaceWindow workspace)
    {
        for (int attempt = 0; attempt < 70; attempt++)
        {
            var form = workspace.ActiveContent;
            if (form != null)
            {
                var view = Descendants(form).OfType<WebView2>().FirstOrDefault(item => item.CoreWebView2 != null);
                if (view != null) return view;
            }
            await Task.Delay(120);
        }
        throw new Exception("Could not find initialized WebView2.");
    }

    private static async Task Wait(WebView2 view, string condition)
    {
        for (int attempt = 0; attempt < 55; attempt++)
        {
            if (await view.ExecuteScriptAsync("Boolean(" + condition + ")") == "true") return;
            await Task.Delay(120);
        }
        var diagnostic = await view.ExecuteScriptAsync("JSON.stringify({href:location.href, text:document.body?.innerText?.slice(0,800), active:document.activeElement?.outerHTML?.slice(0,200)})");
        throw new Exception("Timed out: " + condition + " | " + diagnostic);
    }

}
