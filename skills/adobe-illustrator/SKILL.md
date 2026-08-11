---
name: adobe-illustrator
description: Full programmatic control of Adobe Illustrator on Windows via COM + ExtendScript. Use for professional vector graphics — social images, posters, logos, PDFs, SVG/PNG exports. Trigger on "Illustrator", "vector", "poster", "graphic", "logo", ".ai file".
---

# Adobe Illustrator control (COM + ExtendScript)

Verified working on Illustrator 2026 (30.7.0), Windows 11. Full pipeline proven: create doc → draw → type → export PNG.

## How to run

```powershell
& "<this-skill>\scripts\run-jsx.ps1" -Script C:\path\to\script.jsx
& "<this-skill>\scripts\run-jsx.ps1" -Code 'return app.version;'
& "<this-skill>\scripts\run-jsx.ps1" -Quit
```

- Call with `&` from a PowerShell session. Do NOT nest `powershell -File ...` — argument re-parsing mangles quotes/pipes.
- Prefer `-Script` with a .jsx file in a temp/working folder for anything non-trivial; `-Code` only for one-liners in single quotes.
- The runner attaches to a running Illustrator or launches it (first launch 30–90s; give the call a 180s+ timeout).
- JSX is wrapped in an IIFE with `try/catch` and `app.userInteractionLevel = DONTDISPLAYALERTS` (no modal hangs). End scripts with `return <string>`. Output: `[OK] <value>` or `[JSXERROR] line N: <msg>`.
- `-NoWrap` runs raw JSX (last expression is the return value).
- Quit Illustrator (`-Quit`) when the work session is done; leave it open between consecutive scripts (relaunch is the slow part).

## Core patterns (all verified)

```javascript
var W = 1080, H = 1080;                                   // points; 1pt = 1px at export scale 100
var doc = app.documents.add(DocumentColorSpace.RGB, W, H); // print work: DocumentColorSpace.CMYK

// y axis points UP; top of artboard = H. Measure from top with a helper:
function rect(x, yTop, w, h) { return doc.pathItems.rectangle(H - yTop, x, w, h); }

function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }

// fonts by PostScript name; wrap in try/catch fallback chain
function getFont(names) {
  for (var i = 0; i < names.length; i++) { try { return app.textFonts.getByName(names[i]); } catch (e) {} }
  return app.textFonts[0];
}

var tf = doc.textFrames.add();
tf.contents = 'HELLO WORLD';
var a = tf.textRange.characterAttributes;                 // font/size/fill/tracking
a.textFont = getFont(['Oswald-SemiBold', 'ArialMT']); a.size = 120; a.fillColor = rgb(23,21,14); a.tracking = 120;
tf.position = [x, H - yTop];                              // [left, top] in doc coords

// rotate multiple items together: group first (separate .rotate() spins each around its own center)
var g = doc.groupItems.add(); box.moveToBeginning(g); txt.moveToBeginning(g); g.rotate(-7);

// custom polygon (e.g. stripe parallelograms)
var p = doc.pathItems.add();
p.setEntirePath([[x1,y1],[x2,y2],[x3,y3],[x4,y4]]); p.closed = true;

// exact-pixel PNG export: doc sized in points @72dpi -> scale 100 = same px; scale 200 = @2x
var f = new File('C:/path/out.png');                      // File() accepts forward slashes
var opt = new ExportOptionsPNG24();
opt.antiAliasing = true; opt.transparency = false; opt.artBoardClipping = true;
opt.horizontalScale = 100; opt.verticalScale = 100;
doc.exportFile(f, ExportType.PNG24, opt);
doc.close(SaveOptions.DONOTSAVECHANGES);                  // or doc.saveAs(new File('x.ai'))
return 'done';
```

## Fonts

Address fonts by **PostScript name** (not family name). Per-user installed TTFs work
(`%LOCALAPPDATA%\Microsoft\Windows\Fonts` + registry entry) — no admin needed. Missing
fonts don't fail softly: `getByName` throws, hence the fallback chain above. Always
verify the returned font name in your script's return value — a silently substituted
font ruins brand work.

## Pitfalls

- **ExtendScript parses nested ternaries LEFT-associatively (non-standard!).** `v<a ? a : v>b ? b : v` becomes `((v<a ? a : v) > b) ? b : v` — a clamp written that way returns the unclamped value on the low side. ALWAYS parenthesize the else branch: `v<a ? a : (v>b ? b : v)`. This once produced a ×175 displacement blowup in a generative-art script before it was found.
- Everything is points at 72dpi; design at target pixel size and export at scale 100.
- `$` in `-Code` strings: fine inside single-quoted PowerShell strings; never double-quote JSX.
- A modal dialog would block COM forever — the wrapper's DONTDISPLAYALERTS prevents this; keep it (don't use -NoWrap for doc-touching scripts).
- Per-frame document create/close loops crash Illustrator's COM server after ~20 iterations (0x800706BE). For frame sequences: ONE document, `pageItems.removeAll()` between frames, and skip-existing so the loop is resumable.
- More API detail: `reference/illustrator-api.md`.
