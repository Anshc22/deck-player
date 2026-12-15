param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference='Stop'
$src = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class RmLock {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct RM_UNIQUE_PROCESS {
    public int dwProcessId;
    public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType;
    public uint AppStatus;
    public uint TSSessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
  }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmStartSession(out uint pSessionHandle, int dwSessionFlags, System.Text.StringBuilder strSessionKey);
  [DllImport("rstrtmgr.dll")]
  static extern int RmEndSession(uint pSessionHandle);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmRegisterResources(uint pSessionHandle, uint nFiles, string[] rgsFilenames, uint nApplications, RM_UNIQUE_PROCESS[] rgApplications, uint nServices, string[] rgsServiceNames);
  [DllImport("rstrtmgr.dll")]
  static extern int RmGetList(uint dwSessionHandle, out uint pnProcInfoNeeded, ref uint pnProcInfo, [In, Out] RM_PROCESS_INFO[] rgAffectedApps, ref uint lpdwRebootReasons);

  public static string[] Who(string file) {
    var key = new System.Text.StringBuilder(512);
    uint handle; int rc = RmStartSession(out handle, 0, key);
    if (rc != 0) throw new Exception("RmStartSession failed " + rc);
    try {
      string[] files = new string[] { file };
      rc = RmRegisterResources(handle, 1, files, 0, null, 0, null);
      if (rc != 0) throw new Exception("RmRegisterResources failed " + rc);
      uint needed = 0, count = 0, reasons = 0;
      rc = RmGetList(handle, out needed, ref count, null, ref reasons);
      if (rc == 234 && needed > 0) {
        count = needed;
        var arr = new RM_PROCESS_INFO[count];
        rc = RmGetList(handle, out needed, ref count, arr, ref reasons);
        if (rc != 0) throw new Exception("RmGetList failed " + rc);
        var outList = new List<string>();
        for (int i = 0; i < count; i++) {
          outList.Add(arr[i].Process.dwProcessId + "|" + arr[i].strAppName + "|" + arr[i].strServiceShortName + "|" + arr[i].ApplicationType);
        }
        return outList.ToArray();
      }
      if (rc == 0) return new string[0];
      return new string[] { "RmGetList rc=" + rc };
    } finally { RmEndSession(handle); }
  }
}
'@
Add-Type -TypeDefinition $src -Language CSharp
$abs = (Resolve-Path -LiteralPath $Path).Path
$rows = [RmLock]::Who($abs)
if (-not $rows.Count) { Write-Output 'no locker reported' }
foreach ($row in $rows) { Write-Output $row }
