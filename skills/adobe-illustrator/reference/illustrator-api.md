# Adobe Illustrator ExtendScript/COM cheatsheet — automated marketing-graphics production (Windows)

Target: driving desktop Illustrator (CC 2017+ / current "Adobe Illustrator 20xx") from PowerShell via COM, doing all real work in ExtendScript (JSX), and exporting per-artboard PNG/SVG/PDF at exact pixel sizes (1080x1080, 1080x1920, 1600x400, ...).

## 0. Mental model / golden rules

1. **COM is only the doorway.** Use `Illustrator.Application` COM just to launch/attach and call `DoJavaScript`/`DoJavaScriptFile`. Do ALL document work inside ExtendScript — the JSX DOM is the fully documented, stable surface; the COM DOM mirrors it but fights you on enums/marshaling.
2. **Everything is points, 1 pt = 1 px at 72 ppi.** Illustrator's DOM measures in points. An artboard created 1080 pt wide exports to exactly 1080 px at 100% scale / 72 ppi. So for pixel-exact marketing sizes: make artboards whose point dimensions equal the target pixel dimensions, export at 100% (or scale up for hi-res).
3. **Kill dialogs before anything else** (`userInteractionLevel`). Any modal dialog blocks the COM call forever in unattended runs.
4. **ExtendScript is ES3.** No `JSON`, no `let/const`, no arrow functions, no `Array.map`. Build return strings by hand (or embed a json2 polyfill).
5. **Illustrator is single-instance and has no headless mode.** COM attaches to the running instance or launches the full UI. One Illustrator per machine; serialize your jobs.
6. **Never assume the coordinate origin.** Read `artboardRect` and position everything relative to it (origin conventions changed between CS6 and CC; deriving from the rect is always correct).

---

## 1. COM entry from PowerShell

### Launch / attach

```powershell
# Launches Illustrator if not running, attaches if it is (single-instance COM server).
$ai = New-Object -ComObject Illustrator.Application
$ai.Version          # e.g. "29.x.x"
$ai.UserInteractionLevel = -1   # aiDontDisplayAlerts — FIRST THING, see §2
```

- **First launch is slow** (splash screen, plugin load: 15–60+ s on cold start). `New-Object` blocks until the COM server is registered; the very first method call can still fail with `0x80010001 RPC_E_CALL_REJECTED` ("Call was rejected by callee") while Illustrator finishes initializing or has a modal up. Wrap calls in a retry loop:

```powershell
function Invoke-AiRetry([scriptblock]$Call, [int]$Tries = 30, [int]$DelayMs = 2000) {
  for ($i = 1; $i -le $Tries; $i++) {
    try { return & $Call }
    catch {
      if ($_.Exception.HResult -eq 0x80010001 -or $_.Exception.Message -match 'rejected') {
        Start-Sleep -Milliseconds $DelayMs; continue
      }
      throw
    }
  }
  throw "Illustrator still busy after $Tries tries"
}
$docs = Invoke-AiRetry { $ai.Documents.Count }
```

- ProgID `Illustrator.Application` is version-independent (points at the newest installed version). Version-specific ProgIDs also exist in the registry (historically `Illustrator.Application.CS5`-style; the exact suffixes for current CC releases vary by install — enumerate rather than guess: UNVERIFIED for 2024+ naming):

```powershell
Get-ChildItem Registry::HKEY_CLASSES_ROOT | Where-Object Name -match 'Illustrator\.Application'
```

