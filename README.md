# HTML-Note

一款在 Windows 上使用的本地画布笔记编辑器。你可以在一张画布上画图、写字、连线，把细节放进可展开的容器，再用时间轴逐步讲解。

**[下载 Windows x64 便携版](https://github.com/Salin110345/HTML-Note/releases/latest/download/HTML-Note-windows-x64.zip)** · [查看版本与校验值](https://github.com/Salin110345/HTML-Note/releases/latest)

## 开始一份笔记

1. 将 ZIP 完整解压到可写目录，保留 `Web` 文件夹和 DLL。双击 `HtmlNotes.exe`，打开空白画布。
2. 双击画布添加文字，或用绘图工具画两个图形，再用连线连接它们。移动图形时，吸附的端点会跟随移动。
3. 按 **Ctrl+S** 保存。默认目录是程序旁的 `Files`，也可在设置中更改。下次启动后点「打开」，选择保存的 `.html` 文件。

**备份和迁移**　画布数据保存在 HTML 中，需要用本编辑器打开。浏览器只显示打开提示。如果旁边有同名的 `-HTML` 文件夹，请与主文件一起复制。直接引用的外部文件仍需保留在可访问的位置。

运行环境为 Windows x64、.NET Framework 4.7.2 或更高版本，以及 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。便携包包含 WebView2 接口组件，运行时由系统提供或单独安装。

## 整理和演示

- **图层与容器**　按主题分层，单独隐藏或锁定一层。把推导、例子或补充说明放进容器，阅读时按需展开。
- **附件与引用**　在画布里查看图片、Markdown 和 HTML 等材料。复制附件可以随笔记带走，直接引用适合保留与原文件的联系。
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
