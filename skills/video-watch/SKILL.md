---
name: video-watch
description: Watch/analyze any video or social reel on this machine — download via yt-dlp, extract scene-change + uniform frames with ffmpeg, build contact sheets Claude can Read. Use when asked to study a video, reel, TikTok, YouTube link, or local footage for format/content analysis. Trigger on "watch this video", "look at this reel", "analyze this format".
---

# video-watch — frames-based video analysis

Claude can't play video; it CAN read frames. This skill turns any video URL or local
file into contact sheets + key frames for visual analysis. Inspired by claude-watch
(github taoufik123-collab/claude-watch), implemented directly with local tools.

## Requirements

- **yt-dlp**: `pip install yt-dlp`, then `python -m yt_dlp ...`.
  Public Instagram reels download WITHOUT login:
  `python -m yt_dlp --no-playlist -o "out\reel.%(ext)s" --write-info-json "<URL>"`
  The `.info.json` carries uploader/caption/like_count — read it for context.
- **ffmpeg**: any recent build on PATH (or the binary bundled with `pip install imageio-ffmpeg`).

## Recipes (all verified; `$ff` = path to ffmpeg)

```powershell
# probe (prints Duration/Stream lines on stderr; exit code 1 is NORMAL for -i)
& $ff -i video.mp4

# scene-change frames (one per detected cut)
& $ff -y -loglevel error -i video.mp4 -vf "select='gt(scene,0.25)',scale=270:480" -vsync vfr "scenes\sc%03d.png"

# uniform sampling (2 fps)
& $ff -y -loglevel error -i video.mp4 -vf "fps=2,scale=216:384" "scenes\u%03d.png"

# contact sheet from numbered frames (single output image needs -frames:v 1)
& $ff -y -loglevel error -i "scenes\u%03d.png" -filter_complex "tile=9x3" -frames:v 1 sheet.png

# exact frame at time t (full res, for lettering/face checks)
& $ff -y -loglevel error -ss 3.5 -i video.mp4 -frames:v 1 frame.png

# rotate sideways-held phone/DSLR footage (no rotation metadata): transpose=2 = 90° CCW
& $ff -y -loglevel error -ss 2 -i clip.MOV -vf transpose=2 -frames:v 1 out.png

# hstack N images side by side
& $ff -y -loglevel error -i a.png -i b.png -filter_complex "[0]scale=270:480[a];[1]scale=270:480[b];[a][b]hstack=2" -frames:v 1 strip.png

# 16 consecutive frames tiled — a "motion contact strip" for judging easing/attack
& $ff -y -loglevel error -ss 3.3 -i video.mp4 -vf "scale=135:240,tile=8x2" -frames:v 1 motion-strip.png
```

## Method (what "watching" means)

1. Download + read info.json (who/what/how proven — likes = the proof bar).
2. Uniform sheet first (the whole arc at a glance), scene sheet second (the cuts).
3. Full-res frames for anything that matters legally/brand-wise (lettering, faces).
4. For MOTION judgment (easing, attack, rhythm), sample CONSECUTIVE frames as a strip —
   adjacent-tile deltas make velocity readable. Sparse sampling hides easing defects.
5. Write the format decode: hook mechanic / section structure with timestamps /
   text treatment (font class, size, color, placement) / the emotional turn /
   why it works muted. THEN translate the mechanics — never costume-copy.

## Pitfalls

- ffmpeg `-i` with no output exits 1 while printing stream info — that's normal.
- Writing a single image from filter_complex needs `-frames:v 1` (else pattern error).
- PowerShell: `Get-ChildItem | Sort-Object Name` sorts 11p5 before 7 — name frames
  with zero-padded times or sort explicitly before stacking.
- Instagram: public reels work anonymously; private/age-gated need cookies — stop
  and tell the user rather than wiring credentials.
