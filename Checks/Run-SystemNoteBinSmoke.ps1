[CmdletBinding()]
param([Parameter(Mandatory)][string]$ProbeRoot,[switch]$CompileOnly)
$ErrorActionPreference='Stop'
$probe=(New-Item -ItemType Directory -Path (Join-Path $ProbeRoot ('BinTest-'+[guid]::NewGuid().ToString('N')))).FullName
$exe=Join-Path $probe 'BinSmoke.exe'
$native=Join-Path (Split-Path -Parent $PSScriptRoot) 'Native\SystemNoteBin.cs'
$test=Join-Path $PSScriptRoot 'SystemNoteBinSmoke.cs'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /langversion:5 /codepage:65001 "/out:$exe" $native $test
if ($LASTEXITCODE) {throw 'Build failed'}
if($CompileOnly){return}
& $exe
if ($LASTEXITCODE) {throw 'Windows restore probe failed'}

