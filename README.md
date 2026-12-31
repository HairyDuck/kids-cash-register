<div align="center">

<img src="docs/images/banner.svg" alt="Kids Cash Register: scan real barcodes, play shops, pay with pretend money" width="100%">

# Kids Cash Register

**A free, open-source pretend play cash register for kids that scans real barcodes.**

[![Licence: MIT](https://img.shields.io/badge/licence-MIT-0f7c78)](LICENSE)
[![Tests](https://github.com/HairyDuck/kids-cash-register/actions/workflows/tests.yml/badge.svg)](https://github.com/HairyDuck/kids-cash-register/actions/workflows/tests.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-d9483b)](CONTRIBUTING.md)
[![Built for Raspberry Pi](https://img.shields.io/badge/built%20for-Raspberry%20Pi-6b4ea0?logo=raspberrypi&logoColor=white)](#raspberry-pi)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ed?logo=docker&logoColor=white)](#docker)

### [▶ Play now in your browser](https://hairyduck.github.io/kids-cash-register/)

[Features](#features) · [The story](#the-story) · [What you need](#what-you-need) · [Get started](#get-started) · [Settings](#settings-for-grown-ups) · [3D printing](#3d-printed-parts) · [Contribute](#help-make-it-better)

<img src="docs/images/basket.png" alt="The main screen showing a scanned apple and a basket of groceries" width="800">

</div>

Turn an old touchscreen and a cheap barcode scanner into a toy till. Children scan real groceries, see each product's photo, hear its name and pay with play money. It was made for toddlers and grows with them through simple settings.

## Features

- 🛒 **Real products.** Names and photos come from free barcode databases, with no API keys.
- 🍌 **Quick buttons.** Tap pictures to add loose fruit, veg and bakery items with no barcode.
- 🔊 **Talking till.** Item names, prompts and a cheerful "Thank you!"
- 🧸 **Made for little hands.** Big buttons, pictures instead of lots of words, and no dead ends.
- 💳 **Cash or card.** Count out coins or scan a printed shop card.
- 🎁 **Mystery items.** Unknown barcodes become a surprise, so play keeps going.
- ⚙️ **Grows with your child.** One tap switches between *Little ones* and *Big kids*.
- ✏️ **Your shop.** Rename items, set prices, pick icons and hide anything unsuitable.
- 🔒 **Private.** No accounts, adverts or tracking.

<table>
  <tr>
    <td width="50%"><img src="docs/images/pay.png" alt="Choosing card or cash"><br><sub>Choose how to pay</sub></td>
    <td width="50%"><img src="docs/images/cash.png" alt="Paying with big coins and notes"><br><sub>Count out coins and notes</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/thank-you.png" alt="Thank you screen with confetti"><br><sub>Celebrate every sale</sub></td>
    <td><img src="docs/images/edit-item.png" alt="Editing an item and choosing an icon"><br><sub>Edit items and pick icons</sub></td>
  </tr>
</table>

## The story

My toddler got a wooden toy till for Christmas. Its barcode reader only beeped, and she absolutely loved it. I was off over the holidays and, as a software engineer, figured we could do better, especially with a bit of vibe coding.

So I bought a £9 Symbol barcode scanner on eBay and started building Kids Cash Register on my touchscreen laptop. Next up: moving it to a Raspberry Pi 5 and touchscreen, then RFID tap-to-pay cards and a 3D-printed case.

[Read the full story →](docs/STORY.md)

## What you need

You don't need much, and second-hand kit is fine.

| | Item | Notes |
|---|---|---|
| 💻 | **A touchscreen computer** | An old all-in-one PC with a touchscreen, an old touchscreen laptop or tablet, or a Raspberry Pi with a touchscreen |
| 🔎 | **A cheap USB barcode scanner** | Any basic one from eBay or Amazon that acts like a keyboard. Most do |
| 🔈 | Speakers *(optional)* | For speech and beeps |
| 🖨️ | A printer *(optional)* | For printing play cards |
| 📶 | An RFID reader and tags *(planned)* | Tap-to-pay isn't supported yet, so hold off buying one |
| 🌐 | Internet access | Needed the first time you scan each product |

No scanner? You can tap **Pick items**, type barcodes in, or use the camera in the browser version on an iPhone, iPad or Android device.

## Get started

| | [In your browser](#in-your-browser) | [Docker](#docker) or [Python](#python) |
|---|---|---|
| Setup | None | A few minutes |
| Food, toiletries and books | ✅ | ✅ |
| Toys and general products | Limited | ✅ More coverage |
| Saved data | In that browser | On your computer, shared across devices |
| Offline speech on Linux | ❌ | ✅ |

### In your browser

Open **[hairyduck.github.io/kids-cash-register](https://hairyduck.github.io/kids-cash-register/)** and choose **Let's play** or **Let's play full screen**. Settings, cards and items are saved in your browser's local storage, so [keep a backup](#backups).

### Docker

```bash
docker run -d --name kids-cash-register --restart unless-stopped -p 8080:8080 -v till-data:/data ghcr.io/hairyduck/kids-cash-register:latest
```

Then open http://localhost:8080. Your data is kept in the `till-data` volume. The image is built for Intel and AMD PCs, and for 64-bit ARM computers such as Apple silicon Macs and newer Raspberry Pis.

To update, remove the container and run the command again. Your data stays in the volume.

```bash
docker rm -f kids-cash-register
docker pull ghcr.io/hairyduck/kids-cash-register:latest
```

<details>
<summary>Use Docker Compose or build it yourself</summary>

```bash
git clone https://github.com/HairyDuck/kids-cash-register.git
cd kids-cash-register
docker compose up -d
```

Add `--build` to build the image from your own copy of the code.

</details>

### Python

You need Python 3.9 or newer.

```bash
git clone https://github.com/HairyDuck/kids-cash-register.git
cd kids-cash-register
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python app.py
```

Open http://127.0.0.1:8080. On Windows, use `py -m venv .venv` and replace `.venv/bin/` with `.venv\Scripts\`.

### Linux Mint

On a computer that only runs the till, clone the repository and run:

```bash
bash deploy/linux-mint-kiosk.sh
```

That installs the till, starts it at boot, logs in automatically and opens it full screen. It also turns off sleep, screen blanking and desktop animations. Undo with `bash deploy/linux-mint-kiosk.sh --undo`. To return to the desktop without a keyboard, press and hold the shop name, open **Settings**, and tap **Close to desktop** (or press Alt+F4).

### Raspberry Pi

<details>
<summary>Show setup steps</summary>

> [!NOTE]
> These steps haven't been tried on a real Raspberry Pi yet. If you get it running, please [let us know](https://github.com/HairyDuck/kids-cash-register/issues) how it went.

Follow the Python steps above, and install offline speech:

```bash
sudo apt install -y python3-venv espeak-ng
```

To start the till at boot, edit the user and paths in `deploy/kids-cash-register.service`, then run:

```bash
sudo cp deploy/kids-cash-register.service /etc/systemd/system/
sudo systemctl enable --now kids-cash-register
```

Open it full screen:

```bash
chromium --kiosk --autoplay-policy=no-user-gesture-required --app=http://127.0.0.1:8080
```

</details>

### Barcode scanner

Use any USB scanner that types like a keyboard and sends Enter after each code. If yours leaves off the final check digit, the till adds it back.

## Settings for grown-ups

**Press and hold the shop name** in the top-left corner to open **Shopkeeper**.

<img src="docs/images/settings.png" alt="Shopkeeper settings with Little ones and Big kids presets" width="640">

<details>
<summary>See all settings</summary>

| Setting | What it does |
|---|---|
| Cards can run out of money | Declines a card when its balance is too low |
| Cash must cover the total | Requires enough cash before the sale completes |
| Whole-number prices | Rounds prices and shows a few big coins |
| Picture mode | Shows the basket and receipt as big pictures |
| Talking till | Says item names, prompts and thank you |
| Quick buttons | Shows the **Pick items** button for items without barcodes |
| Mystery items | Adds unknown barcodes to the basket as a surprise item |
| Close thank-you screen by itself | Returns to the shop after a few seconds, or on the next scan |
| Ignore quick repeat scans | Ignores the same barcode scanned again within 2.5 seconds |
| Hold to remove items | Requires a press and hold to remove items or clear the basket |
| Hide alcohol and tobacco | Blocks items that look unsuitable |
| Shop name and currency | Name your shop and choose £, $ or € |

</details>

> [!NOTE]
> The alcohol and tobacco filter is a best guess. It can miss items or block harmless ones, so check your items and hide or show them under **Shopkeeper → Items**.

### Quick buttons

**Pick items** opens a grid of fruit, veg and bakery items. To add your own, go to **Shopkeeper → Items → Add item** and choose **No barcode? Add a quick button**. You can also open any item and tap **Quick button** to add or remove it.

### Backups

At the bottom of **Shopkeeper → Settings**, **Save backup** downloads your settings, cards, items and uploaded photos as one file. **Restore** loads it again and replaces what is there. The same file works in the browser and self-hosted versions, so you can use it to move between them.

### Shop cards

Two starter cards are included, and you can add your own. Print them from **Shopkeeper → Cards**. Scanning a card while the basket has items pays straight away.

<img src="docs/images/cards.png" alt="Two printable shop cards with barcodes" width="560">

### On a phone

<img src="docs/images/mobile.png" alt="Kids Cash Register on a phone" width="280">

## 3D-printed parts

Want to build a complete till? The [hardware hub](hardware/README.md) is where the community can share 3D-printable cases, scanner stands, cash drawers and card readers.

I'm much better at code than 3D modelling, so **if you enjoy CAD, please get involved.** Add your files to the repo or link to your design on Printables, MakerWorld or Thingiverse.

## Help make it better

**Ideas and improvements are very welcome!** If your family enjoys this, we'd love to hear what would make it better.

- 💡 [Suggest an improvement](https://github.com/HairyDuck/kids-cash-register/issues/new?template=feature_request.yml)
- 🐞 [Report a bug](https://github.com/HairyDuck/kids-cash-register/issues/new?template=bug_report.yml)
- 🧩 [Share a 3D print or hardware design](https://github.com/HairyDuck/kids-cash-register/issues/new?template=hardware_design.yml)
- 🛠️ [Read the contributing guide](CONTRIBUTING.md) for setup steps and ideas to work on

You don't need to code to help. A ⭐ also helps other parents find the project.

## More details

<details>
<summary>Configuration</summary>

| Variable | Default | Purpose |
|---|---|---|
| `KIDS_TILL_HOST` | `0.0.0.0` | Address to listen on. Use `127.0.0.1` to allow only this device |
| `KIDS_TILL_PORT` | `8080` | Port to listen on |
| `KIDS_TILL_DATA` | `./data` | Folder for the database and cached photos |

</details>

<details>
<summary>Hosting your own website</summary>

```bash
python3 -m deploy.build_static
```

Upload the `dist` folder to any static host. For GitHub Pages, set **Settings → Pages → Source** to **GitHub Actions**, then run the **Publish website** workflow.

</details>

<details>
<summary>Security and privacy</summary>

The self-hosted server has no login. Anyone on your network who can reach it can change its settings, so keep it on a trusted home network and never expose it to the internet. See [SECURITY.md](SECURITY.md).

Cards, settings and items stay on your device. Backup files contain the names on your cards and any photos you uploaded, so share them carefully. The first time a barcode is scanned, it is sent to the product databases below, and the browser version loads product photos from them.

</details>

<details>
<summary>Product data</summary>

- [Open Food Facts](https://world.openfoodfacts.org), Open Beauty Facts, Open Products Facts and Open Pet Food Facts. Data is available under the Open Database License and images under CC BY-SA.
- [Open Library](https://openlibrary.org) for books.
- [UPCitemdb](https://www.upcitemdb.com) for general retail, in the self-hosted version only. Its free tier has usage limits.

Barcodes that can't be found are listed under **Shopkeeper → Items**. All prices are made up.

</details>

## Licence

The code is released under the [MIT licence](LICENSE). Product data and images belong to their respective sources. Third-party code is listed in [THIRD_PARTY.md](THIRD_PARTY.md). The bundled barcode reader in `web/vendor/` keeps its [own licences](web/vendor/barcode-detector/LICENSE.txt).
