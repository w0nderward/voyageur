# Apple Health

Web apps (including PWAs) on iPhone **cannot read Apple Health**. Apple only lets native apps use
HealthKit. Voyageur therefore offers two ways in, and you can use both:

| | Export file (in the PWA) | iOS Shortcut (automatic) |
|---|---|---|
| What | Health app → *Export All Health Data* → upload in Voyageur | A Shortcut posts recent data to Voyageur |
| History | Everything, years back | Last few days each run |
| Effort | Manual, a minute or two | Set up once, runs daily |
| Data | Workouts, steps, sleep, resting HR, HRV, weight, VO₂ max | What you add to the Shortcut |

Re-importing is always safe. Records are matched, never stacked.

## Install the PWA

Open your Voyageur URL in Safari → Share → **Add to Home Screen**.

## Export file

1. Health app → tap your picture (top right) → **Export All Health Data** → **Export**.
2. **Save to Files**.
3. In Voyageur: **Sync → Apple Health → Choose file** → pick `export.zip` → **Import**.
   If it says the ZIP looks incomplete, save the export again, or tap the ZIP in the Files app to
   unzip it and choose `export.xml` from the `apple_health_export` folder.

The file is unzipped and read **on your phone** (in a background worker). Only per-day numbers and
workout summaries are uploaded, not the raw file, heart-rate samples or GPS routes.
Large exports (1-3 GB) take a few minutes; set *Only import from* to speed up later imports.

How duplicates are avoided:

- **Steps:** iPhone and Apple Watch both count steps. For each day Voyageur takes the larger
  device's total instead of adding them.
- **Sleep:** overlapping sleep stages are merged per source; the source with the most sleep wins.
- **Workouts:** the same workout from Watch, iPhone or Garmin Connect (which writes into Apple
  Health) is recognised by time overlap and kept once.
- **Garmin + Apple:** see the main README.

## Automatic sync with a Shortcut

### Install the ready-made Shortcut

Voyageur ships with a ready-made Shortcut, and Connections (under More) links to it (**Add the Shortcut**).
Open Connections (under More) on your iPhone and follow the numbered steps there:

1. Tap **Add the Shortcut**, then **Add Shortcut**.
2. Open the Shortcut for editing and go to the last action, **Get contents of URL**. Tap
   **Ask Each Time** in the URL box, clear it, and paste your server address (**Copy server address**).
3. In the same action, tap **Ask Each Time** after `Bearer`, clear it, and paste your token
   (**Create token and copy**). Keep the space after `Bearer`.
4. In the steps section set the **Source** filter to your Apple Watch or iPhone (not both).
5. Run it once and allow Health access, then make the daily automation (below).

Connections (under More) also links two more Shortcuts, one for blood pressure readings and one for calories and macros, set up the same way.

Your copy holds your token, so do not share it. iPhones only import Shortcuts that Apple has signed, and
a self-hosted server cannot sign them, which is why the Shortcut is an iCloud link and not a file.
Admins who want their own version can paste its iCloud link under **Use a different Shortcut link**.

### Build it by hand

Connections (under More) has the same recipe as a numbered guide with Copy buttons (**Connections → Apple Health → Setup guide → Build the Shortcut yourself**).

1. In Voyageur: **Sync → Automatic Apple Health sync → Create token**. Copy the token.
2. In the Shortcuts app create a new shortcut:
   1. **Find Health Samples** where *Type* is *Steps*, *Start Date* is *in the last 3 days*,
      *Group by* *Day*. Add a filter *Source* is *your Apple Watch* (or your iPhone), not both:
      the iPhone and the Watch each record the same steps, and adding both doubles the day.
      After the first run, compare one day with the number in the Health app. If Voyageur shows
      about double, the Source filter is missing. A day sent again is overwritten, so it fixes itself.
   2. **Repeat with Each** item:
      - **Format Date**: *Start Date* of Repeat Item, Date Format *Custom*, `yyyy-MM-dd`.
      - **Dictionary** with `type` = `steps`, `date` = *Formatted Date*,
        `value` = *Repeat Item* (as a number).
      - **Add to Variable** `metrics`.
   3. Repeat steps 1-2 for other types if you like: *Resting Heart Rate* → `resting_hr`,
      *Heart Rate Variability* → `hrv`, *Weight* → `weight_kg` (or `weight_lb`).
      For sleep, add the hours as `sleep_hours`.
   4. **Get Contents of URL**: `https://voyageur.example.com/api/ingest/apple`,
      Method **POST**, Header `Authorization` = `Bearer vy_…your token…`,
      Request Body **JSON** with one field `metrics` = the `metrics` variable.
3. **Automation** tab → *Time of Day* (e.g. 07:00, daily) → run the shortcut → turn off *Ask Before Running*.

**"Health access to Steps is off"?** The Shortcut has not been allowed to read that Health category yet.
Use the action **Find Health Samples** (not *Log Health Sample*, which writes to Health). Then open the
Health app → your picture (top right) → **Privacy → Apps → Shortcuts** (on some versions:
Settings → Health → Data Access & Devices → Shortcuts) and turn on **Steps**, plus any other types you
add (Resting Heart Rate, Heart Rate Variability, Sleep, Weight). If Shortcuts is not listed, run the action
once and tap **Always Allow** when asked, then check again.

Accepted body (all parts optional):

```json
{
  "metrics": [{ "type": "steps", "date": "2026-12-01", "value": 9231 }],
  "daily":   [{ "date": "2026-12-01", "steps": 9231, "resting_hr": 51, "hrv_sdnn": 44, "sleep_s": 25200, "weight_kg": 74.8 }],
  "bp":      [{ "date": "2026-12-01", "time": "07:30", "systolic": 118, "diastolic": 76, "pulse": 58 }],
  "workouts": [{ "type": "Running", "start": "2026-12-01T17:00:00-06:00", "end": "2026-12-01T17:31:00-06:00",
                 "distance_m": 5012, "kcal": 330, "avg_hr": 150 }]
}
```

Metric types: `steps`, `resting_hr`, `hrv` (SDNN, ms), `sleep_s` / `sleep_minutes` / `sleep_hours`,
`weight_kg` / `weight_lb`, `vo2max`. Dates may be `YYYY-MM-DD` or a full timestamp; the calendar day
as written is used. A day sent twice is overwritten, not added. A metric may carry `unit` (`lb` or `kg` for
weight, `kJ` for active energy). Workout times need a UTC offset, as above; times without one are only read
when the body (or the workout) has `tz`, a time zone like `America/Chicago` or an offset like `-06:00`, and
are otherwise counted under `rejected`, with the reason in `why`. Blood pressure readings (`bp`) are kept as
separate readings; sending the same date, time and numbers again does nothing.

Tokens can only write Apple Health data for your own account. Revoke them in Connections (under More).

GPS routes are not sent by a Shortcut. They come only from the export file import (Sync → Apple Health),
which reads them on your phone and uploads thinned-out points for workouts it already knows.
