# `data/` — local data assets

## `vayu.db`

The SQLite observation store, created automatically on first run. It is
git-ignored because it is a derived artefact; the ETL can rebuild it from the
upstream feed at any time.

## `cpcb-stations.csv` — optional CPCB station registry

The public CPCB feed on `data.gov.in` publishes station **averages** but no
coordinates. A station can only be placed on the map when its coordinates are
known, so this file is the bridge between the official feed and geography.

The file is intentionally shipped **empty**. VAYU never guesses or geocodes a
station position: if the registry is empty, the CPCB connector is skipped and
the application uses the live CAMS model feed instead.

To enable official station data:

1. Set `CPCB_API_KEY` in `.env`.
2. Add one row per station, using the station name **exactly** as it appears in
   the upstream feed:

```csv
station,city,state,lat,lon,station_code
"Anand Vihar, Delhi - DPCC",Delhi,Delhi,28.6469,77.3160,DL001
```

3. Run `npm run etl -- --source=cpcb`.

Coordinates should come from the operator's own station registry (CPCB CAAQMS
documentation, state pollution control board records, or a survey). Do not copy
approximate city-centre coordinates and present them as station positions —
that would attach a real measurement to the wrong place.
