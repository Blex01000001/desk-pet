# Installs the packaged app without questions, opens it, and uninstalls it.
$ErrorActionPreference = 'Stop'

function Assert($condition, $message) {
    if (-not $condition) { throw "FAILED: $message" }
    Write-Host "ok: $message"
}

function Invoke-Installer($path) {
    $process = Start-Process -FilePath $path -ArgumentList '/S' -PassThru -Wait
    Assert ($process.ExitCode -eq 0) "$(Split-Path $path -Leaf) succeeds"
}

function Wait-Until($condition) {
    $deadline = (Get-Date).AddSeconds(60)
    while (-not (& $condition) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
    return [bool](& $condition)
}

$installed = Join-Path $env:LOCALAPPDATA 'Programs\desk-pet'
$userData = Join-Path $env:APPDATA 'desk-pet'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\desk-pet.lnk'

if (Test-Path $installed) { throw 'desk-pet is already installed here. Uninstall it before running this test.' }
$setup = @(Get-ChildItem 'release\desk-pet-setup-*.exe')
if ($setup.Count -ne 1) { throw "Expected one installer in release, found $($setup.Count)." }
Write-Host ('installer size: {0:n0} MB' -f ($setup[0].Length / 1MB))

Invoke-Installer $setup[0].FullName
$executable = Join-Path $installed 'desk-pet.exe'
Assert (Test-Path $executable) 'the app is installed for the current user'
Assert (Test-Path $shortcut) 'the Start menu has a shortcut'
foreach ($file in 'LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'LICENSE.LGPL-2.1.txt', 'LICENSE.electron.txt', 'LICENSES.chromium.html') {
    Assert (Test-Path (Join-Path $installed $file)) "$file is installed"
}

$programs = @(Get-ChildItem $installed -Recurse -Filter '*.exe' | Sort-Object Name | ForEach-Object Name)
Assert (($programs -join ', ') -eq 'desk-pet.exe, Uninstall desk-pet.exe') "no other programs are installed (found $($programs -join ', '))"

$env:DESK_PET_EXECUTABLE = $executable
node scripts/smoke.mjs
Assert ($LASTEXITCODE -eq 0) 'the installed app opens'
Assert (Test-Path $userData) 'the app keeps its data in the user profile'

Invoke-Installer (Join-Path $installed 'Uninstall desk-pet.exe')
# The uninstaller carries on from a temporary copy after its first process ends.
Assert (Wait-Until { -not (Test-Path $executable) }) 'the app is removed'
Assert (Wait-Until { -not (Test-Path $shortcut) }) 'the shortcut is removed'
Assert (Test-Path $userData) 'characters and settings are kept'
