// hello-poster.jsx — complete Illustrator example: 1080x1350 poster with
// background, headline with font fallback, accent shapes, exact-pixel PNG export.
// Run:  & <skill>\scripts\run-jsx.ps1 -Script .\hello-poster.jsx
var W = 1080, H = 1350;
var OUT = Folder.temp.fsName + '/hello-poster.png';   // change to taste

var doc = app.documents.add(DocumentColorSpace.RGB, W, H);

function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }
function rect(x, yTop, w, h) { return doc.pathItems.rectangle(H - yTop, x, w, h); }
function getFont(names) {
  for (var i = 0; i < names.length; i++) { try { return app.textFonts.getByName(names[i]); } catch (e) {} }
  return app.textFonts[0];
}

// paper background
var bg = rect(0, 0, W, H);
bg.filled = true; bg.stroked = false; bg.fillColor = rgb(242, 239, 230);

// accent bar
var bar = rect(80, 1150, W - 160, 10);
bar.filled = true; bar.stroked = false; bar.fillColor = rgb(198, 59, 31);

// headline (PostScript names + safe fallback)
var tf = doc.textFrames.add();
tf.contents = 'HELLO,\nPOSTER.';
var a = tf.textRange.characterAttributes;
a.textFont = getFont(['Oswald-SemiBold', 'ArialMT']);
a.size = 170; a.fillColor = rgb(23, 21, 14); a.tracking = 40;
tf.textRange.paragraphAttributes.autoLeading = false;
tf.textRange.characterAttributes.leading = 175;
tf.position = [80, H - 180];                          // [left, top-from-bottom-origin]

// small caption
var cap = doc.textFrames.add();
cap.contents = 'Rendered headlessly by Claude via COM + ExtendScript';
var ca = cap.textRange.characterAttributes;
ca.textFont = getFont(['IBMPlexMono-Regular', 'Consolas', 'CourierNewPSMT']);
ca.size = 28; ca.fillColor = rgb(110, 106, 92);
cap.position = [80, H - 1200];

// exact-pixel export: doc is W x H points @72dpi, scale 100 => W x H px
var f = new File(OUT);
var opt = new ExportOptionsPNG24();
opt.antiAliasing = true; opt.transparency = false; opt.artBoardClipping = true;
opt.horizontalScale = 100; opt.verticalScale = 100;
doc.exportFile(f, ExportType.PNG24, opt);
doc.close(SaveOptions.DONOTSAVECHANGES);
return 'wrote ' + OUT + ' (font: ' + a.textFont.name + ')';
