# Starts the built app and checks, with the real cursor, that the pet stays on
# top, only catches the mouse where it is visible, and can be dragged at the
# common display scales.
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Diagnostics;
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
    [DllImport("user32.dll")]
    public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);

    public struct Smoothness { public double UpdatesPerSecond, LongestGapMs; public int LargestLag; }

    // Sweeps the cursor 600 pixels left and back in two seconds, as a 125 Hz
    // mouse would, and watches how often the window follows.
    public static Smoothness Sweep(IntPtr window, int x, int y) {
        const double DurationMs = 2000, StepMs = 8;
        const int Distance = 600;
        Rect rect;
        GetWindowRect(window, out rect);
        int offset = rect.Left - x, left = rect.Left, updates = 0, cursorX = x;
        double nextStep = 0, lastUpdate = 0;
        Smoothness result = new Smoothness();
        Stopwatch clock = Stopwatch.StartNew();
        while (true) {
            double now = clock.Elapsed.TotalMilliseconds;
            if (now >= DurationMs) break;
            if (now >= nextStep) {
                double progress = now / DurationMs * 2;
                cursorX = x - (int)(Distance * (progress < 1 ? progress : 2 - progress));
                SetCursorPos(cursorX, y);
                nextStep += StepMs;
            }
            GetWindowRect(window, out rect);
            if (rect.Left == left) continue;
            left = rect.Left;
            updates++;
            result.LongestGapMs = Math.Max(result.LongestGapMs, now - lastUpdate);
            result.LargestLag = Math.Max(result.LargestLag, Math.Abs(left - offset - cursorX));
            lastUpdate = now;
        }
        SetCursorPos(x, y);
        result.UpdatesPerSecond = updates / DurationMs * 1000;
        return result;
    }
}
'@

function Assert($condition, $message) {
    if (-not $condition) { throw "FAILED: $message" }
    Write-Host "ok: $message"
}

function Move-Cursor($x, $y) {
    if (-not [Native]::SetCursorPos($x, $y)) { throw 'Could not move the cursor.' }
}

function Get-PetRect($window) {
    $rect = New-Object Native+Rect
    if (-not [Native]::GetWindowRect($window, [ref]$rect)) { throw 'The pet window is gone.' }
    return $rect
}

# Returns a spot given as a fraction of the window in screen coordinates.
function Get-PetPoint($rect, $fractionX, $fractionY) {
    $point = New-Object Native+Point
    $point.X = [int]($rect.Left + ($rect.Right - $rect.Left) * $fractionX)
    $point.Y = [int]($rect.Top + ($rect.Bottom - $rect.Top) * $fractionY)
    return $point
}

# Moves the cursor to a spot, waits for the app to react, and tells whether the
# pet window is what a click there would reach.
function Test-PetCatchesMouse($window, $rect, $fractionX, $fractionY) {
    $point = Get-PetPoint $rect $fractionX $fractionY
    Move-Cursor $point.X $point.Y
    Start-Sleep -Milliseconds 500
    $GA_ROOT = 2
    $target = [Native]::GetAncestor([Native]::WindowFromPoint($point), $GA_ROOT)
    return $target -eq $window
}

function Send-Space {
    $VK_SPACE = 0x20
    $KEYEVENTF_KEYUP = 0x2
    [Native]::keybd_event($VK_SPACE, 0x39, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 50
    [Native]::keybd_event($VK_SPACE, 0x39, $KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 300
}

# Counts the different pictures that the screen shows at the pet during two seconds.
function Get-PictureCount($window) {
    $rect = Get-PetRect $window
    $bitmap = New-Object Drawing.Bitmap ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $pictures = foreach ($index in 1..10) {
        $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size)
        $stream = New-Object IO.MemoryStream
        $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Bmp)
        [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream.ToArray()))
        Start-Sleep -Milliseconds 200
    }
    $graphics.Dispose()
    $bitmap.Dispose()
    return @($pictures | Select-Object -Unique).Count
}

function Assert-PetSize($rect, $scale, $moment) {
    $width = $rect.Right - $rect.Left
    $height = $rect.Bottom - $rect.Top
    $expectedWidth = 320 * [double]$scale
    $expectedHeight = 180 * [double]$scale
    Assert ([Math]::Abs($width - $expectedWidth) -le 1 -and [Math]::Abs($height - $expectedHeight) -le 1) "the size $moment is $expectedWidth x $expectedHeight (found $width x $height)"
}

