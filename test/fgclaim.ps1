# Test-only helper: try to bring Deck to the OS foreground.
# Windows refuses TOPMOST (and foreground) to background windows while the user
# is active elsewhere, so the pin test needs real foreground to assert flipping.
# Tries AttachThreadInput + a brief foreground-lock-timeout lift (restored after).
# Prints: set=<True|False> fgpid=<pid> lockwas=<ms>  (or NOTFOUND)
# Exit is always 0 — the caller branches on fgpid, never on this script failing.
$code = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class FGClaim2 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint fpid);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, ref uint c, uint d);
  [DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool SystemParametersInfoSet(uint a, uint b, IntPtr c, uint d);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint t1, uint t2, bool attach);
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc e, IntPtr p);
  public static string Claim(string title) {
    IntPtr target = IntPtr.Zero;
    EnumWindows((h, p) => {
      try {
        StringBuilder t = new StringBuilder(256);
        GetWindowText(h, t, 256);
        if (t.ToString() == title) { target = h; return false; }
      } catch {} return true;
    }, IntPtr.Zero);
    if (target == IntPtr.Zero) return "NOTFOUND";
    uint oldT = 0;
    SystemParametersInfo(0x2000, 0, ref oldT, 0);
    SystemParametersInfoSet(0x2001, 0, IntPtr.Zero, 0);
    IntPtr fg = GetForegroundWindow();
    uint myTid = GetCurrentThreadId();
    uint fgTid = 0;
    GetWindowThreadProcessId(fg, out fgTid);
    AttachThreadInput(myTid, fgTid, true);
    bool ok = SetForegroundWindow(target);
    AttachThreadInput(myTid, fgTid, false);
    SystemParametersInfoSet(0x2001, oldT, IntPtr.Zero, 0);
    uint nowPid = 0;
    IntPtr now = GetForegroundWindow();
    GetWindowThreadProcessId(now, out nowPid);
    return "set=" + ok.ToString() + " fgpid=" + nowPid.ToString() + " lockwas=" + oldT.ToString();
  }
}
'@
Add-Type -TypeDefinition $code
[FGClaim2]::Claim($args[0])
