# run-jsx.ps1 — execute ExtendScript (JSX) inside Adobe Illustrator via COM.
# Usage:
#   powershell -File run-jsx.ps1 -Code 'return app.version;'
#   powershell -File run-jsx.ps1 -Script C:\path\to\script.jsx
#   powershell -File run-jsx.ps1 -Quit          # close Illustrator
# The JSX is wrapped in an IIFE with alert suppression and try/catch.
# End your JSX with `return <string>` to get a value back.
# Output: "[OK] <value>" | "[JSXERROR] line N: <message>" | "[QUIT]"
[CmdletBinding()]
param(
  [string]$Script,
  [string]$Code,
  [switch]$Quit,
  [switch]$NoWrap
)
$ErrorActionPreference = 'Stop'

if ($Script) {
  if (-not (Test-Path $Script)) { Write-Error "Script not found: $Script"; exit 1 }
  $Code = [System.IO.File]::ReadAllText($Script)
}
if (-not $Code -and -not $Quit) { Write-Error 'Provide -Script <path.jsx>, -Code <jsx>, or -Quit'; exit 1 }

# Attaches to a running Illustrator or launches it (first launch can take 30-90s).
$ai = New-Object -ComObject Illustrator.Application

if ($Code) {
  if ($NoWrap) {
    $payload = $Code
  } else {
    # Concatenation (not an interpolating here-string) so `$` in user JSX survives.
    $prelude = '(function(){ try { app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS; var __result = (function(){' + "`n"
    $postlude = "`n" + '})(); return (__result === undefined) ? "[OK]" : ("[OK] " + __result); } catch (e) { return "[JSXERROR] line " + e.line + ": " + e; } })()'
    $payload = $prelude + $Code + $postlude
  }
  $out = $ai.DoJavaScript($payload)
  Write-Output $out
}

if ($Quit) {
  try { $ai.Quit() } catch {}
  Write-Output '[QUIT]'
}
[void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($ai)
