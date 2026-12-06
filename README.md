# <img src="icon.svg" width="36" alt="" align="top"> Rackette

Plan a 10-inch homelab rack in 3D, right in your browser. Stack your gear, place devices beside the rack, and run power, network and USB cables to see total power draw, how cables are routed and what to buy.

- **Stack units** by U: screens, switches, patch panels, I/O panels, DAS/NAS, compute, power, shelves, covers, UPS, custom.
- **Drives lay themselves out.** Pick 3.5″ or 2.5″, flat or upright, then fill the space or pick a grid (2 across × 1 high, 2 × 2…). Rackette shows what fits in the height you gave it and how many U a bigger grid needs.
- **Front and rear I/O.** Type `usbc, 2x usba, hdmi` for the front panel or `iec, rj45, dc` for the back. Ports are drawn on the panel, and the rack summary totals what the rear needs.
- **Behind the panel.** Shelves, screens, fan panels and most other units can hold several items in the same U: mini PCs, a Raspberry Pi behind the screen, power bricks behind a row of fans, a router, a hub. Each has its own size, photo, link and 3D model, and can be moved to another unit with its cables.
- **Real parts.** Paste a product link (the name is filled in from it), paste or drop a photo, and show the photo on the front panel. Drop an **STL or 3MF** of a printed panel or shelf and it renders in that slot. It's oriented automatically; you can rotate, nudge or scale it, and choose whether it replaces the drawn unit. Bambu Studio and PrusaSlicer 3MFs (production extension) work, colours included.
- **Cables and power.** Connect devices with power, Ethernet (with PoE), USB and HDMI cables, port to port. Cables are drawn in 3D along the rack (power up one side, data up the other) and light up end to end when you select a device. Mark a device as having a power brick or USB charger; on a rack PDU the bricks sit in a tray behind it, or in another unit you pick (such as behind a fan panel), and PDU outlets can face front or rear. The summary shows the power tree from the wall with the draw at every branch, outlet and wattage budgets (UPS, PDU, PoE), the network tree, and the cables to buy with estimated lengths.
- **Off the rack.** Wall outlets, a UPS on the floor, a modem in another room, USB radios on extension cables, cameras outside: place them beside, on top of, behind or away from the rack and cable them like anything else.
- **See-through view:** glass sides, X-ray, front / 3/4 / side / top / rear cameras, labels, PNG snapshot.
- Parts list with prices and watts, undo/redo, several saved racks, share links, export/import files (photos and models included).

Everything stays in your browser (IndexedDB). There is no backend and no tracking.

## Run it

It's a static site with no build step. Serve the folder:

```sh
python3 -m http.server 8080      # then open http://localhost:8080
```

or with Docker:

```sh
docker build -t rackette . && docker run -p 8080:8080 --read-only --tmpfs /tmp rackette
```

## Code

- `js/model.js`: units, types, drive and shelf layout, ports, totals
- `js/faces.js`: canvas-drawn faceplates, rear panels, drives
- `js/wiring.js`: cables, off-rack devices, power and network trees, cable routing
- `js/scene.js`: the three.js rack
- `js/models.js`: STL / 3MF loading and auto-orientation
- `js/app.js`: the UI
- `vendor/three`: three.js r187 (MIT), STLLoader and fflate

The logo is a piece of racchette, the little racket-shaped pasta.

## License

MIT
