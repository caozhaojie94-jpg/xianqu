$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$desktop = $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$lib = Join-Path $desktop 'lib'
$html = Join-Path $root 'leisure-games.html'
$outDir = Join-Path $desktop 'dist-single'
$stage = Join-Path $desktop '_stage'
$package = Join-Path $stage '闲趣桌面版'
$zip = Join-Path $root '闲趣桌面版-Windows.zip'

if (-not (Test-Path $csc)) { throw '找不到 .NET Framework 4.x 编译器 csc.exe。' }
if (-not (Test-Path $html)) { throw '找不到 leisure-games.html，请先构建前端资源。' }

if (Test-Path $outDir) { Remove-Item -LiteralPath $outDir -Recurse -Force }
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
New-Item -ItemType Directory -Path $package -Force | Out-Null

& $csc /nologo /target:winexe /platform:x64 /optimize+ /utf8output `
  /win32icon:"$(Join-Path $desktop 'assets\app.ico')" `
  /win32manifest:"$(Join-Path $desktop 'src\app.manifest')" `
  /resource:"$html,app.html" `
  /resource:"$(Join-Path $lib 'Microsoft.Web.WebView2.Core.dll'),webview-core" `
  /resource:"$(Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll'),webview-winforms" `
  /resource:"$(Join-Path $lib 'WebView2Loader.dll'),webview-loader" `
  /reference:System.dll `
  /reference:System.Core.dll `
  /reference:System.Drawing.dll `
  /reference:System.Windows.Forms.dll `
  /reference:"$(Join-Path $lib 'Microsoft.Web.WebView2.Core.dll')" `
  /reference:"$(Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll')" `
  /out:"$(Join-Path $outDir 'XianQu.exe')" `
  "$(Join-Path $desktop 'src\Program.cs')" `
  "$(Join-Path $desktop 'src\AssemblyInfo.cs')"

if ($LASTEXITCODE -ne 0) { throw '桌面版编译失败。' }

Move-Item -LiteralPath (Join-Path $outDir 'XianQu.exe') -Destination (Join-Path $outDir '闲趣.exe') -Force
Copy-Item -LiteralPath (Join-Path $desktop '使用说明.txt') -Destination $outDir -Force

if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Path $package -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $outDir '闲趣.exe') -Destination $package -Force
Copy-Item -LiteralPath (Join-Path $desktop '使用说明.txt') -Destination $package -Force

if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path $package -DestinationPath $zip -CompressionLevel Optimal

$exe = Get-Item (Join-Path $outDir '闲趣.exe')
$archive = Get-Item $zip
Write-Host ''
Write-Host ('已生成：' + $exe.FullName)
Write-Host ('大小：' + [math]::Round($exe.Length / 1MB, 2) + ' MB')
Write-Host ('已打包：' + $archive.FullName)
Write-Host ('压缩包：' + [math]::Round($archive.Length / 1KB, 0) + ' KB')
