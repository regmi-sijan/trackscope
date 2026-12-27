# TrackScope

[![CI status on main](https://github.com/regmi-sijan/trackscope/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/regmi-sijan/trackscope/actions/workflows/ci.yml?query=branch%3Amain)

A 3D viewer for Geant4 geometry and particle tracks, used the way a protein viewer is used with a PDB file. It does not need Geant4.

**[Open TrackScope online](https://regmi-sijan.github.io/trackscope/)** in Chrome, Edge, or Firefox. Press **Open files**, or drag files or a whole folder onto the viewer. TrackScope reads your files in the browser.

For offline use, open `trackscope.html` from a local copy or download the latest build below.

## Download the latest build

1. Sign in to GitHub.
2. Open the [successful CI runs on main](https://github.com/regmi-sijan/trackscope/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess) and select the newest run.
3. Under **Artifacts** on the run summary, select **trackscope.html** to download it.
4. Open the downloaded HTML file in Chrome, Edge, or Firefox.

## What it opens

| What | Files | Notes |
|---|---|---|
| Geometry | `.gdml` | Also loads GDML files that include other files, if you open them together |
| Geometry | `.cc` and `.hh` detector source | Read without compiling. Open your DetectorConstruction, any parameterisation classes and any header with constants |
| Tracks | `.root` | TTree, TNtuple or RNTuple, one row per step or one row per event with lists in it. GATE's Hits tree works too, in GATE's own units |
| Tracks | `.csv`, `.tsv`, `.txt`, `.dat` | Geant4's own CSV or any table with column names. Commas, semicolons, tabs, bars or spaces, a decimal comma, a line of units under the names, and text above the table are all understood |
| Tracks | HepMC 2 and 3 text files | Vertices and particles only. HepMC does not store steps or energy deposits. Event numbers are the ones in the file |
| Tracks | HEPEVT and Les Houches (`.lhe`) files | Particles only. LHE has no positions, so its particles are arrows from the origin |
| Tracks | A saved Geant4 log | Needs `/tracking/verbose 1` in the macro. Logs of multithreaded runs work too. Add `/run/printProgress 1` to get the real event numbers |
| Source | `.mac` | Shows the particle gun or GPS position and direction |

TrackScope looks at what is in a file, not only at its name. Files packed as `.gz` or `.zip` open without unpacking.

To open a detector from GitHub, choose **Code > Download ZIP** there and drag the `.zip` onto the window. Links do not work, because TrackScope never goes online. Files it does not need, such as `README.md`, are ignored. If the repository holds several detectors that share file names, they are kept apart and a "Detector" list lets you choose one.

"Save scene" stores geometry, tracks and particle source in one `trackscope-scene.json` file, together with the camera, colours, cut, event and hidden items. You can reopen it or send it to someone, and it opens the way you saved it.

## Units and several files

Each column is read in its own unit. The unit comes from the column name (`edep_keV`), then from the title of the file. If neither names one, the "Data check" box says which unit was used. "Columns and units" lets you choose another.

Track files with the same columns can be opened together. Files of different threads are joined into one run. If two files use the same event numbers, they are kept apart as separate runs, and one click tells TrackScope that they are one run. A file with a run number column is split into runs the same way.

## When a file has missing data

TrackScope never fills in or guesses a missing value. When files open, the "Data check" box lists what is missing, how many rows it affects and what was done. "Show in 3D" takes you to each place.

| Missing | What you see |
|---|---|
| A value in a row (blank, NA, N/A, nan, null, or a negative energy such as -999) | NA in the text, cyan in 3D, and a small diamond mark. No other track colour comes near it |
| A start or end position | The known point is marked, with no line |
| Steps in the middle of a track | The gap stays open, with both ends marked |
| Event or track numbers | Steps are not joined. If the file really is one event, one click tells TrackScope so |
| Time | The step is left out of Play and shown under "All times" |
| A volume's size, shape or position | The volume is not drawn. It stays in the list, marked NA |
| A material or density | NA. Densities are looked up only for Geant4's own `G4_` materials |
| The rest of a file that was cut off | Complete CSV rows are kept and the broken one is left out. Cut-off ROOT and GDML files are refused with an explanation |

Missing steps can only be noticed if the file has a step number, a start position or the energy before each step. `TrackScopeWriter.hh` saves all three. In HepMC, a vertex without a position of its own is at the position of the vertex before it, as HepMC defines. The "Data check" box says how many there are. If event numbers repeat in a file, or it has none, events are numbered in the order they appear, and the box says so. Where a GDML file gives no position, GDML defines that as the centre of the mother volume, and Geant4 writes centred volumes this way. TrackScope follows that rule unless the volume would then overlap a neighbour.

## Saving a video

"Save video" makes an MP4 of what "Play" shows, from the current view, with the current colours, filters, cut and labels. Set those first, then choose the size, length and camera. The camera can stay still, make a slow quarter turn or a full circle, zoom in, or zoom and turn together. To aim a zoom, click a step first. "Preview" shows the move without recording. The video is made frame by frame, so it stays smooth even if playback on your computer is not. It is standard H.264, which opens in PowerPoint, QuickTime and web browsers.

## Getting tracks out of your own Geant4 program

Copy `geant4-helper/TrackScopeWriter.hh` into your project. It needs four calls, listed at the top of the file. If you already write ntuples, use "Columns and units" in the viewer to say which column is which.

To export geometry as GDML from Geant4: `G4GDMLParser p; p.Write("detector.gdml", worldPhysicalVolume);`

## Limits

- In C++ source, `#if` and `#ifdef` are followed. A macro that the opened files do not define counts as not defined, and code that asks for the Geant4 version is read as for Geant4 11.5. TrackScope says so when this decides what is built.
- The C++ reader covers ordinary detector code: arithmetic, loops, conditions, helper functions, classes, replicas, parameterised volumes, assemblies and boolean solids. Values set at run time (macro commands, environment variables, external files) are not known to it, so it lists what is missing. For such detectors, export GDML instead. A line it does not understand is left out and named, and any value that line may have changed is NA from there on. Code that places volumes but was not used is mentioned too.
- Twisted solids are drawn with flat facets. Nested parameterisations, the `.tg` text geometry format, Geant3 call lists, HepRep and ROOT TGeo files are not read. HepMC events stored inside a ROOT file are not read either. Save them as HepMC text.
- ROOT files are read up to 3 million rows.

## Building from source

    npm install
    npm test
    npm run build      # writes dist/trackscope.html

Built with three.js, three-bvh-csg, three-mesh-bvh, JSROOT, mp4-muxer and h264-mp4-encoder (all MIT licensed), and the IBM Plex Sans font (SIL Open Font License 1.1). The sample data in `samples/` was simulated with Geant4 11.5 from the code in `demo/`.