- **Attach-only** (don't launch) in Windows PowerShell 5.1: `[Runtime.InteropServices.Marshal]::GetActiveObject('Illustrator.Application')`. This API does not exist in PowerShell 7+/.NET Core — there, just use `New-Object` (attaches anyway because Illustrator is single-instance).
- Run PowerShell and Illustrator at the **same integrity level** (both elevated or both not); cross-elevation COM activation fails with "ActiveX component can't create object"-class errors.
- Cleanup: close docs (see §3), then optionally `$ai.Quit()`; release with `[Runtime.InteropServices.Marshal]::ReleaseComObject($ai) | Out-Null`.

### DoJavaScript / DoJavaScriptFile

Signatures (from the official Illustrator VBScript scripting reference):

```
Application.DoJavaScript(JavaScriptCode As String,
                         [Arguments As Variant array],
                         [ExecutionMode As AiJavaScriptExecutionMode]) As String

Application.DoJavaScriptFile(JavaScriptFile As String (full path to .jsx),
                             [Arguments As Variant array],
                             [ExecutionMode As AiJavaScriptExecutionMode]) As String
```

- `ExecutionMode`: `aiNeverShowDebugger = 1` (always use this in automation), `aiDebuggerOnError = 2`, `aiBeforeRunning = 3`.
- **Return value = the value of the last evaluated expression, coerced to a string.** Numbers come back as strings; `undefined` comes back empty. To return structured data, build a delimited or JSON string in JSX and parse in PowerShell.
- **Arguments** are passed as an array and appear inside the JSX as the magic `arguments` array (`arguments[0]`, `arguments.length`, ...). They arrive as strings/variants — treat as strings.

```powershell
# inline, no args
$n = $ai.DoJavaScript('app.documents.length;')            # -> "2" (string!)

# file + args + never-show-debugger
$out = $ai.DoJavaScriptFile('C:\jobs\build.jsx', @('C:\jobs\out', 'Campaign A', '1080'), 1)
```

```javascript
// inside build.jsx
var outDir  = arguments[0];
var title   = arguments[1];
var sizePx  = parseInt(arguments[2], 10);
```

**Recommended pattern for agents:** write the JSX to a temp file (UTF-8; add a BOM if it contains non-ASCII), call `DoJavaScriptFile` with an args array, wrap the whole JSX body in `try/catch` and make the **last expression** a status string — a thrown JSX error surfaces as an unhelpful generic COM exception otherwise:

```javascript
(function () {
  try {
    // ... work ...
    return "OK|" + someValue;
  } catch (e) {
    return "ERR|" + e.line + "|" + e.message;
  }
})();   // IIFE's return value is the last expression => COM return string
```

```powershell
$r = $ai.DoJavaScriptFile($jsxPath, @($outDir), 1)
if ($r -notmatch '^OK') { throw "JSX failed: $r" }
```

Escaping tip: for inline `DoJavaScript`, build the code in a single-quoted PowerShell here-string (`@'...'@`) so `$` and quotes pass through literally; for anything non-trivial use the temp-file route and pass data via `arguments` — never interpolate user text into JS string literals.

### COM enum constants you actually need (verified from the type library)

| COM constant | Value | JSX equivalent |
|---|---|---|
| `aiDontDisplayAlerts` | `-1` | `UserInteractionLevel.DONTDISPLAYALERTS` |
| `aiDisplayAlerts` | `2` | `UserInteractionLevel.DISPLAYALERTS` |
| `aiDocumentRGBColor` | `1` | `DocumentColorSpace.RGB` |
| `aiDocumentCMYKColor` | `2` | `DocumentColorSpace.CMYK` |
| `aiSaveChanges` | `1` | `SaveOptions.SAVECHANGES` |
| `aiDoNotSaveChanges` | `2` | `SaveOptions.DONOTSAVECHANGES` |
| `aiPromptToSaveChanges` | `3` | `SaveOptions.PROMPTTOSAVECHANGES` |
| `aiNeverShowDebugger` | `1` | — (ExecutionMode arg) |
| AiExportType: `aiJPEG` | `1` | `ExportType.JPEG` |
| AiExportType: `aiSVG` | `3` | `ExportType.SVG` |
| AiExportType: `aiPNG24` | `5` | `ExportType.PNG24` |
| AiExportType: `aiTIFF` | `9` | `ExportType.TIFF` |

---

## 2. Suppress dialogs (mandatory for unattended runs)

```powershell
$ai.UserInteractionLevel = -1     # COM side, immediately after connect
```

```javascript
app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;  // JSX side, top of every script
```

- Suppresses alerts and most modal prompts (missing fonts on open, color-profile mismatch, save prompts, plugin warnings). With alerts suppressed, missing fonts are silently substituted and font-problem dialogs don't block.
- Restore `DISPLAYALERTS` (`2`) at the end if a human will use the machine afterwards.
- A dialog that appears *before* your script sets this (e.g. crash-recovery "restore documents?" on launch, trial/license dialogs) will still block the first COM call — this is the #1 cause of "my script hangs forever." Recover by having a human dismiss it once, or kill/relaunch Illustrator cleanly.
- Belt-and-braces on close: always pass `SaveOptions.DONOTSAVECHANGES` so no save prompt can exist.

---

## 3. Documents

### Create

```javascript
// documents.add([colorSpace][, width][, height][, numArtboards][, artboardLayout][, artboardSpacing][, artboardRowsOrCols])
var doc = app.documents.add(DocumentColorSpace.RGB, 1080, 1080);   // width/height in POINTS
```

- **Use `DocumentColorSpace.RGB` for anything destined for screens.** A CMYK doc exports color-shifted PNGs.
- Richer control via preset:

```javascript
var p = new DocumentPreset();
p.colorMode     = DocumentColorSpace.RGB;
p.width         = 1080;  p.height = 1920;      // points
p.units         = RulerUnits.Pixels;           // ruler display only; DOM stays in points
p.rasterResolution = DocumentRasterResolution.HighResolution; // raster-effects ppi (drop shadows etc.)
p.title         = "campaign";
// documents.addDocument(startupPreset, [presetSettings], [showOptionsDialog])
var doc = app.documents.addDocument("Web", p, false);
```

- Raster effects resolution matters when you export at >100% scale: blurs/shadows rasterize at `doc.rasterEffectSettings.resolution` (72 ppi on web presets by default) and look soft at 2x. Set it high (`doc.rasterEffectSettings.resolution = 300;`) before hi-res export.

### Save / close

```javascript
doc.save();                                   // resave to existing .ai file (throws if never saved)
doc.saveAs(new File("C:/jobs/master.ai"));    // .ai (default IllustratorSaveOptions)
doc.saveAs(new File("C:/jobs/out.pdf"), pdfOpts);   // PDF — see §10
doc.close(SaveOptions.DONOTSAVECHANGES);      // ALWAYS pass an option in automation
```

- There is **no `document.write()` in the Illustrator DOM** (that's other apps). The trio is `save()` / `saveAs(file[, options])` / `close([saveOptions])`.
- After `close()`, null out references; touching a closed doc's COM/JSX object throws.
- `File`/`Folder` paths in JSX: forward slashes work everywhere — `new File("C:/jobs/out.png")`.

### Open

```javascript
var doc = app.open(new File("C:/jobs/template.ai"));  // optional colorSpace + options params
```

Missing fonts / missing linked images on open: dialogs suppressed by §2, fonts auto-substituted (layout may reflow — see §7).

---

## 4. Coordinates and artboards (multiple sizes in one doc)

- The DOM's Y axis **increases upward**: `artboardRect` is `[left, top, right, bottom]` with `top > bottom` numerically; `height = top - bottom`, `width = right - left`.
- The absolute origin differs across versions/preferences (CS6 vs CC changed it). **Never hardcode "0,0 is top-left of my artboard"** — derive everything:

```javascript
function abInfo(doc, i) {
  var r = doc.artboards[i].artboardRect;   // [L, T, R, B]
  return { L: r[0], T: r[1], W: r[2] - r[0], H: r[1] - r[3] };
}
// place something 40pt from top-left of artboard i:
var a = abInfo(doc, 0);
item.position = [a.L + 40, a.T - 40];      // position = [x of left edge, y of TOP edge]
```

- `app.coordinateSystem = CoordinateSystem.ARTBOARDCOORDINATESYSTEM;` (CS5+) makes positions relative to the *active* artboard; `DOCUMENTCOORDINATESYSTEM` is global. Using document coords + the `abInfo` helper above is the least surprising.

### One doc, three marketing sizes

```javascript
var doc = app.documents.add(DocumentColorSpace.RGB, 1080, 1080);   // artboard 0: square
doc.artboards[0].name = "post-1080x1080";
// artboards.add(artboardRect) — rect = [left, top, right, bottom], y-up
var a1 = doc.artboards.add([1200, 0, 1200 + 1080, -1920]);  a1.name = "story-1080x1920";
var a2 = doc.artboards.add([2500, 0, 2500 + 1600, -400]);   a2.name = "banner-1600x400";
```

(Here artboard 0 was created by `documents.add`; read its rect rather than assuming it — the example offsets the new artboards far enough right to avoid overlap, which is required: overlapping artboards make `artBoardClipping` exports bleed into each other's art only if art overlaps, but keeping boards separated keeps placement logic sane.)

- `doc.artboards.setActiveArtboardIndex(i)` / `getActiveArtboardIndex()` — `exportFile` PNG/JPEG exports the **active** artboard when `artBoardClipping = true` (§10).
- `artboards.insert(rect, index)`, `artboards.remove(index)` (cannot remove the last one), `artboards.getByName(name)`.
- **Name artboards deliberately** — `exportForScreens` builds output filenames from artboard names (§10).

---

## 5. Layers

```javascript
var bg = doc.layers.add();            bg.name = "bg";
var txt = doc.layers.add();           txt.name = "text";   // .add() puts new layer on TOP
var got = doc.layers.getByName("bg"); // throws if absent — wrap in try/catch
doc.activeLayer = bg;                  // new items land on the active layer by default
bg.zOrder(ZOrderMethod.SENDTOBACK);
bg.locked = false;  bg.visible = true;
// create directly into a layer: layer.textFrames / layer.pathItems / layer.placedItems all exist
var tf = txt.textFrames.add();
// move an existing item:
item.move(txt, ElementPlacement.PLACEATBEGINNING);
```

Locked/hidden layers throw on modification — unlock before writing. Item stacking inside a layer: `item.zOrder(ZOrderMethod.BRINGTOFRONT | SENDTOBACK | BRINGFORWARD | SENDBACKWARD)`.

---

## 6. Colors and gradients

```javascript
function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }   // 0–255
function cmyk(c1, m, y, k) { var c = new CMYKColor(); c.cyan = c1; c.magenta = m; c.yellow = y; c.black = k; return c; } // 0–100
var none = new NoColor();

rect.filled = true;   rect.fillColor  = rgb(20, 24, 96);
rect.stroked = true;  rect.strokeColor = rgb(255, 255, 255);  rect.strokeWidth = 2;  // points
rect.stroked = false; // no stroke
```

- Use the color model matching the document (`RGBColor` in an RGB doc); Illustrator converts otherwise, with shifts.

### Gradients

```javascript
var g = doc.gradients.add();
g.name = "hero";
g.type = GradientType.LINEAR;                    // or GradientType.RADIAL
g.gradientStops[0].color = rgb(255, 94, 58);     // a new gradient is born with 2 stops
g.gradientStops[0].rampPoint = 0;
g.gradientStops[1].color = rgb(255, 42, 104);
g.gradientStops[1].rampPoint = 100;
// extra stop: g.gradientStops.add() then set color/rampPoint; stop.midPoint = 0–100

var gc = new GradientColor();
gc.gradient = g;
gc.angle = -90;        // degrees. KNOWN BUG: setting angle is unreliable in some versions
rect.fillColor = gc;
```

If `angle` misbehaves on your version, the reliable fallbacks are: apply the gradient, then `item.rotate()` a throwaway wrapper, or set `gc.matrix`/`gc.origin`/`gc.length` explicitly (UNVERIFIED matrix recipe — test on target version).

---

## 7. Text

### Point text vs area text

```javascript
// POINT TEXT — grows from an anchor; no wrapping. Good for headlines.
var tf = doc.textFrames.add();                 // == textFrames.pointText([x, y]) w/ default anchor
tf.contents = "SAVE THE DATE";
tf.position = [a.L + 60, a.T - 120];           // [left, top] of the frame's bounding box

// or with anchor directly:
var tf2 = doc.textFrames.pointText([a.L + 60, a.T - 300]);   // anchor = baseline start point

// AREA TEXT — wraps inside a rectangle. Good for body copy.
// pathItems.rectangle(top, left, width, height)  <-- TOP FIRST, then LEFT. y-up coordinates.
var box = doc.pathItems.rectangle(a.T - 400, a.L + 60, a.W - 120, 300);
var body = doc.textFrames.areaText(box);       // areaText(textPath[, orientation][, baseFrame][, postFix])
body.contents = "Doors open 7pm. First 100 guests get the kit.";
// Overflow in area text is silently hidden — size the box generously or check content fits.
```

Other creators: `textFrames.pathText(pathItem[, startT][, endT][, orientation]...)` for text-on-a-path.

### Character attributes (via textRange)

```javascript
var attrs = tf.textRange.characterAttributes;      // whole frame
attrs.textFont  = app.textFonts.getByName("Arial-BoldMT");   // POSTSCRIPT name — see below
attrs.size      = 96;              // points
attrs.fillColor = rgb(255, 255, 255);
attrs.tracking  = 50;              // thousandths of an em (50 = +0.05em); matches the UI tracking field
attrs.leading   = 100;             // points; attrs.autoLeading = false first if setting manually
attrs.capitalization = FontCapsOption.ALLCAPS;     // NORMALCAPS / SMALLCAPS / ALLCAPS / ALLSMALLCAPS
attrs.horizontalScale = 100; attrs.verticalScale = 100;  // percent
attrs.baselineShift = 0;           // points

// Sub-ranges: style part of the text
tf.words[0].characterAttributes.fillColor = rgb(255, 200, 0);
tf.characters[0].characterAttributes.size = 120;
tf.paragraphs[1].characterAttributes.size = 24;
```

### Justification (paragraph attribute)

```javascript
tf.textRange.paragraphAttributes.justification = Justification.CENTER;
// LEFT / RIGHT / CENTER / FULLJUSTIFY / FULLJUSTIFYLASTLINELEFT / ...CENTER / ...RIGHT
```

For point text, justification pivots around the anchor (CENTER = anchor becomes horizontal center — handy for centering headlines: put the anchor at artboard center-x).

### Fonts: PostScript names, lookup, missing fonts

- `app.textFonts.getByName(name)` requires the **PostScript name** (`"Arial-BoldMT"`, `"ArialMT"`, `"MyriadPro-Semibold"`, `"Montserrat-Bold"`), NOT the family name with spaces (`"Arial Bold"` fails). **It throws if the font isn't installed** — always wrap:

```javascript
function getFont(ps, fallbackPs) {
  try { return app.textFonts.getByName(ps); }
  catch (e) { try { return app.textFonts.getByName(fallbackPs || "ArialMT"); }
              catch (e2) { return app.textFonts[0]; } }
}
```

- Discover what's installed (run once, cache the output for the agent):

```javascript
var lines = [];
for (var i = 0; i < app.textFonts.length; i++) {
  var f = app.textFonts[i];
  lines.push(f.name + "\t" + f.family + "\t" + f.style);   // name = PostScript name
}
lines.join("\n");   // returned through DoJavaScript
```

- Opening a doc that references missing fonts: with alerts suppressed the text silently falls back to a substitute font — **layout metrics change**, so bake templates with fonts you control, and verify `tf.textRange.characterAttributes.textFont.name` after open if fidelity matters.
- After heavy text edits before measuring bounds, `app.redraw()` forces a layout/refresh (also useful to make `visibleBounds`/`geometricBounds` trustworthy).

### Fit-to-width headline (common marketing need)

```javascript
function fitTextWidth(tf, maxWidthPt) {
  var b = tf.visibleBounds;                       // [L, T, R, B]
  var w = b[2] - b[0];
  if (w > maxWidthPt) tf.textRange.characterAttributes.horizontalScale = 100;  // reset first
  while ((tf.visibleBounds[2] - tf.visibleBounds[0]) > maxWidthPt &&
         tf.textRange.characterAttributes.size > 8) {
    tf.textRange.characterAttributes.size -= 1;
  }
}
```

---

## 8. Shapes and pathfinder-style ops

### Primitives (note the argument orders!)

```javascript
// all coords y-up, all dims points
var r  = doc.pathItems.rectangle(top, left, width, height);
var rr = doc.pathItems.roundedRectangle(top, left, width, height, hRadius, vRadius);
var el = doc.pathItems.ellipse(top, left, width, height /*, reversed, inscribed*/);
var pg = doc.pathItems.polygon(centerX, centerY, radius, sides);
var st = doc.pathItems.star(centerX, centerY, radius, innerRadius, points);

// arbitrary path
var p = doc.pathItems.add();
p.setEntirePath([[0, 0], [200, 0], [200, -150], [0, -150]]);   // array of [x, y]
p.closed = true;
p.filled = true; p.fillColor = rgb(0, 0, 0);
p.stroked = false;
```

Full-bleed background rect for artboard `a` (from `abInfo`, §4): `doc.pathItems.rectangle(a.T, a.L, a.W, a.H)`.

### Pathfinder (unite/subtract/etc.)

There is **no direct DOM method** for pathfinder booleans. The scripted route is menu commands on the current selection (CS6+):

```javascript
doc.selection = null;
shapeA.selected = true; shapeB.selected = true;
app.executeMenuCommand("Live Pathfinder Add");      // applies as live effect
app.executeMenuCommand("expandStyle");              // bake it to real paths
// result is the (possibly grouped) current selection: var result = doc.selection[0];
```

Command strings: `"Live Pathfinder Add"` (unite), `"Live Pathfinder Subtract"`, `"Live Pathfinder Intersect"`, `"Live Pathfinder Exclude"`, `"Live Pathfinder Minus Back"`, `"Live Pathfinder Divide"`, `"Live Pathfinder Trim"`, `"Live Pathfinder Merge"`, `"Live Pathfinder Crop"`, `"Live Pathfinder Outline"`. Also useful: `"group"`, `"ungroup"`. These act on `doc.selection`, mutate app state, and are the flakiest part of scripting — keep them rare, always set the selection explicitly right before, and re-fetch `doc.selection` after. Also handy: `compoundPathItems.add()` for donut/hole shapes without pathfinder.

Clipping mask alternative (very common for image crops): put image + mask path in a group, top path `clipping = true`, group `.clipped = true`.

---

## 9. Placing images

```javascript
var pi = doc.placedItems.add();               // create empty, then assign file (LINKED image)
pi.file = new File("C:/jobs/assets/hero.jpg");   // load happens here; throws if file missing
// size/position: all in points; a 2160x2160px JPEG arrives at 2160pt (72ppi) unless EXIF dpi differs
var a = abInfo(doc, 0);
var scale = a.W / pi.width;                   // cover-fit width
pi.width  = pi.width * scale;                 // setting width/height scales the placed art
pi.height = pi.height * scale;
pi.position = [a.L, a.T];                     // [left, top]

pi.embed();   // converts linked -> embedded. THE PlacedItem OBJECT DIES here:
              // it becomes a new RasterItem; your `pi` reference is now invalid. Re-find via
              // doc.rasterItems if you need it. Embed when the .ai must be portable.
```

- Linked (`placedItems`) vs embedded (`rasterItems`): exports render both fine as long as the link resolves at export time; embed for archival masters.
- `rasterItems.add()` is not a supported creation path for files — always go through `placedItems.add()` + `.file`, then `.embed()` if needed.
- Resolution: exports rasterize from the source pixels — place images at >= the pixels needed at final export scale (for a 1080 pt-wide cover image exported at 2x, the source should be >= 2160 px wide).

---

## 10. Export

### A. `exportFile` + `ExportOptionsPNG24` (per active artboard, scale-based)

```javascript
function exportArtboardPNG(doc, abIndex, filePath, targetPxWidth) {
  doc.artboards.setActiveArtboardIndex(abIndex);
  var a = abInfo(doc, abIndex);
  var opts = new ExportOptionsPNG24();
  opts.artBoardClipping = true;               // clip to the ACTIVE artboard (default false!)
  opts.antiAliasing     = true;               // default true
  opts.transparency     = true;               // default true
  opts.matte            = false;              // default true (white matte) — kill it for transparent PNGs
  var scale = (targetPxWidth / a.W) * 100;    // 72ppi base: pt == px at 100%
  opts.horizontalScale  = scale;              // 100.0 = 100%
  opts.verticalScale    = scale;
  doc.exportFile(new File(filePath), ExportType.PNG24, opts);
}
// 1080pt artboard -> 1080px:  scale 100. -> 2160px "2x": scale 200.
```

- Signature: `doc.exportFile(file, ExportType.PNG24 [, options])`. Other `ExportType`s: `JPEG`, `PNG8`, `GIF`, `SVG`, `TIFF`, `PHOTOSHOP`, `AUTOCAD`, `FLASH`.
- Pitfall: forgetting `artBoardClipping = true` exports the bounding box of *all art*, not the artboard.
- Pitfall: scale rounding can yield ±1 px on odd sizes; verify output dimensions in PowerShell and, if strict, prefer `exportForScreens` (below) with `SCALEBYWIDTH`.
- Historical bug reports exist for `artBoardClipping` on specific 2020-era builds; verify once on the target install. Very large scale factors can fail or silently cap on some versions (raster size limits) — UNVERIFIED exact ceiling; test your largest size.

### B. `exportForScreens` (CC 2017+): exact pixel sizes, all artboards in one call — **the workhorse**

```javascript
// doc.exportForScreens(folder, ExportForScreensType, [options], [itemToExport], [fileNamePrefix])
function exportAllArtboardsPNG(doc, folderPath, prefix, scaleFactor) {
  var f = new Folder(folderPath);
  if (!f.exists) f.create();                          // folder MUST exist or export silently fails

  var item = new ExportForScreensItemToExport();
  item.artboards = "1-" + doc.artboards.length;       // 1-BASED range string, e.g. "1-3", "2", "1,3"
  item.document  = false;                             // false = artboards only, not whole doc

  var opts = new ExportForScreensOptionsPNG24();
  opts.transparency   = true;                          // default true
  opts.antiAliasing   = AntiAliasingMethod.ARTOPTIMIZED; // enum here, not boolean! (TYPEOPTIMIZED for text-heavy)
  opts.interlaced     = false;
  opts.backgroundBlack = false;
  opts.scaleType      = ExportForScreensScaleType.SCALEBYFACTOR;  // or SCALEBYWIDTH / SCALEBYHEIGHT / SCALEBYRESOLUTION
  opts.scaleTypeValue = scaleFactor;                   // factor: 1 = 100%; width/height: px; resolution: ppi

  doc.exportForScreens(f, ExportForScreensType.SE_PNG24, opts, item, prefix);
}
```

- Format enum: `SE_PNG24`, `SE_PNG8`, `SE_SVG`, `SE_JPEG100`, `SE_JPEG80`, `SE_JPEG50`, `SE_JPEG20`, `SE_PDF`.
- With artboards already built at exact pixel dimensions in points (§4), `SCALEBYFACTOR / 1` gives pixel-perfect 1080x1080 etc. For a single odd-sized target, `SCALEBYWIDTH` + `scaleTypeValue = <px>` forces exact width.
- **Naming gotcha (important):** output files are named `prefix + artboardName + .png` — you cannot fully dictate the filename in the call. Illustrator may also append `-1`, `-2`... on name collisions (and in some builds uses the artboard index instead of the name). Strategy: name each artboard exactly the filename you want (e.g. `"story-1080x1920"`), pass a short prefix or `""`, then **verify/rename in PowerShell afterwards** (definitive fix).
- Per-artboard different scales: call `exportForScreens` once per artboard with `item.artboards = String(i + 1)` and per-call options.
- The call is synchronous; your COM call returns when files are written (large docs: seconds).

### C. `imageCapture` (raster snapshot of arbitrary bounds)

```javascript
// doc.imageCapture(imageFile [, clipBounds] [, ImageCaptureOptions])  -> PNG
var ico = new ImageCaptureOptions();
ico.resolution   = 72 * 2;         // ppi; 72 => pt==px, 144 => 2x. Range 72–2400. Default 150!
ico.antiAliasing = true;           // default false
ico.transparency = true;           // default false
ico.matte        = false;
doc.imageCapture(new File("C:/jobs/out/snap.png"), doc.artboards[0].artboardRect, ico);
```

Good for thumbnails/QA snapshots; prefer A/B for production files. Remember the defaults are ugly (150 ppi, no AA, no transparency) — always set all four.

### D. SVG via `exportFile` + `ExportOptionsSVG`

```javascript
var o = new ExportOptionsSVG();
o.embedRasterImages     = true;                         // default false — true for self-contained marketing SVGs
o.fontSubsetting        = SVGFontSubsetting.None;       // render text as system fonts; or GLYPHSUSED etc.
o.fontType              = SVGFontType.OUTLINEFONT;      // outline text = safest cross-platform (default CEFFONT)
o.coordinatePrecision   = 3;                            // 1–7
o.cssProperties         = SVGCSSPropertyLocation.STYLEATTRIBUTES;
o.documentEncoding      = SVGDocumentEncoding.UTF8;     // default ASCII
o.DTD                   = SVGDTDVersion.SVG1_1;
o.saveMultipleArtboards = true;                         // one file per artboard...
o.artboardRange         = "1-3";                        // ...for this 1-based range
doc.exportFile(new File("C:/jobs/out/campaign.svg"), ExportType.SVG, o);
// multi-artboard output names: campaign_<artboardName>.svg (base name + underscore + artboard name)
```

### E. PDF via `saveAs` + `PDFSaveOptions`

```javascript
var pdf = new PDFSaveOptions();
pdf.pDFPreset = "[High Quality Print]";     // NOTE the odd casing: pDFPreset. Presets: "[Press Quality]",
                                            // "[Smallest File Size]", "[Illustrator Default]", or your own
pdf.compatibility        = PDFCompatibility.ACROBAT7;   // default ACROBAT5
pdf.preserveEditability  = false;           // false = smaller, pure-PDF file (default true keeps AI editing data)
pdf.generateThumbnails   = true;
pdf.viewAfterSaving      = false;           // keep false in automation (would open Acrobat)
pdf.artboardRange        = "1";             // 1-based; empty string = all artboards (one PDF page per artboard)
pdf.trimMarks            = false;
pdf.colorCompression     = CompressionQuality.None;
doc.saveAs(new File("C:/jobs/out/onepager.pdf"), pdf);
// CAUTION: saveAs REPOINTS the open document at the .pdf. Save your .ai master FIRST,
// or close without saving afterwards, so you don't clobber doc state.
```

---

## 11. Full worked pipeline (PowerShell driver + JSX): 3 sizes, text + bg + logo, PNG out

**driver.ps1**

```powershell
$ErrorActionPreference = 'Stop'
$jsx    = "$env:TEMP\ai-job.jsx"
$outDir = 'C:\jobs\out'
New-Item -ItemType Directory -Force $outDir | Out-Null
Set-Content -Path $jsx -Value $jsxBody -Encoding UTF8    # $jsxBody = the JSX below (here-string)

$ai = New-Object -ComObject Illustrator.Application
$ai.UserInteractionLevel = -1
$r = $ai.DoJavaScriptFile($jsx, @($outDir, 'LAUNCH DAY', 'C:\jobs\assets\logo.png'), 1)
if ($r -notmatch '^OK') { throw "Illustrator job failed: $r" }

# verify pixel sizes (Add-Type System.Drawing)
Add-Type -AssemblyName System.Drawing
Get-ChildItem "$outDir\*.png" | ForEach-Object {
  $img = [System.Drawing.Image]::FromFile($_.FullName)
  "{0}: {1}x{2}" -f $_.Name, $img.Width, $img.Height
  $img.Dispose()
}
```

**ai-job.jsx**

```javascript
(function () {
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var outDir = arguments[0], headline = arguments[1], logoPath = arguments[2];

    function rgb(r,g,b){var c=new RGBColor();c.red=r;c.green=g;c.blue=b;return c;}
    function ab(doc,i){var r=doc.artboards[i].artboardRect;
      return {L:r[0],T:r[1],W:r[2]-r[0],H:r[1]-r[3]};}
    function getFont(n){try{return app.textFonts.getByName(n);}catch(e){return app.textFonts[0];}}

    var doc = app.documents.add(DocumentColorSpace.RGB, 1080, 1080);
    doc.artboards[0].name = "post-1080x1080";
    var r0 = doc.artboards[0].artboardRect;                       // derive, don't assume
    doc.artboards.add([r0[2]+120, r0[1], r0[2]+120+1080, r0[1]-1920]).name = "story-1080x1920";
    doc.artboards.add([r0[2]+1320, r0[1], r0[2]+1320+1600, r0[1]-400]).name = "banner-1600x400";
    doc.rasterEffectSettings.resolution = 300;

    var font = getFont("Montserrat-Bold");                        // PostScript name
    for (var i = 0; i < doc.artboards.length; i++) {
      var a = ab(doc, i);
      var bg = doc.pathItems.rectangle(a.T, a.L, a.W, a.H);       // (top, left, w, h)
      bg.filled = true; bg.stroked = false; bg.fillColor = rgb(18, 22, 90);

      var tf = doc.textFrames.pointText([a.L + a.W/2, a.T - a.H*0.45]);
      tf.contents = headline;
      var ca = tf.textRange.characterAttributes;
      ca.textFont = font; ca.size = Math.min(a.W, a.H) * 0.1;
      ca.fillColor = rgb(255,255,255); ca.tracking = 60;
      tf.textRange.paragraphAttributes.justification = Justification.CENTER; // centers on anchor

      var logo = doc.placedItems.add();
      logo.file = new File(logoPath.replace(/\\/g, "/"));
      var s = (a.W * 0.18) / logo.width;
      logo.width *= s; logo.height *= s;
      logo.position = [a.L + (a.W - logo.width)/2, a.T - a.H + logo.height + 40];
    }
    app.redraw();

    var f = new Folder(outDir.replace(/\\/g, "/"));
    if (!f.exists) f.create();
    var item = new ExportForScreensItemToExport();
    item.artboards = "1-" + doc.artboards.length; item.document = false;
    var opts = new ExportForScreensOptionsPNG24();
    opts.transparency = false; opts.antiAliasing = AntiAliasingMethod.ARTOPTIMIZED;
    opts.scaleType = ExportForScreensScaleType.SCALEBYFACTOR; opts.scaleTypeValue = 1;
    doc.exportForScreens(f, ExportForScreensType.SE_PNG24, opts, item, "");
    // files land as <prefix><artboardName>.png => post-1080x1080.png, story-1080x1920.png, banner-1600x400.png

    doc.close(SaveOptions.DONOTSAVECHANGES);
    return "OK|" + outDir;
  } catch (e) { return "ERR|" + e.line + "|" + e.message; }
})();
```

---

## 12. Pitfalls quick table

| Pitfall | Reality / fix |
|---|---|
| Sizes off by 72dpi thinking | DOM = points; 1 pt exports to 1 px at 100%/72 ppi. Build artboards in points equal to target px. |
| `getByName("Arial Bold")` throws | `textFonts.getByName` wants the **PostScript** name (`Arial-BoldMT`). Enumerate `app.textFonts[i].name` once and cache. |
| Missing font ≠ error | With alerts off, silently substituted → reflow. Verify `textFont.name` after open when using templates. |
| COM call hangs forever | A modal was up before `UserInteractionLevel = -1` (crash-recovery, licensing). Human-dismiss once; set level immediately every session; always close with `DONOTSAVECHANGES`. |
| `0x80010001` Call rejected | Illustrator busy/launching. Retry loop (§1). First cold launch can take a minute. |
| `DoJavaScript` returns "wrong" type | Always a string (last expression). Return `"OK|..."`/`"ERR|..."` protocol; parse in PS. |
| JSX errors invisible from COM | Wrap JSX in try/catch IIFE returning the error text; otherwise you get a generic COM exception. |
| `arguments` empty | Pass a real array as param 2 of `DoJavaScript(File)`; strings arrive stringly-typed. |
| No `JSON` in JSX | ExtendScript = ES3. Hand-build strings or embed json2.jsx. |
| Exported PNG has white box | `ExportOptionsPNG24.matte` defaults **true** — set `matte=false`, `transparency=true`. |
| PNG contains all artwork, not artboard | Set `artBoardClipping = true` AND the right `setActiveArtboardIndex` first. |
| `exportForScreens` writes nothing | Destination folder didn't exist. Create it first. |
| `exportForScreens` weird filenames | Name = prefix + artboard name (+ `-1` on collisions). Name artboards = desired filenames; rename/verify in PS after. |
| Blurry shadows/effects at 2x | Raster-effects ppi too low. `doc.rasterEffectSettings.resolution = 300` before export. |
| Colors shifted in PNG | Doc was CMYK. Use `DocumentColorSpace.RGB` for screen output. |
| `saveAs` PDF hijacks the doc | The open doc now points at the .pdf. Save the .ai master first / close without saving. |
| `placedItem.embed()` invalidates ref | The item becomes a `RasterItem`; re-find it, don't reuse `pi`. |
| `pathItems.rectangle` misplaced | Arg order is `(top, left, w, h)` and y is **up** (top values shrink going down). Derive from `artboardRect`. |
| Pathfinder ops flaky | No DOM API — `executeMenuCommand("Live Pathfinder Add")` + `"expandStyle"` on an explicit fresh selection; re-read `doc.selection` after. |
| GradientColor.angle ignored | Known bug on some versions; fall back to matrix/origin/length or rotate a wrapper. |
| PS7 can't `GetActiveObject` | .NET Core dropped it; `New-Object -ComObject` attaches anyway (single-instance app). |
| Elevation mismatch | Run PowerShell at the same integrity level as Illustrator. |

---

Sources: [Illustrator Scripting Guide (docsforadobe) — Application](https://ai-scripting.docsforadobe.dev/jsobjref/Application/), [Document](https://ai-scripting.docsforadobe.dev/jsobjref/Document/), [Documents](https://ai-scripting.docsforadobe.dev/jsobjref/Documents/), [Artboards](https://ai-scripting.docsforadobe.dev/jsobjref/Artboards/), [TextFrameItems](https://ai-scripting.docsforadobe.dev/jsobjref/TextFrameItems/), [CharacterAttributes](https://ai-scripting.docsforadobe.dev/jsobjref/CharacterAttributes/), [ExportOptionsPNG24](https://ai-scripting.docsforadobe.dev/jsobjref/ExportOptionsPNG24/), [ExportOptionsSVG](https://ai-scripting.docsforadobe.dev/jsobjref/ExportOptionsSVG/), [PDFSaveOptions](https://ai-scripting.docsforadobe.dev/jsobjref/PDFSaveOptions/), [ImageCaptureOptions](https://ai-scripting.docsforadobe.dev/jsobjref/ImageCaptureOptions/), [GradientColor](https://ai-scripting.docsforadobe.dev/jsobjref/GradientColor/), [User-interaction levels](https://ai-scripting.docsforadobe.dev/scripting/userInteractionLevels/); [Adobe Illustrator CC Scripting Reference: VBScript (DoJavaScript/DoJavaScriptFile signatures)](https://citeseerx.ist.psu.edu/document?repid=rep1&type=pdf&doi=7d83f8592174c956d45892b11e310e5db5e45353); COM constants extracted from the Illustrator type library ([adobe_constants.jsonc](https://github.com/areed1192/sigma_coding_youtube/blob/master/python/python-adobe/adobe_constants.jsonc), [illustrator-scripting-python](https://github.com/lohriialo/illustrator-scripting-python)); Adobe community threads on [exportForScreens usage](https://community.adobe.com/t5/illustrator-discussions/how-to-use-javascript-to-export-to-png-tiff-as-multiple-assets/m-p/12586836), [exportForScreens naming behavior](https://community.adobe.com/t5/illustrator-discussions/exportforscreens-keeps-automatically-appending-numbers-to-end-of-export-s-file-name-javascript/td-p/13362116), [batch PNG at exact size](https://community.adobe.com/t5/illustrator-discussions/batch-export-ai-to-png-of-a-specific-size/td-p/13594166), and [passing arguments to DoJavaScriptFile](https://community.adobe.com/t5/photoshop-ecosystem-discussions/passing-arguments-to-the-jsx-file-from-command-line/td-p/1087954).