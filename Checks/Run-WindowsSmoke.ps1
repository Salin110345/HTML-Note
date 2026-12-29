[CmdletBinding()]
param([string]$OutputPath, [string[]]$Only, [string]$ProbeRoot = $env:TEMP, [string]$SdkPath)

$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot
if (!$OutputPath) { $OutputPath = Join-Path $app 'dist' }
$dist = [IO.Path]::GetFullPath($OutputPath)
& (Join-Path $app 'Build.ps1') -OutputPath $dist -SdkPath $SdkPath

$probe = Join-Path $ProbeRoot ('HtmlNotes-Flow-' + [Guid]::NewGuid().ToString('N'))
Write-Host "Smoke working directory $probe"
New-Item -ItemType Directory -Path $probe | Out-Null
$assemblies = @('Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll') | ForEach-Object { Join-Path $dist $_ }
Copy-Item -LiteralPath ($assemblies + (Join-Path $dist 'WebView2Loader.dll')) -Destination $probe
Copy-Item -LiteralPath (Join-Path $dist 'Web') -Destination $probe -Recurse
$source = @((Join-Path $PSScriptRoot 'WindowsSmoke.cs'), (Join-Path $PSScriptRoot 'ManagedFilesSmoke.cs'), (Join-Path $PSScriptRoot 'DraftRecoverySmoke.cs'))
$exe = Join-Path $probe 'Smoke.exe'
$references = @('System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Xml.Linq.dll',
    'System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','System.Net.Http.dll') + $assemblies
$runtimeMetadata = Join-Path $env:WINDIR 'System32\WinMetadata'
$references += @('System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll')
$references += @('Windows.Storage.winmd', 'Windows.Data.winmd', 'Windows.Foundation.winmd', 'Windows.Graphics.winmd') |
    ForEach-Object { Join-Path $runtimeMetadata $_ }
$refs = $references | ForEach-Object { "/reference:$_" }
$nativeSources = Get-ChildItem -LiteralPath (Join-Path $app 'Native') -File -Filter '*.cs' | Select-Object -ExpandProperty FullName
$manifest = Join-Path $app 'Native\HtmlNotes.manifest'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /main:WindowsSmoke /platform:x64 /codepage:65001 "/out:$exe" "/win32manifest:$manifest" $refs $source $nativeSources
if ($LASTEXITCODE) { throw 'Smoke compile failed.' }
Copy-Item -LiteralPath (Join-Path $dist 'HtmlNotes.exe.config') -Destination ($exe + '.config')

$scenarios = @('write','reopen','web','managed-assets')
$canvasChecks = Join-Path $PSScriptRoot 'CanvasSmoke.js'
if (Test-Path -LiteralPath $canvasChecks -PathType Leaf) {
    Copy-Item -LiteralPath $canvasChecks -Destination $probe
    $attachmentCheck = Join-Path $PSScriptRoot 'AttachmentUiSmoke.js'
    if (Test-Path -LiteralPath $attachmentCheck -PathType Leaf) {
        Copy-Item -LiteralPath $attachmentCheck -Destination $probe
    }
    $scenarios += 'canvas'
}
$layerCheck = Join-Path $PSScriptRoot 'LayerSmoke.js'
if (Test-Path -LiteralPath $layerCheck -PathType Leaf) {
    Copy-Item -LiteralPath $layerCheck -Destination $probe
    $scenarios += @('layers','layers-reopen')
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LayerMenuSmoke.js'),(Join-Path $PSScriptRoot 'RecycleSmoke.js') -Destination $probe
$scenarios += @('layer-menu','recycle')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'PrecisionSmoke.js'),(Join-Path $PSScriptRoot 'ObjectPropertiesSmoke.js') -Destination $probe
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'TextFontSmoke.js') -Destination $probe
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'RichTextSmoke.js') -Destination $probe
$scenarios += @('rich-text','rich-reopen','discard-tabs')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'ClipboardSmoke.js') -Destination $probe
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'TopbarSmoke.js'),(Join-Path $PSScriptRoot 'NoteRenameSmoke.js') -Destination $probe
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LayerDragSmoke.js'),(Join-Path $PSScriptRoot 'ShapeTextSmoke.js') -Destination $probe
$scenarios += @('precision','layer-drag','object-properties','text-font','shape-text','html-attachment','clipboard','clipboard-draft','drop-layers','workspace','note-rename')
$appearanceCheck = Join-Path $PSScriptRoot 'AppearanceSmoke.js'
if (Test-Path -LiteralPath $appearanceCheck -PathType Leaf) {
    Copy-Item -LiteralPath $appearanceCheck -Destination $probe
    $scenarios += @('appearance','appearance-web','appearance-reopen')
}
$scenarios += 'draw-input'
$scenarios += 'reference-tabs'
$scenarios += @('review','python-inline')
foreach ($pair in @{
    'rotation'='Rotation'; 'versions'='Versions'; 'scaling'='Scaling'; 'scale-grid'='ScaleGrid'; 'scale-focus'='ScaleFocus'
    'container-title'='ContainerTitle'; 'selection-actions'='SelectionActions'
    'adaptive-line'='AdaptiveLine'
    'interaction'='Interaction'; 'fill'='Fill'; 'brush'='Brush'; 'sheet15'='Sheet15'
    'coverage'='Coverage'; 'surface'='Surface'
    'exact-bounds'='ExactBounds'; 'draw-memory'='DrawMemory'
    'palettes'='Palettes'; 'color-editor'='ColorEditor'
    'line-label'='LineLabel';'markdown-history'='MarkdownHistory';'containers'='Container';'references'='Reference'
    'sheet-rules'='SheetRules';'motion-settings'='MotionSettings';'elastic'='Elastic';'motion'='Motion';'layer-multi'='LayerMulti';'timeline'='Timeline';'time-track'='TimeTrack'
}.GetEnumerator()) {
    $check = Join-Path $PSScriptRoot ($pair.Value + 'Smoke.js')
    if (Test-Path -LiteralPath $check) {
        Copy-Item -LiteralPath $check -Destination $probe
        $scenarios += $pair.Key
    }
}
if ($Only) { $scenarios = $Only }
$failures=@()
foreach ($scenario in $scenarios) {
    $stdout = Join-Path $probe ($scenario + '.out')
    $stderr = Join-Path $probe ($scenario + '.err')
    $process = Start-Process -FilePath $exe -ArgumentList ('{0} "{1}"' -f $scenario,$probe) -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $null = $process.Handle
    if (!$process.WaitForExit(25000)) {
        Stop-Process -Id $process.Id -ErrorAction SilentlyContinue
        Get-Content -LiteralPath $stdout,$stderr -Encoding UTF8
        $failures += $scenario; Write-Warning ('Timed out: ' + $scenario); continue
    }
    Get-Content -LiteralPath $stdout,$stderr -Encoding UTF8
    if ($process.ExitCode -ne 0) { $failures += $scenario; Write-Warning ('Failed: {0} (exit {1})' -f $scenario, $process.ExitCode) }
}
if ($failures.Count) {throw ("Failed scenarios "+($failures -join ', '))}
Write-Host ("All passed "+$scenarios.Count)