function Start-Pet($scale, $profileDirectory) {
    return Start-Process -FilePath $electron -PassThru -ArgumentList @(
        '.', "--force-device-scale-factor=$scale", "--user-data-dir=`"$profileDirectory`""
    )
}

function Wait-PetWindow {
    $deadline = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $deadline) {
        $window = [Native]::FindWindow([NullString]::Value, 'desk-pet ready')
        if ($window -ne [IntPtr]::Zero -and [Native]::IsWindowVisible($window)) { return $window }
        Start-Sleep -Milliseconds 250
    }
    throw 'FAILED: the pet window did not appear'
}

function Stop-Pet($app) {
    if (-not $app.HasExited) {
        taskkill /PID $app.Id /T /F | Out-Null
        $app.WaitForExit()
    }
}

function Test-Pet($scale) {
    Write-Host "Display scale $scale"
    $profileDirectory = Join-Path ([IO.Path]::GetTempPath()) "desk-pet-test-$([Guid]::NewGuid())"
    $app = Start-Pet $scale $profileDirectory
    try {
        $window = Wait-PetWindow
        $GWL_EXSTYLE = -20
        $WS_EX_TOPMOST = 0x8
        Assert ([Native]::GetWindowLong($window, $GWL_EXSTYLE) -band $WS_EX_TOPMOST) 'the pet stays on top'

        $before = Get-PetRect $window
        Assert-PetSize $before $scale 'at the start'
        Assert (-not (Test-PetCatchesMouse $window $before 0.05 0.1)) 'a transparent corner lets the mouse through'
        Assert (-not (Test-PetCatchesMouse $window $before 0.95 0.1)) 'the other corner lets the mouse through'
        Assert (Test-PetCatchesMouse $window $before 0.5 0.7) 'the body catches the mouse'

        $MOUSEEVENTF_LEFTDOWN = 0x2
        $MOUSEEVENTF_LEFTUP = 0x4
        $grab = Get-PetPoint $before 0.5 0.7
        [Native]::mouse_event($MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 200
        $smoothness = [Native]::Sweep($window, $grab.X, $grab.Y)
        Write-Host ('drag: {0:n0} updates per second, longest gap {1:n0} ms, largest lag {2} px' -f $smoothness.UpdatesPerSecond, $smoothness.LongestGapMs, $smoothness.LargestLag)
        Assert ($smoothness.UpdatesPerSecond -ge 40) 'dragging is smooth'
        foreach ($step in 1..60) {
            Move-Cursor ($grab.X - 5 * $step) ($grab.Y - 3 * $step)
            Start-Sleep -Milliseconds 20
        }
        Start-Sleep -Milliseconds 200
        [Native]::mouse_event($MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 500

        $after = Get-PetRect $window
        $movedX = $after.Left - $before.Left
        $movedY = $after.Top - $before.Top
        # Whole window coordinates can be up to two pixels apart at these scales.
        Assert ([Math]::Abs($movedX + 300) -le 2 -and [Math]::Abs($movedY + 180) -le 2) "the pet follows the cursor (moved $movedX, $movedY)"
        Assert-PetSize $after $scale 'after dragging'

        Move-Cursor 10 10
        Start-Sleep -Milliseconds 300
        $rested = Get-PetRect $window
        Assert ($rested.Left -eq $after.Left -and $rested.Top -eq $after.Top) 'the pet stays where it was dropped'

        # The drag has made the pet the active window, as a click does.
        Assert ([Native]::GetForegroundWindow() -eq $window) 'the pet receives keys after it was clicked'
        Send-Space
        $pictures = Get-PictureCount $window
        Assert ($pictures -eq 1) "the space bar pauses the pet (saw $pictures pictures)"
        Send-Space
        $pictures = Get-PictureCount $window
        Assert ($pictures -gt 1) "the space bar lets the pet go on (saw $pictures pictures)"

        Stop-Pet $app
        $app = Start-Pet $scale $profileDirectory
        $restarted = Get-PetRect (Wait-PetWindow)
        Assert-PetSize $restarted $scale 'after a restart'
        Assert ([Math]::Abs($restarted.Left - $after.Left) -le 1 -and [Math]::Abs($restarted.Top - $after.Top) -le 1) 'the position is remembered after a restart'
    }
    finally {
        Stop-Pet $app
        Remove-Item $profileDirectory -Recurse -Force -ErrorAction SilentlyContinue
    }
}

[void][Native]::SetProcessDPIAware()
$electron = node -p "require('electron')"
foreach ($scale in '1', '1.25', '1.5') { Test-Pet $scale }
# taskkill sets the exit code of the script unless it is replaced here.
exit 0
