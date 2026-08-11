# Adobe Premiere Pro ExtendScript cheatsheet for automated video editing (accessed via CSInterface.evalScript from a CEP panel)

Sources: official community-maintained docs at https://ppro-scripting.docsforadobe.dev/ (the de-facto API reference), Adobe's official CEP sample panel https://github.com/Adobe-CEP/Samples/tree/master/PProPanel (jsx/PPRO/Premiere.jsx — the single best source of known-working call shapes), and Adobe community forums. Anything not confirmed against those is tagged **UNVERIFIED**.

---

## 0. Environment model — read this first

- A CEP panel is two JS worlds: the **panel side** (Chromium/Node, modern JS) and the **host side** (ExtendScript inside Premiere). The only bridge is `CSInterface.evalScript(codeString, callback)` — you send a *string* of ExtendScript, you get back a *string*.
- **ExtendScript is ES3.** No `JSON`, no `Array.prototype.map/forEach/indexOf`, no `const/let`, no arrow functions, no template literals, no `Object.keys`. Write host-side code accordingly (`var`, `for` loops, string concatenation).
- **All CEP panels in Premiere share ONE ExtendScript engine.** Global names collide across panels. Namespace everything (Adobe's sample uses `$._PPP_ = { ... }` and calls `$._PPP_.myFunc()`), and don't assume `JSON` is/isn't defined — another panel may have polyfilled it.
- Premiere's version numbering: CS6=6, CC=7, CC2014=8, CC2015=9, CC2017=11, CC2018=12, CC2019=13, 2020=14, 2021=15, then it **jumps to 22** (2022), 23 (2023), 24 (2024), 25 (2025), 26 (2026).
- **Sunset warning:** per docsforadobe (Nov 2025 note), 3rd-party scripting has moved to **UXP**; ExtendScript/CEP remains supported only **through September 2026**. This cheatsheet targets the ExtendScript/CEP path, which still works in 25.x/26.x today.
- The API surface has two layers: the **official DOM** (`app.*` — documented, relatively stable) and the **QE DOM** (`qe.*` — undocumented, unsupported, needed for transitions/razor/track-adding; see §13).

## 1. evalScript mechanics and JSON

```js
// Panel side (CEP)
var cs = new CSInterface();
cs.evalScript('$._MYNS_.buildEdit(' + JSON.stringify(JSON.stringify(payload)) + ')', function (result) {
    if (result === EvalScript_ErrMessage) { /* "EvalScript error." */ }
    var data = JSON.parse(result); // only if host returned a JSON string
});
```

Rules:
- The return value is **always a string**. `true` → `"true"`, `0` → `"0"`, `undefined` → `"undefined"`. An uncaught host exception → the literal string `"EvalScript error."` (constant `EvalScript_ErrMessage` in CSInterface.js). You get **no stack trace** — wrap host functions in `try/catch` and return your own JSON error envelope:

```js
// Host side (jsx)
function safe(fn) {
    try { return JSON.stringify({ ok: true, data: fn() }); }
    catch (e) { return JSON.stringify({ ok: false, err: e.toString(), line: e.line }); }
}
```

- **JSON in the host:** ExtendScript has no native `JSON`. Ship Douglas Crockford's `json2.js` renamed `json2.jsx` and load it. In older ("old world") ExtendScript `//@include "json2.jsx"` works; **Premiere 14.0.2+ defaults to "New World" scripting where `#include`/`//@include` does NOT work** — instead load files explicitly at panel startup:

```js
// Panel side, on load — evaluate every jsx file into the shared engine
var extPath = cs.getSystemPath(SystemPath.EXTENSION);
cs.evalScript('$.evalFile(' + JSON.stringify(extPath + '/jsx/json2.jsx') + ')');
cs.evalScript('$.evalFile(' + JSON.stringify(extPath + '/jsx/Premiere.jsx') + ')');
```

- **String escaping is the #1 crash source.** Windows paths (`C:\foo\bar.mp4`) must survive two string layers. Safest pattern: build the argument with panel-side `JSON.stringify(theString)` and concatenate it into the script (as above) — it produces a correctly-quoted/escaped ExtendScript string literal. Forward slashes also work in most APIs (`File` objects accept them), **except** `exportAsMediaDirect` output paths on Windows, where community reports require backslashes (§14).
- Debug logging: `app.setSDKEventMessage('msg', 'info'|'warning'|'error')` writes to Premiere's Events panel; `app.trace('msg')` writes to the debug console; `$.writeln` goes nowhere useful without the (discontinued) ExtendScript Toolkit — prefer returning strings to the panel or use the VS Code ExtendScript debugger.
- Async: `evalScript` invokes the callback when the host code *returns*. Long host operations (notably `exportAsMediaDirect`) block Premiere's UI and your callback until done.

## 2. The `app` object

| Member | Type/Signature | Notes |
|---|---|---|
| `app.version` | String, r/o | e.g. `"25.0"`. Gate version-specific behavior on `parseFloat(app.version)`. |
| `app.build` | String, r/o | Build number. |
| `app.path` | String, r/o | Path to the executable. |
| `app.project` | Project, r/o | Currently active project. Invalid if nothing open — check `app.isDocumentOpen()` first. |
| `app.projects` | ProjectCollection, r/o | All open projects (`numProjects`, index 0-based). |
| `app.encoder` | Encoder, r/o | Bridge to Adobe Media Encoder (§14). Known broken on macOS in PPro 14.3.1–15; fixed in 22+. |
| `app.sourceMonitor` | SourceMonitor, r/o | `openFilePath(path)`, `openProjectItem(item)`, `getProjectItem()`, `play(speed)`, `closeClip()`, `closeAllClips()`. |
| `app.properties` | Properties, r/o | Preference get/set (`getProperty`, `setProperty`, `doesPropertyExist`). |
| `app.projectManager` | ProjectManager, r/o | Consolidate/transcode ("Project Manager") automation. |
| `app.anywhere` | — | Discontinued (Adobe Anywhere). Ignore. |

Methods (confirmed against docs):

```js
app.isDocumentOpen()                       // Boolean — any project open?
app.isDocument('/path/x.prproj')           // Boolean — is this openable as a project?
app.newProject('/path/new.prproj')         // Boolean. Creates AND opens a new project.
app.openDocument('/path/x.prproj')         // Boolean. Optional extra args (modern versions):
app.openDocument(path, suppressConversionDialog, bypassLocateFileDialog, bypassWarningDialog, doNotAddToMRUList)
app.openFCPXML(xmlPath, newProjPath)       // Boolean — import FCP 7 XML as a project
app.quit()                                 // prompts to save
app.enableQE()                             // Boolean — instantiates the global `qe` object (§13)
app.getWorkspaces() / app.setWorkspace('Editing')
app.getEnableProxies() / app.setEnableProxies(1)   // Integer 1/0
app.setScratchDiskPath(path, ScratchDiskType.FirstAutoSaveFolder)
app.setExtensionPersistent('com.my.panel', 1)      // keep panel's engine loaded
app.getCurrentProjectViewSelection()       // Array of selected ProjectItems in Project panel
app.getProjectViewIDs() / app.getProjectFromViewID(id)
app.setSDKEventMessage('hello', 'info')
app.bind('onActiveSequenceStructureChanged', callbackFn)   // host-side event binding (UNVERIFIED event-name list)
```

**Version availability:** `app.newProject` and the multi-arg `openDocument` exist in modern versions (confirmed present in 2018/12.x-era docs onward); exact first version **UNVERIFIED** — if you must support CC2017 or earlier, test at runtime (`if (app.newProject) ...`).

## 3. Project: open, save, import media

```js
var proj = app.project;
proj.name;              // r/o string
proj.path;              // r/o string, e.g. C:\Users\me\Desktop\Project.prproj
proj.documentID;        // r/o UUID string
proj.rootItem;          // ProjectItem of type ROOT — top of the bin tree
proj.sequences;         // SequenceCollection (numSequences, 0-based index)
proj.activeSequence;    // Sequence object, or 0 when none — ALWAYS null-check
proj.save();                                  // returns 0 on success
proj.saveAs('/path/copy.prproj');             // saves AND switches to the new path
proj.closeDocument(saveFirst, promptIfDirty); // both Integer 1/0
proj.openSequence(sequenceID);                // activate sequence by its .sequenceID (UUID string)
proj.deleteSequence(seq);                     // Boolean
proj.getInsertionBin();                       // ProjectItem — bin imports currently target
```

### importFiles — the one you'll use constantly

```js
// Signature (current docs): 
app.project.importFiles(arrayOfFilePaths, suppressUI, targetBin, importAsNumberedStills) // → Boolean

// Known-working call from Adobe's PProPanel:
app.project.importFiles(importThese,                  // ALWAYS an Array, even for one file
                        true,                         // suppressUI: suppress warning dialogs
                        app.project.getInsertionBin(),
                        false);                       // importAsNumberedStills (image sequences)
```

Pitfalls:
- The first argument must be an **Array** of full paths in current versions. Very old versions (CS6/early CC era) accepted different shapes (a single path / fewer args) — **UNVERIFIED exact history**; if you see `importFiles` failing silently, wrap the path in an array and pass all four args.
- Returns `true`/`false` only; it does **not** return the created ProjectItems. To find what you imported, scan `targetBin.children` after import (match by `getMediaPath()` via `proj.rootItem.findItemsMatchingMediaPath(path, 1)`).
- `importAsNumberedStills: true` treats the array as one numbered image sequence.

Other importers: `proj.importSequences(projPath, arrayOfSequenceIDs)`, `proj.importAEComps(aepPath, arrayOfCompNames[, targetBin])`, `proj.importAllAEComps(aepPath[, targetBin])`, `proj.newBarsAndTone(w, h, timeBase, parNum, parDen, sampleRate, name)`.

Timeline exchange: `proj.exportAAF(seq, outPath, mixdownVideo, explodeToMono, sampleRate, bitsPerSample, embedAudio, audioFileFormat, trimSources, handleFrames, presetPath, renderAudioEffects, includeClipCopies, preserveParentFolder)`, `proj.exportOMF(...)`, `seq.exportAsFinalCutProXML(outPath)`.

## 4. ProjectItems and bins

`app.project.rootItem` is a ProjectItem of type ROOT; everything hangs off it.

```js
var root = app.project.rootItem;
root.children;            // ProjectItemCollection — .numItems, 0-based [i]
var item = root.children[0];
item.name;                // r/w
item.nodeId;              // r/o unique id
item.treePath;            // r/o, e.g. \\Project.prproj\\Bin\\clip.mp4
item.type;                // ProjectItemType enum: CLIP=1, BIN=2, ROOT=3, FILE=4
                          // (numeric values widely used in community code; docs expose
                          //  ProjectItemType.BIN etc. — prefer the named constants)
item.getMediaPath();      // full path to media on disk
item.isSequence();        // Boolean — sequences appear as project items too
item.isOffline();  item.setOffline();  item.refreshMedia();
item.videoComponents();   // ComponentCollection (master-clip effects)
item.getMarkers();        // MarkerCollection (clip markers)
```

Bins:

```js
var bin = root.createBin('Dailies');            // → ProjectItem (BIN)
root.createSmartBin('4K only', queryString);
bin.renameBin('Selects');  bin.moveBin(otherBin);  bin.deleteBin();  // deleteBin deletes CONTENTS too
```

Source-range (used by insert/overwrite when placing into sequences):

```js
item.setInPoint(12.5, 4);   // (seconds, mediaType) mediaType: 1=video, 2=audio, 4=both
item.setOutPoint(20.0, 4);
item.getInPoint();          // → Time
item.clearInPoint();        // note: docs show clearInPoint()/clearOutPoint()
```

Interpretation & conform:

```js
item.setOverrideFrameRate(29.97);                 // "Interpret Footage" frame rate
item.setOverridePixelAspectRatio(num, den);
item.setScaleToFrameSize();                       // future placements scale to sequence frame size
var interp = item.getFootageInterpretation();     // {alphaUsage, fieldType, frameRate, pixelAspectRatio, ...}
interp.frameRate = 25; item.setFootageInterpretation(interp);
item.createSubClip(name, startTicksString, endTicksString, hasHardBoundaries, takeAudio, takeVideo); // → ProjectItem
```

Proxies: `item.canProxy()`, `item.hasProxy()`, `item.attachProxy(path, 0 /*0=proxy,1=hires*/)`, `item.getProxyPath()`.
Labels: `item.getColorLabel()` / `item.setColorLabel(0..15)` (0=Violet … 15=Yellow).
Metadata: `getProjectMetadata()`, `setProjectMetadata(xmp, arrayOfChangedFieldNames)`, `getXMPMetadata()`, `setXMPMetadata(xmp)`.

**Finding an item by path (the reliable post-import lookup):**

```js
var matches = app.project.rootItem.findItemsMatchingMediaPath('C:\\media\\a.mp4', 1); // 1 = ignore subclips
```

## 5. Sequences

```js
// Create empty (official DOM) — sequenceID is an arbitrary unique string you invent:
var seq = app.project.createNewSequence('My Seq', 'seq-' + (new Date()).getTime()); // → Sequence

// Create from clips (auto-conforms settings to first clip — the best way to match media):
var seq2 = app.project.createNewSequenceFromClips('Auto Seq', arrayOfProjectItems /*, destBin*/);

// Create from a .sqpreset file (QE DOM):
app.enableQE();
qe.project.newSequence('QE Seq', '/path/to/preset.sqpreset');

// Access
var seq = app.project.activeSequence;      // 0/null if none — check before every operation
app.project.sequences[0];                  // 0-based; .numSequences
seq.sequenceID;                            // stable UUID string (use this, not .id)
seq.name = 'Renamed';
```

Key properties: `videoTracks` / `audioTracks` (TrackCollection, `.numTracks`, 0-based, index 0 = V1/A1, the *bottom* video track), `markers`, `end` (ticks String), `timebase` (ticks-per-frame String), `zeroPoint` (ticks String; set via `setZeroPoint(ticks)`), `frameSizeHorizontal`/`frameSizeVertical` (r/o), `projectItem` (the sequence's own ProjectItem), `videoDisplayFormat` (r/w int) / `audioDisplayFormat` (200=Samples, 201=Milliseconds).

`videoDisplayFormat` timecode constants (from docs): 100=24fps TC, 101=25, 102=29.97 drop, 103=29.97 non-drop, 104=30, 105=50, 106=59.94 drop, 107=59.94 non-drop, 108=60, 109=Frames, 110=23.976, 111=16mm feet+frames, 112=35mm feet+frames, 113=48fps TC.

Settings round-trip:

```js
var s = seq.getSettings();     // SequenceSettings object
// fields: videoFrameWidth, videoFrameHeight, videoFrameRate (a Time whose .seconds is the FRAME
// DURATION, e.g. 0.03337 for 29.97), videoPixelAspectRatio, videoFieldType, videoDisplayFormat,
// audioChannelCount, audioChannelType, audioSampleRate, audioDisplayFormat, editingMode (string GUID),
// previewCodec/previewFrameWidth/previewFrameHeight/previewFileFormat, maximumBitDepth,
// maximumRenderQuality, compositeLinearColor, autoToneMapEnabled, vr* fields
s.videoFrameWidth = 1080; s.videoFrameHeight = 1920;
seq.setSettings(s);            // → Boolean
```

Playhead / in-out / work area (times: methods accept Time objects; PProPanel also passes ticks strings and seconds numbers — see §6):

```js
seq.setPlayerPosition(timeOrTicks);   seq.getPlayerPosition();          // → Time
seq.setInPoint(seconds);  seq.setOutPoint(seconds);
seq.getInPointAsTime();   seq.getOutPointAsTime();                     // → Time
seq.getInPoint();         seq.getOutPoint();                           // → String seconds
seq.setWorkAreaInPoint(t); seq.setWorkAreaOutPoint(t); seq.isWorkAreaEnabled();
```

Structure ops: `seq.clone()` (duplicates, returns Boolean not the new seq — find it in `app.project.sequences`), `seq.createSubsequence([ignoreTrackTargeting])` → Sequence, `seq.autoReframeSequence(num, den, motionPreset, newName, useNested)` → Sequence, `seq.createCaptionTrack(projItem, startAtTime, captionFormat)`, `seq.getSelection()` → array of selected TrackItems, `seq.linkSelection()` / `seq.unlinkSelection()`, `seq.performSceneEditDetectionOnSelection('ApplyCuts'|'CreateMarkers', applyToLinkedAudio, 'LowSensitivity'|'MediumSensitivity'|'HighSensitivity')`.

**You cannot add/remove tracks via the official DOM.** QE has `qeSequence.addTracks(...)` (args **UNVERIFIED**); otherwise pre-build sequences with enough tracks (e.g. from a template project or `.sqpreset`).

## 6. Time: seconds vs ticks — the core currency

```js
var TICKS_PER_SECOND = 254016000000;   // exact; 254016000000 ticks == 1 second.
                                        // NOT exposed as a named constant in the DOM — define it yourself.
var t = new Time();
t.seconds = 3.5;            // Number
t.ticks;                    // STRING (yes, a string) — '889056000000'
t.setSecondsAsFraction(1001, 30000);   // exact frame-accurate values (frame duration of 29.97)
t.getFormatted(frameDurationTime, displayFormatInt);  // → timecode string
```

Which representation does each API take?

| API | Documented time type | Known-working alternates |
|---|---|---|
| `sequence.insertClip/overwriteClip` | Time object | — |
| `track.insertClip/overwriteClip` | String of ticks | Adobe's PProPanel passes plain **seconds Numbers** (`time.seconds`) and it works — the arg is polymorphic in practice |
| `sequence.setPlayerPosition` | Time | PProPanel passes `marker.start.ticks` (ticks String) |
| `sequence.setInPoint/setOutPoint` | seconds Number | — |
| `markers.createMarker` | seconds Number (Float) | — |
| `trackItem.start/end/inPoint/outPoint` | Time objects (assign a whole Time) | — |
| `projectItem.setInPoint/setOutPoint` | seconds Number + mediaType int | — |
| `importMGT` | ticks String (PProPanel passes `targetTime.ticks`) | — |
| ComponentParam keyframe methods | Time objects | seconds Numbers reported working (**UNVERIFIED**) |

Frame-accurate math: get the sequence frame duration from `seq.getSettings().videoFrameRate.seconds` or `parseInt(seq.timebase)` ticks/frame; snap by rounding ticks to a multiple of the timebase. Compute a clip's end: `lastClip.end.seconds` (Time). Sequence duration: `parseInt(seq.end) / TICKS_PER_SECOND` (`seq.end` is a ticks String).

## 7. Placing clips on tracks

Two levels; both take a **ProjectItem** (never a path, never a TrackItem):

```js
// A) Sequence-level — controls both target tracks explicitly. time: Time object.
//    INSERT = ripple: pushes later clips right.
seq.insertClip(projItem, timeObj, vTrackIndex, aTrackIndex);      // → Boolean (0-based indices)
//    OVERWRITE = replaces whatever is there.
seq.overwriteClip(projItem, timeObj, vTrackIndex, aTrackIndex);   // → Boolean

// B) Track-level (from PProPanel — seconds Number works; docs say ticks String):
var vTrack = seq.videoTracks[0];
vTrack.overwriteClip(projItem, 12.5);           // → true
vTrack.insertClip(projItem, '3175200000000', vTrackIndex, aTrackIndex); // docs signature
```

Recipes:

```js
// Append to end of V1:
var vt = seq.videoTracks[0];
var t = new Time(); t.seconds = 0;
if (vt.clips.numItems > 0) t.seconds = vt.clips[vt.clips.numItems - 1].end.seconds;
vt.overwriteClip(projItem, t.seconds);

// Place only a sub-range of the source: set source in/out on the ProjectItem FIRST —
// insert/overwrite honors the item's current in/out points.
projItem.setInPoint(10.0, 4);   // 4 = both media types
projItem.setOutPoint(15.0, 4);
vt.overwriteClip(projItem, 30.0);   // places 5s of media at 30s
```

Notes/pitfalls:
- Indices are **0-based** everywhere in the official DOM (`videoTracks[0]` = V1).
- Both calls bring linked audio along when the item has audio; exactly which audio track receives it depends on channel mapping/targeting — for deterministic placement use the sequence-level call with explicit `aTrackIndex`, or map channels beforehand (**UNVERIFIED** edge cases with multi-channel audio).
- Inserting a *sequence* ProjectItem places it as a nested sequence; community threads note you can't opt out via these calls.
- There is no scripting access to "insert at playhead with track targeting" — compute times yourself.
- After placement, grab the new TrackItem via `vt.clips[vt.clips.numItems - 1]` (temporal order) — the call doesn't return it (sequence-level `insertClip` returning a TrackItem in some versions: **UNVERIFIED**).

## 8. TrackItems: trimming, moving, removing

`track.clips` → TrackItemCollection (`.numItems`, 0-based, temporal order). `track.transitions` → transitions on that track (read/inspect only).

```js
var clip = seq.videoTracks[0].clips[0];
clip.name;             // r/w
clip.duration;         // Time, r/o
clip.type;             // 1 = video, 2 = audio
clip.mediaType;        // "Video" | "Audio"
clip.projectItem;      // source ProjectItem
clip.disabled = true;  // enable/disable clip
clip.getSpeed();       // Float, 1.0 = 100% (READ-ONLY — no official setter, see §12)
clip.isSpeedReversed();          // 0/1
clip.isAdjustmentLayer();  clip.isSelected();  clip.setSelected(1, 1); // (state, updateUI)
clip.remove(inRipple, inAlignToVideo);   // Boolean args; ripple=true closes the gap
clip.move(newInPointTime);               // shifts the clip in the sequence (docs: "shifts by seconds")
```

**Trimming = assigning Time objects to the four boundary properties (all r/w):**

- `clip.start` / `clip.end` — position in the **sequence**.
- `clip.inPoint` / `clip.outPoint` — range used from the **source**.

```js
// Trim 1s off the head of a clip (moves its start later, like rolling the left edge):
var newIn = new Time();
newIn.seconds = clip.inPoint.seconds + 1.0;
clip.inPoint = newIn;                       // assign a whole Time object, not .seconds

// Set clip to exactly 4.0s long by trimming the tail:
var newEnd = new Time();
newEnd.seconds = clip.start.seconds + 4.0;
clip.end = newEnd;
```

Caveats: setting these properties adjusts the edit like a trim tool but does **not** ripple neighbors (gaps appear/overlaps are constrained); behavior at collisions with adjacent clips is version-dependent (**UNVERIFIED**). There is no `razor` in the official DOM — splitting a clip requires QE (§13) or emulating with two placements + trims.

## 9. Audio tracks and volume

```js
var at = seq.audioTracks[0];
at.setMute(1);  at.isMuted();     // track mute
```

Clip volume lives in the clip's **Volume component** ("Level" param). Community-established (Adobe forum) mapping — values are stored 0.0–1.0 with a +15 dB offset:

```js
function dbToDec(db) { return Math.pow(10, (db - 15) / 20); }   // 0 dB → ~0.1778, +15 dB → 1.0
function decToDb(dec) { return 20 * Math.log(dec) * Math.LOG10E + 15; }

var aClip = seq.audioTracks[0].clips[0];
// Find the Volume component by name — do NOT trust indices across versions:
var vol = null;
for (var i = 0; i < aClip.components.numItems; i++) {
    if (aClip.components[i].displayName === 'Volume') { vol = aClip.components[i]; break; }
}
// properties[0] = Bypass, properties[1] = Level (community-verified layout)
var level = vol.properties[1];
level.setTimeVarying(false);            // required before setValue on a keyframable param
level.setValue(dbToDec(-6), true);      // -6 dB; second arg = updateUI
```

Keyframed volume: `level.setTimeVarying(true)` then use the keyframe methods in §10. Clip audio *gain* (the project-item-level gain) is **not scriptable**; channel mapping is via `projectItem.getAudioChannelMapping` / `setAudioChannelMapping` (**UNVERIFIED** details).

## 10. Effects: components, parameters, keyframes (Motion Scale/Position etc.)

Every TrackItem has `clip.components` (ComponentCollection). Intrinsics for video clips: **Motion, Opacity, Time Remapping** (match names in the `AE.ADBE ...` family, e.g. `AE.ADBE Motion` — **UNVERIFIED exact matchName strings**; component **order/index varies by version and clip type, so always search by name**):

```js
function findComp(clip, dispName) {
    for (var i = 0; i < clip.components.numItems; i++)
        if (clip.components[i].displayName === dispName) return clip.components[i];
    return null;
}
var motion = findComp(clip, 'Motion');
// Motion params (find by displayName, e.g.): Position, Scale, Scale Width, Rotation,
// Anchor Point, Anti-flicker Filter. Community-reported index layout when uniform scale is on:
// properties[0]=Position, [1]=Scale, [2]=Scale Width, [4]=Rotation — but search by name.
function findParam(comp, dispName) {
    for (var i = 0; i < comp.properties.numItems; i++)
        if (comp.properties[i].displayName === dispName) return comp.properties[i];
    return null;
}
var scale = findParam(motion, 'Scale');
scale.setValue(50, true);                       // 50% — Scale is a plain Number (percent)

var pos = findParam(motion, 'Position');
pos.setValue([0.5, 0.5], true);                 // Position is [x, y] NORMALIZED 0..1
                                                // (0,0)=top-left, (1,1)=bottom-right, (0.5,0.5)=center
```

ComponentParam API (docs-confirmed):

```js
p.displayName                       // r/o, localized
p.getValue()                        // static value
p.getValueAtTime(time)              // interpolated
p.getValueAtKey(time)               // value at an exact key
p.setValue(value, updateUI)         // FAILS on time-varying params — setTimeVarying(false) first
p.getColorValue() / p.setColorValue(alpha, r, g, b, updateUI)
p.areKeyframesSupported()           // Boolean
p.isTimeVarying() / p.setTimeVarying(bool)
p.addKey(time)                      // create key at Time
p.setValueAtKey(time, value, updateUI)   // set value of key at Time (create with addKey first)
p.removeKey(time) / p.removeKeyRange(startTime, endTime)
p.getKeys()                         // array of Time values
p.findNearestKey(time, thresholdTicks) / p.findNextKey(time) / p.findPreviousKey(time)
p.setInterpolationTypeAtKey(time, type, updateUI)
// interpolation enum (docs): 0=Linear, 4=Hold, 5=Bezier, 6=Time
// (1-3 = obsolete Ease variants; 7/8 = time-transition start/end — UNVERIFIED)
```

Keyframe recipe (scale-up animation over first 2s of a clip):

```js
scale.setTimeVarying(true);
var t0 = new Time(); t0.seconds = clip.inPoint.seconds;        // NOTE: keyframe times are widely
var t1 = new Time(); t1.seconds = clip.inPoint.seconds + 2.0;  // reported to be in SOURCE/clip time,
scale.addKey(t0);  scale.setValueAtKey(t0, 100, true);         // not sequence time — offset by
scale.addKey(t1);  scale.setValueAtKey(t1, 150, true);         // clip.inPoint (UNVERIFIED across
scale.setInterpolationTypeAtKey(t1, 5, true);                  // versions; verify empirically)
```

**Adding new effects to a clip is NOT possible in the official DOM.** Use QE: `qeClip.addVideoEffect(qe.project.getVideoEffectByName('Gaussian Blur'))` (§13). After adding via QE, the effect appears in the official `clip.components` and its params are settable as above (re-fetch the clip). Master-clip effects: `projectItem.videoComponents()`.

## 11. Markers

```js
var markers = seq.markers;                 // or projectItem.getMarkers()
markers.numMarkers;
var m = markers.createMarker(12.345);      // arg = seconds (Float) → Marker
m.name = 'Scene 1';
m.comments = 'Auto-generated';
m.end = 15.5;                              // docs: to set end, assign a SECONDS Number
                                           // (m.start/m.end read back as Time objects)
m.setTypeAsChapter();                      // or setTypeAsComment / setTypeAsSegmentation
m.setTypeAsWebLink();  m.getWebLinkURL();  m.getWebLinkFrameTarget();
m.setColorByIndex(colorIdx, markerIdx);    // colors 0-7: Green,Red,Purple,Orange,Yellow,White,Blue,Cyan
m.guid;                                    // stable id

// Iterate (linked-list style — the documented pattern):
for (var mk = markers.getFirstMarker(); mk !== undefined; mk = markers.getNextMarker(mk)) { ... }
// Delete all:
while (markers.numMarkers > 0) markers.deleteMarker(markers.getFirstMarker());
```

Sequence markers ≠ clip markers (clip markers via the ProjectItem). Writing markers does not mark the project dirty in some versions (**UNVERIFIED**) — call `app.project.save()` if persistence matters.

## 12. Speed changes

- Official DOM: `clip.getSpeed()` / `clip.isSpeedReversed()` are **read-only**. There is **no supported setter** (Adobe has confirmed this on the forums).
- QE DOM: `qeClip.setSpeed(...)` exists but its argument list is undocumented; forum threads (incl. Adobe staff) never produced a confirmed signature — **UNVERIFIED / expect breakage**. Reported attempts use `(speedPercentString e.g. '50%', outPointTimecode, ripple, maintainPitch)`-style args.
- Practical workarounds: (a) change the *source* interpretation before placing — `projectItem.setOverrideFrameRate(fps)` (constant slow/fast motion, affects all uses of that item; duplicate the item or a subclip first); (b) prepare speed in an FCP XML and `app.openFCPXML`; (c) Time Remapping component keyframes on the clip (`findComp(clip,'Time Remapping')` — param layout **UNVERIFIED**).

## 13. QE DOM (undocumented, unsupported — use as last resort, feature-detect everything)

```js
app.enableQE();                 // creates global `qe`
var qeSeq  = qe.project.getActiveSequence();
var qeSeq2 = qe.project.getSequenceAt(i);       // + qe.project.numSequences
var qeTrk  = qeSeq.getVideoTrackAt(0);          // getAudioTrackAt(i)
var qeClip = qeTrk.getItemAt(0);                // WARNING: gaps count as items ("Empty" items);
                                                // check item.name/type before using
```

What people use it for:

```js
// Transitions (NOT possible in official DOM — official DOM can only READ track.transitions):
qeClip.addTransition(qe.project.getVideoTransitionByName('Cross Dissolve'));
// applies between this clip and the next on the track; extra positional args exist
// (alignment/duration) but are undocumented — UNVERIFIED
// Also: qe.project.getVideoTransitionList(), getAudioTransitionByName(...)

// Effects:
qeClip.addVideoEffect(qe.project.getVideoEffectByName('Lumetri Color'));
// qe.project.getVideoEffectList(), getAudioEffectByName(...)

// Razor / split at time (timecode-string arg; e.g. '00;00;10;00' — exact accepted formats UNVERIFIED):
qeTrk.razor('00:00:05:00');

// New sequence from a .sqpreset (PProPanel-verified):
qe.project.newSequence('name', '/path/preset.sqpreset');

// Housekeeping seen in PProPanel:
qe.project.deletePreviewFiles(MediaType_ANY);
qe.source.player.startScrubbing();  qe.source.player.scrubTo('00;00;00;11');

// Also present: qeSeq.addTracks(...), qeSeq.removeTracks(...), qeSeq.exportToFile(...),
// qeClip.setSpeed(...), qe.project.undo() — all with UNVERIFIED signatures.
```

Rules of thumb: call `app.enableQE()` once per session before touching `qe`; QE object references go stale after the timeline changes — re-fetch (`getActiveSequence()` etc.) after every mutation; mixing QE mutations with official-DOM reads is fine but re-read the official objects too. Inspect available members at runtime via reflection: `qeClip.reflect.methods` / `.properties`.

## 14. Export / render

### A) In-app render: `sequence.exportAsMediaDirect` (blocking)

```js
var res = seq.exportAsMediaDirect(
    'C:\\out\\final.mp4',            // output file path — on Windows use BACKSLASHES
                                     // (community-reported failures with forward slashes here)
    'C:\\presets\\h264_1080p.epr',   // Media Encoder preset file
    app.encoder.ENCODE_ENTIRE);      // workAreaType: 0=ENCODE_ENTIRE, 1=ENCODE_IN_TO_OUT,
                                     //               2=ENCODE_WORKAREA (constants on app.encoder)
```

- **Blocking/synchronous:** renders inside Premiere; the UI freezes and your `evalScript` callback fires only when the render finishes. No progress callbacks. For long renders prefer route B.
- Return value: docs say Boolean; in practice you may get status **strings**, e.g. `"Error: OutputFilePath is in a folder that doesn't exist!"` — treat the return as a loosely-typed status and string-check for `"Error"`. The output folder must already exist.
- Get the right extension for a preset before building the path: `seq.getExportFileExtension(presetPath)` → e.g. `"mp4"`.
- `ENCODE_IN_TO_OUT` uses `seq.setInPoint/setOutPoint`; `ENCODE_WORKAREA` uses the work-area bar.
- **HEVC:** programmatic HEVC export was intentionally disabled in PPro 25.3+ (returns Error: -1). H.264 unaffected.

### B) Queue to Adobe Media Encoder: `app.encoder` (non-blocking)

```js
app.encoder.launchEncoder();                       // start AME (must be installed, same version family)
app.encoder.bind('onEncoderJobComplete', function (jobID, outputFilePath) { /* host-side */ });
app.encoder.bind('onEncoderJobError', ...);        // also onEncoderJobProgress, onEncoderJobQueued (UNVERIFIED names beyond Complete)
var jobID = app.encoder.encodeSequence(seq, outPath, presetPath,
        app.encoder.ENCODE_WORKAREA, 1 /* removeUponCompletion */);   // → job ID String, '0' on failure
app.encoder.startBatch();                          // kick the AME queue
// Also: encodeFile(filePath, outPath, presetPath, workArea, removeUponCompletion, inPointTime, outPointTime)
//       encodeProjectItem(projItem, outPath, presetPath, workArea, removeUponCompletion)
//       setSidecarXMPEnabled(0/1), setEmbeddedXMPEnabled(0/1)
```

Known bug: `app.encoder` broken on macOS in PPro 14.3.1–15 (fixed 22+).

### C) `.epr` presets — where they live, how to make one

- `.epr` files are Adobe Media Encoder export presets (XML).
- **System presets (read-only), Windows:** `C:\Program Files\Adobe\Adobe Premiere Pro <ver>\MediaIO\systempresets\` (similarly inside the AME install dir). macOS: inside the app bundle under `Contents/MediaIO/systempresets` (**UNVERIFIED exact macOS path**).
- **User presets:** `Documents\Adobe\Adobe Media Encoder\<version>\Presets\*.epr` (created when you click the save-preset icon in the Export dialog / AME).
- **How to make one:** open Export (or AME), configure format/codec/size exactly, click the *Save Preset* button → gives you a portable `.epr`. Best practice for panels: **ship your `.epr` files inside the extension** and resolve them at runtime: panel-side `cs.getSystemPath(SystemPath.EXTENSION) + '/payloads/preset.epr'` passed into the jsx (this is what PProPanel does with a `File(...).fsName`).
- Validate before use: `new File(presetPath).exists`.

## 15. Titles / text — MOGRTs (the only supported path)

The legacy Title API is gone; scripted text = import a Motion Graphics Template (.mogrt) and set its params.

```js
// Import from disk. time = TICKS string (PProPanel passes targetTime.ticks). Returns the new TrackItem.
var t = new Time(); t.seconds = 10;
var mogrtItem = seq.importMGT('/path/lowerThird.mogrt', t.ticks,
                              1 /* vidTrackOffset: track index to place on */,
                              0 /* audTrackOffset */);          // → TrackItem

// Import from a CC Library:
var mogrtItem2 = seq.importMGTFromLibrary(libraryName, mgtName, timeTicks, vidTrackOffset, audTrackOffset);

// Set parameters:
var mgtComp = mogrtItem.getMGTComponent();       // → Component wrapping the MOGRT's exposed controls
var params  = mgtComp.properties;
var srcText = params.getParamForDisplayName('Source Text');   // ComponentParamCollection helper
if (srcText) srcText.setValue('Hello from automation!');       // plain string works (PProPanel-verified)
```

Caveats: only params the motion designer *exposed* in the Essential Graphics panel are visible; numeric/color/checkbox params use the standard `setValue`/`setColorValue` API; in newer versions text params may round-trip as structured data rather than a plain string (**UNVERIFIED** — PProPanel's plain-string `setValue` is the reference behavior). After `importMGT`, trim/move the returned TrackItem like any clip (§8).

## 16. Transitions — what is and isn't scriptable

- Official DOM: **read-only.** `track.transitions` lists them (TrackItemCollection); you cannot add, remove, or modify transitions.
- Adding: **QE only** — `qeClip.addTransition(qe.project.getVideoTransitionByName('Dip to Black'))` (§13). Placement lands between that clip and the next; duration/alignment default to app preferences; extra args undocumented.
- Audio crossfades: same story via `getAudioTransitionByName` (**UNVERIFIED**).
- Alternative for deterministic transitions: build the cut in FCP XML (transitions expressible there) and `app.openFCPXML`, or fake dissolves with opacity keyframes on overlapping tracks (§10).

## 17. Pitfall checklist (things that actually bite)

1. **Everything the bridge returns is a string** — `"0"`, `"true"`, `"undefined"`, `"EvalScript error."`. JSON-encode structured results host-side (with json2.jsx loaded).
2. **`app.project.activeSequence` is `0`/null** with no sequence open; `app.project` invalid with no project. Check `app.isDocumentOpen()` and null-check the sequence at the top of every entry point.
3. **0-based everywhere** in the official DOM (tracks, clips, children, sequences). Collections use `.numItems` / `.numTracks` / `.numSequences` / `.numMarkers` — plain `.length` is undefined.
4. **`Time.ticks` is a String**; `seq.end`, `seq.timebase`, `seq.zeroPoint` are ticks **Strings**. `parseInt` before math. `TICKS_PER_SECOND = 254016000000` — define it yourself.
5. **Time args are inconsistently typed** across APIs (Time vs ticks String vs seconds Number) — see the table in §6; when something silently no-ops, try another representation.
6. **Windows path escaping** through two string layers; build args with `JSON.stringify` panel-side. `exportAsMediaDirect` wants backslashes on Windows and an existing output folder.
7. `importFiles` takes an **Array** + 3 more args in current versions; returns Boolean only — re-find items via `findItemsMatchingMediaPath`.
8. `setValue` fails on time-varying params — `setTimeVarying(false)` first, or use keyframe methods; call `addKey` before `setValueAtKey`.
9. **Component/param indices shift between versions and clip types** — always look up by `displayName` (or `matchName`).
10. Position params are **normalized 0–1**, Scale is percent.
11. QE: call `app.enableQE()` first; QE track `getItemAt` counts **gaps as items**; QE objects go stale after edits; entire QE DOM is unsupported and can change without notice.
12. Shared ExtendScript engine across all panels → namespace globals; `JSON` may or may not already exist.
13. "New World" scripting (14.0.2+): `#include` broken → `$.evalFile` each jsx at startup.
14. `exportAsMediaDirect` blocks the UI until render completes; HEVC blocked ≥25.3; `app.encoder` broken on mac 14.3.1–15.
15. No official API for: adding tracks, adding transitions, setting clip speed, razor cuts, audio gain, warp stabilizer, text layers other than MOGRTs. Plan around these (QE, FCP XML round-trip, template projects).

## 18. End-to-end skeleton (host-side jsx)

```js
$._AUTO_ = {
  buildAndRender: function (mediaPathsJSON, mogrtPath, eprPath, outPath) {
    try {
      var paths = JSON.parse(mediaPathsJSON);
      if (!app.isDocumentOpen()) return JSON.stringify({ok:false, err:'no project open'});
      var proj = app.project;

      // 1. import
      var bin = proj.rootItem.createBin('AUTO ' + (new Date()).getTime());
      proj.importFiles(paths, true, bin, false);

      // 2. sequence conformed to the clips
      var items = [];
      for (var i = 0; i < bin.children.numItems; i++) items.push(bin.children[i]);
      var seq = proj.createNewSequenceFromClips('Auto Cut', items, bin);
      // (createNewSequenceFromClips already lays clips end-to-end on V1/A1)

      // 3. trim every clip to 3s
      var vt = seq.videoTracks[0], cursor = 0;
      for (var c = 0; c < vt.clips.numItems; c++) {
        var clip = vt.clips[c];
        var e = new Time(); e.seconds = clip.start.seconds + 3.0;
        clip.end = e;
      }

      // 4. marker + a scale animation on the first clip
      var mk = seq.markers.createMarker(0); mk.name = 'Start'; mk.setTypeAsChapter();
      var first = vt.clips[0], motion = null, scale = null;
      for (var ci = 0; ci < first.components.numItems; ci++)
        if (first.components[ci].displayName === 'Motion') motion = first.components[ci];
      for (var pi = 0; motion && pi < motion.properties.numItems; pi++)
        if (motion.properties[pi].displayName === 'Scale') scale = motion.properties[pi];
      if (scale) { scale.setTimeVarying(false); scale.setValue(110, true); }

      // 5. title
      if (mogrtPath) {
        var t0 = new Time(); t0.seconds = 0.5;
        var mg = seq.importMGT(mogrtPath, t0.ticks, seq.videoTracks.numTracks - 1, 0);
        var comp = mg.getMGTComponent();
        var p = comp.properties.getParamForDisplayName('Source Text');
        if (p) p.setValue('Automated cut');
      }

      // 6. render (blocking)
      var r = seq.exportAsMediaDirect(outPath, eprPath, app.encoder.ENCODE_ENTIRE);
      proj.save();
      return JSON.stringify({ok:true, renderResult: String(r), sequenceID: seq.sequenceID});
    } catch (e) {
      return JSON.stringify({ok:false, err: e.toString(), line: e.line});
    }
  }
};
```

Panel side: `cs.evalScript('$._AUTO_.buildAndRender(' + [JSON.stringify(JSON.stringify(paths)), q(mogrt), q(epr), q(out)].join(',') + ')', cb)` where `q = function(s){return JSON.stringify(s);}`.

---

Sources: [Premiere Pro Scripting Guide (docsforadobe)](https://ppro-scripting.docsforadobe.dev/) — [Sequence](https://ppro-scripting.docsforadobe.dev/sequence/sequence/), [Track](https://ppro-scripting.docsforadobe.dev/sequence/track/), [TrackItem](https://ppro-scripting.docsforadobe.dev/item/trackitem/), [ProjectItem](https://ppro-scripting.docsforadobe.dev/item/projectitem/), [Project](https://ppro-scripting.docsforadobe.dev/general/project/), [Application](https://ppro-scripting.docsforadobe.dev/application/application/), [Encoder](https://ppro-scripting.docsforadobe.dev/general/encoder/), [ComponentParam](https://ppro-scripting.docsforadobe.dev/sequence/componentparam/), [Marker](https://ppro-scripting.docsforadobe.dev/general/marker/), [MarkerCollection](https://ppro-scripting.docsforadobe.dev/collection/markercollection/), [Time](https://ppro-scripting.docsforadobe.dev/other/time/); [Adobe PProPanel sample](https://github.com/Adobe-CEP/Samples/tree/master/PProPanel); Adobe Community threads: [QE addTransition](https://community.adobe.com/t5/premiere-pro-discussions/premiere-pro-scripting-how-to-add-transition-to-clip/td-p/12311704), [audio Level formula](https://community.adobe.com/t5/premiere-pro-discussions/premiere-pro-extend-script-set-audio-level-of-clip/td-p/13796331), [setSpeed unsupported](https://community.adobe.com/t5/premiere-pro/setspeed-bad-argument-list/td-p/10079476), [exportAsMediaDirect 2025 issues](https://community.adobe.com/t5/premiere-pro-discussions/premiere-script-exportasmediadirect-not-working-for-premiere-pro-2025/td-p/14992165), [evalScript returns](https://community.adobe.com/t5/premiere-pro/getting-returned-values-from-evalscript-calls/m-p/8612780); [Vakago Tools QE API notes](https://vakago-tools.com/premiere-pro-qe-api/); [autoEdit json2 pattern](https://autoedit.gitbook.io/documentation/adobe-panel/adding-support-for-json-to-jsx).