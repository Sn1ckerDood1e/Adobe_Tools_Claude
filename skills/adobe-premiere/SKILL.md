---
name: adobe-premiere
description: Full programmatic control of Adobe Premiere Pro on Windows via the Claude Premiere Bridge (CEP extension + localhost HTTP → ExtendScript). Use for video editing — projects, importing footage, sequences, cuts, effects, MP4/H.264 renders. Trigger on "Premiere", "video edit", "cut", "footage", "render", ".prproj".
---

# Adobe Premiere Pro control (Claude Premiere Bridge)

Verified working on Premiere Pro 2026 (26.3.2), Windows 11. Full pipeline proven: launch → new project → import media → sequence from clips → H.264 MP4 render.

## Architecture

A small CEP extension (see this repo's `cep-extension/` + `docs/INSTALL.md`) auto-starts
(invisible) with Premiere and serves Premiere's ExtendScript engine on **127.0.0.1:3017**
(localhost-only, never network-reachable). Requires `PlayerDebugMode=1` (string value) in
`HKCU:\Software\Adobe\CSXS.11` and `CSXS.12` — if the bridge ever stops loading,
re-check those keys first.

## How to run

```powershell
& "<this-skill>\scripts\run-jsx.ps1" -Status                        # bridge alive?
& "<this-skill>\scripts\run-jsx.ps1" -EnsureRunning                 # launch PPRO + wait (give the call 330s+)
& "<this-skill>\scripts\run-jsx.ps1" -EnsureRunning -Project C:\p.prproj
& "<this-skill>\scripts\run-jsx.ps1" -Script C:\path\to\script.jsx
& "<this-skill>\scripts\run-jsx.ps1" -Code 'return app.version;'
& "<this-skill>\scripts\run-jsx.ps1" -TimeoutSec 1800 -Script render.jsx   # renders BLOCK; size timeout to the render
```

- Call with `&` from a PowerShell session (never nest `powershell -File`).
- JSX is wrapped in try/catch; end with `return <string>` → `[OK] <value>` or `[JSXERROR] line N: <msg>`. A bare `EvalScript error.` means a host-side SYNTAX error — relint the JSX.
- ExtendScript is ES3: no JSON, no arrow functions, no `const/let`. The wrapper injects `__str(obj)` — a minimal JSON.stringify — for returning structured data.
- To quit Premiere cleanly: `app.project.save(); app.quit();` (expect the HTTP call to error mid-quit — that's fine).

## Verified API (26.3.2)

```javascript
app.newProject('C:/path/new.prproj');                  // create + open (forward slashes OK here)
app.openDocument('C:/path/existing.prproj');
app.project.importFiles(['C:/clip.mp4'], true, app.project.rootItem, false);  // suppressUI=true
// find imported items: iterate app.project.rootItem.children (.numItems, [i].name)
var seq = app.project.createNewSequenceFromClips('SEQ-NAME', [item1, item2]); // settings match clips
app.project.activeSequence;                            // .videoTracks[i].clips.numItems etc.

// EXPORT — THE BACKSLASH RULE: exportAsMediaDirect REQUIRES Windows backslash paths
// ('C:\\path\\out.mp4'); forward slashes fail with "Unknown Error".
var r = seq.exportAsMediaDirect(
  'C:\\path\\out.mp4',
  'C:\\Program Files\\Adobe\\Adobe Media Encoder 2026\\MediaIO\\systempresets\\4E49434B_48323634\\High Quality 1080 HD.epr',
  0);                                                  // 0 = encode entire sequence; BLOCKS until done
// returns "No Error" on success — always also verify: new File(out).exists && .length
```

Also available (probe before relying — see reference/premiere-api.md): track insert/overwrite at Time, clip in/out trimming, markers, clip.components (Motion/effects params + keyframes), MOGRT import for titles, `app.enableQE()` → qe DOM (razor, addTransition), `app.encoder.encodeSequence` (queues to AME instead of blocking).

## Export presets (.epr)

System presets: `C:\Program Files\Adobe\Adobe Media Encoder 2026\MediaIO\systempresets\` — H.264 lives in `4E49434B_48323634\` (`High Quality 1080 HD.epr`, `YouTube 1080p HD.epr`, `01 - Match Source - High bitrate.epr`...). For vertical (1080×1920) no stock preset exists — "Match Source" on a vertical sequence handles it, or save a custom .epr from AME once.

## Pitfalls

- **Backslash paths for export** (see above) — import and newProject tolerate forward slashes.
- **`overwriteClip` inserts the FULL media duration** at the drop point — on an occupied track it wipes everything downstream. To swap one clip, rebuild the sequence deterministically (cheap via script) rather than overwriting in place.
- **`seq.setSettings()` with width/height silently resets the timebase** — always also set `st.videoFrameRate` (a Time object, e.g. seconds = 1001/30000 for 29.97).
- Audio clips do NOT follow video trims — mirror in/out/start/end onto the audio track items explicitly.
- Premiere locks imported media files even across project switches — to replace media on disk, import the fixed file under a NEW filename and rebuild.
- Renders and long ops block the single evalScript thread: one operation at a time, generous `-TimeoutSec`.
- The bridge auto-starts on Premiere's first activation; cold-start wait can hit 2–3 min.
- `app.project` exists even on the Home screen with empty name — check `app.project.name`, not just non-null.
- Premiere H.264 exports ship with NO color tags — downstream players guess the matrix. If color fidelity matters, re-encode/tag bt709 in a post pass (ffmpeg `-color_primaries bt709 -color_trc bt709 -colorspace bt709`).
- If the bridge is `[DOWN]` while Premiere runs: check the extension folder is intact, PlayerDebugMode keys, then restart Premiere. CEP logs: `%LOCALAPPDATA%\Temp\` (CEP*.log).
- Deep API reference: `reference/premiere-api.md` (full DOM — tracks, Time/ticks, effects/keyframes, MOGRTs, QE, export recipes). Bridge/CEP internals + platform notes: `reference/cep-bridge-notes.md`.
