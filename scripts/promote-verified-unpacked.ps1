param([Parameter(Mandatory=$true)][string]$StageRoot,[Parameter(Mandatory=$true)][string]$EvidenceRoot,[switch]$AllowRemovedFiles)
$ErrorActionPreference='Stop'
$workspace=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$dist=Join-Path $workspace 'dist'
function Scoped([string]$value,[string]$scope){
  $absolute=[IO.Path]::GetFullPath($value)
  if(-not $absolute.StartsWith($scope+'\',[StringComparison]::OrdinalIgnoreCase)){throw "Path escapes scope: $absolute"}
  if(Test-Path -LiteralPath $absolute){
    $item=Get-Item -LiteralPath $absolute
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Reparse target: $absolute"}
    if($item.PSIsContainer -and @(Get-ChildItem -LiteralPath $absolute -Recurse -Attributes ReparsePoint).Count){throw "Reparse tree: $absolute"}
  }
  return $absolute
}
function RequireClosed {
  $running=@(Get-CimInstance Win32_Process | Where-Object {$_.Name -like 'Deck*.exe' -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dist+'\',[StringComparison]::OrdinalIgnoreCase)})
  if($running.Count){throw 'A packaged Deck app is running; close it normally before promotion.'}
}
function Records([string]$root){
  return @(Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName | ForEach-Object {
    [pscustomobject]@{path=$_.FullName.Substring($root.Length+1);bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}
  })
}
$stage=Scoped ([IO.Path]::GetFullPath((Join-Path $workspace $StageRoot))) $dist
$evidence=Scoped ([IO.Path]::GetFullPath((Join-Path $workspace $EvidenceRoot))) $workspace
$rollback=Join-Path $workspace '.rollback'
New-Item -ItemType Directory -Path $evidence,$rollback -Force | Out-Null
RequireClosed
$names=@('standard-arm64','arm64')
$expected=@{}
foreach($name in $names){
  $edition=if($name -eq 'arm64'){'torrents'}else{'standard'}
  $checks=Get-Content -LiteralPath (Join-Path $evidence "$edition/results.json") -Raw | ConvertFrom-Json
  if(@($checks.checks).Count -lt 9 -or @($checks.checks | Where-Object {-not $_.ok}).Count -or @($checks.errors).Count){throw "Packaged UI checks failed: $edition"}
  $source=Scoped (Join-Path $stage $name) $stage
  $target=Scoped (Join-Path $dist $name) $dist
  $expected[$name]=Records $source
  if(-not $expected[$name].Count){throw "Empty stage: $name"}
}
$expected | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'staged-files.json') -Encoding UTF8
function Find-SevenZip {
  $cacheRoot = Join-Path $env:LOCALAPPDATA 'electron-builder/Cache'
  if (Test-Path -LiteralPath $cacheRoot) {
    $dirs = Get-ChildItem -LiteralPath $cacheRoot -Directory -Filter '7zip@*' | Sort-Object Name -Descending
    foreach ($d in $dirs) {
      $hit = Get-ChildItem -LiteralPath $d.FullName -Recurse -Filter '7za.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($hit) { return $hit.FullName }
    }
  }
  $nmRoot = Join-Path $workspace 'node_modules/7zip-bin'
  if (Test-Path -LiteralPath $nmRoot) {
    $hit = Get-ChildItem -LiteralPath $nmRoot -Recurse -Filter '7za.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}
$zipTool=Find-SevenZip
Add-Type -AssemblyName System.IO.Compression.FileSystem
$previous=@{}
foreach($name in $names){
  $target=Scoped (Join-Path $dist $name) $dist
  $previous[$name]=Records $target
  $label=if($name -eq 'arm64'){'torrents-arm64'}else{'standard-arm64'}
  $temporary=Scoped (Join-Path $rollback "$label.next.zip") $rollback
  if(Test-Path -LiteralPath $temporary){throw "Rollback staging file already exists: $temporary"}
  if($zipTool){
    Push-Location $dist
    try{& $zipTool a -tzip -mx=3 -y $temporary $name | Out-Null;if($LASTEXITCODE -ne 0){throw "Rollback archive failed: $name"}}finally{Pop-Location}
    & $zipTool t $temporary | Out-Null;if($LASTEXITCODE -ne 0){throw "Rollback archive integrity failed: $name"}
  }else{
    $zip=[IO.Compression.ZipFile]::Open($temporary,[IO.Compression.ZipArchiveMode]::Create)
    try{
      foreach($record in $previous[$name]){
        $full=Join-Path $target $record.path
        $entryName=$name+'/'+$record.path.Replace('\','/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$full,$entryName,[IO.Compression.CompressionLevel]::Fastest) | Out-Null
      }
    }finally{$zip.Dispose()}
  }
  $archive=[IO.Compression.ZipFile]::OpenRead($temporary)
  try{
    foreach($record in $previous[$name]){
      $entry=$archive.GetEntry($name+'/'+$record.path.Replace('\','/'))
      if(-not $entry -or $entry.Length -ne $record.bytes){throw "Rollback file missing: $name/$($record.path)"}
      $stream=$entry.Open();$hasher=[Security.Cryptography.SHA256]::Create()
      try{$hash=[BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose();$hasher.Dispose()}
      if($hash -ne $record.sha256){throw "Rollback hash mismatch: $name/$($record.path)"}
    }
  }finally{$archive.Dispose()}
  Move-Item -LiteralPath $temporary -Destination (Join-Path $rollback "$label.zip") -Force
}
$previous | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'previous-files.json') -Encoding UTF8
RequireClosed
$swapped=@()
try{
  foreach($name in $names){
    $source=Scoped (Join-Path $stage $name) $stage
    $target=Scoped (Join-Path $dist $name) $dist
    $backup=Scoped (Join-Path $dist ($name+'.old')) $dist
    if(Test-Path -LiteralPath $backup){throw "Stale backup directory already exists: $backup"}
    if(-not $AllowRemovedFiles){
      $extras=@(Get-ChildItem -LiteralPath $target -Recurse -File | Where-Object {$_.FullName.Substring($target.Length+1) -notin $expected[$name].path})
      if($extras.Count){throw "Unexpected old runtime files in $name; refusing a partial replacement (pass -AllowRemovedFiles if removals are intentional)"}
    }
    Move-Item -LiteralPath $target -Destination $backup
    $swapped+=[pscustomobject]@{name=$name;target=$target;backup=$backup;source=$source}
    Move-Item -LiteralPath $source -Destination $target
    foreach($record in $expected[$name]){if((Get-FileHash -LiteralPath (Join-Path $target $record.path) -Algorithm SHA256).Hash -ne $record.sha256){throw "Promoted hash mismatch: $name/$($record.path)"}}
  }
  foreach($entry in $swapped){
    if(Test-Path -LiteralPath $entry.backup){Remove-Item -LiteralPath $entry.backup -Recurse -Force}
  }
}catch{
  foreach($entry in $swapped){
    if(Test-Path -LiteralPath $entry.target){
      if(-not (Test-Path -LiteralPath $entry.source)){Move-Item -LiteralPath $entry.target -Destination $entry.source -ErrorAction SilentlyContinue}
      else{Remove-Item -LiteralPath $entry.target -Recurse -Force -ErrorAction SilentlyContinue}
    }
    if(Test-Path -LiteralPath $entry.backup){Move-Item -LiteralPath $entry.backup -Destination $entry.target}
  }
  throw
}
[pscustomobject]@{at=Get-Date -Format 'yyyy-MM-ddTHH:mm:sszzz';editions=$names;filesVerified=($expected.Values | ForEach-Object {$_.Count} | Measure-Object -Sum).Sum;rollback='Compressed prior releases in .rollback';promoted=$true} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidence 'promotion.json') -Encoding UTF8
Write-Output 'PASS both complete runtimes promoted; prior release archives and all promoted hashes verified'
