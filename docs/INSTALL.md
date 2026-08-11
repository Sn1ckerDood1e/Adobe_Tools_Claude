# Install guide

## 1. The skills (both apps)

Copy the three folders from this repo's `skills/` into your Claude Code skills directory:

```powershell
$dst = "$env:USERPROFILE\.claude\skills"
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item .\skills\adobe-illustrator, .\skills\adobe-premiere, .\skills\video-watch $dst -Recurse -Force
```

Claude Code picks them up automatically — the YAML `description` in each SKILL.md is
what triggers them.

## 2. Illustrator — nothing else needed

The runner uses COM (`New-Object -ComObject Illustrator.Application`), which is
registered by the Illustrator installer. First launch through COM takes 30–90 seconds;
after that, scripts run in ~1s against the warm instance.

## 3. Premiere — install the CEP bridge (once, ~2 minutes)

The bridge is a tiny unsigned CEP extension that serves Premiere's ExtendScript engine
on `127.0.0.1:3017`.

### 3a. Copy the extension

```powershell
$dst = "$env:APPDATA\Adobe\CEP\extensions\com.claude.premiere-bridge"
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item .\cep-extension\com.claude.premiere-bridge\* $dst -Recurse -Force
```

### 3b. Allow unsigned extensions (PlayerDebugMode)

CEP only loads unsigned extensions when PlayerDebugMode is on. Set it for the CSXS
versions your Premiere uses (setting both 11 and 12 covers current releases):

```powershell
foreach ($v in 11, 12) {
  $k = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
  New-ItemProperty -Path $k -Name PlayerDebugMode -Value "1" -PropertyType String -Force | Out-Null
}
```

(The value must be a **string** "1", not a DWORD.)

### 3c. Restart Premiere and verify

```powershell
& "$env:USERPROFILE\.claude\skills\adobe-premiere\scripts\run-jsx.ps1" -EnsureRunning
```

Expected: `[UP] {"alive":true,"app":"PPRO","version":"26.x"}`.

The extension auto-starts invisibly when Premiere activates. It also appears under
**Window → Extensions → Claude Bridge** (a small status panel) if you want visual
confirmation.

### Troubleshooting

- `[DOWN]` while Premiere is running → check the extension folder is intact, re-check
  the PlayerDebugMode keys, restart Premiere.
- CEP logs live in `%LOCALAPPDATA%\Temp\CEP*.log`.
- Cold starts are slow: give `-EnsureRunning` up to 3 minutes on first launch.
- If port 3017 collides with something on your machine, change `PORT` in
  `main.js` AND `$BridgeUrl` in `scripts/run-jsx.ps1`.

## 4. video-watch

```powershell
pip install yt-dlp
# ffmpeg: any build; easiest no-admin route:
pip install imageio-ffmpeg   # binary lands in site-packages\imageio_ffmpeg\binaries\
```

Update the tool paths in `skills/video-watch/SKILL.md` to match your machine (or put
ffmpeg on PATH).
