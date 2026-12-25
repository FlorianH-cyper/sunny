# sunny

A sunlight tracker for Berlin.

This prototype shows where geometric building shadows fall on a 2D/3D map for a selected date and time.

## Getting started

```bash
nvm use 26
npm install
npm test
npm run dev
```

The map covers all 97 official Berlin districts. It starts at the highlighted AOK building on Rosenthaler Straße; pan and zoom to explore anywhere in Berlin. You can zoom out to level 9 while retaining the tilted 3D camera and sun indicator. Detailed building extrusions and shadows load only from zoom 15.5, so city-wide views do not require large WFS requests or shadow geometries. District boundaries are bundled as GeoJSON; building footprints and height sections are fetched live from Berlin WFS services. The previous AOK-area sample remains as a regression test for shadow calculations.

Map actions provide a Berlin overview and a building view of the current map area. Building view uses zoom 15.5, the furthest zoom at which building details load. Clicking a café or restaurant focuses it; use “Back” to return to the previous camera position. All views remain freely pannable and zoomable.

Click the map to place the weather pin. Open-Meteo provides hourly cloud cover, precipitation, and direct radiation for this location, from yesterday through the next seven days. The map tint strengthens with cloud cover and turns bluer in rain; dark areas remain geometric building shadows. Weather data is a regional forecast, not a guarantee of actual sunshine at the selected location. The pin coordinates are sent to Open-Meteo when requesting the forecast.

Cafés (2,611 entries) and restaurants (4,760 entries) come from OpenStreetMap Overpass snapshots dated 2026-12-20. Use the header filter to choose a category; cafés are selected by default. The confirmed outdoor-seating filter applies to both categories. When disabled, entries with missing seating information are included; `outdoor_seating=no` is always excluded. OSM data is available under the ODbL. OpenStreetMap attribution and the map legend are available from the information button.

The bottom control card contains only the date and time controls, plus “Now” and “Noon”. The legend, venue count, weather at the map pin, and model notes are grouped in the information panel.

Café and restaurant markers have three states: probably sunny (yellow), unknown (gray), and not sunny/shade (black). If an OSM point falls inside a building, the app checks up to 16 nearby outdoor points, 5 to 20 m away; it assigns sunny or shaded only when at least 70% of the sampled points agree. This nearby-area estimate does not confirm the location of a sidewalk seat or terrace. At low zoom levels, clusters show the most common status; clusters without a clear majority remain gray. Building shadows are calculated only from zoom 15.5 for the visible area; at lower zoom, a sunny weather status may therefore remain unknown. Clicking a venue shows regional weather at the current map pin and indicates whether nearby outdoor points were used for the estimate. OSM does not include terrace coordinates; trees, awnings, and local weather variations are not modeled. The forecast comes from the current map pin and is only a regional approximation.

## Data coverage

- District boundaries: [ALKIS Berlin districts](https://gdi.berlin.de/services/wfs/alkis_ortsteile), layer `alkis_ortsteile:ortsteile`
- Building footprints: [ALKIS buildings](https://gdi.berlin.de/services/wfs/alkis_gebaeude), layer `alkis_gebaeude:gebaeude`
- Height sections: [Environmental Atlas building heights](https://gdi.berlin.de/services/wfs/ua_gebaeudehoehen), layer `ua_gebaeudehoehen:gebaeudehoehen`
- WFS data is requested only for the visible map area, expanded by a dynamic shadow buffer (at least 250 m, at most 2,000 m). This avoids loading tens of thousands of buildings in the browser at once.
- Data loads from map zoom 15.5. Areas with more than 5,000 results require further zooming to keep calculations responsive.
- At very low sun angles, shadows can extend beyond the capped data buffer; buildings outside that buffer may be missing.
- Official height attributes represent roof heights from laser scans and terrain heights derived from the DGM10 terrain model. The data is published under the [Data Licence Germany – Zero 2.0](https://www.govdata.de/dl-de/zero-2-0).

## Implementation notes

- Visible building data is cached in up to 64 spatial 500 m tiles; revisiting a tile does not start new WFS requests.
- Between sun altitudes of 0 and about 7 degrees, the shadow buffer grows based on an assumed maximum building height of 30 m. It is capped at 2,000 m and stays small at night, when building shadows are not calculated.
- Shadow geometries are calculated in a Web Worker. Viewport and time changes are batched to avoid unnecessary WFS requests. The map status distinguishes loading building data from calculating shadows; below the minimum zoom it prompts you to zoom in instead.
- `npm test` includes performance budgets for the Berlin shadow test data (1.5 s) and 20,000 day/night theme calculations (500 ms). The budgets are intentionally generous to catch regressions without penalizing normal device-to-device runtime differences.

## How it works

For each building, the sun position is calculated with SunCalc and shadow length is derived from building height and sun altitude:

```text
Shadow length = building height / tan(sun altitude)
Shadow direction = sun azimuth + 180 degrees
```

Each height section is shifted in the direction of the sun by its measured height. The projected areas are unioned and rendered together as a shadow. This is more accurate than using a single height per building, but remains a simplified 2D prism model: roof slopes and height variations within a section are not modeled.

Shadows use a uniform dark appearance so overlapping areas do not become darker. MapLibre sky, building and shadow colors, extrusion lighting, and the night overlay transition smoothly between night, twilight, and day as the sun altitude changes. A moving sun marker in the header shows the approximate path through the day.

## Limitations

The map shows geometric shadows and a separate hourly weather forecast:

- Weather data is a regional forecast, not a guarantee of actual sunshine at the selected location.
- For café points inside buildings, the status is based on nearby outdoor points, not on a known terrace or sidewalk location; trees, awnings, and local weather variations are not modeled.
- Tree canopies and balconies are not included.
- Terrain elevation is not modeled precisely.
- The app does not estimate perceived temperature or comfort.

The 3D view adds building volumes and a tilted perspective to the shadow map; it can be switched off for a flat map view.
