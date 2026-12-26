# Extracts the packaged app into a temporary folder and opens it from there.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Assert($condition, $message) {
    if (-not $condition) { throw "FAILED: $message" }
    Write-Host "ok: $message"
}

$zip = @(Get-ChildItem 'release\desk-pet-*-win-x64.zip')
if ($zip.Count -ne 1) { throw "Expected one zip file in release, found $($zip.Count)." }
Write-Host ('zip size: {0:n0} MB' -f ($zip[0].Length / 1MB))

# The space checks that the app does not depend on a simple path.
$folder = Join-Path ([IO.Path]::GetTempPath()) "desk pet $([Guid]::NewGuid())"
try {
    # Expand-Archive fails here when npm was started from PowerShell 7.
    [IO.Compression.ZipFile]::ExtractToDirectory($zip[0].FullName, $folder)
    foreach ($file in 'LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'LICENSE.electron.txt', 'LICENSES.chromium.html') {
        Assert (Test-Path (Join-Path $folder $file)) "$file is included"
    }
    $programs = @(Get-ChildItem $folder -Recurse -Filter '*.exe' | ForEach-Object Name)
    Assert (($programs -join ', ') -eq 'desk-pet.exe') "no other programs are included (found $($programs -join ', '))"

    $env:DESK_PET_EXECUTABLE = Join-Path $folder 'desk-pet.exe'
    node scripts/smoke.mjs
    Assert ($LASTEXITCODE -eq 0) 'the extracted app opens'
}
finally {
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
}
