// build-sequence.jsx — complete Premiere example: import two clips, build a
// sequence with frame-accurate trims, export H.264. EDIT THE PATHS, then:
//   & <skill>\scripts\run-jsx.ps1 -EnsureRunning
//   & <skill>\scripts\run-jsx.ps1 -TimeoutSec 900 -Script .\build-sequence.jsx
var CLIP_A = 'C:/media/clipA.mp4';                    // <-- edit
var CLIP_B = 'C:/media/clipB.mp4';                    // <-- edit
var OUT = 'C:\\media\\out.mp4';                       // export REQUIRES backslashes
var EPR = 'C:\\Program Files\\Adobe\\Adobe Media Encoder 2026\\MediaIO\\systempresets\\4E49434B_48323634\\01 - Match Source - High bitrate.epr';

var FRM = 1001 / 30000;                               // one 29.97fps frame in seconds
function T(sec) { var t = new Time(); t.seconds = sec; return t; }

if (!app.project.name) app.newProject(Folder.temp.fsName + '/claude-demo.prproj');
app.project.importFiles([CLIP_A, CLIP_B], true, app.project.rootItem, false);

function it(name) {
  var r = app.project.rootItem;
  for (var i = 0; i < r.children.numItems; i++) {
    if (r.children[i].name.toUpperCase() === name.toUpperCase()) return r.children[i];
  }
  return null;
}
var a = it('clipA.mp4'), b = it('clipB.mp4');
if (!a || !b) return 'IMPORT FAILED';

var seq = app.project.createNewSequenceFromClips('DEMO-SEQ', [a, b]);
if (!seq) return 'NO SEQUENCE';

// trim: clip 1 = source 2.0s..5.0s, clip 2 = source 0.5s..3.5s, butted together.
// Set ALL inPoint/outPoint first, THEN all start/end (order matters).
var vt = seq.videoTracks[0];
var plan = [
  { si: 2.0, len: 3.0, at: 0.0 },
  { si: 0.5, len: 3.0, at: 3.0 }
];
var i, c, p;
for (i = 0; i < plan.length; i++) {
  c = vt.clips[i]; p = plan[i];
  c.inPoint = T(p.si);
  c.outPoint = T(p.si + p.len);
}
for (i = 0; i < plan.length; i++) {
  c = vt.clips[i]; p = plan[i];
  c.start = T(p.at);
  c.end = T(p.at + p.len);
}
// audio does NOT follow video trims — mirror onto the audio track:
var at0 = seq.audioTracks[0];
for (i = 0; i < at0.clips.numItems && i < plan.length; i++) {
  c = at0.clips[i]; p = plan[i];
  c.inPoint = T(p.si);
  c.outPoint = T(p.si + p.len);
}
for (i = 0; i < at0.clips.numItems && i < plan.length; i++) {
  c = at0.clips[i]; p = plan[i];
  c.start = T(p.at);
  c.end = T(p.at + p.len);
}

app.project.activeSequence = seq;
var r = seq.exportAsMediaDirect(OUT, EPR, 0);          // BLOCKS until encoded
var f = new File(OUT);
return __str({ exportResult: r, exists: f.exists, bytes: f.exists ? f.length : 0 });
