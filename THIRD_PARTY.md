# Third-party software

Kids Cash Register itself is released under the [MIT licence](LICENSE). The files below are bundled or used by the app and keep their own licences.

| Component | Where | Licence |
|---|---|---|
| barcode-detector 3.2.6 | `web/vendor/barcode-detector/barcode-detector.js` | MIT |
| zxing-wasm 3.1.9 | same folder, compiled into the reader | MIT |
| zxing-cpp and ZXingWasm.cpp | `web/vendor/barcode-detector/zxing_reader.wasm` | Apache-2.0 |

The full licence texts are in [`web/vendor/barcode-detector/LICENSE.txt`](web/vendor/barcode-detector/LICENSE.txt). That file is copied into the hosted site with the reader.

Product names, photos and catalogue data come from Open Food Facts and related projects, Open Library, and UPCitemdb. Those sources keep their own terms. See the product data section of the [README](README.md).
