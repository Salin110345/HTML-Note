# HTML-Note

HTML-Note 是一款 Windows 本地画布笔记编辑器。把一篇论文拖进画布，在原文旁写批注，再用图形和箭头串起结论。需要保留推导时，可以把细节放进可展开的容器，讲解时用时间轴逐步展示。

**[下载 Windows x64 便携版](https://github.com/Salin110345/HTML-Note/releases/latest/download/HTML-Note-windows-x64.zip)** · [查看版本与校验值](https://github.com/Salin110345/HTML-Note/releases/latest)

## 开始一份笔记

运行环境为 Windows x64、.NET Framework 4.7.2 或更高版本，以及 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。便携包包含 WebView2 接口组件，运行时由系统提供或单独安装。

1. 将 ZIP 完整解压到可写目录，保留 `Web` 文件夹、配置和 DLL。双击 `HtmlNotes.exe`，在首页点「新建笔记」或按 **Ctrl+N**。
2. 双击画布空白处写字，按 **Ctrl+Enter** 完成编辑。按 **V** 进入绘画模式，用 **W / S** 切换工具行、滚轮切换同排工具，拖动画出图形或箭头。按 **T** 回到选择模式。
3. 按住空格拖动画布，用 **Ctrl+滚轮** 缩放视野。选中组件后按 **Z** 居中查看，再按一次返回。
4. 在画布按 **Ctrl+S** 保存。新笔记默认保存在程序旁的 `Files`，可在设置里更改目录。下次在首页双击笔记，或按 **Ctrl+O** 打开本地文件。

**随时查键位**　按 **Ctrl+M** 或点「快捷键」，输入动作或按键搜索，例如「吸附」或「Tab」。面板会突出显示当前模式的常用操作。

**备份和迁移**　画布数据保存在 HTML 中，请用本编辑器打开。普通浏览器只显示打开提示。例如，备份 `研究记录.html` 时，若旁边有 `研究记录-HTML` 文件夹，请一并复制。直接装载或引用的外部文件仍需保留在可访问的位置。对外分享前请检查配套目录，其中可能含附件副本、回收站和保留旧内容的操作记录。

## 在画布上整理内容

按 **T / V / E / B** 分别进入选择、绘画、删除和批注模式。按 **Shift+Tab** 切换模式。按下这组键后，保持 **Shift** 不放可用滚轮继续切换，松开即确认。

| 想做什么 | 操作 |
| --- | --- |
| 移动正在阅读的装载框 | 按住 **Alt** 用左键拖动。若正在编辑文字或与网页交互，先退出编辑或交互。 |
| 等比缩放组件或容器的展示框 | 单击选中后按 **Alt+滚轮**。鼠标可以移开，未选中的组件不会跟着缩放。 |
| 跨图层选取 | 从空白处拖出虚线框，完整框住组件。按 **Tab** 向下切换命中的图层，到底后回到顶部。按 **Ctrl+A** 选取框内各层可见且可编辑的组件。 |
| 在图层间移动组件 | 选中组件，按 **Shift+W** 上移一层，按 **Shift+S** 下移一层。 |
| 画线或箭头 | 拖动端点连接组件，多个吸附目标重叠时按 **Tab** 切换。可拖动中间点改变曲度，或添加途经点。 |
| 展开或收起容器 | 鼠标指向容器，按 **Shift+A** 展开、**Shift+F** 收起。用「自动适应」选择是否纳入已经展开的子框。 |

### 对齐与标尺

点文件操作栏的「标尺」。在顶部标尺单击或拖动可创建竖直参考线，左侧标尺对应水平参考线。双击标记输入精确坐标，右键标记可绑定组件。选中参考线后按 **Ctrl+X** 剪切或按 **Delete** 删除，绑定的组件会保留。收起标尺后仍可吸附，点「标尺」旁的下拉按钮可单独关闭吸附。

移动时，**先拖动再按 Ctrl**，会按设置吸附到附近组件的中心或边缘、参考线、网格或点阵。**先按 Ctrl 再拖动** 则平移对应图层的内容。想直接移动组件并对齐，按 **Alt+Ctrl** 拖动。

### 文字与序号

在画布文字、图形或连线文字中输入 `1.` 再按空格，写完第一项按 **Enter** 续号。也可从工具栏选择中文序号、分级编号、字母、罗马数字或项目符号。

- **Tab / Shift+Tab** 在列表里降低或提升一级，在普通段落里增加或减少两个汉字的首行缩进。
- **Shift+Enter** 在同一条目内换行。空条目上按 **Enter** 会逐级退出列表。
- 选中文字后可调整字号、颜色等格式。双击右键取格式，再单击目标应用一次。

## 装载文件与批注

把文件拖进画布，或选中矩形、圆角矩形后点「装载」。**直接装载**保留与原件的关联。**复制装载**将副本放入笔记的配套目录，适合单独修改或随笔记迁移。

选中装载框后点「自动适应」，可按图片比例或文档页面尺寸调整边框。Markdown、代码和纯文本按 3∶4 的宽高比排布，高度约容纳 10 行标准正文。

| 文件 | 阅读与编辑 |
| --- | --- |
| PDF | 在顶栏输入页码后按回车跳转。侧栏可在文档目录和页面缩略图之间切换。没有内嵌目录时可用缩略图。 |
| DOCX | 原版分页需要本机安装 Word 且文档可安全地只读打开。不可用时显示图文版，排版可能有差异。 |
| Markdown、代码、纯文本 | 在选择模式双击预览区即可编辑。**Ctrl+F** 查找，**Ctrl+H** 替换。Markdown 可离线显示公式，代码支持语法高亮与折叠。 |
| 普通 HTML | 单击内容区进入网页交互，按 **Esc** 退出。新安装默认使用允许 HTTPS 联网的「增强」模式，仅对可信网页使用。只需本地资源时切换到「受限」模式。 |

**注意保存目标**　在装载框里编辑文本时，**Ctrl+S** 保存附件，直接装载时会写回原文件。**Ctrl+Enter** 退出附件编辑并保留草稿。回到画布后再按 **Ctrl+S** 保存笔记。画布历史不能撤回对外部文件正文的写入。

按 **B** 进入批注模式。拖出批注范围，输入文字后按 **Ctrl+Enter** 确认。已有文字选区时可直接按 **Ctrl+Alt+M** 添加批注。

| 批注模式下的手势 | 批注对象 |
| --- | --- |
| **Shift+单击** | 整个装载文件 |
| **Shift+拖动** | 文件中的一块区域，适合图片或没有文字层的扫描件 |
| **Ctrl+拖动** | 一段连续文字 |
| **Ctrl+Shift+拖动** | 矩形范围覆盖的文字 |

在「批注管理」中可隐藏全部批注、搜索当前笔记、逐条核对和回复，也可将筛选结果导出为 Markdown。

## 撤回、比较与另存版本

在画布按 **Ctrl+Z** 撤回一次实际修改，视野会定位并高亮改动处。按 **Ctrl+Y** 或 **Ctrl+Shift+Z** 沿当前分支重做。普通平移和缩放视野不占用撤回步数。

1. 点「操作记录」，单击树上的节点，只读预览这一步的改动。可平移和缩放查看细节，按 **Esc** 退出并返回原视野。
2. 想恢复旧版本时，点「与当前版本比较」，用「上一处」「下一处」检查差异，核对后点「确认回溯」。
3. 回到旧节点后继续修改会产生新分支。右键节点可改名、加备注、保护分支或「另存为新笔记」，无需先切换当前版本。

当前路径最多可撤回 80 步。当前版本离分支点超过 50 步时，旧的未保护旁支会清理。重要版本建议另存。保存笔记时，画布历史写入配套目录中的 `History/versions-v1.json.gz`。若 HTML 已被外部程序改动，编辑器会跳过不匹配的旧历史。

## 分步讲解与图层协作

- **时间轴**　按节点控制视野、组件显隐和容器开合，分步演示一张图。退出播放后回到编辑状态。
- **AI 图层**　通过「＋AI」新建独立图层，或从另一份兼容笔记导入图层。更新前可核对差异。

## 管理笔记

在「磁盘目录」中浏览和搜索文件，打开画布笔记后，程序会将它收录到「虚拟目录」。可以给同一份笔记设置别名、收藏或分到多个类别。拖动会移动分类入口，按住 **Ctrl** 拖动可保留原入口。按 **F2** 修改显示别名。

| 操作 | 对文件的影响 |
| --- | --- |
| 从当前分类移除 | 只去掉这一个入口，保留其他分类中的入口。 |
| 从虚拟目录移除 | 取消收录并移除别名、收藏等记录，保留磁盘原件。重新打开可再次收录。 |
| 删除原文件及配套文件夹 | 把 HTML 和同名 `-HTML` 文件夹一起移入 Windows 回收站。仅支持本地固定 NTFS 磁盘。 |

在执行操作的首页或侧栏中，按 **Ctrl+Z** 撤销，按 **Ctrl+Y** 重做。撤销记录只在本次目录会话内有效。需要时可从 Windows 回收站还原主文件和配套目录。

## 从旧版升级

关闭旧程序，把新版完整解压到新文件夹。请保留原来的 `Files` 文件夹和自选保存目录。点「打开」选择原来的 HTML 文件即可继续编辑。如果希望新笔记仍存到原目录，请在设置里核对保存路径。

如果已有旧版笔记库配置，程序首次升级配置时会先备份。仅因扫描出现的条目会退出虚拟目录，原文件仍在磁盘上。备份默认位于 `%LOCALAPPDATA%\HtmlNotes\WebView` 下，文件名以 `note-library.before-open-only-` 开头。

## 从源码构建

在 Windows x64 上打开 64 位 PowerShell，进入仓库根目录。构建脚本调用系统的 .NET Framework C# 编译器及 Windows 元数据。以下命令将 [Microsoft.Web.WebView2 1.0.2365.46](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2365.46) 下载并解压到本仓库的 `.sdk` 目录。

```powershell
$version = '1.0.2365.46'
$url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
New-Item -ItemType Directory -Force -Path .\.sdk | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile .\.sdk\webview2.zip
if ((Get-FileHash .\.sdk\webview2.zip).Hash -ne '1B0146D842344B8462520FB38AD8EFF46E52031C19B955376C227BEC619FAEFD') {
    throw 'WebView2 SDK checksum mismatch'
}
Expand-Archive -LiteralPath .\.sdk\webview2.zip -DestinationPath .\.sdk\webview2 -Force
.\Build.ps1 -SdkPath .\.sdk\webview2
.\dist\HtmlNotes.exe
```

`Native/` 是 C# WinForms 桌面程序，`Web/` 是 WebView2 中运行的画布界面，`Checks/` 包含测试。仓库已提供离线预览与编辑脚本，普通构建无需安装 Node.js。改动 Markdown 或代码编辑模块后，按 [SourceTools 说明](SourceTools/README.md) 重新生成脚本和依赖许可。

如需在 Windows 的「打开方式」中添加编辑器，可在构建后自行运行 `Register-OpenWith.ps1`。该脚本会写入当前用户的注册表，正常启动无需注册。

### 运行测试

安装 Node.js 后，在仓库根目录运行图层合并测试。

```powershell
node --test .\Checks\AiLayerMerge.test.cjs
```

浏览器测试另需 Microsoft Edge 和 Playwright。如果 Node.js 无法直接找到 `playwright`，将环境变量 `PLAYWRIGHT_MODULE` 指向该模块的安装目录。下面的命令依次检查移动与选择、标尺、序号、版本历史、阅读、批注管理和源码编辑。

```powershell
foreach ($name in 'Gestures', 'Rulers', 'Lists', 'Versions', 'Reading', 'ReviewPanel', 'SourceDocuments') {
    node ".\Checks\$name.cjs"
    if ($LASTEXITCODE -ne 0) { throw "Test failed: $name" }
}
```

### 打包便携版

使用空的输出目录构建，将 `HtmlNotes.exe`、`HtmlNotes.exe.config`、三个 WebView2 DLL 和完整的 `Web` 目录一起打包。另将 SDK 的许可和声明放入 `ThirdParty/WebView2`。打包前检查文件清单，排除个人笔记、`Files`、笔记配套目录、历史记录和测试产物。

## 第三方组件

Windows 便携版附带 Microsoft.Web.WebView2 1.0.2365.46 的 Core、WinForms 和 x64 Loader。相关许可与声明见压缩包内的 `ThirdParty/WebView2/LICENSE.txt` 和 `NOTICE.txt`。

公式渲染使用 KaTeX 0.16.27。代码采用 [MIT 许可](Web/lib/LICENSE)，随附字体采用 [SIL Open Font License 1.1](Web/lib/fonts/OFL.txt)。

PDF 预览使用 [PDF.js 5.4.624](Web/lib/pdfjs/LICENSE)，另见[字符映射许可](Web/lib/pdfjs/cmaps/LICENSE)、[Foxit 字体许可](Web/lib/pdfjs/standard_fonts/LICENSE_FOXIT)和 [Liberation 字体许可](Web/lib/pdfjs/standard_fonts/LICENSE_LIBERATION)。

Markdown 预览与代码编辑使用 markdown-it、CodeMirror、Lezer 等组件。打包所用的版本与许可见 [SOURCE-LICENSES.txt](Web/lib/SOURCE-LICENSES.txt)。
