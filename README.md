# Adobe Tools for Claude

Claude Code skills that give Claude **full programmatic control of Adobe Illustrator and
Premiere Pro on Windows**, plus a frames-based "video watching" workflow. Built and
battle-tested producing a real brand's complete social campaign — posters, short-form
films, keyframed animation, and H.264 delivery — entirely through these tools.

| Skill | What it does | Mechanism |
|---|---|---|
| `adobe-illustrator` | Vector graphics: posters, social images, logos, PNG/PDF/SVG export | COM (`Illustrator.Application`) → ExtendScript |
| `adobe-premiere` | Video editing: projects, imports, sequences, trims, Motion keyframes, MP4 renders | CEP extension serving ExtendScript over localhost HTTP (port 3017) |
| `video-watch` | Lets Claude "watch" any video/reel: yt-dlp download + ffmpeg contact sheets | yt-dlp + ffmpeg |

## Requirements

- Windows 10/11
- Adobe Illustrator and/or Premiere Pro (built on the 2026 releases; the APIs used go back years)
- PowerShell (ships with Windows)
- For `video-watch`: Python with `yt-dlp` (`pip install yt-dlp`) and any ffmpeg build

No Node, no npm, no external services. Everything runs locally; the Premiere bridge
binds to 127.0.0.1 only and is never reachable from the network.

## Install

1. **Clone this repo**, then copy the three folders from `skills/` into your Claude Code
   skills directory:
   ```
   %USERPROFILE%\.claude\skills\adobe-illustrator\
   %USERPROFILE%\.claude\skills\adobe-premiere\
   %USERPROFILE%\.claude\skills\video-watch\
   ```
2. **For Premiere**: install the CEP bridge extension — see [docs/INSTALL.md](docs/INSTALL.md)
   (copy one folder, set two registry keys, restart Premiere; 2 minutes).
3. **For Illustrator**: nothing else — COM works out of the box.
4. Open Claude Code and ask for a poster or a video edit. The skills load automatically
   when their triggers match.

## Quick smoke tests

```powershell
# Illustrator: should print the app version
& "$env:USERPROFILE\.claude\skills\adobe-illustrator\scripts\run-jsx.ps1" -Code 'return app.version;'

# Premiere: should print {"alive":true,"app":"PPRO","version":"..."}
& "$env:USERPROFILE\.claude\skills\adobe-premiere\scripts\run-jsx.ps1" -EnsureRunning
```

## What's in the skills

Each `SKILL.md` teaches Claude the working patterns AND the landmines we hit in
production, including:

- ExtendScript's **left-associative nested ternaries** (a non-standard parse that
  silently breaks clamps)
- Premiere's **backslash-only export paths** and the "Match Source" route to vertical video
- `setSettings()` silently resetting the sequence timebase
- Audio clips not following video trims
- Media file locks that survive project switches
- COM crashes from per-frame document create/close loops (and the resumable one-doc pattern)
- Untagged color on Premiere H.264 exports (and the ffmpeg bt709 tagging fix)

The `reference/` folders carry deep API docs (Illustrator DOM, Premiere DOM including
tracks/Time/keyframes/QE/export) so Claude can go beyond the verified patterns safely.

## Examples

- `skills/adobe-illustrator/examples/hello-poster.jsx` — a complete poster: background,
  type with font fallback, shapes, exact-pixel PNG export.
- `skills/adobe-premiere/examples/build-sequence.jsx` — import clips, build a trimmed
  sequence with frame-accurate in/outs, export H.264.

Run either through the matching `run-jsx.ps1`.

## Security notes

- The Premiere bridge listens on **127.0.0.1 only** and evaluates ExtendScript sent to
  it by local processes. That is its entire purpose — treat it like any other local
  automation socket, and don't port-forward it.
- `PlayerDebugMode=1` allows unsigned CEP extensions to load (required for the bridge).

## Credits

- The video-watch approach is inspired by
  [claude-watch](https://github.com/taoufik123-collab/claude-watch).
- Built with Claude Code driving Illustrator 2026 + Premiere Pro 2026 on Windows 11.

## License

MIT — see [LICENSE](LICENSE).
