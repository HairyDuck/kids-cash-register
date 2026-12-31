# Contributing to Kids Cash Register

Thanks for wanting to help. Whether you're a parent with an idea or a developer with a fix, you're welcome here.

## Ways to help

- **Suggest an improvement.** Tell us what your children loved or struggled with in a [new issue](https://github.com/HairyDuck/kids-cash-register/issues/new/choose).
- **Report a bug.** Include your device, browser and scanner if you can.
- **Improve the docs.** Clearer setup steps and translations are very useful.
- **Improve product data.** Adding missing products to [Open Food Facts](https://world.openfoodfacts.org) helps everyone.
- **Design hardware.** Share 3D-printable cases, stands and other parts in the [hardware hub](hardware/README.md).
- **Write code.** Look for issues labelled `good first issue`, or pick an idea below.

## Ideas we'd love help with

- RFID or NFC tap-to-pay cards
- 3D-printable cases, stands and cash drawers (see [hardware](hardware/README.md))
- Receipt printer support
- Translations and more currencies
- More free product databases

## Getting set up

1. Fork the repository and clone your fork.
2. Create a branch: `git switch -c my-change`
3. Install and run:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python app.py
.venv/bin/pytest
```

To try the browser-only version:

```bash
.venv/bin/python -m deploy.build_static
.venv/bin/python -m http.server 8000 -d dist
```

On Windows, create the environment with `py -m venv .venv` and use `.venv\Scripts\` instead of `.venv/bin/`.

To try your changes in Docker, run `docker compose up --build`.

## Project layout

| Path | What's there |
|---|---|
| `app.py` | Flask routes for the self-hosted version |
| `till/` | Storage, barcodes, product lookup, settings, backups and speech |
| `static/` | The shared interface, in plain HTML, CSS and JavaScript |
| `web/local-api.js` | Browser-only backend for the hosted version |
| `web/vendor/` | Bundled barcode reader for browsers without one, such as Safari |
| `deploy/` | Static site build script, Raspberry Pi service and Linux Mint kiosk setup |
| `hardware/` | Community hardware and 3D print designs |
| `tests/` | pytest suite, which runs offline |

## Guidelines

- Open an issue before starting a large change, so we can agree on the approach.
- Keep each pull request focused on one thing.
- Support Python 3.9 and newer, and keep the interface free of a build step.
- Add tests for backend changes. Install Node.js to run the browser backend tests too.
- Settings, icons and word lists are shared automatically. Other behaviour changes need updating in both `till/` and `web/local-api.js`.
- Keep the backup format in `till/backup.py` and `web/local-api.js` in step, and keep older backups readable.
- Put anything that changes how play works behind a setting in `till/settings.py`.
- Database changes must upgrade existing databases in place.
- Check screen changes at 800×480 and on a narrow phone screen.
- Design for young children: big targets, pictures over words, and no dead ends.
- Never collect personal data or add tracking.

## Pull requests

Fill in the template and add screenshots for visual changes. A maintainer will review it and may suggest tweaks. By contributing, you agree to release your work under the [MIT licence](LICENSE).

Please follow our [code of conduct](CODE_OF_CONDUCT.md), and report security problems [privately](SECURITY.md).
