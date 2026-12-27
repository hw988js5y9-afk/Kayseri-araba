# Kayseri Drive

A free 3D driving game for iPhone Safari, built on real OpenStreetMap streets and buildings of Kayseri.

## Put it online with only an iPhone (free)

1. In the Files app, tap the zip once to unpack it. You get a folder of 22 files.
2. In Safari open github.com, create a free account and sign in.
3. Tap **+**, then **New repository**. Name it `kayseri-drive`, choose **Public**, tap **Create repository**.
4. On the new page tap **uploading an existing file**, then **choose your files**, then **Choose Files**. Open the unpacked folder, tap **Select All**, then **Open**. (If the page looks different, use the aA menu and **Request Desktop Website**.)
5. Wait until all 22 names are listed, then tap **Commit changes**.
6. Open **Settings**, then **Pages**. Under *Branch* choose **main** and **/ (root)**, then **Save**.
7. After a minute or two the game is at `https://YOUR-NAME.github.io/kayseri-drive/`.
8. Open that address in Safari, tap **Share**, then **Add to Home Screen**.

All files must sit in the top level of the repository, not in a subfolder.

## Updating from an earlier version

Open your `kayseri-drive` repository, tap **Add file**, then **Upload files**, select all 22 files from the new folder and tap **Commit changes**. Files with the same name are replaced. Wait a minute or two, then open the game once while online.

## What is real and what is not

- Real: street layout, building footprints and most heights in the centre, landmark positions, mapped stops, pharmacies, banks and parks.
- Modelled by hand from published photographs, approximate: Kayseri Castle, clock tower, Hunat Hatun complex, Bürüngüz Camii, Forum Kayseri, Kayseri Park.
- Typical, not exact: the facades of all other buildings, and their shop names. No free facade dataset for Kayseri was found.
- The ground is flat. Kayseri Park, Talas and outer Kocasinan load from the live map and need internet the first time.

## Files

| File | What it does |
|---|---|
| index.html | Page, HUD, menus |
| main.js | Start-up, controls, cameras, settings |
| world.js | Streets, buildings, landmarks, live map tiles |
| landmarks.js | Castle, mosques, clock tower, malls |
| geo.js | Building-shape tools |
| post.js | Soft shadows, ambient occlusion, volumetric haze, motion blur, bloom, ACES, exhaust flames |
| textures.js | Facade, stone, asphalt and paving textures, drawn by code |
| car.js | Driving physics, gearbox, suspension, crashes |
| traffic.js | Traffic, signals, pedestrians, trees, lamps |
| sky.js | Sun, weather, Erciyes |
| audio.js | Engine and other sounds |
| roads.json, buildings.json, pois.json, ndvi.png | City-centre map data |
| car.glb | Car model |
| vendor.js | three.js and tile readers |
| sw.js, manifest.webmanifest, icon-*.png | Home Screen app and offline play |

## Credits and licences

- Streets and buildings: © OpenStreetMap contributors, ODbL. `roads.json`, `buildings.json` and `pois.json` are derived databases under the ODbL.
- City-centre extract, canopy raster and satellite clips: A. Kesikoğlu, Shade-aware pedestrian routing (Kayseri), github.com/a-kesikoglu/Shade-aware-pedestrian-routing
- Building heights: OpenStreetMap and 3D-GloBFP (Che et al. 2024, CC BY 4.0). Canopy heights: Meta and WRI (CC BY 4.0). Greenery: contains modified Copernicus Sentinel data.
- Live map: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap.
- Car: "Car Concept", © 2024 Darmstadt Graphics Group GmbH, model by Eric Chadwick, CC BY 4.0. Changes: wipers and brake pads simplified, merged, logos removed.
- three.js, pbf, @mapbox/vector-tile: MIT / BSD licences.
