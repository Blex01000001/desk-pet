# Runs update-and-start.bat in a separate clone, with a local folder standing in
# for GitHub, and checks that it updates, opens the pet and can be run again.
$ErrorActionPreference = 'Stop'

$source = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$folder = Join-Path ([IO.Path]::GetTempPath()) "desk-pet-start-$PID"
$origin = Join-Path $folder 'origin.git'
$publisher = Join-Path $folder 'publisher'
$checkout = Join-Path $folder 'my checkout'
$electron = Join-Path $checkout 'node_modules\electron\dist\electron.exe'

function Invoke-Git {
    # Windows PowerShell treats git's progress on stderr as an error.
    $ErrorActionPreference = 'Continue'
    & git -c user.name=test -c user.email=test@example.com @args 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "git $args failed" }
}

function Get-Pet {
    @(Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $electron })
}

function Invoke-Bat {
    $bat = Join-Path $checkout 'update-and-start.bat'
    # No console input, so the pause after a failure does not wait forever.
    $run = Start-Process cmd.exe -ArgumentList "/d /c `"`"$bat`" < nul`"" -NoNewWindow -PassThru
    $null = $run.Handle
    if (-not $run.WaitForExit(300000)) { $run.Kill(); throw 'The BAT did not finish.' }
    if ($run.ExitCode -ne 0) { throw "The BAT ended with code $($run.ExitCode)." }
    if ((Get-Pet).Count -eq 0) { throw 'The pet is not running.' }
}

try {
    New-Item -ItemType Directory $folder | Out-Null
    Invoke-Git init --bare -b main $origin
    # CI checks out a single commit, which git refuses to push by default.
    Invoke-Git -C $origin config receive.shallowUpdate true
    Invoke-Git -C $source push $origin HEAD:refs/heads/main
    Invoke-Git clone $origin $checkout
    Invoke-Git -C $checkout switch -c feature

    # The update also changes the BAT itself while it is running.
    Invoke-Git clone $origin $publisher
    $publishedBat = Join-Path $publisher 'update-and-start.bat'
    $lines = @('@echo off') + @('rem A newer version') * 40 + @(Get-Content $publishedBat)
    Set-Content $publishedBat $lines -Encoding Ascii
    Invoke-Git -C $publisher commit -am 'Newer version'
    Invoke-Git -C $publisher push origin main

    Invoke-Bat
    $expected = git -C $publisher rev-parse HEAD
    $actual = git -C $checkout rev-parse HEAD
    if ($actual -ne $expected) { throw 'The checkout was not updated.' }
    $first = (Get-Pet).Id

    Invoke-Bat
    if ((Get-Pet).Id | Where-Object { $first -contains $_ }) { throw 'The old pet is still running.' }

    Write-Host 'Passed: the BAT updated the checkout, opened the pet and restarted it.'
} finally {
    Get-Pet | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
}
