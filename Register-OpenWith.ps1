[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'dist\HtmlNotes.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw 'Build the editor with Build.ps1 before registering it in Open with.'
}

$label = 'HTML Notes'
$programId = 'HtmlNotes.Html'
$openCommand = '"{0}" "%1"' -f $exe
$capabilities = 'Software\HtmlNotes\Capabilities'
$registry = [Microsoft.Win32.Registry]::CurrentUser

function Set-UserValue([string]$Path, [string]$Name, $Value, [Microsoft.Win32.RegistryValueKind]$Kind = 'String') {
    $key = $registry.CreateSubKey($Path)
    try { $key.SetValue($Name, $Value, $Kind) }
    finally { $key.Dispose() }
}

$prog = "Software\Classes\$programId"
$app = 'Software\Classes\Applications\HtmlNotes.exe'
Set-UserValue $prog '' $label
Set-UserValue "$prog\DefaultIcon" '' ('"{0}",0' -f $exe)
Set-UserValue "$prog\shell\open\command" '' $openCommand
Set-UserValue $app 'FriendlyAppName' $label
Set-UserValue "$app\SupportedTypes" '.html' ''
Set-UserValue "$app\shell\open\command" '' $openCommand
Set-UserValue 'Software\Classes\.html\OpenWithProgids' $programId ([byte[]]@()) ([Microsoft.Win32.RegistryValueKind]::None)
Set-UserValue $capabilities 'ApplicationName' $label
Set-UserValue $capabilities 'ApplicationDescription' 'Edit HTML notes and view HTML pages.'
Set-UserValue "$capabilities\FileAssociations" '.html' $programId
Set-UserValue 'Software\RegisteredApplications' 'HtmlNotes' $capabilities

Write-Host 'HTML Notes is registered for Open with. To enable double-click, select it as the .html default in Windows Settings.'
