# HTML-Note

一款在 Windows 上使用的本地画布笔记编辑器。你可以在一张画布上画图、写字、连线，把细节放进可展开的容器，再用时间轴逐步讲解。

**[下载 Windows x64 便携版](https://github.com/Salin110345/HTML-Note/releases/latest/download/HTML-Note-windows-x64.zip)** · [查看版本与校验值](https://github.com/Salin110345/HTML-Note/releases/latest)

## 开始一份笔记

1. 将 ZIP 完整解压到可写目录，保留 `Web` 文件夹、配置和 DLL。双击 `HtmlNotes.exe`，在首页点「新建笔记」或按 **Ctrl+N**。
2. 双击画布空白处写字。按 **V** 进入绘画模式，用 **W / S** 切换图形、箭头和线条，滚轮切换同排工具。按 **T** 回到选择模式。
3. 按住空格拖动画布，用 **Ctrl + 滚轮** 缩放视野。按 **B** 拖出批注范围，输入后按 **Ctrl+Enter** 确认。
4. 在画布按 **Ctrl+S** 保存笔记。默认目录是程序旁的 `Files`，也可在设置中更改。下次可在首页双击已收录的笔记，或按 **Ctrl+O** 打开本地文件。

**备份和迁移**　画布数据保存在 HTML 中，需要用本编辑器打开。浏览器只显示打开提示。如果旁边有同名的 `-HTML` 文件夹，请与主文件一起复制。直接引用的外部文件仍需保留在可访问的位置。

运行环境为 Windows x64、.NET Framework 4.7.2 或更高版本，以及 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。便携包包含 WebView2 接口组件，运行时由系统提供或单独安装。

## 从旧版升级

关闭旧程序，把新版完整解压到新文件夹。请保留原来的 `Files` 文件夹和自选保存目录。点「打开」选择原来的 HTML 文件即可继续编辑。如果希望新笔记仍存到原目录，请在设置里核对保存路径。

如果已有旧版笔记库配置，程序首次升级配置时会先备份。仅因扫描出现的条目会退出虚拟目录，原文件仍在磁盘上。备份默认位于 `%LOCALAPPDATA%\HtmlNotes\WebView` 下，文件名以 `note-library.before-open-only-` 开头。

## 管理笔记

在「磁盘目录」中浏览和搜索文件，打开画布笔记后，程序会将它收录到「虚拟目录」。可以给同一份笔记设置别名、收藏或分到多个类别。拖动会移动分类入口，按住 **Ctrl** 拖动可保留原入口。按 **F2** 修改显示别名。

| 操作 | 对文件的影响 |
| --- | --- |
| 从当前分类移除 | 只去掉这一个入口，保留其他分类中的入口。 |
| 从虚拟目录移除 | 取消收录并移除别名、收藏等记录，保留磁盘原件。重新打开可再次收录。 |
| 删除原文件及配套文件夹 | 把 HTML 和同名 `-HTML` 文件夹一起移入 Windows 回收站。仅支持本地固定 NTFS 磁盘。 |

在执行操作的首页或侧栏中，按 **Ctrl+Z** 撤销，按 **Ctrl+Y** 重做。撤销记录只在本次目录会话内有效。需要时可从 Windows 回收站还原主文件和配套目录。

## 画布与附件

- **图层与容器**　按主题分层，单独隐藏或锁定一层。把推导、例子或补充说明放进容器，阅读时按需展开。
- **批注与连线**　在「批注管理」中查找、定位和核对当前笔记的批注。可以给连线添加途经点，切换折线或平滑曲线。吸附目标重叠时按 **Tab** 切换。
- **文字与公式**　在选择模式双击可编辑的文本或代码预览，按 **Ctrl+F** 查找、**Ctrl+H** 替换。Markdown 公式可离线显示。**在直接装载的附件里按 Ctrl+S 会写入源文件**，按 **Ctrl+Enter** 退出编辑后再保存笔记。
- **网页预览**　新安装时，装载的 HTML 默认使用「增强」模式，允许网页联网。只想使用本地资源时，请在设置中切到「受限」模式。
- **时间轴**　按节点控制视野、组件显隐和容器开合，分步演示一张图。退出播放后回到编辑状态。
- **AI 图层**　通过「＋AI」新建独立图层，或从另一份兼容笔记导入图层，在更新时核对差异。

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

`Native/` 是 C# WinForms 桌面程序，`Web/` 是 WebView2 中运行的画布界面，`Checks/` 包含测试。已安装 Node.js 的开发者可在仓库根目录运行 `node --test Checks/AiLayerMerge.test.cjs` 检查图层合并。

如需在 Windows 的「打开方式」中添加编辑器，可在构建后自行运行 `Register-OpenWith.ps1`。该脚本会写入当前用户的注册表，正常启动无需注册。

## 第三方组件

Windows 便携版附带 Microsoft.Web.WebView2 1.0.2365.46 的 Core、WinForms 和 x64 Loader。相关许可与声明见压缩包内的 `ThirdParty/WebView2/LICENSE.txt` 和 `NOTICE.txt`。

公式渲染使用 KaTeX 0.16.27。代码采用 [MIT 许可](Web/lib/LICENSE)，随附字体采用 [SIL Open Font License 1.1](Web/lib/fonts/OFL.txt)。
