# Premiere Pro 2026 (v26) Scripting Surface: What Changed, CEP Status, UXP Status

Reference for automation-script authors. Compiled 2026-08-10 from Adobe official docs (developer.adobe.com, Adobe-CEP GitHub), docsforadobe.dev, Adobe community forums, and Hyper Brew (Bolt CEP/UXP authors). Anything not confirmed by a primary source is marked **UNVERIFIED**.

---

## 1. Version and naming facts (get these right first)

- **v26 timeline:** Premiere **betas** switched from v25.6 to **v26 on 2025-10-24** (Adobe MAX window). The **stable 26.0 shipped 2026-01-20**, and with it Adobe **rebranded "Adobe Premiere Pro" back to "Adobe Premiere"** (dropped "Pro" after 23 years). So "the 2026 release" = v26.x; if a machine only has the Oct-2025-era build, that is the v26 **Beta**.
- Point releases since: 26.0.1, ... up to at least **26.3.0** (per Adobe's UXP changelog, which lists 26.3.0 API additions).
- **Host ID for CEP manifests is still `PPRO`**; UXP manifests use app id **`premierepro`**. The marketing rename did not change extensibility IDs.
- Prior context: 25.0 (Oct 2024) introduced CEP 12; 25.2.0 (2024-12-04) launched the UXP public beta; **25.6.0 was the official GA of UXP extensibility**.

---

## 2. Executive summary — the three automation surfaces in v26

| Surface | Status in v26 | Use for automation today? |
|---|---|---|
| **CEP 12 panels + ExtendScript backend** | Still loads and works; **deprecated, CEP 12 is the final major CEP release** (security fixes only). No announced kill date; Adobe messaging = works for "several years" but will stop in a future version. | **Yes — still the most complete surface** (full ExtendScript DOM + QE DOM + Node.js). Safest near-term choice for deep automation. |
| **UXP plugins (panels)** | **GA / standard release in v26** (out of beta since 25.6). API "approaching parity" with CEP/ExtendScript; still has gaps. Loaded via UXP Developer Tool (dev) or marketplace (dist). | Yes for supported operations; verify each needed API exists before committing. |
| **ExtendScript (the language/DOM itself)** | Still supported. docsforadobe (as of Nov 2025) records Adobe's plan: ExtendScript-based integrations remain supported **through September 2026** — i.e., the clock is running. No hard removal observed in 26.x as of Aug 2026. | Yes, but treat as sunset tech; all new Adobe investment is UXP. |

Key deprecation statements on record:
- Adobe Tech Blog (Padma Krishnamoorthy, "Updates for Creative Cloud Desktop Extensibility"): **CEP 12 is the last major update to CEP**; only critical security issues will be addressed.
- ppro-scripting.docsforadobe.dev header (Nov 2025): Premiere has moved to UXP; ExtendScript integrations planned to remain supported **through September 2026**. **No official notice yet gives an exact ExtendScript removal build — UNVERIFIED beyond "through September 2026".**
- Hyper Brew ("UXP Plugins in Premiere 2026", Mar 2026): CEP extensions **still load in Premiere 2026** but are deprecated; Adobe has announced no discontinuation date; advice is to migrate now because a date will eventually land.

**Conflicting report:** a GitHub issue (tmoroney/auto-subs #571) claims CEP is "no longer natively recognized" in Premiere 2026. This contradicts Hyper Brew (Mar 2026) and Adobe's own posture. Nearly all "my CEP panel vanished in v26" reports trace to fixable causes (see §7 gotchas: manifest host-version upper bound, PlayerDebugMode not set for CSXS.12, macOS plist caching). Treat "CEP is dead in 26" as **false**; treat "CEP will die in a future version" as certain.

---

## 3. CEP in v26 — runtime details

- v26 ships **CEP 12** (the final CEP). CEP 12 internals: **Chromium/CEF 99**, **V8 9.9.115**, **Node.js 17.7.1 / NW.js 0.62.1**, OpenGL→Metal on macOS. There is **no CEP 13 / CSXS.13** (CEP 12 is final), so the registry family remains `CSXS.12`. (**UNVERIFIED corner:** Adobe could in theory bump the CSXS folder number in a later 26.x without a new CEP; no evidence of that as of Aug 2026.)
- CEP panels appear under **Window > Extensions** (UXP panels appear under **Window > UXP Plugins** — different menu).
- The CEP architecture is unchanged: HTML/JS frontend in `CEPHtmlEngine.exe` (Chromium), talking to an **ExtendScript backend** in-process via `CSInterface.evalScript()`. Use the CEP 12 `CSInterface.js` from `Adobe-CEP/CEP-Resources` (`CEP_12.x/`).

### Node.js integration (CEP 12)

- Enable per-extension in the manifest with a CEF command-line param:
  ```xml
  <Resources>
    <MainPath>./index.html</MainPath>
    <CEFCommandLine>
      <Parameter>--enable-nodejs</Parameter>
      <Parameter>--mixed-context</Parameter> <!-- optional, see below -->
    </CEFCommandLine>
  </Resources>
  ```
- **`cep_node`** object exposes `Buffer`, `global`, `process`, `require` to page JS.
- **Separate context** (`--enable-nodejs` only): Node globals (`require` etc.) exist in the main frame only; `cep_node` is shared across frames.
- **Mixed context** (`--enable-nodejs` + `--mixed-context`): Node globals available in all frames; `cep_node` is per-frame. Mixed context is the usual choice for simple panels; separate context is safer with iframes/webviews.
- Node version is **17.7.1** — modern npm packages requiring Node 18+ (native `fetch`, some ESM-only builds) may fail. Pin dependencies accordingly.

---

## 4. Unsigned panels on Windows — PlayerDebugMode (exact)

Registry (per-user, no admin needed):

- **Key:** `HKEY_CURRENT_USER\Software\Adobe\CSXS.12`
- **Value name:** `PlayerDebugMode`
- **Type:** **String (REG_SZ)** — *not* DWORD
- **Data:** `1`

PowerShell one-liner:

```powershell
New-Item -Path "HKCU:\Software\Adobe\CSXS.12" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\Software\Adobe\CSXS.12" -Name PlayerDebugMode -Value "1" -Type String
```

Notes:
- v26 uses **CSXS.12** (CEP 12). Setting `CSXS.11` too is harmless belt-and-braces for machines with older apps. Some users also create `CSXS.13`; there is no official CEP 13, so that key is a no-op today.
- Optional logging in the same key: value `LogLevel` (String), `0`–`6` (higher = more verbose; `6` = max).
- Restart Premiere after changing. (macOS equivalent for completeness: `defaults write com.adobe.CSXS.12 PlayerDebugMode 1` then `killall cfprefsd`; there is an open community bug about PlayerDebugMode being ignored on macOS 15 — Windows unaffected.)

---

## 5. File locations (Windows)

| What | Path |
|---|---|
| Per-user CEP extensions (recommended for automation installs; no admin) | `%APPDATA%\Adobe\CEP\extensions\<com.your.ext>\` (= `C:\Users\<user>\AppData\Roaming\Adobe\CEP\extensions`) |
| All-users CEP extensions (x64) | `C:\Program Files\Common Files\Adobe\CEP\extensions\` |
| All-users legacy (x86, since CEP 6.1) | `C:\Program Files (x86)\Common Files\Adobe\CEP\extensions\` |
| CEP/PlugPlug logs | `%LOCALAPPDATA%\Temp\` (i.e. `C:\Users\<user>\AppData\Local\Temp`), files named `CEP<version>-<HostID>.log` → **`CEP12-PPRO.log`**; plus per-`CEPHtmlEngine` instance logs (each instance writes two: browser process + renderer process) |
| Registry (debug/log flags) | `HKCU\Software\Adobe\CSXS.12` |
| Extension layout | `<ext-root>\CSXS\manifest.xml` (mandatory path/casing), `<ext-root>\.debug` (optional), `<ext-root>\index.html`, `<ext-root>\jsx\*.jsx` |

---

## 6. Minimal working CEP manifest for Premiere v26

`CSXS/manifest.xml`. Shape verified against Adobe's PProPanel sample (which uses `ExtensionManifest Version="5.0"`, `RequiredRuntime CSXS 6.0`, `Host PPRO`) plus CEP 12 cookbook range syntax:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<ExtensionManifest xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    ExtensionBundleId="com.example.myauto"
    ExtensionBundleVersion="1.0.0"
    Version="5.0">
  <ExtensionList>
    <Extension Id="com.example.myauto.panel" Version="1.0.0"/>
  </ExtensionList>
  <ExecutionEnvironment>
    <HostList>
      <!-- Premiere host ID is still PPRO in v26. Use an explicit range that
           includes 26.x; [0.0,99.9] is the future-proof choice. -->
      <Host Name="PPRO" Version="[0.0,99.9]"/>
    </HostList>
    <LocaleList><Locale Code="All"/></LocaleList>
    <RequiredRuntimeList>
      <RequiredRuntime Name="CSXS" Version="9.0"/>
    </RequiredRuntimeList>
  </ExecutionEnvironment>
  <DispatchInfoList>
    <Extension Id="com.example.myauto.panel">
      <DispatchInfo>
        <Resources>
          <MainPath>./index.html</MainPath>
          <ScriptPath>./jsx/host.jsx</ScriptPath>
          <CEFCommandLine>
            <Parameter>--enable-nodejs</Parameter>
            <Parameter>--mixed-context</Parameter>
            <Parameter>--allow-file-access</Parameter>
            <Parameter>--allow-file-access-from-files</Parameter>
          </CEFCommandLine>
        </Resources>
        <Lifecycle>
          <AutoVisible>true</AutoVisible>
        </Lifecycle>
        <UI>
          <Type>Panel</Type>
          <Menu>My Automation Panel</Menu>
          <Geometry>
            <Size><Height>400</Height><Width>300</Width></Size>
          </Geometry>
        </UI>
      </DispatchInfo>
    </Extension>
  </DispatchInfoList>
</ExtensionManifest>
```

Host `Version` semantics (CEP 12 cookbook): `[15.0,15.9]` = inclusive range; `[15.0,15.9)` = excludes upper bound. A bare single value (e.g. `Version="9.0"`, as in Adobe's own PProPanel) has kept that sample loading across many majors, so it behaves as an open lower bound in practice — **exact bare-value semantics UNVERIFIED; always write an explicit range.**

**The #1 "worked in 25, gone in 26" cause:** a pinned upper bound like `[13.0,25.9]` silently stops matching host version 26.0. Fix the range; the panel returns.

---

## 7. Invisible / headless CEP extensions in Premiere (UI Type `Custom`)

The pattern (from Adobe's `CEP_HTML_Invisible_Extension` sample, still the canonical reference):

```xml
<Lifecycle>
  <AutoVisible>false</AutoVisible>
  <StartOn>
    <Event>applicationActivate</Event>                       <!-- Photoshop-family spelling -->
    <Event>com.adobe.csxs.events.ApplicationActivate</Event> <!-- Premiere/CSXS spelling -->
  </StartOn>
</Lifecycle>
<UI>
  <Type>Custom</Type>
  <!-- No <Menu> — Custom extensions never appear in Window > Extensions -->
</UI>
```

Verified behavior in Premiere:

- `Custom` (since CEP 5.0) = invisible extension: never shows UI, runs in the background for its whole lifecycle, does not appear in the Extensions menu.
- **Auto-start works**: Adobe's invisible sample does get invoked on Premiere launch, and Adobe staff (Bruce Bullis) confirmed the launch-event subtlety: "PPro doesn't send ApplicationActivate on launch, just when it gets (re-)activated." The invisible extension itself still loads at/near app start; what you must NOT rely on is `ApplicationActivate` firing exactly once at boot for visible panels. Include **both** event spellings above.
- Recommended Adobe pattern for "do something at startup": the invisible extension starts, does its work, and can programmatically open a visible panel (`CSInterface.requestOpenExtension("com.example.visible.panel", "")`) if UI is needed. Visible panels cannot auto-open themselves at launch.
- Lifetime: no documented termination constraint — an invisible extension persists until the host quits. It lives in `CEPHtmlEngine.exe` processes (all CEP engines on Windows are named `CEPHtmlEngine.exe`; expect one browser + one renderer process per extension instance).
- Known CEP-12-era flakiness (community-reported, affects 2025+ apps): panels occasionally load with blank/invisible UI (panel name shows, no content); for invisible extensions this doesn't matter, but during debugging note that an extension can be *running* with no visible evidence — confirm via Task Manager (`CEPHtmlEngine.exe`) and the remote-debug port. **Whether v26 specifically still exhibits the blank-UI bug: UNVERIFIED.**
- Unsigned invisible extensions need PlayerDebugMode exactly like panels (§4).

---

## 8. Debugging CEP in v26

### .debug file (remote Chrome DevTools)

Create `<ext-root>\.debug` (no filename, extension only — on Windows: `copy con .debug` then Ctrl+Z, or create via script):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<ExtensionList>
  <Extension Id="com.example.myauto.panel">
    <HostList>
      <Host Name="PPRO" Port="8088"/>
    </HostList>
  </Extension>
</ExtensionList>
```

- Port range: 1024–65534. One port per extension per host.
- With the extension running, open `http://localhost:8088/` in a Chromium browser → click the page target → DevTools for the panel (console, sources, network). The JSON target list is at `http://localhost:8088/json`.
- CEF 99's bundled DevTools frontend is old; if the inspector page renders blank in a current Chrome, community workarounds include using the `/json` `devtoolsFrontendUrl`, an older Chromium build, or a standalone CDP client — **exact current-Chrome compatibility state UNVERIFIED.**
- Invisible extensions are debugged the same way — the `.debug` port is often the *only* window into them.

### Logs

- `%LOCALAPPDATA%\Temp\CEP12-PPRO.log` — PlugPlug/loader log: shows extension discovery, manifest parse errors, signature rejections. First place to look when a panel doesn't appear in the menu.
- Same folder: per-CEPHtmlEngine logs (two per instance: browser + renderer).
- Verbosity: `HKCU\Software\Adobe\CSXS.12` → `LogLevel` (String, 0–6).

### ExtendScript-side debugging

- VS Code + Adobe "ExtendScript Debugger" extension can attach to Premiere v26 for `.jsx` debugging while ExtendScript remains alive. **Confirmed working against 25.x; v26-specific attach behavior UNVERIFIED.**
- Cheap alternative: `$.writeln` → capture via the panel by returning strings from `evalScript`.

---

## 9. Signing / distribution (CEP, brief)

- Unsigned = PlayerDebugMode machines only (fine for personal automation rigs).
- For distribution: package as ZXP signed with `ZXPSignCmd` (Adobe-CEP/CEP-Resources), install via the **Unified Plugin Installer Agent** (`UnifiedPluginInstallerAgent.exe /install <file.zxp>`, under `C:\Program Files\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\`) or third-party installers (anastasiy's Extension Manager, ZXP Installer). `ExManCmd` is legacy. **UPIA path/flags: standard but UNVERIFIED against the very latest CC installer.**
- Adobe Exchange has been sunsetting CEP listings in favor of UXP marketplace submissions — **current CEP-listing policy UNVERIFIED.**

---

## 10. ExtendScript in v26 — what still works

- The classic DOM (`app.project`, `Sequence`, `ProjectItem`, `TrackItem`, markers, `app.encoder`, export/render control) is documented at **ppro-scripting.docsforadobe.dev** and still functions in v26 via CEP `evalScript`.
- The undocumented **QE DOM** (`app.enableQE(); qe.project...`) still exists and remains the only route for some operations (razor at time, some render/preview ops). Undocumented and unsupported as always. **Continued QE availability in 26.x: functional per community usage, officially UNVERIFIED.**
- Premiere has **no Scripts menu / no built-in .jsx runner UI** (unlike After Effects/Photoshop). Practical ExtendScript execution routes: (a) a CEP panel calling `CSInterface.evalScript()` — the standard automation vehicle; (b) VS Code ExtendScript Debugger eval; (c) `-executeScript`-style command-line flags **do not exist for Premiere** (no supported headless .jsx CLI).
- Deprecation posture: no in-app warnings observed; the only dated statement is the "supported through September 2026" plan (§2). Build new long-lived tooling on UXP; use ExtendScript for anything UXP can't do yet.

---

## 11. UXP in v26 — real status

### Timeline and enablement

- 25.2.0 (2024-12-04): UXP public beta. **25.6.0: UXP GA.** v26: UXP is a standard, shipping surface; Adobe frames it as *the* extensibility platform for Premiere going forward.
- Dev loading requires **Preferences > Plugins > "Enable developer mode"** in Premiere, plus **UXP Developer Tool (UDT) ≥ 2.2** (installed via Creative Cloud Desktop).
- Known v26 issue: after updating to 26.0.1, UDT reported "No applications are connected to the service"; Adobe's fix was to re-check "Enable developer mode". At least one user reported the toggle *missing* from Preferences in Premiere 26 with no documented resolution — **cause UNVERIFIED**; if you hit it, try UDT restart, UDT update, and full app restart.

### Loading a plugin (dev workflow)

1. Launch Premiere (dev mode enabled) and UDT.
2. UDT → Add Plugin → select the plugin's `manifest.json` → Load (or "Load & Watch" for hot reload).
3. Panel appears under **Window > UXP Plugins**.
4. Manifest changes require explicit Unload → Load (watch alone won't pick them up).

### Manifest (representative minimal shape, per Adobe samples — manifestVersion 5)

```json
{
  "manifestVersion": 5,
  "id": "com.example.myautomation",
  "name": "My Automation",
  "version": "1.0.0",
  "main": "index.html",
  "host": { "app": "premierepro", "minVersion": "25.6.0" },
  "entrypoints": [
    { "type": "panel", "id": "mainPanel", "label": { "default": "My Automation" },
      "minimumSize": { "width": 300, "height": 300 } }
  ],
  "requiredPermissions": {
    "localFileSystem": "fullAccess",
    "network": { "domains": "all" }
  }
}
```

Notes: Adobe's official samples (AdobeDocs/uxp-premiere-pro-samples) declare manifestVersion 5, minimum Premiere 25.2.0/25.1.0, UDT ≥ 2.2. Production requires a single `host` object (array allowed only during development). Hybrid (C++) plugins need manifestVersion ≥ 6. `requiredPermissions` keys shown are the UXP-standard shape — **exact permission strings accepted by Premiere: UNVERIFIED, check current docs.**

### API coverage for editing automation (as of 26.3.0)

Adobe's own framing: UXP APIs are "approaching parity" with CEP/ExtendScript. DOM root is `require("premierepro")` (Premiere DOM API + standard UXP JS APIs + Spectrum UI components). Changelog-confirmed capabilities added by 26.3.0 include: track rename actions (audio/caption/video), `ClipProjectItem.createSubClipAction`, Media Encoder control (`launchEncoder`, `startBatchEncode`, XMP sidecar/embedded toggles), marker `guid`, `ObjectMaskUtils`, `Project.createSequenceWithPresetPath`, AAF export (`ProjectConverter.exportAAF`), `SourceMonitor.setPosition`, transcript queries (`hasTranscript`, `querySupportedLanguages`). Full reference: `developer.adobe.com/premiere-pro/uxp/ppro-reference/`. The UXP DOM is **async/Promise-based and action-oriented** (e.g. `createSetNameAction` executed via a compound-action/undo system) — a different mental model from the synchronous ExtendScript DOM.

Gaps: Hyper Brew (who ship commercial Premiere tooling) report APIs that "don't exist or don't fully work"; no authoritative public gap list exists. **Before migrating an automation, enumerate its exact API needs against the reference; test in the target 26.x point release.** Report misses on the Adobe forums — Adobe is actively filling holes release-by-release.

### Headless / scripting mode

- **There is no UXP script-file story for Premiere** — no `.psjs` equivalent (that's Photoshop-only). Premiere's UXP docs cover plugins/panels exclusively. All UXP automation runs inside a loaded plugin.
- **UDT CLI** (`@adobe/uxp-devtools-cli`, github.com/adobe-uxp/devtools-cli): discover UXP-capable apps, load/reload plugins, view logs, launch DevTools from the command line — usable to programmatically load your automation plugin without the UDT GUI. Also `uxp plugin test` runs automated UI tests against a loaded plugin via WebDriverIO-style tooling. This is the closest thing to headless UXP driving. **Exact CLI compatibility with Premiere v26 (vs Photoshop/XD, its original targets): partially UNVERIFIED — validate `uxp apps list` sees `premierepro` on your install.**
- UXP runtime has no Node.js. Substitutes: UXP `fs` module, `fetch`/WebSocket networking, and (per Adobe's 2025 doc expansion) tutorials for filesystem ops, **external process launch**, and inter-plugin communication. For arbitrary local compute, the common pattern is a UXP panel talking to a local helper process/server over HTTP/WebSocket (same pattern as CEP-without-Node).

---

## 12. Practical guidance for automation scripts targeting v26 (Aug 2026)

1. **Need it working this month, deep DOM access, Node, invisible auto-start?** Build CEP 12 (§3–§8). Everything still works in 26.x. Accept that this code has a shelf life measured in app-majors, not weeks.
2. **Building something to last?** Build UXP; fall back to a companion CEP panel only for operations UXP lacks; keep both behind one protocol so the CEP half can be deleted later.
3. **Dual-shipping** (Hyper Brew's recommendation): keep the CEP build for ≤25.x users, ship UXP for 26+. Bolt CEP / Bolt UXP scaffolds exist for both.
4. **If a CEP panel "disappears" on a v26 machine, check in order:** manifest Host version upper bound includes 26.x → `HKCU\Software\Adobe\CSXS.12\PlayerDebugMode` (String `"1"`) if unsigned → `%LOCALAPPDATA%\Temp\CEP12-PPRO.log` for load errors → `CEPHtmlEngine.exe` present in Task Manager → `.debug` port reachable.
5. **Watch two dates:** the "through September 2026" ExtendScript support horizon, and any future Adobe announcement of a CEP end-of-life build. Both will land in the Adobe Tech Blog / developer.adobe.com changelog first.

---

## 13. Sources

- Hyper Brew — "UXP Plugins in Premiere 2026: The CEP Migration Clock Is Ticking" (Mar 2026): https://hyperbrew.co/blog/uxp-plugins-in-premiere-2026/
- Adobe Tech Blog — "Updates for Creative Cloud Desktop Extensibility" (CEP 12 = last major; UXP beta timeline): https://medium.com/adobetech/updates-for-creative-cloud-desktop-extensibility-0dd5c663563e
- CEP 12 HTML Extension Cookbook (registry, folders, Node, .debug, logs, manifest): https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_12.x/Documentation/CEP%2012%20HTML%20Extension%20Cookbook.md
- PProPanel sample manifest: https://github.com/Adobe-CEP/Samples/blob/master/PProPanel/CSXS/manifest.xml
- Invisible extension sample manifest: https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_7.x/Samples/CEP_HTML_Invisible_Extension-7.0/CSXS/manifest.xml
- Adobe community — ApplicationActivate-on-startup thread (Bruce Bullis, Adobe): https://community.adobe.com/t5/premiere-pro-discussions/is-it-possible-to-open-a-premiere-pro-panel-on-startup-using-com-adobe-csxs-events/m-p/10347310
- Adobe community — CEP 12 PlayerDebugMode for 25.0 beta (Windows/macOS instructions): https://community.adobe.com/t5/premiere-pro-beta-discussions/cep-panel-developers-update-necessary-to-load-unsigned-panels-in-25-0-beta/td-p/14782378
- Adobe community — Premiere 26.0.1 UDT "no applications connected" + developer-mode fix: https://community.adobe.com/questions-729/premiere-26-0-1-not-support-uxp-developer-tool-no-applications-are-connected-to-the-service-make-sure-the-target-application-is-running-and-connected-to-the-service-1550799
- Adobe community — "[Now Released] Premiere 26.0" (beta switch 2025-10-24): https://community.adobe.com/announcements-732/now-released-premiere-26-0-311993
- Premiere UXP docs hub / API reference / changelog: https://developer.adobe.com/premiere-pro/uxp/ · https://developer.adobe.com/premiere-pro/uxp/ppro-reference/ · https://developer.adobe.com/premiere-pro/uxp/changelog
- Adobe UXP Premiere samples (manifest v5, UDT ≥ 2.2, dev-mode requirement): https://github.com/AdobeDocs/uxp-premiere-pro-samples
- UXP Devtools CLI: https://github.com/adobe-uxp/devtools-cli
- Premiere ExtendScript guide + Sept-2026 support statement: https://ppro-scripting.docsforadobe.dev/
- Wikipedia — Adobe Premiere (26.0 release 2026-01-20, rebrand): https://en.wikipedia.org/wiki/Adobe_Premiere_Pro
- Conflicting report (CEP not loading in 2026 — treated as misconfiguration): https://github.com/tmoroney/auto-subs/issues/571
