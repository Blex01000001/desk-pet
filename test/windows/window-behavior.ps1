# Starts the built app and checks, with the real cursor, that the pet stays on
# top and only catches the mouse where it is visible.
$ErrorActionPreference = 'Stop'

Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class Native {
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string className, string title);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
}
'@

function Assert($condition, $message) {
    if (-not $condition) { throw "FAILED: $message" }
    Write-Host "ok: $message"
}

# Moves the cursor to a spot given as a fraction of the window, waits for the
# app to react, and tells whether the pet window is what a click would reach.
function Test-PetCatchesMouse($window, $rect, $fractionX, $fractionY) {
    $point = New-Object Native+Point
    $point.X = [int]($rect.Left + ($rect.Right - $rect.Left) * $fractionX)
    $point.Y = [int]($rect.Top + ($rect.Bottom - $rect.Top) * $fractionY)
    if (-not [Native]::SetCursorPos($point.X, $point.Y)) { throw 'Could not move the cursor.' }
    Start-Sleep -Milliseconds 500
    $GA_ROOT = 2
    $target = [Native]::GetAncestor([Native]::WindowFromPoint($point), $GA_ROOT)
    return $target -eq $window
}

[void][Native]::SetProcessDPIAware()
$electron = node -p "require('electron')"
$app = Start-Process -FilePath $electron -ArgumentList '.' -PassThru

try {
    $window = [IntPtr]::Zero
    $deadline = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $deadline) {
        $window = [Native]::FindWindow([NullString]::Value, 'desk-pet ready')
        if ($window -ne [IntPtr]::Zero -and [Native]::IsWindowVisible($window)) { break }
        Start-Sleep -Milliseconds 250
    }
    Assert ($window -ne [IntPtr]::Zero -and [Native]::IsWindowVisible($window)) 'the pet window is visible'

    $GWL_EXSTYLE = -20
    $WS_EX_TOPMOST = 0x8
    Assert ([Native]::GetWindowLong($window, $GWL_EXSTYLE) -band $WS_EX_TOPMOST) 'the pet stays on top'

    $rect = New-Object Native+Rect
    [void][Native]::GetWindowRect($window, [ref]$rect)
    Assert (-not (Test-PetCatchesMouse $window $rect 0.05 0.1)) 'a transparent corner lets the mouse through'
    Assert (Test-PetCatchesMouse $window $rect 0.5 0.7) 'the body catches the mouse'
    Assert (-not (Test-PetCatchesMouse $window $rect 0.95 0.1)) 'the mouse passes through again after leaving the body'
}
finally {
    if (-not $app.HasExited) { taskkill /PID $app.Id /T /F | Out-Null }
}
# taskkill sets the exit code of the script unless it is replaced here.
exit 0
