[CmdletBinding()]
param(
    [string]$SdkPath,
    [string]$OutputPath = (Join-Path $PSScriptRoot 'dist')
)

$ErrorActionPreference = 'Stop'

function Get-X64Loader([string]$Directory) {
    foreach ($relativePath in @('runtimes\win-x64\native\WebView2Loader.dll', 'WebView2Loader.dll')) {
        $candidate = Join-Path $Directory $relativePath
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }

        $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($candidate))
        try {
            $reader.BaseStream.Position = 0x3c
            $reader.BaseStream.Position = $reader.ReadInt32() + 4
            if ($reader.ReadUInt16() -eq 0x8664) { return $candidate }
        } finally {
            $reader.Dispose()
        }
    }
}

function Find-WebViewSdk {
    if ($SdkPath) {
        $locations = @((Resolve-Path -LiteralPath $SdkPath).Path)
    } else {
        $locations = @()
        $nugetCache = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else {
            Join-Path $env:USERPROFILE '.nuget\packages'
        }
        $package = Join-Path $nugetCache 'microsoft.web.webview2'
        if (Test-Path -LiteralPath $package -PathType Container) {
            $locations += Get-ChildItem -LiteralPath $package -Directory |
                Sort-Object LastWriteTime -Descending | Select-Object -ExpandProperty FullName
        }
        $programFiles64 = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
        $locations += Join-Path $programFiles64 'Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin'
    }

    foreach ($location in $locations) {
        $loader = Get-X64Loader $location
        if (!$loader) { continue }

        $managedDirectories = @((Join-Path $location 'lib\net462'), (Join-Path $location 'lib\net45'), $location)
        foreach ($managed in $managedDirectories) {
            $core = Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'
            $winForms = Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'
            if ((Test-Path -LiteralPath $core -PathType Leaf) -and (Test-Path -LiteralPath $winForms -PathType Leaf)) {
                return [pscustomobject]@{ Core = $core; WinForms = $winForms; Loader = $loader }
            }
        }
    }

    throw 'No x64 WebView2 SDK was found. Pass -SdkPath with an extracted Microsoft.Web.WebView2 NuGet package or a folder containing Core, WinForms, and the x64 Loader.'
}

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The x64 .NET Framework C# compiler is unavailable.' }
$sdk = Find-WebViewSdk
$native = Join-Path $PSScriptRoot 'Native'
$web = Join-Path $PSScriptRoot 'Web'
if (!(Test-Path -LiteralPath (Join-Path $web 'index.html') -PathType Leaf)) { throw 'Web/index.html is missing.' }
$sources = @(Get-ChildItem -LiteralPath $native -Filter '*.cs' -File | Select-Object -ExpandProperty FullName)
if (!$sources) { throw 'No C# source files were found in Native.' }

$output = [IO.Path]::GetFullPath($OutputPath)
$outputWeb = Join-Path $output 'Web'
New-Item -ItemType Directory -Path $outputWeb -Force | Out-Null
$binary = Join-Path $output 'HtmlNotes.exe'
$manifest = Join-Path $native 'HtmlNotes.manifest'
$icon = Join-Path $native 'HtmlNotes.ico'
if (!(Test-Path -LiteralPath $icon -PathType Leaf)) { throw 'Native/HtmlNotes.ico is missing.' }
if (!(Test-Path -LiteralPath (Join-Path $web 'HtmlNotes.svg') -PathType Leaf)) { throw 'Web/HtmlNotes.svg is missing.' }
$arguments = @('/nologo', '/target:winexe', '/platform:x64', '/langversion:5', '/codepage:65001', '/optimize+', "/out:$binary", "/win32manifest:$manifest")
# Windows Shell and WinForms both need access to the original multi-size icon.
$arguments += @("/win32icon:$icon", "/resource:$icon,HtmlNotes.App.ico")
$references = @('System.Windows.Forms.dll', 'System.Drawing.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll',
    'System.IO.Compression.FileSystem.dll', 'System.Xml.Linq.dll', 'System.Net.Http.dll', $sdk.Core, $sdk.WinForms)
$runtimeMetadata = Join-Path $env:WINDIR 'System32\WinMetadata'
$references += @('System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll')
$references += @('Windows.Storage.winmd', 'Windows.Data.winmd', 'Windows.Foundation.winmd', 'Windows.Graphics.winmd') |
    ForEach-Object { Join-Path $runtimeMetadata $_ }
$arguments += $references | ForEach-Object { "/reference:$_" }
& $compiler $arguments $sources
if ($LASTEXITCODE -ne 0) { throw "C# compilation failed (exit $LASTEXITCODE)." }

Copy-Item -LiteralPath @($sdk.Core, $sdk.WinForms, $sdk.Loader) -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $native 'HtmlNotes.exe.config') -Destination ($binary + '.config') -Force
Get-ChildItem -LiteralPath $web -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $outputWeb -Recurse -Force
}
Write-Host "Built $binary"
