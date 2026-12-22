# 在打包、校验后安装同一份产物。历史版本保留在同一个桌面目录下。
param(
    [string]$DesktopDirectory = [Environment]::GetFolderPath('DesktopDirectory')
)
$ErrorActionPreference = 'Stop'
$desktop = (Resolve-Path -LiteralPath $DesktopDirectory).ProviderPath
$build = Join-Path (Split-Path $PSScriptRoot -Parent) 'desktop\dist-single'
$info = (Get-Item -LiteralPath (Join-Path $build '闲趣.exe')).VersionInfo
if ($info.ProductName -ne '闲趣' -or $info.FileVersion -notmatch '^\d+\.\d+\.\d+\.0$') {
    throw '请先构建闲趣桌面版。'
}

$name = '闲趣 v' + ([version]$info.FileVersion).ToString(3)
$group = Join-Path $desktop '闲趣版本'
$target = Join-Path $group $name
$exe = Join-Path $target '闲趣.exe'
$link = Join-Path $desktop '闲趣.lnk'
$files = @('闲趣.exe', '使用说明.txt')

function Assert-LocalEntry([string]$Path, [bool]$Directory) {
    $entry = Get-Item -LiteralPath $Path -Force
    if ($entry.PSIsContainer -ne $Directory -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "目标类型不符或存在重定向，已停止安装。$Path"
    }
}

$existing = Test-Path -LiteralPath $link
if ($existing) { Assert-LocalEntry $link $false }
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
if ($existing) {
    $pattern = '^' + [regex]::Escape($desktop) + '\\(?:闲趣版本\\)?闲趣 v\d+\.\d+\.\d+\\闲趣\.exe$'
    if ($shortcut.TargetPath -notmatch $pattern -or $shortcut.Arguments) {
        throw '桌面已有自定义闲趣快捷方式，已保留原设置。'
    }
}

foreach ($folder in @($group, $target)) {
    if (-not (Test-Path -LiteralPath $folder)) {
        [IO.Directory]::CreateDirectory($folder) | Out-Null
    }
    Assert-LocalEntry $folder $true
}

# 同一版本重复安装可以补齐缺失文件，遇到内容不同的同名文件时不覆盖。
$hashes = @{}
foreach ($file in $files) {
    $hashes[$file] = (Get-FileHash -LiteralPath (Join-Path $build $file)).Hash
    $path = Join-Path $target $file
    if (Test-Path -LiteralPath $path) {
        Assert-LocalEntry $path $false
        if ((Get-FileHash -LiteralPath $path).Hash -ne $hashes[$file]) {
            throw "同版本文件内容不同，已保留现有文件。$path"
        }
    }
}
foreach ($file in $files) {
    $path = Join-Path $target $file
    if (-not (Test-Path -LiteralPath $path)) {
        [IO.File]::Copy((Join-Path $build $file), $path, $false)
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne $hashes[$file]) { throw "安装校验失败。$path" }
}

$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $target
$shortcut.IconLocation = $exe + ',0'
$shortcut.Description = $name
$shortcut.Save()
$saved = $shell.CreateShortcut($link)
if ($saved.TargetPath -ne $exe -or $saved.WorkingDirectory -ne $target -or $saved.IconLocation -ne ($exe + ',0')) {
    throw '快捷方式校验失败。'
}
Write-Output "已安装 $exe"
