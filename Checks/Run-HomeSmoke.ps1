[CmdletBinding()]
param([Parameter(Mandatory)][string]$ProbeRoot, [switch]$IndexOnly)

$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot
$probe = Join-Path $ProbeRoot ('HomeTest-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $probe | Out-Null
$probe = (Resolve-Path -LiteralPath $probe).Path
& (Join-Path $app 'Build.ps1') -OutputPath $probe
$exe = Join-Path $probe 'HomeSmoke.exe'
$native = Join-Path $app 'Native'
$sources = @(Get-ChildItem -LiteralPath $native -File -Filter '*.cs' | Select-Object -ExpandProperty FullName)
$sources += (Join-Path $PSScriptRoot 'HomeSmoke.cs')
$references = @('System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Xml.Linq.dll',
    'System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','System.Net.Http.dll',
    'System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll')
$references += @('Windows.Storage.winmd','Windows.Data.winmd','Windows.Foundation.winmd','Windows.Graphics.winmd') |
    ForEach-Object { Join-Path "$env:WINDIR\System32\WinMetadata" $_ }
$references += @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll') |
    ForEach-Object { Join-Path $probe $_ }
$refs = $references | ForEach-Object { "/reference:$_" }
$manifest = Join-Path $native 'HtmlNotes.manifest'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /main:HomeSmoke /platform:x64 /codepage:65001 "/out:$exe" "/win32manifest:$manifest" $refs $sources
if ($LASTEXITCODE) { throw 'Home smoke compilation failed.' }
Copy-Item -LiteralPath (Join-Path $probe 'HtmlNotes.exe.config') -Destination ($exe + '.config')
$log = Join-Path $probe 'home.log'
$errors = Join-Path $probe 'home-errors.log'
$scenario = if ($IndexOnly) { 'index' } else { 'full' }
$process = Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList $scenario -WorkingDirectory $probe -PassThru -Wait -RedirectStandardOutput $log -RedirectStandardError $errors
Get-Content -LiteralPath $log -Encoding UTF8
Get-Content -LiteralPath $errors -Encoding UTF8
if ($process.ExitCode -ne 0) { throw "Home smoke failed. See $errors" }
