# run-jsx.ps1 — execute ExtendScript (JSX) inside Adobe Premiere Pro via the
# Claude Premiere Bridge CEP extension (localhost HTTP on 127.0.0.1:3017).
# Usage:
#   powershell -File run-jsx.ps1 -Status                       # bridge alive?
#   powershell -File run-jsx.ps1 -EnsureRunning [-Project p]   # launch PPRO + wait for bridge
#   powershell -File run-jsx.ps1 -Code 'return app.version;'
#   powershell -File run-jsx.ps1 -Script C:\path\to\script.jsx [-TimeoutSec 900]
# JSX is wrapped in an IIFE with try/catch + a JSON.stringify shim (__str).
# End your JSX with `return <string>`. Long renders block: raise -TimeoutSec.
# Output: "[OK] <value>" | "[JSXERROR] line N: <msg>" | "EvalScript error." (host-side syntax error)
[CmdletBinding()]
param(
  [string]$Script,
  [string]$Code,
  [switch]$NoWrap,
  [switch]$Status,
  [switch]$EnsureRunning,
  [string]$Project,
  [int]$TimeoutSec = 300,
  [int]$LaunchWaitSec = 300
)
$ErrorActionPreference = 'Stop'
$BridgeUrl = 'http://127.0.0.1:3017'
$PproExe = 'C:\Program Files\Adobe\Adobe Premiere Pro 2026\Adobe Premiere Pro.exe'

function Test-Bridge {
  try { return Invoke-RestMethod -Uri $BridgeUrl -TimeoutSec 5 } catch { return $null }
}

if ($Status) {
  $s = Test-Bridge
  if ($s) { $s | ConvertTo-Json -Compress } else { Write-Output '[DOWN] bridge not responding' }
  if (-not $EnsureRunning -and -not $Code -and -not $Script) { exit 0 }
}

if ($EnsureRunning) {
  if (-not (Test-Bridge)) {
    if ($Project) { Start-Process $PproExe -ArgumentList "`"$Project`"" } else { Start-Process $PproExe }
    $deadline = (Get-Date).AddSeconds($LaunchWaitSec)
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Seconds 5
      if (Test-Bridge) { break }
    }
  }
  $s = Test-Bridge
  if ($s) { Write-Output ('[UP] ' + ($s | ConvertTo-Json -Compress)) }
  else { Write-Output '[DOWN] Premiere launched but bridge never came up (check Window > Extensions, CEP logs in %TEMP%)'; exit 1 }
}

if ($Script) {
  if (-not (Test-Path $Script)) { Write-Error "Script not found: $Script"; exit 1 }
  $Code = [System.IO.File]::ReadAllText($Script)
}
if (-not $Code) { exit 0 }

if ($NoWrap) {
  $payload = $Code
} else {
  # __str: minimal JSON.stringify for ES3 ExtendScript (objects/arrays/strings/numbers).
  $prelude = '(function(){' +
    'function __str(o){if(o===null)return "null";var t=typeof o;if(t==="number"||t==="boolean")return String(o);' +
    'if(t==="string")return ''"''+o.replace(/\\/g,"\\\\").replace(/"/g,''\\"'').replace(/\n/g,"\\n").replace(/\r/g,"")+''"'';' +
    'if(o instanceof Array){var a=[];for(var i=0;i<o.length;i++)a.push(__str(o[i]));return "["+a.join(",")+"]";}' +
    'if(t==="object"){var p=[];for(var k in o){if(o.hasOwnProperty&&!o.hasOwnProperty(k))continue;try{p.push(''"''+k+''":''+__str(o[k]));}catch(e){}}return "{"+p.join(",")+"}";}' +
    'return ''"''+String(o)+''"'';}' +
    'try { var __result = (function(){' + "`n"
  $postlude = "`n" + '})(); return (__result === undefined) ? "[OK]" : ("[OK] " + __result); } catch (e) { return "[JSXERROR] line " + e.line + ": " + e; } })()'
  $payload = $prelude + $Code + $postlude
}

$resp = Invoke-RestMethod -Uri "$BridgeUrl/eval" -Method Post -Body $payload -ContentType 'text/plain; charset=utf-8' -TimeoutSec $TimeoutSec
Write-Output $resp
