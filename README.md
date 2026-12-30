# Pip Stop

A pretend shop till for children, built for a Raspberry Pi with a touchscreen and a USB barcode scanner. It also runs in any modern browser.

Scan a real product and the till finds its name and photo online, says the name out loud and adds it to the basket with a pretend price. Children then pay with on-screen cash or a printed shop card.

## What you need

You don't need much, and second-hand kit is fine.

- **A touchscreen computer.** An old touchscreen laptop, Windows tablet or all-in-one PC will do, or a Raspberry Pi with a touchscreen. It needs to run Python and a modern browser such as Chrome, Edge or Firefox.
- **A cheap USB barcode scanner.** Any basic one from eBay or Amazon should work, as long as it acts like a keyboard. Most do.
- **Speakers (optional).** Built-in or plug-in speakers let the till talk and beep.
- **A printer (optional).** For printing play cards on paper or card.
- **An RFID reader and tags (optional, planned).** Tap-to-pay cards are on the wish list. RFID isn't supported yet, so hold off buying one for now.
- **Internet access** the first time you scan each product.

## Features

- Real product names and photos from free barcode databases, with no API keys needed
- A colourful, picture-led screen designed for an 800×480 touchscreen, which also works on phones and tablets
- Built-in icons for products without a photo
- Spoken item names and prompts
- Printable shop cards
- Every product is cached, so items scanned before keep working offline

## Options for parents

Hold the shop name in the top-left corner to open **Shopkeeper**. There you can manage cards, edit or hide items, and change settings.

The defaults suit toddlers. **Little ones** and **Big kids** switch between two presets, and each option can be changed on its own.

| Option | What it does |
|---|---|
| Cards can run out of money | Declines a card when its balance is too low |
| Cash must cover the total | Requires enough cash before the sale completes |
| Whole-number prices | Rounds prices to whole pounds, dollars or euros and shows a few big coins |
| Picture mode | Shows the basket and receipt as big pictures |
| Talking till | Says item names, prompts and thank you |
| Mystery items | Adds unknown barcodes to the basket as a surprise item |
| Close thank-you screen by itself | Returns to the shop after a few seconds, or on the next scan |
| Ignore quick repeat scans | Ignores the same barcode scanned again within 2.5 seconds |
| Hold to remove items | Requires a press and hold to remove items or clear the basket |
| Hide alcohol and tobacco | Blocks items that look unsuitable |

You can also set your own shop name and choose £, $ or €.

The alcohol and tobacco filter is a best guess based on product names and categories. It will miss some items and may block harmless ones. You can show or hide any item under **Shopkeeper → Items**.

## Quick start

You need Python 3.9 or newer.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python app.py
```

On Windows, use `py -m venv .venv` and replace `.venv/bin/` with `.venv\Scripts\`.

Open http://127.0.0.1:8080 and scan a barcode, for example `5000157024671`. On a phone on the same Wi-Fi, use the address printed at startup and type barcodes into the box.

## Raspberry Pi setup

```bash
sudo apt update
sudo apt install -y python3-venv espeak-ng
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

To start the till at boot, edit the user and paths in `deploy/pip-stop.service`, then:

```bash
sudo cp deploy/pip-stop.service /etc/systemd/system/
sudo systemctl enable --now pip-stop
```

Open it full screen with:

```bash
chromium --kiosk --autoplay-policy=no-user-gesture-required --app=http://127.0.0.1:8080
```

`espeak-ng` provides speech when the browser has no voices of its own.

### Barcode scanner

Use any USB scanner that acts as a keyboard and sends Enter after each code. If your scanner leaves off the final check digit, the till works it out and adds it back.

### Shop cards

Two starter cards, Sam and Alex, are included. Print them from **Shopkeeper → Cards**. Scanning a card while the basket has items pays straight away.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `KIDS_TILL_HOST` | `0.0.0.0` | Address to listen on. Use `127.0.0.1` to allow only this device |
| `KIDS_TILL_PORT` | `8080` | Port to listen on |
| `KIDS_TILL_DATA` | `./data` | Folder for the database and cached photos |

## Security and privacy

Pip Stop has no login. Anyone who can reach it on your network can change its settings, so keep it on a trusted home network and never expose it to the internet.

Cards, sales, settings and failed scans stay in the local `data` folder. The first time a barcode is scanned, that barcode is sent to the product databases below.

## Product data

- [Open Food Facts](https://world.openfoodfacts.org), Open Beauty Facts, Open Products Facts and Open Pet Food Facts. Data is available under the Open Database License and images under CC BY-SA.
- [Open Library](https://openlibrary.org) for books.
- [UPCitemdb](https://www.upcitemdb.com) for general retail. Its free tier has daily and per-minute limits.

Barcodes that cannot be found are listed under **Shopkeeper → Items** and at `/api/failed-scans`. All prices are made up.

## Development

```bash
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

The code is released under the [MIT licence](LICENSE). Product data and images belong to their respective sources.
