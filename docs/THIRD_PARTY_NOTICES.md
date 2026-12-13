# Third-party notices

Music Library is MIT licensed. It uses open-source components under their own licenses; their license files ship with
the app inside its `node_modules` folder. Most are MIT, ISC, BSD or BlueOak licensed.

## TagLib (LGPL-2.1-or-later), via taglib-wasm

The tag editor uses [taglib-wasm](https://github.com/CharlesWiltgen/TagLib-Wasm), whose JavaScript code is MIT licensed.
It contains [TagLib](https://taglib.org/) by Scott Wheeler and the TagLib contributors, compiled to WebAssembly. TagLib
is licensed under the GNU Lesser General Public License, version 2.1 or later (it is also available under the Mozilla
Public License 1.1).

The LGPL lets you replace TagLib with your own build:

- The compiled TagLib files are separate files, not bundled into the app's code:
  - installed app: `resources/app.asar.unpacked/node_modules/taglib-wasm/dist/taglib-wasi.wasm` (and `taglib-web.wasm`)
    inside the app's folder (on macOS: inside `Music Library.app/Contents/`);
  - from source: `node_modules/taglib-wasm/dist/`.
- To use a modified TagLib, rebuild these files from the taglib-wasm sources (its `NOTICE` file explains how) and put
  them in place of the originals. The app loads whatever file is there.
- The license text is next to them: `node_modules/taglib-wasm/legal/COPYING.LGPL`, with the `LICENSE` and `NOTICE`
  files of taglib-wasm.

Source code: TagLib <https://github.com/taglib/taglib>, taglib-wasm <https://github.com/CharlesWiltgen/TagLib-Wasm>.
The app uses them unmodified.
