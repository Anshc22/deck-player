param([string]$EvidenceFile)
$ErrorActionPreference='Stop'
$workspace=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$targets=@(
  [IO.Path]::GetFullPath((Join-Path $workspace 'dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe')),
  [IO.Path]::GetFullPath((Join-Path $workspace 'dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe'))
)
function Running { return @(Get-CimInstance Win32_Process | Where-Object {$_.ExecutablePath -in $targets}) }
if(-not ('DeckReleaseNormalClose' -as [type])){Add-Type @'
using System;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class DeckReleaseNormalClose {
 [StructLayout(LayoutKind.Sequential)] struct App { public uint pid; public System.Runtime.InteropServices.ComTypes.FILETIME start; }
 [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint handle,uint flags,StringBuilder key);
 [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint handle,uint files,string[] names,uint apps,App[] processes,uint services,string[] serviceNames);
 [DllImport("rstrtmgr.dll")] static extern int RmShutdown(uint handle,uint flags,IntPtr callback);
 [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint handle);
 public static void Close(uint pid) {
  var process=Process.GetProcessById((int)pid);long time=process.StartTime.ToFileTime();
  var app=new App {pid=pid,start=new System.Runtime.InteropServices.ComTypes.FILETIME {dwLowDateTime=unchecked((int)time),dwHighDateTime=unchecked((int)(time>>32))}};
  uint session;int result=RmStartSession(out session,0,new StringBuilder(64));
  if(result!=0)throw new Exception("RmStartSession "+result);
  try {
   result=RmRegisterResources(session,0,null,1,new[]{app},0,null);
   if(result!=0)throw new Exception("RmRegisterResources "+result);
   result=RmShutdown(session,0,IntPtr.Zero);
   if(result!=0)throw new Exception("Normal shutdown returned "+result+"; no force attempted");
   if(!process.WaitForExit(15000))throw new Exception("Deck did not close normally; no force attempted");
  } finally {RmEndSession(session);}
 }
}
'@}
$closed=@()
foreach($app in (Running | Where-Object {$_.CommandLine -notlike '*--type=*'})){
  [DeckReleaseNormalClose]::Close([uint32]$app.ProcessId)
  $closed+=[PSCustomObject]@{pid=$app.ProcessId;exe=$app.ExecutablePath;closed=$true;force=$false}
}
$timer=[Diagnostics.Stopwatch]::StartNew()
while((Running).Count){if($timer.Elapsed.TotalSeconds -gt 10){throw 'Deck processes remain; no force attempted'};Start-Sleep -Milliseconds 200}
$record=[PSCustomObject]@{timestamp=(Get-Date -Format 'yyyy-MM-ddTHH:mm:sszzz');method='Windows Restart Manager';flags=0;apps=$closed;remaining=0}
if($EvidenceFile){
  $target=[IO.Path]::GetFullPath((Join-Path $workspace $EvidenceFile))
  if(-not $target.StartsWith([IO.Path]::GetFullPath((Join-Path $workspace 'test/output'))+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Evidence must stay inside project test/output'}
  [IO.File]::WriteAllText($target,($record|ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
}
$record|ConvertTo-Json -Depth 5
