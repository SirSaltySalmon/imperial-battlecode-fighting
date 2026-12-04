<# : setup.cmd for Windows without bash. The batch lines below hand this whole file to Windows PowerShell,
@echo off
setlocal
set "IBC_SETUP_SCRIPT=%~f0"
set "IBC_SETUP_ARGS=%*"
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ([IO.File]::ReadAllText($env:IBC_SETUP_SCRIPT))" && exit /b 0 || exit /b 1
#>
# which runs everything from here on. The `exit` is on the same line as `powershell` because cmd reads a batch
# file line by line while it runs, and `update` replaces this file.
#
# Required, once, before ibc.cmd works: downloads the ibc built for this machine (the version in sdk\VERSION),
# checks it against sdk\SHA256SUMS, keeps it in sdk\bin\<target>\, puts ibc on PATH and installs compilers.
#
#   setup.cmd                   install ibc and the compilers for all bot languages
#   setup.cmd python rust cpp   install ibc and only the compilers for these languages (python needs none)
#   setup.cmd update            download the latest template and replace ibc, ibc.cmd, the setup scripts and
#                               sdk\ with it (bots\ and everything else stay as they are), then install
#
# Environment: IBC_INSTALL_DIR (default %USERPROFILE%\.ibc\bin), IBC_NO_MODIFY_PATH=1 (leave the user PATH
# alone), IBC_TEMPLATE_URL (the template archive `update` downloads), IBC_RELEASE_URL (where the ibc archives
# are, by default the template's GitHub releases). Uses only what Windows 10 and 11 ship: Windows PowerShell
# 5.1, curl.exe and tar.exe. No administrator rights, no prompts.

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $env:IBC_SETUP_SCRIPT
$InstallDir = if ($env:IBC_INSTALL_DIR) { $env:IBC_INSTALL_DIR.TrimEnd('\') } else { Join-Path $env:USERPROFILE '.ibc\bin' }
$TemplateUrl = if ($env:IBC_TEMPLATE_URL) { $env:IBC_TEMPLATE_URL } else { 'https://github.com/SirSaltySalmon/ibc-fighting-template/archive/refs/heads/main.tar.gz' }
$ReleaseUrl = if ($env:IBC_RELEASE_URL) { $env:IBC_RELEASE_URL.TrimEnd('/') } else { 'https://github.com/SirSaltySalmon/ibc-fighting-template/releases/download' }
$Updated = 'ibc', 'ibc.cmd', 'setup.sh', 'setup.cmd', 'sdk'
$CacheDir = Join-Path $env:LOCALAPPDATA 'ibc'

function Say($Message) { Write-Host "setup: $Message" }

# Runs a program; the caller checks $LASTEXITCODE. With 'Stop', Windows PowerShell 5.1 would turn anything the
# program writes to stderr (curl's progress bar) into an error whenever the output is redirected.
function Invoke-Native($Exe, [string[]]$Arguments) {
    $ErrorActionPreference = 'Continue'
    & $Exe @Arguments | Out-Host
}

function Get-Target {
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($arch -eq 'AMD64') { return 'x86_64-pc-windows-msvc' }
    if ($arch -eq 'ARM64') { return 'aarch64-pc-windows-msvc' }
    throw "no ibc build for Windows on $arch, only for AMD64 and ARM64"
}

function Get-Version($Dir) {
    $file = Join-Path $Dir 'sdk\VERSION'
    if (Test-Path -LiteralPath $file) { return "$(Get-Content -LiteralPath $file -TotalCount 1)".Trim() }
    return ''
}

function New-StageDir($Parent, $Prefix) {
    $dir = Join-Path $Parent ($Prefix + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $dir | Out-Null
    return $dir
}

# Moves each name from $From into $Into, parking what was there in $Old. On any failure, puts it all back.
function Move-Swap($Names, $From, $Into, $Old) {
    $done = @()
    try {
        foreach ($name in $Names) {
            $target = Join-Path $Into $name
            if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination (Join-Path $Old $name) }
            $done += $name
            Move-Item -LiteralPath (Join-Path $From $name) -Destination $target
        }
    } catch {
        $why = $_.Exception.Message
        foreach ($name in $done) {
            $target = Join-Path $Into $name
            $parked = Join-Path $Old $name
            # Moved in already (no longer in $From): take it out again, whether or not it replaced something.
            if (-not (Test-Path -LiteralPath (Join-Path $From $name))) {
                Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue
            }
            if (Test-Path -LiteralPath $parked) { Move-Item -LiteralPath $parked -Destination $target }
        }
        throw "could not replace $($Into): $why. Is ibc running? Nothing was changed."
    }
}

function Get-Tool($Name) {
    $tool = Join-Path $env:SystemRoot "System32\$Name"
    if (-not (Test-Path -LiteralPath $tool)) { throw "$tool is missing (Windows 10 1803 and later ship it)" }
    return $tool
}

# The ibc archive for this machine that the workspace in $Dir names: its version, file name and sha256 (lower
# case) from sdk\VERSION and sdk\SHA256SUMS.
function Get-Archive($Dir, $Target) {
    $version = Get-Version $Dir
    if (-not $version) { throw "$Dir\sdk\VERSION is missing; get sdk\ back with setup.cmd update" }
    $name = "ibc-$version-$Target.tar.gz"
    $sums = Join-Path $Dir 'sdk\SHA256SUMS'
    if (-not (Test-Path -LiteralPath $sums)) { throw "$sums is missing; get sdk\ back with setup.cmd update" }
    foreach ($line in Get-Content -LiteralPath $sums) {
        # sha256sum format: `<sha256>  <name>`, or `<sha256> *<name>` for a binary-mode line.
        $fields = @(-split $line)
        if ($fields.Count -eq 2 -and $fields[1].TrimStart('*') -eq $name) {
            return @{ Version = $version; Name = $name; Sha = $fields[0].ToLowerInvariant() }
        }
    }
    throw "$sums has no sha256 for $name"
}

# True when sdk\bin\<target>\ already holds the ibc.exe of $Archive.
function Test-Cached($Archive, $Target) {
    $dir = Join-Path $Root "sdk\bin\$Target"
    $sha = Join-Path $dir 'archive.sha256'
    (Test-Path -LiteralPath "$dir\ibc.exe") -and (Test-Path -LiteralPath $sha) -and
        ("$(Get-Content -LiteralPath $sha -TotalCount 1)".Trim() -eq $Archive.Sha)
}

# Downloads the ibc for this machine that sdk\VERSION and sdk\SHA256SUMS name, checks it and puts its ibc.exe in
# sdk\bin\<target>\ with the checked sha256 beside it. Does nothing if it is there already.
function Get-Ibc($Target) {
    $archive = Get-Archive $Root $Target
    if (Test-Cached $archive $Target) { return }
    $curl = Get-Tool 'curl.exe'
    $tar = Get-Tool 'tar.exe'
    $url = "$ReleaseUrl/v$($archive.Version)/$($archive.Name)"
    $dir = Join-Path $Root "sdk\bin\$Target"
    $stage = New-StageDir $Root '.ibc-download-'
    try {
        Say "downloading ibc $($archive.Version) for $Target from $url"
        Invoke-Native $curl '--fail', '--location', '--progress-bar', '--output', "$stage\$($archive.Name)", $url
        if ($LASTEXITCODE -ne 0) { throw "download failed: $url" }
        $got = (Get-FileHash -LiteralPath "$stage\$($archive.Name)" -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($got -ne $archive.Sha) {
            throw "$($archive.Name) has sha256 $got, but sdk\SHA256SUMS says $($archive.Sha); nothing was changed"
        }
        New-Item -ItemType Directory -Path "$stage\new", "$stage\old" | Out-Null
        # Only ibc.exe: the archive's viewer\ is ignored, setup installs the committed sdk\viewer\.
        Invoke-Native $tar '-xzf', "$stage\$($archive.Name)", '-C', "$stage\new", 'ibc.exe'
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath "$stage\new\ibc.exe")) {
            throw "could not unpack ibc.exe from $($archive.Name); nothing was changed"
        }
        [IO.File]::WriteAllText("$stage\new\archive.sha256", "$($archive.Sha)`n")
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        Move-Swap 'ibc.exe', 'archive.sha256' "$stage\new" $dir "$stage\old"
    } finally {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
    Say "checked and unpacked ibc $($archive.Version) into $dir"
}

function Update-Workspace($Target) {
    $curl = Get-Tool 'curl.exe'
    $tar = Get-Tool 'tar.exe'
    $stage = New-StageDir $Root '.ibc-update-'
    try {
        Say "downloading the latest template from $TemplateUrl"
        # No checksum to check: this is the same HTTPS download from GitHub that the first clone was.
        Invoke-Native $curl '--fail', '--location', '--progress-bar', '--output', "$stage\template.tar.gz", $TemplateUrl
        if ($LASTEXITCODE -ne 0) { throw "download failed: $TemplateUrl" }
        New-Item -ItemType Directory -Path "$stage\unpacked", "$stage\old" | Out-Null
        Invoke-Native $tar '-xzf', "$stage\template.tar.gz", '-C', "$stage\unpacked"
        if ($LASTEXITCODE -ne 0) { throw "could not unpack $TemplateUrl; nothing was changed" }
        # GitHub's archive wraps everything in one directory; a plain archive of the template does not.
        $new = "$stage\unpacked"
        if (-not (Test-Path -LiteralPath "$new\sdk\VERSION")) {
            $wrapped = Get-ChildItem -LiteralPath $new -Directory | Where-Object { Test-Path -LiteralPath "$($_.FullName)\sdk\VERSION" } | Select-Object -First 1
            if ($wrapped) { $new = $wrapped.FullName }
        }
        foreach ($name in $Updated + 'sdk\VERSION', 'sdk\SHA256SUMS') {
            if (-not (Test-Path -LiteralPath (Join-Path $new $name))) { throw "the downloaded template has no $name; nothing was changed" }
        }
        $old = Get-Version $Root
        # The archive the new template names; fails here, before any change, if it names none for this machine.
        $archive = Get-Archive $new $Target
        $latest = $archive.Version
        # Equal versions mean nothing to do, unless something an update would replace is missing here or the
        # cached ibc is not the one the new template names.
        $complete = (@($Updated | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Root $_)) }).Count -eq 0) -and
            (Test-Path -LiteralPath (Join-Path $Root 'sdk\viewer\index.html')) -and (Test-Cached $archive $Target)
        if ($old -and $old -eq $latest -and $complete) { Say "already up to date (ibc $latest)"; return }
        Move-Swap $Updated $new $Root "$stage\old"
        Say "updated the workspace from ibc $old to $latest (bots\ untouched)"
    } finally {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Test-SameFile($A, $B) {
    (Test-Path -LiteralPath $A) -and (Test-Path -LiteralPath $B) -and ((Get-FileHash -LiteralPath $A).Hash -eq (Get-FileHash -LiteralPath $B).Hash)
}

function Install-Ibc($Target) {
    $bin = Join-Path $Root "sdk\bin\$Target\ibc.exe"
    $viewer = Join-Path $Root 'sdk\viewer'
    if (-not (Test-Path -LiteralPath "$viewer\index.html")) { throw "$viewer\index.html is missing; get sdk\ back with setup.cmd update" }
    if ((Test-SameFile $bin "$InstallDir\ibc.exe") -and (Test-SameFile "$viewer\index.html" "$InstallDir\viewer\index.html")) {
        Say "ibc is already installed in $InstallDir"
        return
    }
    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
    $stage = New-StageDir (Split-Path -Parent $InstallDir) '.ibc-setup-'
    try {
        Copy-Item -LiteralPath $bin -Destination "$stage\ibc.exe"
        Copy-Item -LiteralPath $viewer -Destination "$stage\viewer" -Recurse
        # A browser download marks files as coming from the internet, which makes Windows warn before running them.
        Get-ChildItem -LiteralPath $stage -Recurse -File | Unblock-File
        New-Item -ItemType Directory -Path "$stage\old" | Out-Null
        Move-Swap 'ibc.exe', 'viewer' $stage $InstallDir "$stage\old"
    } finally {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
    Say "installed ibc $(Get-Version $Root) in $InstallDir"
}

# Adds the install directory to the user PATH in the registry, keeping its %VARIABLES% unexpanded (setx would
# expand them and truncate the value).
function Add-UserPath {
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
    try {
        $path = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $parts = @($path -split ';' | Where-Object { $_ })
        $present = $parts | Where-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -eq $InstallDir }
        if ($present) { return $false }
        if ($env:IBC_NO_MODIFY_PATH -eq '1') { Say "IBC_NO_MODIFY_PATH=1: not changing the user PATH; add $InstallDir to it to find ibc everywhere"; return $false }
        $key.SetValue('Path', (($parts + $InstallDir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
    } finally {
        $key.Close()
    }
    # Setting any user variable through .NET tells Explorer that the environment changed, so new terminals see it.
    [Environment]::SetEnvironmentVariable('IBC_SETUP_PING', '1', 'User')
    [Environment]::SetEnvironmentVariable('IBC_SETUP_PING', $null, 'User')
    Say "added $InstallDir to your user PATH; new terminals will find ibc"
    return $true
}

function Install-Compilers($Langs) {
    if ($Langs -contains 'python') { Say 'python bots need no compiler' }
    $names = @()
    if ($Langs -contains 'rust') {
        $names += 'rust'
        Say 'rust: installs Rust with rustup into ~\.rustup and ~\.cargo (a download of a few hundred MB), or only adds the wasm target if cargo is already installed'
    }
    if ($Langs -contains 'cpp') {
        $names += 'cpp'
        Say "cpp: downloads wasi-sdk (173 MB) into $CacheDir"
    }
    if ($names.Count -eq 0) { return }
    Invoke-Native "$InstallDir\ibc.exe" (@('toolchain', 'install') + $names)
    if ($LASTEXITCODE -ne 0) { throw "ibc toolchain install $names failed (ibc itself is installed; run setup.cmd $names to try again)" }
}

function Main {
    $update = $false
    $langs = @()
    foreach ($arg in @("$env:IBC_SETUP_ARGS" -split '\s+' | Where-Object { $_ })) {
        if ($arg -eq 'update') { $update = $true }
        elseif ('python', 'rust', 'cpp' -contains $arg) { $langs += $arg }
        else { throw "unknown argument: $arg (usage: setup.cmd [update] [python] [rust] [cpp])" }
    }
    # A plain setup prepares every language; an update installs compilers only when asked (a bot's first build
    # installs any that is missing anyway).
    if ($langs.Count -eq 0 -and -not $update) { $langs = 'python', 'rust', 'cpp' }
    $target = Get-Target
    if ($update) { Update-Workspace $target }
    Get-Ibc $target
    Install-Ibc $target
    $edited = Add-UserPath
    $onPath = ($env:Path -split ';' | Where-Object { $_.TrimEnd('\') -eq $InstallDir })
    if (-not $onPath) {
        Say 'to use ibc in this terminal now, run (PowerShell, then cmd):'
        Write-Host "`n    `$env:Path = `"$InstallDir;`$env:Path`"`n    set `"PATH=$InstallDir;%PATH%`"`n"
    }
    Install-Compilers $langs
    Say 'installed:'
    Write-Host "    ibc    $InstallDir  (remove: delete that directory)"
    if ($edited) { Write-Host "    PATH   your user PATH  (remove: Settings > 'Edit environment variables for your account')" }
    if ($langs -contains 'rust') { Write-Host '    rust   ~\.rustup, ~\.cargo  (remove: rustup self uninstall, if setup installed Rust)' }
    if ($langs -contains 'cpp') { Write-Host "    cpp    $CacheDir  (remove: delete that directory)" }
    Say 'done. Try:'
    if ((Get-Location).Path -ne $Root) { Write-Host "`n    cd `"$Root`"" -NoNewline }
    Write-Host "`n    ibc run bots/py-starter bots/py-starter`n    ibc view`n"
}

# Started by a double-click (Explorer ran `cmd /c setup.cmd`): keep the window open so the output can be read.
function Test-DoubleClick {
    try {
        $self = Get-CimInstance Win32_Process -Filter "ProcessId = $PID"
        $cmd = Get-CimInstance Win32_Process -Filter "ProcessId = $($self.ParentProcessId)"
        if ($cmd.CommandLine -notmatch '\s/c\s') { return $false }
        return (Get-Process -Id $cmd.ParentProcessId).ProcessName -eq 'explorer'
    } catch {
        return $false
    }
}

$code = 0
try { Main } catch { Write-Host "setup: error: $($_.Exception.Message)" -ForegroundColor Red; $code = 1 }
if (Test-DoubleClick) { Read-Host 'Press Enter to close' | Out-Null }
[Environment]::Exit($code)
